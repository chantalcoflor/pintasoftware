/**
 * Recommended paint systems per surface. Copied from the website's catalog
 * (coverallwebsite src/data/catalog.ts `paintSystems`, branch fix/major-fixes); keep the two
 * in step. Product codes match the website's catalog codes.
 */
export interface PaintSystemStep {
  code: string;
  role: "SURFACE_PREP" | "SEALER" | "PRIMER" | "INTERMEDIATE" | "TOPCOAT" | "WATERPROOFING";
  coats: number;
  note?: string;
}

export interface PaintSystem {
  surface: string;
  title: string;
  description: string;
  steps: PaintSystemStep[];
}

export const PAINT_SYSTEMS: PaintSystem[] = [
  {
    surface: "concrete-roof",
    title: "Concrete roof deck waterproofing",
    description: "Exposed concrete roof decks and slabs.",
    steps: [
      { code: "C-DPS101", role: "SEALER", coats: 1 },
      { code: "C-C40", role: "WATERPROOFING", coats: 2 },
      { code: "C-C20", role: "WATERPROOFING", coats: 2 },
      { code: "C-PU 202F", role: "TOPCOAT", coats: 2 },
    ],
  },
  {
    surface: "metal-roof",
    title: "Metal / GI roof",
    description: "Galvanized iron and metal roofing.",
    steps: [
      { code: "C-ZCP", role: "PRIMER", coats: 1 },
      { code: "C-RP100", role: "TOPCOAT", coats: 2 },
    ],
  },
  {
    surface: "steel-structure",
    title: "Steel structures",
    description: "Structural steel, pipes, railings and equipment.",
    steps: [
      { code: "C-EP46", role: "PRIMER", coats: 1 },
      { code: "C-404HB", role: "INTERMEDIATE", coats: 1 },
      { code: "C-PU 202F", role: "TOPCOAT", coats: 2 },
    ],
  },
  {
    surface: "floor",
    title: "Concrete floors",
    description: "Warehouse, plant and parking floors.",
    steps: [
      { code: "C-DPS101", role: "SEALER", coats: 1 },
      { code: "C-373", role: "TOPCOAT", coats: 2, note: "Or C-SLE for a self-levelling finish." },
    ],
  },
  {
    surface: "water-tank",
    title: "Water tanks & cisterns",
    description: "Interior lining of concrete or steel water tanks.",
    steps: [{ code: "C-TLE FG", role: "TOPCOAT", coats: 2 }],
  },
  {
    surface: "high-temp",
    title: "High-temperature surfaces",
    description: "Exhaust pipes, stacks, mufflers and ovens.",
    steps: [{ code: "C-HTC 600F", role: "TOPCOAT", coats: 2, note: "Choose the C-HTC rating that matches the operating temperature." }],
  },
];

/** Inspection form surface types → the paint system to suggest. */
export const INSPECTION_SURFACES: Array<{ key: string; label: string; system: string | null }> = [
  { key: "concrete-roof", label: "Concrete roof deck", system: "concrete-roof" },
  { key: "metal-roof", label: "Metal roof", system: "metal-roof" },
  { key: "gutter", label: "Gutter", system: "concrete-roof" },
  { key: "wall", label: "Wall", system: null },
  { key: "floor", label: "Floor", system: "floor" },
  { key: "tank", label: "Tank", system: "water-tank" },
  { key: "steel-structure", label: "Steel structure", system: "steel-structure" },
];

export const INSPECTION_CHECKLIST = [
  "Cracks",
  "Ponding water",
  "Existing coating peeling",
  "Rust or corrosion",
  "Efflorescence / salts",
  "Damp or moisture",
  "Drains clear",
  "Access and safety (scaffolding needed?)",
];
