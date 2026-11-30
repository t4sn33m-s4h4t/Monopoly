"use client";

import { useEffect, useRef, useState } from "react";
import { DIVISIONS, GROUPS, buildBoard, getDivision, type Division, type Tile } from "../data/divisions";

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
  bankrupt: boolean;
}

interface TileState {
  owner: number | null;
  houses: number; // 0-4 houses, 5 = hotel
  mortgaged: boolean;
}

type CardEffect =
  | { type: "money"; amount: number }
  | { type: "moveTo"; target: "go" | "jail" | "vacation" | "nearestTransport" | "nearestUtility" | "expensive" | "cheap" }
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
  | { type: "pay"; amount: number; to: number | null; reason: string }
  | { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number }
  | { type: "tradeOffer"; from: number; to: number; giveTiles: number[]; getTiles: number[]; giveCash: number; getCash: number }
  | null;

type TurnPhase = "needRoll" | "jailAction" | "await" | "done" | "over";

interface GameState {
  divisionId: string;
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
}

const PLAYER_COLORS = ["#e63946", "#2a9d8f", "#4361ee", "#f4a261"];
const BOT_NAMES = ["Rahim", "Karim", "Sakib"];
const START_MONEY = 1500;
const PASS_GO = 200;
const JAIL_FINE = 50;

/* ============================== Cards ============================== */

const TREASURE_CARDS: Card[] = [
  { id: "t1", title: "Eid Bonus", text: "Eid bonus from your office. Collect ৳100.", effect: { type: "money", amount: 100 } },
  { id: "t2", title: "Tax Refund", text: "Income tax refund. Collect ৳50.", effect: { type: "money", amount: 50 } },
  { id: "t3", title: "Hospital Bill", text: "A family member fell ill. Pay ৳100 for hospital bills.", effect: { type: "money", amount: -100 } },
  { id: "t4", title: "School Fees", text: "Admission fees for your child. Pay ৳50.", effect: { type: "money", amount: -50 } },
  { id: "t5", title: "Wedding Gift", text: "You received cash gifts at a wedding. Collect ৳150.", effect: { type: "money", amount: 150 } },
  { id: "t6", title: "Rickshaw Fare", text: "Rickshaw fares across the city. Pay ৳20.", effect: { type: "money", amount: -20 } },
  { id: "t7", title: "Lottery Win", text: "You won a small lottery. Collect ৳200.", effect: { type: "money", amount: 200 } },
  { id: "t8", title: "House Repairs", text: "Monsoon damaged your buildings. Pay ৳40 per house and ৳100 per hotel.", effect: { type: "payPerHouse", perHouse: 40, perHotel: 100 } },
  { id: "t9", title: "Festival Collection", text: "Everyone contributes to the neighbourhood festival. Collect ৳50 from each player.", effect: { type: "collectFromAll", amount: 50 } },
  { id: "t10", title: "Advance to START", text: "Advance to START and collect ৳200.", effect: { type: "moveTo", target: "go" } },
  { id: "t11", title: "Get Out of Jail Free", text: "Keep this card. Use it to leave Jail without paying.", effect: { type: "jailCard" } },
  { id: "t12", title: "Traffic Fine", text: "Your car was parked in a no-parking zone. Pay ৳30.", effect: { type: "money", amount: -30 } },
  { id: "t13", title: "Birthday Gift", text: "Friends gave you birthday money. Collect ৳75.", effect: { type: "money", amount: 75 } },
  { id: "t14", title: "Flood Relief", text: "You donated to flood relief. Pay ৳75.", effect: { type: "money", amount: -75 } },
  { id: "t15", title: "Advance to Transport", text: "Advance to the nearest transport hub.", effect: { type: "moveTo", target: "nearestTransport" } },
  { id: "t16", title: "Go to Jail", text: "You were caught fare-dodging on the bus. Go directly to Jail.", effect: { type: "moveTo", target: "jail" } },
];

const SURPRISE_CARDS: Card[] = [
  { id: "s1", title: "Prime Property", text: "Advance to the most expensive place on the board.", effect: { type: "moveTo", target: "expensive" } },
  { id: "s2", title: "Back to Basics", text: "Advance to the cheapest place on the board.", effect: { type: "moveTo", target: "cheap" } },
  { id: "s3", title: "Utility Rush", text: "Advance to the nearest utility.", effect: { type: "moveTo", target: "nearestUtility" } },
  { id: "s4", title: "Go to Jail", text: "Caught speeding on the highway. Go directly to Jail.", effect: { type: "moveTo", target: "jail" } },
  { id: "s5", title: "Get Out of Jail Free", text: "Keep this card. Use it to leave Jail without paying.", effect: { type: "jailCard" } },
  { id: "s6", title: "Bank Dividend", text: "Your bank paid a dividend. Collect ৳100.", effect: { type: "money", amount: 100 } },
  { id: "s7", title: "Traffic Police Fine", text: "You jumped a red light. Pay ৳25.", effect: { type: "money", amount: -25 } },
  { id: "s8", title: "Move Forward 3", text: "A friend gives you a lift. Advance 3 spaces.", effect: { type: "advance", steps: 3 } },
  { id: "s9", title: "Treat Everyone", text: "You treated everyone to biryani. Pay ৳25 to each player.", effect: { type: "payAll", amount: 25 } },
  { id: "s10", title: "Collect From All", text: "Your shop did great business. Collect ৳40 from each player.", effect: { type: "collectFromAll", amount: 40 } },
  { id: "s11", title: "Building Repairs", text: "Repairs after a storm. Pay ৳25 per house and ৳75 per hotel.", effect: { type: "payPerHouse", perHouse: 25, perHotel: 75 } },
  { id: "s12", title: "Eid Shopping", text: "Eid shopping for the whole family. Pay ৳80.", effect: { type: "money", amount: -80 } },
  { id: "s13", title: "Cricket Bet Win", text: "Your cricket bet came through. Collect ৳120.", effect: { type: "money", amount: 120 } },
  { id: "s14", title: "Ferry Delay", text: "The ferry was late. Move back 3 spaces.", effect: { type: "advance", steps: -3 } },
  { id: "s15", title: "Holiday Trip", text: "Advance to Vacation.", effect: { type: "moveTo", target: "vacation" } },
  { id: "s16", title: "Nearest Transport", text: "Advance to the nearest transport hub.", effect: { type: "moveTo", target: "nearestTransport" } },
];

/* ============================== Helpers ============================== */

function fmt(n: number): string {
  return "৳" + n.toLocaleString("en-US");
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

function log(g: GameState, msg: string) {
  g.log = [msg, ...g.log].slice(0, 120);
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
    return t.group !== undefined && ownsFullSet(g, s.owner!, t.group) ? base * 2 : base;
  }
  if (t.kind === "transport") {
    const n = countKind(g, s.owner!, "transport");
    return [0, 25, 50, 100, 200][n] ?? 25;
  }
  if (t.kind === "utility") {
    const n = countKind(g, s.owner!, "utility");
    return diceTotal * (n >= 2 ? 10 : 4);
  }
  return 0;
}

function activePlayers(g: GameState): Player[] {
  return g.players.filter((p) => !p.bankrupt);
}

