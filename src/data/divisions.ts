// Board data for all 8 divisions of Bangladesh.
// Every division has exactly 22 place tiles in 8 colour groups sized
// 2, 3, 3, 3, 3, 3, 3, 2 — the same price tiers as classic Monopoly:
// brown 60/80, light-blue 100-120, pink 140-160, orange 180-200,
// red 220-240, yellow 260-280, green 300-320, dark-blue 350/400.

export interface GroupDef {
  name: string;
  color: string;
  textColor: string;
  houseCost: number;
  prices: number[];
}

export const GROUPS: GroupDef[] = [
  { name: "Brown", color: "#955436", textColor: "#ffffff", houseCost: 50, prices: [60, 80] },
  { name: "Light Blue", color: "#6ec6f5", textColor: "#0b1226", houseCost: 50, prices: [100, 100, 120] },
  { name: "Pink", color: "#d93a96", textColor: "#ffffff", houseCost: 100, prices: [140, 140, 160] },
  { name: "Orange", color: "#f7922c", textColor: "#0b1226", houseCost: 100, prices: [180, 180, 200] },
  { name: "Red", color: "#ed1b24", textColor: "#ffffff", houseCost: 150, prices: [220, 220, 240] },
  { name: "Yellow", color: "#fef200", textColor: "#0b1226", houseCost: 150, prices: [260, 260, 280] },
  { name: "Green", color: "#1fb25a", textColor: "#ffffff", houseCost: 200, prices: [300, 300, 320] },
  { name: "Dark Blue", color: "#0b2c8c", textColor: "#ffffff", houseCost: 200, prices: [350, 400] },
];

// Rent levels [base, 1 house, 2 houses, 3 houses, 4 houses, hotel]
// indexed by place position (0..21) in group order.
// Rebuild 14: aligned with Richup's MEASURED tables, mapped by price —
// each of our price points takes the closest measured Richup table:
//   Rio $60 [4,20,60,190,330,460] · Tel Aviv $100 [6,30,90,260,380,540]
//   Haifa $110 [6,30,90,280,400,560] · Frankfurt $180 [14,70,190,540,760,950]
//   Shanghai $240 [20,100,290,740,920,1100] · Manchester $300 [26,140,400,950,1150,1300]
//   Shenzhen $220 [18,90,250,700,875,1050] (V3 deed + V4 auction — its OWN
//   row, not Shanghai's: two cities in the same set at different prices have
//   different tables)
// Rebuild 16 (Pass 3, worker B): every newly measured price point has its
// OWN table — no two distinct prices measured so far share one — so the
// nearest-table assignments are replaced by the measured rows:
//   Jerusalem $120 [8,40,100,300,450,600] (V3 888s) · Milan $140
//   [10,50,150,450,625,750] (V3 934.5s) · Lyon $260 [22,110,330,800,975,1150]
//   (V3, 4 samples; $260 price confirmed 2026) · Paris $280
//   [25,120,350,850,1000,1200] (V2 1054s, 2026 — NOT the 2023
//   [24,120,360,850,1025,1200]) · London $320 [30,140,440,1000,1200,1400]
//   (V2 1011.5s, 2026, confirmed by two workers).
// Mapping: $60→Rio, $80→Rio (tie with Tel Aviv at ±20; Rio is the classic
// $60/$80 tier), $100→Tel Aviv, $120→Jerusalem, $140→Milan,
// $160/$180/$200→Frankfurt, $220→Shenzhen, $240→Shanghai, $260→Lyon,
// $280→Paris, $300/$350/$400→Manchester, $320→London.
// House costs are NOT per-price: they live per-group in GROUPS above
// (Brown 50, Light Blue 50, Pink 100, Orange 100, Red 150, Yellow 150,
// Green 200, Dark Blue 200) and already match every measured value —
// Jerusalem $120→$50, Milan $140→$100, Lyon $260 / Paris $280→$150,
// London $320→$200 — so no house-cost change was needed (Pass 3).
export const RENT_LEVELS: number[][] = [
  [4, 20, 60, 190, 330, 460], // $60 — Rio
  [4, 20, 60, 190, 330, 460], // $80 — Rio
  [6, 30, 90, 260, 380, 540], // $100 — Tel Aviv
  [6, 30, 90, 260, 380, 540], // $100 — Tel Aviv
  [8, 40, 100, 300, 450, 600], // $120 — Jerusalem (Pass 3, V3 888s; was Haifa)
  [10, 50, 150, 450, 625, 750], // $140 — Milan (Pass 3, V3 934.5s; was Haifa)
  [10, 50, 150, 450, 625, 750], // $140 — Milan (Pass 3, V3 934.5s; was Haifa)
  [14, 70, 190, 540, 760, 950], // $160 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $180 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $180 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $200 — Frankfurt
  [18, 90, 250, 700, 875, 1050], // $220 — Shenzhen (own row, V3+V4)
  [18, 90, 250, 700, 875, 1050], // $220 — Shenzhen (own row, V3+V4)
  [20, 100, 290, 740, 920, 1100], // $240 — Shanghai
  [22, 110, 330, 800, 975, 1150], // $260 — Lyon (Pass 3, V3 4 samples; was Shanghai)
  [22, 110, 330, 800, 975, 1150], // $260 — Lyon (Pass 3, V3 4 samples; was Shanghai)
  [25, 120, 350, 850, 1000, 1200], // $280 — Paris (Pass 3, V2 1054s 2026; was Manchester)
  [26, 140, 400, 950, 1150, 1300], // $300 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $300 — Manchester
  [30, 140, 440, 1000, 1200, 1400], // $320 — London (Pass 3, V2 1011.5s 2026; was Manchester)
  [26, 140, 400, 950, 1150, 1300], // $350 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $400 — Manchester
];

