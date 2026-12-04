"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DIVISIONS, GROUPS, buildBoard, buildClassicBoard, getDivision, rentLevelsForPrice, houseCostForPrice, CLASSIC_CITIES, CLASSIC_TREASURE_CARDS, CLASSIC_SURPRISE_CARDS, CLASSIC_TRANSPORT_RENT, CLASSIC_UTILITY_MULTIPLIERS, type ClassicCard, type Division, type Tile } from "../data/divisions";

/** Real recorded sound effects (MP3) played with HTMLAudioElement — dice
    rattle on a roll (plays exactly once per roll), a coin sound on money
    moves, a card flick on drawing a card, a click on buttons, a low fail
    sting on bankruptcy, a fanfare on winning. Loaded from their free CDNs
    (Mixkit + a GitHub mirror of the Pixabay dice file) — see
    public/sounds/README.md for sources and licences. The binary MP3s
    cannot be pushed through the repo's text-only snapshot push, so the
    game loads them from these URLs. */
type SoundKind = "dice" | "coin" | "card" | "click" | "buzz" | "win";
const SOUND_FILES: Record<SoundKind, string> = {
  dice: "https://raw.githubusercontent.com/erikzaadi/dnd-fam-ftw/main/frontend/public/sound/sfx/dice-roll/freesound_community-rpg-dice-rolling-95182.mp3",
  coin: "https://assets.mixkit.co/active_storage/sfx/1936/1936-preview.mp3",
  card: "https://assets.mixkit.co/active_storage/sfx/2001/2001-preview.mp3",
  click: "https://assets.mixkit.co/active_storage/sfx/900/900-preview.mp3",
  buzz: "https://assets.mixkit.co/active_storage/sfx/2059/2059-preview.mp3",
  win: "https://assets.mixkit.co/active_storage/sfx/767/767-preview.mp3",
};

/* ============================== Types ============================== */

interface Player {
  id: number;
  name: string;
  color: string;
  isBot: boolean;
  money: number;
  pos: number;
  inJail: boolean;
  jailTurns: number;
  jailCards: number;
  skipTurn: boolean; // landing on Vacation: skips the player's next turn (Richup)
  bankrupt: boolean;
  turns: number; // turns completed — shown in the Game over statistics
  // Rebuild 19 (Richup debt model): when a rent shortfall drives the
  // balance negative, debtTo is the creditor and debt is the shortfall
  // owed. Tax/card bank pays go negative with debtTo null. Any money the
  // player later gains first repays this debt (see creditPlayer).
  debtTo: number | null;
  debt: number;
}

interface TileState {
  owner: number | null;
  houses: number; // 0-4 houses, 5 = hotel
  mortgaged: boolean;
}

type CardEffect =
  | { type: "money"; amount: number }
  | { type: "moveTo"; target: "go" | "jail" | "vacation" | "nearestTransport" | "nearestUtility" | "firstTransport" | "expensive" | "cheap" }
  | { type: "moveToTile"; tile: number } // advance to one exact tile (Dhaka-mapped Richup destinations)
  | { type: "jailCard" }
  | { type: "payPerHouse"; perHouse: number; perHotel: number }
  | { type: "collectFromAll"; amount: number }
  | { type: "payAll"; amount: number }
  | { type: "advance"; steps: number };

interface Card {
  id: string;
  title: string;
  text: string;
  effect: CardEffect;
}

type Pending =
  | { type: "buy"; tile: number }
  | { type: "card"; deck: "treasure" | "surprise"; card: Card }
  | { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number; history: { bidder: number; amount: number }[] }
  // Rebuild 19: the old {type:"pay"} variant is gone — payments apply
  // immediately (possibly negative, see the debt model) and never block
  // the turn. The old H1 `shelved` field is gone too: a tradeOffer
  // overwrites any outstanding buy/card decision; when the trade
  // resolves, resumePhase restores the turn phase.
  | { type: "tradeOffer"; from: number; to: number; giveTiles: number[]; getTiles: number[]; giveCash: number; getCash: number; giveCards?: number; getCards?: number; negotiations?: number; lastNegotiator?: number | null; botNegotiated?: boolean; resumePhase?: TurnPhase }
  | null;

type TurnPhase = "needRoll" | "jailAction" | "await" | "done" | "over";

interface GameState {
  divisionId: string;
  boardMap: "classic" | "division" | "all"; // "classic" = Richup Classic (default); "all" = All Divisions board (one group per division)
  board: Tile[];
  players: Player[];
  tiles: TileState[];
  turn: number;
  dice: [number, number];
  doubles: number;
  turnPhase: TurnPhase;
  pending: Pending;
  seq: number;
  log: string[];
  winner: number | null;
  treasureDeck: Card[];
  surpriseDeck: Card[];
  treasureIdx: number;
  surpriseIdx: number;
  botActed: boolean;
  startedAt: number;
  totalTurns: number;
  doublesCount: number;
  trades: number;
  vacationPot: number; // taxes paid in feed this pot (seeded at $0 — Richup starts the pot empty); landing on Vacation withdraws it all
  auctionOn: boolean; // declining a buy starts an auction (setup toggle, default OFF)
  doubleRentOn: boolean; // full colour set doubles rent (setup toggle, default OFF)
  vacationCashOn: boolean; // master switch for the Vacation pot (setup toggle, default OFF)
  mortgageOn: boolean; // mortgaging allowed at all (setup toggle, default OFF)
  evenBuildOn: boolean; // houses must be built/sold evenly within a set (default ON)
  noRentInJailOn: boolean; // no rent from owners in prison (setup toggle, default OFF)
  botLastTradeTurn: { [pid: number]: number }; // turn-count at which each bot last sent the human a trade offer (spam cap: at most one offer per 3 of its turns)
}

const PLAYER_COLORS = ["#f6c90e", "#8b5cf6", "#2ec4b6", "#ef476f", "#f59e0b", "#ec4899"];
const BOT_NAMES = ["Rahim", "Karim", "Sakib", "Tanvir", "Shakil"];
/* 12 appearance faces in Richup's lobby picker (4x3 grid). The human's token
   colour is the face they pick; bots take PLAYER_COLORS except the human's. */
const APPEARANCE_COLORS = ["#C0DA5A", "#FFC73F", "#FF843F", "#C34848", "#5A99DA", "#7FE7F5", "#009688", "#73E85D", "#9A6E5E", "#C63FA2", "#FF7CA0", "#7F5ADA"];

/* ============================== "All Divisions" board ============================== */
// Richup groups its 22 cities by country; here the same idea groups them by
// division: one colour group per division, flagship cities from all 8.
// Group sizes 2,3,3,3,3,3,3,2 = 22, matching the 8 GROUPS price tiers.
// Each city keeps the price it already has in its own division (looked up in
// divisions.ts); a division capital with no place entry under its own name
// falls back to its new group's slot price.
const CITY_ALIASES: Record<string, string> = {
  Jessore: "Jashore",
  Chattogram: "Chattogram Port",
};
const ALL_DIVISION_GROUPS: { division: Division; cities: string[] }[] = [
  { division: getDivision("dhaka"), cities: ["Gulshan", "Dhanmondi"] },
  { division: getDivision("chattogram"), cities: ["Cox's Bazar", "Chattogram", "Bandarban"] },
  { division: getDivision("sylhet"), cities: ["Sylhet", "Sreemangal", "Jaflong"] },
  { division: getDivision("khulna"), cities: ["Khulna", "Jessore", "Satkhira"] },
  { division: getDivision("rajshahi"), cities: ["Rajshahi", "Bogura", "Pabna"] },
  { division: getDivision("barishal"), cities: ["Barishal", "Kuakata", "Patuakhali"] },
  { division: getDivision("rangpur"), cities: ["Rangpur", "Dinajpur", "Thakurgaon"] },
  { division: getDivision("mymensingh"), cities: ["Mymensingh", "Jamalpur"] },
];
/** The price a city already has in its own division (same group math as buildBoard). */
function cityPriceInDivision(div: Division, name: string): number | null {
  const idx = div.places.indexOf(name);
  if (idx < 0) return null;
  let offset = idx;
  for (let g = 0; g < GROUPS.length; g++) {
    if (offset < GROUPS[g].prices.length) return GROUPS[g].prices[offset];
    offset -= GROUPS[g].prices.length;
  }
  return null;
}
/** City -> price it keeps on the All Divisions board. */
const ALL_CITY_PRICE: Record<string, number> = {};
/** City -> the division it comes from (shown in the deed panel). */
const ALL_CITY_DIVISION: Record<string, string> = {};
ALL_DIVISION_GROUPS.forEach((g, gi) => {
  g.cities.forEach((city, si) => {
    ALL_CITY_PRICE[city] = cityPriceInDivision(g.division, CITY_ALIASES[city] ?? city) ?? GROUPS[gi].prices[si];
    ALL_CITY_DIVISION[city] = g.division.name;
  });
});
const ALL_DIVISION: Division = {
  id: "all",
  name: "All Divisions",
  tagline: "One group per division — flagship cities from all 8 divisions",
  places: ALL_DIVISION_GROUPS.flatMap((g) => g.cities),
  transports: getDivision("dhaka").transports,
  utilities: getDivision("dhaka").utilities,
};
function buildAllDivisionsBoard(): Tile[] {
  const tiles = buildBoard(ALL_DIVISION);
  for (const t of tiles) {
    if (t.kind === "place") {
      t.price = ALL_CITY_PRICE[t.name] ?? t.price;
      // Round-2 F3: the price override alone left rentLevels/houseCost at
      // the SLOT's values, so e.g. Chattogram showed Price $320 with a
      // $100-tier rent table and $50 houses, and Jamalpur Price $180 with
      // a $400-tier table and $200 houses (rent, deed and auction panel
      // all read these fields directly). Derive both from the effective
      // price, with the same price→row mapping as RENT_LEVELS (M39/P2-Y3).
      t.rentLevels = rentLevelsForPrice(t.price);
      t.houseCost = houseCostForPrice(t.price);
    }
  }
  return tiles;
}

/* ============================== Richup Classic board ============================== */
// Rebuild 19: the Classic board is the DEFAULT board; the Bangladesh
// division / All Divisions boards stay selectable from the Board maps
// modal. Classic city tiles carry their per-city rent table (rentLevels),
// country in `sub`, and flag emoji in `flag` (Tile.flag, divisions.ts).
const CLASSIC_DIVISION: Division = {
  id: "classic",
  name: "Classic",
  tagline: "Salvador to New York",
  places: CLASSIC_CITIES.map((c) => c.name),
  transports: ["TLV Airport", "MUC Airport", "CDG Airport", "JFK Airport"],
  utilities: ["Power Company", "Water Company"],
};
const PASS_GO = 200;
const LAND_GO = 300; // Richup (latest video, Dec 2026): passing START pays 200,$ landing exactly on START pays 300$
const JAIL_FINE = 50;
const AUCTION_COUNTDOWN = 10; // Richup: 10s — "Ends in N…" before the first bid, "Sold in N…" after — resets on every bid
// (Was 15s: at 10s a bid click could land after the modal closed and be
// silently dropped by auctionAct's pending-type guard — verified live.
// Rebuild 19 restores Richup's exact 10s; the AuctionModal resets its
// countdown on every bid/pass, so a click still lands while it is open.)
/** Loading-screen tips, cycled while entering a room (Richup). */
const LOADING_TIPS = [
  "Invite your friends to double the fun",
  "Sign in to collect coins and enhance your experience",
  "The more players in a game, the harder it is to thrive",
];

/* ============================== Cards ============================== */

/* Treasure deck — every text is a Richup text evidenced in the video
   sources (Pass 2 deck audit, Rebuild 15). Sources: V0 = user's own
   recording; §17/§19/§20/§21 = RICHUP_RESEARCH.md; §23 = first-hand live
   play 2026-12-02. Removed as unevidenced/invented: Eid Bonus, School
   Fees, Flood Relief, Advance to Transport (no Richup source attests
   them). "You have been selected to be a chairman… Pay $50 to every
   player" (§17) is attested only in truncated form, so it is NOT in the
   deck — see rebuild15.md. */
const DIVISION_TREASURE_CARDS: Card[] = [
  { id: "t1", title: "Sibling Gift", text: "You received $100 from your sibling.", effect: { type: "money", amount: 100 } },
  { id: "t2", title: "Trading Stocks", text: "From trading stocks you earned $50.", effect: { type: "money", amount: 50 } },
  { id: "t3", title: "Happy Birthday", text: "Happy birthday! Collect $10 from every player.", effect: { type: "collectFromAll", amount: 10 } },
  { id: "t4", title: "Phone Repair", text: "Your phone died. Pay $50 for a repair.", effect: { type: "money", amount: -50 } },
  { id: "t5", title: "Tax Refund", text: "Tax refund. Collect $100.", effect: { type: "money", amount: 100 } },
  { id: "t6", title: "Out of Gas", text: "Your car has ran out of gas. Pay $50.", effect: { type: "money", amount: -50 } },
  { id: "t7", title: "Lottery Prize", text: "You got a lottery prize. Receive $15.", effect: { type: "money", amount: 15 } },
  { id: "t8", title: "Renovation", text: "It's time to renovate your properties. Pay $30 per house and $120 per hotel you own.", effect: { type: "payPerHouse", perHouse: 30, perHotel: 120 } },
  { id: "t9", title: "Host a Party", text: "You host a party. Collect $50 from every player for equipment.", effect: { type: "collectFromAll", amount: 50 } },
  { id: "t10", title: "Advance to Start", text: "Advance to Start.", effect: { type: "moveTo", target: "go" } },
  { id: "t11", title: "Pardon Card", text: "You drew a Pardon card from the Treasure stack. Keep this card — use it to leave Jail without paying.", effect: { type: "jailCard" } },
  { id: "t12", title: "Car Insurance", text: "Car rental insurance. Pay $60.", effect: { type: "money", amount: -60 } },
  { id: "t13", title: "Found Wallet", text: "You found a wallet containing some cash. Collect $200.", effect: { type: "money", amount: 200 } },
  { id: "t14", title: "Beneficial Business", text: "Beneficial business decisions. You made a profit of $25.", effect: { type: "money", amount: 25 } },
  { id: "t15", title: "Gift Cards", text: "From gift cards you get $100.", effect: { type: "money", amount: 100 } },
  { id: "t16", title: "Go to Jail", text: "You were caught fare-dodging on the bus. Go directly to Jail.", effect: { type: "moveTo", target: "jail" } },
];

/* Surprise deck — Richup texts, Dhaka-mapped destinations: New York ($400)
   -> Gazipur ($400, the most expensive place); Shanghai ($240) -> Badda
   ($240, exact price); Venice ($130) -> Dhanmondi ($140, nearest price);
   TLV Airport -> Hazrat Shahjalal Airport (tile 5, the first transport).
   Pass 2 deck audit (Rebuild 15): "You are going to Bangkok" (§17) is
   attested but its effect is unknown, so it is NOT in the deck — see
   rebuild15.md. Removed as unevidenced/invented: Move Forward 3 ("A
   friend gives you a lift"), Collect From All $40 ("Your shop did great
   business"), Holiday Trip to Vacation. */
const DIVISION_SURPRISE_CARDS: Card[] = [
  { id: "s1", title: "Adventure to Gazipur", text: "Have an adventure to Gazipur.", effect: { type: "moveTo", target: "expensive" } },
  { id: "s2", title: "Advance to Badda", text: "Advance to Badda.", effect: { type: "moveToTile", tile: 24 } },
  { id: "s3", title: "Next Company", text: "Advance to the next company.", effect: { type: "moveTo", target: "nearestUtility" } },
  { id: "s4", title: "Go to Jail", text: "Go to prison.", effect: { type: "moveTo", target: "jail" } },
  { id: "s5", title: "Pardon Card", text: "You drew a Pardon card from the Surprise stack. Keep this card — use it to leave Jail without paying.", effect: { type: "jailCard" } },
  { id: "s6", title: "Advance to Start", text: "Advance to Start.", effect: { type: "moveTo", target: "go" } },
  { id: "s7", title: "Trip to Shahjalal Airport", text: "Take a trip to Hazrat Shahjalal Airport.", effect: { type: "moveTo", target: "firstTransport" } },
  { id: "s8", title: "New Investment", text: "You have a new investment. Receive $150.", effect: { type: "money", amount: 150 } },
  { id: "s9", title: "Lost Bet", text: "You lost a bet. Pay each player $50.", effect: { type: "payAll", amount: 50 } },
  { id: "s10", title: "Pay Tax", text: "Pay tax of $20.", effect: { type: "money", amount: -20 } },
  { id: "s11", title: "Redesign Properties", text: "Have a redesign for your properties. Pay $25 for each house and $100 for each hotel.", effect: { type: "payPerHouse", perHouse: 25, perHotel: 100 } },
  { id: "s12", title: "Scholarship", text: "From a scholarship you get $100.", effect: { type: "money", amount: 100 } },
  { id: "s13", title: "Advance to Dhanmondi", text: "Advance to Dhanmondi.", effect: { type: "moveToTile", tile: 11 } },
  { id: "s14", title: "Go Back 3 Steps", text: "Go back 3 steps.", effect: { type: "advance", steps: -3 } },
  { id: "s15", title: "Stock Dividend", text: "Stock agency pays you dividend of $60.", effect: { type: "money", amount: 60 } },
  { id: "s16", title: "Next Airport", text: "Advance to the next airport.", effect: { type: "moveTo", target: "nearestTransport" } },
];

/* ============================== Helpers ============================== */

function fmt(n: number): string {
  // Richup: "$" BEFORE the amount, no space ("$60", "$200") — buttons, log
  // lines, deed tables and player balances (verified from the user's
  // recording frames f_0107/f_0170: balances read "$1260", "$1300", ...).
  return "$" + n.toLocaleString("en-US");
}

/** Trade-slider money pills ONLY: "240$" (number, "$" after, no space).
    Tile price pills render the BARE number with the .price-pill class —
    the "$" suffix comes from CSS :after, so fmtPill must NOT be used
    for tile pills (it would double the $). */
function fmtPill(n: number): string {
  return n.toLocaleString("en-US") + "$";
}

/** True when a hex colour is light (relative luminance > 0.6): Richup's
    house/hotel glyphs and "× N" text are contrast-adaptive — white on dark
    strips, black on light strips (Pass 2 stills + V2/V3). */