/** Sell houses / mortgage properties until the player can pay `amount`, or runs out. */
function liquidate(g: GameState, pid: number, amount: number): boolean {
  const p = g.players[pid];
  if (p.money >= amount) return true;
  // Sell houses first (half house cost), highest houses first.
  for (;;) {
    if (p.money >= amount) return true;
    const owned = g.board
      .filter((t) => t.kind === "place" && g.tiles[t.id].owner === pid && g.tiles[t.id].houses > 0)
      .sort((a, b) => g.tiles[b.id].houses - g.tiles[a.id].houses);
    if (owned.length === 0) break;
    const t = owned[0];
    const s = g.tiles[t.id];
    s.houses -= 1;
    p.money += Math.floor((t.houseCost ?? 0) / 2);
    log(g, `${p.name} sold a building on ${t.name} for ${fmt(Math.floor((t.houseCost ?? 0) / 2))}.`);
  }
  // Then mortgage unmortgaged properties.
  for (;;) {
    if (p.money >= amount) return true;
    const owned = g.board.filter(
      (t) => (t.kind === "place" || t.kind === "transport" || t.kind === "utility") &&
        g.tiles[t.id].owner === pid && !g.tiles[t.id].mortgaged && g.tiles[t.id].houses === 0
    );
    if (owned.length === 0) break;
    const t = owned.sort((a, b) => (a.price ?? 0) - (b.price ?? 0))[0];
    g.tiles[t.id].mortgaged = true;
    p.money += Math.floor((t.price ?? 0) / 2);
    log(g, `${p.name} mortgaged ${t.name} for ${fmt(Math.floor((t.price ?? 0) / 2))}.`);
  }
  return p.money >= amount;
}

function bankruptPlayer(g: GameState, pid: number, creditor: number | null) {
  const p = g.players[pid];
  p.bankrupt = true;
  p.money = 0;
  p.inJail = false;
  for (const t of g.board) {
    const s = g.tiles[t.id];
    if (s.owner === pid) {
      s.houses = 0;
      if (creditor !== null) {
        s.owner = creditor;
      } else {
        s.owner = null;
        s.mortgaged = false;
      }
    }
  }
  log(g, `${p.name} went BANKRUPT${creditor !== null ? ` — properties go to ${g.players[creditor].name}` : " — properties return to the bank"}.`);
  const alive = activePlayers(g);
  if (alive.length === 1) {
    g.winner = alive[0].id;
    g.turnPhase = "over";
    log(g, `${alive[0].name} wins the game!`);
  }
}

function payOrBankrupt(g: GameState, pid: number, amount: number, to: number | null, reason: string): boolean {
  const p = g.players[pid];
  if (p.money >= amount) {
    p.money -= amount;
    if (to !== null) g.players[to].money += amount;
    log(g, `${p.name} paid ${fmt(amount)}${to !== null ? ` to ${g.players[to].name}` : " to the bank"} (${reason}).`);
    return true;
  }
  if (liquidate(g, pid, amount)) {
    p.money -= amount;
    if (to !== null) g.players[to].money += amount;
    log(g, `${p.name} paid ${fmt(amount)}${to !== null ? ` to ${g.players[to].name}` : " to the bank"} (${reason}).`);
    return true;
  }
  bankruptPlayer(g, pid, to);
  return false;
}

function endLandingPhase(g: GameState): TurnPhase {
  if (g.winner !== null) return "over";
  if (g.dice[0] === g.dice[1] && g.doubles > 0 && g.doubles < 3) return "needRoll";
  return "done";
}

function boardPos(i: number): { row: number; col: number } {
  if (i === 0) return { row: 11, col: 11 };
  if (i >= 1 && i <= 9) return { row: 11, col: 11 - i };
  if (i === 10) return { row: 11, col: 1 };
  if (i >= 11 && i <= 19) return { row: 21 - i, col: 1 };
  if (i === 20) return { row: 1, col: 1 };
  if (i >= 21 && i <= 29) return { row: 1, col: i - 19 };
  if (i === 30) return { row: 1, col: 11 };
  return { row: i - 29, col: 11 };
}

/* ================= Landing resolution ================= */

function resolveLanding(g: GameState, pid: number, diceTotal: number, depth = 0) {
  const p = g.players[pid];
  if (p.bankrupt || g.winner !== null) { g.turnPhase = "over"; return; }
  const tile = g.board[p.pos];
  log(g, `${p.name} landed on ${tile.name}.`);
  switch (tile.kind) {
    case "go":
    case "vacation":
    case "jail":
      g.turnPhase = endLandingPhase(g);
      return;
    case "gotojail": {
      p.pos = 10;
      p.inJail = true;
      p.jailTurns = 0;
      g.doubles = 0;
      log(g, `${p.name} was sent to Jail.`);
      g.turnPhase = "done";
      return;
    }
    case "tax": {
      const amt = tile.taxAmount ?? 0;
      if (p.money >= amt) {
        p.money -= amt;
        log(g, `${p.name} paid ${fmt(amt)} in tax.`);
        g.turnPhase = endLandingPhase(g);
      } else {
        g.pending = { type: "pay", amount: amt, to: null, reason: tile.name };
        g.turnPhase = "await";
      }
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
        log(g, `${tile.name} is mortgaged — no rent.`);
        g.turnPhase = endLandingPhase(g);
        return;
      }
      const rent = rentFor(g, tile.id, diceTotal);
      if (p.money >= rent) {
        p.money -= rent;
        g.players[s.owner].money += rent;
        log(g, `${p.name} paid ${fmt(rent)} rent to ${g.players[s.owner].name} for ${tile.name}.`);
        g.turnPhase = endLandingPhase(g);
      } else {
        g.pending = { type: "pay", amount: rent, to: s.owner, reason: `rent for ${tile.name}` };
        g.turnPhase = "await";
      }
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
    p.money += PASS_GO;
    log(g, `${p.name} passed START and collected ${fmt(PASS_GO)}.`);
  }
}