/** Rent row + house cost for an arbitrary price, using the same
    price→row mapping as RENT_LEVELS above (M39/P2-Y3): $60/$80→Rio,
    $100→Tel Aviv, $120→Jerusalem, $140→Milan, $160/$180/$200→Frankfurt,
    $220→Shenzhen, $240→Shanghai, $260→Lyon, $280→Paris,
    $300/$350/$400→Manchester, $320→London. The All
    Divisions board needs these because its cities keep their own-division
    price while sitting in a different group's slot (round-2 F3): the
    slot's row/cost would be wrong for 13 of the 22 cities. Prices are
    unique per group, so the first flattened match is the right tier;
    an unknown price falls back to the dearest row/cost. */
export function rentLevelsForPrice(price: number): number[] {
  let i = 0;
  for (const g of GROUPS) {
    for (const p of g.prices) {
      if (p === price) return RENT_LEVELS[i];
      i++;
    }
  }
  return RENT_LEVELS[RENT_LEVELS.length - 1];
}
export function houseCostForPrice(price: number): number {
  for (const g of GROUPS) if (g.prices.includes(price)) return g.houseCost;
  return GROUPS[GROUPS.length - 1].houseCost;
}

export interface Division {
  id: string;
  name: string;
  tagline: string;
  /** 22 place names, in group order (brown -> dark blue). */
  places: string[];
  transports: string[];
  utilities: string[];
}