function isLightHex(hex: string): boolean {
  const h = hex.replace("#", "");
  if (h.length < 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

/** Richup-style room code: 5 lowercase letters/digits, e.g. "3t352". */
function makeRoomCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Short tile name — the single display name for a tile everywhere EXCEPT
    the deed card title (which keeps the full name via displayTileName).
    Used by the board label, the game log, trade rows, the properties
    panel, the pay modal and the auction title, so the name a player sees
    on the board is the name they see everywhere else. Long place names
    get a short display form so they fit inside the tile; transports drop
    their suffix ("Hazrat Shahjalal Airport" -> "Shahjalal"); taxes use
    Richup's display names ("Earnings Tax", "Premium Tax"). Moved to
    module scope (was inside Page) so the module-level game logic
    (resolveLanding, AuctionModal) can use it. */
const TILE_SHORT: Record<string, string> = {
  "Shahjalal Uposhohor": "Shahjalal",
  "Mymensingh Sadar": "Mymensingh",
  "Chattogram Port": "Ctg Port",
  "Chapainawabganj": "Nawabganj",
  "Kantajew Temple": "Kantajew",
  "Rangpur Sadar": "Rangpur",
  // Dhaka: "Karwan Bazar" (12 chars) cannot fit a 54px tile at a readable size.
  "Karwan Bazar": "Karwan",
};
/** Display name for a tile: "Income Tax" is shown as "Earnings Tax"
    and "Luxury Tax" as "Premium Tax" (Richup's labels — Premium Tax is
    the 2026 name, V1/V2 + §23; Luxury Tax is the 2023 name, V3) — the
    game logic still keys on the data names ("Income Tax", 10% of cash;
    "Luxury Tax", flat $75). */
function displayTileName(name: string): string {
  if (name === "Income Tax") return "Earnings Tax";
  if (name === "Luxury Tax") return "Premium Tax";
  return name;
}
function tileShortName(tile: Tile): string {
  if (tile.kind === "transport") {
    // Rebuild 19: Richup shows the Classic airport codes — TLV/MUC/CDG/JFK
    // keep their FULL names ("TLV Airport"); do not shorten them.
    if (["TLV Airport", "MUC Airport", "CDG Airport", "JFK Airport"].includes(tile.name)) return tile.name;
    const s = tile.name.replace(/ (Airport|Railway|Terminal|Port|Ferry|Junction|Bus Terminal)$/, "");
    if (s === "Hazrat Shahjalal") return "Shahjalal";
    // Dhaka: the Green-group city is "Sadarghat", so the transport must
    // not shorten to the same name — "Launch Terminal" is distinct on
    // the board, in the log and in every panel. The deed card still
    // shows the full "Sadarghat Launch Terminal" (displayTileName).
    if (s === "Sadarghat Launch") return "Launch Terminal";
    return s;
  }
  if (tile.kind === "utility") return tile.name === "Dhaka WASA" ? "WASA" : tile.name.replace(" Electricity", "");
  return TILE_SHORT[tile.name] ?? displayTileName(tile.name);
}

function log(g: GameState, msg: string) {
  // Richup log lines never end with a period — strip one trailing ".".
  g.log = [msg.replace(/\.$/, ""), ...g.log].slice(0, 120);
}

function tileValue(g: GameState, tileId: number): number {
  const t = g.board[tileId];
  const s = g.tiles[tileId];
  return (t.price ?? 0) + s.houses * (t.houseCost ?? 0);
}

function groupTiles(g: GameState, group: number): number[] {
  return g.board.filter((t) => t.kind === "place" && t.group === group).map((t) => t.id);
}

function ownsFullSet(g: GameState, pid: number, group: number): boolean {
  const ids = groupTiles(g, group);
  return ids.length > 0 && ids.every((id) => g.tiles[id].owner === pid && !g.tiles[id].mortgaged);
}

function countKind(g: GameState, pid: number, kind: "transport" | "utility"): number {
  return g.board.filter((t) => t.kind === kind && g.tiles[t.id].owner === pid).length;
}

function rentFor(g: GameState, tileId: number, diceTotal: number): number {
  const t = g.board[tileId];
  const s = g.tiles[tileId];
  if (t.kind === "place") {
    if (s.houses > 0) return t.rentLevels?.[s.houses] ?? 0;
    const base = t.rentLevels?.[0] ?? 0;
    return t.group !== undefined && g.doubleRentOn && ownsFullSet(g, s.owner!, t.group) ? base * 2 : base;
  }
  if (t.kind === "transport") {
    const n = countKind(g, s.owner!, "transport");
    // Richup Classic: [25,50,100,200] by airports owned (divisions.ts).
    return CLASSIC_TRANSPORT_RENT[n - 1] ?? 25;
  }
  if (t.kind === "utility") {
    const n = countKind(g, s.owner!, "utility");
    // Richup Classic: dice × [4,10,20] by companies owned (×20 is
    // unreachable on Classic — only 2 utilities exist — but kept as in
    // Richup's source). Division boards have the same 2 utilities.
    return diceTotal * (CLASSIC_UTILITY_MULTIPLIERS[n - 1] ?? 4);
  }
  return 0;
}

function activePlayers(g: GameState): Player[] {
  return g.players.filter((p) => !p.bankrupt);
}

/** Advance to the next alive player, skipping anyone spending a turn on
    Vacation (their skipTurn flag is cleared as they are skipped). If every
    other player is skipped, the turn comes back to the first alive player. */
function advanceToNextPlayer(g: GameState) {
  let next = (g.turn + 1) % g.players.length;
  for (let i = 0; i < g.players.length; i++) {
    const p = g.players[next];
    if (p.bankrupt) { next = (next + 1) % g.players.length; continue; }
    if (p.skipTurn) { p.skipTurn = false; next = (next + 1) % g.players.length; continue; }
    break;
  }
  g.turn = next;
  g.botActed = false;
  g.turnPhase = g.players[next].inJail ? "jailAction" : "needRoll";
}

/** Rebuild 19 — Richup money primitives (the old auto-liquidation is
    gone: Richup never auto-liquidates; the player raises cash manually
    by selling / mortgaging / trading while their balance sits negative).
 * - creditPlayer(g, pid, amount): incoming money first repays the
 *   player's debt (debtTo/debt, recursively via the creditor) until it
 *   clears; only the remainder lands in the balance. Use for EVERY
 *   money gain: GO rewards, card gains, collectFromAll receipts, trade
 *   cash, sell/mortgage refunds, vacation-pot withdrawals.
 * - payToPlayer(g, payer, creditor, amount): rent. The creditor gets
 *   min(cash on hand, amount); the payer's balance goes negative by
 *   the shortfall and debtTo/debt record it.
 * - payToBank(g, pid, amount, toPot): tax / card bank pays. Balance
 *   goes negative with debtTo staying null; feeds the Vacation pot
 *   only when the caller passes toPot (i.e. vacationCashOn is on).
 * Buying, upgrading, bail and bidding REQUIRE cash on hand — those
 * paths check money >= price and never go negative. */
function creditPlayer(g: GameState, pid: number, amount: number) {
  const p = g.players[pid];
  if (amount <= 0) return;
  if (p.debtTo !== null && p.debt > 0) {
    const creditorId = p.debtTo;
    const creditor = g.players[creditorId];
    if (!creditor || creditor.bankrupt) {
      // The creditor is gone: the debt dies with them.
      p.debtTo = null;
      p.debt = 0;
      p.money += amount;
      return;
    }
    const repay = Math.min(amount, p.debt);
    // Clear the debt BEFORE forwarding the repayment: the creditor may
    // themselves be in debt to this player (mutual debt), and forwarding
    // first would ping-pong the same money forever.
    p.debt -= repay;
    const cleared = p.debt <= 0;
    if (cleared) { p.debt = 0; p.debtTo = null; }
    creditPlayer(g, creditorId, repay);
    if (cleared) log(g, `${p.name} repaid their debt to ${creditor.name}.`);
    const rest = amount - repay;
    if (rest > 0) p.money += rest;
    return;
  }
  p.money += amount;
}

function payToPlayer(g: GameState, payerId: number, creditorId: number, amount: number) {
  const payer = g.players[payerId];
  const cash = Math.min(Math.max(payer.money, 0), amount);
  if (cash > 0) creditPlayer(g, creditorId, cash);
  payer.money -= amount;
  if (payer.money < 0) {
    const shortfall = amount - cash;
    if (payer.debtTo === creditorId) payer.debt += shortfall;
    else { payer.debtTo = creditorId; payer.debt = shortfall; }
  }
  log(g, `${payer.name} paid ${fmt(amount)} to ${g.players[creditorId].name}.`);
}

function payToBank(g: GameState, pid: number, amount: number, toPot: boolean) {
  const p = g.players[pid];
  p.money -= amount;
  if (toPot) g.vacationPot += amount;
}

/** Estate liquidation value (Richup Ca()): ½ price of each unmortgaged
    property + ½ house/hotel value (hotel = level 5, so 5 × ½ house cost)
    + $50 per pardon card held. Mortgaged properties count $0. */
function estateValue(g: GameState, pid: number): number {
  let v = 0;
  for (const t of g.board) {
    const s = g.tiles[t.id];
    if (s.owner !== pid || s.mortgaged) continue;
    v += Math.floor((t.price ?? 0) / 2) + s.houses * Math.floor((t.houseCost ?? 0) / 2);
  }
  v += g.players[pid].jailCards * 50;
  return v;
}

/** Net worth (Richup xa()): money + FULL price of unmortgaged
    properties + houses × house cost + $50 per pardon card. Mortgaged
    = $0. Full price (not half) — this is valuation, not liquidation. */
function netWorthOf(g: GameState, pid: number): number {
  const p = g.players[pid];
  let v = p.money + p.jailCards * 50;
  for (const t of g.board) {
    const s = g.tiles[t.id];
    if (s.owner !== pid || s.mortgaged) continue;
    v += (t.price ?? 0) + s.houses * (t.houseCost ?? 0);
  }
  return v;
}

/** True when any place tile in the set has houses/a hotel (level > 0). */
function setHasBuildings(g: GameState, group: number): boolean {
  return groupTiles(g, group).some((id) => g.tiles[id].houses > 0);
}

/** Rebuild 19 — Richup estate model (non-team): the creditor recovers
    min(estate, debt) IN CASH, paid out of the bank — the bankrupt
    player's money is NOT transferred (it goes to 0). The properties
    themselves return to the BANK (owner null, houses 0, mortgaged
    false) and pardon cards are cleared. Voluntary / no-debt bankruptcy
    recovers 0. `debtOwed` is the bankrupt player's recorded debt. */
function bankruptPlayer(g: GameState, pid: number, creditor: number | null, debtOwed = 0) {
  const p = g.players[pid];
  p.bankrupt = true;
  if (creditor !== null && debtOwed > 0) {
    const recovered = Math.min(estateValue(g, pid), debtOwed);
    if (recovered > 0) {
      creditPlayer(g, creditor, recovered);
      log(g, `${g.players[creditor].name} recovered ${fmt(recovered)} from ${p.name}'s estate.`);
    }
  }
  p.money = 0;
  p.debtTo = null;
  p.debt = 0;
  p.jailCards = 0;
  p.inJail = false;
  for (const t of g.board) {
    const s = g.tiles[t.id];
    if (s.owner === pid) {
      s.owner = null;
      s.houses = 0;
      s.mortgaged = false;
    }
  }
  log(g, `${p.name} went bankrupt and lost all purchased properties.`);
  const alive = activePlayers(g);
  if (alive.length === 1) {
    g.winner = alive[0].id;
    g.turnPhase = "over";
    log(g, `${alive[0].name} wins the game!`);
  } else if (g.turn === pid) {
    // The bankrupt player was mid-turn (rent/tax/jail they could not pay):
    // pass the turn on, or the game would stall with nobody to act.
    g.pending = null;
    advanceToNextPlayer(g);
  }
}

function endLandingPhase(g: GameState): TurnPhase {
  if (g.winner !== null) return "over";
  // Doubles are tracked in g.doubles by applyRoll (incremented on a doubles
  // roll, reset to 0 otherwise) — do NOT also check g.dice here: a
  // card-driven utility roll overwrites g.dice, and the re-roll decision
  // must follow the player's real roll, not the card's dice.
  if (g.doubles > 0 && g.doubles < 3) return "needRoll";
  return "done";
}

/** A tile's centre as % of the board (Richup board geometry: 11 tracks
    per axis — corner tracks 1.5 units, edge tracks 1 unit, total 12).
    Used by the token glide, the deed anchor and the card banner. */
function tileCentrePct(tileId: number): { x: number; y: number } {
  const pos = boardPos(tileId);
  const CORNER_W = 1.5;
  const EDGE_W = 1;
  const TOTAL_W = 2 * CORNER_W + 9 * EDGE_W; // 12
  const trackStart = (n: number) => (n === 1 ? 0 : CORNER_W + (n - 2) * EDGE_W);
  const trackWidth = (n: number) => (n === 1 || n === 11 ? CORNER_W : EDGE_W);
  const centrePct = (n: number) => ((trackStart(n) + trackWidth(n) / 2) / TOTAL_W) * 100;
  return { x: centrePct(pos.col), y: centrePct(pos.row) };
}
/** Centre of a FLOAT tile position (mid-glide): linear interpolation
    between consecutive tile centres along the board path. */
function floatCentre(f: number): { x: number; y: number } {
  const i = ((Math.floor(f) % 40) + 40) % 40;
  const frac = f - Math.floor(f);
  const a = tileCentrePct(i);
  const b = tileCentrePct((i + 1) % 40);
  return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac };
}

function boardPos(i: number): { row: number; col: number } {
  // Richup orientation: START top-left, Jail top-right, Vacation bottom-right, Go to Jail bottom-left.
  if (i === 0) return { row: 1, col: 1 };
  if (i >= 1 && i <= 9) return { row: 1, col: 1 + i };
  if (i === 10) return { row: 1, col: 11 };
  if (i >= 11 && i <= 19) return { row: i - 9, col: 11 };
  if (i === 20) return { row: 11, col: 11 };
  if (i >= 21 && i <= 29) return { row: 11, col: 31 - i };
  if (i === 30) return { row: 11, col: 1 };
  return { row: 41 - i, col: 1 };
}

/* ================= Landing resolution ================= */

function resolveLanding(g: GameState, pid: number, diceTotal: number, depth = 0) {
  const p = g.players[pid];
  if (p.bankrupt || g.winner !== null) { g.turnPhase = "over"; return; }
  const tile = g.board[p.pos];
  const landedName = tile.kind === "go" ? "Start" : tileShortName(tile);
  log(g, `${p.name} landed on ${landedName}.`);
  switch (tile.kind) {
    case "go":
    case "jail":
      g.turnPhase = endLandingPhase(g);
      return;
    case "vacation":
      p.skipTurn = true; // Richup: landing on Vacation costs the player's next turn
      {
        const pot = withdrawVacationPot(g, pid);
        log(g, pot > 0 ? `${p.name} will spend a turn while on vacation. ${fmt(pot)} withdrawn` : `${p.name} will spend a turn while on vacation`);
      }
      g.turnPhase = endLandingPhase(g);
      return;
    case "gotojail": {
      p.pos = 10;
      p.inJail = true;
      p.jailTurns = 0;
      g.doubles = 0;
      log(g, `${p.name} got into prison.`);
      g.turnPhase = "done";
      return;
    }
    case "tax": {
      // Richup: Earnings Tax is 10% of the player's current cash,
      // ROUNDED (Math.round); Luxury/Premium Tax is a flat 75$. Both
      // feed the Vacation pot when Vacation cash is on. Rebuild 19:
      // the payment applies IMMEDIATELY — the balance may go negative
      // (debtTo stays null for bank pays) and the turn continues.
      const amt = tile.name === "Income Tax" ? Math.round(p.money * 0.1) : 75;
      payToBank(g, pid, amt, g.vacationCashOn);
      log(g, `${p.name} paid a ${fmt(amt)} tax.`);
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "treasure":
    case "surprise": {
      const deck = tile.kind === "treasure" ? g.treasureDeck : g.surpriseDeck;
      const idx = tile.kind === "treasure" ? g.treasureIdx : g.surpriseIdx;
      const card = deck[idx % deck.length];
      if (tile.kind === "treasure") g.treasureIdx = idx + 1; else g.surpriseIdx = idx + 1;
      g.pending = { type: "card", deck: tile.kind, card };
      g.turnPhase = "await";
      return;
    }
    case "place":
    case "transport":
    case "utility": {
      const s = g.tiles[tile.id];
      if (s.owner === null) {
        g.pending = { type: "buy", tile: tile.id };
        g.turnPhase = "await";
        return;
      }
      if (s.owner === pid) { g.turnPhase = endLandingPhase(g); return; }
      if (s.mortgaged) {
        log(g, `${tileShortName(tile)} is mortgaged — no rent.`);
        g.turnPhase = endLandingPhase(g);
        return;
      }
      if (g.noRentInJailOn && g.players[s.owner].inJail) {
        log(g, `${g.players[s.owner].name} is in prison — no rent collected.`);
        g.turnPhase = endLandingPhase(g);
        return;
      }
      // Card-driven landings (diceTotal 0 — a card moved the player here)
      // on an owned utility: Richup rolls the dice to set the rent (4x the
      // roll for one company, 10x for two). Without a roll the rent is
      // 0 x 4 = 0$ (verified: "Next Company" onto bot-owned DESCO charged
      // 0$ with no dice roll). Roll here, show it on the dice (the centre
      // syncs diceShow from game.dice), and use it for the rent.
      // Transports and places need no dice — their rent is flat / from the
      // rent table, and rentFor already handles those with diceTotal 0.
      let effDice = diceTotal;
      if (tile.kind === "utility" && effDice === 0) {
        const d1 = 1 + Math.floor(Math.random() * 6);
        const d2 = 1 + Math.floor(Math.random() * 6);
        effDice = d1 + d2;
        g.dice = [d1, d2];
      }
      const rent = rentFor(g, tile.id, effDice);
      // Rebuild 19: rent applies IMMEDIATELY — a shortfall drives the
      // balance negative and records debtTo/debt (see payToPlayer);
      // the turn continues and Roll/End turn stay disabled until the
      // player raises the money (sell / mortgage / trade).
      payToPlayer(g, pid, s.owner, rent);
      g.turnPhase = endLandingPhase(g);
      return;
    }
    default:
      g.turnPhase = endLandingPhase(g);
      return;
  }
}

function nearestKind(g: GameState, from: number, kind: "transport" | "utility"): number {
  for (let step = 1; step <= 40; step++) {
    const pos = (from + step) % 40;
    if (g.board[pos].kind === kind) return pos;
  }
  return from;
}

function movePlayer(g: GameState, pid: number, steps: number) {
  const p = g.players[pid];
  const old = p.pos;
  p.pos = (((p.pos + steps) % 40) + 40) % 40;
  if (steps > 0 && p.pos < old) {
    if (p.pos === 0) {
      // Landed exactly on START — Richup pays 300$ for landing, 200$ for passing.
      creditPlayer(g, pid, LAND_GO);
      log(g, `${p.name} landed on Start and received ${fmt(LAND_GO)}.`);
    } else {
      creditPlayer(g, pid, PASS_GO);
      log(g, `${p.name} passed through Start and received ${fmt(PASS_GO)}.`);
    }
  }
}

// Landing on Vacation withdraws the whole pot (taxes feed it; Richup
// seeds it at $0). No-op when the Vacation cash room setting is OFF —
// then there is no pot at all.
/** Withdraw the Vacation pot; returns the amount withdrawn (0 when the
    setting is off or the pot is empty). Callers log the combined Richup
    line — "X will spend a turn while on vacation. $75 withdrawn". */
function withdrawVacationPot(g: GameState, pid: number): number {
  if (!g.vacationCashOn || g.vacationPot <= 0) return 0;
  const pot = g.vacationPot;
  creditPlayer(g, pid, pot);
  g.vacationPot = 0;
  return pot;
}

function applyCardEffect(g: GameState, pid: number, card: Card) {
  const p = g.players[pid];
  log(g, `${p.name} got a ${card.id.startsWith("t") ? "treasure" : "surprise"} card: ${card.text}`);
  const eff = card.effect;
  switch (eff.type) {
    case "money": {
      // Rebuild 19: a card "pay" applies immediately (balance may go
      // negative, debtTo stays null) and feeds the Vacation pot when
      // Vacation cash is on — player-to-player pays do NOT feed the pot.
      if (eff.amount >= 0) { creditPlayer(g, pid, eff.amount); g.turnPhase = endLandingPhase(g); }
      else {
        const amt = -eff.amount;
        payToBank(g, pid, amt, g.vacationCashOn);
        log(g, `${p.name} paid ${fmt(amt)} to the bank.`);
        g.turnPhase = endLandingPhase(g);
      }
      return;
    }
    case "jailCard": {
      p.jailCards += 1;
      log(g, `${p.name} now holds a ${card.title.endsWith("Card") ? card.title : `${card.title} card`}.`);
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "collectFromAll": {
      // Rebuild 19: each other player pays immediately (possibly into
      // debt); the receipts come through creditPlayer, so a debtor
      // collector's takings first repay their own creditor.
      for (const other of activePlayers(g)) {
        if (other.id === pid) continue;
        payToPlayer(g, other.id, pid, eff.amount);
        if (g.winner !== null) return;
      }
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "payAll": {
      // Richup: one log line per recipient ("X paid $50 to Y"), never a
      // single "paid $50 to each player" line — payToPlayer logs each payment.
      for (const other of activePlayers(g)) {
        if (other.id === pid) continue;
        payToPlayer(g, pid, other.id, eff.amount);
        if (g.winner !== null || p.bankrupt) return;
      }
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "payPerHouse": {
      let total = 0;
      for (const t of g.board) {
        if (t.kind === "place" && g.tiles[t.id].owner === pid) {
          total += g.tiles[t.id].houses === 5 ? eff.perHotel : g.tiles[t.id].houses * eff.perHouse;
        }
      }
      log(g, `${p.name} owes ${fmt(total)} for repairs.`);
      // Rebuild 19: repairs pay immediately (may go negative) and feed
      // the Vacation pot when Vacation cash is on.
      if (total === 0) { g.turnPhase = endLandingPhase(g); return; }
      payToBank(g, pid, total, g.vacationCashOn);
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "advance": {
      movePlayer(g, pid, eff.steps);
      resolveLanding(g, pid, 0);
      return;
    }
    case "moveToTile": {
      const old = p.pos; p.pos = eff.tile; if (p.pos < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0);
      return;
    }
    case "moveTo": {
      if (eff.target === "go") { p.pos = 0; creditPlayer(g, pid, LAND_GO); log(g, `${p.name} advanced to Start and collected ${fmt(LAND_GO)}.`); g.turnPhase = endLandingPhase(g); return; }
      if (eff.target === "jail") { p.pos = 10; p.inJail = true; p.jailTurns = 0; g.doubles = 0; log(g, `${p.name} got into prison.`); g.turnPhase = "done"; return; }
      if (eff.target === "vacation") { p.pos = 20; p.skipTurn = true; const pot = withdrawVacationPot(g, pid); log(g, pot > 0 ? `${p.name} will spend a turn while on vacation. ${fmt(pot)} withdrawn` : `${p.name} will spend a turn while on vacation`); g.turnPhase = endLandingPhase(g); return; }
      if (eff.target === "expensive") { const old = p.pos; p.pos = 39; if (p.pos < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0); return; }
      if (eff.target === "cheap") { const old = p.pos; p.pos = 1; if (p.pos < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0); return; }
      if (eff.target === "nearestTransport") { const dest = nearestKind(g, p.pos, "transport"); const old = p.pos; p.pos = dest; if (dest < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0); return; }
      if (eff.target === "nearestUtility") { const dest = nearestKind(g, p.pos, "utility"); const old = p.pos; p.pos = dest; if (dest < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0); return; }
      // Tile 5 is transports[0] in every division (buildBoard) — the main airport.
      if (eff.target === "firstTransport") { const old = p.pos; p.pos = 5; if (p.pos < old) creditPlayer(g, pid, PASS_GO); resolveLanding(g, pid, 0); return; }
      g.turnPhase = endLandingPhase(g);
      return;
    }
    default:
      g.turnPhase = endLandingPhase(g);
      return;
  }
}

/* ============================== Component ============================== */

export default function Page() {
  const [game, setGame] = useState<GameState | null>(null);
  const [divisionId, setDivisionId] = useState("dhaka");
  const [boardMap, setBoardMap] = useState<"classic" | "division" | "all">("classic");
  const [playerName, setPlayerName] = useState("Tasneem");
  // Screens: landing (Richup home) -> lobby (appearance + join + settings) -> game.
  const [screen, setScreen] = useState<"landing" | "lobby" | "game">("landing");
  const [roomCode, setRoomCode] = useState(() => makeRoomCode());
  const [joined, setJoined] = useState(false);
  const [appearance, setAppearance] = useState(4); // blue face, like Tasneem in the recording
  const [showAppearance, setShowAppearance] = useState(false);
  // Rebuild 19: bots are ON by default (Richup), so the lobby starts
  // with 3 bots for the default 4 max players (botsFor is hoisted).
  const [lobbyBots, setLobbyBots] = useState<{ name: string; color: string }[]>(() => botsFor(3));
  const [lobbyLog, setLobbyLog] = useState<string[]>([]);
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [privateRoom, setPrivateRoom] = useState(false);
  const [allowBots, setAllowBots] = useState(true);
  const [noRentInJail, setNoRentInJail] = useState(false);
  const [settingsTip, setSettingsTip] = useState(false);
  const [startTip, setStartTip] = useState(false);
  const [mapModal, setMapModal] = useState(false);
  const [showRooms, setShowRooms] = useState(false);
  const [bankruptConfirm, setBankruptConfirm] = useState<null | "voluntary">(null);
  const [loading, setLoading] = useState(false);
  const [loadingTip, setLoadingTip] = useState(0);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  // One full turn per die per roll (user asked: flip once, not 3 times).
  // Die 1 flips on X, die 2 on Y, so they don't look identical. ~2s roll,
  // then settle on the rolled faces.
  const [tumble, setTumble] = useState({ x1: 1, y1: 0, x2: 0, y2: 1, z1: 0, z2: 0 });
  // Single 80px hop while the dice tumble (Richup: .die-hop, held 500ms).
  const [dieHopping, setDieHopping] = useState(false);
  /** Random Richup tumble: 1-3 full turns per axis (random sign) + Z spin. */
  function randomTumble() {
    const s = () => (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 3));
    return { x1: s(), y1: 0, x2: 0, y2: s(), z1: s(), z2: s() };
  }
  const [tradeOpen, setTradeOpen] = useState(false);
  const [tradeTo, setTradeTo] = useState(1);
  const [tradeGive, setTradeGive] = useState<number[]>([]);
  const [tradeGet, setTradeGet] = useState<number[]>([]);
  const [tradeGiveCash, setTradeGiveCash] = useState(0);
  const [tradeGetCash, setTradeGetCash] = useState(0);
  // Pardon cards in the trade editor (Richup: $50/card, pink rows).
  const [tradeGiveCards, setTradeGiveCards] = useState(0);
  const [tradeGetCards, setTradeGetCards] = useState(0);
  const [tradeResult, setTradeResult] = useState<string | null>(null);
  // Trade modal partner-picking step (Richup: "Select a player to trade with:").
  const [tradePicking, setTradePicking] = useState(false);
  // "View trade" modal for an active trade (Trades-panel row/eye).
  // R19-E (done): pardon-card trading is plumbed in LOGIC and the
  // editor/view JSX now has pink Pardon-card rows (TradeSide, $50/card);
  // sendTradeOffer / openTradeView pass giveCards/getCards through.
  const [viewTrade, setViewTrade] = useState<null | { from: number; to: number; giveTiles: number[]; getTiles: number[]; giveCash: number; getCash: number; giveCards: number; getCards: number }>(null);
  // Incoming-offer modal dismissed with the ✕ (Rebuild 17 #3): the offer
  // stays pending — X is a neutral close, NOT a decline. Keyed by offer
  // identity (tradeOfferKey) so a NEW offer always shows its modal; the
  // Trades-panel row reopens the action modal (openTradeView clears this).
  const [dismissedOffer, setDismissedOffer] = useState<string | null>(null);
  // Set while the human is editing a counter-offer to a bot's trade offer:
  // the next Send creates a pending tradeOffer back to the bot instead of
  // applying instantly. resumePhase is restored when the trade resolves.
  const [negotiating, setNegotiating] = useState<{ from: number; negotiations: number; resumePhase: TurnPhase } | null>(null);
  // Richup-style UI state (visual only — game logic untouched)
  const [chatMessages, setChatMessages] = useState<{ name: string; text: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [diceShow, setDiceShow] = useState<[number, number]>([3, 4]);
  // R19 token glide: a player's position as a FLOAT tile index (the
  // token renders at the interpolated point along the board path).
  // glidePosRef is the live value (rAF writes it); glidePos state is
  // the rendered copy. Teleports (card moves, >12 steps) snap instantly.
  const glidePosRef = useRef<Record<number, number>>({});
  const [glidePos, setGlidePos] = useState<Record<number, number>>({});
  const [glideActive, setGlideActive] = useState(false);
  const [ripple, setRipple] = useState<null | { tile: number; key: number }>(null);
  const [glowTiles, setGlowTiles] = useState<Set<number>>(new Set());
  // Click a player's avatar/row: ring the tile that player stands on (clears
  // after 4s, on another click, or when a tile is clicked). Hover a player's
  // row: glow every tile that player owns. The two highlights never fight:
  // click = current tile (ring), hover = owned tiles (glow).
  const [highlightedPlayer, setHighlightedPlayer] = useState<number | null>(null);
  const [hoveredPlayer, setHoveredPlayer] = useState<number | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (highlightedPlayer === null) return;
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightedPlayer(null), 4000);
    return () => { if (highlightTimer.current) clearTimeout(highlightTimer.current); };
  }, [highlightedPlayer]);
  const [deltas, setDeltas] = useState<Record<number, { pos?: { amount: number; key: number }; neg?: { amount: number; key: number } }>>({});
  const [copied, setCopied] = useState(false);
  // Richup-style card banner (Surprise/Treasure) + Game over statistics toggle.
  const [cardBanner, setCardBanner] = useState<{ deck: string; title: string; text: string; key: number; tile: number } | null>(null);
  // Blue pill at the top of the board during card-driven token moves
  // ("Advance to Shanghai", "Go back 3 steps", ~3–4s).
  const [cardMovePill, setCardMovePill] = useState<{ text: string; key: number } | null>(null);
  const [showAllStats, setShowAllStats] = useState(false);
  // Game-over statistics (additive counters) + net-worth history (one snapshot per turn).
  const [netWorth, setNetWorth] = useState<Record<number, number[]>>({});
  const [gameOverHidden, setGameOverHidden] = useState(false);
  // First-time hint cards (right panel); dismissal persists in localStorage.
  const [hintTrade, setHintTrade] = useState(false);
  const [hintProperty, setHintProperty] = useState(false);
  // Room settings from the setup screen.
  const [startCash, setStartCash] = useState(1500);
  const [mortgageOn, setMortgageOn] = useState(false);
  const [evenBuildOn, setEvenBuildOn] = useState(true);
  const [randomOrder, setRandomOrder] = useState(true);
  const [auctionOn, setAuctionOn] = useState(false);
  const [doubleRentOn, setDoubleRentOn] = useState(false);
  const [vacationCashOn, setVacationCashOn] = useState(false);
  // Sound: real MP3 files loaded from free CDNs (see SOUND_FILES above),
  // toggled by the 🔊 button
  // (top-left, like Richup), persisted in localStorage
  // ("monopoly-sound": "on" | "off"). Audio elements are created lazily
  // and preloaded on the first user interaction (browsers block audio
  // before any gesture); the dice clip loops for the ~2s roll.
  const [soundOn, setSoundOn] = useState(true);
  const soundOnRef = useRef(true);
  // Volume 0–1 for every sound (MP3 clips + the Web Audio ding). The
  // speaker button opens a slider popup showing the percentage (Richup:
  // horizontal volume slider popup with a "100%" label, V0 0:14/0:29).
  const [volume, setVolume] = useState(1);
  const volumeRef = useRef(1);
  const [volOpen, setVolOpen] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const soundEls = useRef<Partial<Record<SoundKind, HTMLAudioElement>>>({});
  useEffect(() => {
    const unlock = () => {
      (Object.keys(SOUND_FILES) as SoundKind[]).forEach((k) => {
        if (!soundEls.current[k]) {
          const el = new Audio(SOUND_FILES[k]);
          el.preload = "auto";
          soundEls.current[k] = el;
        }
      });
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Richup turn clock: 3:00 per turn, orange when low; auto-plays the human's
  // turn at zero so the game never stalls.
  // R19 turn clock (Richup grace+bank model — replaces the 180s fixed timer):
  // grace 20s (60s when the player is in debt) + a per-player bank that
  // starts at 60s, caps at 3min, and refills at turn end by
  // round(6s + 14s x (1 - usageRatio)). Grants are +1min each, max 2min
  // per turn, 1-turn cooldown. Tick every 500ms; the ring DRAINS.
  const bankRef = useRef<Record<number, number>>({});
  const clockRef = useRef<null | { turn: number; startMs: number; graceMs: number; bankMs: number; grantedMs: number; totalMs: number; deadlineMs: number }>(null);
  const autoActedRef = useRef<Record<number, number>>({});
  const lastGrantTurnRef = useRef(-1);
  const [turnLeftMs, setTurnLeftMs] = useState(80000);
  const [clockTotalMs, setClockTotalMs] = useState(80000);
  const [timedOut, setTimedOut] = useState(false);
  function startClockForTurn(turnId: number, inDebtNow: boolean) {
    const graceMs = inDebtNow ? 60000 : 20000;
    const bankMs = bankRef.current[turnId] ?? 60000;
    const totalMs = graceMs + bankMs;
    clockRef.current = { turn: turnId, startMs: Date.now(), graceMs, bankMs, grantedMs: 0, totalMs, deadlineMs: Date.now() + totalMs };
    setClockTotalMs(totalMs);
    setTurnLeftMs(totalMs);
  }
  function finishClockForTurn(now: number) {
    const c = clockRef.current;
    if (!c) return;
    const elapsed = now - c.startMs;
    const usageRatio = Math.min(1, elapsed / (c.graceMs + c.bankMs));
    const refill = Math.round(6000 + 14000 * (1 - usageRatio));
    const bankUsed = Math.max(0, elapsed - c.graceMs - c.grantedMs);
    const bankLeft = Math.max(0, c.bankMs - bankUsed);
    bankRef.current[c.turn] = Math.min(180000, bankLeft + refill);
    clockRef.current = null;
  }
  /** A manual act resets the consecutive auto-act count for that player. */
  function noteManualAct() {
    const g = gameRef.current;
    if (g) autoActedRef.current[g.turn] = 0;
  }
  /** "Ask for more time" — ADAPTATION: Richup needs another player to
      grant the extra minute; bots cannot grant, so the human grants it
      to themself (+1min immediately, max 2min/turn, 1-turn cooldown).
      Unavailable during an auction. */
  function grantTime() {
    const c = clockRef.current;
    const g = gameRef.current;
    if (!c || !g || g.turn !== 0 || g.pending?.type === "auction") return;
    if (c.grantedMs >= 120000) return;
    if (lastGrantTurnRef.current === c.turn) return; // 1-turn cooldown
    c.deadlineMs += 60000;
    c.totalMs += 60000;
    c.grantedMs += 60000;
    lastGrantTurnRef.current = c.turn;
    setClockTotalMs(c.totalMs);
    setTurnLeftMs(Math.max(0, c.deadlineMs - Date.now()));
  }
  // Room URL (used by the setup "Invite friends" button and the in-game share box).
  const liveUrl = "https://monopoly-theta-nine.vercel.app";
  const roomUrl = `${liveUrl}/room/${roomCode}`;
  // Confetti pieces for the Game over screen (generated once per page load).
  const confettiPieces = useMemo(() => {
    const colors = ["#ff5fa2", "#4ade80", "#f6c90e", "#2f7bff", "#22d3ee", "#ff7a1a", "#ffffff", "#a78bfa"];
    return Array.from({ length: 140 }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: (i % 24) * 0.25,
      duration: 6,
      size: 5 + Math.random() * 7,
      color: colors[i % colors.length],
      round: Math.random() < 0.35,
      drift: Math.random() * 120 - 60,
    }));
  }, []);
  const prevMoney = useRef<Record<number, number>>({});
  // Negative-balance bubble (Richup, V1 9:40 + V3 10:48): a styled WHITE
  // bubble above the greyed End Turn / Roll again button — hover-triggered,
  // lingers ~1s after the cursor leaves. Which button it is anchored to.
  const [negTip, setNegTip] = useState<"end" | "roll" | null>(null);
  const negTipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function showNegTip(which: "end" | "roll") {
    if (negTipTimer.current) clearTimeout(negTipTimer.current);
    setNegTip(which);
  }
  function hideNegTip() {
    if (negTipTimer.current) clearTimeout(negTipTimer.current);
    negTipTimer.current = setTimeout(() => setNegTip(null), 1000);
  }
  // Deed icon-button tooltip (Richup, S5): a custom WHITE box with dark
  // text, not a native title= tooltip. The hovered button's text.
  const [deedTip, setDeedTip] = useState<string | null>(null);
  // Snapshot of the last game state the ding effect saw (turn, jail,
  // vacation-skip, bankruptcy, tile owners) — used to spot the notable
  // events Richup dings for without re-dinging every seq bump.
  const eventSnapshotRef = useRef<null | { turn: number; inJail: boolean[]; skipTurn: boolean[]; bankrupt: boolean[]; owners: (number | null)[] }>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(text: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text });
    // Richup: the "This trade no longer exists." toast has an × and is
    // visible ~4s (V0 5:57–6:02) — Rebuild 14's 2s/no-× reading was wrong
    // on both counts (Pass 2).
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }
  /** Play a recorded sound effect (no-op when muted or when audio is unavailable). */
  function playSound(kind: SoundKind) {
    if (!soundOnRef.current) return;
    try {
      let el = soundEls.current[kind];
      if (!el) {
        el = new Audio(SOUND_FILES[kind]);
        el.preload = "auto";
        soundEls.current[kind] = el;
      }
      if (kind === "dice") el.loop = true; // looped: the 0.792s clip must span the ~2s roll AND the token hops
      el.volume = volumeRef.current;
      el.currentTime = 0;
      void el.play().catch(() => undefined);
    } catch { /* audio unavailable — stay silent */ }
  }
  /** R19: compact Web Audio synth for Richup's event sounds — NO Richup
      MP3s are copied; each event is a synth approximation of the FFT-measured
      Richup file (see richup-sources/parts/sounds-defaults.md §3), plus our
      existing free-library MP3s where they match (coin/card/win/buzz/dice).
      playTone(notes): one shared AudioContext, per-note gain envelope,
      respects soundOn/volume/mute. Notes: {f: Hz, t: start offset s,
      d: duration s, type?: OscillatorType}. */
  type ToneNote = { f: number; t: number; d: number; type?: OscillatorType };
  function playTone(notes: ToneNote[]) {
    if (!soundOnRef.current || volumeRef.current <= 0) return;
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") void ctx.resume();
      const vol = volumeRef.current;
      const total = Math.max(...notes.map((n) => n.t + n.d));
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.35 * vol, ctx.currentTime + 0.02);
      gain.gain.setValueAtTime(0.35 * vol, ctx.currentTime + Math.max(0.02, total - 0.08));
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + total);
      gain.connect(ctx.destination);
      for (const n of notes) {
        const o = ctx.createOscillator();
        o.type = n.type ?? "sine";
        o.frequency.value = n.f;
        o.connect(gain);
        o.start(ctx.currentTime + n.t);
        o.stop(ctx.currentTime + n.t + n.d);
      }
    } catch { /* audio unavailable — stay silent */ }
  }
  /** Richup event -> synth approximation (frequencies from the FFT analysis
      in sounds-defaults.md §3; durations are the Richup files' lengths).
      No sound for: landing on a tile in general, ending your turn, rolling
      doubles per se, plain turn change to another player. */
  type RichupSound = "newTrade" | "tradeAccept" | "tradeDecline" | "tradeCancel" | "purchase" | "suspended" | "prisonOut" | "cityLevelUp" | "cityLevelDown" | "generalPayment" | "generalEarn" | "bonusCard" | "yourTurn" | "bid" | "mortgage" | "mortgageLift" | "gameStarted" | "playerIn" | "playerOut" | "gameOverWin" | "gameOverLose";
  function playRichup(name: RichupSound) {
    switch (name) {
      case "newTrade": playTone([{ f: 524, t: 0, d: 0.5 }, { f: 1048, t: 0.5, d: 0.5 }]); break; // _definite: two-note octave chime C5->C6, ~1s
      case "tradeAccept": playTone([{ f: 523, t: 0, d: 0.35 }, { f: 659, t: 0.3, d: 0.35 }, { f: 784, t: 0.6, d: 0.5 }]); break;
      case "tradeDecline": case "tradeCancel": playTone([{ f: 330, t: 0, d: 0.4 }, { f: 262, t: 0.35, d: 0.5 }]); break; // same file in Richup
      case "purchase": playTone([{ f: 660, t: 0, d: 0.2, type: "triangle" }, { f: 520, t: 0.2, d: 0.2, type: "triangle" }]); playSound("coin"); break;
      case "suspended": playTone([{ f: 392, t: 0, d: 0.3 }, { f: 311, t: 0.3, d: 0.3 }, { f: 262, t: 0.6, d: 0.3 }]); break; // descending minor phrase, ~0.9s
      case "prisonOut": playTone([{ f: 784, t: 0, d: 0.3 }, { f: 988, t: 0.25, d: 0.3 }, { f: 1176, t: 0.5, d: 0.4 }]); break;
      case "cityLevelUp": playTone([{ f: 784, t: 0, d: 0.8 }]); break;
      case "cityLevelDown": playTone([{ f: 636, t: 0, d: 0.7 }]); break;
      case "generalPayment": playSound("coin"); break; // already plays on money change
      case "generalEarn": playTone([{ f: 523, t: 0, d: 0.3 }, { f: 659, t: 0.25, d: 0.3 }, { f: 784, t: 0.5, d: 0.4 }]); break;
      case "bonusCard": playSound("card"); break;
      case "yourTurn": playTone([{ f: 880, t: 0, d: 0.37 }]); break;
      case "bid": playTone([{ f: 700, t: 0, d: 0.15 }]); break;
      case "mortgage": playTone([{ f: 220, t: 0, d: 0.6, type: "triangle" }]); break;
      case "mortgageLift": playTone([{ f: 220, t: 0, d: 0.3, type: "triangle" }, { f: 440, t: 0.3, d: 0.4, type: "triangle" }]); break;
      case "gameStarted": playSound("win"); break;
      case "playerIn": playTone([{ f: 440, t: 0, d: 0.4 }, { f: 588, t: 0.35, d: 0.5 }]); break;
      case "playerOut": playSound("buzz"); break;
      case "gameOverWin": playSound("win"); break;
      case "gameOverLose": playSound("buzz"); break;
    }
  }
  /** Speaker button with a volume-slider popup (Richup, V0 0:14/0:29):
      click the speaker to open the popup — slider (0–100%) + mute toggle
      inside it. Clicking the speaker no longer mutes directly; the mute
      toggle lives in the popup. */
  function speakerButton(size: number) {
    return (
      <span style={{ position: "relative", display: "inline-flex" }}>
        <span title="Sound" style={{ width: size, height: size, borderRadius: "50%", background: "#23234d", color: "#9a9ab8", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size > 30 ? 16 : 13, cursor: "pointer" }} onClick={() => setVolOpen((v) => !v)}>{soundOn && volume > 0 ? "🔊" : "🔇"}</span>
        {volOpen && (
          <span style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 90, background: "#1e1e42", border: "1px solid #2c2c5e", borderRadius: 10, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.55)", whiteSpace: "nowrap" }}>
            <button onClick={toggleSound} title={soundOn ? "Mute" : "Unmute"} style={{ background: "none", border: "none", color: "#fff", fontSize: 16, cursor: "pointer", padding: 0 }}>{soundOn ? "🔊" : "🔇"}</button>
            <input type="range" min={0} max={100} value={Math.round(volume * 100)} onChange={(e) => { const v = Number(e.target.value) / 100; setVolume(v); volumeRef.current = v; if (v > 0 && !soundOnRef.current) { soundOnRef.current = true; setSoundOn(true); } try { localStorage.setItem("monopoly-volume", String(v)); } catch { /* ignore */ } }} aria-label="Volume" style={{ width: 110, accentColor: "#7c5cff" }} />
            <span style={{ color: "#fff", fontSize: 13, fontWeight: 700, minWidth: 38, textAlign: "right" }}>{Math.round(volume * 100)}%</span>
            <button onClick={() => setVolOpen(false)} aria-label="Close volume" style={{ background: "none", border: "none", color: "#9a9ab8", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: 0 }}>✕</button>
          </span>
        )}
      </span>
    );
  }
  /** Stop a sound (the dice rattle when the dice settle — a no-op if the
      clip already finished, since it plays once per roll). */
  function stopSound(kind: SoundKind) {
    try {
      const el = soundEls.current[kind];
      if (!el) return;
      el.pause();
      el.loop = false;
      el.currentTime = 0;
    } catch { /* ignore */ }
  }
  function toggleSound() {
    const next = !soundOnRef.current;
    soundOnRef.current = next;
    setSoundOn(next);
    try { localStorage.setItem("monopoly-sound", next ? "on" : "off"); } catch { /* storage unavailable */ }
  }
  function sendChat() {
    const text = chatInput.trim();
    if (!text) return;
    setChatMessages((m) => [...m.slice(-49), { name: playerName.trim() || "You", text }]);
    setChatInput("");
  }
  function copyInviteLink() {
    if (typeof navigator !== "undefined" && navigator.clipboard) navigator.clipboard.writeText(roomUrl).catch(() => undefined);
    setCopied(true);
    showToast("Invite link copied — share it with your friends!");
    setTimeout(() => setCopied(false), 2000);
  }
  /** Room-settings toggle row (lobby). `sub` is the one-line explanation under the label.
      `locked` = the lobby isn't joined yet: tapping shows "To change settings, first join the game".
      A locked row must LOOK disabled (Rebuild 12): the old 0.65 opacity dim with a normal
      clickable-looking toggle read as a broken toggle — the verifier clicked "Allow bots to
      join" pre-join, saw nothing stick, and only realised after joining that the click had
      been ignored by design. So locked rows are dimmer (0.55), the toggle gets a
      not-allowed cursor with muted track/knob colours, and the settings heading carries a
      persistent "join the game to change" note — the click still flashes the tip banner.
      (Rebuild 13) The not-allowed cursor lives on the WHOLE row container, not just the
      small toggle: the verifier hovered the row label and saw a plain arrow, because the
      label span and the row div had no cursor style at all. Tapping anywhere on a locked
      row (label included) flashes the tip banner — the row owns the flash, the button
      just ignores the click when locked. */
  function toggleRow(label: React.ReactNode, value: boolean, set: (v: boolean) => void, sub?: string, locked?: boolean) {
    return (
      <div onClick={() => { if (locked) flashSettingsTip(); }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, background: "#23234d", borderRadius: 10, padding: "12px 14px", opacity: locked ? 0.55 : 1, cursor: locked ? "not-allowed" : undefined }}>
        <span style={{ fontSize: 14, color: "#eef1f8" }}>
          {label}
          {sub && <span style={{ display: "block", fontSize: 12, color: "#9a9ab8", marginTop: 2, lineHeight: 1.4 }}>{sub}</span>}
        </span>
        <button onClick={() => { if (locked) return; set(!value); }} aria-label={typeof label === "string" ? label : "Room setting"} aria-disabled={locked ? true : undefined} style={{ width: 48, height: 26, borderRadius: 999, border: "none", background: locked ? "#3f3f5e" : value ? "#7c5cff" : "#55556e", position: "relative", flexShrink: 0, cursor: locked ? "not-allowed" : "pointer" }}>
          <span style={{ position: "absolute", top: 3, left: value ? 25 : 3, width: 20, height: 20, borderRadius: "50%", background: locked ? "#c9c9d8" : "#fff", transition: "left 0.15s ease" }} />
        </button>
      </div>
    );
  }
  const settingsTipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function flashSettingsTip() {
    setSettingsTip(true);
    if (settingsTipTimer.current) clearTimeout(settingsTipTimer.current);
    settingsTipTimer.current = setTimeout(() => setSettingsTip(false), 3500);
  }
  /** Bot colours for the lobby: PLAYER_COLORS except the human's face colour. */
  function botColors(): string[] {
    const human = APPEARANCE_COLORS[appearance];
    return PLAYER_COLORS.filter((c) => c !== human);
  }
  function botsFor(count: number): { name: string; color: string }[] {
    const colors = botColors();
    return BOT_NAMES.slice(0, count).map((name, i) => ({ name, color: colors[i % colors.length] }));
  }
  function addLobbyLog(line: string) {
    setLobbyLog((l) => [line, ...l].slice(0, 40));
  }
  /** "Allow bots to join" (Beta): turning it on fills the room with bots. */
  function toggleAllowBots(on: boolean) {
    setAllowBots(on);
    if (on) {
      const bots = botsFor(maxPlayers - 1);
      setLobbyBots(bots);
      for (const b of bots) addLobbyLog(`${b.name} joined the game`);
    } else {
      setLobbyBots([]);
    }
  }
  /** Remember the player's name + appearance (Richup prefills the last-used name). */
  function saveIdentity() {
    try {
      localStorage.setItem("monopoly-name", playerName.trim() || "You");
      localStorage.setItem("monopoly-appearance", String(appearance));
    } catch { /* storage unavailable */ }
  }
  /** Entering a room shows Richup's "Loading game..." overlay with a rotating
      tip, long enough (~3.6s) for the tips to actually cycle. */
  function enterLobby(newRoom: boolean) {
    saveIdentity();
    if (newRoom) setRoomCode(makeRoomCode());
    setShowRooms(false);
    setLoadingTip(0);
    setLoading(true);
    setTimeout(() => { setScreen("lobby"); setLoading(false); }, 3600);
  }
  /** The dice button beside the nickname field randomizes the nickname (Richup). */
  function randomNickname() {
    const names = ["DhakaKing", "RichRahim", "BoardBoss", "TakaTycoon", "RentRaja", "DiceDealer", "GulshanGiant", "PropertyPro", "CashCaptain", "HotelHero", "BargainBhai", "Tasneem"];
    setPlayerName(names[Math.floor(Math.random() * names.length)]);
  }
  function dismissHint(key: "trade" | "property") {
    try {
      const raw = localStorage.getItem("monopoly-hints");
      const d = raw ? JSON.parse(raw) : {};
      d[key] = true;
      localStorage.setItem("monopoly-hints", JSON.stringify(d));
    } catch { /* storage unavailable — the hint just hides for this session */ }
    if (key === "trade") setHintTrade(false); else setHintProperty(false);
  }
  const gameRef = useRef<GameState | null>(null);
  gameRef.current = game;
  const botTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Auction liveness: when the auction last advanced (a bid/pass or a new
  // current bidder). The turn-clock backstop uses it to tell a stuck auction
  // from a merely slow one (see the turn-clock interval below).
  const auctionLastActRef = useRef(0);
  const auctionKeyRef = useRef("");

  function startGame() {
    const div = boardMap === "classic" ? CLASSIC_DIVISION : getDivision(divisionId);
    const board = boardMap === "classic" ? buildClassicBoard() : boardMap === "all" ? buildAllDivisionsBoard() : buildBoard(div);
    const boardLabel = boardMap === "classic" ? "Classic" : boardMap === "all" ? "All Divisions" : div.name;
    const players: Player[] = [
      { id: 0, name: playerName.trim() || "You", color: APPEARANCE_COLORS[appearance], isBot: false, money: startCash, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, skipTurn: false, bankrupt: false, turns: 0, debtTo: null, debt: 0 },
      ...lobbyBots.map((b, i) => ({ id: i + 1, name: b.name, color: b.color, isBot: true, money: startCash, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, skipTurn: false, bankrupt: false, turns: 0, debtTo: null, debt: 0 })),
    ];
    const startTurn = randomOrder ? Math.floor(Math.random() * players.length) : 0;
    const seedWorth: Record<number, number[]> = {};
    for (const p of players) seedWorth[p.id] = [startCash];
    setNetWorth(seedWorth);
    // Fresh game: clear any floating money deltas from the previous game
    // and re-seed the delta baseline at the starting cash — otherwise the
    // delta effect diffs the new $1,500 against the previous game's final
    // balances and shows phantom deltas (e.g. +687) beside fresh balances.
    // Player ids are reused every game (0 = human, 1..n = bots), so the
    // stale entries would land on the same rows.
    setDeltas({});
    prevMoney.current = Object.fromEntries(players.map((p) => [p.id, p.money]));
    setGameOverHidden(false);
    setCardBanner(null);
    setScreen("game");
    setGame({
      divisionId: boardMap === "classic" ? "classic" : boardMap === "all" ? "all" : div.id,
      boardMap,
      board,
      players,
      tiles: Array.from({ length: 40 }, () => ({ owner: null, houses: 0, mortgaged: false })),
      turn: startTurn,
      dice: [1, 1],
      doubles: 0,
      turnPhase: "needRoll",
      pending: null,
      seq: 1,
      log: [
        "Game started. Good luck!",
        ...(startTurn !== 0 ? [`${players[startTurn].name} goes first.`] : []),
        `Game started on the ${boardLabel} board. Everyone starts with ${fmt(startCash)}.`,
      ],
      winner: null,
      treasureDeck: shuffle(boardMap === "classic" ? (CLASSIC_TREASURE_CARDS as Card[]) : DIVISION_TREASURE_CARDS),
      surpriseDeck: shuffle(boardMap === "classic" ? (CLASSIC_SURPRISE_CARDS as Card[]) : DIVISION_SURPRISE_CARDS),
      treasureIdx: 0,
      surpriseIdx: 0,
      botActed: false,
      startedAt: Date.now(),
      totalTurns: 0,
      doublesCount: 0,
      trades: 0,
      vacationPot: 0, // Richup starts the pot at $0 (was seeded at $50)
      auctionOn,
      doubleRentOn,
      vacationCashOn,
      mortgageOn,
      evenBuildOn,
      noRentInJailOn: noRentInJail,
      botLastTradeTurn: {},
    });
    setSelectedTile(null);
    setTradeOpen(false);
    setTradeResult(null);
    // Seed the glide positions at the real starting positions (all
    // players start on tile 0) so the first glide animates from there
    // instead of teleporting.
    glidePosRef.current = Object.fromEntries(players.map((p) => [p.id, p.pos]));
    setGlidePos({ ...glidePosRef.current });
    playRichup("gameStarted");
    // Fresh 3:00 turn clock for the first player.
    bankRef.current = Object.fromEntries(players.map((p) => [p.id, 60000]));
    autoActedRef.current = {};
    lastGrantTurnRef.current = -1;
    setTimedOut(false);
    startClockForTurn(0, false);
  }

  function endTurn() {
    setGame((prev) => {
      if (!prev || prev.winner !== null) return prev;
      // Rebuild 19 backstop: a player in debt cannot end the turn —
      // they must sell / mortgage / trade first (the buttons are
      // disabled anyway; this covers the bot path and the turn clock).
      if (prev.players[prev.turn].money < 0) return prev;
      const g = clone(prev);
      g.players[g.turn].turns = (g.players[g.turn].turns ?? 0) + 1;
      g.totalTurns += 1;
      g.pending = null;
      g.doubles = 0;
      advanceToNextPlayer(g);
      g.seq += 1;
      return g;
    });
  }

  /** End Turn from the UI: Richup blocks ending the turn with a negative balance. */
  function tryEndTurn() {
    const g = gameRef.current;
    if (!g || g.winner !== null) return;
    const cur = g.players[g.turn];
    noteManualAct();
    // The End Turn button is disabled while the balance is negative;
    // the greyed-out button is the whole signal (Richup shows no tooltip).
    if (cur.money < 0) return;
    endTurn();
  }

  function applyRoll(g: GameState, d1: number, d2: number) {
    const p = g.players[g.turn];
    g.dice = [d1, d2];
    if (d1 === d2) {
      g.doubles += 1;
      g.doublesCount += 1;
      if (g.doubles >= 3) {
        p.pos = 10; p.inJail = true; p.jailTurns = 0; g.doubles = 0;
        log(g, `${p.name} rolled 3 doubles in a row and got into prison.`);
        g.turnPhase = "done";
        g.seq += 1;
        return;
      }
    } else {
      g.doubles = 0;
    }
    movePlayer(g, g.turn, d1 + d2);
    resolveLanding(g, g.turn, d1 + d2);
    g.seq += 1;
  }

  function doRoll() {
    const g = gameRef.current;
    if (!g || rolling || g.turnPhase !== "needRoll" || g.winner !== null) return;
    noteManualAct();
    // Rebuild 19 backstop: a player in debt cannot roll (the button is
    // disabled anyway) — they must sell / mortgage / trade first.
    if (g.players[g.turn].money < 0) return;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    setDiceShow([d1, d2]);
    // Richup: 1s tumble (random 1-3 turns/axis + Z), then the game
    // proceeds 750ms after the roll before the token moves.
    setTumble(randomTumble());
    setRolling(true);
    setDieHopping(true);
    setTimeout(() => setDieHopping(false), 500);
    setTimeout(() => {
      setTimeout(() => {
        setGame((prev) => {
          if (!prev) return prev;
          const ng = clone(prev);
          applyRoll(ng, d1, d2);
          return ng;
        });
        setRolling(false);
      }, 750);
    }, 1000);
  }

  function jailRoll() {
    const g = gameRef.current;
    if (!g || rolling || g.turnPhase !== "jailAction") return;
    noteManualAct();
    // Richup: a prisoner in debt cannot roll (same gate as Roll/End turn).
    if (g.players[g.turn].money < 0) return;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    setDiceShow([d1, d2]);
    // Richup: 1s tumble, then 750ms before the token moves.
    setTumble(randomTumble());
    setRolling(true);
    setDieHopping(true);
    setTimeout(() => setDieHopping(false), 500);
    setTimeout(() => {
      setTimeout(() => {
        setGame((prev) => {
          if (!prev) return prev;
          const ng = clone(prev);
          const p = ng.players[ng.turn];
          ng.dice = [d1, d2];
          if (d1 === d2) {
            // Richup: doubles escape, move by the dice, then the turn ENDS
            // — no buy/build phase, no extra roll. doubles is 0 before
            // resolving so endLandingPhase can never grant another roll;
            // a buy pending after the move is cleared for the same reason
            // (a card pending still resolves, then the turn ends).
            p.inJail = false; p.jailTurns = 0; ng.doubles = 0; ng.doublesCount += 1;
            log(ng, `${p.name} rolled doubles and got out of prison.`);
            movePlayer(ng, ng.turn, d1 + d2);
            resolveLanding(ng, ng.turn, d1 + d2);
            if (ng.pending?.type === "buy") ng.pending = null;
            if (!ng.pending) ng.turnPhase = "done";
          } else {
            p.jailTurns += 1;
            if (p.jailTurns >= 3) {
              // Richup: the 3rd failed roll frees the player for FREE —
              // no $50 fine, no move — and the turn ends.
              p.inJail = false; p.jailTurns = 0;
              log(ng, `${p.name} failed to throw doubles for the third time and was released from prison for free.`);
              ng.turnPhase = "done";
            } else {
              log(ng, `${p.name} failed to throw doubles to get out of prison.`);
              ng.turnPhase = "done";
            }
          }
          ng.seq += 1;
          return ng;
        });
        if (d1 === d2) playRichup("prisonOut"); // doubles escape
        setRolling(false);
      }, 750);
    }, 1000);
  }

  function payJailFine() {
    noteManualAct();
    setGame((prev) => {
      if (!prev || prev.turnPhase !== "jailAction") return prev;
      const g = clone(prev);
      const p = g.players[g.turn];
      // Richup: bail requires cash on hand ($50) — no auto-liquidation,
      // no going negative. Paying ends the turn with NO move.
      if (p.money < JAIL_FINE) return prev;
      p.money -= JAIL_FINE;
      p.inJail = false; p.jailTurns = 0;
      log(g, `${p.name} paid ${fmt(JAIL_FINE)} to get out of prison.`);
      g.turnPhase = "done";
      g.seq += 1;
      return g;
    });
    playRichup("prisonOut"); // bail escape
  }

  function useJailCard() {
    noteManualAct();
    setGame((prev) => {
      if (!prev || prev.turnPhase !== "jailAction") return prev;
      const g = clone(prev);
      const p = g.players[g.turn];
      if (p.jailCards <= 0) return prev;
      p.jailCards -= 1;
      p.inJail = false; p.jailTurns = 0;
      log(g, `${p.name} used a Pardon card to get out of prison.`);
      // Richup: using a Pardon card ends the turn with NO move.
      g.turnPhase = "done";
      g.seq += 1;
      return g;
    });
    playRichup("prisonOut"); // Pardon escape
  }

  function buyCurrent() {
    noteManualAct();
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "buy") return prev;
      const g = clone(prev);
      const tileId = prev.pending.tile;
      const t = g.board[tileId];
      const p = g.players[g.turn];
      if (p.money < (t.price ?? 0)) return prev;
      p.money -= t.price ?? 0;
      g.tiles[tileId].owner = p.id;
      log(g, `${p.name} bought ${tileShortName(t)}.`);
      g.pending = null;
      g.turnPhase = endLandingPhase(g);
      g.seq += 1;
      return g;
    });
  }

  /** Decline to buy: only used when the Auction room setting is OFF — the
      property simply stays unowned and the turn passes (or rolls again on doubles). */
  function declineBuy() {
    noteManualAct();
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "buy") return prev;
      const g = clone(prev);
      log(g, `${g.players[g.turn].name} declined to buy ${tileShortName(g.board[prev.pending.tile])} — it stays unowned.`);
      g.pending = null;
      g.turnPhase = endLandingPhase(g);
      g.seq += 1;
      return g;
    });
  }

  function startAuction(tileId: number) {
    // Close the floating deed card — it would otherwise stay open behind
    // the auction modal and could not be clicked away.
    setSelectedTile(null);
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const active = g.players.filter((p) => !p.bankrupt).map((p) => p.id);
      g.pending = { type: "auction", tile: tileId, bid: 2, bidder: null, passed: [], current: active[0], history: [] };
      g.turnPhase = "await";
      log(g, `Auction started for ${tileShortName(g.board[tileId])}.`);
      g.seq += 1;
      return g;
    });
    playRichup("bid"); // auction started
  }

  /** Resolve an auction: the highest bidder buys the property (Richup log
      wording), or it stays with the bank when nobody bid. Richup
      re-checks affordability at close: a winner who can no longer afford
      the bid loses the sale ("auction-ended-no-bids") — no fallback to
      the second-highest bidder. */
  function finishAuction(g: GameState, a: { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number; history: { bidder: number; amount: number }[] }) {
    if (a.bidder !== null && a.bid > 0) {
      const win = g.players[a.bidder];
      if (win.money >= a.bid) {
        win.money -= a.bid;
        g.tiles[a.tile].owner = a.bidder;
        log(g, `${win.name} bought ${tileShortName(g.board[a.tile])} by auction for ${fmt(a.bid)}.`);
      } else {
        log(g, `No sale — ${win.name} could not afford ${fmt(a.bid)} for ${tileShortName(g.board[a.tile])}.`);
      }
    } else {
      log(g, `No bids — ${tileShortName(g.board[a.tile])} stays with the bank.`);
    }
    g.pending = null;
    g.turnPhase = endLandingPhase(g);
  }

  /** A bid/pass in the auction. `actorId` (when given) must be the auction's
      current bidder — a stale bot timer can never bid/pass for the wrong
      player (e.g. the human) because the check runs inside the updater
      against the latest state. */
  function auctionAct(action: "bid2" | "bid10" | "bid100" | "pass", actorId?: number) {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "auction") return prev;
      const g = clone(prev);
      const a = g.pending as { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number; history: { bidder: number; amount: number }[] };
      if (actorId !== undefined && a.current !== actorId) return prev;
      const active = g.players.filter((p) => !p.bankrupt).map((p) => p.id);
      const bidder = g.players[a.current];
      if (action === "pass") {
        if (!a.passed.includes(a.current)) a.passed.push(a.current);
        log(g, `${bidder.name} passed in the auction.`);
      } else {
        const inc = action === "bid2" ? 2 : action === "bid10" ? 10 : 100;
        const newBid = a.bid + inc;
        // A bid the player cannot afford counts as a pass — returning the
        // unchanged state would leave the auction (and the bot whose turn it
        // is) stuck until the countdown rescued it. Richup allows bidding
        // your EXACT full balance (money < target rejects, not <=).
        if (bidder.money < newBid) {
          if (!a.passed.includes(a.current)) a.passed.push(a.current);
          log(g, `${bidder.name} passed in the auction.`);
        } else {
          a.bid = newBid;
          a.bidder = a.current;
          a.history.push({ bidder: a.current, amount: newBid });
          log(g, `${bidder.name} bid ${fmt(newBid)} for ${tileShortName(g.board[a.tile])}.`);
        }
      }
      // Advance to next player who has not passed and is not the current highest bidder.
      const remaining = active.filter((id) => !a.passed.includes(id) && id !== a.bidder);
      if (remaining.length === 0) {
        finishAuction(g, a);
        g.seq += 1;
        return g;
      }
      const curIdx = active.indexOf(a.current);
      let next = a.current;
      for (let i = 1; i <= active.length; i++) {
        const cand = active[(curIdx + i) % active.length];
        if (!a.passed.includes(cand) && cand !== a.bidder) { next = cand; break; }
      }
      a.current = next;
      g.seq += 1;
      return g;
    });
    if (action !== "pass") playRichup("bid"); // each bid placed
  }

  /** The "Sold in N… 🔨" countdown hit zero: close the auction with the
      highest bid so far (or no sale when nobody bid). */
  function auctionTimeout() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "auction") return prev;
      const g = clone(prev);
      const a = g.pending as { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number; history: { bidder: number; amount: number }[] };
      finishAuction(g, a);
      g.seq += 1;
      return g;
    });
  }

  function continueCard() {
    // Card-driven token moves show the blue pill at the top of the board.
    const g0 = gameRef.current;
    const card0 = g0?.pending?.type === "card" ? g0.pending.card : null;
    if (card0 && (card0.effect.type === "advance" || card0.effect.type === "moveTo" || card0.effect.type === "moveToTile")) {
      setCardMovePill({ text: card0.text, key: Date.now() });
    }
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "card") return prev;
      const g = clone(prev);
      const card = prev.pending.card;
      g.pending = null;
      applyCardEffect(g, g.turn, card);
      g.seq += 1;
      return g;
    });
  }

  /* ---- Build / mortgage ---- */
  function canBuild(g: GameState, tileId: number): boolean {
    const t = g.board[tileId];
    const s = g.tiles[tileId];
    if (t.kind !== "place" || t.group === undefined) return false;
    if (s.owner !== g.turn || s.mortgaged || s.houses >= 5) return false;
    if (!ownsFullSet(g, s.owner, t.group)) return false;
    // Richup: "You can't upgrade properties in sets that have mortgaged
    // properties in them." — any mortgaged tile in the set blocks building.
    if (groupTiles(g, t.group).some((id) => g.tiles[id].mortgaged)) return false;
    if (g.evenBuildOn) {
      const ids = groupTiles(g, t.group);
      const minH = Math.min(...ids.map((id) => g.tiles[id].houses));
      if (s.houses !== minH) return false;
    }
    return g.players[g.turn].money >= (t.houseCost ?? 0);
  }

  function buildHouse(tileId: number) {
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      if (!canBuild(g, tileId)) return prev;
      const t = g.board[tileId];
      g.players[g.turn].money -= t.houseCost ?? 0;
      g.tiles[tileId].houses += 1;
      log(g, `${g.players[g.turn].name} bought ${g.tiles[tileId].houses === 5 ? "a hotel" : "a house"} in ${tileShortName(t)}.`);
      g.seq += 1;
      return g;
    });
    playRichup("cityLevelUp");
  }

  function sellHouse(tileId: number) {
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const t = g.board[tileId];
      const s = g.tiles[tileId];
      if (t.kind !== "place" || t.group === undefined || s.owner !== g.turn || s.houses === 0) return prev;
      if (g.evenBuildOn) {
        const ids = groupTiles(g, t.group);
        const maxH = Math.max(...ids.map((id) => g.tiles[id].houses));
        if (s.houses !== maxH) return prev;
      }
      const wasHotel = s.houses === 5;
      s.houses -= 1;
      // Richup: downgrade refund is HALF the build cost, exact (not
      // floored) — house costs are even, so this equals the old floor.
      creditPlayer(g, g.turn, (t.houseCost ?? 0) / 2);
      log(g, `${g.players[g.turn].name} destroyed ${wasHotel ? "a hotel" : "a house"} in ${tileShortName(t)}.`);
      g.seq += 1;
      return g;
    });
    playRichup("cityLevelDown");
  }

  function toggleMortgage(tileId: number) {
    const wasMortgaged = gameRef.current?.tiles[tileId]?.mortgaged ?? false;
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const t = g.board[tileId];
      const s = g.tiles[tileId];
      const p = g.players[g.turn];
      if (s.owner !== g.turn || !g.mortgageOn) return prev;
      if (!s.mortgaged) {
        // Richup: "You can't mortgage properties of a set that has
        // buildings in it." — set-wide ban, not just this tile.
        if (t.kind === "place" && t.group !== undefined && setHasBuildings(g, t.group)) {
          log(g, "You can't mortgage properties of a set that has buildings in it.");
          g.seq += 1;
          return g;
        }
        if (s.houses > 0) return prev;
        s.mortgaged = true;
        creditPlayer(g, g.turn, Math.floor((t.price ?? 0) / 2));
        log(g, `${p.name} mortgaged ${tileShortName(t)} for ${fmt(Math.floor((t.price ?? 0) / 2))}.`);
      } else {
        // Richup: unmortgage = floor(floor(price/2) × 1.1) — 110% of the
        // mortgage value (differs by $1 from floor(price × 0.55) on odd
        // prices). Requires cash on hand.
        const cost = Math.floor(Math.floor((t.price ?? 0) / 2) * 1.1);
        if (p.money < cost) return prev;
        p.money -= cost;
        s.mortgaged = false;
        log(g, `${p.name} lifted the mortgage of ${tileShortName(t)} for ${fmt(cost)}.`);
      }
      g.seq += 1;
      return g;
    });
    playRichup(wasMortgaged ? "mortgageLift" : "mortgage");
  }

  /** Sell a property back to the bank (Richup's trash button): 50% of
      its price — $0 if mortgaged ("You won't get payback because the
      property is mortgaged"). Cannot sell while the SET has buildings:
      "Sell all buildings in this country before selling the property." */
  function sellProperty(tileId: number) {
    // Close the floating deed card — selling may start an auction, whose
    // modal must not open behind the card.
    setSelectedTile(null);
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const t = g.board[tileId];
      const s = g.tiles[tileId];
      if (s.owner !== g.turn) return prev;
      if (t.kind === "place" && t.group !== undefined && setHasBuildings(g, t.group)) {
        log(g, "Sell all buildings in this country before selling the property.");
        g.seq += 1;
        return g;
      }
      const wasMortgaged = s.mortgaged;
      const refund = wasMortgaged ? 0 : Math.floor((t.price ?? 0) / 2);
      s.owner = null;
      s.houses = 0;
      s.mortgaged = false;
      creditPlayer(g, g.turn, refund);
      log(g, wasMortgaged ? `${g.players[g.turn].name} sold ${tileShortName(t)} for $0 (mortgaged).` : `${g.players[g.turn].name} sold ${tileShortName(t)}.`);
      // Richup: a property sold back to the bank goes straight to auction —
      // but not while another decision (buy/card) is pending, or the
      // auction would swallow it.
      if (g.pending === null && g.auctionOn) {
        const active = g.players.filter((p) => !p.bankrupt).map((p) => p.id);
        g.pending = { type: "auction", tile: tileId, bid: 2, bidder: null, passed: [], current: active[0], history: [] };
        g.turnPhase = "await";
        log(g, `Auction started for ${tileShortName(t)}.`);
      }
      g.seq += 1;
      return g;
    });
  }

  /** The human files for bankruptcy (after the confirm modal). Voluntary
      bankruptcy: the creditor is the player's debtTo (if any) and the
      amount owed is their recorded debt; with no debt the creditor is
      null and nothing is recovered. The estate model in bankruptPlayer
      settles it; the turn passes on if the human was mid-turn. */
  function confirmBankruptcy() {
    setBankruptConfirm(null);
    setGame((prev) => {
      if (!prev || prev.winner !== null || prev.players[0].bankrupt) return prev;
      const g = clone(prev);
      const me = g.players[0];
      g.pending = null;
      bankruptPlayer(g, 0, me.debtTo, me.debt); // advances the turn itself when the human was mid-turn
      g.seq += 1;
      return g;
    });
  }

  /* ---- Trade ---- */
  /** Richup valuation (mc()): unmortgaged property = full price +
      houses × house cost, MORTGAGED = $0, pardon card = $50. `cards`
      is the number of pardon cards on this side of the trade. */
  function tradeValue(g: GameState, tiles: number[], cash: number, cards = 0): number {
    return tiles.reduce((sum, id) => sum + (g.tiles[id].mortgaged ? 0 : tileValue(g, id)), 0) + cash + cards * 50;
  }

  /** Pass 2 H2: re-validate a trade's terms against the CURRENT state
      before it executes. The human Confirm button is guarded by the
      modal's own stale/cash checks, but the bot-accept path used to apply
      stale terms raw — a property sold (or a house built) during the
      3–10s bot-answer window was silently handed over anyway, and the
      stale cash side could drive a balance negative, the only such route
      in the codebase. Returns a reason when the trade can no longer be
      made, null when it is still valid. */
  function tradeTermsInvalid(g: GameState, from: number, to: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number, giveCards = 0, getCards = 0): string | null {
    // Richup set-wide ban: if ANY city in an offered property's set has
    // buildings, the trade is invalid — not just a listed tile with houses.
    for (const id of giveTiles) {
      if (g.tiles[id].owner !== from) return "ownership changed";
      const t = g.board[id];
      if (t.kind === "place" && t.group !== undefined && setHasBuildings(g, t.group)) return "a property's set has buildings";
    }
    for (const id of getTiles) {
      if (g.tiles[id].owner !== to) return "ownership changed";
      const t = g.board[id];
      if (t.kind === "place" && t.group !== undefined && setHasBuildings(g, t.group)) return "a property's set has buildings";
    }
    if (giveCards > g.players[from].jailCards) return "does not hold that many Pardon cards";
    if (getCards > g.players[to].jailCards) return "does not hold that many Pardon cards";
    if (g.players[from].money < giveCash) return "a party cannot afford the cash side";
    if (g.players[to].money < getCash) return "a party cannot afford the cash side";
    // Richup one-sided cap (yc()): net value given − received may not
    // exceed 90% of (proposer's net worth + debt) — only when the
    // proposer gives more than they receive. The bound is very loose.
    const given = tradeValue(g, giveTiles, giveCash, giveCards);
    const received = tradeValue(g, getTiles, getCash, getCards);
    if (given > received) {
      const cap = 0.9 * (netWorthOf(g, from) + Math.max(0, g.players[from].debt));
      if (given - received > cap) return "This trade is too one-sided.";
    }
    return null;
  }

  function evaluateBotTrade(g: GameState, botId: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number, giveCards = 0, getCards = 0): boolean {
    // Pass 2 H2: never accept stale terms — the human may have sold a
    // listed property, built houses, or spent cash since the offer was
    // sent. (Offers addressed to a bot always come from the human, id 0.)
    if (tradeTermsInvalid(g, 0, botId, giveTiles, getTiles, giveCash, getCash, giveCards, getCards) !== null) return false;
    // Bot receives giveTiles + giveCash, gives away getTiles + getCash.
    const bot = g.players[botId];
    const received = tradeValue(g, giveTiles, giveCash, giveCards);
    const given = tradeValue(g, getTiles, getCash, getCards);
    if (bot.money - getCash < 100) return false;
    // Never give away a tile that completes the bot's own set, unless hugely overpaid.
    for (const id of getTiles) {
      const t = g.board[id];
      if (t.kind === "place" && t.group !== undefined) {
        const ids = groupTiles(g, t.group);
        const botOwns = ids.filter((x) => g.tiles[x].owner === botId).length;
        if (botOwns === ids.length && received < given * 1.6) return false;
      }
    }
    // Does what the bot receives complete a set for the bot?
    let completesSet = false;
    for (const id of giveTiles) {
      const t = g.board[id];
      if (t.kind === "place" && t.group !== undefined) {
        const ids = groupTiles(g, t.group);
        const after = ids.filter((x) => g.tiles[x].owner === botId || x === id).length;
        if (after === ids.length) completesSet = true;
      }
    }
    if (completesSet) return received >= given * 0.8;
    return received >= given * 1.15;
  }

  /** Returns false (moving nothing) when the terms no longer validate —
      see tradeTermsInvalid. Every execution path (human Confirm, bot
      answer, instant accept) goes through here, so a stale trade can
      never execute. Pardon cards move with the trade (giveCards/getCards
      counts, validated against what each side holds). Cash moves
      debt-aware: a debtor's takings first repay their creditor. */
  function applyTrade(g: GameState, from: number, to: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number, giveCards = 0, getCards = 0): boolean {
    if (tradeTermsInvalid(g, from, to, giveTiles, getTiles, giveCash, getCash, giveCards, getCards) !== null) return false;
    g.trades += 1;
    for (const id of giveTiles) g.tiles[id].owner = to;
    for (const id of getTiles) g.tiles[id].owner = from;
    if (giveCards > 0) { g.players[from].jailCards -= giveCards; g.players[to].jailCards += giveCards; }
    if (getCards > 0) { g.players[to].jailCards -= getCards; g.players[from].jailCards += getCards; }
    g.players[from].money -= giveCash;
    creditPlayer(g, from, getCash);
    g.players[to].money -= getCash;
    creditPlayer(g, to, giveCash);
    // Richup: "X accepted a trade created by Y" — no terms in the log line.
    log(g, `${g.players[to].name} accepted a trade created by ${g.players[from].name}`);
    return true;
  }

  /** Build a bot's counter-offer to an offer it just received (offerer's
      perspective in, bot's perspective out): the bot asks for ~20% more cash
      or pays ~20% less, or swaps in a different property it owns. Returns
      null when no sensible counter exists. */
  function buildBotCounter(g: GameState, botId: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number): { giveTiles: number[]; getTiles: number[]; giveCash: number; getCash: number; giveCards: number; getCards: number } | null {
    const bot = g.players[botId];
    const human = g.players[0];
    // Property swap: offer a different bot-owned, house-free property of
    // similar value instead of the first one the human asked for.
    const swapCandidates = g.board.filter((t) => g.tiles[t.id].owner === botId && !getTiles.includes(t.id) && g.tiles[t.id].houses === 0 && (t.price ?? 0) > 0);
    if (getTiles.length > 0 && swapCandidates.length > 0 && Math.random() < 0.4) {
      const asked = g.board[getTiles[0]];
      const best = [...swapCandidates].sort((a, b) => Math.abs((a.price ?? 0) - (asked.price ?? 0)) - Math.abs((b.price ?? 0) - (asked.price ?? 0)))[0];
      return { giveTiles: [best.id, ...getTiles.slice(1)], getTiles: [...giveTiles], giveCash: getCash, getCash: giveCash, giveCards: 0, getCards: 0 };
    }
    // Money adjustment: the bot asks for 20% more, or pays 20% less.
    if (giveCash > 0) {
      const want = Math.ceil(giveCash * 1.2);
      if (want <= human.money) return { giveTiles: [...getTiles], getTiles: [...giveTiles], giveCash: getCash, getCash: want, giveCards: 0, getCards: 0 };
    }
    if (getCash > 0) {
      return { giveTiles: [...getTiles], getTiles: [...giveTiles], giveCash: Math.floor(getCash * 0.8), getCash: giveCash, giveCards: 0, getCards: 0 };
    }
    if (human.money >= 50) return { giveTiles: [...getTiles], getTiles: [...giveTiles], giveCash: getCash, getCash: 50, giveCards: 0, getCards: 0 };
    return null;
  }

  function sendTradeOffer() {
    const g = gameRef.current;
    if (!g) return;
    const botId = tradeTo;
    // Counter-offer in an ongoing negotiation: it goes to the bot as a pending
    // trade for them to answer (the bot effect resolves it on their turn).
    if (negotiating) {
      const neg = negotiating;
      setGame((prev) => {
        if (!prev) return prev;
        const ng = clone(prev);
        ng.pending = { type: "tradeOffer", from: 0, to: botId, giveTiles: tradeGive, getTiles: tradeGet, giveCash: tradeGiveCash, getCash: tradeGetCash, giveCards: tradeGiveCards, getCards: tradeGetCards, negotiations: neg.negotiations, lastNegotiator: 0, botNegotiated: false, resumePhase: neg.resumePhase };
        ng.turnPhase = "await";
        ng.seq += 1;
        return ng;
      });
      setTradeResult(`Counter-offer sent to ${g.players[botId].name}.`);
      setNegotiating(null);
      setTradeOpen(false);
      setTradeGive([]); setTradeGet([]); setTradeGiveCash(0); setTradeGetCash(0); setTradeGiveCards(0); setTradeGetCards(0);
      return;
    }
    const ok = evaluateBotTrade(g, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash, tradeGiveCards, tradeGetCards);
    if (!ok) {
      // The bot may negotiate once with a counter-offer instead of declining.
      if (Math.random() < 0.45) {
        const counter = buildBotCounter(g, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash);
        if (counter) {
          setGame((prev) => {
            if (!prev) return prev;
            const ng = clone(prev);
            // Rebuild 19: no shelving — a counter-offer overwrites any
            // outstanding buy/card decision; the turn resumes at
            // "needRoll" when the trade resolves.
            ng.pending = { type: "tradeOffer", from: botId, to: 0, giveTiles: counter.giveTiles, getTiles: counter.getTiles, giveCash: counter.giveCash, getCash: counter.getCash, giveCards: counter.giveCards, getCards: counter.getCards, negotiations: 1, lastNegotiator: botId, botNegotiated: true, resumePhase: "needRoll" };
            ng.turnPhase = "await";
            ng.seq += 1;
            return ng;
          });
          setTradeResult(`${g.players[botId].name} sent a counter-offer — check it!`);
          // Pass 5: close the editor so the counter-offer action modal opens
          // at once (its render condition requires !tradeOpen); a stale
          // read-only view, if open, is cleared for the same reason.
          setTradeOpen(false);
          setViewTrade(null);
          setTradeGive([]); setTradeGet([]); setTradeGiveCash(0); setTradeGetCash(0); setTradeGiveCards(0); setTradeGetCards(0);
          playRichup("newTrade"); // counter-offer addressed to you
          return;
        }
      }
      setGame((prev) => {
        if (!prev) return prev;
        const ng = clone(prev);
        // Rebuild 18: a bot declining the human's offer was shown only in
        // the Trades panel — the game log had no line, so the decline was
        // invisible once the notice scrolled away. Same wording as the
        // human-decline log ("X declined a trade created by Y").
        log(ng, `${ng.players[botId].name} declined a trade created by ${ng.players[0].name}.`);
        ng.seq += 1;
        return ng;
      });
      setTradeResult(`${g.players[botId].name} declined the offer — not a fair deal for them.`);
      playRichup("tradeDecline"); // human offer declined outright
      return;
    }
    // Pass 2 H2: fresh terms should always validate, but check anyway —
    // applyTrade refuses stale terms, and this keeps the notice honest.
    const invalid = tradeTermsInvalid(g, 0, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash, tradeGiveCards, tradeGetCards) !== null;
    setGame((prev) => {
      if (!prev) return prev;
      const ng = clone(prev);
      if (!applyTrade(ng, 0, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash, tradeGiveCards, tradeGetCards)) {
        log(ng, `${ng.players[botId].name} declined a trade created by ${ng.players[0].name}.`);
      }
      ng.seq += 1;
      return ng;
    });
    setTradeResult(invalid ? `${g.players[botId].name} declined the offer — the terms are no longer valid.` : `${g.players[botId].name} accepted the trade!`);
    setTradeGive([]); setTradeGet([]); setTradeGiveCash(0); setTradeGetCash(0); setTradeGiveCards(0); setTradeGetCards(0);
    playRichup("tradeAccept"); // trade accepted
  }

  function acceptTradeOffer() {
    // The Trades panel notice must update the moment the trade completes —
    // it used to keep showing "X sent a counter-offer — check it!" after
    // the trade was already done. Read the pending offer first (setGame
    // clears it), then set the outcome text right after.
    const g0 = gameRef.current;
    const pend = g0?.pending;
    const toName = g0 && pend?.type === "tradeOffer" ? g0.players[pend.to].name : null;
    // Pass 2 H2: validate against live state before the notice is set —
    // a stale offer is declined, never applied.
    const invalid = g0 && pend?.type === "tradeOffer" ? tradeTermsInvalid(g0, pend.from, pend.to, pend.giveTiles, pend.getTiles, pend.giveCash, pend.getCash, pend.giveCards ?? 0, pend.getCards ?? 0) !== null : false;
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "tradeOffer") return prev;
      const g = clone(prev);
      const o = prev.pending;
      if (!applyTrade(g, o.from, o.to, o.giveTiles, o.getTiles, o.giveCash, o.getCash, o.giveCards ?? 0, o.getCards ?? 0)) {
        // Stale terms (sold property / built house / spent cash since the
        // offer was sent): decline instead of executing — same log line
        // as a normal decline, so the log stays consistent.
        log(g, `${g.players[o.to].name} declined a trade created by ${g.players[o.from].name}.`);
      }
      // Rebuild 19: no shelving — clear the offer and restore the
      // recorded resumePhase.
      g.pending = null;
      g.turnPhase = o.resumePhase ?? "needRoll";
      g.seq += 1;
      return g;
    });
    if (toName) setTradeResult(invalid ? "This trade can no longer be made — the terms changed." : `${toName} accepted the trade!`);
    setDismissedOffer(null);
    if (g0?.pending?.type === "tradeOffer" && !invalid) playRichup("tradeAccept"); // trade accepted
  }

  function declineTradeOffer() {
    const g0 = gameRef.current;
    const pend = g0?.pending;
    const toName = g0 && pend?.type === "tradeOffer" ? g0.players[pend.to].name : null;
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "tradeOffer") return prev;
      const g = clone(prev);
      const o = prev.pending;
      log(g, `${g.players[o.to].name} declined a trade created by ${g.players[o.from].name}.`);
      g.pending = null;
      g.turnPhase = o.resumePhase ?? "needRoll";
      g.seq += 1;
      return g;
    });
    if (toName) setTradeResult(`${toName} declined the trade.`);
    setDismissedOffer(null);
    playRichup("tradeDecline");
  }

  /** Open the "View trade" modal for the currently active trade (Trades
      panel row/eye). If the trade is already gone, Richup's toast. */
  function openTradeView() {
    const g = gameRef.current;
    const pend = g?.pending;
    if (!g || !pend || pend.type !== "tradeOffer") { showToast("This trade no longer exists."); return; }
    // Rebuild 17 #3: an incoming offer dismissed with the ✕ reopens as the
    // ACTION modal (Confirm/Negotiate/Decline), not the read-only view —
    // the read-only view has no answer buttons for an incoming offer, so
    // routing there would strand the offer with no way to answer it.
    if (pend.to === 0) { setDismissedOffer(null); return; }
    setViewTrade({ from: pend.from, to: pend.to, giveTiles: [...pend.giveTiles], getTiles: [...pend.getTiles], giveCash: pend.giveCash, getCash: pend.getCash, giveCards: pend.giveCards ?? 0, getCards: pend.getCards ?? 0 });
  }

  /** Neutral-close the incoming-offer "View trade" modal (Rebuild 17 #3):
      hides the modal ONLY — no decline log, no trade state change, no
      notice to the other party. The pending offer stays live; the
      Trades-panel row reopens it. Deliberately silent (other modals' ✕
      buttons play no sound either). */
  function dismissTradeOffer() {
    const g = gameRef.current;
    if (!g || g.pending?.type !== "tradeOffer" || g.pending.to !== 0) return;
    setDismissedOffer(tradeOfferKey(g.pending));
  }

  /** Delete one of the human's own sent trades (orange-red button in the
      View trade modal): clears the pending offer and resumes the turn.
      Richup logs the cancellation ("X canceled the trade with Y"). */
  function deleteTrade() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "tradeOffer" || prev.pending.from !== 0) return prev;
      const g = clone(prev);
      const o = prev.pending;
      log(g, `${g.players[0].name} canceled the trade with ${g.players[o.to].name}.`);
      g.pending = null;
      g.turnPhase = o.resumePhase ?? "needRoll";
      g.seq += 1;
      return g;
    });
    setViewTrade(null);
  }

  /** Parties that cannot afford a trade's cash side (Richup, V0 5:57):
      the read-only View trade lists one red line per such party, with
      their face icon, under "This trade cannot be made." */
  function tradeMoneyShortfalls(from: number, to: number, giveCash: number, getCash: number): { id: number; name: string; color: string }[] {
    if (!game) return [];
    const out: { id: number; name: string; color: string }[] = [];
    if (giveCash > game.players[from].money) out.push({ id: from, name: game.players[from].name, color: game.players[from].color });
    if (getCash > game.players[to].money) out.push({ id: to, name: game.players[to].name, color: game.players[to].color });
    return out;
  }
  function tradeValidationLines(lines: { id: number; name: string; color: string }[]) {
    if (lines.length === 0) return null;
    return (
      <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
        {lines.map((s) => (
          <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#EF4444", fontWeight: 700 }}>
            <FaceToken color={s.color} size={16} name={s.name} />
            <span>{s.name} does not have enough money to make the trade</span>
          </div>
        ))}
      </div>
    );
  }

  /** A bot's auction move. ROOT CAUSE of the auction soft-lock (verified
      twice with Auction ON): the auction's current bidder rotates among ALL
      players, but the main bot effect only runs for the player whose game
      turn it is — so when the current bidder was a bot on someone else's
      turn, nobody ever acted and the modal sat on "Waiting for Rahim to bid
      or pass…" forever. This helper is called by the dedicated auction
      effect below for ANY bot whose auction turn it is. The historyLen
      guard rejects stale calls: if the auction moved on since this move
      was scheduled, it does nothing (so a late timer can never bid/pass
      for the wrong player — e.g. the human). */
  function botAuctionMove(botId: number, historyLen: number) {
    const g = gameRef.current;
    if (!g || g.winner !== null) return;
    const pend = g.pending;
    if (!pend || pend.type !== "auction") return;
    if (pend.current !== botId) return;
    if (pend.history.length !== historyLen) return;
    const cur = g.players[botId];
    if (!cur || !cur.isBot || cur.bankrupt) return;
    const t = g.board[pend.tile];
    // Valuation: roughly the property price, double when it completes a set.
    const completes = t.kind === "place" && t.group !== undefined &&
      groupTiles(g, t.group).filter((id) => g.tiles[id].owner === botId).length === groupTiles(g, t.group).length - 1;
    const maxBid = Math.min(Math.floor((t.price ?? 0) * (completes ? 2 : 1.25)), cur.money - 80);
    if (pend.bid < maxBid && Math.random() < 0.7) {
      const r = Math.random();
      auctionAct(r < 0.55 ? "bid10" : r < 0.8 ? "bid2" : "bid100", botId);
    } else auctionAct("pass", botId);
  }

  /** A bot answers a pending trade offer addressed to it: accept if fair,
      counter once if it dislikes the offer, else decline. The `key` is the
      offer's identity (terms + negotiation count) captured when the answer
      was scheduled — if the pending offer changed meanwhile, do nothing, so
      a late timer can never answer the wrong offer. Used by botStep and by
      the dedicated trade-offer effect below. */
  function botAnswerTradeOffer(botId: number, key: string) {
    const g = gameRef.current;
    if (!g || g.winner !== null) return;
    const pend = g.pending;
    if (!pend || pend.type !== "tradeOffer" || pend.to !== botId) return;
    const nowKey = tradeOfferKey(pend);
    if (nowKey !== key) return;
    const bot = g.players[botId];
    if (!bot || !bot.isBot || bot.bankrupt) return;
    if (evaluateBotTrade(g, botId, pend.giveTiles, pend.getTiles, pend.giveCash, pend.getCash, pend.giveCards ?? 0, pend.getCards ?? 0)) { acceptTradeOffer(); return; }
    if (!pend.botNegotiated && Math.random() < 0.5) {
      const counter = buildBotCounter(g, botId, pend.giveTiles, pend.getTiles, pend.giveCash, pend.getCash);
      if (counter) {
        setGame((prev) => {
          if (!prev || prev.pending?.type !== "tradeOffer") return prev;
          const ng = clone(prev);
          ng.pending = { type: "tradeOffer", from: botId, to: 0, giveTiles: counter.giveTiles, getTiles: counter.getTiles, giveCash: counter.giveCash, getCash: counter.getCash, giveCards: counter.giveCards, getCards: counter.getCards, negotiations: (pend.negotiations ?? 0) + 1, lastNegotiator: botId, botNegotiated: true, resumePhase: pend.resumePhase ?? "needRoll" };
          ng.turnPhase = "await";
          ng.seq += 1;
          return ng;
        });
        // Keep the Trades panel notice current too — it must say "check
        // it!" while the counter is open, and accept/declineTradeOffer
        // overwrite it the moment the trade completes.
        setTradeResult(`${bot.name} sent a counter-offer — check it!`);
        // Pass 5: a stale read-only view (opened on the sent offer) would
        // hide the counter-offer modal behind it — clear it.
        setViewTrade(null);
        playRichup("newTrade"); // counter-offer addressed to you
        return;
      }
    }
    declineTradeOffer();
  }

  /** Identity of a pending trade offer (terms + negotiation count), used to
      reject stale bot answers. */
  function tradeOfferKey(pend: { from: number; to: number; giveTiles: number[]; getTiles: number[]; giveCash: number; getCash: number; giveCards?: number; getCards?: number; negotiations?: number }): string {
    return `${pend.from}:${pend.to}:${pend.giveTiles.join(",")}:${pend.getTiles.join(",")}:${pend.giveCash}:${pend.getCash}:${pend.giveCards ?? 0}:${pend.getCards ?? 0}:${pend.negotiations ?? 0}`;
  }

  /** Rebuild 19: bot debt resolution (called from botStep while the bot
      is in debt). Raises cash manually — sell houses (even-build order),
      mortgage, sell properties — and files bankruptcy when the debt
      exceeds the estate value, or when the balance is still negative
      after every asset is liquidated. ADAPTATION: Richup's server bot
      bankruptcy rule is unverifiable from the client bundle — the
      debt-exceeds-estate trigger is the clone's rule. */
  function botResolveDebt(botId: number) {
    setGame((prev) => {
      if (!prev || prev.winner !== null) return prev;
      const g = clone(prev);
      const bot = g.players[botId];
      if (bot.money >= 0 || bot.bankrupt) return prev;
      if (bot.debt > estateValue(g, botId)) {
        bankruptPlayer(g, botId, bot.debtTo, bot.debt);
        g.seq += 1;
        return g;
      }
      for (;;) {
        if (bot.money >= 0) break;
        // Sell houses first (even-build: only the max-house tile of a set).
        const housed = g.board.filter((t) => t.kind === "place" && g.tiles[t.id].owner === botId && g.tiles[t.id].houses > 0)
          .filter((t) => !g.evenBuildOn || t.group === undefined || g.tiles[t.id].houses === Math.max(...groupTiles(g, t.group).map((id) => g.tiles[id].houses)))
          .sort((a, b) => g.tiles[b.id].houses - g.tiles[a.id].houses);
        if (housed.length > 0) {
          const t = housed[0];
          const s = g.tiles[t.id];
          const wasHotel = s.houses === 5;
          s.houses -= 1;
          creditPlayer(g, botId, (t.houseCost ?? 0) / 2);
          log(g, `${bot.name} destroyed ${wasHotel ? "a hotel" : "a house"} in ${tileShortName(t)}.`);
          continue;
        }
        if (g.mortgageOn) {
          const mortgageable = g.board.filter((t) => (t.kind === "place" || t.kind === "transport" || t.kind === "utility") && g.tiles[t.id].owner === botId && !g.tiles[t.id].mortgaged && g.tiles[t.id].houses === 0 && (t.kind !== "place" || t.group === undefined || !setHasBuildings(g, t.group)))
            .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
          if (mortgageable.length > 0) {
            const t = mortgageable[0];
            g.tiles[t.id].mortgaged = true;
            creditPlayer(g, botId, Math.floor((t.price ?? 0) / 2));
            log(g, `${bot.name} mortgaged ${tileShortName(t)} for ${fmt(Math.floor((t.price ?? 0) / 2))}.`);
            continue;
          }
        }
        // Sell the cheapest unmortgaged property (a mortgaged one sells
        // for $0, so it raises nothing).
        const sellable = g.board.filter((t) => (t.kind === "place" || t.kind === "transport" || t.kind === "utility") && g.tiles[t.id].owner === botId && !g.tiles[t.id].mortgaged && (t.kind !== "place" || t.group === undefined || !setHasBuildings(g, t.group)))
          .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
        if (sellable.length > 0) {
          const t = sellable[0];
          g.tiles[t.id].owner = null;
          creditPlayer(g, botId, Math.floor((t.price ?? 0) / 2));
          log(g, `${bot.name} sold ${tileShortName(t)}.`);
          continue;
        }
        break;
      }
      if (bot.money < 0) {
        // Nothing left to raise and still in debt: bankrupt (the
        // creditor recovers min(remaining estate, debt) — usually $0
        // after full liquidation).
        bankruptPlayer(g, botId, bot.debtTo, bot.debt);
      }
      g.seq += 1;
      return g;
    });
  }

  /* ---- Bot automation ---- */
  function botStep() {
    const g = gameRef.current;
    if (!g || g.winner !== null || rolling) return;
    const cur = g.players[g.turn];
    if (!cur.isBot || cur.bankrupt) return;
    noteManualAct();

    if (g.pending) {
      const pend = g.pending;
      if (pend.type === "card") { continueCard(); return; }
      if (pend.type === "buy") {
        const t = g.board[pend.tile];
        const completes = t.kind === "place" && t.group !== undefined &&
          groupTiles(g, t.group).filter((id) => g.tiles[id].owner === cur.id).length === groupTiles(g, t.group).length - 1;
        const sensible = cur.money > (t.price ?? 0) + 200;
        if ((sensible && (completes || Math.random() < 0.75))) buyCurrent();
        else if (g.auctionOn) startAuction(pend.tile);
        else declineBuy();
        return;
      }
      if (pend.type === "auction") {
        if (pend.current !== cur.id) return; // waiting on the human (or another bot — the auction effect covers them)
        botAuctionMove(cur.id, pend.history.length);
        return;
      }
      if (pend.type === "tradeOffer") {
        if (pend.to === cur.id) botAnswerTradeOffer(cur.id, tradeOfferKey(pend));
        return;
      }
      return;
    }

    // Rebuild 19: a bot in debt cannot roll or end its turn — it must
    // raise cash first (sell houses, mortgage, sell property), and it
    // files bankruptcy when its debt exceeds its estate value (it can
    // never repay). This is the bot-side debt resolution; the human does
    // the same steps manually from the deed panel / Trades panel.
    if (cur.money < 0) { botResolveDebt(cur.id); return; }

    if (g.turnPhase === "jailAction") {
      if (cur.jailCards > 0) useJailCard();
      else if (cur.money > 600) payJailFine();
      else jailRoll();
      return;
    }
    if (g.turnPhase === "needRoll") {
      if (!g.botActed) {
        // Build up to 3 houses in one turn (one per property in a set
        // the bot owns, if affordable). Pick the tiles on a scratch
        // clone; each buildHouse() re-checks canBuild against the latest
        // state when its updater runs, so a stale pick is a safe no-op.
        // One house PER PROPERTY per turn: a tile picked once is excluded
        // from later picks this turn, so with Even build OFF the bot can
        // no longer stack all 3 houses on a single tile.
        const picks: number[] = (() => {
          const sim = clone(g);
          const out: number[] = [];
          const used = new Set<number>();
          for (let k = 0; k < 3; k++) {
            const t = sim.board.find((x) => x.kind === "place" && x.group !== undefined && !used.has(x.id) && canBuild(sim, x.id));
            if (!t) break;
            used.add(t.id);
            sim.players[sim.turn].money -= t.houseCost ?? 0;
            sim.tiles[t.id].houses += 1;
            out.push(t.id);
          }
          return out;
        })();
        if (picks.length > 0) {
          for (const id of picks) buildHouse(id);
          setGame((prev) => { if (!prev) return prev; const ng = clone(prev); ng.botActed = true; ng.seq += 1; return ng; });
          return;
        }
        // Try to offer a trade to the human for a missing set piece.
        // CAPPED: a bot may send at most one offer per 3 of its own turns
        // (verified spam: Karim sent a fresh cash-only offer on almost
        // every turn, ~11 declines in one game). The offer must also be
        // genuinely fair — 2x the piece's price for a set-completing
        // piece, never a lowball — and the bot keeps 200$ back.
        const offer = (() => {
          const lastOffer = (g.botLastTradeTurn ?? {})[cur.id] ?? -99;
          if ((cur.turns ?? 0) - lastOffer < 3) return null;
          for (let grp = 0; grp < 8; grp++) {
            const ids = groupTiles(g, grp);
            const mine = ids.filter((id) => g.tiles[id].owner === cur.id);
            if (mine.length === ids.length - 1) {
              const missing = ids.find((id) => g.tiles[id].owner !== cur.id);
              if (missing !== undefined && g.tiles[missing].owner === 0) {
                const price = g.board[missing].price ?? 0;
                const cash = Math.min(Math.floor(price * 2), cur.money - 200);
                if (cash >= Math.floor(price * 1.5) && Math.random() < 0.6) return { missing, cash };
              }
            }
          }
          return null;
        })();
        if (offer) {
          setGame((prev) => {
            if (!prev) return prev;
            const ng = clone(prev);
            ng.botActed = true;
            ng.botLastTradeTurn = { ...(prev.botLastTradeTurn ?? {}), [cur.id]: prev.players[cur.id].turns ?? 0 };
            ng.pending = { type: "tradeOffer", from: cur.id, to: 0, giveTiles: [], getTiles: [offer.missing], giveCash: offer.cash, getCash: 0, negotiations: 0, lastNegotiator: null, botNegotiated: false, resumePhase: "needRoll" };
            ng.turnPhase = "await";
            log(ng, `${cur.name} created a trade with ${ng.players[0].name}.`);
            ng.seq += 1;
            return ng;
          });
          playRichup("newTrade"); // bot-initiated offer addressed to you
          return;
        }
        setGame((prev) => { if (!prev) return prev; const ng = clone(prev); ng.botActed = true; ng.seq += 1; return ng; });
        return;
      }
      doRoll();
      return;
    }
    if (g.turnPhase === "done") { endTurn(); return; }
  }

  useEffect(() => {
    if (!game) return;
    const cur = game.players[game.turn];
    if (!cur.isBot || game.winner !== null) return;
    // Bots play at a human pace: a thinking pause before every bot action
    // (roll, buy/decline, end turn), varied each turn (1.7–2.8s) so it never
    // looks robotic. Decisions and rules are unchanged; a full bot turn is
    // ~8–12s, comfortably inside the 3:00 timer.
    botTimer.current = setTimeout(botStep, 1700 + Math.random() * 1100);
    return () => { if (botTimer.current) clearTimeout(botTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq, game?.turnPhase]);

  // Auction bot turns: the auction's current bidder rotates among ALL
  // players, not just the player whose game turn it is, so the main bot
  // effect above never fires for a bot whose auction turn comes on
  // someone else's game turn. Without this effect the auction stalls
  // forever on "Waiting for X to bid or pass…" (verified soft-lock).
  useEffect(() => {
    if (!game || game.winner !== null) return;
    const pend = game.pending;
    if (!pend || pend.type !== "auction") return;
    const cur = game.players[pend.current];
    if (!cur || !cur.isBot || cur.bankrupt) return;
    const historyLen = pend.history.length;
    const t = setTimeout(() => botAuctionMove(cur.id, historyLen), 1800 + Math.random() * 1400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq, game?.turnPhase]);

  // Pending trade offers addressed to a bot (e.g. the human's counter-offer)
  // are never answered by the main bot effect either — it only runs for the
  // game-turn player, and the human's turn is "await" while the offer is
  // pending, so the game would sit there forever. Answer them here.
  useEffect(() => {
    if (!game || game.winner !== null) return;
    const pend = game.pending;
    if (!pend || pend.type !== "tradeOffer") return;
    const to = game.players[pend.to];
    if (!to || !to.isBot || to.bankrupt) return;
    const key = tradeOfferKey(pend);
    const t = setTimeout(() => botAnswerTradeOffer(to.id, key), 3000 + Math.random() * 7000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq, game?.turnPhase]);

  // Auction liveness: record when the auction last advanced, so the
  // turn-clock backstop can tell a stuck auction from a slow one.
  useEffect(() => {
    const pend = game?.pending;
    if (pend?.type === "auction") {
      const key = `${pend.history.length}:${pend.current}`;
      if (auctionKeyRef.current !== key) {
        auctionKeyRef.current = key;
        auctionLastActRef.current = Date.now();
      }
    } else {
      auctionKeyRef.current = "";
    }
  });

  // Sound: dice rattle (looped) whenever a roll starts (human or bot — both
  // use doRoll/jailRoll); stop it when the dice settle.
  useEffect(() => {
    if (rolling) playSound("dice");
    // Do NOT stop here: the rattle must keep running through the token
    // hops after the dice settle — the hopPending effect below stops it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolling]);

  // Turn clock tick (500ms): detect a new turn -> finalize the old clock
  // (bank refill) and start the new one; at zero auto-play the human's
  // turn (bots act on their own timer). After 2 consecutive auto-acted
  // turns the player is REMOVED — human: the timed-out overlay; bot:
  // properties return to the bank via bankruptPlayer(g, id, null, 0)
  // (ADAPTATION: removal is not bankruptcy, but that helper already
  // returns properties to the bank and advances the turn).
  useEffect(() => {
    if (!game || game.winner !== null) return;
    const iv = setInterval(() => {
      const g = gameRef.current;
      if (!g || g.winner !== null) return;
      // Auction backstop: if an auction has seen no bid/pass for 60s it is
      // stuck (bots act in ~2s, the "Sold in" countdown gives the human
      // 10s) — force-close it with the highest bid so far instead of
      // stalling forever. Checked on every tick, not only at zero.
      if (g.pending?.type === "auction" && auctionLastActRef.current > 0 && Date.now() - auctionLastActRef.current > 60000) {
        auctionTimeout();
        return;
      }
      const c = clockRef.current;
      if (!c || c.turn !== g.turn) {
        if (c) finishClockForTurn(Date.now());
        startClockForTurn(g.turn, g.players[g.turn]?.money < 0);
        return;
      }
      const left = Math.max(0, c.deadlineMs - Date.now());
      setTurnLeftMs(left);
      if (left > 0) return;
      const cur = g.players[g.turn];
      autoActedRef.current[g.turn] = (autoActedRef.current[g.turn] ?? 0) + 1;
      finishClockForTurn(Date.now());
      if (autoActedRef.current[g.turn] >= 2) {
        autoActedRef.current[g.turn] = 0;
        if (g.turn === 0) setTimedOut(true);
        const removedId = g.turn;
        setGame((prev) => {
          if (!prev || prev.winner !== null) return prev;
          const ng = clone(prev);
          bankruptPlayer(ng, removedId, null, 0);
          log(ng, `${ng.players[removedId].name} was removed for running out of time`);
          ng.seq += 1;
          return ng;
        });
        return;
      }
      if (!cur.isBot) {
        if (g.turnPhase === "needRoll") doRoll();
        else if (g.turnPhase === "done") tryEndTurn();
        else if (g.turnPhase === "jailAction") jailRoll();
        else if (g.turnPhase === "await" && g.pending?.type === "buy") {
          if (g.auctionOn) startAuction(g.pending.tile);
          else declineBuy();
        }
        else if (g.turnPhase === "await" && g.pending === null) {
          // Defensive backstop: "await" with no pending decision should
          // be unreachable — but if it is ever reached, end the turn
          // instead of resetting the deadline forever.
          setGame((prev) => {
            if (!prev || prev.turnPhase !== "await" || prev.pending !== null) return prev;
            const ng = clone(prev);
            log(ng, `${ng.players[ng.turn].name}'s turn was restored — no payment or decision was outstanding.`);
            ng.turnPhase = "done";
            ng.seq += 1;
            return ng;
          });
        }
        // A human in debt is left alone at zero — they may still be
        // selling properties to raise the money; tryEndTurn/doRoll refuse
        // while the balance is negative, and the bankruptcy button is
        // available. The clock restarts on the next tick, so the game
        // never stalls on the timer.
      }
    }, 500);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.turn, game?.winner]);

  // Sound: gameOverWin when the human (or their team) wins, gameOverLose
  // otherwise. (Bankruptcy itself is playerOut, from the snapshot effect.)
  const gameOverSoundRef = useRef(false);
  useEffect(() => {
    if (!game) return;
    if (game.winner !== null && !gameOverSoundRef.current) {
      gameOverSoundRef.current = true;
      playRichup(game.winner === 0 ? "gameOverWin" : "gameOverLose");
    }
    if (game.winner === null) gameOverSoundRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq, game?.winner]);

  // Loading-screen tips rotate while the overlay is up (Richup).
  useEffect(() => {
    if (!loading) return;
    const t = setInterval(() => setLoadingTip((v) => (v + 1) % LOADING_TIPS.length), 1200);
    return () => clearInterval(t);
  }, [loading]);

  // Dice: the 3D cube itself shows the tumble, so the shown faces are the real
  // rolled values from the moment the roll starts (set in doRoll/jailRoll);
  // when not rolling, keep them in sync with the game state.
  useEffect(() => {
    if (!rolling && game) setDiceShow(game.dice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolling]);

  // First-time hint cards: shown in the right panel until dismissed (localStorage).
  // Read on mount only, so the server render and first client render match.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("monopoly-hints");
      const d = raw ? JSON.parse(raw) : {};
      if (!d.trade) setHintTrade(true);
      if (!d.property) setHintProperty(true);
    } catch {
      setHintTrade(true);
      setHintProperty(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restore the remembered name + appearance on mount (Richup prefills the last-used name).
  useEffect(() => {
    try {
      const n = localStorage.getItem("monopoly-name");
      if (n) setPlayerName(n);
      const a = localStorage.getItem("monopoly-appearance");
      if (a !== null) {
        const idx = Number(a);
        if (idx >= 0 && idx < APPEARANCE_COLORS.length) setAppearance(idx);
      }
      if (localStorage.getItem("monopoly-sound") === "off") {
        soundOnRef.current = false;
        setSoundOn(false);
      }
      const v = localStorage.getItem("monopoly-volume");
      if (v !== null) {
        const n = Number(v);
        if (!Number.isNaN(n) && n >= 0 && n <= 1) { volumeRef.current = n; setVolume(n); }
      }
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // hopPending: a token is still GLIDING toward its destination.
  // Landing modals (card / pay) wait for this, so no modal can cut the
  // glide short mid-journey. (Declared up here, before the effects,
  // because the Escape effect below uses it.)
  const hopPending = glideActive;

  // R19 yourTurn: a short 880 Hz blip when the human's turn starts,
  // repeating every 60s until they roll (or the turn ends). No sound for
  // plain turn changes to another player.
  const yourTurnTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (yourTurnTimerRef.current) { clearInterval(yourTurnTimerRef.current); yourTurnTimerRef.current = null; }
    if (!game || game.winner !== null) return;
    if (game.turn === 0 && !game.players[0]?.isBot && (game.turnPhase === "needRoll" || game.turnPhase === "jailAction")) {
      playRichup("yourTurn");
      yourTurnTimerRef.current = setInterval(() => playRichup("yourTurn"), 60000);
    }
    return () => { if (yourTurnTimerRef.current) { clearInterval(yourTurnTimerRef.current); yourTurnTimerRef.current = null; } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.turn, game?.turnPhase, game?.winner]);

  // Dice rattle runs through the token hops, not just the roll: stop it
  // only once the dice have settled AND every token finished hopping.
  useEffect(() => {
    if (!rolling && !hopPending) stopSound("dice");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolling, hopPending]);
  // R19: no token-landing pip — Richup plays NO sound for landing on a
  // tile in general (the old 624 Hz pip was unpinned video guesswork).

  // Surprise/Treasure card banner (Richup): a tile-anchored tooltip over
  // the tile the card was drawn on — text-only + X, auto-hides after
  // 4000ms for BOTH human and bot draws (the X clears the timer via the
  // cleanup below). The small blue card-move pill is separate and stays.
  useEffect(() => {
    if (!game || game.pending?.type !== "card") return;
    const c = game.pending.card;
    setCardBanner({ deck: game.pending.deck, title: c.title, text: c.text, key: Date.now(), tile: game.players[game.turn]?.pos ?? 0 });
    playRichup("bonusCard"); // drew a Surprise/Treasure card
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.pending]);
  useEffect(() => {
    if (!cardBanner) return;
    const t = setTimeout(() => setCardBanner(null), 4000);
    return () => clearTimeout(t);
  }, [cardBanner]);

  // Human card: no blocking centred modal anymore (every card effect is
  // automatic — no card ever asks the player to choose), so once the token
  // hop finishes the card applies itself and the side banner is the only
  // presentation. Bots resolve cards in botStep.
  useEffect(() => {
    if (!game || game.pending?.type !== "card" || hopPending) return;
    const cur = game.players[game.turn];
    if (!cur || cur.isBot) return;
    const t = setTimeout(() => continueCard(), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.pending, hopPending]);

  // Card-advance pill clears after ~3.5s.
  useEffect(() => {
    if (!cardMovePill) return;
    const t = setTimeout(() => setCardMovePill(null), 3500);
    return () => clearTimeout(t);
  }, [cardMovePill]);

  // Escape closes the topmost dismissible layer first: the bankruptcy
  // confirmation, then the Board maps modal (lobby only), then the trade
  // modals (NEUTRAL close only — Escape must never decline a trade; the
  // incoming-offer modal dismisses and is reopenable from the Trades row),
  // then the floating deed card. Trade modals sit above the deed card
  // (zIndex 50 vs 25), so they are handled before it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (bankruptConfirm !== null) { setBankruptConfirm(null); return; }
      if (mapModal) { setMapModal(false); return; }
      // Pass 5: same handlers as each trade modal's ✕ — neutral only.
      // The editor is topmost when it coexists with the read-only view
      // (it renders later, same zIndex), so it goes first; the pending
      // modal cannot coexist with either (!tradeOpen && !viewTrade).
      if (tradeOpen) { setTradeOpen(false); setNegotiating(null); setTradePicking(false); return; }
      if (viewTrade) { setViewTrade(null); return; }
      const pend = game?.pending;
      if (pend?.type === "tradeOffer" && pend.to === 0 && dismissedOffer !== tradeOfferKey(pend)) { dismissTradeOffer(); return; }
      if (selectedTile !== null) setSelectedTile(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bankruptConfirm, game, hopPending, mapModal, selectedTile, tradeOpen, viewTrade, dismissedOffer]);

  // Tokens (guti): R19 SINGLE 300ms glide through every intermediate
  // tile centre — a float tile index animated with requestAnimationFrame,
  // easeOutCubic (1-(1-t)^3, the JS approximation of
  // cubic-bezier(.1,0,0,1)), rendering the token at the interpolated
  // point along the board path. NO vertical hop. Long jumps (card moves,
  // >12 steps forward) TELEPORT. While moving the token scales 1.25x
  // and pulses opacity 1<->.75 every .75s (.token-moving); on landing a
  // 1000ms ripple (.token-ripple) marks the tile.
  useEffect(() => {
    if (!game) return;
    const moves: { id: number; from: number; steps: number; to: number }[] = [];
    for (const p of game.players) {
      if (p.bankrupt) continue;
      const cur = glidePosRef.current[p.id] ?? p.pos;
      const steps = ((p.pos - cur) % 40 + 40) % 40;
      if (steps === 0) { glidePosRef.current[p.id] = p.pos; continue; }
      if (steps > 12) { glidePosRef.current[p.id] = p.pos; continue; } // card teleport
      moves.push({ id: p.id, from: cur, steps, to: p.pos });
    }
    setGlidePos({ ...glidePosRef.current });
    if (moves.length === 0) { setGlideActive(false); return; }
    setGlideActive(true);
    const startMs = performance.now();
    const DURATION = 300;
    let raf = 0;
    const frame = (now: number) => {
      const t = Math.min(1, (now - startMs) / DURATION);
      const e = 1 - Math.pow(1 - t, 3); // easeOutCubic
      for (const m of moves) glidePosRef.current[m.id] = (m.from + m.steps * e) % 40;
      setGlidePos({ ...glidePosRef.current });
      if (t < 1) {
        raf = requestAnimationFrame(frame);
        return;
      }
      for (const m of moves) glidePosRef.current[m.id] = m.to;
      setGlidePos({ ...glidePosRef.current });
      setGlideActive(false);
      setRipple({ tile: moves[moves.length - 1].to, key: Date.now() });
      setTimeout(() => setRipple(null), 1000);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq]);

  // Money deltas: floating + / - beside the balance for ~2s (no counting digits).
  // Richup: a POSITIVE delta sits ABOVE the balance (green) and a NEGATIVE
  // delta BELOW it (red) — both can show at once (V0 4:40, V1 9:40, V2
  // 44:15, V3 1:12). A second money change within 2s replaces only its own
  // slot, so the other side stays visible.
  useEffect(() => {
    if (!game) return;
    const changes: { id: number; diff: number }[] = [];
    for (const p of game.players) {
      const prev = prevMoney.current[p.id];
      if (prev !== undefined && prev !== p.money) changes.push({ id: p.id, diff: p.money - prev });
      prevMoney.current[p.id] = p.money;
    }
    if (changes.length === 0) return;
    setDeltas((prev) => {
      const next = { ...prev };
      for (const c of changes) {
        const slot = c.diff >= 0 ? "pos" : "neg";
        next[c.id] = { ...next[c.id], [slot]: { amount: c.diff, key: Date.now() + c.id } };
      }
      return next;
    });
    playSound("coin");
    const t = setTimeout(() => setDeltas({}), 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq]);

  // R19 Richup event sounds from the game-state snapshot (log lines are
  // newest-first, so game.log[0] is the latest line). Jail entry and
  // Vacation LANDING -> suspended (NOT the skipped turn itself, which is
  // silent); a tile going unowned -> owned -> purchase; a new bankruptcy
  // (or removal) -> playerOut; passing/landing on Start -> generalEarn.
  // No sound for plain turn changes or landing on a tile in general.
  useEffect(() => {
    if (!game) return;
    const snap = {
      turn: game.turn,
      inJail: game.players.map((p) => p.inJail),
      skipTurn: game.players.map((p) => p.skipTurn),
      bankrupt: game.players.map((p) => p.bankrupt),
      owners: game.board.map((t) => game.tiles[t.id].owner),
    };
    const prev = eventSnapshotRef.current;
    eventSnapshotRef.current = snap;
    if (!prev) return;
    const jailEntry = snap.inJail.some((v, i) => v && !prev.inJail[i]);
    const newBankrupt = snap.bankrupt.some((v, i) => v && !prev.bankrupt[i]);
    // A buy: a tile goes from unowned to owned. Suppressed on bankruptcy
    // (tiles move to the creditor then — playerOut already marks that).
    const bought = !newBankrupt && snap.owners.some((o, i) => o !== null && prev.owners[i] === null);
    // Vacation LANDING (skipTurn newly set) -> suspended; the later
    // skipped turn itself is silent.
    const vacationLand = snap.skipTurn.some((v, i) => v && !prev.skipTurn[i]);
    if (jailEntry || vacationLand) playRichup("suspended");
    if (bought) playRichup("purchase");
    if (newBankrupt) playRichup("playerOut");
    // Start reward: "landed on Start and received $300" / "passed through
    // Start and received $200" (log lines from movePlayer).
    if (/Start and received|passed through Start/.test(game.log[0] ?? "")) playRichup("generalEarn");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq]);

  // Net worth history: one snapshot per completed turn, plus a final snapshot
  // when the game ends (the start snapshot is seeded in startGame).
  useEffect(() => {
    if (!game) return;
    setNetWorth((prev) => {
      const balances = game.players.map((p) => p.money);
      const lastBalances = game.players.map((p) => { const arr = prev[p.id] ?? []; return arr[arr.length - 1]; });
      if (lastBalances[0] !== undefined && lastBalances.every((b, i) => b === balances[i])) return prev;
      const next: Record<number, number[]> = { ...prev };
      for (const p of game.players) next[p.id] = [...(next[p.id] ?? []), p.money];
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.totalTurns, game?.winner]);

  // Landed tile: brief white ring outline when a player lands (never a
  // solid fill — the player's presence is shown by their token only).
  useEffect(() => {
    if (!game || game.winner !== null) return;
    const cur = game.players[game.turn];
    if (!cur) return;
    setGlowTiles(new Set([cur.pos]));
    const t = setTimeout(() => setGlowTiles(new Set()), 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq]);

  // Trade glow: all tiles of a group involved in an offered trade flood lime-green.
  useEffect(() => {
    if (!game || game.pending?.type !== "tradeOffer") return;
    const o = game.pending;
    const ids = [...o.giveTiles, ...o.getTiles];
    const groups = new Set(ids.map((id) => game.board[id].group).filter((g) => g !== undefined));
    const glow = new Set<number>();
    for (const t of game.board) {
      if (t.kind === "place" && t.group !== undefined && groups.has(t.group)) glow.add(t.id);
    }
    setGlowTiles(glow);
    const t = setTimeout(() => setGlowTiles(new Set()), 2000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.pending]);

  const div: Division = game ? (game.boardMap === "classic" ? CLASSIC_DIVISION : game.boardMap === "all" ? ALL_DIVISION : getDivision(game.divisionId)) : (boardMap === "classic" ? CLASSIC_DIVISION : boardMap === "all" ? ALL_DIVISION : getDivision(divisionId));
  const current = game ? game.players[game.turn] : null;
  const humanTurn = !!game && !!current && !current.isBot && game.winner === null;

  // Rebuild 19 (Richup debt model): the current player's debt state.
  // Worker E wires these into the Roll / End-turn / Buy disabled states
  // (the buttons already disable on current.money < 0; these are the
  // named values for the tooltip). doRoll/tryEndTurn/endTurn enforce the
  // same gate in logic, so the buttons are never the only guard.
  const inDebt = !!game && !!current && current.money < 0;
  const shortBy = inDebt ? -current.money : 0;
  const debtTooltip = inDebt ? `You're ${fmt(shortBy)} short. Sell, mortgage or trade.` : undefined;

  // Rebuild 19: bail requires cash on hand — the Pay button is disabled
  // while the player cannot afford the $50 (Richup: tooltip
  // "You're $X short of the $50 bail."). No auto-liquidation. The jail
  // roll button is likewise disabled while the balance is negative.
  const jailFineDisabled = !!game && !!current && current.money < JAIL_FINE;

  // Lobby preview: the host + bots as players on the chosen board (tokens sit at START).
  const lobbyPlayers: Player[] = [
    { id: 0, name: playerName.trim() || "You", color: APPEARANCE_COLORS[appearance], isBot: false, money: startCash, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, skipTurn: false, bankrupt: false, turns: 0, debtTo: null, debt: 0 },
    ...lobbyBots.map((b, i) => ({ id: i + 1, name: b.name, color: b.color, isBot: true, money: startCash, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, skipTurn: false, bankrupt: false, turns: 0, debtTo: null, debt: 0 })),
  ];
  const lobbyBoard = boardMap === "classic" ? buildClassicBoard() : boardMap === "all" ? buildAllDivisionsBoard() : buildBoard(getDivision(divisionId));
  const lobbyView = {
    board: lobbyBoard,
    tiles: Array.from({ length: 40 }, () => ({ owner: null as number | null, houses: 0, mortgaged: false })),
    players: lobbyPlayers,
    vacationCashOn,
    vacationPot: 0, // Richup starts the pot at $0 (was seeded at $50)
  };
  const totalLobbyPlayers = 1 + lobbyBots.length;

  /** Start Game from the lobby: Richup needs at least two players to start. */
  function tryStartGame() {
    if (totalLobbyPlayers < 2) {
      setStartTip(true);
      setTimeout(() => setStartTip(false), 3500);
      return;
    }
    setStartTip(false);
    saveIdentity();
    startGame();
  }


  function tileSide(tileId: number): "top" | "bottom" | "left" | "right" | "corner" {
    const pos = boardPos(tileId);
    if (pos.row === 1 && pos.col > 1 && pos.col < 11) return "top";
    if (pos.row === 11 && pos.col > 1 && pos.col < 11) return "bottom";
    if (pos.col === 1 && pos.row > 1 && pos.row < 11) return "left";
    if (pos.col === 11 && pos.row > 1 && pos.row < 11) return "right";
    return "corner";
  }
  /** Floating deed card position (Richup): a tooltip ABOVE the clicked
      tile, centred on the tile's centre x, 10px gap (width 14rem via
      .deed-card-pop, clamped inside the board). Top-half tiles get the
      deed BELOW instead — above them there is not enough board height
      and the card would clip off the top of the viewport. */
  function deedPosition(tileId: number): React.CSSProperties {
    const pos = boardPos(tileId);
    const c = tileCentrePct(tileId);
    const CORNER_W = 1.5;
    const EDGE_W = 1;
    const TOTAL_W = 2 * CORNER_W + 9 * EDGE_W; // 12
    const trackStart = (n: number) => (n === 1 ? 0 : CORNER_W + (n - 2) * EDGE_W);
    const trackWidth = (n: number) => (n === 1 || n === 11 ? CORNER_W : EDGE_W);
    const topEdgePct = (trackStart(pos.row) / TOTAL_W) * 100;
    const bottomEdgePct = ((trackStart(pos.row) + trackWidth(pos.row)) / TOTAL_W) * 100;
    const base: React.CSSProperties = {
      left: `clamp(0px, calc(${c.x}% - 7rem), calc(100% - 14rem))`,
      maxHeight: "76%",
      overflowY: "auto",
    };
    if (pos.row >= 6) return { ...base, bottom: `calc(${100 - topEdgePct}% + 10px)` };
    return { ...base, top: `calc(${bottomEdgePct}% + 10px)` };
  }

  /* Board grid shared by the lobby preview and the game: the 40 tiles plus a
     centre cell supplied by the caller (appearance picker / dice + Start in
     the lobby, dice + buttons + log in the game). The `game` parameter is any
     board view — the live game or the lobby's preview object. */
  function boardGrid(
    game: { board: Tile[]; tiles: TileState[]; players: Player[]; vacationCashOn: boolean; vacationPot: number; turn?: number },
    centre: React.ReactNode,
    interactive: boolean,
    // Richup appearance screen: the whole board is dimmed by a dark
    // translucent overlay while the player picks an appearance, so the
    // tiles show through faintly behind the picker instead of a solid
    // panel with bright tiles around it.
    dimBoard = false,
  ) {
    return (
      <div className={(!joined || showAppearance) ? "board board-picker" : "board"}>
            {game.board.map((tile) => {
              const pos = boardPos(tile.id);
              const st = game.tiles[tile.id];
              const owner = st.owner !== null ? game.players[st.owner] : null;
              const isGlow = glowTiles.has(tile.id);
              const side = tileSide(tile.id);
              // Richup: the owner label is a FULL outer-edge strip in the
              // owner's player colour (Rebuild 14: the videos prove the
              // full-edge strip — this reverses the Rebuild 9 1/3-pill
              // design). Houses sit on the strip. Unowned tiles show no
              // label and no group-colour line.
              // Vacation gets NO label (Rebuild 11): the old green label
              // rendered for the unowned Vacation tile and sat directly
              // behind the "Vacation" text as a green blob — that was the
              // blob, not the palm (the palm has no circle and its glow
              // was already removed). Vacation's green identity comes
              // from the palm itself and the green pot-amount text.
              // Richup: NO colour-group bar, NO owner strip. Ownership is
              // a full-tile radial wash in the owner's colour (soft-light)
              // + an inset glow when highlighted; a full set pulses 2.5s.
              const ownerColor = owner ? owner.color : null;
              const ownerId = owner?.id ?? null;
              // Contrast-adaptive house-glyph colour (black on light
              // owner colours, else white).
              const glyphColor = ownerColor ? (isLightHex(ownerColor) ? "#111" : "#fff") : "#fff";
              const isFullSet = ownerId !== null && tile.group !== undefined &&
                game.board.filter((t) => t.kind === "place" && t.group === tile.group)
                  .every((t) => game.tiles[t.id].owner === ownerId && !game.tiles[t.id].mortgaged);
              // Price pill: the BARE number (the .price-pill class adds "$"
              // via :after) — shown on purchasable tiles even when owned.
              const pillValue = tile.price !== undefined ? String(tile.price) : tile.kind === "tax" ? (tile.name === "Income Tax" ? null : "75") : null;
              // Player highlights — rings/glows only, never a solid fill:
              // click an avatar -> ring the tile that player stands on (their
              // colour); hover a player row -> glow every tile they own.
              const clickPlayer = highlightedPlayer !== null ? game.players[highlightedPlayer] : null;
              const isClickTile = clickPlayer !== null && highlightedPlayer !== null && Math.round(glidePos[highlightedPlayer] ?? clickPlayer.pos) % 40 === tile.id;
              const hoverColor = hoveredPlayer !== null ? game.players[hoveredPlayer]?.color : null;
              const isHoverOwned = hoveredPlayer !== null && st.owner === hoveredPlayer;
              const tileShadow = [
                isClickTile && clickPlayer ? `0 0 0 3px ${clickPlayer.color}, 0 0 18px 4px ${clickPlayer.color}` : null,
                isHoverOwned && hoverColor ? `0 0 0 2px ${hoverColor}, 0 0 16px 3px ${hoverColor}` : null,
                // R19 owner-wash inset glow (see .tile-owner-highlight in
                // globals.css — merged here because the inline shadow
                // below would override that class's box-shadow).
                isClickTile && ownerColor ? `inset 0 0 5em 1em ${ownerColor}` : null,
              ].filter(Boolean).join(", ") || undefined;
              const isVertical = side === "left" || side === "right";
              const shortName = tileShortName(tile);
              // Fluid type: all sizes are in cqw, so they scale with the board
              // (up to 900px on desktop) instead of spilling out. The /6.8
              // divisor converts "px at a 680px board" to cqw — the ratio is
              // scale-invariant, so names still fit at any board size.
              // A tile is only ~54px at 680px: horizontal names get ~47px of
              // width, so the font must fit one line (avg glyph ~0.58em for
              // Nunito bold) — the old 86/len put 11-char names exactly at
              // the limit, so "Mohammadpur" wrapped mid-word. 76/len leaves
              // real margin.
              const namePx = Math.min(10.5, Math.max(6.5, 76 / Math.max(1, shortName.length)));
              const nameFont = `${(namePx / 6.8).toFixed(2)}cqw`;
              // Rotated vertical labels run along the tile's full height
              // (~50px usable now that the price pill no longer sits at the
              // bottom corner covering the label's end), so the font is
              // sized from the name length at ~0.58em per glyph and the
              // whole name always fits. Cap raised 8.5 -> 10 so short
              // names read bigger (the user asked for bigger names).
              const vFontPx = Math.min(10, 50 / (Math.max(1, shortName.length) * 0.58));
              // (pillValue is defined above the token sizing — the token cap needs it.)
              // The price pill sits on the OUTER edge, CENTRED along it
              // (top edge for the top row, bottom edge for the bottom
              // row). It renders only on unowned tiles, so it never
              // paints over the owner strip. (The vertical pill is
              // positioned separately below.)
              const pillStyle: React.CSSProperties =
                side === "top" ? { top: "0.46cqw", left: "50%", transform: "translateX(-50%)" } :
                { bottom: "0.46cqw", left: "50%", transform: "translateX(-50%)" };
              // No owner strip to clear anymore — the name sits centred
              // with a small uniform padding.
              const namePad: React.CSSProperties = { padding: "0.5cqw" };
              return (
                <div
                  key={tile.id}
                  className={`tile${isGlow ? " tile-glow" : ""}${tile.kind === "utility" ? " tile-utility" : ""}${st.mortgaged ? " tile-dimmed" : ""}`}
                  onClick={interactive ? (e) => { e.stopPropagation(); setHighlightedPlayer(null); setSelectedTile(selectedTile === tile.id ? null : tile.id); } : undefined}
                  style={{ gridRow: pos.row, gridColumn: pos.col, cursor: interactive ? "pointer" : "default", ...(tileShadow ? { boxShadow: tileShadow } : {}) }}
                  title={displayTileName(tile.name)}
                >
                  {/* Ownership wash: full-tile radial wash in the owner's
                      colour (soft-light), no edge strip. The pulse overlay
                      fires once (2.5s) when the owner completes the set. */}
                  {ownerColor && (
                    <div aria-hidden style={{ position: "absolute", inset: 0, zIndex: 1, backgroundColor: ownerColor, backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 70%)", backgroundBlendMode: "soft-light", pointerEvents: "none" }} />
                  )}
                  {ownerColor && isFullSet && (
                    <div aria-hidden style={{ position: "absolute", inset: 0, zIndex: 1, backgroundColor: ownerColor, backgroundBlendMode: "soft-light", pointerEvents: "none", animation: "ownerPulse 2.5s both" }} />
                  )}
                  {tile.kind === "go" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 2 }}>
                      <div style={{ background: "linear-gradient(180deg, #d9ff8a 0%, #a8ff3e 55%, #7ddf1a 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", fontWeight: 900, fontSize: "2.50cqw", letterSpacing: 1, filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))" }}>START</div>
                      <TileIcon glow="rgba(168, 255, 62, 0.35)" size="2.4cqw"><FastForwardGlyph size="2.4cqw" /></TileIcon>
                    </div>
                  )}
                  {tile.kind === "jail" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, zIndex: 2, padding: "0.30cqw" }}>
                      <div style={{ fontSize: "1.32cqw", color: "#9a9ab8", fontWeight: 700 }}>Passing by</div>
                      <TileIcon glow="rgba(207, 210, 232, 0.3)" size="4.5cqw"><JailBars size="4.5cqw" /></TileIcon>
                      <div style={{ fontSize: "1.47cqw", fontWeight: 800, color: "#fff" }}>In Prison</div>
                    </div>
                  )}
                  {tile.kind === "vacation" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, zIndex: 2 }}>
                      <TileIcon size="5.5cqw"><PalmGlyph size="5.5cqw" /></TileIcon>
                      <div style={{ fontSize: "1.62cqw", fontWeight: 800, color: "#fff" }}>Vacation</div>
                      {game.vacationCashOn && <div style={{ fontSize: "1.32cqw", fontWeight: 700, color: "#4ade80" }}>{`${fmt(game.vacationPot)} on hold`}</div>}
                    </div>
                  )}
                  {tile.kind === "gotojail" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, zIndex: 2 }}>
                      <TileIcon glow="rgba(230, 233, 245, 0.3)" size="5.0cqw"><SkullGlyph size="5.0cqw" /></TileIcon>
                      <div style={{ fontSize: "1.62cqw", fontWeight: 800, color: "#fff" }}>Go to prison</div>
                    </div>
                  )}
                  {tile.kind === "treasure" && !isVertical && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, zIndex: 2 }}>
                      <TileIcon glow="rgba(245, 166, 35, 0.4)" size="5.0cqw"><ChestGlyph size="5.0cqw" /></TileIcon>
                      <div style={{ fontSize: "1.62cqw", fontWeight: 800, color: "#f5a623" }}>Treasure</div>
                    </div>
                  )}
                  {tile.kind === "surprise" && !isVertical && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 2 }}>
                      <TileIcon glow="rgba(255, 95, 162, 0.4)" size="5.0cqw"><span style={{ background: "linear-gradient(180deg, #ffb3d1 0%, #ff5fa2 55%, #e83e8c 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", fontWeight: 900, fontSize: "5.0cqw", lineHeight: 1 }}>?</span></TileIcon>
                      <div style={{ fontSize: "1.62cqw", fontWeight: 800, color: "#ff5fa2" }}>Surprise</div>
                    </div>
                  )}
                  {tile.kind === "tax" && !isVertical && tile.name === "Income Tax" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, zIndex: 2, padding: "0.30cqw" }}>
                      <div style={{ fontSize: "1.15cqw", fontWeight: 800, color: "#fff", textAlign: "center", lineHeight: 1.1, whiteSpace: "nowrap" }}>Earnings Tax</div>
                      <TileIcon glow="rgba(198, 207, 230, 0.3)" size="3.4cqw"><TaxGlyph size="3.4cqw" /></TileIcon>
                      <div style={{ fontSize: "1.35cqw", fontWeight: 800, color: "#fff", lineHeight: 1 }}>%10</div>
                    </div>
                  )}
                  {tile.kind === "tax" && !isVertical && tile.name !== "Income Tax" && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, zIndex: 2, padding: "0.30cqw" }}>
                      <TileIcon glow="rgba(198, 207, 230, 0.3)" size="3.0cqw"><span style={{ color: "#c6cfe6", fontWeight: 900, fontSize: "3.0cqw", lineHeight: 1 }}>$</span></TileIcon>
                      {/* 1.1cqw so "Premium Tax" fits one line in a 54px tile —
                          the old 1.25cqw clipped to "…ry Tax". */}
                      <div style={{ fontSize: "1.1cqw", fontWeight: 700, color: "#fff", textAlign: "center", lineHeight: 1.1, overflowWrap: "break-word", wordBreak: "break-word", width: "100%", maxWidth: "100%", overflow: "hidden" }}>{displayTileName(tile.name)}</div>
                    </div>
                  )}
                  {(tile.kind === "place" || tile.kind === "transport" || tile.kind === "utility") && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, zIndex: 2, ...namePad }}>
                      {/* Richup houses: glyph + xN counter (hotel = hotel
                          glyph), contrast-adaptive on the owner colour. */}
                      {tile.kind === "place" && st.houses > 0 && !isVertical && (
                        <span key={st.houses} className="house-pop" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                          {st.houses === 5 ? <HotelGlyph size="1.35cqw" color={glyphColor} /> : (
                            <>
                              <HouseGlyph size="1.2cqw" color={glyphColor} />
                              {st.houses >= 2 && (
                                <span style={{ background: ownerColor ?? "#7c5cff", color: glyphColor, fontSize: "1.1cqw", fontWeight: 800, borderRadius: 999, padding: "0 0.35cqw", lineHeight: 1.5, whiteSpace: "nowrap" }}>× {st.houses}</span>
                              )}
                            </>
                          )}
                        </span>
                      )}
                      {/* City flag disc: 2rem circle, margin-block -1rem
                          (division boards have no flag — name only there). */}
                      {tile.kind === "place" && tile.flag && !isVertical && (
                        <div style={{ width: "2rem", height: "2rem", borderRadius: "50%", background: "rgba(255,255,255,0.12)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.1rem", marginBlock: "-1rem", flexShrink: 0 }}>{tile.flag}</div>
                      )}
                      {/* Transport/utility icons only on horizontal tiles: on a
                          vertical tile the icon + name cannot both fit in 54px
                          (vertical tiles get their upright icon on the inner
                          side, below). */}
                      {tile.kind === "transport" && !isVertical && <TileIcon glow="rgba(215, 217, 238, 0.35)" size="3.0cqw"><PlaneGlyph size="3.0cqw" /></TileIcon>}
                      {tile.kind === "utility" && !isVertical && <TileIcon glow="rgba(124, 196, 255, 0.4)" size="3.0cqw"><span style={{ fontSize: "3.0cqw", lineHeight: 1, color: "#7cc4ff" }}>⚡</span></TileIcon>}
                      {/* Horizontal tiles only: vertical tiles get a rotated
                          label below — the old vertical-rl columns clipped
                          mid-word on a 54px tile (verified: "Gazip…",
                          "Dhanmo…", "Mohammad pur"). */}
                      {!isVertical && (
                        <div
                          className="tile-name"
                          style={{
                            fontSize: nameFont, fontWeight: 700, color: "#fff", textAlign: "center", lineHeight: 1.15,
                            overflow: "hidden", maxHeight: "100%", maxWidth: "100%", overflowWrap: "break-word", marginBlock: 0, alignSelf: "auto",
                          }}
                        >{shortName}</div>
                      )}
                    </div>
                  )}
                  {/* Vertical tiles: the name as a ROTATED horizontal label.
                      A rotated label's length runs along the tile's full
                      height, so the font is sized from the name length and
                      the whole name always fits — no wrapping, no clipping,
                      no mid-word breaks. Cities read from their own side
                      (left column bottom-to-top, right column top-to-bottom);
                      SPECIAL tiles (transport/utility/tax/Treasure/Surprise)
                      read from the OPPOSITE side — Richup reverses them
                      (left-column Surprise and JFK Airport read from the
                      right, right-column Treasure reads from the left). */}
                  {isVertical && (tile.kind === "place" || tile.kind === "transport" || tile.kind === "utility" || tile.kind === "tax" || tile.kind === "treasure" || tile.kind === "surprise") && (
                    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2, pointerEvents: "none" }}>
                      <div className="tile-name" style={{ transform: `rotate(${tile.kind === "place" ? (side === "left" ? -90 : 90) : (side === "left" ? 90 : -90)}deg)`, whiteSpace: "nowrap", fontSize: `${(vFontPx / 6.8).toFixed(2)}cqw`, fontWeight: 700, color: "#fff", lineHeight: 1, marginBlock: 0, alignSelf: "auto", display: "flex", alignItems: "center", gap: 4 }}>
                        {tile.kind === "place" && st.houses > 0 && (
                          <span key={st.houses} className="house-pop" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 2 }}>
                            {st.houses === 5 ? <HotelGlyph size="1.35cqw" color={glyphColor} /> : (
                              <>
                                <HouseGlyph size="1.2cqw" color={glyphColor} />
                                {st.houses >= 2 && (
                                  <span style={{ background: ownerColor ?? "#7c5cff", color: glyphColor, fontSize: "1.1cqw", fontWeight: 800, borderRadius: 999, padding: "0 0.35cqw", lineHeight: 1.5, whiteSpace: "nowrap" }}>× {st.houses}</span>
                                )}
                              </>
                            )}
                          </span>
                        )}
                        <span>{shortName}</span>
                      </div>
                    </div>
                  )}
                  {/* Vertical city flag disc: upright on the inner side,
                      like the other vertical-tile icons. */}
                  {isVertical && tile.kind === "place" && tile.flag && (
                    <div style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", zIndex: 2, pointerEvents: "none", ...(side === "left" ? { right: "0.5cqw" } : { left: "0.5cqw" }) }}>
                      <div style={{ width: "2rem", height: "2rem", borderRadius: "50%", background: "rgba(255,255,255,0.12)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.1rem", flexShrink: 0 }}>{tile.flag}</div>
                    </div>
                  )}
                  {/* Vertical special tiles: the icon stays UPRIGHT on the
                      inner side (Richup: the name reads vertically but the
                      icon never rotates — the plane on JFK Airport, the chest
                      on Treasure, the "?" on Surprise). Cities have no icon. */}
                  {isVertical && tile.kind !== "place" && tile.kind !== "go" && tile.kind !== "jail" && tile.kind !== "vacation" && tile.kind !== "gotojail" && (
                    <div style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", zIndex: 2, pointerEvents: "none", ...(side === "left" ? { right: "0.5cqw" } : { left: "0.5cqw" }) }}>
                      {tile.kind === "transport" && <TileIcon glow="rgba(215, 217, 238, 0.35)" size="3.2cqw"><PlaneGlyph size="3.2cqw" /></TileIcon>}
                      {tile.kind === "utility" && <TileIcon glow="rgba(124, 196, 255, 0.4)" size="3.2cqw"><span style={{ fontSize: "3.2cqw", lineHeight: 1 }}>⚡</span></TileIcon>}
                      {tile.kind === "tax" && tile.name === "Income Tax" && (
                        <span style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                          <TileIcon glow="rgba(198, 207, 230, 0.3)" size="3.2cqw"><TaxGlyph size="3.2cqw" /></TileIcon>
                          <span style={{ fontSize: "1.3cqw", fontWeight: 800, color: "#fff" }}>%10</span>
                        </span>
                      )}
                      {tile.kind === "tax" && tile.name !== "Income Tax" && <TileIcon glow="rgba(198, 207, 230, 0.35)" size="3.2cqw"><span style={{ color: "#c6cfe6", fontWeight: 900, fontSize: "3.2cqw", lineHeight: 1 }}>$</span></TileIcon>}
                      {tile.kind === "treasure" && <TileIcon glow="rgba(245, 166, 35, 0.4)" size="3.2cqw"><ChestGlyph size="3.2cqw" /></TileIcon>}
                      {tile.kind === "surprise" && <TileIcon glow="rgba(255, 95, 162, 0.4)" size="3.2cqw"><span style={{ background: "linear-gradient(180deg, #ffb3d1 0%, #ff5fa2 55%, #e83e8c 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", fontWeight: 900, fontSize: "3.2cqw", lineHeight: 1 }}>?</span></TileIcon>}
                    </div>
                  )}
                  {pillValue !== null && side !== "corner" && !isVertical && (
                    <div className="price-pill" style={{ position: "absolute", zIndex: 3, whiteSpace: "nowrap", ...pillStyle }}>{pillValue}</div>
                  )}
                  {/* Vertical tiles: the price as a VERTICAL pill along the
                      OUTER edge (Richup does this — "140 $" / "180 $" run
                      vertically on the outer edge). The pill reads OPPOSITE
                      to the city name on the same column (left column
                      top-to-bottom, right column bottom-to-top). It is
                      ~60% tall and centred, and shows only on unowned
                      tiles, so it can never cover the rotated label's ends
                      or the house counter. */}
                  {/* Vertical price pill: ~60% tall and vertically CENTRED
                      on the outer edge (Pass 2: S1 Venice/Munich pills are
                      63–65% tall, centred — the old 33%-tall top-third pill
                      was wrong). Unowned-only, so it can never collide
                      with the house counter. */}
                  {pillValue !== null && side !== "corner" && isVertical && (
                    <div style={{ position: "absolute", zIndex: 3, top: "20%", height: "60%", width: "2.4cqw", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", ...(side === "left" ? { left: "0.30cqw" } : { right: "0.30cqw" }) }}>
                      <div className="price-pill" style={{ transform: `rotate(${side === "left" ? 90 : -90}deg)`, whiteSpace: "nowrap" }}>{pillValue}</div>
                    </div>
                  )}
                  {st.mortgaged && (
                    <div title="Mortgaged — no rent is collected on this tile" style={{ position: "absolute", top: "0.30cqw", right: "0.30cqw", zIndex: 7, background: "#f5c518", color: "#111", borderRadius: 999, width: "2.52cqw", height: "2.52cqw", minWidth: 14, minHeight: 14, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.47cqw", fontWeight: 900, lineHeight: 1, boxShadow: "0 0 0 1px rgba(0,0,0,0.45)" }}>▼</div>
                  )}
                </div>
              );
            })}

        {/* Token overlay (Richup): ONE absolute layer over the whole board
            — tokens glide along tile centres (see the glide effect), they
            do not live inside tiles. 2rem tokens at the tile centre,
            spread along the tile's side axis: 16px for <=4 tokens,
            max(16-(n-4),4) for 5+; offset (n-1)x(spacing/2) - spacingxi.
            Prison corner (in jail): x -= width/6, y += height/6. Current
            player's token scales 1.25, the highlighted token 1.5 +
            drop-shadow; while moving, .token-moving pulses opacity. */}
        <div style={{ gridRow: "1 / 12", gridColumn: "1 / 12", position: "relative", zIndex: 6, pointerEvents: "none" }}>
          {(() => {
            const byTile = new Map<number, { p: Player; f: number }[]>();
            for (const p of game.players) {
              if (p.bankrupt) continue;
              const f = glidePos[p.id] ?? p.pos;
              const t = ((Math.round(f) % 40) + 40) % 40;
              const arr = byTile.get(t) ?? [];
              arr.push({ p, f });
              byTile.set(t, arr);
            }
            const out: React.ReactNode[] = [];
            byTile.forEach((list, tileId) => {
              const n = list.length;
              const spacingPx = n <= 4 ? 16 : Math.max(16 - (n - 4), 4);
              const tSide = tileSide(tileId);
              const horizontal = tSide === "top" || tSide === "bottom" || tSide === "corner";
              list.forEach(({ p, f }, i) => {
                const c = floatCentre(f);
                const offPx = (n - 1) * (spacingPx / 2) - spacingPx * i;
                const offPct = (offPx / 820) * 100; // board natural width 820px
                let x = c.x;
                let y = c.y;
                if (horizontal) x += offPct; else y += offPct;
                // Prison corner: x -= width/6, y += height/6 (corner track
                // is 1.5/12 = 12.5% of the board, so width/6 = 12.5/6 %).
                if (tileId === 10 && p.inJail) { x -= 12.5 / 6; y += 12.5 / 6; }
                const isMoving = glideActive && Math.abs(f - Math.round(f)) > 0.001;
                const isHighlighted = highlightedPlayer === p.id;
                const isCurrent = game.turn === p.id;
                const scale = isMoving ? 1.25 : isHighlighted ? 1.5 : isCurrent ? 1.25 : 1;
                out.push(
                  <span
                    key={p.id}
                    className={isMoving ? "token-moving" : undefined}
                    style={{
                      position: "absolute", left: `${x}%`, top: `${y}%`,
                      transform: `translate(-50%, -50%) scale(${scale})`,
                      filter: isHighlighted ? "drop-shadow(0 0 6px rgba(255,255,255,0.9)) drop-shadow(0 0 12px rgba(255,255,255,0.5))" : undefined,
                      zIndex: 6, display: "inline-flex", pointerEvents: "none",
                    }}
                  >
                    <FaceToken color={p.color} size={32} name={p.name} />
                  </span>,
                );
              });
            });
            return out;
          })()}
          {ripple && (() => {
            const c = tileCentrePct(ripple.tile);
            return (
              <div key={ripple.key} className="token-ripple" style={{ position: "absolute", left: `${c.x}%`, top: `${c.y}%`, width: 32, height: 32, marginLeft: -16, marginTop: -16, borderRadius: "50%", border: "2px solid rgba(255,255,255,0.9)", pointerEvents: "none" }} />
            );
          })()}
        </div>

        {/* Dim overlay (lobby appearance state only): covers the whole
            board above the tiles (zIndex 1) but below the centre content
            (zIndex 2), so the board shows through dimmed behind the
            picker, like Richup's appearance screen. */}
        {dimBoard && (
          <div style={{ gridRow: "1 / 12", gridColumn: "1 / 12", position: "relative", zIndex: 1, background: "rgba(8, 8, 24, 0.75)", pointerEvents: "none" }} />
        )}

        {centre}
      </div>
    );
  }


  /* ============================== Render: landing ============================== */
  /* Richup home (from the user-saved homepage HTML): theme #130f1d, dice +
     wordmark + "Rule the economy", nickname field with a dice button, big
     Play button, All rooms / Create a private game, Discord link, How to play,
     footer links. Our MONOPOLY / BANGLADESH wordmark stays — no Richup logo art. */
  if (screen === "landing") {
    return (
      <div style={{ minHeight: "100vh", background: "linear-gradient(to right bottom, #130f1d, #1a0f1d)", display: "flex", flexDirection: "column", alignItems: "center", padding: "0 16px 48px", position: "relative", overflow: "hidden" }}>
        {/* Faint scattered money icons on the landing background (Richup). */}
        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" }}>
          {[
            { icon: "🏠", left: "6%", top: "12%", size: 34, rot: -12 },
            { icon: "💰", left: "88%", top: "10%", size: 30, rot: 10 },
            { icon: "✈️", left: "12%", top: "38%", size: 30, rot: -8 },
            { icon: "🃏", left: "84%", top: "36%", size: 32, rot: 14 },
            { icon: "🏦", left: "4%", top: "62%", size: 34, rot: 8 },
            { icon: "💳", left: "90%", top: "60%", size: 30, rot: -10 },
            { icon: "💡", left: "16%", top: "80%", size: 28, rot: 12 },
            { icon: "⚡", left: "82%", top: "82%", size: 30, rot: -6 },
            { icon: "❓", left: "30%", top: "8%", size: 28, rot: 6 },
            { icon: "👛", left: "68%", top: "6%", size: 30, rot: -14 },
            { icon: "🎲", left: "24%", top: "55%", size: 26, rot: 10 },
            { icon: "🏨", left: "74%", top: "48%", size: 30, rot: -8 },
          ].map((d, i) => (
            <span key={i} style={{ position: "absolute", left: d.left, top: d.top, fontSize: d.size, opacity: 0.07, transform: `rotate(${d.rot}deg)`, color: "#9a9ab8" }}>{d.icon}</span>
          ))}
        </div>
        <div style={{ width: "100%", maxWidth: 1100, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "18px 0" }}>
          {speakerButton(34)}
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => showToast("The Store is only available with an online account.")} style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid #2c2c5e", background: "#23234d", color: "#eef1f8", fontWeight: 700, fontSize: 13 }}>Store</button>
            <button onClick={() => showToast("Log in is only available for online play.")} style={{ padding: "9px 18px", borderRadius: 8, border: "1px solid #2c2c5e", background: "#23234d", color: "#eef1f8", fontWeight: 700, fontSize: 13 }}>Log in</button>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 18, textAlign: "center" }}>
          <div style={{ position: "relative", display: "flex", alignItems: "flex-end", justifyContent: "center", marginTop: 6, marginBottom: 4 }}>
            <div style={{ transform: "rotate(-8deg)", marginRight: -14, marginBottom: 10 }}><Die value={6} rolling={false} variant={1} size={64} /></div>
            <div style={{ transform: "rotate(2deg)", marginRight: -14, zIndex: 1 }}><Die value={3} rolling={false} variant={2} size={64} /></div>
            <div style={{ transform: "rotate(8deg)", marginBottom: 8 }}><Die value={4} rolling={false} variant={1} size={64} /></div>
            <div aria-hidden style={{ position: "absolute", left: "50%", bottom: -12, transform: "translateX(-50%)", width: 210, height: 26, borderRadius: "50%", background: "radial-gradient(ellipse at center, rgba(255,255,255,0.30) 0%, rgba(255,255,255,0) 70%)" }} />
          </div>
          <div style={{ fontSize: 54, fontWeight: 900, color: "#ffffff", letterSpacing: 2, lineHeight: 1, marginTop: 22 }}>MONOPOLY</div>
          <div style={{ fontSize: 15, letterSpacing: 10, color: "#a78bfa", fontWeight: 800, marginTop: 6 }}>BANGLADESH</div>
          <p style={{ color: "#c4b5fd", margin: "14px 0 0", fontSize: 15 }}>Rule the economy</p>

          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 26, width: 280 }}>
            <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} placeholder="Your nickname..." maxLength={32} style={{ flex: 1, minWidth: 0, padding: "12px 14px", borderRadius: 10, border: "1px solid #2c2c5e", background: "#1e1b4b", color: "#fff", fontSize: 16, textAlign: "center", fontWeight: 700 }} />
            <button onClick={randomNickname} title="Random nickname" aria-label="Random nickname" style={{ width: 46, height: 46, flexShrink: 0, borderRadius: 10, border: "1px solid #2c2c5e", background: "#1e1b4b", color: "#fff", fontSize: 20 }}>🎲</button>
          </div>
          <button onClick={() => enterLobby(false)} style={{ marginTop: 16, width: 280, padding: "24px 32px", fontSize: 32, fontWeight: 800, borderRadius: 10, border: "none", background: "linear-gradient(to left top, #6647e0, #8c47e0)", color: "#fff", position: "relative", overflow: "hidden" }}><span className="btn-shine" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "45%", background: "linear-gradient(90deg, rgba(0,0,0,0), rgba(255,255,255,0.25) 80%, rgba(0,0,0,0))", pointerEvents: "none" }} />» Play</button>
          <div style={{ display: "flex", gap: 12, marginTop: 16, width: 280 }}>
            <button onClick={() => setShowRooms((s) => !s)} style={{ flex: 1, padding: "12px 8px", borderRadius: 10, border: "1px solid #2c2c5e", background: "#23234d", color: "#eef1f8", fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>👥 All rooms</button>
            <button onClick={() => enterLobby(true)} style={{ flex: 1, padding: "12px 8px", borderRadius: 10, border: "1px solid #2c2c5e", background: "#23234d", color: "#eef1f8", fontWeight: 700, fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>🔑 Create a private game</button>
          </div>

          <a href="https://discord.gg/r6uJ6bq8ZH" target="_blank" rel="noopener noreferrer" title="Join the Discord" style={{ marginTop: 18, width: 44, height: 44, borderRadius: "50%", background: "#5865F2", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <DiscordGlyph size={24} />
          </a>

          {showRooms && (
            <div style={{ marginTop: 20, width: 420, maxWidth: "94vw", background: "#23234d", border: "1px solid #2c2c5e", borderRadius: 12, padding: 16, textAlign: "left" }}>
              <div style={{ fontWeight: 800, color: "#fff", fontSize: 15, marginBottom: 10 }}>Rooms</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#14142e", borderRadius: 10, padding: "12px 14px" }}>
                <FaceToken color={APPEARANCE_COLORS[appearance]} size={32} name={playerName.trim() || "You"} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: "#fff", fontSize: 14 }}>Monopoly Bangladesh — {boardMap === "classic" ? "Classic board" : boardMap === "all" ? "All Divisions" : `${getDivision(divisionId).name} board`}</div>
                  <div style={{ color: "#9a9ab8", fontSize: 12, marginTop: 2 }}>Host: {playerName.trim() || "You"} · 1/{maxPlayers} players · Room {roomCode}</div>
                </div>
                <button onClick={() => enterLobby(false)} style={{ ...btnPurple, padding: "9px 16px", fontSize: 13 }}>Join</button>
              </div>
              <p style={{ color: "#6f78a8", fontSize: 12, lineHeight: 1.5, margin: "10px 0 0" }}>Online rooms need a server — this version plays with bots. Create a private game to start your own room.</p>
            </div>
          )}
        </div>

        <div aria-hidden style={{ width: "100%", maxWidth: 1100, marginTop: 28, opacity: 0.5, pointerEvents: "none" }}>
          <svg viewBox="0 0 1100 70" width="100%" height="70" preserveAspectRatio="none" style={{ display: "block" }}>
            <g fill="#1a1430">
              <rect x="0" y="40" width="70" height="30" />
              <rect x="80" y="25" width="55" height="45" />
              <rect x="145" y="45" width="80" height="25" />
              <rect x="235" y="15" width="50" height="55" />
              <rect x="295" y="35" width="65" height="35" />
              <rect x="370" y="48" width="90" height="22" />
              <rect x="470" y="20" width="60" height="50" />
              <rect x="540" y="42" width="75" height="28" />
              <rect x="625" y="10" width="45" height="60" />
              <rect x="680" y="38" width="85" height="32" />
              <rect x="775" y="28" width="55" height="42" />
              <rect x="840" y="45" width="70" height="25" />
              <rect x="920" y="18" width="60" height="52" />
              <rect x="990" y="40" width="110" height="30" />
              <path d="M 430 70 L 430 45 A 20 20 0 0 1 470 45 L 470 70 Z" />
              <rect x="447" y="14" width="6" height="18" />
              <rect x="766" y="20" width="8" height="50" />
              <path d="M 762 20 A 8 8 0 0 1 778 20 Z" />
            </g>
            <g fill="#f5b942" opacity="0.5">
              <rect x="90" y="32" width="5" height="6" />
              <rect x="105" y="45" width="5" height="6" />
              <rect x="250" y="24" width="5" height="6" />
              <rect x="310" y="42" width="5" height="6" />
              <rect x="485" y="30" width="5" height="6" />
              <rect x="640" y="20" width="5" height="6" />
              <rect x="700" y="46" width="5" height="6" />
              <rect x="790" y="36" width="5" height="6" />
              <rect x="935" y="28" width="5" height="6" />
              <rect x="1010" y="48" width="5" height="6" />
            </g>
          </svg>
        </div>

        <div style={{ marginTop: 40, width: 680, maxWidth: "94vw", background: "#23234d", border: "1px solid #2c2c5e", borderRadius: 12, padding: 20 }}>
          <h3 style={{ margin: "0 0 6px", color: "#fff", fontSize: 17, textAlign: "center" }}>How to play</h3>
          {[
            { icon: "💵", color: "#81be97", title: "All players start with $1500.", sub: "" },
            { icon: "🎲", color: "#ffa1a1", title: "On your turn, roll the dice to move forward.", sub: "Got doubles? You'll have another turn!" },
            { icon: "🏨", color: "#ffdba1", title: "Purchase valuable places and grow your financial empire.", sub: "Once you own a place, other players will pay rent when they land on it." },
            { icon: "🏠", color: "#ffdba1", title: (<>Own a full place set?<br />Start building houses and hotels</>), sub: "Players will pay you a large amount of money when they land on places with buildings. Build hotels to maximize income and make other players lose their money." },
            { icon: "🚩", color: "#d49cff", title: "Be rich. Get richer. Do not bankrupt.", sub: "" },
          ].map((row, i) => (
            <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: "10px 0", borderBottom: i < 4 ? "1px solid #2c2c5e" : "none" }}>
              <span style={{ fontSize: 26, color: row.color, flexShrink: 0, lineHeight: 1.2 }}>{row.icon}</span>
              <div>
                <div style={{ color: "#fff", fontWeight: 800, fontSize: 15, lineHeight: 1.4 }}>{row.title}</div>
                {row.sub && <div style={{ color: "#9a9ab8", fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>{row.sub}</div>}
              </div>
            </div>
          ))}
          <p style={{ color: "#6f78a8", fontSize: 12, lineHeight: 1.6, margin: "12px 0 0" }}>Boards: one division, or All Divisions — one colour group per division. Passing START collects $200; landing exactly on START collects $300. Taxes feed the Vacation pot when Vacation cash is on.</p>
        </div>

        <div style={{ marginTop: 28, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", justifyContent: "center" }}>
            <a href="https://richup.io/info" target="_blank" rel="noopener noreferrer" style={{ color: "#9a9ab8", fontSize: 13, textDecoration: "none" }}>More Information</a>
            <a href="https://blog.richup.io/" target="_blank" rel="noopener noreferrer" style={{ color: "#9a9ab8", fontSize: 13, textDecoration: "none" }}>Blog</a>
            <a href="https://richup.io/terms-and-conditions" target="_blank" rel="noopener noreferrer" style={{ color: "#9a9ab8", fontSize: 13, textDecoration: "none" }}>Terms &amp; Conditions</a>
            <a href="https://richup.io/privacy-policy" target="_blank" rel="noopener noreferrer" style={{ color: "#9a9ab8", fontSize: 13, textDecoration: "none" }}>Privacy</a>
            <a href="https://richup.io/cookie-policy" target="_blank" rel="noopener noreferrer" style={{ color: "#9a9ab8", fontSize: 13, textDecoration: "none" }}>Cookies</a>
          </div>
          <div style={{ color: "#6f78a8", fontSize: 12 }}>Monopoly Bangladesh is not responsible for content created by players.</div>
        </div>
        <div style={{ position: "absolute", bottom: 10, left: 0, right: 0, display: "flex", justifyContent: "center", gap: 28, fontSize: 26, opacity: 0.12, pointerEvents: "none" }}>
          <span>🎲</span><span>🏠</span><span>✈️</span><span>🃏</span><span>💰</span><span>🏨</span>
        </div>

        {/* Loading overlay — Richup's "Loading game..." + rotating tip while entering a room. */}
        {loading && (
          <div style={{ position: "fixed", inset: 0, background: "#130f1d", zIndex: 90, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff" }}>Loading game...</div>
            <div key={loadingTip} style={{ fontSize: 13, color: "#9a9ab8" }}>💡 Tip&nbsp;&nbsp;{LOADING_TIPS[loadingTip]}</div>
          </div>
        )}
      </div>
    );
  }

  /* ============================== Render: lobby ============================== */
  if (!game) {
    const locked = !joined;
    return (
      <div className="lobby-root" style={{ background: "#0a0a1a", padding: "10px 12px 24px" }}>
        <style>{`
          .lobby-root { height: 100vh; height: 100dvh; overflow: hidden; }
          /* grid-template-rows: minmax(0, 1fr) is what makes the lobby fit:
             without an explicit row track the single implicit row is
             content-sized, so the right column grows to its full content
             height (~1100px), its overflow-y: auto never engages, and the
             settings sit below the fold. The 1fr row constrains every
             column to the viewport height, so each column scrolls
             internally and the page itself cannot scroll. */
          .rich-layout { display: grid; grid-template-columns: 1fr 2.4fr 0.8fr; grid-template-rows: minmax(0, 1fr); gap: 8px; align-items: stretch; max-width: 1900px; margin: 0 auto; padding: 0 6px; height: 100%; min-height: 0; overflow: hidden; }
          .rich-left { display: flex; flex-direction: column; gap: 12px; order: 1; min-width: 0; min-height: 0; overflow-y: auto; }
          .rich-centre { min-width: 0; order: 2; display: flex; flex-direction: column; align-items: center; position: relative; min-height: 0; overflow-y: auto; }
          .rich-right { display: flex; flex-direction: column; gap: 12px; order: 3; min-width: 0; min-height: 0; overflow-y: auto; }
          .board { display: grid; grid-template-columns: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); grid-template-rows: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); gap: 0; aspect-ratio: 1 / 1; width: 100%; max-width: min(1000px, 92vh); background: #0d0d24; }
          .board-centre > div { flex-shrink: 0; }
          .board-centre .centre-log { flex: 1 1 auto; min-height: 0; flex-shrink: 1; overflow-y: auto; overflow-x: hidden; }
          .tile { background: #2b2b57; color: #fff; border-radius: 6px; cursor: pointer; position: relative; padding: 0; z-index: 1; overflow: hidden; }
          @media (max-width: 1100px) {
            .rich-layout { grid-template-columns: 1fr; grid-template-rows: none; overflow-y: auto; }
            .rich-centre { order: 1; width: 100%; }
            .rich-right { order: 2; width: 100%; }
            .rich-left { order: 3; width: 100%; }
            .board { grid-template-columns: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); grid-template-rows: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); }
            .dice-wrap { transform: scale(0.68); transform-origin: top center; margin-bottom: -20px; height: 120px !important; }
            }
        `}</style>

        <div className="rich-layout">
          {/* LEFT SIDEBAR */}
          <div className="rich-left">
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: "6px 4px 0" }}>
              <div>
                <div style={{ fontSize: 28, fontWeight: 900, color: "#ffffff", letterSpacing: 0.5, lineHeight: 1 }}>MONOPOLY</div>
                <div style={{ fontSize: 11, letterSpacing: 4, color: "#a78bfa", fontWeight: 800, marginTop: 3 }}>BANGLADESH</div>
              </div>
              <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                <span title="Help" style={{ width: 26, height: 26, borderRadius: "50%", background: "#23234d", color: "#9a9ab8", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, cursor: "pointer" }} onClick={() => showToast("Buy places, charge rent, build houses — bankrupt everyone else to win.")}>?</span>
                {speakerButton(26)}
              </div>
            </div>
            <div style={{ background: "#23234d", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#a78bfa", textAlign: "center", marginBottom: 10 }}>Share this game</div>
              <div style={{ display: "flex", alignItems: "center", background: "#14142e", borderRadius: 8, padding: "2px 2px 2px 10px", gap: 6 }}>
                <span style={{ flex: 1, minWidth: 0, color: "#9a9ab8", fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{roomUrl}</span>
                <button onClick={copyInviteLink} title="Copy link" style={{ padding: "7px 9px", borderRadius: 6, border: "none", background: "transparent", color: "#c6cfe6", fontSize: 13 }}>⧉</button>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={copyInviteLink} style={{ flex: 1, padding: "9px 8px", borderRadius: 8, border: "none", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12 }}>{copied ? "Copied!" : "Copy"}</button>
                <button onClick={() => showToast("Room settings are on the right side of the lobby.")} style={{ flex: 1, padding: "9px 8px", borderRadius: 8, border: "none", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12 }}>⚙ View room settings</button>
              </div>
              <p style={{ color: "#6f78a8", fontSize: 11, lineHeight: 1.5, textAlign: "center", margin: "10px 0 0" }}>Everyone with the link will be able to join this game. If it has already started, they will join as spectators.</p>
            </div>
            <div style={{ background: "#23234d", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", minHeight: 320 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#a78bfa", textAlign: "center", marginBottom: 10 }}>Chat</div>
              <div style={{ flex: 1, overflowY: "auto", maxHeight: 260, display: "flex", flexDirection: "column", gap: 8 }}>
                {chatMessages.length === 0 ? (
                  <div style={{ color: "#6f78a8", fontSize: 12, textAlign: "center", marginTop: 20 }}>No messages yet</div>
                ) : (
                  chatMessages.map((m, i) => {
                    const sender = lobbyPlayers.find((p) => p.name === m.name);
                    return (
                      <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                        <FaceToken color={sender ? sender.color : "#55556e"} size={22} name={m.name} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ color: "#9a9ab8", fontSize: 11, marginBottom: 2 }}>{m.name}</div>
                          <div style={{ background: "#2e2e55", borderRadius: 8, padding: "7px 10px", color: "#fff", fontSize: 13, lineHeight: 1.4, wordBreak: "break-word" }}>{m.text}</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
{joined && (
              <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }}
                  placeholder="Say something..."
                  style={{ flex: 1, minWidth: 0, padding: "10px 12px", borderRadius: 8, border: "none", background: "#14142e", color: "#fff", fontSize: 13 }}
                />
                <button onClick={sendChat} style={{ width: 40, borderRadius: 8, border: "none", background: "#2a2a55", color: "#fff", fontSize: 15 }}>➤</button>
              </div>
              )}
              <div style={{ color: "#6f78a8", fontSize: 11, textAlign: "center", marginTop: 10 }}>Only game players can send chat messages</div>
            </div>
            <button onClick={() => setScreen("landing")} style={{ padding: "9px 14px", borderRadius: 8, border: "1px solid #2c2c5e", background: "#23234d", color: "#9a9ab8", fontWeight: 700, fontSize: 12 }}>← Back to home</button>
          </div>

          {/* CENTRE: BOARD + PRE-GAME */}
          <div className="rich-centre">
            <div style={{ position: "relative", width: "100%", maxWidth: "min(1000px, 92vh)", containerType: "inline-size" }}>
              {boardGrid(lobbyView, (
                <div className="board-centre" style={{ gridRow: "2 / 11", gridColumn: "2 / 11", position: "relative", zIndex: 2, background: (!joined || showAppearance) ? "transparent" : "#0d0d24", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, padding: "14px 12px 10px", textAlign: "center", overflow: "hidden", minHeight: 0 }}>
                  {(!joined || showAppearance) ? (
                    <>
                      <div className="appearance-title">Select your player appearance:</div>
                      <div className="appearance-grid">
                        {APPEARANCE_COLORS.map((c, i) => {
                          const taken = lobbyBots.some((b) => b.color === c);
                          return (
                            <button key={c} onClick={() => { if (!taken) setAppearance(i); }} disabled={taken} aria-label={`Appearance ${i + 1}`} className={`appearance-blob${appearance === i ? " appearance-selected" : ""}${taken ? " appearance-taken" : ""}`} style={{ color: c, border: "none", background: "transparent", padding: 0, outline: "none" }}>
                              <FaceToken color={c} size={48} name={`Appearance ${i + 1}`} flat={appearance !== i} />
                            </button>
                          );
                        })}
                      </div>
                      {joined ? (
                        <button onClick={() => setShowAppearance(false)} style={{ ...btnPurple, padding: "12px 24px", fontSize: 15 }}>Done</button>
                      ) : (
                        <button onClick={() => { saveIdentity(); setJoined(true); setShowAppearance(false); setLobbyLog([`${playerName.trim() || "You"} joined the game`, `Joined room ${roomCode}`]); }} style={{ ...btnPurple, padding: "12px 24px", fontSize: 15 }}>Join game →</button>
                      )}
                      <button onClick={() => showToast("More appearances are only available with an online account.")} style={{ background: "none", border: "none", color: "#a78bfa", fontWeight: 700, fontSize: 13 }}>🛒 Get more appearances</button>
                    </>
                  ) : (
                    <>
                      {/* Decorative dice: same reserved box as the game centre
                          (72px dice in a 140px wrap) so the tilted
                          cubes never cover the Start Game button below. */}
                      <div className="dice-wrap" style={{ display: "flex", gap: 28, marginTop: 6, flexShrink: 0, height: 140, alignItems: "center", justifyContent: "center" }}>
                        <Die value={3} rolling={false} variant={1} size={72} />
                        <Die value={4} rolling={false} variant={2} size={72} />
                      </div>
                      <div style={{ position: "relative", marginTop: 6 }}>
                        {startTip && (
                          <div style={{ position: "absolute", bottom: "calc(100% + 12px)", left: "50%", transform: "translateX(-50%)", width: 280, maxWidth: "80vw", background: "#fff", color: "#111827", fontSize: 13, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", zIndex: 5, textAlign: "left" }}>
                            You must have at least two players for the game to start.
                            <span style={{ position: "absolute", bottom: -6, left: "50%", marginLeft: -6, width: 12, height: 12, background: "#fff", transform: "rotate(45deg)" }} />
                          </div>
                        )}
                        <button onClick={tryStartGame} style={{ minWidth: 180, padding: "12px 20px", fontSize: 15, fontWeight: 800, borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff" }}>▶ Start Game</button>
                      </div>
                      <div style={{ fontSize: 13, color: "#9a9ab8" }}>Joined room {roomCode}</div>
                      <div className="centre-log" style={{ marginTop: 4, width: "100%", maxWidth: 460, flex: "1 1 auto", minHeight: 0, overflow: "hidden" }}>
                        {lobbyLog.slice(0, 9).map((l, i) => (
                          <div key={`${i}-${l}`} className="log-line" style={{ fontSize: 13, lineHeight: 1.6, color: i === 0 ? "#fff" : "#9a9ab8", fontWeight: i === 0 ? 800 : 400, opacity: [1, 0.75, 0.55, 0.4, 0.28, 0.18, 0.12, 0.08, 0.05][i] ?? 0.05, whiteSpace: "normal", overflowWrap: "break-word", overflow: "visible" }}>
                            {l}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ), false, !joined || showAppearance)}
            </div>
            <div style={{ marginTop: 8, fontSize: 11, color: "#6f78a8", textAlign: "center" }}>{boardMap === "classic" ? "Classic" : boardMap === "all" ? "All Divisions" : `${div.name} Division`} · {div.tagline}</div>
          </div>

          {/* RIGHT SIDEBAR */}
          <div className="rich-right">
            <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", textAlign: "center", marginBottom: 8 }}>Waiting for players...</div>
              {joined ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 6px", height: 52 }}>
                    <FaceToken color={APPEARANCE_COLORS[appearance]} size={36} name={playerName.trim() || "You"} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 5 }}>
                        {playerName.trim() || "You"}
                        <button onClick={() => setScreen("landing")} title="Leave room" style={{ border: "1px solid #3a3a5e", background: "transparent", color: "#9a9ab8", borderRadius: 6, fontSize: 12, fontWeight: 800, padding: "2px 6px", lineHeight: 1.4, flexShrink: 0, cursor: "pointer" }}>→]</button>
                        {/* Gold Host pill (Richup lobby, V0 1:09): gold text on
                            a dark-gold pill — was grey plain text. */}
                        <span className="host-badge">Host</span>
                      </div>
                    </div>
                    <button onClick={() => setShowAppearance(true)} style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #2c2c5e", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" }}>Change appearance</button>
                  </div>
                  {lobbyBots.map((b) => (
                    <div key={b.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 6px", height: 52 }}>
                      <FaceToken color={b.color} size={36} name={b.name} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", display: "flex", alignItems: "center", gap: 5 }}>
                          <span>🤖</span>{b.name}
                        </div>
                      </div>
                      <button onClick={() => { setLobbyBots((bots) => bots.filter((x) => x.name !== b.name)); addLobbyLog(`${b.name} left the game`); }} aria-label={`Remove ${b.name}`} style={{ width: 28, height: 28, borderRadius: "50%", border: "none", background: "#14142e", color: "#9a9ab8", fontSize: 13, fontWeight: 700 }}>✕</button>
                    </div>
                  ))}
                </>
              ) : (
                <div style={{ fontSize: 13, color: "#9a9ab8", textAlign: "center", padding: "8px 0" }}>Pick an appearance and join the game to see the players here.</div>
              )}
            </div>

            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#a78bfa", marginBottom: 8 }}>Game settings{locked && <span style={{ fontSize: 11, fontWeight: 600, color: "#9a9ab8", marginLeft: 8 }}>join the game to change</span>}</div>
              {settingsTip && (
                <div style={{ background: "#fff", color: "#111827", fontSize: 12, lineHeight: 1.5, padding: "8px 10px", borderRadius: 8, marginBottom: 10 }}>To change settings, first join the game</div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div onClick={() => { if (locked) flashSettingsTip(); }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, background: "#23234d", borderRadius: 10, padding: "12px 14px", opacity: locked ? 0.55 : 1, cursor: locked ? "not-allowed" : undefined }}>
                  <span style={{ fontSize: 14, color: "#eef1f8" }}>
                    Maximum players
                    <span style={{ display: "block", fontSize: 12, color: "#9a9ab8", marginTop: 2, lineHeight: 1.4 }}>How many players can join the game</span>
                  </span>
                  <select value={maxPlayers} disabled={locked} aria-disabled={locked ? true : undefined} onChange={(e) => {
                    const v = e.target.value;
                    if (locked) { flashSettingsTip(); return; }
                    if (v === "more") { showToast("More than 6 players isn't supported in this version."); return; }
                    const n = Number(v);
                    setMaxPlayers(n);
                    setLobbyBots((bots) => bots.slice(0, Math.max(0, n - 1)));
                  }} style={{ padding: "8px 10px", borderRadius: 8, background: "#12122b", color: "#fff", border: "1px solid #2c2c5e", fontWeight: 700, cursor: locked ? "not-allowed" : "pointer" }}>
                    {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                    <option value="more">More options...</option>
                  </select>
                </div>
                {toggleRow("Private room", privateRoom, setPrivateRoom, "Private rooms can be accessed using the room URL only", locked)}
                {toggleRow(<span>Allow bots to join <span style={{ background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontSize: 10, fontWeight: 800, borderRadius: 999, padding: "2px 7px", marginLeft: 4, verticalAlign: "middle" }}>Beta</span></span>, allowBots, (v) => toggleAllowBots(v), "Bots will join the game based on availability", locked)}
                {/* Board map — LOCKED pre-join like every other setting (Rebuild 13):
                    the row used to be bright and clickable before joining while the
                    other settings were dimmed, and picking a map actually changed the
                    board. The map IS changeable after joining: the settings panel stays
                    in the lobby once joined (`locked = !joined`), and startGame() builds
                    the board from the live divisionId/boardMap state, so a post-join
                    pick takes effect before the game starts — exactly like max players
                    or starting cash. (During the game itself "View room settings" is
                    only a toast, so the map can never change mid-game.) So the row is
                    dimmed, not-allowed and blocked pre-join, and fully usable after. */}
                <div onClick={() => { if (locked) flashSettingsTip(); }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, background: "#23234d", borderRadius: 10, padding: "12px 14px", opacity: locked ? 0.55 : 1, cursor: locked ? "not-allowed" : undefined }}>
                  <span style={{ fontSize: 14, color: "#eef1f8" }}>
                    Board map
                    <span style={{ display: "block", fontSize: 12, color: "#9a9ab8", marginTop: 2, lineHeight: 1.4 }}>Change map tiles, properties and stacks</span>
                  </span>
                  <button onClick={() => { if (locked) return; setMapModal(true); }} aria-disabled={locked ? true : undefined} style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid #2c2c5e", background: locked ? "#3f3f5e" : "#14142e", color: locked ? "#c9c9d8" : "#eef1f8", fontWeight: 700, fontSize: 13, whiteSpace: "nowrap", cursor: locked ? "not-allowed" : "pointer" }}>
                    {boardMap === "classic" ? "Classic" : boardMap === "all" ? "All Divisions" : getDivision(divisionId).name} &gt;
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#a78bfa", margin: "4px 0 8px" }}>Gameplay rules</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {toggleRow("x2 rent on full-set properties", doubleRentOn, setDoubleRentOn, "If a player owns a full property set, the base rent payment will be doubled", locked)}
                {toggleRow("Vacation cash", vacationCashOn, setVacationCashOn, "If a player lands on Vacation, all collected money from taxes and bank payments will be earned", locked)}
                {toggleRow("Auction", auctionOn, setAuctionOn, "If someone skips purchasing the property landed on, it will be sold to the highest bidder", locked)}
                {toggleRow("Don't collect rent while in prison", noRentInJail, setNoRentInJail, "Rent will not be collected when landing on properties whose owners are in prison", locked)}
                {toggleRow("Mortgage", mortgageOn, setMortgageOn, "Mortgage properties to earn 50% of their cost, but you won't get paid rent when players land on them", locked)}
                {toggleRow("Even build", evenBuildOn, setEvenBuildOn, "Houses and hotels must be built up and sold off evenly within a property set", locked)}
                <div onClick={() => { if (locked) flashSettingsTip(); }} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, background: "#23234d", borderRadius: 10, padding: "12px 14px", opacity: locked ? 0.55 : 1, cursor: locked ? "not-allowed" : undefined }}>
                  <span style={{ fontSize: 14, color: "#eef1f8" }}>
                    Starting cash
                    <span style={{ display: "block", fontSize: 12, color: "#9a9ab8", marginTop: 2, lineHeight: 1.4 }}>Adjust how much money players start the game with</span>
                  </span>
                  <select value={startCash} disabled={locked} aria-disabled={locked ? true : undefined} onChange={(e) => { if (locked) { flashSettingsTip(); return; } setStartCash(Number(e.target.value)); }} style={{ padding: "8px 10px", borderRadius: 8, background: "#12122b", color: "#fff", border: "1px solid #2c2c5e", fontWeight: 700, cursor: locked ? "not-allowed" : "pointer" }}>
                    {[500, 1000, 1500, 2000, 2500, 3000].map((v) => <option key={v} value={v}>{fmt(v)}</option>)}
                  </select>
                </div>
                {toggleRow("Randomize player order", randomOrder, setRandomOrder, "Randomly reorder players at the beginning of the game", locked)}
              </div>
            </div>

            <button onClick={copyInviteLink} style={{ padding: 13, borderRadius: 10, border: "none", background: "#22C55E", color: "#fff", fontWeight: 800, fontSize: 15 }}>
              {copied ? "✓ Link copied!" : "💚 Invite friends"}
            </button>
          </div>
        </div>

        {/* Board map picker — "Browse maps >" */}
        {mapModal && (
          <Modal title="Board maps" onClose={() => setMapModal(false)} pinFooter closeOnBackdrop>
            {/* Rebuild 17 #2: this list scrolls inside the panel while Done
                stays pinned below it — see Modal's pinFooter prop. */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: "1 1 auto", minHeight: 0, overflowY: "auto" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {DIVISIONS.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => { setDivisionId(d.id); setBoardMap("division"); }}
                    style={{
                      textAlign: "left", padding: 12, borderRadius: 10,
                      border: boardMap === "division" && divisionId === d.id ? "2px solid #7c5cff" : "2px solid #2c2c5e",
                      background: boardMap === "division" && divisionId === d.id ? "#2a2a55" : "#23234d",
                      color: "#eef1f8",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{d.name}{boardMap === "division" && divisionId === d.id ? "  ✓" : ""}</div>
                    <div style={{ color: "#9a9ab8", fontSize: 11, marginTop: 2 }}>22 places</div>
                  </button>
                ))}
              </div>
              {/* Rebuild 19: Classic is the DEFAULT board (Richup) — it
                  sits first in the map list, above the division boards. */}
              <button
                onClick={() => setBoardMap("classic")}
                style={{
                  textAlign: "left", padding: 12, borderRadius: 10,
                  border: boardMap === "classic" ? "2px solid #7c5cff" : "2px solid #2c2c5e",
                  background: boardMap === "classic" ? "#2a2a55" : "#23234d",
                  color: "#eef1f8",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>Classic{boardMap === "classic" ? "  ✓" : ""}</div>
                <div style={{ color: "#9a9ab8", fontSize: 12, marginTop: 2 }}>Richup&apos;s Classic board — Salvador to New York, 22 cities in 8 countries.</div>
              </button>
              <button
                onClick={() => setBoardMap("all")}
                style={{
                  textAlign: "left", padding: 12, borderRadius: 10,
                  border: boardMap === "all" ? "2px solid #7c5cff" : "2px solid #2c2c5e",
                  background: boardMap === "all" ? "#2a2a55" : "#23234d",
                  color: "#eef1f8",
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>All Divisions{boardMap === "all" ? "  ✓" : ""}</div>
                <div style={{ color: "#9a9ab8", fontSize: 12, marginTop: 2 }}>Flagship cities from all 8 divisions — one colour group per division.</div>
              </button>
              {boardMap === "all" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {ALL_DIVISION_GROUPS.map((g, gi) => (
                    <div key={g.division.id} style={{ display: "flex", alignItems: "center", gap: 8, background: "#23234d", borderRadius: 8, padding: "8px 10px" }}>
                      <span style={{ width: 12, height: 12, borderRadius: 3, background: GROUPS[gi].color, flexShrink: 0 }} />
                      <span style={{ fontWeight: 700, color: "#fff", fontSize: 12, minWidth: 80 }}>{g.division.name}</span>
                      <span style={{ color: "#9a9ab8", fontSize: 12 }}>{g.cities.join(" · ")}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button onClick={() => setMapModal(false)} style={{ ...btnPurple, width: "100%", padding: 11, marginTop: 10, flexShrink: 0 }}>Done</button>
          </Modal>
        )}
      </div>
    );
  }

  /* ============================== Render: game ============================== */
  const pending = game.pending;
  const selTile = selectedTile !== null ? game.board[selectedTile] : null;
  const selState = selectedTile !== null ? game.tiles[selectedTile] : null;
  // Pass 2 H4: the deed ↓ button mirrors the pay modal's sell rule —
  // under Even build only the property with the most houses in its set
  // may be downgraded (sellHouse silently no-ops otherwise).
  const deedCanSellHouse = !!selTile && !!selState && selState.houses > 0 &&
    (!game.evenBuildOn || selTile.group === undefined ||
      Math.max(...groupTiles(game, selTile.group).map((id) => game.tiles[id].houses)) === selState.houses);
  const deedSellHouseBlockedByEvenBuild = !!selTile && !!selState && selState.houses > 0 && !deedCanSellHouse;
  const myProps = game.board.filter((t) => game.tiles[t.id].owner === 0);
  const durationSec = game.winner !== null ? Math.max(0, Math.floor((Date.now() - game.startedAt) / 1000)) : 0;
  function copyLink() {
    if (typeof navigator !== "undefined" && navigator.clipboard) navigator.clipboard.writeText(roomUrl).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  /** "35 minutes and 54 seconds" style duration for the Game over stats card. */
  function fmtDuration(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m <= 0) return `${s} seconds`;
    return `${m} minute${m === 1 ? "" : "s"} and ${s} seconds`;
  }
  /** Log line with player names coloured in their token colour. */
  function coloredLog(line: string) {
    if (!game) return line;
    const names = game.players.map((p) => p.name).sort((a, b) => b.length - a.length);
    const esc = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (esc.length === 0) return line;
    const parts = line.split(new RegExp(`(${esc.join("|")})`, "g"));
    return parts.map((part, i) => {
      const pl = game.players.find((p) => p.name === part);
      return pl ? <b key={i} style={{ color: pl.color }}>{part}</b> : <span key={i}>{part}</span>;
    });
  }

  return (
    <div style={{ height: "100vh", overflow: "hidden", background: "#0a0a1a", padding: "10px 12px 12px" }}>
      <style>{`
        .rich-layout { display: grid; grid-template-columns: 1fr 2.4fr 0.8fr; gap: 8px; align-items: start; max-width: 1900px; margin: 0 auto; padding: 0 6px; }
        .rich-left { display: flex; flex-direction: column; gap: 12px; order: 1; min-width: 0; }
        .rich-centre { min-width: 0; order: 2; display: flex; flex-direction: column; align-items: center; position: relative; }
        .rich-right { display: flex; flex-direction: column; gap: 12px; order: 3; min-width: 0; }
        .board { display: grid; grid-template-columns: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); grid-template-rows: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); gap: 0; aspect-ratio: 1 / 1; width: 100%; max-width: min(1000px, 92vh); background: #0d0d24; }
        /* Centre stack: dice, buttons and the "is playing" line never shrink;
           the log takes the leftover height and is always fully visible. */
        .board-centre > div { flex-shrink: 0; }
        .board-centre .centre-log { flex: 1 1 auto; min-height: 0; flex-shrink: 1; overflow-y: auto; overflow-x: hidden; }
        .tile { background: #2b2b57; color: #fff; border-radius: 6px; cursor: pointer; position: relative; padding: 0; z-index: 1; overflow: hidden; }
        @media (max-width: 1100px) {
          .rich-layout { grid-template-columns: 1fr; }
          .rich-centre { order: 1; width: 100%; }
          .rich-right { order: 2; width: 100%; }
          .rich-left { order: 3; width: 100%; }
          .board { grid-template-columns: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); grid-template-rows: minmax(0, 1.5fr) repeat(9, minmax(0, 1fr)) minmax(0, 1.5fr); }
          /* Small screens: the centre cell is short, so shrink the dice and show fewer log lines instead of clipping them. */
          .dice-wrap { transform: scale(0.68); transform-origin: top center; margin-bottom: -20px; height: 120px !important; }
        }
      `}</style>

      <div className="rich-layout">
        {/* LEFT SIDEBAR */}
        <div className="rich-left">
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", padding: "6px 4px 0" }}>
            <div>
              <div style={{ fontSize: 28, fontWeight: 900, color: "#ffffff", letterSpacing: 0.5, lineHeight: 1 }}>MONOPOLY</div>
              <div style={{ fontSize: 11, letterSpacing: 4, color: "#a78bfa", fontWeight: 800, marginTop: 3 }}>BANGLADESH</div>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
              <span title="Help" style={{ width: 26, height: 26, borderRadius: "50%", background: "#23234d", color: "#9a9ab8", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, cursor: "pointer" }} onClick={() => showToast("Buy places, charge rent, build houses — bankrupt everyone else to win.")}>?</span>
              {speakerButton(26)}
            </div>
          </div>
          <div style={{ background: "#23234d", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#a78bfa", textAlign: "center", marginBottom: 10 }}>Share this game</div>
            <div style={{ display: "flex", alignItems: "center", background: "#14142e", borderRadius: 8, padding: "2px 2px 2px 10px", gap: 6 }}>
              <span style={{ flex: 1, minWidth: 0, color: "#9a9ab8", fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{roomUrl}</span>
              <button onClick={copyLink} title="Copy link" style={{ padding: "7px 9px", borderRadius: 6, border: "none", background: "transparent", color: "#c6cfe6", fontSize: 13 }}>⧉</button>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button onClick={copyLink} style={{ flex: 1, padding: "9px 8px", borderRadius: 8, border: "none", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12 }}>{copied ? "Copied!" : "Copy"}</button>
              <button onClick={() => showToast("Room settings are only for online games.")} style={{ flex: 1, padding: "9px 8px", borderRadius: 8, border: "none", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12 }}>⚙ View room settings</button>
            </div>
            <p style={{ color: "#6f78a8", fontSize: 11, lineHeight: 1.5, textAlign: "center", margin: "10px 0 0" }}>Everyone with the link will be able to join this game. If it has already started, they will join as spectators.</p>
          </div>
          <div style={{ background: "#23234d", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", minHeight: 320 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#a78bfa", textAlign: "center", marginBottom: 10 }}>Chat</div>
            <div style={{ flex: 1, overflowY: "auto", maxHeight: 260, display: "flex", flexDirection: "column", gap: 8 }}>
              {chatMessages.length === 0 ? (
                <div style={{ color: "#6f78a8", fontSize: 12, textAlign: "center", marginTop: 20 }}>No messages yet</div>
              ) : (
                chatMessages.map((m, i) => {
                  const sender = game.players.find((p) => p.name === m.name);
                  return (
                    <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <FaceToken color={sender ? sender.color : "#55556e"} size={22} name={m.name} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ color: "#9a9ab8", fontSize: 11, marginBottom: 2 }}>{m.name}</div>
                        <div style={{ background: "#2e2e55", borderRadius: 8, padding: "7px 10px", color: "#fff", fontSize: 13, lineHeight: 1.4, wordBreak: "break-word" }}>{m.text}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }}
                placeholder="Say something..."
                style={{ flex: 1, minWidth: 0, padding: "10px 12px", borderRadius: 8, border: "none", background: "#14142e", color: "#fff", fontSize: 13 }}
              />
              <button onClick={sendChat} style={{ width: 40, borderRadius: 8, border: "none", background: "#2a2a55", color: "#fff", fontSize: 15 }}>➤</button>
            </div>

          </div>
          {/* Game log (Richup): lives in the LEFT panel (this clone's
              player list is in the RIGHT sidebar, so "under the player
              list" cannot apply literally — the log sits at the bottom
              of the left panel), margin-top 1.5em, padding 0 1em.
              Newest on top in white, older #cec6e1 opacity .6. */}
          <div style={{ marginTop: "1.5em", padding: "0 1em", minHeight: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5em", maxHeight: 320, overflowY: "auto", overflowX: "hidden" }}>
              {game.log.slice(0, 30).map((l, i) => {
                const dotPlayer = game.players.find((p) => l.includes(p.name));
                return (
                  <div key={`${i}-${l}`} className="log-line" style={{ fontSize: 11.5, lineHeight: 1.5, color: i === 0 ? "#fff" : "#cec6e1", fontWeight: i === 0 ? 800 : 400, opacity: i === 0 ? 1 : 0.6, transform: i === 0 ? undefined : "scale(0.875)", transformOrigin: "left center", whiteSpace: "normal", overflowWrap: "break-word", overflow: "visible" }}>
                    <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: "50%", background: dotPlayer ? dotPlayer.color : "#6f78a8", marginRight: 6, verticalAlign: "middle" }} />
                    {coloredLog(l)}
                  </div>
                );
              })}
            </div>
          </div>
          <button onClick={() => { setGame(null); setSelectedTile(null); glidePosRef.current = {}; setGlidePos({}); setScreen("lobby"); }} style={{ padding: "9px 14px", borderRadius: 8, border: "1px solid #2c2c5e", background: "#23234d", color: "#9a9ab8", fontWeight: 700, fontSize: 12 }}>New Game / Change Division</button>
        </div>

        {/* CENTRE: BOARD */}
        <div className="rich-centre">
          <div onClick={() => { setSelectedTile(null); setHighlightedPlayer(null); }} style={{ position: "relative", width: "100%", maxWidth: "min(1000px, 92vh)", containerType: "inline-size" }}>
          {boardGrid(game, (
            <div className="board-centre" style={{ gridRow: "2 / 11", gridColumn: "2 / 11", background: "#0d0d24", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", gap: 10, padding: "14px 12px 10px", textAlign: "center", overflow: "hidden", minHeight: 0 }}>
              {/* Turn clock (Richup grace+bank): the ring DRAINS (orange
                  #ff9800 arc on a #ffffff1f track, 32x32 r=13), digits
                  orange, M:SS ceiled. Danger (<= min(10s, 25% of total)):
                  arc/digits #f44336 + the pill pulses toward #662b3c. */}
              {game.winner === null && (() => {
                const leftSec = Math.ceil(turnLeftMs / 1000);
                const danger = turnLeftMs <= Math.min(10000, clockTotalMs * 0.25);
                const circ = 2 * Math.PI * 13;
                const timeTight = humanTurn && turnLeftMs <= 30000 && game.pending?.type !== "auction";
                return (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, flexShrink: 0, marginTop: 4 }}>
                    <div className={`turn-timer turn-timer-on-board${danger ? " turn-timer-danger" : ""}`}>
                      <svg className="turn-timer-ring" width="32" height="32" viewBox="0 0 32 32" style={{ transform: "rotate(-90deg)" }}>
                        <circle className="turn-timer-ring-track" cx="16" cy="16" r="13" />
                        <circle className="turn-timer-ring-arc" cx="16" cy="16" r="13" strokeDasharray={circ} strokeDashoffset={circ * (1 - turnLeftMs / Math.max(1, clockTotalMs))} strokeLinecap="round" />
                      </svg>
                      <span className="turn-timer-digits">{Math.floor(leftSec / 60)}:{String(leftSec % 60).padStart(2, "0")}</span>
                    </div>
                    {timeTight && (
                      <button onClick={grantTime} className="btn btn-sm" style={{ background: "linear-gradient(to top left, #6647e0, #8c47e0)" }}>Ask for more time +1:00</button>
                    )}
                  </div>
                );
              })()}
              {/* Dice: the tilted 3D cubes' visual bounding box is bigger than
                  their layout box, so the wrap reserves the full box — 140px
                  dice while rolling (~200px wrap), shrinking to 90px once
                  settled (~132px wrap) so the dice never cover the timer,
                  buttons, "is playing" line or log. */}
              <div className="dice-wrap" onClick={() => { if (humanTurn && game.turnPhase === "needRoll") doRoll(); }} title={humanTurn && game.turnPhase === "needRoll" ? "Click the dice to roll" : undefined} style={{ display: "flex", gap: 28, marginTop: 6, flexShrink: 0, height: 140, alignItems: "center", justifyContent: "center", position: "relative", zIndex: 26, cursor: humanTurn && game.turnPhase === "needRoll" ? "pointer" : undefined }}>
                <Die value={diceShow[0]} rolling={rolling} variant={1} size={80} spinsX={tumble.x1} spinsY={tumble.y1} spinsZ={tumble.z1} hopping={dieHopping} />
                <Die value={diceShow[1]} rolling={rolling} variant={2} size={80} spinsX={tumble.x2} spinsY={tumble.y2} spinsZ={tumble.z2} hopping={dieHopping} />
              </div>
              {/* Rebuild 19: the old "Payment due" reopen button is deleted
                  with the modal — Richup has no payment-due modal; a
                  player in debt sees Roll / End turn disabled with the
                  "You're $X short…" tooltip instead. */}
              {/* Buy under the dice (Richup): after landing on an unowned property the
                  human buys from here — Auction OFF shows "End turn" + "Buy for $X"
                  together (End turn = decline, the property stays unowned, no
                  auction); Auction ON shows Buy + a purple "Auction" button in the
                  SAME gradient as Buy, and End Turn only appears after the
                  Buy/Auction decision. On doubles the blue "Roll again" button
                  appears after the decision, not beside Buy. The Auction button
                  was grey (#55556e, M18, from RICHUP_RESEARCH.md §23 first-hand
                  play) until round 2 reversed it: worker F pixel-sampled 15
                  independent Buy+Auction pairs across the whole V1 video
                  (8,235 frames at 10fps, 0 grey-Auction frames) — every sample
                  is saturated purple, e.g. (81,41,144), B−R≈62. §23's grey is
                  most likely a disabled-state memory or the dark purple
                  misread as grey; V1 (Dec 2 2026) is the newest source. */}
              {game.winner === null && humanTurn && pending?.type === "buy" && (
                <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 6, width: "100%", maxWidth: 380, flexShrink: 0 }}>
                  {game.auctionOn ? (
                    <>
                      <button onClick={() => { playSound("click"); buyCurrent(); }} disabled={current.money < (game.board[pending.tile].price ?? 0)} style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", fontSize: 15, fontWeight: 800, borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff" }}>
                        🛒 Buy for {fmt(game.board[pending.tile].price ?? 0)}
                      </button>
                      <button onClick={() => startAuction(pending.tile)} title="Send this property to auction" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", fontSize: 15, fontWeight: 800, borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff" }}>Auction</button>
                    </>
                  ) : (
                    <>
                      <button onClick={declineBuy} title="The property stays unowned" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", fontSize: 15, fontWeight: 800, borderRadius: 8, border: "none", background: "#55556e", color: "#fff" }}>End turn</button>
                      <button onClick={() => { playSound("click"); buyCurrent(); }} disabled={current.money < (game.board[pending.tile].price ?? 0)} style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", fontSize: 15, fontWeight: 800, borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff" }}>
                        🛒 Buy for {fmt(game.board[pending.tile].price ?? 0)}
                      </button>
                    </>
                  )}
                </div>
              )}
              {game.winner === null && current && !current.isBot && game.turnPhase === "needRoll" && (
                <div style={{ position: "relative", marginTop: 6, zIndex: 27 }} onMouseEnter={() => { if (current.money < 0) showNegTip("roll"); }} onMouseLeave={hideNegTip}>
                  {/* Richup (V3 10:48): the styled white negative-balance
                      bubble also appears above the greyed "Roll again"
                      button while the balance is negative. Hover-triggered,
                      lingers ~1s. The hover handlers live on this wrapper
                      div, not the button — a disabled button fires no
                      mouse events in Chrome, so the bubble would never
                      show otherwise (same pattern as End Turn below).
                      The button itself is disabled + greyed while the
                      balance is negative (P2-Y11 polish): the player
                      raises money from the deed panel / Trades panel
                      instead — both stay usable in needRoll — or
                      declares bankruptcy. Rolling to collect Go $300 is
                      not available as a recovery while negative. */}
                  {negTip === "roll" && current.money < 0 && (
                    <div style={{ position: "absolute", bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)", width: 260, maxWidth: "80vw", background: "#fff", color: "#111827", fontSize: 12, fontWeight: 600, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", zIndex: 40, textAlign: "center" }}>
                      {debtTooltip}
                    </div>
                  )}
                  <button onClick={doRoll} disabled={rolling || current.money < 0} style={{ minWidth: 150, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 20px", fontSize: 16, fontWeight: 800, borderRadius: 8, border: "none", background: current.money < 0 ? "#55556e" : game.doubles > 0 ? "linear-gradient(to top left, #2196f3, #2161f3)" : "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", opacity: current.money < 0 ? 0.6 : 1, cursor: current.money < 0 ? "not-allowed" : "pointer" }}>
                    <MiniDie /> {game.doubles > 0 ? "Roll again" : "Roll the dice"}
                  </button>
                </div>
              )}
              {game.winner === null && current && !current.isBot && game.turnPhase === "done" && (
                <div style={{ position: "relative", marginTop: 6, zIndex: 27 }} onMouseEnter={() => { if (current.money < 0) showNegTip("end"); }} onMouseLeave={hideNegTip}>
                  {/* Richup: End Turn is disabled (greyed out) while the balance is negative.
                      The white bubble above it (V1 9:40 + V3 10:48) replaces the old
                      native title= tooltip — Rebuild 14 removed the bubble wrongly. */}
                  {negTip === "end" && current.money < 0 && (
                    <div style={{ position: "absolute", bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)", width: 260, maxWidth: "80vw", background: "#fff", color: "#111827", fontSize: 12, fontWeight: 600, lineHeight: 1.5, padding: "10px 12px", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", zIndex: 40, textAlign: "center" }}>
                      {debtTooltip}
                    </div>
                  )}
                  <button onClick={() => { playSound("click"); tryEndTurn(); }} disabled={current.money < 0} style={{ minWidth: 150, padding: "12px 20px", fontSize: 16, fontWeight: 800, borderRadius: 8, border: "none", background: current.money < 0 ? "#55556e" : "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", opacity: current.money < 0 ? 0.6 : 1, cursor: current.money < 0 ? "not-allowed" : "pointer" }}>✓ End turn</button>
                </div>
              )}
              {game.winner === null && current && !current.isBot && game.turnPhase === "jailAction" && current.inJail && (
                <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 6, width: "100%", maxWidth: 380, flexShrink: 0 }}>
                  {/* Rebuild 19: a prisoner in debt cannot roll (Richup gates the jail roll on money < 0). */}
                  <button onClick={jailRoll} disabled={rolling || current.money < 0} title={current.money < 0 ? debtTooltip : undefined} style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", borderRadius: 8, border: "none", background: current.money < 0 ? "#55556e" : "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 800, fontSize: 15, opacity: current.money < 0 ? 0.6 : 1, cursor: current.money < 0 ? "not-allowed" : "pointer" }}><MiniDie /> Roll the dice</button>
                  <button onClick={payJailFine} disabled={jailFineDisabled} title={jailFineDisabled ? `You're ${fmt(JAIL_FINE - current.money)} short of the ${fmt(JAIL_FINE)} bail.` : `Pay ${fmt(JAIL_FINE)} to get out of prison`} style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 10px", borderRadius: 8, border: "none", background: jailFineDisabled ? "#55556e" : "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 800, fontSize: 15, opacity: jailFineDisabled ? 0.6 : 1, cursor: jailFineDisabled ? "not-allowed" : "pointer" }}>🔓 get free for {fmt(JAIL_FINE)}</button>
                  {current.jailCards > 0 && <button onClick={useJailCard} className="btn-pardon" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", padding: "12px 10px", borderRadius: 8, border: "none", fontWeight: 700, fontSize: 13 }}>Use Pardon card ({current.jailCards})</button>}
                </div>
              )}
              {game.winner === null && current && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, color: "#fff", marginTop: 2 }}>
                  {pending?.type === "tradeOffer" && game.players[pending.to]?.isBot ? (
                    <>
                      <FaceToken color={game.players[pending.to].color} size={20} name={game.players[pending.to].name} />
                      <span><b>{game.players[pending.to].name}</b> is looking at a trade...</span>
                    </>
                  ) : (
                    <>
                      <FaceToken color={current.color} size={20} name={current.name} />
                      <span><b>{current.name}</b> is playing...</span>
                    </>
                  )}
                </div>
              )}
              {game.winner === null && current && !current.isBot && game.turnPhase === "await" && pending?.type === "card" && (
                <div style={{ fontSize: 12, color: "#9a9ab8", marginTop: 2 }}>Resolve the card on screen to continue.</div>
              )}
            </div>          ), true)}
            {/* Deed card — Richup: a floating tooltip ABOVE the clicked tile
                (see deedPosition), fully opaque #262a4c via .deed-card-pop,
                NO X button, NO backdrop; closes on Escape / outside-press /
                clicking the tile again. Row order: flag watermark (city) or
                type icon → Name → Mortgage block → Rent table → Actions →
                Divider → Metadata footer. */}
            {selTile && selState && (
              <div className="deed-card-pop" onClick={(e) => e.stopPropagation()} style={{ position: "absolute", ...deedPosition(selTile.id), color: "#eef1f8", zIndex: 25 }}>
                {/* Country flag watermark (city only, opacity .1) / type icon
                    (non-city, 2em, centred). */}
                {selTile.kind === "place" && selTile.flag ? (
                  <div aria-hidden style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "6rem", opacity: 0.1, pointerEvents: "none" }}>{selTile.flag}</div>
                ) : selTile.kind !== "place" ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", fontSize: "2em", paddingTop: "0.5em", color: "#c6cfe6" }}>
                    {selTile.kind === "transport" && <PlaneGlyph size="2em" />}
                    {selTile.kind === "utility" && <span style={{ lineHeight: 1 }}>⚡</span>}
                    {selTile.kind === "tax" && <TaxGlyph size="2em" />}
                    {selTile.kind === "treasure" && <ChestGlyph size="2em" />}
                    {selTile.kind === "surprise" && <span style={{ fontWeight: 900, lineHeight: 1 }}>?</span>}
                    {selTile.kind === "go" && <FastForwardGlyph size="2em" />}
                    {selTile.kind === "jail" && <JailBars size="2em" />}
                    {selTile.kind === "vacation" && <PalmGlyph size="2em" />}
                    {selTile.kind === "gotojail" && <SkullGlyph size="2em" />}
                  </div>
                ) : null}
                <div className="deed-name">{displayTileName(selTile.name)}</div>
                <div style={{ padding: "0 0.5em", fontSize: 13, overflowWrap: "break-word", position: "relative" }}>
                  {/* Mortgage block: only when Mortgage is ON; hidden unless
                      the tile is mortgaged or self-owned. Mortgaged state is
                      a dark panel (#00000080), not red text. */}
                  {game.mortgageOn && (selState.mortgaged || selState.owner === 0) && (
                    <div style={{ marginTop: 8 }}>
                      {selState.mortgaged && (
                        <div style={{ background: "#00000080", borderRadius: 8, padding: "10px 12px", fontWeight: 700, textAlign: "center" }}>Mortgaged — no rent collected</div>
                      )}
                      {selState.owner === 0 && humanTurn && (
                        // Rebuild 19: mortgage is banned set-wide when any city in the set has buildings (not just this tile); unmortgage costs floor(floor(price/2) × 1.1).
                        <button onClick={() => toggleMortgage(selTile.id)} disabled={!selState.mortgaged && (selState.houses > 0 || (selTile.group !== undefined && setHasBuildings(game, selTile.group)))} className="deed-mortgage-btn" style={{ display: "block", width: "100%", marginTop: selState.mortgaged ? 8 : 0, padding: "10px 12px", borderRadius: 8, border: "none", color: "#fff", fontWeight: 800, fontSize: 14, opacity: !selState.mortgaged && (selState.houses > 0 || (selTile.group !== undefined && setHasBuildings(game, selTile.group))) ? 0.55 : 1, cursor: !selState.mortgaged && (selState.houses > 0 || (selTile.group !== undefined && setHasBuildings(game, selTile.group))) ? "not-allowed" : "pointer" }}>
                          {selState.mortgaged ? `Get back for ${fmt(Math.floor(Math.floor((selTile.price ?? 0) / 2) * 1.1))}` : `🏦 Mortgage for ${fmt(Math.floor((selTile.price ?? 0) / 2))}`}
                        </button>
                      )}
                    </div>
                  )}
                  {selTile.kind === "place" && selTile.rentLevels && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#9a9ab8", padding: "0 6px 4px", borderBottom: "1px solid #3a3a6e" }}>
                        <span>when</span><span>get</span>
                      </div>
                      {[["with rent", 0], ["with one house", 1], ["with two houses", 2], ["with three houses", 3], ["with four houses", 4], ["with a hotel", 5]].map(([label, lvl]) => (
                        <div key={label as string} className={`deed-rent-row ${selState.houses === lvl ? "deed-rent-row-current" : "deed-rent-row-faded"}`} style={{ display: "flex", justifyContent: "space-between" }}>
                          <span>{label}</span><b>{fmt(selTile.rentLevels![lvl as number])}</b>
                        </div>
                      ))}
                    </div>
                  )}
                  {selTile.kind === "transport" && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#9a9ab8", padding: "0 6px 4px", borderBottom: "1px solid #3a3a6e" }}>
                        <span>when</span><span>get</span>
                      </div>
                      {[["one airport is owned", 25, 1], ["two airports are owned", 50, 2], ["three airports are owned", 100, 3], ["four airports are owned", 200, 4]].map(([label, amount, count]) => (
                        <div key={label as string} className={`deed-rent-row ${game.board.filter((t) => t.kind === "transport" && game.tiles[t.id].owner === selState.owner).length === count ? "deed-rent-row-current" : "deed-rent-row-faded"}`} style={{ display: "flex", justifyContent: "space-between" }}>
                          <span>{label}</span><b>{fmt(amount as number)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                  {selTile.kind === "utility" && (
                    <div style={{ marginTop: 10, lineHeight: 1.6 }}>
                      If one company is owned, get $4 × 🎲. If two companies are owned, get $10 × 🎲. If three companies are owned, get $20 × 🎲.
                    </div>
                  )}
                  {selState.owner === 0 && humanTurn && (
                    <div style={{ marginTop: 14, display: "flex", gap: 8, justifyContent: "center", position: "relative" }}>
                      {/* Custom white tooltip (Richup, S5) — replaces the
                          native title= tooltips on these icon buttons. */}
                      {deedTip && (
                        <div style={{ position: "absolute", bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)", background: "#fff", color: "#111827", fontSize: 12, fontWeight: 700, lineHeight: 1.4, padding: "7px 10px", borderRadius: 8, boxShadow: "0 4px 16px rgba(0,0,0,0.5)", zIndex: 5, whiteSpace: "nowrap" }}>
                          {deedTip}
                          <span style={{ position: "absolute", top: "100%", left: "50%", width: 10, height: 10, background: "#fff", transform: "translate(-50%, -5px) rotate(45deg)" }} />
                        </div>
                      )}
                      {selTile.kind === "place" && (
                        <>
                          <span style={{ display: "inline-flex" }} onMouseEnter={() => setDeedTip(canBuild(game, selTile.id) ? `Upgrade to rent for ${fmt(selTile.rentLevels![selState.houses + 1])}` : `Build a house for ${fmt(selTile.houseCost ?? 0)}`)} onMouseLeave={() => setDeedTip(null)}>
                            <button onClick={() => buildHouse(selTile.id)} disabled={!canBuild(game, selTile.id)} style={deedIconBtn}>↑</button>
                          </span>
                          <span style={{ display: "inline-flex" }} onMouseEnter={() => setDeedTip(selState.houses === 0 ? "No buildings to downgrade" : deedSellHouseBlockedByEvenBuild ? "Even build: sell from the property with the most houses first" : `Downgrade to rent for ${fmt(selTile.rentLevels![selState.houses - 1])}`)} onMouseLeave={() => setDeedTip(null)}>
                            <button onClick={() => sellHouse(selTile.id)} disabled={!deedCanSellHouse} style={deedIconBtn}>↓</button>
                          </span>
                        </>
                      )}
                      {/* Rebuild 19: a mortgaged property CAN be sold — for $0. Disabled only while the SET has buildings (a tile with houses is in such a set). */}
                      <span style={{ display: "inline-flex" }} onMouseEnter={() => setDeedTip(selState.mortgaged ? "Sell for $0 (mortgaged)" : `Sell for ${fmt(Math.floor((selTile.price ?? 0) / 2))}`)} onMouseLeave={() => setDeedTip(null)}>
                        <button onClick={() => sellProperty(selTile.id)} disabled={selTile.group !== undefined && setHasBuildings(game, selTile.group)} style={deedIconBtn}>🗑</button>
                      </span>
                    </div>
                  )}
                  <hr className="deed-divider" style={{ margin: "14px auto 10px" }} />
                  {/* Metadata footer: Owner full-width row, then Price /
                      house price / hotel price (label .875em opacity .75,
                      value below). */}
                  {selTile.kind === "place" && game.boardMap === "all" && ALL_CITY_DIVISION[selTile.name] && (
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><span>Division</span><b>{ALL_CITY_DIVISION[selTile.name]}</b></div>
                  )}
                  {selState.owner !== null && (<div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}><span>Owner</span><b>{game.players[selState.owner].name}</b></div>)}
                  {selTile.kind === "place" && selTile.rentLevels ? (
                    <div style={{ display: "flex", justifyContent: "space-between", textAlign: "center" }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: "0.875em", opacity: 0.75 }}>Price</div>
                        <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{fmt(selTile.price ?? 0)}</div>
                      </div>
                      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
                        <HouseGlyph size={18} color="#fff" />
                        <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{fmt(selTile.houseCost ?? 0)}</div>
                      </div>
                      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
                        <HotelGlyph size={18} color="#fff" />
                        <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{fmt(selTile.houseCost ?? 0)}</div>
                      </div>
                    </div>
                  ) : selTile.price !== undefined ? (
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: "0.875em", opacity: 0.75 }}>Price</span><b>{fmt(selTile.price)}</b></div>
                  ) : null}
                </div>
              </div>
            )}
          {/* Card-advance pill — small blue pill at the top of the board with
              the card text during card-driven token moves (~3–4s). */}
          {cardMovePill && (
            <div key={cardMovePill.key} style={{ position: "absolute", top: 6, left: "50%", transform: "translateX(-50%)", zIndex: 35, background: "#2f7bff", color: "#fff", fontSize: 13, fontWeight: 700, borderRadius: 999, padding: "6px 14px", boxShadow: "0 4px 16px rgba(0,0,0,0.5)", whiteSpace: "nowrap", maxWidth: "94%", overflow: "hidden", textOverflow: "ellipsis" }}>{cardMovePill.text}</div>
          )}
          {/* Card banner — Richup: a tile-anchored tooltip (text-only + X)
              above the tile the card was drawn on; Treasure = orange
              gradient, Surprise = blue-purple gradient (the classes carry
              the gradients, padding, radius and 10rem max-width). */}
          {cardBanner && (() => {
            const c = tileCentrePct(cardBanner.tile);
            const pos = boardPos(cardBanner.tile);
            const topEdgePct = ((pos.row === 1 ? 0 : 1.5 + (pos.row - 2)) / 12) * 100;
            const bottomEdgePct = ((pos.row === 1 ? 1.5 : 1.5 + (pos.row - 1)) / 12) * 100;
            const anchor: React.CSSProperties = pos.row >= 6
              ? { bottom: `calc(${100 - topEdgePct}% + 10px)` }
              : { top: `calc(${bottomEdgePct}% + 10px)` };
            return (
              <div
                key={cardBanner.key}
                className={cardBanner.deck === "treasure" ? "card-banner-right" : "card-banner-left"}
                style={{
                  position: "absolute",
                  zIndex: 30,
                  left: `clamp(0px, calc(${c.x}% - 5rem), calc(100% - 10rem))`,
                  ...anchor,
                }}
              >
                <button onClick={() => setCardBanner(null)} aria-label="Close card" className="card-banner-close" style={{ background: "none", border: "none", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>✕</button>
                <div style={{ fontSize: 14, lineHeight: 1.5, fontWeight: 700 }}>{cardBanner.text}</div>
              </div>
            );
          })()}
          </div>
        </div>

        {/* RIGHT SIDEBAR */}
        <div className="rich-right">
          {hintTrade && (
            <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 13, lineHeight: 1.5, color: "#c6cfe6" }}>Make trades with other players to exchange properties, money and bonus cards. use the &apos;Create&apos; button to create a new trade.</div>
              <button onClick={() => dismissHint("trade")} style={{ ...btnPurple, marginTop: 10, padding: "8px 16px", fontSize: 13 }}>✓ Got it</button>
            </div>
          )}
          {hintProperty && (
            <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 13, lineHeight: 1.5, color: "#c6cfe6" }}>Click on a property to upgrade, downgrade or sell it.</div>
              <button onClick={() => dismissHint("property")} style={{ ...btnPurple, marginTop: 10, padding: "8px 16px", fontSize: 13 }}>✓ Got it</button>
            </div>
          )}
          <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
            {game.players.map((p) => {
              const isCurrent = game.turn === p.id && game.winner === null;
              const d = deltas[p.id];
              return (
                <div key={p.id} onClick={() => setHighlightedPlayer((prev) => (prev === p.id ? null : p.id))} onMouseEnter={() => setHoveredPlayer(p.id)} onMouseLeave={() => setHoveredPlayer(null)} title={`Click to see where ${p.name} is on the board — hover to see what ${p.name} owns`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 6px", height: 52, opacity: p.bankrupt ? 0.7 : 1, position: "relative", background: highlightedPlayer === p.id ? "#3a3a6e" : isCurrent ? "#2a2a55" : "transparent", borderRadius: 8, cursor: "pointer" }}>
                  {/* Status markers sit ABOVE the face (Richup, V0 crops):
                      jail bars "|||" while in prison, "Zz" while on
                      vacation (crop-verified in a_playerlist206 /
                      a_plist_167 — no "In Jail" text line in the row). */}
                  <span style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
                    <FaceToken color={p.color} size={36} name={p.name} />
                    {p.inJail && <span style={{ position: "absolute", top: -9, left: "50%", transform: "translateX(-50%)", color: "#fff", fontSize: 12, fontWeight: 900, letterSpacing: 1, lineHeight: 1, textShadow: "0 1px 2px rgba(0,0,0,0.8)" }}>|||</span>}
                    {!p.inJail && p.skipTurn && <span style={{ position: "absolute", top: -8, left: "50%", transform: "translateX(-50%)", color: "#fff", fontSize: 11, fontWeight: 900, fontStyle: "italic", lineHeight: 1, textShadow: "0 1px 2px rgba(0,0,0,0.8)" }}>Zz</span>}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 5 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                      {p.isBot && <span style={{ fontSize: 13, lineHeight: 1, flexShrink: 0 }}>🤖</span>}
                      {/* Boxed "→]" leave icon beside the self name
                          (Richup, V0 all frames — lobby AND in-game). */}
                      {p.id === 0 && <button onClick={(e) => { e.stopPropagation(); setGame(null); setSelectedTile(null); glidePosRef.current = {}; setGlidePos({}); setScreen("lobby"); }} title="Leave room" style={{ border: "1px solid #3a3a5e", background: "transparent", color: "#9a9ab8", borderRadius: 6, fontSize: 12, fontWeight: 800, padding: "2px 6px", lineHeight: 1.4, flexShrink: 0, cursor: "pointer" }}>→]</button>}
                    </div>
                  </div>
                  <div style={{ position: "relative", textAlign: "right" }}>
                    <span style={{ fontWeight: 800, fontSize: 15, color: p.bankrupt ? "#6f78a8" : p.money < 0 ? "#EF4444" : "#fff" }}>{p.bankrupt ? "" : fmt(p.money)}</span>
                    {/* Richup deltas: positive ABOVE the balance (green),
                        negative BELOW it (red) — both at once. Bankrupt
                        rows show neither a balance nor a "— bankrupt"
                        suffix, just the faded face + name. */}
                    {d?.pos && (
                      <span key={d.pos.key} className="delta-float-up" style={{ position: "absolute", right: 0, bottom: "calc(100% + 2px)", fontSize: 11, fontWeight: 800, color: "#4ade80", whiteSpace: "nowrap" }}>
                        +{d.pos.amount}
                      </span>
                    )}
                    {d?.neg && (
                      <span key={d.neg.key} className="delta-float" style={{ position: "absolute", right: 0, top: "calc(100% + 2px)", fontSize: 11, fontWeight: 800, color: "#EF4444", whiteSpace: "nowrap" }}>
                        {d.neg.amount}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: "#a78bfa" }}>Trades</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button onClick={() => { if (!game.players[0].bankrupt) setBankruptConfirm("voluntary"); }} disabled={game.players[0].bankrupt} style={{ padding: "7px 12px", borderRadius: 999, border: "none", background: "#e05252", color: "#fff", fontWeight: 700, fontSize: 12, whiteSpace: "nowrap" }}>🚩 Bankrupt</button>
                <button onClick={() => { const firstBot = game.players.find((p) => p.isBot && !p.bankrupt); if (firstBot) setTradeTo(firstBot.id); setNegotiating(null); setTradeOpen(true); setTradePicking(true); setTradeResult(null); }} style={{ padding: "7px 14px", borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 700, fontSize: 13, display: game.players[0].bankrupt ? "none" : undefined }}>＋ Create</button>
              </div>
            </div>
            {pending?.type === "tradeOffer" ? (
              <div onClick={openTradeView} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 2px", borderBottom: "1px solid #2a2a50", marginTop: 6, cursor: "pointer" }}>
                <FaceToken color={game.players[pending.from].color} size={22} name={game.players[pending.from].name} />
                <span style={{ fontSize: 13, color: "#fff", fontWeight: 600 }}>{game.players[pending.from].name}</span>
                <span style={{ color: "#9a9ab8" }}>↔</span>
                <FaceToken color={game.players[pending.to].color} size={22} name={game.players[pending.to].name} />
                <span style={{ fontSize: 13, color: "#fff", fontWeight: 600 }}>{game.players[pending.to].name}</span>
                <span style={{ marginLeft: "auto", color: "#9a9ab8" }}>👁</span>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "#6f78a8", marginTop: 8 }}>Make trades with other players to exchange properties, money and bonus cards. use the &apos;Create&apos; button to create a new trade.</div>
            )}
            {tradeResult && <div style={{ fontSize: 12, color: "#a8ff3e", marginTop: 8 }}>{tradeResult}</div>}
          </div>

          {!game.players[0].bankrupt && (
          <div style={{ background: "#23234d", borderRadius: 10, padding: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#a78bfa", marginBottom: 6, textAlign: "center" }}>My properties ({myProps.length})</div>
            {myProps.length === 0 ? (
              <div style={{ fontSize: 12, color: "#6f78a8", textAlign: "center" }}>You don&apos;t own any properties yet.</div>
            ) : (
              <div style={{ maxHeight: "28vh", overflowY: "auto", overflowX: "hidden" }}>
              {myProps.map((t) => {
                return (
                  <div key={t.id} onClick={() => setSelectedTile(t.id)} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, padding: "6px 2px", cursor: "pointer", color: "#fff", borderBottom: "1px solid #2a2a50" }}>
                    {t.kind === "place" && t.group !== undefined ? (
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: GROUPS[t.group].color, flexShrink: 0 }} />
                    ) : t.kind === "transport" ? (
                      <span style={{ fontSize: 13, flexShrink: 0 }}>✈️</span>
                    ) : (
                      <span style={{ fontSize: 13, flexShrink: 0 }}>⚡</span>
                    )}
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tileShortName(t)}</span>
                  </div>
                );
              })}
              </div>
            )}
          </div>
          )}
        </div>
      </div>
      {/* Toast — Richup's has an × close button (V0 5:57, clearly visible
          at 358s) and stays ~4s. */}
      {toast && (
        <div key={toast.id} className="toast-in" style={{ position: "fixed", right: 16, bottom: 16, zIndex: 80, background: "#3a3a5e", color: "#fff", fontSize: 13, padding: "10px 12px", borderRadius: 9, display: "flex", alignItems: "center", gap: 10, boxShadow: "0 4px 18px rgba(0,0,0,0.5)", maxWidth: 320 }}>
          <span>{toast.text}</span>
          <button onClick={() => { if (toastTimer.current) clearTimeout(toastTimer.current); setToast(null); }} aria-label="Close notification" style={{ background: "none", border: "none", color: "#c6cfe6", fontSize: 13, fontWeight: 700, cursor: "pointer", padding: 0, flexShrink: 0 }}>✕</button>
        </div>
      )}
      {/* Buy/Card/Pay/Auction use centred modals; the deed card is the floating pop-up next to the clicked tile inside the board wrapper above. */}

      {/* Buy is done from the buttons under the dice (Richup); the centred modal
          is gone for humans. Bots resolve buys in botStep; declining goes to auction. */}

      {/* Bankruptcy confirm — Richup: "File your bankruptcy" */}
      {bankruptConfirm !== null && (
        <Modal title="File your bankruptcy" onClose={() => setBankruptConfirm(null)} zIndex={60}>
          <p style={{ fontSize: 15, lineHeight: 1.6 }}>Are you sure you want to bankrupt? You will lose all your money and purchased properties! This cannot be undone.</p>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button onClick={confirmBankruptcy} style={{ ...btnPurple, background: "#e05252", flex: 1 }}>Bankrupt</button>
            <button onClick={() => setBankruptConfirm(null)} style={{ ...btnPurple, flex: 1 }}>Cancel</button>
          </div>
        </Modal>
      )}

      {/* No centred card modal anymore (Rebuild 14): every card effect is
          automatic — no card ever asks the player to choose — so the human's
          card applies itself once the token hop finishes and the persistent
          side banner is the only presentation. */}

      {/* Rebuild 19: no Payment-due modal exists in Richup — payments
          apply immediately (possibly negative) and the player raises cash
          from the deed / Trades panels while Roll / End turn stay
          disabled with the "You're $X short…" tooltip. The old modal and
          its "Payment due" reopen button are deleted. */}

      {/* Auction modal: bid history (newest first), a leader-colour bar
          segment (Pass 3, worker B — NOT a green draining bar), an
          "Ends in N…" / "Sold in N… 🔨" countdown that resets on every bid,
          and +2$ / +10$ / +100$ bid buttons showing the resulting bid
          (disabled when the bidder cannot afford it). */}
      {pending?.type === "auction" && (
        <AuctionModal
          game={game}
          auction={pending}
          isMyTurn={pending.current === 0}
          onBid={(a) => { playSound("click"); auctionAct(a, 0); }}
          onTimeout={auctionTimeout}
          // The ✕ closes the auction early with the highest bid so far (or
          // no sale when nobody bid) — the player is never trapped behind
          // the modal, and it never blocks "New Game".
          onClose={auctionTimeout}
        />
      )}

      {/* Trade offer from a bot — "View trade" style. Hidden while the
          counter-offer editor is open (Negotiate), so the two modals never
          overlap; closing the editor without sending brings it back. */}
      {pending?.type === "tradeOffer" && pending.to === 0 && !tradeOpen && !viewTrade && dismissedOffer !== tradeOfferKey(pending) && (() => {
        // Pass 2 H2: same validation as the engine (tradeTermsInvalid) —
        // ownership, houseless listed tiles, and cash. A tile that gained
        // a house since the offer was sent blocks the trade too.
        const stale = pending.giveTiles.some((id) => game.tiles[id].owner !== pending.from) ||
          pending.getTiles.some((id) => game.tiles[id].owner !== pending.to);
        const housed = pending.giveTiles.some((id) => game.tiles[id].houses > 0) ||
          pending.getTiles.some((id) => game.tiles[id].houses > 0);
        const staleOwner = pending.giveTiles.some((id) => game.tiles[id].owner !== pending.from)
          ? game.players[pending.from].name
          : game.players[pending.to].name;
        // Richup (V0 5:57): a party that cannot afford its cash side gets
        // its own red line with a face icon. The trade cannot be made
        // then, so Confirm disables — and Negotiate too, but ONLY for the
        // money case (P2-A10's V0-evidenced rule).
        const moneyShort = tradeMoneyShortfalls(pending.from, pending.to, pending.giveCash, pending.getCash);
        const cannotMake = stale || housed || moneyShort.length > 0;
        // Pass 3 round-2 F2 (V3 740.5–747s): Richup's stale-trade modal
        // greys Confirm but leaves Negotiate ACTIVE when ownership is
        // invalid ("Both Beach does not own all selected properties") —
        // the user can negotiate fresh terms. So Negotiate disables only
        // on money-short; Confirm disables on any invalidity.
        const cannotNegotiate = moneyShort.length > 0;
        return (
        <TradeModal title="View trade" onClose={dismissTradeOffer}>
          <TradeSides
            leftName={game.players[pending.from].name}
            leftColor={game.players[pending.from].color}
            leftCash={pending.giveCash}
            leftMax={game.players[pending.from].money}
            leftTiles={pending.giveTiles.map((id) => ({ id, name: tileShortName(game.board[id]), price: game.board[id].price ?? 0, houses: game.tiles[id].houses, kind: game.board[id].kind, group: game.board[id].group }))}
            leftCards={pending.giveCards ?? 0}
            rightName={game.players[pending.to].name}
            rightColor={game.players[pending.to].color}
            rightCash={pending.getCash}
            rightMax={game.players[pending.to].money}
            rightTiles={pending.getTiles.map((id) => ({ id, name: tileShortName(game.board[id]), price: game.board[id].price ?? 0, houses: game.tiles[id].houses, kind: game.board[id].kind, group: game.board[id].group }))}
            rightCards={pending.getCards ?? 0}
          />
          {cannotMake && (
            <p style={{ fontSize: 13, color: "#EF4444", fontWeight: 700, textAlign: "center", marginTop: 12 }}>
              This trade cannot be made.{stale ? ` ${staleOwner} does not own all selected properties.` : ""}{housed ? " A selected property has houses." : ""}
            </p>
          )}
          {tradeValidationLines(moneyShort)}
          <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "center" }}>
            <button onClick={() => { playSound("click"); acceptTradeOffer(); }} disabled={cannotMake} style={{ ...btnPurple, flex: 1, opacity: cannotMake ? 0.45 : 1 }}>Confirm</button>
            <button
              onClick={() => {
                // Counter-offer editor, prefilled with the offer's terms swapped:
                // you give what they asked for, you get what they offered.
                setTradeTo(pending.from);
                setTradeGive([...pending.getTiles]);
                setTradeGet([...pending.giveTiles]);
                setTradeGiveCash(pending.getCash);
                setTradeGetCash(pending.giveCash);
                setTradeGiveCards(pending.getCards ?? 0);
                setTradeGetCards(pending.giveCards ?? 0);
                setNegotiating({ from: pending.from, negotiations: (pending.negotiations ?? 0) + 1, resumePhase: pending.resumePhase ?? "needRoll" });
                setTradeResult(null);
                setTradePicking(false);
                setTradeOpen(true);
              }}
              disabled={cannotNegotiate}
              title="Send a counter-offer"
              style={{ ...btnPurple, flex: 1, background: "#55556e", opacity: cannotNegotiate ? 0.45 : 1 }}
            >Negotiate</button>
            <button onClick={() => { playSound("click"); declineTradeOffer(); }} style={{ ...btnPurple, flex: 1, background: "#e05252" }}>Decline</button>
          </div>
        </TradeModal>
        );
      })()}

      {/* "View trade" modal for ANY active trade (Trades-panel row/eye):
          read-only terms, with an orange-red "× Delete trade" button for
          the human's own sent trades. */}
      {viewTrade && (
        <TradeModal title="View trade" onClose={() => setViewTrade(null)}>
          <TradeSides
            leftName={game.players[viewTrade.from].name}
            leftColor={game.players[viewTrade.from].color}
            leftCash={viewTrade.giveCash}
            leftMax={game.players[viewTrade.from].money}
            leftTiles={viewTrade.giveTiles.map((id) => ({ id, name: tileShortName(game.board[id]), price: game.board[id].price ?? 0, houses: game.tiles[id].houses, kind: game.board[id].kind, group: game.board[id].group }))}
            leftCards={viewTrade.giveCards}
            rightName={game.players[viewTrade.to].name}
            rightColor={game.players[viewTrade.to].color}
            rightCash={viewTrade.getCash}
            rightMax={game.players[viewTrade.to].money}
            rightTiles={viewTrade.getTiles.map((id) => ({ id, name: tileShortName(game.board[id]), price: game.board[id].price ?? 0, houses: game.tiles[id].houses, kind: game.board[id].kind, group: game.board[id].group }))}
            rightCards={viewTrade.getCards}
          />
          {/* Same validation as the incoming-offer modal (V0 5:57): the
              ownership line + one red money line per party that cannot
              afford its cash side. */}
          {(() => {
            const staleFrom = viewTrade.giveTiles.some((id) => game.tiles[id].owner !== viewTrade.from);
            const staleTo = viewTrade.getTiles.some((id) => game.tiles[id].owner !== viewTrade.to);
            const staleOwner = staleFrom ? game.players[viewTrade.from].name : staleTo ? game.players[viewTrade.to].name : null;
            const housed = viewTrade.giveTiles.some((id) => game.tiles[id].houses > 0) || viewTrade.getTiles.some((id) => game.tiles[id].houses > 0);
            const moneyShort = tradeMoneyShortfalls(viewTrade.from, viewTrade.to, viewTrade.giveCash, viewTrade.getCash);
            if (!staleOwner && !housed && moneyShort.length === 0) return null;
            return (
              <>
                <p style={{ fontSize: 13, color: "#EF4444", fontWeight: 700, textAlign: "center", marginTop: 12 }}>
                  This trade cannot be made.{staleOwner ? ` ${staleOwner} does not own all selected properties.` : ""}{housed ? " A selected property has houses." : ""}
                </p>
                {tradeValidationLines(moneyShort)}
              </>
            );
          })()}
          <div style={{ display: "flex", gap: 8, marginTop: 16, justifyContent: "center" }}>
            {viewTrade.from === 0 && (
              <button onClick={deleteTrade} style={{ ...btnPurple, flex: 1, background: "#e05252" }}>× Delete trade</button>
            )}
            <button onClick={() => setViewTrade(null)} style={btnGhost}>Close</button>
          </div>
        </TradeModal>
      )}

      {/* Human-initiated trade modal (also the counter-offer editor when
          negotiating a bot's offer) */}
      {tradeOpen && (
        <TradeModal title={negotiating ? `Counter-offer to ${game.players[negotiating.from]?.name ?? ""}` : "Create a trade"} onClose={() => { setTradeOpen(false); setNegotiating(null); setTradePicking(false); }} showChat>
          {tradePicking && !negotiating ? (
            <>
              <div style={{ fontSize: 14, color: "#fff", marginBottom: 12 }}>Select a player to trade with:</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {game.players.filter((p) => p.isBot && !p.bankrupt).map((p) => (
                  <button key={p.id} onClick={() => { setTradeTo(p.id); setTradeGet([]); setTradeGetCash(0); setTradeGetCards(0); setTradePicking(false); }} style={{ ...btnPurple, width: "100%", padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, fontSize: 15 }}>
                    <FaceToken color={p.color} size={28} name={p.name} />
                    {p.name}
                  </button>
                ))}
              </div>
              {/* No Close button here (Pass 2, V0 4:32): the picker's only
                  close control is the × at the top-right. */}
            </>
          ) : (
            <>
          <div style={{ marginTop: 14 }}>
            <TradeSides
              leftName="You"
              leftColor={game.players[0].color}
              leftCash={tradeGiveCash}
              leftMax={game.players[0].money}
              leftTiles={game.board.filter((t) => game.tiles[t.id].owner === 0).map((t) => ({ id: t.id, name: tileShortName(t), price: t.price ?? 0, houses: game.tiles[t.id].houses, kind: t.kind, group: t.group }))}
              rightName={game.players[tradeTo]?.name ?? ""}
              rightColor={game.players[tradeTo]?.color ?? "#55556e"}
              rightCash={tradeGetCash}
              rightMax={game.players[tradeTo]?.money ?? 0}
              rightTiles={game.board.filter((t) => game.tiles[t.id].owner === tradeTo).map((t) => ({ id: t.id, name: tileShortName(t), price: t.price ?? 0, houses: game.tiles[t.id].houses, kind: t.kind, group: t.group }))}
              selectable
              leftSelected={tradeGive}
              rightSelected={tradeGet}
              onLeftToggle={(id) => setTradeGive(tradeGive.includes(id) ? tradeGive.filter((x) => x !== id) : [...tradeGive, id])}
              onRightToggle={(id) => setTradeGet(tradeGet.includes(id) ? tradeGet.filter((x) => x !== id) : [...tradeGet, id])}
              onLeftCash={setTradeGiveCash}
              onRightCash={setTradeGetCash}
              leftCards={tradeGiveCards}
              leftCardsHeld={game.players[0].jailCards}
              onLeftCards={setTradeGiveCards}
              rightCards={tradeGetCards}
              rightCardsHeld={game.players[tradeTo]?.jailCards ?? 0}
              onRightCards={setTradeGetCards}
            />
          </div>
          {tradeResult && <p style={{ fontSize: 14, color: "#a8ff3e" }}>{tradeResult}</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button
              onClick={sendTradeOffer}
              style={btnPurple}
            >{negotiating ? "✈ Send counter-offer" : "✈ Send trade"}</button>
            <button onClick={() => { setTradeOpen(false); setNegotiating(null); setTradePicking(false); }} style={btnGhost}>Close</button>
          </div>
            </>
          )}
        </TradeModal>
      )}

      {/* Game over — Richup style: dimmed board, dice icons, winner, statistics, confetti */}
      {game.winner !== null && !gameOverHidden && (
        <>
          {/* Pass 3 round-3: Richup 2026 game-over is a full-screen dim with
              NO boxed modal; statistics live in a right-hand panel (V2
              1623.3s + 2657.5s). Centre column holds the winner/buttons/share;
              right panel holds Game statistics. */}
          <div className="game-over-overlay" style={{ position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16, overflowY: "auto", gap: 40, flexWrap: "wrap" }}>
            <button onClick={() => setGameOverHidden(true)} style={{ position: "absolute", top: 16, right: 16, padding: "8px 12px", borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 700, fontSize: 12, zIndex: 61 }}>Back to board</button>
            <div className="gameover-pop" style={{ textAlign: "center", width: 560, maxWidth: "94vw" }}>
              {/* Richup winner stagger (1s each): icon delay .2s, title no
                  delay, label delay .5s, name delay 1s (replaces the old
                  uniform 1.4s .winner-reveal stagger). */}
              <div style={{ display: "flex", gap: 10, justifyContent: "center", marginBottom: 6, animation: "winnerFadeIn 1s ease-out 0.2s both" }}>
                <MiniDie />
                <MiniDie />
              </div>
              <h2 className="game-over-title" style={{ margin: "4px 0 2px", color: "#fff", fontWeight: 900, animation: "winnerFadeIn 1s ease-out 0s both" }}>Game over!</h2>
              <div style={{ color: "#9a9ab8", fontSize: 18, animation: "winnerFadeIn 1s ease-out 0.5s both" }}>and the winner is...</div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 12, animation: "winnerFadeIn 1s ease-out 1s both" }}>
                <FaceToken color={game.players[game.winner].color} size={44} name={game.players[game.winner].name} />
                <span style={{ fontSize: 30, fontWeight: 800, color: "#fff" }}>{game.players[game.winner].name}</span>
              </div>
              <div style={{ fontSize: 24, fontWeight: 800, color: "#22C55E", marginTop: 6, animation: "winnerFadeIn 1s ease-out 1s both" }}>{fmt(game.players[game.winner].money)}</div>
              {/* Winner's properties — listed explicitly so the end state is
                  unambiguous: ONLY tiles the winner actually owns appear
                  here. Bankrupt players' properties return to the bank
                  (unowned) unless owed to a specific creditor, and the
                  finished board shows those tiles with no owner strip.
                  Verified by simulation (200 Monte Carlo games): the winner
                  owning all 28 is the normal end state under the
                  creditor-bankruptcy rule, not a transfer bug — so the list
                  is the authoritative record. */}
              <div style={{ marginTop: 14, background: "#14142e", borderRadius: 10, padding: "12px 14px", textAlign: "left" }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: "#a78bfa", marginBottom: 8 }}>
                  Properties owned by {game.players[game.winner].name} ({game.board.filter((t) => game.tiles[t.id].owner === game.winner).length})
                </div>
                {game.board.filter((t) => game.tiles[t.id].owner === game.winner).length === 0 ? (
                  <div style={{ fontSize: 13, color: "#9a9ab8" }}>No properties — won by outlasting everyone else.</div>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {game.board.filter((t) => game.tiles[t.id].owner === game.winner).map((t) => (
                      <span key={t.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#23234d", borderRadius: 999, padding: "4px 10px", fontSize: 12, color: "#fff", fontWeight: 700 }}>
                        {tileShortName(t)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8, marginTop: 16, background: "#14142e", borderRadius: 10, padding: "12px 10px", textAlign: "left" }}>
                {[
                  ["Duration", fmtDuration(durationSec)],
                  ["Turns", `${game.totalTurns}`],
                  ["Doubles", `${game.doublesCount}`],
                  ["Trades", `${game.trades}`],
                  ["Chat messages", `${chatMessages.length}`],
                ].map(([label, value]) => (
                  <div key={label}>
                    <div style={{ fontSize: 11, color: "#9a9ab8" }}>{label}</div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#fff", marginTop: 2, overflowWrap: "break-word" }}>{value}</div>
                  </div>
                ))}
              </div>
              <NetWorthGraph data={netWorth} players={game.players.map((p) => ({ id: p.id, name: p.name, color: p.color }))} />
              <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
                <button onClick={() => { setSelectedTile(null); startGame(); }} style={{ ...btnPurple, flex: 1, padding: 12, whiteSpace: "nowrap" }}>↻ Another game</button>
                <button onClick={() => { setGame(null); setSelectedTile(null); glidePosRef.current = {}; setGlidePos({}); setScreen("lobby"); }} style={{ ...btnPurple, flex: 1, padding: 12, whiteSpace: "nowrap" }}>✕ Back to lobby</button>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: "#9a9ab8" }}>Share with friends</span>
                <button onClick={copyLink} style={{ padding: "7px 12px", borderRadius: 8, border: "none", background: "#14142e", color: "#eef1f8", fontWeight: 700, fontSize: 12 }}>{copied ? "Copied!" : "Copy link"}</button>
                <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(liveUrl)}`} target="_blank" rel="noreferrer" style={{ padding: "7px 12px", borderRadius: 8, background: "#1877f2", color: "#fff", fontWeight: 700, fontSize: 12, textDecoration: "none" }}>Facebook</a>
                <a href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(liveUrl)}&text=${encodeURIComponent("Play Monopoly Bangladesh — build your Dhaka empire!")}`} target="_blank" rel="noreferrer" style={{ padding: "7px 12px", borderRadius: 8, background: "#000", color: "#fff", fontWeight: 700, fontSize: 12, textDecoration: "none", border: "1px solid #2c2c5e" }}>X</a>
                <a href={`https://wa.me/?text=${encodeURIComponent(`Play Monopoly Bangladesh with me! ${liveUrl}`)}`} target="_blank" rel="noreferrer" style={{ padding: "7px 12px", borderRadius: 8, background: "#25d366", color: "#fff", fontWeight: 700, fontSize: 12, textDecoration: "none" }}>WhatsApp</a>
                <a href={`https://t.me/share/url?url=${encodeURIComponent(liveUrl)}&text=${encodeURIComponent("Play Monopoly Bangladesh — build your Dhaka empire!")}`} target="_blank" rel="noreferrer" style={{ padding: "7px 12px", borderRadius: 8, background: "#229ed9", color: "#fff", fontWeight: 700, fontSize: 12, textDecoration: "none" }}>Telegram</a>
              </div>
            </div>
            {/* Right panel — Game statistics (Richup 2026, V2 1623.3s +
                2657.5s): leaderboard # / Player / Turns survived, winner
                first then turns survived desc, rank 1's value cell reads
                "winner" instead of a turns number, values as uniform
                player-colour pills (not proportional bars). */}
            <div style={{ background: "#14142e", borderRadius: 12, padding: "20px 18px", width: 340, maxWidth: "94vw", textAlign: "left" }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#a78bfa", marginBottom: 8 }}>Game statistics</div>
              {[...game.players].sort((a, b) => (a.id === game.winner ? -1 : b.id === game.winner ? 1 : (b.turns ?? 0) - (a.turns ?? 0))).map((p, i) => {
                const props = game.board.filter((t) => game.tiles[t.id].owner === p.id);
                const houses = props.reduce((s, t) => s + game.tiles[t.id].houses, 0);
                const isWinner = p.id === game.winner;
                return (
                  <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", fontSize: 13, color: "#c6cfe6" }}>
                    <span style={{ width: 18, color: "#9a9ab8", fontWeight: 800 }}>{i + 1}</span>
                    <FaceToken color={p.color} size={24} name={p.name} />
                    <span style={{ flex: 1, minWidth: 0, textAlign: "left", color: "#fff", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
                    <span style={{ width: 60, textAlign: "right", background: p.color, color: isLightHex(p.color) ? "#111827" : "#fff", fontWeight: 800, fontSize: 12, borderRadius: 999, padding: "3px 8px", whiteSpace: "nowrap" }}>{isWinner ? "winner" : `${p.turns ?? 0}`}</span>
                    {showAllStats && <span style={{ whiteSpace: "nowrap", color: "#9a9ab8" }}>{props.length} props · {houses} bldg</span>}
                  </div>
                );
              })}
              <button onClick={() => setShowAllStats((s) => !s)} style={{ ...btnPurple, width: "100%", marginTop: 14, padding: 11 }}>{showAllStats ? "📈 Hide statistics" : "📈 View all statistics"}</button>
              <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid #2c2c5e", fontSize: 12, color: "#9a9ab8", letterSpacing: 1 }}>
                JOIN THE COMMUNITY RICHUP.IO ON DISCORD
              </div>
              <button onClick={() => showToast("Join the Richup Discord community from richup.io")} style={{ marginTop: 8, padding: "8px 16px", borderRadius: 8, border: "none", background: "#5865F2", color: "#fff", fontWeight: 700, fontSize: 13 }}>Discord</button>
            </div>
          </div>
          <Confetti pieces={confettiPieces} />
        </>
      )}
      {/* Timed-out overlay (Richup): the human was removed after 2
          consecutive auto-acted turns. Keep watching = spectator (close
          the overlay, stay on the board); Back to home = lobby. */}
      {timedOut && game.winner === null && (
        <div style={{ position: "fixed", inset: 0, zIndex: 104, background: "#000000a6", backdropFilter: "blur(0.125rem)", WebkitBackdropFilter: "blur(0.125rem)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ background: "#29203f", borderRadius: "0.75rem", maxWidth: "26rem", width: "100%", padding: "2rem 1.75rem", textAlign: "center", color: "#fff" }}>
            <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 10 }}>Your time ran out</div>
            <p style={{ fontSize: 14, lineHeight: 1.6, color: "#cec6e1", margin: "0 0 18px" }}>You were removed to keep the game moving. Leaving or timing out costs 1 karma.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              <button onClick={() => setTimedOut(false)} style={{ ...btnPurple, flex: 1, padding: 12 }}>Keep watching</button>
              <button onClick={() => { setTimedOut(false); setGame(null); setSelectedTile(null); glidePosRef.current = {}; setGlidePos({}); setScreen("lobby"); }} style={{ ...btnPurple, flex: 1, padding: 12 }}>Back to home</button>
            </div>
          </div>
        </div>
      )}
      {/* Results dismissed with "Back to board" — reopen them from here. */}
      {game.winner !== null && gameOverHidden && (
        <button onClick={() => setGameOverHidden(false)} style={{ position: "fixed", right: 16, bottom: 16, zIndex: 70, padding: "12px 18px", borderRadius: 10, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 800, fontSize: 14, boxShadow: "0 4px 18px rgba(0,0,0,0.5)" }}>🏆 View results</button>
      )}
    </div>
  );
}

/* ============================== Richup-style UI pieces ============================== */

const btnPurple: React.CSSProperties = { padding: "10px 18px", borderRadius: 8, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 700 };
/** Deed-card action buttons (Richup): icon-only squares, tooltip shows the amount/effect. */
const deedIconBtn: React.CSSProperties = { width: 44, height: 44, borderRadius: 10, border: "none", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", fontWeight: 800, fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center" };
const btnGhost: React.CSSProperties = { padding: "10px 18px", borderRadius: 8, border: "1px solid #7c5cff", background: "transparent", color: "#c9bfff", fontWeight: 700 };

/** Auction modal (Richup): bid history newest-first, a leader-colour bar
    segment, and an "Ends in N…" / "Sold in N… 🔨" countdown that resets on
    every bid. The parent restarts the countdown whenever the history grows
    (i.e. on a new bid).
    Bar (Rebuild 20 — CORRECTS the Pass 3 reading): the bar FILLS
    left-to-right in the CURRENT LEADER's player colour over the 10s
    countdown (width = elapsed / 10s). The old V4-2022 note ("fixed
    ~15% segment, does not drain") is superseded: live verification
    2026-12-04 showed the fixed width stuck at ~14% at 0s and 7s into
    the countdown while Richup's fills. Colour: white (253,250,255)
    with no bids yet, the leader's colour once bidding starts, on the
    dark track (37,31,59).
    Label (same V4 modal): "Ends in 9…" before the first bid, switching to
    "Sold in N…" once bidding starts. */
function AuctionModal({ game, auction, isMyTurn, onBid, onTimeout, onClose }: {
  game: GameState;
  auction: { tile: number; bid: number; bidder: number | null; passed: number[]; current: number; history: { bidder: number; amount: number }[] };
  isMyTurn: boolean;
  onBid: (a: "bid2" | "bid10" | "bid100" | "pass") => void;
  onTimeout: () => void;
  onClose?: () => void;
}) {
  const [left, setLeft] = useState(AUCTION_COUNTDOWN);
  const lastHistory = auction.history.length;
  // Reset on a new bid (history grows) AND when the turn passes to the
  // next bidder (a pass does not grow history, so without this the next
  // bidder inherits a nearly-expired clock).
  useEffect(() => { setLeft(AUCTION_COUNTDOWN); }, [lastHistory, auction.current]);
  // Pass 3 round-2 F1 (V4 t≈236–243s): Richup shows a transient green
  // "+$raise" beside "Current bid" on every new bid (e.g. "+$100" when the
  // bid jumps $132 → $232), fading within ~1s. raise = latest bid − the
  // bid before it (0 before the first bid). Evidence is 2022-only — no
  // 2026 auction modal exists in any video to confirm it survived.
  const [raise, setRaise] = useState<{ amount: number; key: number } | null>(null);
  const [raiseVisible, setRaiseVisible] = useState(false);
  useEffect(() => {
    if (lastHistory === 0) return;
    const h = auction.history;
    const latest = h[h.length - 1].amount;
    const prevAmt = h.length >= 2 ? h[h.length - 2].amount : 0;
    const r = latest - prevAmt;
    if (r <= 0) return;
    setRaise({ amount: r, key: lastHistory });
    setRaiseVisible(true);
    const fade = setTimeout(() => setRaiseVisible(false), 700);
    const clear = setTimeout(() => setRaise(null), 1000);
    return () => { clearTimeout(fade); clearTimeout(clear); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastHistory]);
  // ROOT CAUSE of the frozen "Sold in N… 🔨" countdown (verified: it ticked
  // ~1/min and froze): this effect depended on `onTimeout`, which is a new
  // function identity on every parent render — and the parent re-renders
  // every second (the turn clock's setTurnLeft). Each re-render cleared the
  // 1s timer before it could fire. Keep the latest callback in a ref and
  // depend only on `left`, so the countdown ticks every real second.
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;
  useEffect(() => {
    if (left <= 0) { onTimeoutRef.current(); return; }
    const t = setTimeout(() => setLeft((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const myMoney = game.players[0].money;
  const tile = game.board[auction.tile];
  const bids: { inc: 2 | 10 | 100; label: string }[] = [
    { inc: 2, label: "+$2" },
    { inc: 10, label: "+$10" },
    { inc: 100, label: "+$100" },
  ];
  return (
    <Modal title={`🔨 Auction — ${tileShortName(game.board[auction.tile])}`} onClose={onClose} wide>
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
      <p style={{ fontSize: 15, textAlign: "center" }}>
        Current bid: <b style={{ color: "#f6c90e" }}>{fmt(auction.bid)}</b>
        {auction.bidder !== null ? ` by ${game.players[auction.bidder].name}` : " (no bids yet)"}
        {/* Pass 3 round-2 F1: transient green "+$raise" (V4 t≈236–243s),
            fades out within ~1s of the bid. */}
        {raise && (
          <span key={raise.key} style={{ color: "#22C55E", fontWeight: 800, marginLeft: 8, opacity: raiseVisible ? 1 : 0, transition: "opacity 0.3s ease-out" }}>+{fmt(raise.amount)}</span>
        )}
      </p>
      <p style={{ textAlign: "center", color: "#9a9ab8", fontSize: 13, marginTop: 2 }}>
        Now bidding: <b style={{ color: "#fff" }}>{game.players[auction.current].name}</b> · Your money: {fmt(myMoney)}
      </p>
      <p style={{ textAlign: "center", fontSize: 14, fontWeight: 800, color: "#7dff9a", marginTop: 8 }}>
        {auction.history.length === 0 ? `Ends in ${left}…` : `Sold in ${left}…`}
      </p>
      {/* Leader-colour bar (Rebuild 20): FILLS left-to-right in the
          current leader's player colour over the 10s countdown — width
          is the elapsed fraction (AUCTION_COUNTDOWN - left) /
          AUCTION_COUNTDOWN. Corrects the Pass 3 "fixed ~15%" reading
          (see the AuctionModal doc comment above). Colour is still the
          leader's (white while nobody has bid) on the dark track
          (37,31,59). */}
      <div style={{ height: 8, borderRadius: 999, background: "#251f3b", overflow: "hidden", margin: "6px 0 12px" }}>
        <div style={{ height: "100%", width: `${((AUCTION_COUNTDOWN - left) / AUCTION_COUNTDOWN) * 100}%`, background: auction.bidder !== null ? game.players[auction.bidder].color : "#fdfaff", borderRadius: 999 }} />
      </div>
      {auction.history.length > 0 && (
        <div style={{ maxHeight: 110, overflowY: "auto", marginBottom: 12, border: "1px solid #2b2b57", borderRadius: 8, padding: "6px 10px" }}>
          {[...auction.history].reverse().map((h, i) => (
            <div key={`${h.bidder}-${h.amount}-${i}`} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "2px 0", color: i === 0 ? "#fff" : "#9a9ab8" }}>
              <span>{game.players[h.bidder].name}</span>
              <b>{fmt(h.amount)}</b>
            </div>
          ))}
        </div>
      )}
      {isMyTurn ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          {bids.map((b) => (
            <button
              key={b.inc}
              onClick={() => onBid(`bid${b.inc}` as "bid2" | "bid10" | "bid100")}
              disabled={myMoney < auction.bid + b.inc}
              style={{ padding: "10px 14px", background: "#2f7bff", color: "#fff", border: "none", borderRadius: 8, fontWeight: 800, opacity: myMoney < auction.bid + b.inc ? 0.45 : 1 }}
            >
              {b.label} ({fmt(auction.bid + b.inc)})
            </button>
          ))}
          <button onClick={() => onBid("pass")} style={{ padding: "10px 14px", background: "#55556e", color: "#fff", border: "none", borderRadius: 8, fontWeight: 800 }}>Pass</button>
        </div>
      ) : (
        <p style={{ textAlign: "center", color: "#9a9ab8" }}>Waiting for {game.players[auction.current].name} to bid or pass…</p>
      )}
        </div>
        <div style={{ width: 190, flexShrink: 0, background: "#23234d", borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: "#fff", marginBottom: 8 }}>Rent</div>
          {tile.kind === "place" && tile.rentLevels && (
            <div>
              {[["with rent", 0], ["with one house", 1], ["with two houses", 2], ["with three houses", 3], ["with four houses", 4], ["with a hotel", 5]].map(([label, lvl]) => (
                <div key={label as string} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "3px 0" }}>
                  <span style={{ color: "#c6cfe6" }}>{label}</span><b>{fmt(tile.rentLevels![lvl as number])}</b>
                </div>
              ))}
              {/* Footer, same 3-column Price | house | hotel line as the deed
                  card: V4 3:55 shows "Price $220 | 🏠 $150 | 🏨 $150" under
                  the auction rent table. The M34 panel showed the rent table
                  + Price only (round-2 F2). Transports/utilities have no
                  house or hotel cost, so only places get this footer. */}
              <div style={{ borderTop: "1px solid #2c2c5e", marginTop: 6, paddingTop: 8, display: "flex", justifyContent: "space-between", textAlign: "center" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: "#c6cfe6" }}>Price</div>
                  <div style={{ fontWeight: 800, fontSize: 13, marginTop: 2 }}>{fmt(tile.price ?? 0)}</div>
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <HouseGlyph size={15} color="#fff" />
                  <div style={{ fontWeight: 800, fontSize: 13, marginTop: 2 }}>{fmt(tile.houseCost ?? 0)}</div>
                </div>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <HotelGlyph size={15} color="#fff" />
                  <div style={{ fontWeight: 800, fontSize: 13, marginTop: 2 }}>{fmt(tile.houseCost ?? 0)}</div>
                </div>
              </div>
            </div>
          )}
          {tile.kind === "transport" && (
            <div>
              {[["1 transport", 25], ["2 transports", 50], ["3 transports", 100], ["4 transports", 200]].map(([label, amount]) => (
                <div key={label as string} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "3px 0" }}>
                  <span style={{ color: "#c6cfe6" }}>{label}</span><b>{fmt(amount as number)}</b>
                </div>
              ))}
            </div>
          )}
          {tile.kind === "utility" && (
            <div style={{ fontSize: 12, lineHeight: 1.6, color: "#c6cfe6" }}>
              If one company is owned, get $4 × 🎲. If two companies are owned, get $10 × 🎲.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// Modal props: zIndex (default 50) — the bankruptcy confirmation uses
// 60 so it renders ABOVE other modals (both were zIndex 50, and the
// later-in-DOM modal painted on top of it, hiding its buttons).
// nonBlocking — when true the backdrop lets clicks through (pointerEvents
// "none") and only the panel itself catches them, so the board and the
// property list stay clickable while the modal is open.
function Modal({ title, children, onClose, zIndex = 50, nonBlocking = false, wide = false, pinFooter = false, closeOnBackdrop = false }: { title: string; children: React.ReactNode; onClose?: () => void; zIndex?: number; nonBlocking?: boolean; wide?: boolean; pinFooter?: boolean; closeOnBackdrop?: boolean }) {
  return (
    <div onClick={closeOnBackdrop && onClose ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex, padding: 16, ...(nonBlocking ? { pointerEvents: "none" } : {}) }}>
      {/* pinFooter (Board maps modal only, Rebuild 17 #2): cap the panel at the
          viewport height and lay it out as a flex column, so the caller's
          scrollable list can shrink while its footer button stays visible.
          Without this the panel grows past the viewport and the footer is
          unreachable — there is no scroll container otherwise. */}
      <div className="modal-pop" style={{ background: "#1e1e42", border: "1px solid #2c2c5e", borderRadius: 14, padding: 20, width: wide ? 640 : 420, maxWidth: "94vw", position: "relative", ...(nonBlocking ? { pointerEvents: "auto" } : {}), ...(pinFooter ? { maxHeight: "calc(100vh - 32px)", display: "flex", flexDirection: "column" } : {}) }}>
        {onClose && <button onClick={onClose} style={{ position: "absolute", top: 10, right: 10, width: 30, height: 30, borderRadius: "50%", background: "#14142e", border: "none", color: "#fff", fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>}
        <h3 style={{ margin: "0 0 10px", color: "#fff", textAlign: "center", ...(pinFooter ? { flexShrink: 0 } : {}) }}>{title}</h3>
        {children}
      </div>
    </div>
  );
}

function TradeModal({ title, children, onClose, showChat }: { title: string; children: React.ReactNode; onClose: () => void; showChat?: boolean }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
      <div className="modal-pop" style={{ background: "#1e1e42", border: "1px solid #2c2c5e", borderRadius: 14, padding: 22, width: 560, maxWidth: "94vw", maxHeight: "88vh", overflowY: "auto", position: "relative" }}>
        <button onClick={onClose} style={{ position: "absolute", top: 12, right: 12, width: 30, height: 30, borderRadius: "50%", background: "#14142e", border: "none", color: "#fff", fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        <h3 style={{ margin: "0 0 16px", color: "#fff", textAlign: "center", fontSize: 17 }}>{title}</h3>
        {children}
        {/* The 💬 icon is on the Create/counter-offer modal only (Pass 2:
            S3 shows the View-trade modal's bottom-left corner empty). */}
        {showChat && <span style={{ position: "absolute", left: 14, bottom: 12, fontSize: 18, opacity: 0.7 }}>💬</span>}
      </div>
    </div>
  );
}

function TradeSides(props: {
  leftName: string; leftColor: string; leftCash: number; leftMax: number; leftTiles: { id: number; name: string; price: number; houses: number; kind: Tile["kind"]; group?: number }[];
  rightName: string; rightColor: string; rightCash: number; rightMax: number; rightTiles: { id: number; name: string; price: number; houses: number; kind: Tile["kind"]; group?: number }[];
  selectable?: boolean;
  leftSelected?: number[]; rightSelected?: number[];
  onLeftToggle?: (id: number) => void; onRightToggle?: (id: number) => void;
  onLeftCash?: (v: number) => void; onRightCash?: (v: number) => void;
  leftCards?: number; leftCardsHeld?: number; onLeftCards?: (v: number) => void;
  rightCards?: number; rightCardsHeld?: number; onRightCards?: (v: number) => void;
}) {
  return (
    <div style={{ display: "flex", gap: 14, alignItems: "stretch" }}>
      <TradeSide name={props.leftName} color={props.leftColor} cash={props.leftCash} max={props.leftMax} tiles={props.leftTiles} selectable={props.selectable} selectedIds={props.leftSelected} onToggle={props.onLeftToggle} onCashChange={props.onLeftCash} cards={props.leftCards} cardsHeld={props.leftCardsHeld} onCardsChange={props.onLeftCards} />
      <div style={{ width: 12, background: "linear-gradient(to top left, #6647e0, #8c47e0)", borderRadius: 6, position: "relative", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ position: "absolute", background: "#23234d", borderRadius: "50%", width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 13, fontWeight: 800 }}>↔</span>
      </div>
      <TradeSide name={props.rightName} color={props.rightColor} cash={props.rightCash} max={props.rightMax} tiles={props.rightTiles} selectable={props.selectable} selectedIds={props.rightSelected} onToggle={props.onRightToggle} onCashChange={props.onRightCash} cards={props.rightCards} cardsHeld={props.rightCardsHeld} onCardsChange={props.onRightCards} />
    </div>
  );
}

function TradeSide({ name, color, cash, max, tiles, selectable, selectedIds, onToggle, onCashChange, cards, cardsHeld, onCardsChange }: {
  name: string; color: string; cash: number; max: number;
  tiles: { id: number; name: string; price: number; houses: number; kind: Tile["kind"]; group?: number }[];
  selectable?: boolean; selectedIds?: number[]; onToggle?: (id: number) => void; onCashChange?: (v: number) => void;
  cards?: number; cardsHeld?: number; onCardsChange?: (v: number) => void;
}) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <FaceToken color={color} size={28} name={name} />
        <b style={{ color: "#fff", fontSize: 15 }}>{name}</b>
      </div>
      {/* Richup (V0 7:25): the slider caps at the player's TRUE cash —
          Shabby's slider reads 0–23 when he has $23. No 100 floor. */}
      <input
        type="range" className="trade-slider" min={0} max={max} value={Math.min(cash, max)}
        {...(selectable && onCashChange ? { onChange: (e: React.ChangeEvent<HTMLInputElement>) => onCashChange(Number(e.target.value)) } : { readOnly: true })}
      />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#9a9ab8", marginTop: 2 }}>
        <span>0</span><span>{max}</span>
      </div>
      <div style={{ textAlign: "center", marginTop: 4 }}>
        <span style={{ display: "inline-block", background: "linear-gradient(to top left, #6647e0, #8c47e0)", color: "#fff", borderRadius: 999, padding: "2px 12px", fontSize: 12, fontWeight: 700 }}>{fmtPill(cash)}</span>
      </div>
      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
        {tiles.length === 0 && <div style={{ fontSize: 12, color: "#6f78a8" }}>No properties</div>}
        {tiles.map((t) => {
          const unavailable = t.houses > 0;
          const selected = selectedIds?.includes(t.id) ?? false;
          // Richup row states: purple = selected, dark = unselected, grey = unavailable (has houses).
          const bg = !selectable ? "#7c5cff" : unavailable ? "#55556e" : selected ? "#7c5cff" : "#23234d";
          return (
            <div
              key={t.id}
              onClick={selectable && !unavailable && onToggle ? () => onToggle(t.id) : undefined}
              title={unavailable ? "Properties with houses can't be traded" : undefined}
              style={{ background: bg, opacity: unavailable ? 0.6 : 1, cursor: selectable && !unavailable ? "pointer" : "default", color: "#fff", borderRadius: 10, padding: "8px 12px", fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}
            >
              {t.kind === "place" && t.group !== undefined ? (
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: GROUPS[t.group].color, flexShrink: 0 }} />
              ) : t.kind === "transport" ? (
                <span style={{ fontSize: 14, flexShrink: 0, lineHeight: 1 }}>✈️</span>
              ) : t.kind === "utility" ? (
                <span style={{ fontSize: 14, flexShrink: 0, lineHeight: 1 }}>⚡</span>
              ) : null}
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span><b style={{ marginLeft: "auto", whiteSpace: "nowrap", flexShrink: 0 }}>{fmt(t.price)}</b>
            </div>
          );
        })}
      </div>
      {/* Pardon cards (Richup: $50/card): pink row — in the editor it
          toggles 0/1 when the player holds a card; read-only views show
          it only when cards are in the trade. */}
      {((cards ?? 0) > 0 || (selectable && (cardsHeld ?? 0) > 0)) && (
        <div
          onClick={selectable && onCardsChange && (cardsHeld ?? 0) > 0 ? () => onCardsChange((cards ?? 0) > 0 ? 0 : 1) : undefined}
          title="Pardon card — worth $50 in a trade"
          style={{ marginTop: 6, background: (cards ?? 0) > 0 ? "#cf6a87" : "#23234d", border: "1px solid #cf6a87", color: "#fff", borderRadius: 10, padding: "8px 12px", fontSize: 13, display: "flex", alignItems: "center", gap: 8, cursor: selectable && (cardsHeld ?? 0) > 0 ? "pointer" : "default" }}
        >
          <span style={{ fontSize: 14, flexShrink: 0, lineHeight: 1 }}>🃏</span>
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Pardon card</span>
          <b style={{ marginLeft: "auto", whiteSpace: "nowrap", flexShrink: 0 }}>{(cards ?? 0) > 0 ? `× ${cards}` : `× ${cardsHeld ?? 0} held`}</b>
        </div>
      )}
    </div>
  );
}

/** Round cartoon face token: a bright blob with two big white googly eyes
    close together in the upper-middle, pupils offset to the lower-right for
    the playful sideways look, and a small smile — exactly like Richup's blobs.
    `flat` renders the solid colour only (no eyes/smile): Richup's appearance
    picker shows unselected faces flat and eyes only on the selected one. */
function FaceToken({ color, size, name, flat }: { color: string; size: number | string; name: string; flat?: boolean }) {
  return (
    <span
      title={name}
      style={{
        width: size, height: size, borderRadius: "50%", background: color, flexShrink: 0,
        display: "inline-block", position: "relative",
        boxShadow: "0 1px 3px rgba(0,0,0,0.4)",
      }}
    >
      {!flat && (
        <>
          <span style={{ position: "absolute", left: "24%", top: "24%", width: "25%", height: "25%", borderRadius: "50%", background: "#fff" }}>
            <span style={{ position: "absolute", left: "42%", top: "42%", width: "55%", height: "55%", borderRadius: "50%", background: "#111" }} />
          </span>
          <span style={{ position: "absolute", right: "24%", top: "24%", width: "25%", height: "25%", borderRadius: "50%", background: "#fff" }}>
            <span style={{ position: "absolute", left: "42%", top: "42%", width: "55%", height: "55%", borderRadius: "50%", background: "#111" }} />
          </span>
          <span style={{ position: "absolute", left: "35%", bottom: "16%", width: "30%", height: "12%", borderBottom: "2px solid #111", borderRadius: "50%" }} />
        </>
      )}
    </span>
  );
}

function HouseGlyph({ size, color = "#111" }: { size: number | string; color?: string }) {
  return (
    <svg style={{ width: size, height: size, display: "block", filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))" }} viewBox="0 0 24 24" fill={color} aria-label="house">
      <path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3l9-8z" />
    </svg>
  );
}

function HotelGlyph({ size, color = "#111" }: { size: number | string; color?: string }) {
  return (
    <svg style={{ width: size, height: size, display: "block", filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))" }} viewBox="0 0 24 24" fill={color} aria-label="hotel">
      <path d="M5 21V5a2 2 0 012-2h6a2 2 0 012 2v16h-3v-4H8v4H5zm4-12h2v2H9v-2zm4 0h2v2h-2v-2zm-4 4h2v2H9v-2zm4 0h2v2h-2v-2z" />
    </svg>
  );
}

function PlaneGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="airport">
      <defs>
        <linearGradient id="planeGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#aab2d8" />
        </linearGradient>
      </defs>
      <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L19 19v-5.5l2 2.5z" fill="url(#planeGrad)" />
    </svg>
  );
}

function JailBars({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" fill="none" strokeWidth="2.4" aria-label="jail">
      <defs>
        <linearGradient id="jailGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#9aa3c7" />
        </linearGradient>
      </defs>
      <path d="M5 3v18M10 3v18M15 3v18M20 3v18M3 5h18M3 19h18" stroke="url(#jailGrad)" />
    </svg>
  );
}

/** Richup's Vacation palm: green fronds (gradient), a brown trunk and a tan
    sand mound at the base — never yellow. */
function PalmGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="vacation">
      <defs>
        <linearGradient id="palmLeafGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4ade80" />
          <stop offset="100%" stopColor="#16a34a" />
        </linearGradient>
        <linearGradient id="palmSandGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f0d09a" />
          <stop offset="100%" stopColor="#d9b380" />
        </linearGradient>
      </defs>
      <path d="M12 10C9 7 5 6.5 2 8c2.5 1 5 3 6.5 5 .5-1.2 1.5-2.4 3.5-3zm0 0c3-3 7-3.5 10-2-2.5 1-5 3-6.5 5-.5-1.2-1.5-2.4-3.5-3zm0 0c-.5-3.5 1-7 4-9-.5 2.5-1.5 5-3 7-.5-.5-1-1-1 2z" fill="url(#palmLeafGrad)" opacity="0.95" />
      <path d="M11.4 21c.2-4.5.8-8.2 1.9-10.6.2-.4.8-.5 1.1-.1.2.3.1.6-.1.9-1 2.2-1.6 5.6-1.9 9.8H11.4z" fill="#8b5a2b" />
      <path d="M3 22c1.5-3 4.5-4.5 9-4.5S19.5 19 21 22z" fill="url(#palmSandGrad)" />
    </svg>
  );
}

function SkullGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="go to prison">
      <defs>
        <linearGradient id="skullGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#aab2cc" />
        </linearGradient>
      </defs>
      <path d="M12 2a8 8 0 00-8 8c0 2.9 1.6 5.4 4 6.8V20a2 2 0 002 2h4a2 2 0 002-2v-3.2c2.4-1.4 4-3.9 4-6.8a8 8 0 00-8-8zM8.5 12a1.8 1.8 0 110-3.6 1.8 1.8 0 010 3.6zm7 0a1.8 1.8 0 110-3.6 1.8 1.8 0 010 3.6zM11 15h2l-.7 2.5h-.6L11 15z" fill="url(#skullGrad)" />
    </svg>
  );
}

function ChestGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="treasure">
      <defs>
        <linearGradient id="chestGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd34d" />
          <stop offset="55%" stopColor="#f5a623" />
          <stop offset="100%" stopColor="#e8890c" />
        </linearGradient>
      </defs>
      <path d="M4 9a8 8 0 018-8 8 8 0 018 8v1H4V9zm-1 3h18v8a1 1 0 01-1 1H4a1 1 0 01-1-1v-8zm9-1a1.5 1.5 0 100 3 1.5 1.5 0 000-3z" fill="url(#chestGrad)" />
    </svg>
  );
}

/** Richup's icon treatment: a large icon with a soft drop shadow and a radial
    highlight/glow behind it, filling its box. Wraps any tile icon (glyph,
    "?", "$", ⚡) — the glow colour matches the icon. */
function TileIcon({ glow, size, children }: { glow?: string | null; size: number | string; children: React.ReactNode }) {
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size, flexShrink: 0 }}>
      {/* The glow is optional: the Vacation palm is rendered WITHOUT it,
          because the green glow circle extended below the palm and sat
          behind the word "Vacation" like an odd blob. */}
      {glow && <span style={{ position: "absolute", inset: "-18%", borderRadius: "50%", background: `radial-gradient(circle, ${glow} 0%, transparent 70%)`, pointerEvents: "none" }} />}
      <span style={{ position: "relative", display: "inline-flex", filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.55))" }}>{children}</span>
    </span>
  );
}

/** Richup's Earnings Tax icon: a grey rounded square with a white "$" and a
    small white diagonal pencil across it. */
function TaxGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="earnings tax">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#55556e" />
      <text x="12" y="16.5" textAnchor="middle" fontSize="13" fontWeight="900" fill="#fff" fontFamily="Nunito, sans-serif">$</text>
      <path d="M14.5 17.5 L20 12" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Richup's START double-arrow: two solid lime triangles (fast-forward). */
function FastForwardGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 24 24" aria-label="fast forward">
      <defs>
        <linearGradient id="ffGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d9ff8a" />
          <stop offset="100%" stopColor="#7ddf1a" />
        </linearGradient>
      </defs>
      <path d="M3 5 L11.5 12 L3 19 Z" fill="url(#ffGrad)" />
      <path d="M12.5 5 L21 12 L12.5 19 Z" fill="url(#ffGrad)" />
    </svg>
  );
}

/** Standard Discord brand glyph (Font Awesome fab fa-discord), used for the
 *  Discord link on the landing page — not Richup brand art. */
function DiscordGlyph({ size }: { size: number | string }) {
  return (
    <svg style={{ width: size, height: size, display: "block" }} viewBox="0 0 576 512" fill="#fff" aria-label="Discord">
      <path d="M492.5 69.8c-.2-.3-.4-.6-.8-.7-38.1-17.5-78.4-30-119.7-37.1-.4-.1-.8 0-1.1.1s-.6.4-.8.8c-5.5 9.9-10.5 20.2-14.9 30.6-44.6-6.8-89.9-6.8-134.4 0-4.5-10.5-9.5-20.7-15.1-30.6-.2-.3-.5-.6-.8-.8s-.7-.2-1.1-.2c-41.3 7.1-81.6 19.6-119.7 37.1-.3.1-.6.4-.8.7-76.2 113.8-97.1 224.9-86.9 334.5 0 .3.1.5.2.8s.3.4.5.6c44.4 32.9 94 58 146.8 74.2.4.1.8.1 1.1 0s.7-.4.9-.7c11.3-15.4 21.4-31.8 30-48.8.1-.2.2-.5.2-.8s0-.5-.1-.8-.2-.5-.4-.6-.4-.3-.7-.4c-15.8-6.1-31.2-13.4-45.9-21.9-.3-.2-.5-.4-.7-.6s-.3-.6-.3-.9 0-.6.2-.9.3-.5.6-.7c3.1-2.3 6.2-4.7 9.1-7.1.3-.2.6-.4.9-.4s.7 0 1 .1c96.2 43.9 200.4 43.9 295.5 0 .3-.1.7-.2 1-.2s.7.2.9.4c2.9 2.4 6 4.9 9.1 7.2.2.2.4.4.6.7s.2.6.2.9-.1.6-.3.9-.4.5-.6.6c-14.7 8.6-30 15.9-45.9 21.8-.2.1-.5.2-.7.4s-.3.4-.4.7-.1.5-.1.8.1.5.2.8c8.8 17 18.8 33.3 30 48.8.2.3.6.6.9.7s.8.1 1.1 0c52.9-16.2 102.6-41.3 147.1-74.2.2-.2.4-.4.5-.6s.2-.5.2-.8c12.3-126.8-20.5-236.9-86.9-334.5zm-302 267.7c-29 0-52.8-26.6-52.8-59.2s23.4-59.2 52.8-59.2c29.7 0 53.3 26.8 52.8 59.2 0 32.7-23.4 59.2-52.8 59.2zm195.4 0c-29 0-52.8-26.6-52.8-59.2s23.4-59.2 52.8-59.2c29.7 0 53.3 26.8 52.8 59.2 0 32.7-23.2 59.2-52.8 59.2z" />
    </svg>
  );
}

/** Pip layout (3×3 grid cells 0–8) for each face. Opposite faces sum to 7: 1–6, 2–5, 3–4. */
const DIE_PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
/** Resting cube rotation that brings each face to the front — PURE face
    bases (Richup rest tilt rotateX(35deg) rotate(45deg) lives on the
    .die-rest wrapper around the cube, not in the face angles). */
const DIE_REST: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  6: { x: 0, y: 180 },
  2: { x: 0, y: -90 },
  5: { x: 0, y: 90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
};
/** One face of the cube: a flat white rounded square with that face's black pips. */
function DieFace({ value, size }: { value: number; size: number }) {
  const active = new Set(DIE_PIPS[value] ?? [4]);
  const z = size / 2;
  const faceTransform: Record<number, string> = {
    1: `rotateY(0deg) translateZ(${z}px)`,
    6: `rotateY(180deg) translateZ(${z}px)`,
    2: `rotateY(90deg) translateZ(${z}px)`,
    5: `rotateY(-90deg) translateZ(${z}px)`,
    3: `rotateX(90deg) translateZ(${z}px)`,
    4: `rotateX(-90deg) translateZ(${z}px)`,
  };
  return (
    <div
      style={{
        position: "absolute", inset: 0, borderRadius: size * 0.19,
        background: "#ffffff",
        boxShadow: "inset 0 -4px 0 rgba(0,0,0,0.10), inset 0 2px 0 rgba(255,255,255,0.9)",
        display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gridTemplateRows: "repeat(3, 1fr)",
        padding: size * 0.17,
        transform: faceTransform[value],
      }}
    >
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i} style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
          {active.has(i) && <span style={{ width: size * 0.15, height: size * 0.15, borderRadius: "50%", background: "#111827", boxShadow: "inset 0 1px 2px rgba(0,0,0,0.6)" }} />}
        </span>
      ))}
    </div>
  );
}

