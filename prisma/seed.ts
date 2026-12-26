import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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
  const prisma = new PrismaClient();
  const restaurantsPath = path.join(DATA_DIR, "restaurants.json");
  const dishesPath = path.join(DATA_DIR, "dishes.json");

  const rawRestaurants: unknown[] = JSON.parse(fs.readFileSync(restaurantsPath, "utf-8"));
  const rawDishes: unknown[] = JSON.parse(fs.readFileSync(dishesPath, "utf-8"));

  let restaurantsSeeded = 0;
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

    await prisma.restaurant.upsert({
      where: { id: r.id },
      create: {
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
      },
      update: {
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
      },
    });
    restaurantsSeeded++;
  }

  let dishesSeeded = 0;
  let dishesRejected = 0;

  // Batch upserts in chunks for speed while staying idempotent
  const CHUNK_SIZE = 100;
  for (let i = 0; i < rawDishes.length; i += CHUNK_SIZE) {
    const chunk = rawDishes.slice(i, i + CHUNK_SIZE);
    const ops = [];

    for (const entry of chunk) {
      const parsed = rawDishSchema.safeParse(entry);
      if (!parsed.success) {
        dishesRejected++;
        console.warn("Rejected dish record:", parsed.error.flatten().fieldErrors);
        continue;
      }
      const d = parsed.data;
      if (!validRestaurantIds.has(d.restaurant_id)) {
        dishesRejected++;
        console.warn(`Rejected dish ${d.id}: unknown restaurant_id ${d.restaurant_id}`);
        continue;
      }

      const normalizedAllergens = Array.from(
        new Set(d.allergens.map(normalizeAllergen).filter(Boolean)),
      ).sort();

      ops.push(
        prisma.dish.upsert({
          where: { id: d.id },
          create: {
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
          },
          update: {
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
          },
        }),
      );
      dishesSeeded++;
    }

    if (ops.length > 0) {
      await prisma.$transaction(ops);
    }
  }

  console.log(
    `[seed] Restaurants: ${restaurantsSeeded} seeded, ${restaurantsRejected} rejected. Dishes: ${dishesSeeded} seeded, ${dishesRejected} rejected.`,
  );

  await prisma.$disconnect();
}

seed().catch((err) => {
  console.error("[seed] Fatal error:", err);
  process.exit(1);
});