export const DIVISIONS: Division[] = [
  {
    id: "dhaka",
    name: "Dhaka",
    tagline: "Capital city — Gulshan to Old Dhaka",
    places: [
      "Jatrabari", "Keraniganj",
      "Mirpur", "Uttara", "Mohammadpur",
      "Dhanmondi", "Bashundhara", "Banani",
      "Motijheel", "Karwan Bazar", "Tejgaon",
      "Farmgate", "Rampura", "Badda",
      "Gulshan", "Baridhara", "Niketon",
      "Sadarghat", "Lalbagh", "Wari",
      "Narayanganj", "Gazipur",
    ],
    transports: [
      "Hazrat Shahjalal Airport",
      "Kamalapur Railway",
      "Sadarghat Launch Terminal",
      "Gabtoli Bus Terminal",
    ],
    utilities: ["DESCO Electricity", "Dhaka WASA"],
  },
  {
    id: "chattogram",
    name: "Chattogram",
    tagline: "Port city — Cox's Bazar to the hill tracts",
    places: [
      "Patiya", "Hathazari",
      "Agrabad", "Halishahar", "Chandgaon",
      "GEC Circle", "Khulshi", "Panchlaish",
      "Cox's Bazar", "Bandarban", "Rangamati",
      "Sitakunda", "Mirsharai", "Raozan",
      "Feni", "Noakhali", "Cumilla",
      "Brahmanbaria", "Chandpur", "Chattogram Port",
      "Patenga", "Sandwip",
    ],
    transports: [
      "Shah Amanat Airport",
      "Chattogram Railway",
      "Karnaphuli Ferry",
      "Cox's Bazar Airport",
    ],
    utilities: ["Chattogram WASA", "PDB Electricity"],
  },
  {
    id: "khulna",
    name: "Khulna",
    tagline: "South-west — Sundarbans to Jashore",
    places: [
      "Dumuria", "Phultala",
      "Sonadanga", "Khalishpur", "Daulatpur",
      "Boyra", "Nirala", "Gollamari",
      "Bagerhat", "Satkhira", "Jashore",
      "Kushtia", "Chuadanga", "Meherpur",
      "Mongla", "Sundarbans", "Narail",
      "Magura", "Jhenaidah", "Keshabpur",
      "Rupsha", "Shibbari",
    ],
    transports: [
      "Jashore Airport",
      "Khulna Railway",
      "Mongla Port",
      "Rupsha Ferry",
    ],
    utilities: ["Khulna WASA", "WZPDCL Electricity"],
  },
  {
    id: "rajshahi",
    name: "Rajshahi",
    tagline: "North-west — silk city and the Padma",
    places: [
      "Paba", "Godagari",
      "Boalia", "Rajpara", "Motihar",
      "Shaheb Bazar", "Laxmipur", "Kazla",
      "Bogura", "Pabna", "Sirajganj",
      "Chapainawabganj", "Naogaon", "Natore",
      "Joypurhat", "Sherpur", "Ishwardi",
      "Shahjadpur", "Tarash", "Singra",
      "Puthia", "Bagha",
    ],
    transports: [
      "Shah Makhdum Airport",
      "Rajshahi Railway",
      "Sirajganj Ferry",
      "Ishwardi Junction",
    ],
    utilities: ["NESCO Electricity", "Rajshahi WASA"],
  },
  {
    id: "barishal",
    name: "Barishal",
    tagline: "River delta — Kuakata to Bhola",
    places: [
      "Bakerganj", "Babuganj",
      "Rupatali", "Kashipur", "Kawnia",
      "Sadar Road", "Natullabad", "Alekanda",
      "Kuakata", "Bhola", "Patuakhali",
      "Barguna", "Pirojpur", "Jhalokathi",
      "Char Fasson", "Lalmohan", "Tazumuddin",
      "Mehendiganj", "Muladi", "Gournadi",
      "Swarupkathi", "Bhandaria",
    ],
    transports: [
      "Barishal Airport",
      "Barishal Launch Terminal",
      "Bhola Ferry",
      "Kuakata Bus Terminal",
    ],
    utilities: ["Barishal WASA", "BPDB Electricity"],
  },
  {
    id: "sylhet",
    name: "Sylhet",
    tagline: "Tea gardens — Sreemangal to Jaflong",
    places: [
      "Golapganj", "Beanibazar",
      "Zindabazar", "Amberkhana", "Upashahar",
      "Shahjalal Uposhohor", "South Surma", "Tuker Bazar",
      "Sreemangal", "Jaflong", "Ratargul",
      "Moulvibazar", "Habiganj", "Sunamganj",
      "Madhabkunda", "Lawachara", "Bholaganj",
      "Kanaighat", "Zakiganj", "Bishwanath",
      "Sada Pathor", "Bisnakandi",
    ],
    transports: [
      "Osmani Airport",
      "Sylhet Railway",
      "Tamabil Land Port",
      "Kulaura Junction",
    ],
    utilities: ["Sylhet WASA", "PDB Electricity"],
  },
  {
    id: "rangpur",
    name: "Rangpur",
    tagline: "Far north — Dinajpur to Tetulia",
    places: [
      "Kaunia", "Badarganj",
      "Modern Mor", "Lalbagh Mor", "Dhap",
      "Rangpur Sadar", "Mahiganj", "Haragachh",
      "Dinajpur", "Saidpur", "Panchagarh",
      "Tetulia", "Thakurgaon", "Nilphamari",
      "Kurigram", "Gaibandha", "Lalmonirhat",
      "Parbatipur", "Birampur", "Phulbari",
      "Kantajew Temple", "Ramsagar",
    ],
    transports: [
      "Saidpur Airport",
      "Rangpur Railway",
      "Parbatipur Junction",
      "Burimari Land Port",
    ],
    utilities: ["NESCO Electricity", "Rangpur WASA"],
  },
  {
    id: "mymensingh",
    name: "Mymensingh",
    tagline: "Brahmaputra valley — Jamalpur to Netrokona",
    places: [
      "Trishal", "Muktagachha",
      "Akua", "Charpara", "Kachijhuli",
      "Mymensingh Sadar", "Ganginarpar", "Maskanda",
      "Jamalpur", "Sherpur", "Netrokona",
      "Kendua", "Madan", "Mohanganj",
      "Bhaluka", "Gafargaon", "Ishwarganj",
      "Nandail", "Phulpur", "Haluaghat",
      "Gouripur", "Fulbaria",
    ],
    transports: [
      "Mymensingh Railway",
      "Jamalpur Junction",
      "Netrokona Bus Terminal",
      "Bahadurabad Ferry",
    ],
    utilities: ["Mymensingh WASA", "PDB Electricity"],
  },
];

