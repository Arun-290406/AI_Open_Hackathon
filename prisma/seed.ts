import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "../.env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

const DATA_DIR = path.resolve(__dirname, "../data/twiggy_genie_v1");

const rawRestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const rawDishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().positive(),
  prep_minutes: z.number().int().min(1).max(180),
  rating: z.number().min(0).max(5),
});

function normalizeAllergen(raw: string): string {
  return raw.trim().toLowerCase().replace(/[-\s]+/g, "_");
}

async function seed() {
  // Prefer DIRECT_URL when available for bulk seeding to avoid PgBouncer statement overhead
  const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
  const prisma = new PrismaClient(
    dbUrl ? { datasources: { db: { url: dbUrl } } } : undefined,
  );

  const restaurantsPath = path.join(DATA_DIR, "restaurants.json");
  const dishesPath = path.join(DATA_DIR, "dishes.json");

  const rawRestaurants: unknown[] = JSON.parse(fs.readFileSync(restaurantsPath, "utf-8"));
  const rawDishes: unknown[] = JSON.parse(fs.readFileSync(dishesPath, "utf-8"));

  const restaurantRows = [];
  let restaurantsRejected = 0;
  const validRestaurantIds = new Set<string>();

  for (const entry of rawRestaurants) {
    const parsed = rawRestaurantSchema.safeParse(entry);
    if (!parsed.success) {
      restaurantsRejected++;
      console.warn("Rejected restaurant record:", parsed.error.flatten().fieldErrors);
      continue;
    }
    const r = parsed.data;
    validRestaurantIds.add(r.id);
    restaurantRows.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rawDescription: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    });
  }

  const dishRows = [];
  let dishesRejected = 0;
  for (const entry of rawDishes) {
    const parsed = rawDishSchema.safeParse(entry);
    if (!parsed.success) {
      dishesRejected++;
      console.warn("Rejected dish record:", parsed.error.flatten().fieldErrors);
      continue;
    }
    const d = parsed.data;
    if (!validRestaurantIds.has(d.restaurant_id)) {
      dishesRejected++;
      continue;
    }
    const normalizedAllergens = Array.from(
      new Set(d.allergens.map(normalizeAllergen).filter(Boolean)),
    ).sort();

    dishRows.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergensJson: JSON.stringify(normalizedAllergens),
      pricePaise: Math.round(d.price * 100),
      prepMinutes: d.prep_minutes,
      rating: d.rating,
      isAvailable: true,
    });
  }

  // Fast idempotent bulk insert for PostgreSQL (1 round-trip per chunk)
  const isPostgres = (dbUrl ?? "").startsWith("postgres");
  if (isPostgres) {
    await prisma.restaurant.createMany({
      data: restaurantRows,
      skipDuplicates: true,
    });
    const CHUNK = 500;
    for (let i = 0; i < dishRows.length; i += CHUNK) {
      await prisma.dish.createMany({
        data: dishRows.slice(i, i + CHUNK),
        skipDuplicates: true,
      });
    }
  } else {
    for (const r of restaurantRows) {
      await prisma.restaurant.upsert({
        where: { id: r.id },
        create: r,
        update: r,
      });
    }
    const CHUNK = 100;
    for (let i = 0; i < dishRows.length; i += CHUNK) {
      const chunk = dishRows.slice(i, i + CHUNK);
      await prisma.$transaction(
        chunk.map((d) =>
          prisma.dish.upsert({ where: { id: d.id }, create: d, update: d }),
        ),
      );
    }
  }

  const [finalRestaurants, finalDishes] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);

  console.log(
    `[seed] Restaurants in DB: ${finalRestaurants} (rejected: ${restaurantsRejected}). Dishes in DB: ${finalDishes} (rejected: ${dishesRejected}).`,
  );

  await prisma.$disconnect();
}

seed().catch((err) => {
  console.error("[seed] Fatal error:", err);
  process.exit(1);
});