/**
 * White 3D die (80px in-game, Richup size): a real CSS cube (6 faces,
 * opposite faces sum to 7) inside a perspective scene. On a roll it
 * tumbles 1s cubic-bezier(0,0,0,1) — random 1-3 full turns per axis
 * (die 1 on X, die 2 on Y) plus a Z spin — via a CSS TRANSITION on the
 * cube's transform (the old die-flip keyframes baked in a multi-bounce
 * translateY hop, which Richup does not have). Rest tilt
 * rotateX(35deg) rotate(45deg) comes from the .die-rest wrapper; the
 * single 80px hop is the .die-hop class on the scene (held 500ms).
 * The two dice sit 40px apart (dice-wrap gap 2.5rem in globals.css).
 */
function Die({ value, rolling, variant, size = 140, spinsX, spinsY, spinsZ, hopping }: { value: number; rolling: boolean; variant: 1 | 2; size?: number; spinsX?: number; spinsY?: number; spinsZ?: number; hopping?: boolean }) {
  const prevRef = useRef(value);
  useEffect(() => { if (!rolling) prevRef.current = value; }, [rolling, value]);
  const start = DIE_REST[prevRef.current] ?? DIE_REST[1];
  const end = DIE_REST[value] ?? DIE_REST[1];
  // Total spin from the previous rest pose to the new one, plus the
  // random full turns for this roll.
  const totalX = end.x - start.x + 360 * (spinsX ?? (variant === 1 ? 1 : 0));
  const totalY = end.y - start.y + 360 * (spinsY ?? (variant === 1 ? 0 : 1));
  const totalZ = 360 * (spinsZ ?? 0);
  return (
    <div className={hopping ? "die-hop" : undefined} style={{ width: size, height: size, perspective: "1000px", position: "relative" }}>
      {/* Ground-shadow pool (static) + dark shadow (animates while rolling,
          soft resting ellipse when settled). Both sit below the cube's
          lowest dip so the tilted cube never hides them. */}
      <div
        style={{ position: "absolute", left: "50%", bottom: -size * 0.32, width: size * 1.55, height: size * 0.32, borderRadius: "50%", background: "radial-gradient(ellipse at center, rgba(150,165,255,0.30) 0%, rgba(150,165,255,0.12) 50%, rgba(150,165,255,0) 75%)", transform: "translateX(-50%)" }}
      />
      <div
        className={rolling ? "die-shadow" : "die-shadow-rest"}
        style={{ position: "absolute", left: "50%", bottom: -size * 0.40, width: size * 1.50, height: size * 0.32, borderRadius: "50%", background: "radial-gradient(ellipse at center, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.75) 50%, rgba(0,0,0,0) 78%)", transform: "translateX(-50%)" }}
      />
      <div className="die-rest" style={{ width: size, height: size, position: "relative", transformStyle: "preserve-3d" }}>
        <div
          className="die-cube"
          style={{
            width: size, height: size, position: "relative", transformStyle: "preserve-3d",
            transform: `rotateZ(${totalZ}deg) rotateX(${totalX}deg) rotateY(${totalY}deg)`,
            transition: rolling ? "transform 1s cubic-bezier(0,0,0,1)" : "none",
          }}
        >
          {[1, 6, 2, 5, 3, 4].map((f) => <DieFace key={f} value={f} size={size} />)}
        </div>
      </div>
    </div>
  );
}