export function getDivision(id: string): Division {
  return DIVISIONS.find((d) => d.id === id) ?? DIVISIONS[0];
}

/** Board positions of the 22 place tiles, in place order. */
export const PLACE_POSITIONS = [1, 3, 6, 8, 9, 11, 13, 14, 16, 18, 19, 21, 23, 24, 26, 27, 29, 31, 32, 34, 37, 39];

export type TileKind =
  | "go" | "place" | "transport" | "utility"
  | "treasure" | "surprise" | "tax" | "jail" | "vacation" | "gotojail";

export interface Tile {
  id: number;
  kind: TileKind;
  name: string;
  sub?: string;
  price?: number;
  group?: number; // 0..7 for places
  placeIndex?: number; // 0..21 for places
  rentLevels?: number[];
  houseCost?: number;
  taxAmount?: number;
  flag?: string; // Rebuild 19: Classic board country flag emoji (e.g. "🇧🇷")
}

export function buildBoard(div: Division): Tile[] {
  const tiles: Tile[] = [];
  const placeAt = (placeIndex: number): Tile => {
    let group = 0;
    let offset = placeIndex;
    for (let g = 0; g < GROUPS.length; g++) {
      if (offset < GROUPS[g].prices.length) { group = g; break; }
      offset -= GROUPS[g].prices.length;
    }
    return {
      id: PLACE_POSITIONS[placeIndex],
      kind: "place",
      name: div.places[placeIndex],
      sub: GROUPS[group].name,
      price: GROUPS[group].prices[offset],
      group,
      placeIndex,
      rentLevels: RENT_LEVELS[placeIndex],
      houseCost: GROUPS[group].houseCost,
    };
  };
  const transportAt = (pos: number, n: number): Tile => ({
    id: pos, kind: "transport", name: div.transports[n], sub: "Transport", price: 200,
  });
  const utilityAt = (pos: number, n: number): Tile => ({
    id: pos, kind: "utility", name: div.utilities[n], sub: "Utility", price: 150,
  });
  const byPos = new Map<number, Tile>();
  for (let i = 0; i < 22; i++) byPos.set(PLACE_POSITIONS[i], placeAt(i));
  byPos.set(5, transportAt(5, 0));
  byPos.set(15, transportAt(15, 1));
  byPos.set(25, transportAt(25, 2));
  byPos.set(35, transportAt(35, 3));
  byPos.set(12, utilityAt(12, 0));
  byPos.set(28, utilityAt(28, 1));

  for (let i = 0; i < 40; i++) {
    const preset = byPos.get(i);
    if (preset) { tiles.push(preset); continue; }
    switch (i) {
      case 0: tiles.push({ id: 0, kind: "go", name: "START", sub: "Collect $200" }); break;
      case 2: case 17: case 33: tiles.push({ id: i, kind: "treasure", name: "Treasure", sub: "Draw a card" }); break;
      case 7: case 22: case 36: tiles.push({ id: i, kind: "surprise", name: "Surprise", sub: "Draw a card" }); break;
      case 4: tiles.push({ id: 4, kind: "tax", name: "Income Tax", sub: "Pay 10% of cash", taxAmount: 200 }); break;
      case 38: tiles.push({ id: 38, kind: "tax", name: "Luxury Tax", sub: "Pay $75" }); break;
      case 10: tiles.push({ id: 10, kind: "jail", name: "Jail", sub: "Just Visiting" }); break;
      case 20: tiles.push({ id: 20, kind: "vacation", name: "Vacation", sub: "Free Parking" }); break;
      case 30: tiles.push({ id: 30, kind: "gotojail", name: "Go to Jail", sub: "Go directly to Jail" }); break;
      default: tiles.push({ id: i, kind: "place", name: "?" }); break;
    }
  }
  return tiles;
}

