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
// Mapping: $60→Rio, $80→Rio (tie with Tel Aviv at ±20; Rio is the classic
// $60/$80 tier), $100→Tel Aviv, $120→Haifa, $140→Haifa (Frankfurt is
// farther), $160/$180/$200→Frankfurt, $220/$240/$260→Shanghai,
// $280/$300/$320/$350/$400→Manchester (nearest measured table).
export const RENT_LEVELS: number[][] = [
  [4, 20, 60, 190, 330, 460], // $60 — Rio
  [4, 20, 60, 190, 330, 460], // $80 — Rio
  [6, 30, 90, 260, 380, 540], // $100 — Tel Aviv
  [6, 30, 90, 260, 380, 540], // $100 — Tel Aviv
  [6, 30, 90, 280, 400, 560], // $120 — Haifa
  [6, 30, 90, 280, 400, 560], // $140 — Haifa
  [6, 30, 90, 280, 400, 560], // $140 — Haifa
  [14, 70, 190, 540, 760, 950], // $160 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $180 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $180 — Frankfurt
  [14, 70, 190, 540, 760, 950], // $200 — Frankfurt
  [20, 100, 290, 740, 920, 1100], // $220 — Shanghai
  [20, 100, 290, 740, 920, 1100], // $220 — Shanghai
  [20, 100, 290, 740, 920, 1100], // $240 — Shanghai
  [20, 100, 290, 740, 920, 1100], // $260 — Shanghai
  [20, 100, 290, 740, 920, 1100], // $260 — Shanghai
  [26, 140, 400, 950, 1150, 1300], // $280 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $300 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $300 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $320 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $350 — Manchester
  [26, 140, 400, 950, 1150, 1300], // $400 — Manchester
];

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
      case 0: tiles.push({ id: 0, kind: "go", name: "START", sub: "Collect 200$" }); break;
      case 2: case 17: case 33: tiles.push({ id: i, kind: "treasure", name: "Treasure", sub: "Draw a card" }); break;
      case 7: case 22: case 36: tiles.push({ id: i, kind: "surprise", name: "Surprise", sub: "Draw a card" }); break;
      case 4: tiles.push({ id: 4, kind: "tax", name: "Income Tax", sub: "Pay 10% of cash", taxAmount: 200 }); break;
      case 38: tiles.push({ id: 38, kind: "tax", name: "Luxury Tax", sub: "Pay 75$", taxAmount: 100 }); break;
      case 10: tiles.push({ id: 10, kind: "jail", name: "Jail", sub: "Just Visiting" }); break;
      case 20: tiles.push({ id: 20, kind: "vacation", name: "Vacation", sub: "Free Parking" }); break;
      case 30: tiles.push({ id: 30, kind: "gotojail", name: "Go to Jail", sub: "Go directly to Jail" }); break;
      default: tiles.push({ id: i, kind: "place", name: "?" }); break;
    }
  }
  return tiles;
}