function applyCardEffect(g: GameState, pid: number, card: Card) {
  const p = g.players[pid];
  log(g, `${p.name} drew a card: ${card.title} — ${card.text}`);
  const eff = card.effect;
  switch (eff.type) {
    case "money": {
      if (eff.amount >= 0) { p.money += eff.amount; g.turnPhase = endLandingPhase(g); }
      else {
        const amt = -eff.amount;
        if (p.money >= amt) { p.money -= amt; g.turnPhase = endLandingPhase(g); }
        else { g.pending = { type: "pay", amount: amt, to: null, reason: card.title }; g.turnPhase = "await"; }
      }
      return;
    }
    case "jailCard": {
      p.jailCards += 1;
      log(g, `${p.name} now holds a Get Out of Jail Free card.`);
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "collectFromAll": {
      for (const other of activePlayers(g)) {
        if (other.id === pid) continue;
        payOrBankrupt(g, other.id, eff.amount, pid, card.title);
        if (g.winner !== null) return;
      }
      g.turnPhase = endLandingPhase(g);
      return;
    }
    case "payAll": {
      for (const other of activePlayers(g)) {
        if (other.id === pid) continue;
        if (p.money >= eff.amount) { p.money -= eff.amount; other.money += eff.amount; }
        else { payOrBankrupt(g, pid, eff.amount, other.id, card.title); if (g.winner !== null || p.bankrupt) return; }
      }
      log(g, `${p.name} paid ${fmt(eff.amount)} to each player.`);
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
      if (total === 0) { g.turnPhase = endLandingPhase(g); return; }
      if (p.money >= total) { p.money -= total; g.turnPhase = endLandingPhase(g); }
      else { g.pending = { type: "pay", amount: total, to: null, reason: card.title }; g.turnPhase = "await"; }
      return;
    }
    case "advance": {
      movePlayer(g, pid, eff.steps);
      resolveLanding(g, pid, 0);
      return;
    }
    case "moveTo": {
      if (eff.target === "go") { p.pos = 0; p.money += PASS_GO; log(g, `${p.name} advanced to START and collected ${fmt(PASS_GO)}.`); g.turnPhase = endLandingPhase(g); return; }
      if (eff.target === "jail") { p.pos = 10; p.inJail = true; p.jailTurns = 0; g.doubles = 0; log(g, `${p.name} was sent to Jail.`); g.turnPhase = "done"; return; }
      if (eff.target === "vacation") { p.pos = 20; g.turnPhase = endLandingPhase(g); return; }
      if (eff.target === "expensive") { const old = p.pos; p.pos = 39; if (p.pos < old) p.money += PASS_GO; resolveLanding(g, pid, 0); return; }
      if (eff.target === "cheap") { const old = p.pos; p.pos = 1; if (p.pos < old) p.money += PASS_GO; resolveLanding(g, pid, 0); return; }
      if (eff.target === "nearestTransport") { const dest = nearestKind(g, p.pos, "transport"); const old = p.pos; p.pos = dest; if (dest < old) p.money += PASS_GO; resolveLanding(g, pid, 0); return; }
      if (eff.target === "nearestUtility") { const dest = nearestKind(g, p.pos, "utility"); const old = p.pos; p.pos = dest; if (dest < old) p.money += PASS_GO; resolveLanding(g, pid, 0); return; }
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
  const [playerName, setPlayerName] = useState("Tasneem");
  const [botCount, setBotCount] = useState(3);
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [tradeTo, setTradeTo] = useState(1);
  const [tradeGive, setTradeGive] = useState<number[]>([]);
  const [tradeGet, setTradeGet] = useState<number[]>([]);
  const [tradeGiveCash, setTradeGiveCash] = useState(0);
  const [tradeGetCash, setTradeGetCash] = useState(0);
  const [tradeResult, setTradeResult] = useState<string | null>(null);
  const gameRef = useRef<GameState | null>(null);
  gameRef.current = game;
  const botTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function startGame() {
    const div = getDivision(divisionId);
    const players: Player[] = [
      { id: 0, name: playerName.trim() || "You", color: PLAYER_COLORS[0], isBot: false, money: START_MONEY, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, bankrupt: false },
    ];
    for (let i = 0; i < botCount; i++) {
      players.push({ id: i + 1, name: BOT_NAMES[i], color: PLAYER_COLORS[i + 1], isBot: true, money: START_MONEY, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, bankrupt: false });
    }
    setGame({
      divisionId: div.id,
      board: buildBoard(div),
      players,
      tiles: Array.from({ length: 40 }, () => ({ owner: null, houses: 0, mortgaged: false })),
      turn: 0,
      dice: [1, 1],
      doubles: 0,
      turnPhase: "needRoll",
      pending: null,
      seq: 1,
      log: [`Game started on the ${div.name} board. Everyone starts with ${fmt(START_MONEY)}.`],
      winner: null,
      treasureDeck: shuffle(TREASURE_CARDS),
      surpriseDeck: shuffle(SURPRISE_CARDS),
      treasureIdx: 0,
      surpriseIdx: 0,
      botActed: false,
    });
    setSelectedTile(null);
    setTradeOpen(false);
    setTradeResult(null);
  }

  function endTurn() {
    setGame((prev) => {
      if (!prev || prev.winner !== null) return prev;
      const g = clone(prev);
      g.pending = null;
      g.doubles = 0;
      let next = (g.turn + 1) % g.players.length;
      for (let i = 0; i < g.players.length; i++) {
        if (!g.players[next].bankrupt) break;
        next = (next + 1) % g.players.length;
      }
      g.turn = next;
      g.botActed = false;
      g.turnPhase = g.players[next].inJail ? "jailAction" : "needRoll";
      g.seq += 1;
      return g;
    });
  }

  function applyRoll(g: GameState, d1: number, d2: number) {
    const p = g.players[g.turn];
    g.dice = [d1, d2];
    log(g, `${p.name} rolled ${d1} + ${d2} = ${d1 + d2}${d1 === d2 ? " (doubles!)" : ""}.`);
    if (d1 === d2) {
      g.doubles += 1;
      if (g.doubles >= 3) {
        p.pos = 10; p.inJail = true; p.jailTurns = 0; g.doubles = 0;
        log(g, `${p.name} rolled 3 doubles in a row — straight to Jail!`);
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
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    setRolling(true);
    setTimeout(() => {
      setGame((prev) => {
        if (!prev) return prev;
        const ng = clone(prev);
        applyRoll(ng, d1, d2);
        return ng;
      });
      setRolling(false);
    }, 450);
  }

  function jailRoll() {
    const g = gameRef.current;
    if (!g || rolling || g.turnPhase !== "jailAction") return;
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    setRolling(true);
    setTimeout(() => {
      setGame((prev) => {
        if (!prev) return prev;
        const ng = clone(prev);
        const p = ng.players[ng.turn];
        ng.dice = [d1, d2];
        log(ng, `${p.name} rolled ${d1} + ${d2} in Jail.`);
        if (d1 === d2) {
          p.inJail = false; p.jailTurns = 0; ng.doubles = 0;
          log(ng, `${p.name} rolled doubles and escaped Jail!`);
          movePlayer(ng, ng.turn, d1 + d2);
          resolveLanding(ng, ng.turn, d1 + d2);
        } else {
          p.jailTurns += 1;
          if (p.jailTurns >= 3) {
            log(ng, `${p.name} failed 3 times — pays the ${fmt(JAIL_FINE)} fine.`);
            if (p.money >= JAIL_FINE) {
              p.money -= JAIL_FINE;
              p.inJail = false; p.jailTurns = 0;
              movePlayer(ng, ng.turn, d1 + d2);
              resolveLanding(ng, ng.turn, d1 + d2);
            } else if (liquidate(ng, p.id, JAIL_FINE)) {
              p.money -= JAIL_FINE;
              p.inJail = false; p.jailTurns = 0;
              movePlayer(ng, ng.turn, d1 + d2);
              resolveLanding(ng, ng.turn, d1 + d2);
            } else {
              bankruptPlayer(ng, p.id, null);
            }
          } else {
            log(ng, `${p.name} stays in Jail (attempt ${p.jailTurns}/3).`);
            ng.turnPhase = "done";
          }
        }
        ng.seq += 1;
        return ng;
      });
      setRolling(false);
    }, 450);
  }

  function payJailFine() {
    setGame((prev) => {
      if (!prev || prev.turnPhase !== "jailAction") return prev;
      const g = clone(prev);
      const p = g.players[g.turn];
      if (p.money < JAIL_FINE && !liquidate(g, p.id, JAIL_FINE)) { bankruptPlayer(g, p.id, null); g.seq += 1; return g; }
      p.money -= JAIL_FINE;
      p.inJail = false; p.jailTurns = 0;
      log(g, `${p.name} paid ${fmt(JAIL_FINE)} and left Jail.`);
      g.turnPhase = "needRoll";
      g.seq += 1;
      return g;
    });
  }

  function useJailCard() {
    setGame((prev) => {
      if (!prev || prev.turnPhase !== "jailAction") return prev;
      const g = clone(prev);
      const p = g.players[g.turn];
      if (p.jailCards <= 0) return prev;
      p.jailCards -= 1;
      p.inJail = false; p.jailTurns = 0;
      log(g, `${p.name} used a Get Out of Jail Free card.`);
      g.turnPhase = "needRoll";
      g.seq += 1;
      return g;
    });
  }

  function buyCurrent() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "buy") return prev;
      const g = clone(prev);
      const tileId = prev.pending.tile;
      const t = g.board[tileId];
      const p = g.players[g.turn];
      if (p.money < (t.price ?? 0)) return prev;
      p.money -= t.price ?? 0;
      g.tiles[tileId].owner = p.id;
      log(g, `${p.name} bought ${t.name} for ${fmt(t.price ?? 0)}.`);
      g.pending = null;
      g.turnPhase = endLandingPhase(g);
      g.seq += 1;
      return g;
    });
  }

  function startAuction(tileId: number) {
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const active = g.players.filter((p) => !p.bankrupt).map((p) => p.id);
      g.pending = { type: "auction", tile: tileId, bid: 0, bidder: null, passed: [], current: active[0] };
      g.turnPhase = "await";
      log(g, `Auction started for ${g.board[tileId].name}.`);
      g.seq += 1;
      return g;
    });
  }

  function auctionAct(action: "bid10" | "bid50" | "pass") {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "auction") return prev;
      const g = clone(prev);
      const a = g.pending as { type: "auction"; tile: number; bid: number; bidder: number | null; passed: number[]; current: number };
      const active = g.players.filter((p) => !p.bankrupt).map((p) => p.id);
      const bidder = g.players[a.current];
      if (action === "pass") {
        if (!a.passed.includes(a.current)) a.passed.push(a.current);
        log(g, `${bidder.name} passed in the auction.`);
      } else {
        const inc = action === "bid10" ? 10 : 50;
        const newBid = a.bid + inc;
        if (bidder.money <= newBid) return prev;
        a.bid = newBid;
        a.bidder = a.current;
        log(g, `${bidder.name} bid ${fmt(newBid)} for ${g.board[a.tile].name}.`);
      }
      // Advance to next player who has not passed and is not the current highest bidder.
      const remaining = active.filter((id) => !a.passed.includes(id) && id !== a.bidder);
      if (remaining.length === 0) {
        if (a.bidder !== null && a.bid > 0) {
          const win = g.players[a.bidder];
          win.money -= a.bid;
          g.tiles[a.tile].owner = a.bidder;
          log(g, `${win.name} won the auction for ${g.board[a.tile].name} at ${fmt(a.bid)}.`);
        } else {
          log(g, `No bids — ${g.board[a.tile].name} stays with the bank.`);
        }
        g.pending = null;
        g.turnPhase = endLandingPhase(g);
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
  }

  function continueCard() {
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

  function payPending() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "pay") return prev;
      const g = clone(prev);
      const pend = prev.pending;
      const p = g.players[g.turn];
      if (p.money < pend.amount) return prev; // sell/mortgage first via the deed panel
      p.money -= pend.amount;
      if (pend.to !== null) g.players[pend.to].money += pend.amount;
      log(g, `${p.name} paid ${fmt(pend.amount)}${pend.to !== null ? ` to ${g.players[pend.to].name}` : " to the bank"} (${pend.reason}).`);
      g.pending = null;
      g.turnPhase = endLandingPhase(g);
      g.seq += 1;
      return g;
    });
  }

  function declareBankruptFromPay() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "pay") return prev;
      const g = clone(prev);
      const pend = prev.pending;
      const pid = g.turn;
      if (liquidate(g, pid, pend.amount)) return prev;
      g.pending = null;
      bankruptPlayer(g, pid, pend.to);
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
    const ids = groupTiles(g, t.group);
    const minH = Math.min(...ids.map((id) => g.tiles[id].houses));
    if (s.houses !== minH) return false;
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
      log(g, `${g.players[g.turn].name} built ${g.tiles[tileId].houses === 5 ? "a HOTEL" : "a house"} on ${t.name} for ${fmt(t.houseCost ?? 0)}.`);
      g.seq += 1;
      return g;
    });
  }

  function sellHouse(tileId: number) {
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const t = g.board[tileId];
      const s = g.tiles[tileId];
      if (t.kind !== "place" || t.group === undefined || s.owner !== g.turn || s.houses === 0) return prev;
      const ids = groupTiles(g, t.group);
      const maxH = Math.max(...ids.map((id) => g.tiles[id].houses));
      if (s.houses !== maxH) return prev;
      s.houses -= 1;
      g.players[g.turn].money += Math.floor((t.houseCost ?? 0) / 2);
      log(g, `${g.players[g.turn].name} sold a building on ${t.name} for ${fmt(Math.floor((t.houseCost ?? 0) / 2))}.`);
      g.seq += 1;
      return g;
    });
  }

  function toggleMortgage(tileId: number) {
    setGame((prev) => {
      if (!prev) return prev;
      const g = clone(prev);
      const t = g.board[tileId];
      const s = g.tiles[tileId];
      const p = g.players[g.turn];
      if (s.owner !== g.turn) return prev;
      if (!s.mortgaged) {
        if (s.houses > 0) return prev;
        s.mortgaged = true;
        p.money += Math.floor((t.price ?? 0) / 2);
        log(g, `${p.name} mortgaged ${t.name} for ${fmt(Math.floor((t.price ?? 0) / 2))}.`);
      } else {
        const cost = Math.ceil((t.price ?? 0) * 0.55);
        if (p.money < cost) return prev;
        p.money -= cost;
        s.mortgaged = false;
        log(g, `${p.name} unmortgaged ${t.name} for ${fmt(cost)}.`);
      }
      g.seq += 1;
      return g;
    });
  }

  /* ---- Trade ---- */
  function tradeValue(g: GameState, tiles: number[], cash: number): number {
    return tiles.reduce((sum, id) => sum + tileValue(g, id), 0) + cash;
  }

  function evaluateBotTrade(g: GameState, botId: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number): boolean {
    // Bot receives giveTiles + giveCash, gives away getTiles + getCash.
    const bot = g.players[botId];
    const received = tradeValue(g, giveTiles, giveCash);
    const given = tradeValue(g, getTiles, getCash);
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

  function applyTrade(g: GameState, from: number, to: number, giveTiles: number[], getTiles: number[], giveCash: number, getCash: number) {
    for (const id of giveTiles) g.tiles[id].owner = to;
    for (const id of getTiles) g.tiles[id].owner = from;
    g.players[from].money = g.players[from].money - giveCash + getCash;
    g.players[to].money = g.players[to].money - getCash + giveCash;
    log(g, `${g.players[from].name} traded with ${g.players[to].name}.`);
  }

  function sendTradeOffer() {
    const g = gameRef.current;
    if (!g) return;
    const botId = tradeTo;
    const ok = evaluateBotTrade(g, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash);
    if (!ok) {
      setTradeResult(`${g.players[botId].name} declined the offer — not a fair deal for them.`);
      return;
    }
    setGame((prev) => {
      if (!prev) return prev;
      const ng = clone(prev);
      applyTrade(ng, 0, botId, tradeGive, tradeGet, tradeGiveCash, tradeGetCash);
      ng.seq += 1;
      return ng;
    });
    setTradeResult(`${g.players[botId].name} accepted the trade!`);
    setTradeGive([]); setTradeGet([]); setTradeGiveCash(0); setTradeGetCash(0);
  }

  function acceptTradeOffer() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "tradeOffer") return prev;
      const g = clone(prev);
      const o = prev.pending;
      applyTrade(g, o.from, o.to, o.giveTiles, o.getTiles, o.giveCash, o.getCash);
      g.pending = null;
      g.turnPhase = "needRoll";
      g.seq += 1;
      return g;
    });
  }

  function declineTradeOffer() {
    setGame((prev) => {
      if (!prev || prev.pending?.type !== "tradeOffer") return prev;
      const g = clone(prev);
      log(g, `${g.players[prev.pending.to].name} declined the trade offer.`);
      g.pending = null;
      g.turnPhase = "needRoll";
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

    if (g.pending) {
      const pend = g.pending;
      if (pend.type === "card") { continueCard(); return; }
      if (pend.type === "buy") {
        const t = g.board[pend.tile];
        const completes = t.kind === "place" && t.group !== undefined &&
          groupTiles(g, t.group).filter((id) => g.tiles[id].owner === cur.id).length === groupTiles(g, t.group).length - 1;
        const sensible = cur.money > (t.price ?? 0) + 200;
        if ((sensible && (completes || Math.random() < 0.75))) buyCurrent();
        else startAuction(pend.tile);
        return;
      }
      if (pend.type === "pay") {
        if (cur.money >= pend.amount) payPending();
        else declareBankruptFromPay();
        return;
      }
      if (pend.type === "auction") {
        if (pend.current !== cur.id) return; // waiting on the human
        const t = g.board[pend.tile];
        const maxBid = Math.min(Math.floor((t.price ?? 0) * 1.25), cur.money - 80);
        if (pend.bid < maxBid && Math.random() < 0.7) auctionAct(Math.random() < 0.5 ? "bid10" : "bid50");
        else auctionAct("pass");
        return;
      }
      if (pend.type === "tradeOffer") {
        if (pend.to === cur.id) {
          if (evaluateBotTrade(g, cur.id, pend.giveTiles, pend.getTiles, pend.giveCash, pend.getCash)) acceptTradeOffer();
          else declineTradeOffer();
        }
        return;
      }
      return;
    }

    if (g.turnPhase === "jailAction") {
      if (cur.jailCards > 0) useJailCard();
      else if (cur.money > 600) payJailFine();
      else jailRoll();
      return;
    }
    if (g.turnPhase === "needRoll") {
      if (!g.botActed) {
        // Try to build once.
        const built = (() => {
          for (const t of g.board) {
            if (t.kind !== "place" || t.group === undefined) continue;
            const gg = gameRef.current;
            if (!gg) return false;
            if (canBuild(gg, t.id)) { buildHouse(t.id); return true; }
          }
          return false;
        })();
        if (built) {
          setGame((prev) => { if (!prev) return prev; const ng = clone(prev); ng.botActed = true; ng.seq += 1; return ng; });
          return;
        }
        // Try to offer a trade to the human for a missing set piece.
        const offer = (() => {
          for (let grp = 0; grp < 8; grp++) {
            const ids = groupTiles(g, grp);
            const mine = ids.filter((id) => g.tiles[id].owner === cur.id);
            if (mine.length === ids.length - 1) {
              const missing = ids.find((id) => g.tiles[id].owner !== cur.id);
              if (missing !== undefined && g.tiles[missing].owner === 0) {
                const price = g.board[missing].price ?? 0;
                const cash = Math.min(Math.floor(price * 1.5), cur.money - 200);
                if (cash > 0 && Math.random() < 0.6) return { missing, cash };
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
            ng.pending = { type: "tradeOffer", from: cur.id, to: 0, giveTiles: [], getTiles: [offer.missing], giveCash: offer.cash, getCash: 0 };
            ng.turnPhase = "await";
            log(ng, `${cur.name} offered ${fmt(offer.cash)} for ${ng.board[offer.missing].name}.`);
            ng.seq += 1;
            return ng;
          });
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
    botTimer.current = setTimeout(botStep, 1100);
    return () => { if (botTimer.current) clearTimeout(botTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.seq, game?.turnPhase]);

  const div: Division = game ? getDivision(game.divisionId) : getDivision(divisionId);
  const current = game ? game.players[game.turn] : null;
  const humanTurn = !!game && !!current && !current.isBot && game.winner === null;

  /* ============================== Render: setup ============================== */
  if (!game) {
    return (
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "24px 16px 48px" }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ fontSize: 13, letterSpacing: 4, color: "#f5b942", fontWeight: 700 }}>RICHUP-STYLE BOARD GAME</div>
          <h1 style={{ fontSize: 42, margin: "8px 0 4px", color: "#ffffff" }}>Monopoly Bangladesh</h1>
          <p style={{ color: "#aab4d4", margin: 0 }}>Buy places, charge rent, build houses and hotels — bankrupt your rivals and be the last one standing.</p>
        </div>

        <h2 style={{ color: "#f5b942", fontSize: 18 }}>1. Choose your division</h2>
        <p style={{ color: "#aab4d4", marginTop: 0 }}>The whole board rebuilds with that division&apos;s places. Dhaka is selected by default.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 12 }}>
          {DIVISIONS.map((d) => (
            <button
              key={d.id}
              onClick={() => setDivisionId(d.id)}
              style={{
                textAlign: "left", padding: 14, borderRadius: 12,
                border: divisionId === d.id ? "2px solid #f5b942" : "2px solid #2a3554",
                background: divisionId === d.id ? "#1d2a4d" : "#141c33",
                color: "#eef1f8",
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 17 }}>{d.name}{divisionId === d.id ? "  ✓" : ""}</div>
              <div style={{ color: "#aab4d4", fontSize: 13, marginTop: 4 }}>{d.tagline}</div>
              <div style={{ color: "#7c88ab", fontSize: 12, marginTop: 6 }}>22 places · 4 transports · 2 utilities</div>
            </button>
          ))}
        </div>

        <h2 style={{ color: "#f5b942", fontSize: 18, marginTop: 28 }}>2. Players</h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, color: "#aab4d4" }}>
            Your name
            <input value={playerName} onChange={(e) => setPlayerName(e.target.value)} style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #2a3554", background: "#141c33", color: "#fff", fontSize: 15, width: 200 }} />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 13, color: "#aab4d4" }}>Total players (you + bots)</span>
            <div style={{ display: "flex", gap: 8 }}>
              {[2, 3, 4].map((n) => (
                <button key={n} onClick={() => setBotCount(n - 1)} style={{ padding: "10px 18px", borderRadius: 8, border: botCount === n - 1 ? "2px solid #f5b942" : "2px solid #2a3554", background: botCount === n - 1 ? "#1d2a4d" : "#141c33", color: "#fff", fontWeight: 700 }}>{n}</button>
              ))}
            </div>
          </div>
        </div>

        <button onClick={startGame} style={{ marginTop: 28, width: "100%", padding: 16, fontSize: 18, fontWeight: 800, borderRadius: 12, border: "none", background: "#f5b942", color: "#0b1226" }}>
          Start Game — {getDivision(divisionId).name} Board
        </button>

        <div style={{ marginTop: 28, background: "#141c33", border: "1px solid #2a3554", borderRadius: 12, padding: 18 }}>
          <h3 style={{ margin: "0 0 10px", color: "#f5b942" }}>How to play</h3>
          <ul style={{ margin: 0, paddingLeft: 20, color: "#c6cfe6", lineHeight: 1.7, fontSize: 14 }}>
            <li>Everyone starts with ৳1500. Passing START collects ৳200.</li>
            <li>Roll two dice and move clockwise. Doubles = roll again; 3 doubles in a row sends you to Jail.</li>
            <li>Land on an unowned place to buy it — or decline and it goes to auction, where bots bid against you.</li>
            <li>Other players pay you rent when they land on your places. Owning a full colour set doubles the rent.</li>
            <li>Own a full set to build houses (max 4, evenly), then a hotel. Click any tile to see its deed and build, sell or mortgage.</li>
            <li>Transport rent: ৳25 / ৳50 / ৳100 / ৳200 depending on how many you own. Utility rent: dice × 4, or × 10 if you own both.</li>
            <li>Trade places and cash with bots — they only accept fair deals. Jail: pay ৳50, roll doubles, or use a Get Out of Jail Free card.</li>
            <li>Treasure and Surprise cards can help or hurt. If you cannot pay, sell buildings or mortgage — otherwise you go bankrupt. Last player standing wins.</li>
          </ul>
        </div>
      </div>
    );
  }

  /* ============================== Render: game ============================== */
  const pending = game.pending;
  const selTile = selectedTile !== null ? game.board[selectedTile] : null;
  const selState = selectedTile !== null ? game.tiles[selectedTile] : null;

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto", padding: "12px 12px 40px" }}>
      <style>{`
        .layout { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
        .boardWrap { flex: 1 1 640px; min-width: 320px; }
        .side { flex: 1 1 300px; min-width: 280px; display: flex; flex-direction: column; gap: 12px; }
        .board { display: grid; grid-template-columns: repeat(11, 1fr); grid-template-rows: repeat(11, 1fr); aspect-ratio: 1 / 1; width: 100%; background: #101a3a; border: 4px solid #f5b942; border-radius: 8px; overflow: hidden; }
        .tile { background: #f7f3e8; color: #1a1a1a; border: 1px solid #c9c2a8; display: flex; flex-direction: column; overflow: hidden; cursor: pointer; position: relative; padding: 0; }
        .tile:hover { outline: 2px solid #f5b942; z-index: 2; }
        .tileName { font-size: clamp(6px, 1.05vw, 11px); line-height: 1.15; font-weight: 600; padding: 2px; text-align: center; overflow: hidden; }
        .tilePrice { font-size: clamp(6px, 0.95vw, 10px); text-align: center; color: #555; }
        @media (max-width: 700px) { .tileName { font-size: 7px; } .tilePrice { font-size: 7px; } }
      `}</style>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Monopoly Bangladesh — <span style={{ color: "#f5b942" }}>{div.name}</span></div>
          <div style={{ fontSize: 12, color: "#aab4d4" }}>{div.tagline} · Division can only be changed from a new game.</div>
        </div>
        <button onClick={() => { setGame(null); setSelectedTile(null); }} style={{ padding: "9px 16px", borderRadius: 8, border: "1px solid #2a3554", background: "#141c33", color: "#fff", fontWeight: 700 }}>New Game / Change Division</button>
      </div>

      <div className="layout">
        <div className="boardWrap">
          <div className="board">
            {game.board.map((tile) => {
              const pos = boardPos(tile.id);
              const st = game.tiles[tile.id];
              const owner = st.owner !== null ? game.players[st.owner] : null;
              const group = tile.group !== undefined ? GROUPS[tile.group] : null;
              const tokens = game.players.filter((p) => p.pos === tile.id && !p.bankrupt);
              return (
                <div
                  key={tile.id}
                  className="tile"
                  onClick={() => setSelectedTile(tile.id)}
                  style={{ gridRow: pos.row, gridColumn: pos.col, opacity: st.mortgaged ? 0.55 : 1 }}
                  title={tile.name}
                >
                  {tile.kind === "place" && group && <div style={{ height: 9, background: group.color, flexShrink: 0 }} />}
                  {tile.kind === "transport" && <div style={{ height: 9, background: "#1a1a1a", flexShrink: 0 }} />}
                  {tile.kind === "utility" && <div style={{ height: 9, background: "#8a8a8a", flexShrink: 0 }} />}
                  {tile.kind === "treasure" && <div style={{ height: 9, background: "#f5b942", flexShrink: 0 }} />}
                  {tile.kind === "surprise" && <div style={{ height: 9, background: "#7b5cff", flexShrink: 0 }} />}
                  <div className="tileName">{tile.name}</div>
                  {tile.price !== undefined && <div className="tilePrice">{fmt(tile.price)}</div>}
                  {tile.sub && tile.kind !== "place" && <div className="tilePrice">{tile.sub}</div>}
                  {st.houses > 0 && (
                    <div style={{ display: "flex", gap: 1, justifyContent: "center", padding: "1px 2px" }}>
                      {st.houses === 5
                        ? <div style={{ width: 14, height: 7, background: "#d00000", borderRadius: 1 }} />
                        : Array.from({ length: st.houses }).map((_, i) => <div key={i} style={{ width: 7, height: 7, background: "#1fb25a", borderRadius: 1 }} />)}
                    </div>
                  )}
                  {st.mortgaged && <div style={{ fontSize: 7, textAlign: "center", color: "#b00", fontWeight: 800 }}>MORTGAGED</div>}
                  <div style={{ marginTop: "auto", display: "flex", justifyContent: "center", gap: 2, paddingBottom: 2, flexWrap: "wrap" }}>
                    {tokens.map((p) => (
                      <div key={p.id} style={{ width: 13, height: 13, borderRadius: "50%", background: p.color, color: "#fff", fontSize: 8, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #fff" }}>{p.name[0]}</div>
                    ))}
                  </div>
                  {owner && <div style={{ height: 4, background: owner.color, flexShrink: 0 }} />}
                </div>
              );
            })}

            {/* Centre */}
            <div style={{ gridRow: "2 / 11", gridColumn: "2 / 11", background: "#101a3a", color: "#fff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 12, textAlign: "center" }}>
              <div style={{ fontSize: 11, letterSpacing: 3, color: "#f5b942", fontWeight: 700 }}>MONOPOLY BANGLADESH</div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{div.name} Division</div>
              {game.winner === null && current && (
                <div style={{ fontSize: 14, color: "#c6cfe6" }}>
                  Turn: <b style={{ color: current.color }}>{current.name}</b>
                  {current.inJail ? " (in Jail)" : ""} · {fmt(current.money)}
                  {game.doubles > 0 ? ` · Doubles x${game.doubles}` : ""}
                </div>
              )}
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ width: 44, height: 44, borderRadius: 8, background: "#fff", color: "#0b1226", fontSize: 22, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{rolling ? "…" : game.dice[0]}</div>
                <div style={{ width: 44, height: 44, borderRadius: 8, background: "#fff", color: "#0b1226", fontSize: 22, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{rolling ? "…" : game.dice[1]}</div>
              </div>
              {humanTurn && game.turnPhase === "needRoll" && (
                <button onClick={doRoll} disabled={rolling} style={{ padding: "12px 28px", fontSize: 16, fontWeight: 800, borderRadius: 10, border: "none", background: "#f5b942", color: "#0b1226" }}>Roll Dice</button>
              )}
              {humanTurn && game.turnPhase === "done" && (
                <button onClick={endTurn} style={{ padding: "12px 28px", fontSize: 16, fontWeight: 800, borderRadius: 10, border: "none", background: "#f5b942", color: "#0b1226" }}>End Turn</button>
              )}
              {humanTurn && game.turnPhase === "jailAction" && current?.inJail && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  <button onClick={payJailFine} style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#f5b942", color: "#0b1226", fontWeight: 700 }}>Pay ৳50 Fine</button>
                  <button onClick={jailRoll} disabled={rolling} style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#fff", color: "#0b1226", fontWeight: 700 }}>Roll for Doubles</button>
                  {current.jailCards > 0 && <button onClick={useJailCard} style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#2a9d8f", color: "#fff", fontWeight: 700 }}>Use Jail Card ({current.jailCards})</button>}
                </div>
              )}
              {humanTurn && (game.turnPhase === "needRoll" || game.turnPhase === "done") && (
                <button onClick={() => { setTradeTo(game.players.find((p) => p.isBot && !p.bankrupt)?.id ?? 1); setTradeOpen(true); setTradeResult(null); }} style={{ padding: "8px 16px", borderRadius: 8, border: "1px solid #f5b942", background: "transparent", color: "#f5b942", fontWeight: 700 }}>Trade with a Bot</button>
              )}
              {game.winner === null && current?.isBot && <div style={{ fontSize: 13, color: "#aab4d4" }}>{current.name} is thinking…</div>}
              {game.turnPhase === "await" && <div style={{ fontSize: 13, color: "#aab4d4" }}>Resolve the card on screen to continue.</div>}
              <div style={{ fontSize: 11, color: "#7c88ab" }}>Click any tile to see its deed · Build, sell &amp; mortgage from the deed</div>
            </div>
          </div>
        </div>

        <div className="side">
          {game.players.map((p) => {
            const owned = game.board.filter((t) => game.tiles[t.id].owner === p.id).length;
            const houses = game.board.reduce((s, t) => s + (game.tiles[t.id].owner === p.id ? game.tiles[t.id].houses : 0), 0);
            return (
              <div key={p.id} style={{ background: "#141c33", border: game.turn === p.id && game.winner === null ? `2px solid ${p.color}` : "1px solid #2a3554", borderRadius: 12, padding: 12, opacity: p.bankrupt ? 0.5 : 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <b style={{ color: p.color, fontSize: 16 }}>{p.name}{p.isBot ? " (Bot)" : " (You)"}{game.turn === p.id && game.winner === null ? " — turn" : ""}</b>
                  <span style={{ fontWeight: 800 }}>{fmt(p.money)}</span>
                </div>
                <div style={{ fontSize: 12, color: "#aab4d4", marginTop: 4 }}>
                  {owned} properties · {houses} buildings · On: {game.board[p.pos]?.name}
                  {p.inJail ? " · IN JAIL" : ""}{p.jailCards > 0 ? ` · Jail cards: ${p.jailCards}` : ""}{p.bankrupt ? " · BANKRUPT" : ""}
                </div>
              </div>
            );
          })}
          <div style={{ background: "#141c33", border: "1px solid #2a3554", borderRadius: 12, padding: 12 }}>
            <b style={{ color: "#f5b942" }}>Game Log</b>
            <div style={{ maxHeight: 240, overflowY: "auto", marginTop: 8, fontSize: 13, lineHeight: 1.6, color: "#c6cfe6" }}>
              {game.log.map((l, i) => <div key={i}>• {l}</div>)}
            </div>
          </div>
        </div>
      </div>

      {/* Deed modal */}
      {selTile && selState && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={() => setSelectedTile(null)}>
          <div style={{ background: "#f7f3e8", color: "#1a1a1a", borderRadius: 12, padding: 0, width: 340, maxWidth: "94vw", overflow: "hidden" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ background: selTile.group !== undefined ? GROUPS[selTile.group].color : "#1a1a1a", color: "#fff", padding: "14px 16px", textAlign: "center" }}>
              <div style={{ fontSize: 12, letterSpacing: 2 }}>{selTile.sub ?? selTile.kind.toUpperCase()}</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{selTile.name}</div>
            </div>
            <div style={{ padding: 16, fontSize: 14 }}>
              {selTile.price !== undefined && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Price</span><b>{fmt(selTile.price)}</b></div>}
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}><span>Owner</span><b>{selState.owner === null ? "Bank" : game.players[selState.owner].name}</b></div>
              {selState.mortgaged && <div style={{ color: "#b00", fontWeight: 700, marginTop: 4 }}>Mortgaged — no rent collected</div>}
              {selTile.kind === "place" && selTile.rentLevels && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Rent</div>
                  {[["No buildings", 0], ["1 house", 1], ["2 houses", 2], ["3 houses", 3], ["4 houses", 4], ["Hotel", 5]].map(([label, lvl]) => (
                    <div key={label as string} style={{ display: "flex", justifyContent: "space-between", background: selState.houses === lvl ? "#ffe9a8" : "transparent", padding: "2px 6px", borderRadius: 4 }}>
                      <span>{label}</span><b>{fmt(selTile.rentLevels![lvl as number])}</b>
                    </div>
                  ))}
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}><span>House cost</span><b>{fmt(selTile.houseCost ?? 0)}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span>Hotel cost</span><b>{fmt(selTile.houseCost ?? 0)} + 4 houses</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}><span>Mortgage value</span><b>{fmt(Math.floor((selTile.price ?? 0) / 2))}</b></div>
                </div>
              )}
              {selTile.kind === "transport" && <div style={{ marginTop: 10, lineHeight: 1.6 }}>Rent: ৳25 with 1 transport, ৳50 with 2, ৳100 with 3, ৳200 with all 4.</div>}
              {selTile.kind === "utility" && <div style={{ marginTop: 10, lineHeight: 1.6 }}>Rent: dice roll × 4 with one utility, × 10 with both.</div>}
              {selState.owner === 0 && humanTurn && (
                <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                  {selTile.kind === "place" && (
                    <>
                      <button onClick={() => buildHouse(selTile.id)} disabled={!canBuild(game, selTile.id)} style={{ flex: 1, padding: "9px 6px", borderRadius: 8, border: "none", background: "#1fb25a", color: "#fff", fontWeight: 700 }}>Build ({fmt(selTile.houseCost ?? 0)})</button>
                      <button onClick={() => sellHouse(selTile.id)} disabled={selState.houses === 0} style={{ flex: 1, padding: "9px 6px", borderRadius: 8, border: "none", background: "#f4a261", color: "#0b1226", fontWeight: 700 }}>Sell Building</button>
                    </>
                  )}
                  <button onClick={() => toggleMortgage(selTile.id)} disabled={selState.houses > 0 && !selState.mortgaged} style={{ flex: 1, padding: "9px 6px", borderRadius: 8, border: "none", background: "#4361ee", color: "#fff", fontWeight: 700 }}>{selState.mortgaged ? `Unmortgage (${fmt(Math.ceil((selTile.price ?? 0) * 0.55))})` : `Mortgage (${fmt(Math.floor((selTile.price ?? 0) / 2))})`}</button>
                </div>
              )}
              <button onClick={() => setSelectedTile(null)} style={{ marginTop: 14, width: "100%", padding: 10, borderRadius: 8, border: "1px solid #999", background: "transparent", fontWeight: 700 }}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Buy modal */}
      {pending?.type === "buy" && !game.players[game.turn].isBot && (
        <Modal title="Buy this property?">
          <p style={{ fontSize: 15 }}>{game.board[pending.tile].name} — {fmt(game.board[pending.tile].price ?? 0)}</p>
          <p style={{ color: "#aab4d4", fontSize: 13 }}>You have {fmt(game.players[game.turn].money)}. Declining sends it to auction, where bots will bid.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={buyCurrent} disabled={game.players[game.turn].money < (game.board[pending.tile].price ?? 0)} style={btnGold}>Buy for {fmt(game.board[pending.tile].price ?? 0)}</button>
            <button onClick={() => startAuction(pending.tile)} style={btnGhost}>Decline — Auction</button>
          </div>
        </Modal>
      )}

      {/* Card modal */}
      {pending?.type === "card" && (
        <Modal title={pending.deck === "treasure" ? "Treasure Card" : "Surprise Card"}>
          <div style={{ background: "#f7f3e8", color: "#1a1a1a", borderRadius: 10, padding: 18, textAlign: "center", border: `4px solid ${pending.deck === "treasure" ? "#f5b942" : "#7b5cff"}` }}>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{pending.card.title}</div>
            <p style={{ fontSize: 14, lineHeight: 1.6 }}>{pending.card.text}</p>
          </div>
          <button onClick={continueCard} style={{ ...btnGold, width: "100%", marginTop: 12 }}>Continue</button>
        </Modal>
      )}

      {/* Pay modal */}
      {pending?.type === "pay" && !game.players[game.turn].isBot && (
        <Modal title="Payment due">
          <p style={{ fontSize: 15 }}>You owe <b>{fmt(pending.amount)}</b> ({pending.reason}){pending.to !== null ? ` to ${game.players[pending.to].name}` : " to the bank"}.</p>
          <p style={{ color: "#aab4d4", fontSize: 13 }}>You have {fmt(game.players[game.turn].money)}. Sell buildings or mortgage properties from the deed panel (click a tile on the board) to raise the money, then come back and pay.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={payPending} disabled={game.players[game.turn].money < pending.amount} style={btnGold}>Pay {fmt(pending.amount)}</button>
            <button onClick={declareBankruptFromPay} style={btnGhost}>I cannot pay — declare bankruptcy</button>
          </div>
        </Modal>
      )}

      {/* Auction modal */}
      {pending?.type === "auction" && (
        <Modal title={`Auction — ${game.board[pending.tile].name}`}>
          <p style={{ fontSize: 15 }}>Current bid: <b>{fmt(pending.bid)}</b>{pending.bidder !== null ? ` by ${game.players[pending.bidder].name}` : " (no bids yet)"}</p>
          <p style={{ color: "#aab4d4", fontSize: 13 }}>Now bidding: <b style={{ color: "#fff" }}>{game.players[pending.current].name}</b> · Your money: {fmt(game.players[0].money)}</p>
          {pending.current === 0 ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => auctionAct("bid10")} disabled={game.players[0].money <= pending.bid + 10} style={btnGold}>Bid +৳10</button>
              <button onClick={() => auctionAct("bid50")} disabled={game.players[0].money <= pending.bid + 50} style={btnGold}>Bid +৳50</button>
              <button onClick={() => auctionAct("pass")} style={btnGhost}>Pass</button>
            </div>
          ) : (
            <p style={{ color: "#aab4d4" }}>Waiting for {game.players[pending.current].name} to bid or pass…</p>
          )}
        </Modal>
      )}

      {/* Trade offer from a bot */}
      {pending?.type === "tradeOffer" && pending.to === 0 && (
        <Modal title={`Trade offer from ${game.players[pending.from].name}`}>
          <p style={{ fontSize: 15 }}>
            {game.players[pending.from].name} offers {pending.giveCash > 0 ? fmt(pending.giveCash) : "nothing"}
            {pending.giveTiles.length > 0 ? ` + ${pending.giveTiles.map((id) => game.board[id].name).join(", ")}` : ""}
            {" "}for your {pending.getTiles.map((id) => game.board[id].name).join(", ")}
            {pending.getCash > 0 ? ` + ${fmt(pending.getCash)}` : ""}.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={acceptTradeOffer} style={btnGold}>Accept</button>
            <button onClick={declineTradeOffer} style={btnGhost}>Decline</button>
          </div>
        </Modal>
      )}

      {/* Human-initiated trade modal */}
      {tradeOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }} onClick={() => setTradeOpen(false)}>
          <div style={{ background: "#141c33", border: "1px solid #2a3554", borderRadius: 12, padding: 20, width: 520, maxWidth: "94vw", maxHeight: "88vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 10px", color: "#f5b942" }}>Trade with a bot</h3>
            <p style={{ fontSize: 13, color: "#aab4d4" }}>Bots only accept fair deals — a deal that completes their set, or clearly pays them more than it is worth.</p>
            <label style={{ fontSize: 13, color: "#aab4d4" }}>Trade with
              <select value={tradeTo} onChange={(e) => setTradeTo(Number(e.target.value))} style={{ marginLeft: 8, padding: 8, borderRadius: 8, background: "#0b1226", color: "#fff", border: "1px solid #2a3554" }}>
                {game.players.filter((p) => p.isBot && !p.bankrupt).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
              <div>
                <b style={{ fontSize: 13 }}>You give</b>
                {game.board.filter((t) => game.tiles[t.id].owner === 0).map((t) => (
                  <label key={t.id} style={{ display: "block", fontSize: 13, padding: "4px 0" }}>
                    <input type="checkbox" checked={tradeGive.includes(t.id)} onChange={() => setTradeGive(tradeGive.includes(t.id) ? tradeGive.filter((x) => x !== t.id) : [...tradeGive, t.id])} /> {t.name}
                  </label>
                ))}
                <label style={{ display: "block", fontSize: 13, marginTop: 6 }}>+ Cash <input type="number" min={0} value={tradeGiveCash} onChange={(e) => setTradeGiveCash(Math.max(0, Number(e.target.value)))} style={{ width: 90, padding: 6, borderRadius: 6, background: "#0b1226", color: "#fff", border: "1px solid #2a3554" }} /></label>
              </div>
              <div>
                <b style={{ fontSize: 13 }}>You receive</b>
                {game.board.filter((t) => game.tiles[t.id].owner === tradeTo).map((t) => (
                  <label key={t.id} style={{ display: "block", fontSize: 13, padding: "4px 0" }}>
                    <input type="checkbox" checked={tradeGet.includes(t.id)} onChange={() => setTradeGet(tradeGet.includes(t.id) ? tradeGet.filter((x) => x !== t.id) : [...tradeGet, t.id])} /> {t.name}
                  </label>
                ))}
                <label style={{ display: "block", fontSize: 13, marginTop: 6 }}>+ Cash <input type="number" min={0} value={tradeGetCash} onChange={(e) => setTradeGetCash(Math.max(0, Number(e.target.value)))} style={{ width: 90, padding: 6, borderRadius: 6, background: "#0b1226", color: "#fff", border: "1px solid #2a3554" }} /></label>
              </div>
            </div>
            {tradeResult && <p style={{ fontSize: 14, color: "#f5b942" }}>{tradeResult}</p>}
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button onClick={sendTradeOffer} style={btnGold}>Send Offer</button>
              <button onClick={() => setTradeOpen(false)} style={btnGhost}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Winner overlay */}
      {game.winner !== null && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}>
          <div style={{ background: "#141c33", border: "2px solid #f5b942", borderRadius: 16, padding: 28, textAlign: "center", maxWidth: 480 }}>
            <div style={{ fontSize: 13, letterSpacing: 3, color: "#f5b942" }}>WINNER</div>
            <h2 style={{ fontSize: 32, margin: "8px 0" }}>{game.players[game.winner].name} wins!</h2>
            <p style={{ color: "#aab4d4" }}>Last player standing on the {div.name} board.</p>
            {game.players.map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, padding: "4px 0", color: "#c6cfe6" }}>
                <span>{p.name}{p.bankrupt ? " (bankrupt)" : ""}</span>
                <span>{fmt(p.money)} · {game.board.filter((t) => game.tiles[t.id].owner === p.id).length} properties</span>
              </div>
            ))}
            <button onClick={() => { setGame(null); setSelectedTile(null); }} style={{ ...btnGold, width: "100%", marginTop: 18, padding: 14 }}>Play Again — Choose Division</button>
          </div>
        </div>
      )}
    </div>
  );
}

const btnGold: React.CSSProperties = { padding: "10px 18px", borderRadius: 8, border: "none", background: "#f5b942", color: "#0b1226", fontWeight: 700 };
const btnGhost: React.CSSProperties = { padding: "10px 18px", borderRadius: 8, border: "1px solid #f5b942", background: "transparent", color: "#f5b942", fontWeight: 700 };

function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
      <div style={{ background: "#141c33", border: "1px solid #f5b942", borderRadius: 12, padding: 20, width: 420, maxWidth: "94vw" }}>
        <h3 style={{ margin: "0 0 10px", color: "#f5b942" }}>{title}</h3>
        {children}
      </div>
    </div>
  );
}