/* ============================== Richup Classic board ============================== */
// Rebuild 19: Richup's Classic board as pure data, extracted from Richup's
// own client bundle (see ~/workspace/richup-sources/board-data.md, parsed
// 2026-12-04 — values below are the parsed values, not transcriptions).
// Additive only: the Bangladesh data above (DIVISIONS, GROUPS,
// RENT_LEVELS, rentLevelsForPrice, houseCostForPrice) is untouched and
// stays in the code for later admin-panel customisation. No Richup asset
// is copied here — flags are emoji only, never Richup's flag SVG paths.
// Richup has NO group colours (sets are identified by country flag +
// name); the colour-band system in GROUPS is a clone addition, so Classic
// groups carry no colour field.

/** Classic groups (countries), in board order. Hotel price = house price. */
export interface ClassicGroup {
  name: string;
  flag: string;
  houseCost: number;
}

export const CLASSIC_GROUPS: ClassicGroup[] = [
  { name: "Brazil", flag: "🇧🇷", houseCost: 50 },
  { name: "Israel", flag: "🇮🇱", houseCost: 50 },
  { name: "Italy", flag: "🇮🇹", houseCost: 100 },
  { name: "Germany", flag: "🇩🇪", houseCost: 100 },
  { name: "China", flag: "🇨🇳", houseCost: 150 },
  { name: "France", flag: "🇫🇷", houseCost: 150 },
  { name: "UK", flag: "🇬🇧", houseCost: 200 },
  { name: "USA", flag: "🇺🇸", houseCost: 200 },
];

/** One Classic city. `rents` = [base, 1 house, 2 houses, 3 houses,
    4 houses, hotel] — per-city, NOT per-price: Salvador $60 and Rio $60
    have different tables (a proven Richup fact). `group` is the 0–7
    index into CLASSIC_GROUPS; `tile` is the board position (0–39). */
export interface ClassicCity {
  name: string;
  country: string;
  flag: string;
  price: number;
  group: number;
  houseCost: number;
  rents: number[];
  tile: number;
}

export const CLASSIC_CITIES: ClassicCity[] = [
  { name: "Salvador", country: "Brazil", flag: "🇧🇷", price: 60, group: 0, houseCost: 50, rents: [2, 10, 30, 90, 150, 240], tile: 1 },
  { name: "Rio", country: "Brazil", flag: "🇧🇷", price: 60, group: 0, houseCost: 50, rents: [4, 20, 60, 190, 330, 460], tile: 3 },
  { name: "Tel Aviv", country: "Israel", flag: "🇮🇱", price: 100, group: 1, houseCost: 50, rents: [6, 30, 90, 260, 380, 540], tile: 6 },
  { name: "Haifa", country: "Israel", flag: "🇮🇱", price: 110, group: 1, houseCost: 50, rents: [6, 30, 90, 280, 400, 560], tile: 7 },
  { name: "Jerusalem", country: "Israel", flag: "🇮🇱", price: 120, group: 1, houseCost: 50, rents: [8, 40, 110, 300, 460, 610], tile: 9 },
  { name: "Venice", country: "Italy", flag: "🇮🇹", price: 130, group: 2, houseCost: 100, rents: [10, 50, 140, 440, 600, 740], tile: 11 },
  { name: "Milan", country: "Italy", flag: "🇮🇹", price: 140, group: 2, houseCost: 100, rents: [10, 50, 160, 460, 630, 760], tile: 13 },
  { name: "Rome", country: "Italy", flag: "🇮🇹", price: 160, group: 2, houseCost: 100, rents: [12, 60, 180, 500, 700, 900], tile: 14 },
  { name: "Frankfurt", country: "Germany", flag: "🇩🇪", price: 180, group: 3, houseCost: 100, rents: [14, 70, 190, 540, 760, 950], tile: 16 },
  { name: "Munich", country: "Germany", flag: "🇩🇪", price: 190, group: 3, houseCost: 100, rents: [15, 70, 210, 560, 760, 960], tile: 18 },
  { name: "Berlin", country: "Germany", flag: "🇩🇪", price: 200, group: 3, houseCost: 100, rents: [15, 80, 220, 600, 780, 1000], tile: 19 },
  { name: "Shenzhen", country: "China", flag: "🇨🇳", price: 210, group: 4, houseCost: 150, rents: [18, 90, 240, 680, 850, 1000], tile: 21 },
  { name: "Beijing", country: "China", flag: "🇨🇳", price: 220, group: 4, houseCost: 150, rents: [20, 90, 260, 710, 900, 1100], tile: 23 },
  { name: "Shanghai", country: "China", flag: "🇨🇳", price: 240, group: 4, houseCost: 150, rents: [20, 100, 290, 740, 920, 1100], tile: 24 },
  { name: "Lyon", country: "France", flag: "🇫🇷", price: 260, group: 5, houseCost: 150, rents: [20, 100, 320, 800, 950, 1100], tile: 26 },
  { name: "Toulouse", country: "France", flag: "🇫🇷", price: 270, group: 5, houseCost: 150, rents: [20, 120, 350, 825, 1000, 1150], tile: 28 },
  { name: "Paris", country: "France", flag: "🇫🇷", price: 280, group: 5, houseCost: 150, rents: [25, 120, 350, 850, 1000, 1200], tile: 29 },
  { name: "Liverpool", country: "UK", flag: "🇬🇧", price: 290, group: 6, houseCost: 200, rents: [25, 120, 380, 850, 1050, 1250], tile: 31 },
  { name: "Manchester", country: "UK", flag: "🇬🇧", price: 300, group: 6, houseCost: 200, rents: [26, 140, 400, 950, 1150, 1300], tile: 32 },
  { name: "London", country: "UK", flag: "🇬🇧", price: 320, group: 6, houseCost: 200, rents: [30, 140, 440, 1000, 1200, 1400], tile: 34 },
  { name: "San Francisco", country: "USA", flag: "🇺🇸", price: 360, group: 7, houseCost: 200, rents: [35, 180, 550, 1150, 1350, 1525], tile: 37 },
  { name: "New York", country: "USA", flag: "🇺🇸", price: 400, group: 7, houseCost: 200, rents: [50, 200, 600, 1400, 1700, 2000], tile: 39 },
];

