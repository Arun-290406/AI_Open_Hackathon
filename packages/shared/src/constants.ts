export const DIET_VALUES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const DISH_VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const OFFICIAL_CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;
export type OfficialCity = (typeof OFFICIAL_CITIES)[number];

export const OFFICIAL_CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;
export type OfficialCuisine = (typeof OFFICIAL_CUISINES)[number];

export const CANONICAL_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type CanonicalAllergen = (typeof CANONICAL_ALLERGENS)[number];

export const CITY_ALIASES: Record<string, OfficialCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  del: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  pune: "Pune",
  poona: "Pune",
  pnq: "Pune",
};

export const CITY_DEFAULT_COORDS: Record<OfficialCity, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const ALLERGEN_ALIASES: Record<string, CanonicalAllergen> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  "peanut oil": "peanut",
  moongfali: "peanut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  paneer: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  oyster: "shellfish",
  mussel: "shellfish",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  "soy sauce": "soy",
  tofu: "soy",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  hazelnut: "tree_nut",
};

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_LIFECYCLE: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

/** Cancellation policy: orders can be cancelled only while PLACED or ACCEPTED. */
export const CANCELLABLE_STATUSES: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

export const CONFIRMATION_TTL_SECONDS = 300; // 5 minutes
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000; // ₹2,000.00
export const DELIVERY_FEE_BASE_PAISE = 2500; // ₹25.00
export const PLATFORM_FEE_PAISE = 0; // Transparent zero platform fee
export const GST_RATE_BPS = 0; // Simplified tax-inclusive menu prices (documented)
export const MAX_ITEM_QUANTITY = 25;
export const AVG_DELIVERY_SPEED_KMPH = 22;
export const RIDER_DISPATCH_MINUTES = 4;

export function normalizeCity(input: string | undefined | null): OfficialCity | null {
  if (!input) return null;
  const cleaned = input.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_ALIASES[cleaned] ?? null;
}

export function normalizeAllergenName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ");
  const direct = ALLERGEN_ALIASES[cleaned];
  if (direct) return direct;
  const underscored = cleaned.replace(/\s+/g, "_");
  return ALLERGEN_ALIASES[underscored] ?? underscored;
}

export function normalizeAllergens(list: string[] | undefined | null): string[] {
  if (!list || !Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "string") continue;
    const norm = normalizeAllergenName(item);
    if (norm) seen.add(norm);
  }
  return Array.from(seen).sort();
}
