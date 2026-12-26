import { z } from "zod";
import { DIET_VALUES, DISH_VEG_TYPES, MAX_ITEM_QUANTITY, ORDER_STATUSES } from "./constants.js";

export const dietSchema = z.enum(DIET_VALUES);
export const dishVegTypeSchema = z.enum(DISH_VEG_TYPES);
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const registerSchema = z.object({
  email: z.string().email().max(255).trim().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(120).trim(),
  city: z.string().min(1).max(80).trim().optional(),
  address: z.string().max(300).trim().optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional(),
  budget: z.number().int().min(50).max(100000).optional(),
  favoriteCuisines: z.array(z.string().min(1).max(60)).max(10).optional(),
});

export const loginSchema = z.object({
  email: z.string().email().max(255).trim().toLowerCase(),
  password: z.string().min(1).max(128),
});

export const updateProfileSchema = z.object({
  name: z.string().min(1).max(120).trim().optional(),
  city: z.string().min(1).max(80).trim().optional(),
  address: z.string().max(300).trim().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional(),
  budget: z.number().int().min(50).max(100000).nullable().optional(),
  favoriteCuisines: z.array(z.string().min(1).max(60)).max(10).optional(),
  preferenceMemoryEnabled: z.boolean().optional(),
});

export const evalTokenSchema = z.object({
  diet: dietSchema,
  allergens: z.array(z.string().min(1).max(40)).max(20).default([]),
  city: z.string().min(1).max(80).trim(),
  budget: z.number().int().min(50).max(100000).optional(),
});

export const searchRestaurantsInputSchema = z.object({
  query: z.string().max(200).optional(),
  city: z.string().max(80).optional(),
  cuisine: z.string().max(80).optional(),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxPrice: z.number().int().min(1).max(100000).optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().min(5).max(180).optional(),
  openOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(30).optional(),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).max(40),
  diet: dietSchema.optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  minSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  maxPrice: z.number().int().min(1).max(100000).optional(),
  query: z.string().max(120).optional(),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
  quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY).default(1),
  budget_override: z.number().int().min(50).max(100000).optional(),
});

export const updateCartItemInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
  quantity: z.number().int().min(0).max(MAX_ITEM_QUANTITY),
});

export const removeFromCartInputSchema = z.object({
  dish_id: z.string().min(1).max(40),
});

export const previewOrderInputSchema = z.object({
  delivery_address: z.string().min(3).max(300).optional(),
  max_budget: z.number().int().min(50).max(100000).optional(),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().min(8).max(200),
  second_confirmation_id: z.string().min(8).max(200).optional(),
  confirm_high_value: z.boolean().optional(),
  idempotency_key: z.string().min(4).max(128).optional(),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().min(1).max(80),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().min(1).max(80),
  reason: z.string().max(250).optional(),
});

export const chatRequestSchema = z.object({
  conversationId: z.string().max(80).optional(),
  message: z.string().min(1).max(2000),
  constraints: z
    .object({
      budget: z.number().int().min(50).max(100000).nullable().optional(),
      maxEtaMinutes: z.number().int().min(5).max(180).nullable().optional(),
      cuisine: z.string().max(80).nullable().optional(),
      spiceLevel: z.number().int().min(0).max(5).nullable().optional(),
    })
    .optional(),
  action: z
    .object({
      type: z.enum(["confirm_order", "confirm_high_value", "add_dish", "preview_order"]),
      confirmationId: z.string().max(200).optional(),
      secondConfirmationId: z.string().max(200).optional(),
      dishId: z.string().max(40).optional(),
      quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY).optional(),
    })
    .optional(),
});