/** Transport (airport) rent by airports owned: 1→$25, 2→$50, 3→$100, 4→$200. */
export const CLASSIC_TRANSPORT_RENT: number[] = [25, 50, 100, 200];

/** Utility (company) rent = dice total × multiplier by companies owned:
    1→×4, 2→×10. The ×20 tier is unreachable on Classic (only 2
    utilities exist) but is recorded as in Richup's source. */
export const CLASSIC_UTILITY_MULTIPLIERS: number[] = [4, 10, 20];

/** Mortgage value = floor(price/2). */
export function classicMortgageValue(price: number): number {
  return Math.floor(price / 2);
}

/** Unmortgage cost = floor(floor(price/2) × 1.1) — 110% of mortgage value. */
export function classicUnmortgageValue(price: number): number {
  return Math.floor(Math.floor(price / 2) * 1.1);
}

/** One tile of the Classic board, in board order (index 0–39). City
    entries carry the full Tile-compatible fields (id, kind, name, sub,
    price, group, placeIndex, rentLevels, houseCost) plus `flag`, so the
    wiring worker can build Tile[] from CLASSIC_BOARD_ORDER without
    re-deriving anything. `placeIndex` is the 0–21 index into
    CLASSIC_CITIES. `taxPercent` is used only by Earnings Tax (tile 4). */
export interface ClassicBoardEntry {
  index: number;
  kind: TileKind;
  name: string;
  sub?: string;
  price?: number;
  group?: number;
  placeIndex?: number;
  rentLevels?: number[];
  houseCost?: number;
  flag?: string;
  taxPercent?: number;
  taxAmount?: number;
}

const classicCityEntry = (cityIndex: number): ClassicBoardEntry => {
  const c = CLASSIC_CITIES[cityIndex];
  return {
    index: c.tile,
    kind: "place",
    name: c.name,
    sub: c.country,
    price: c.price,
    group: c.group,
    placeIndex: cityIndex,
    rentLevels: c.rents,
    houseCost: c.houseCost,
    flag: c.flag,
  };
};