/** Small white die icon used inside the Roll button. */
function MiniDie() {
  return (
    <span style={{ width: 18, height: 18, borderRadius: 4, background: "#fff", display: "inline-grid", gridTemplateColumns: "repeat(3,1fr)", gridTemplateRows: "repeat(3,1fr)", padding: 2.5 }}>
      {[0, 4, 8].map((i) => (
        <span key={i} style={{ gridColumn: (i % 3) + 1, gridRow: Math.floor(i / 3) + 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ width: 3.5, height: 3.5, borderRadius: "50%", background: "#111" }} />
        </span>
      ))}
    </span>
  );
}

/** Confetti for the Game over screen: dense small multicoloured pieces falling full-screen for ~8s. */
function Confetti({ pieces }: { pieces: { id: number; left: number; delay: number; duration: number; size: number; color: string; round: boolean; drift: number }[] }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 75, pointerEvents: "none", overflow: "hidden" }}>
      {pieces.map((pc) => (
        <span
          key={pc.id}
          className="confetti-piece"
          style={{
            left: `${pc.left}%`,
            width: pc.size,
            height: pc.round ? pc.size : pc.size * 1.6,
            background: pc.color,
            borderRadius: pc.round ? "50%" : 2,
            animationDelay: `${pc.delay}s`,
            animationDuration: `${pc.duration}s`,
            "--drift": `${pc.drift}px`,
          } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

/** "Net worth over time" line graph: one coloured line per player, $ vs turn.
    Losers' lines fall to $0 when they go bankrupt. */
function NetWorthGraph({ data, players }: { data: Record<number, number[]>; players: { id: number; name: string; color: string }[] }) {
  const W = 420, H = 150, PAD_L = 40, PAD_B = 18, PAD_T = 8;
  const all = Object.values(data).flat();
  const maxY = Math.max(1000, Math.ceil((Math.max(0, ...all) || 0) / 1000) * 1000);
  const n = Math.max(1, ...Object.values(data).map((a) => a.length));
  const x = (i: number) => PAD_L + (n <= 1 ? 0 : (i / (n - 1)) * (W - PAD_L - 8));
  const y = (v: number) => PAD_T + (1 - v / maxY) * (H - PAD_T - PAD_B);
  return (
    <div style={{ marginTop: 14, background: "#14142e", borderRadius: 10, padding: "10px 12px", textAlign: "left" }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", marginBottom: 6 }}>Net worth over time</div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={PAD_L} y1={y(maxY * f)} x2={W - 8} y2={y(maxY * f)} stroke="#2c2c5e" strokeWidth={1} />
            <text x={PAD_L - 6} y={y(maxY * f) + 4} textAnchor="end" fontSize={10} fill="#9a9ab8">{fmt(Math.round(maxY * f))}</text>
          </g>
        ))}
        {players.map((p) => {
          const arr = data[p.id] ?? [];
          if (arr.length === 0) return null;
          const pts = arr.map((v, i) => `${x(i)},${y(v)}`).join(" ");
          return (
            <g key={p.id}>
              <polyline points={pts} fill="none" stroke={p.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {arr.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={p.color} />)}
            </g>
          );
        })}
        <text x={W - 8} y={H - 4} textAnchor="end" fontSize={10} fill="#9a9ab8">Turn #</text>
      </svg>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 6 }}>
        {players.map((p) => (
          <span key={p.id} style={{ fontSize: 11, color: "#c6cfe6", display: "flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 3, background: p.color, borderRadius: 2 }} />{p.name}
          </span>
        ))}
      </div>
    </div>
  );
}