export const CLASSIC_BOARD_ORDER: ClassicBoardEntry[] = [
  { index: 0, kind: "go", name: "Start", sub: "Collect $200" },
  classicCityEntry(0), // Salvador $60
  { index: 2, kind: "treasure", name: "Treasure", sub: "Draw a card" },
  classicCityEntry(1), // Rio $60
  { index: 4, kind: "tax", name: "Earnings Tax", sub: "Pay 10% of cash", taxPercent: 10 },
  { index: 5, kind: "transport", name: "TLV Airport", sub: "Transport", price: 200 },
  classicCityEntry(2), // Tel Aviv $100
  classicCityEntry(3), // Haifa $110
  { index: 8, kind: "surprise", name: "Surprise", sub: "Draw a card" },
  classicCityEntry(4), // Jerusalem $120
  { index: 10, kind: "jail", name: "Jail", sub: "Just Visiting" },
  classicCityEntry(5), // Venice $130
  { index: 12, kind: "utility", name: "Power Company", sub: "Utility", price: 150 },
  classicCityEntry(6), // Milan $140
  classicCityEntry(7), // Rome $160
  { index: 15, kind: "transport", name: "MUC Airport", sub: "Transport", price: 200 },
  classicCityEntry(8), // Frankfurt $180
  { index: 17, kind: "treasure", name: "Treasure", sub: "Draw a card" },
  classicCityEntry(9), // Munich $190
  classicCityEntry(10), // Berlin $200
  { index: 20, kind: "vacation", name: "Vacation", sub: "Free Parking" },
  classicCityEntry(11), // Shenzhen $210
  { index: 22, kind: "surprise", name: "Surprise", sub: "Draw a card" },
  classicCityEntry(12), // Beijing $220
  classicCityEntry(13), // Shanghai $240
  { index: 25, kind: "transport", name: "CDG Airport", sub: "Transport", price: 200 },
  classicCityEntry(14), // Lyon $260
  { index: 27, kind: "utility", name: "Water Company", sub: "Utility", price: 150 },
  classicCityEntry(15), // Toulouse $270
  classicCityEntry(16), // Paris $280
  { index: 30, kind: "gotojail", name: "Go to prison", sub: "Go directly to Jail" },
  classicCityEntry(17), // Liverpool $290
  classicCityEntry(18), // Manchester $300
  { index: 33, kind: "treasure", name: "Treasure", sub: "Draw a card" },
  classicCityEntry(19), // London $320
  { index: 35, kind: "transport", name: "JFK Airport", sub: "Transport", price: 200 },
  { index: 36, kind: "surprise", name: "Surprise", sub: "Draw a card" },
  classicCityEntry(20), // San Francisco $360
  { index: 38, kind: "tax", name: "Premium Tax", sub: "Pay $75", taxAmount: 75 },
  classicCityEntry(21), // New York $400
];

/* ============================== Classic card decks ============================== */
// Card shape mirrors page.tsx's `Card` / `CardEffect` exactly (id, title,
// text, effect with the same union members) so the wiring worker can swap
// these in for TREASURE_CARDS / SURPRISE_CARDS with a one-line change.
// `Card` itself is not exported from page.tsx, so the shape is re-declared
// here as ClassicCard / ClassicCardEffect — structurally identical.
// Exact texts from board-data.md §7 (Richup source, incl. its typo
// "has ran"). "You are going to Bangkok" and Chairman cards are NOT in
// the Classic decks and are deliberately absent.

export type ClassicCardEffect =
  | { type: "money"; amount: number }
  | { type: "moveTo"; target: "go" | "jail" | "vacation" | "nearestTransport" | "nearestUtility" | "firstTransport" | "expensive" | "cheap" }
  | { type: "moveToTile"; tile: number }
  | { type: "jailCard" }
  | { type: "payPerHouse"; perHouse: number; perHotel: number }
  | { type: "collectFromAll"; amount: number }
  | { type: "payAll"; amount: number }
  | { type: "advance"; steps: number };

export interface ClassicCard {
  id: string;
  title: string;
  text: string;
  effect: ClassicCardEffect;
}

/** Build the Classic board as Tile[] (Rebuild 19 wiring): each
    CLASSIC_BOARD_ORDER entry maps to a Tile with the same id/kind/name/
    sub/price/group/placeIndex/rentLevels/houseCost plus the entry's flag
    and taxAmount. City tiles carry sub = country name. */
export function buildClassicBoard(): Tile[] {
  return CLASSIC_BOARD_ORDER.map((e) => ({
    id: e.index,
    kind: e.kind,
    name: e.name,
    sub: e.sub,
    price: e.price,
    group: e.group,
    placeIndex: e.placeIndex,
    rentLevels: e.rentLevels,
    houseCost: e.houseCost,
    flag: e.flag,
    taxAmount: e.taxAmount,
  }));
}

export const CLASSIC_TREASURE_CARDS: ClassicCard[] = [
  { id: "ct1", title: "Advance to Start", text: "Advance to Start.", effect: { type: "moveTo", target: "go" } },
  { id: "ct2", title: "Found Wallet", text: "You found a wallet containing some cash. Collect $200.", effect: { type: "money", amount: 200 } },
  { id: "ct3", title: "Out of Gas", text: "Your car has ran out of gas. Pay $50.", effect: { type: "money", amount: -50 } },
  { id: "ct4", title: "Trading Stocks", text: "From trading stocks you earned $50.", effect: { type: "money", amount: 50 } },
  { id: "ct5", title: "Go to Prison", text: "Go to prison.", effect: { type: "moveTo", target: "jail" } },
  { id: "ct6", title: "Host a Party", text: "You host a party. Collect $50 from every player for equipment.", effect: { type: "collectFromAll", amount: 50 } },
  { id: "ct7", title: "Happy Holidays", text: "Happy holidays! Receive $20.", effect: { type: "money", amount: 20 } },
  { id: "ct8", title: "Tax Refund", text: "Tax refund. Collect $100.", effect: { type: "money", amount: 100 } },
  { id: "ct9", title: "Happy Birthday", text: "Happy birthday! Collect $10 from every player.", effect: { type: "collectFromAll", amount: 10 } },
  { id: "ct10", title: "Gift Cards", text: "From gift cards you get $100.", effect: { type: "money", amount: 100 } },
  { id: "ct11", title: "Car Insurance", text: "Car rental insurance. Pay $60.", effect: { type: "money", amount: -60 } },
  { id: "ct12", title: "Phone Repair", text: "Your phone died. Pay $50 for a repair.", effect: { type: "money", amount: -50 } },
  { id: "ct13", title: "Beneficial Business", text: "Beneficial business decisions. You made a profit of $25.", effect: { type: "money", amount: 25 } },
  { id: "ct14", title: "Renovation", text: "It's time to renovate your properties. Pay $30 per house and $120 per hotel you own.", effect: { type: "payPerHouse", perHouse: 30, perHotel: 120 } },
  { id: "ct15", title: "Lottery Prize", text: "You have won third prize in a lottery. Collect $15.", effect: { type: "money", amount: 15 } },
  { id: "ct16", title: "Sibling Gift", text: "You received $100 from your sibling.", effect: { type: "money", amount: 100 } },
  { id: "ct17", title: "Pardon Card", text: "Received a Pardon card.", effect: { type: "jailCard" } },
];

export const CLASSIC_SURPRISE_CARDS: ClassicCard[] = [
  { id: "cs1", title: "Advance to Start", text: "Advance to Start.", effect: { type: "moveTo", target: "go" } },
  { id: "cs2", title: "Advance to Shanghai", text: "Advance to Shanghai.", effect: { type: "moveToTile", tile: 24 } },
  { id: "cs3", title: "Advance to Venice", text: "Advance to Venice.", effect: { type: "moveToTile", tile: 11 } },
  { id: "cs4", title: "Next Company", text: "Advance to the next company.", effect: { type: "moveTo", target: "nearestUtility" } },
  { id: "cs5", title: "Next Airport", text: "Advance to the next airport.", effect: { type: "moveTo", target: "nearestTransport" } },
  { id: "cs6", title: "Stock Dividend", text: "Stock agency pays you dividend of $60.", effect: { type: "money", amount: 60 } },
  { id: "cs7", title: "Go Back 3 Steps", text: "Go back 3 steps.", effect: { type: "advance", steps: -3 } },
  { id: "cs8", title: "Go to Prison", text: "Go to prison.", effect: { type: "moveTo", target: "jail" } },
  { id: "cs9", title: "Redesign Properties", text: "Have a redesign for your properties. Pay $25 for each house and $100 for each hotel.", effect: { type: "payPerHouse", perHouse: 25, perHotel: 100 } },
  { id: "cs10", title: "Pay Tax", text: "Pay tax of $20.", effect: { type: "money", amount: -20 } },
  { id: "cs11", title: "Trip to TLV Airport", text: "Take a trip to TLV Airport.", effect: { type: "moveToTile", tile: 5 } },
  { id: "cs12", title: "Adventure to New York", text: "Have an adventure to New York.", effect: { type: "moveToTile", tile: 39 } },
  { id: "cs13", title: "Lost Bet", text: "You lost a bet. Pay each player $50.", effect: { type: "payAll", amount: 50 } },
  { id: "cs14", title: "New Investment", text: "You have a new investment. Receive $150.", effect: { type: "money", amount: 150 } },
  { id: "cs15", title: "Scholarship", text: "From a scholarship you get $100.", effect: { type: "money", amount: 100 } },
  { id: "cs16", title: "Cousin Assistance", text: "Your cousin needs some financial assistance. Pay $50.", effect: { type: "money", amount: -50 } },
  { id: "cs17", title: "Pardon Card", text: "Received a Pardon card.", effect: { type: "jailCard" } },
];
