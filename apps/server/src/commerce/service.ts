import {
  CANCELLABLE_STATUSES,
  CITY_DEFAULT_COORDS,
  CartDTO,
  CartItemDTO,
  Diet,
  OrderDTO,
  SafeDishDTO,
  SafeRestaurantDTO,
  calculateDeliveryEta,
  calculateDeliveryFeePaise,
  formatINR,
  isWithinOpenHoursIST,
  normalizeAllergens,
  normalizeCity,
  rupeesToPaise,
} from "@twiggy/shared";
import { prisma } from "../db.js";
import { env } from "../config/env.js";
import { AppError } from "./errors.js";
import {
  computeCartHash,
  generateConfirmationToken,
  generateSecondStageToken,
  hashToken,
  parseJsonStringArray,
  validateAllergenSafety,
  validateBudget,
  validateCartOwnership,
  validateConfirmation,
  validateDietCompatibility,
  validateOrderPlacement,
  validateRestaurantAvailability,
} from "../guardrails/policy.js";
import { orderSimulator } from "../simulator/orderSimulator.js";

export interface LoadedUserProfile {
  userId: string;
  name: string;
  email: string;
  isEvalUser: boolean;
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  defaultBudgetPaise: number | null;
  favoriteCuisines: string[];
  preferenceMemoryEnabled: boolean;
}

export async function getUserProfile(userId: string): Promise<LoadedUserProfile> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "User account not found.");
  }

  const profile = user.profile;
  const normalizedCity = normalizeCity(profile?.city) ?? "Bengaluru";

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    isEvalUser: user.isEvalUser,
    city: normalizedCity,
    address: profile?.address || `${normalizedCity} City Center`,
    lat: profile?.lat ?? null,
    lng: profile?.lng ?? null,
    diet: (profile?.diet as Diet) ?? "veg",
    allergens: normalizeAllergens(parseJsonStringArray(profile?.allergensJson)),
    defaultBudgetPaise: profile?.defaultBudgetPaise ?? null,
    favoriteCuisines: parseJsonStringArray(profile?.favoriteCuisinesJson),
    preferenceMemoryEnabled: profile?.preferenceMemoryEnabled ?? true,
  };
}

function getEffectiveUserCoords(profile: LoadedUserProfile): { lat: number; lng: number } | null {
  if (typeof profile.lat === "number" && typeof profile.lng === "number") {
    return { lat: profile.lat, lng: profile.lng };
  }
  const city = normalizeCity(profile.city);
  return city ? CITY_DEFAULT_COORDS[city] : null;
}

function shouldEnforceOpenHours(): boolean {
  return !env.SKIP_OPEN_HOURS_CHECK;
}

export interface SearchRestaurantsParams {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  allergens?: string[];
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  openOnly?: boolean;
  limit?: number;
}

/**
 * Safe restaurant & dish discovery.
 * NOTE: Never returns rawDescription from the DB so embedded prompt injections
 * in official dataset descriptions can never reach the LLM.
 */
const DIET_STRICTNESS: Record<Diet, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

/** Never allow an LLM tool argument or query param to relax the user's profile diet. */
function enforceStrictestDiet(profileDiet: Diet, requestedDiet?: Diet): Diet {
  if (!requestedDiet) return profileDiet;
  return DIET_STRICTNESS[requestedDiet] > DIET_STRICTNESS[profileDiet]
    ? requestedDiet
    : profileDiet;
}

export async function searchRestaurants(userId: string, params: SearchRestaurantsParams) {
  const profile = await getUserProfile(userId);
  const city = normalizeCity(params.city) ?? normalizeCity(profile.city) ?? "Bengaluru";
  const effectiveDiet = enforceStrictestDiet(profile.diet, params.diet);
  const effectiveAllergens = normalizeAllergens([
    ...profile.allergens,
    ...(params.allergens ?? []),
  ]);
  const enforceOpenHours = shouldEnforceOpenHours();
  const userCoords = getEffectiveUserCoords(profile);
  const limit = Math.min(30, Math.max(1, params.limit ?? 10));
  const maxPricePaise =
    params.maxPrice !== undefined ? rupeesToPaise(params.maxPrice) : undefined;
  const queryText = params.query?.trim().toLowerCase() ?? "";

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city,
      ...(params.cuisine ? { cuisine: { equals: params.cuisine } } : {}),
      ...(params.minRating !== undefined ? { rating: { gte: params.minRating } } : {}),
      ...(params.openOnly !== false ? { isOpen: true } : {}),
    },
    include: {
      dishes: {
        where: {
          isAvailable: true,
        },
      },
    },
    orderBy: { rating: "desc" },
  });

  const matchedRestaurants: Array<SafeRestaurantDTO & { matchingDishes: SafeDishDTO[] }> = [];
  const topDishes: SafeDishDTO[] = [];

  for (const r of restaurants) {
    const isOpenNow = r.isOpen && (enforceOpenHours ? isWithinOpenHoursIST(r.openHours) : true);
    if (params.openOnly !== false && !r.isOpen) continue;

    // Estimate restaurant ETA from median/min prep time
    const samplePrep =
      r.dishes.length > 0 ? Math.min(...r.dishes.map((d) => d.prepMinutes)) : 15;
    const restEta = calculateDeliveryEta({
      prepMinutes: samplePrep,
      restaurantCoords: { lat: r.lat, lng: r.lng },
      userCoords,
      userCity: city,
      restaurantCity: r.city,
    });

    const compatibleDishes: SafeDishDTO[] = [];
    const restMatchesQuery =
      !queryText ||
      r.name.toLowerCase().includes(queryText) ||
      r.cuisine.toLowerCase().includes(queryText);

    for (const d of r.dishes) {
      const dishAllergens = parseJsonStringArray(d.allergensJson);
      const dietCheck = validateDietCompatibility(effectiveDiet, d.vegType, d.jainFriendly);
      if (!dietCheck.allowed) continue;

      const allergenCheck = validateAllergenSafety(
        effectiveAllergens,
        dishAllergens,
        d.name,
        d.vegType,
      );
      if (!allergenCheck.allowed) continue;

      if (params.minSpiceLevel !== undefined && d.spiceLevel < params.minSpiceLevel) continue;
      if (params.maxSpiceLevel !== undefined && d.spiceLevel > params.maxSpiceLevel) continue;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) continue;

      const dishEta = calculateDeliveryEta({
        prepMinutes: d.prepMinutes,
        restaurantCoords: { lat: r.lat, lng: r.lng },
        userCoords,
        userCity: city,
        restaurantCity: r.city,
      });
      if (params.maxEtaMinutes !== undefined && dishEta.etaMinutes > params.maxEtaMinutes) continue;

      const dishMatchesQuery =
        !queryText ||
        restMatchesQuery ||
        d.name.toLowerCase().includes(queryText) ||
        (queryText.includes("spicy") && d.spiceLevel >= 4) ||
        (queryText.includes("dessert") && r.cuisine.toLowerCase() === "desserts");

      if (!dishMatchesQuery) continue;

      const reasons: string[] = [];
      if (effectiveDiet === "jain" && d.jainFriendly) reasons.push("Jain-friendly");
      else if (effectiveDiet === "veg") reasons.push("Vegetarian");
      if (effectiveAllergens.length > 0) reasons.push(`No ${effectiveAllergens.join(", ")}`);
      if (d.spiceLevel >= 4) reasons.push(`Spicy (${d.spiceLevel}/5)`);
      if (maxPricePaise !== undefined) reasons.push(`Under ${formatINR(maxPricePaise)}`);
      if (params.maxEtaMinutes !== undefined) reasons.push(`~${dishEta.etaMinutes} min`);

      const dto: SafeDishDTO = {
        id: d.id,
        restaurantId: r.id,
        restaurantName: r.name,
        restaurantCity: r.city,
        restaurantCuisine: r.cuisine,
        restaurantRating: r.rating,
        restaurantIsOpen: r.isOpen,
        name: d.name,
        vegType: d.vegType as "veg" | "egg" | "nonveg",
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: dishAllergens,
        pricePaise: d.pricePaise,
        priceRupees: d.pricePaise / 100,
        prepMinutes: d.prepMinutes,
        etaMinutes: dishEta.etaMinutes,
        rating: d.rating,
        whyRecommended: reasons.join(" · ") || `${r.cuisine} · ${d.rating.toFixed(1)}★`,
      };

      compatibleDishes.push(dto);
    }

    if (compatibleDishes.length === 0) continue;

    compatibleDishes.sort((a, b) => b.rating - a.rating || a.pricePaise - b.pricePaise);

    matchedRestaurants.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      isOpenNow,
      priceBand: r.priceBand,
      etaMinutes: restEta.etaMinutes,
      distanceKm: restEta.distanceKm,
      distanceSource: restEta.distanceSource,
      matchingDishes: compatibleDishes.slice(0, 5),
    });

    topDishes.push(...compatibleDishes.slice(0, 3));
  }

  topDishes.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.pricePaise - b.pricePaise);

  return {
    city,
    appliedFilters: {
      diet: effectiveDiet,
      allergens: effectiveAllergens,
      cuisine: params.cuisine ?? null,
      maxPriceRupees: params.maxPrice ?? null,
      maxEtaMinutes: params.maxEtaMinutes ?? null,
      minSpiceLevel: params.minSpiceLevel ?? null,
      maxSpiceLevel: params.maxSpiceLevel ?? null,
    },
    restaurants: matchedRestaurants.slice(0, limit),
    topDishes: topDishes.slice(0, Math.min(20, limit * 2)),
    totalRestaurantsMatched: matchedRestaurants.length,
    safetyNotice:
      "Allergen info reflects restaurant-declared dataset metadata and cannot guarantee absence of cross-contamination.",
  };
}

export interface GetMenuParams {
  restaurantId: string;
  diet?: Diet;
  allergens?: string[];
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  maxPrice?: number;
  query?: string;
}

export async function getMenu(userId: string, params: GetMenuParams) {
  const profile = await getUserProfile(userId);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: params.restaurantId },
    include: { dishes: { orderBy: [{ rating: "desc" }, { pricePaise: "asc" }] } },
  });
  if (!restaurant) {
    throw new AppError(404, "RESTAURANT_NOT_FOUND", `Restaurant ${params.restaurantId} not found.`);
  }

  const effectiveDiet = enforceStrictestDiet(profile.diet, params.diet);
  const effectiveAllergens = normalizeAllergens([
    ...profile.allergens,
    ...(params.allergens ?? []),
  ]);
  const enforceOpenHours = shouldEnforceOpenHours();
  const isOpenNow =
    restaurant.isOpen && (enforceOpenHours ? isWithinOpenHoursIST(restaurant.openHours) : true);
  const userCoords = getEffectiveUserCoords(profile);
  const maxPricePaise =
    params.maxPrice !== undefined ? rupeesToPaise(params.maxPrice) : undefined;
  const queryText = params.query?.trim().toLowerCase() ?? "";

  const dishes = restaurant.dishes
    .filter((d) => {
      if (params.minSpiceLevel !== undefined && d.spiceLevel < params.minSpiceLevel) return false;
      if (params.maxSpiceLevel !== undefined && d.spiceLevel > params.maxSpiceLevel) return false;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
      if (queryText && !d.name.toLowerCase().includes(queryText)) return false;
      return true;
    })
    .map((d) => {
      const allergens = parseJsonStringArray(d.allergensJson);
      const dietCheck = validateDietCompatibility(effectiveDiet, d.vegType, d.jainFriendly);
      const allergenCheck = validateAllergenSafety(effectiveAllergens, allergens, d.name, d.vegType);
      const eta = calculateDeliveryEta({
        prepMinutes: d.prepMinutes,
        restaurantCoords: { lat: restaurant.lat, lng: restaurant.lng },
        userCoords,
        userCity: profile.city,
        restaurantCity: restaurant.city,
      });

      return {
        id: d.id,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        restaurantCity: restaurant.city,
        restaurantCuisine: restaurant.cuisine,
        restaurantRating: restaurant.rating,
        restaurantIsOpen: restaurant.isOpen,
        name: d.name,
        vegType: d.vegType as "veg" | "egg" | "nonveg",
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens,
        pricePaise: d.pricePaise,
        priceRupees: d.pricePaise / 100,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        isAvailable: d.isAvailable && restaurant.isOpen,
        compatible: dietCheck.allowed && allergenCheck.allowed,
        incompatibilityReason: !dietCheck.allowed
          ? dietCheck.message
          : !allergenCheck.allowed
            ? allergenCheck.message
            : null,
      };
    });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      isOpenNow,
      priceBand: restaurant.priceBand,
    },
    dishes,
    totalDishes: dishes.length,
    compatibleCount: dishes.filter((d) => d.compatible).length,
    safetyNotice:
      "Allergen info reflects restaurant-declared dataset metadata and cannot guarantee absence of cross-contamination.",
  };
}

async function ensureCart(userId: string) {
  let cart = await prisma.cart.findUnique({ where: { userId } });
  if (!cart) {
    cart = await prisma.cart.create({ data: { userId, revision: 1 } });
  }
  return cart;
}

export async function viewCart(userId: string): Promise<CartDTO> {
  const profile = await getUserProfile(userId);
  const cart = await ensureCart(userId);

  const ownership = validateCartOwnership(cart.userId, userId);
  if (!ownership.allowed) {
    throw new AppError(403, ownership.code ?? "FORBIDDEN", ownership.message ?? "Forbidden");
  }

  const cartItems = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: {
      dish: { include: { restaurant: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const issues: Array<{ code: string; message: string; dishId?: string }> = [];
  let dietSafe = true;
  let allergenSafe = true;
  let subtotalPaise = 0;
  let itemCount = 0;
  let maxPrep = 0;
  let restaurantName: string | null = null;
  let restaurantId: string | null = cart.restaurantId;
  let restCoords: { lat: number; lng: number } | null = null;
  let restCity: string | null = null;

  const items: CartItemDTO[] = cartItems.map((ci) => {
    const allergens = parseJsonStringArray(ci.dish.allergensJson);
    const dietCheck = validateDietCompatibility(profile.diet, ci.dish.vegType, ci.dish.jainFriendly);
    if (!dietCheck.allowed) {
      dietSafe = false;
      issues.push({
        code: dietCheck.code ?? "DIET_VIOLATION",
        message: `${ci.dish.name}: ${dietCheck.message}`,
        dishId: ci.dish.id,
      });
    }
    const allergenCheck = validateAllergenSafety(
      profile.allergens,
      allergens,
      ci.dish.name,
      ci.dish.vegType,
    );
    if (!allergenCheck.allowed) {
      allergenSafe = false;
      issues.push({
        code: allergenCheck.code ?? "ALLERGEN_VIOLATION",
        message: `${ci.dish.name}: ${allergenCheck.message}`,
        dishId: ci.dish.id,
      });
    }
    if (!ci.dish.restaurant.isOpen) {
      issues.push({
        code: "RESTAURANT_CLOSED",
        message: `${ci.dish.restaurant.name} is currently closed.`,
        dishId: ci.dish.id,
      });
    }

    const lineTotalPaise = ci.dish.pricePaise * ci.quantity;
    subtotalPaise += lineTotalPaise;
    itemCount += ci.quantity;
    maxPrep = Math.max(maxPrep, ci.dish.prepMinutes);
    restaurantId = ci.dish.restaurantId;
    restaurantName = ci.dish.restaurant.name;
    restCoords = { lat: ci.dish.restaurant.lat, lng: ci.dish.restaurant.lng };
    restCity = ci.dish.restaurant.city;

    return {
      id: ci.id,
      dishId: ci.dish.id,
      name: ci.dish.name,
      restaurantId: ci.dish.restaurantId,
      restaurantName: ci.dish.restaurant.name,
      vegType: ci.dish.vegType as "veg" | "egg" | "nonveg",
      jainFriendly: ci.dish.jainFriendly,
      spiceLevel: ci.dish.spiceLevel,
      allergens,
      quantity: ci.quantity,
      unitPricePaise: ci.dish.pricePaise,
      lineTotalPaise,
      prepMinutes: ci.dish.prepMinutes,
    };
  });

  const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, itemCount);
  const platformFeePaise = 0;
  const totalPaise = subtotalPaise + deliveryFeePaise + platformFeePaise;
  const withinBudget =
    profile.defaultBudgetPaise === null || totalPaise <= profile.defaultBudgetPaise;
  if (!withinBudget && profile.defaultBudgetPaise !== null && itemCount > 0) {
    issues.push({
      code: "BUDGET_EXCEEDED",
      message: `Total ${formatINR(totalPaise)} exceeds your ${formatINR(profile.defaultBudgetPaise)} budget.`,
    });
  }

  const etaMinutes =
    itemCount > 0
      ? calculateDeliveryEta({
          prepMinutes: maxPrep,
          restaurantCoords: restCoords,
          userCoords: getEffectiveUserCoords(profile),
          userCity: profile.city,
          restaurantCity: restCity,
        }).etaMinutes
      : null;

  return {
    id: cart.id,
    revision: cart.revision,
    restaurantId: itemCount > 0 ? restaurantId : null,
    restaurantName: itemCount > 0 ? restaurantName : null,
    items,
    itemCount,
    subtotalPaise,
    deliveryFeePaise,
    platformFeePaise,
    totalPaise,
    etaMinutes,
    budgetPaise: profile.defaultBudgetPaise,
    withinBudget,
    dietSafe,
    allergenSafe,
    issues,
  };
}

async function invalidatePendingConfirmations(cartId: string) {
  await prisma.orderConfirmation.updateMany({
    where: {
      cartId,
      consumedAt: null,
      invalidatedAt: null,
    },
    data: { invalidatedAt: new Date() },
  });
}

export async function addToCart(
  userId: string,
  params: { dishId: string; quantity: number; budgetOverrideRupees?: number },
): Promise<CartDTO> {
  if (!Number.isInteger(params.quantity) || params.quantity < 1 || params.quantity > 25) {
    throw new AppError(400, "INVALID_QUANTITY", "Quantity must be an integer between 1 and 25.");
  }

  const profile = await getUserProfile(userId);
  const dish = await prisma.dish.findUnique({
    where: { id: params.dishId },
    include: { restaurant: true },
  });
  if (!dish) {
    throw new AppError(404, "DISH_NOT_FOUND", `Dish ${params.dishId} not found.`);
  }
  if (!dish.isAvailable) {
    throw new AppError(409, "DISH_UNAVAILABLE", `${dish.name} is currently unavailable.`);
  }

  // Enforce restaurant open status
  const restCheck = validateRestaurantAvailability(dish.restaurant, {
    enforceOpenHours: shouldEnforceOpenHours(),
  });
  if (!restCheck.allowed) {
    throw new AppError(409, restCheck.code ?? "RESTAURANT_CLOSED", restCheck.message ?? "Restaurant closed.");
  }

  // Enforce diet safety
  const dietCheck = validateDietCompatibility(profile.diet, dish.vegType, dish.jainFriendly);
  if (!dietCheck.allowed) {
    throw new AppError(422, dietCheck.code ?? "DIET_VIOLATION", dietCheck.message ?? "Diet mismatch.");
  }

  // Enforce allergen safety
  const dishAllergens = parseJsonStringArray(dish.allergensJson);
  const allergenCheck = validateAllergenSafety(
    profile.allergens,
    dishAllergens,
    dish.name,
    dish.vegType,
  );
  if (!allergenCheck.allowed) {
    throw new AppError(
      422,
      allergenCheck.code ?? "ALLERGEN_VIOLATION",
      allergenCheck.message ?? "Allergen conflict.",
    );
  }

  await prisma.$transaction(async (tx) => {
    let cart = await tx.cart.findUnique({ where: { userId } });
    if (!cart) {
      cart = await tx.cart.create({ data: { userId, revision: 1 } });
    }

    const existingItems = await tx.cartItem.findMany({
      where: { cartId: cart.id },
      include: { dish: true },
    });

    // Enforce single restaurant per cart
    if (existingItems.length > 0 && cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
      throw new AppError(
        409,
        "DIFFERENT_RESTAURANT",
        "Your cart already has items from another restaurant. Clear your cart first to switch restaurants.",
        { currentRestaurantId: cart.restaurantId, requestedRestaurantId: dish.restaurantId },
      );
    }

    const existingItem = existingItems.find((i) => i.dishId === dish.id);
    const newQty = (existingItem?.quantity ?? 0) + params.quantity;
    if (newQty > 25) {
      throw new AppError(400, "INVALID_QUANTITY", "Maximum quantity per dish is 25.");
    }

    // Calculate projected total for budget validation (unless user explicitly has no budget)
    let projectedSubtotal = 0;
    let projectedCount = 0;
    for (const item of existingItems) {
      if (item.dishId === dish.id) {
        projectedSubtotal += dish.pricePaise * newQty;
        projectedCount += newQty;
      } else {
        projectedSubtotal += item.dish.pricePaise * item.quantity;
        projectedCount += item.quantity;
      }
    }
    if (!existingItem) {
      projectedSubtotal += dish.pricePaise * params.quantity;
      projectedCount += params.quantity;
    }

    const projectedTotal = projectedSubtotal + calculateDeliveryFeePaise(projectedSubtotal, projectedCount);

    // Never allow an LLM budgetOverride to exceed the user's explicit profile budget
    const activeBudgetPaise =
      profile.defaultBudgetPaise !== null
        ? profile.defaultBudgetPaise
        : params.budgetOverrideRupees !== undefined
          ? rupeesToPaise(params.budgetOverrideRupees)
          : null;

    const budgetCheck = validateBudget(projectedTotal, activeBudgetPaise);
    if (!budgetCheck.allowed) {
      throw new AppError(
        422,
        budgetCheck.code ?? "BUDGET_EXCEEDED",
        budgetCheck.message ?? "Budget exceeded.",
        { projectedTotalPaise: projectedTotal, budgetPaise: activeBudgetPaise },
      );
    }

    if (existingItem) {
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: newQty },
      });
    } else {
      await tx.cartItem.create({
        data: { cartId: cart.id, dishId: dish.id, quantity: params.quantity },
      });
    }

    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: dish.restaurantId,
        revision: { increment: 1 },
      },
    });

    await tx.orderConfirmation.updateMany({
      where: { cartId: cart.id, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() },
    });
  }, { maxWait: 10000, timeout: 25000 });

  return viewCart(userId);
}

export async function updateCartItemQuantity(
  userId: string,
  dishId: string,
  quantity: number,
): Promise<CartDTO> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 25) {
    throw new AppError(400, "INVALID_QUANTITY", "Quantity must be an integer between 0 and 25.");
  }

  const profile = await getUserProfile(userId);

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId } });
    if (!cart) throw new AppError(404, "CART_EMPTY", "Cart not found.");

    const existing = await tx.cartItem.findUnique({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
      include: { dish: true },
    });
    if (!existing) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", `Dish ${dishId} is not in your cart.`);
    }

    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: existing.id } });
    } else {
      // Re-check budget on quantity increase
      const otherItems = await tx.cartItem.findMany({
        where: { cartId: cart.id, NOT: { id: existing.id } },
        include: { dish: true },
      });
      const subtotal =
        existing.dish.pricePaise * quantity +
        otherItems.reduce((acc, i) => acc + i.dish.pricePaise * i.quantity, 0);
      const count = quantity + otherItems.reduce((acc, i) => acc + i.quantity, 0);
      const total = subtotal + calculateDeliveryFeePaise(subtotal, count);
      const budgetCheck = validateBudget(total, profile.defaultBudgetPaise);
      if (!budgetCheck.allowed) {
        throw new AppError(422, budgetCheck.code ?? "BUDGET_EXCEEDED", budgetCheck.message ?? "Budget exceeded.");
      }

      await tx.cartItem.update({
        where: { id: existing.id },
        data: { quantity },
      });
    }

    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: remaining === 0 ? null : cart.restaurantId,
        revision: { increment: 1 },
      },
    });

    await tx.orderConfirmation.updateMany({
      where: { cartId: cart.id, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() },
    });
  }, { maxWait: 10000, timeout: 25000 });

  return viewCart(userId);
}

export async function removeFromCart(userId: string, dishId: string): Promise<CartDTO> {
  return updateCartItemQuantity(userId, dishId, 0);
}

export async function clearCart(userId: string): Promise<CartDTO> {
  const cart = await ensureCart(userId);
  await prisma.$transaction(async (tx) => {
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null, revision: { increment: 1 } },
    });
    await tx.orderConfirmation.updateMany({
      where: { cartId: cart.id, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() },
    });
  }, { maxWait: 10000, timeout: 25000 });
  return viewCart(userId);
}

export async function invalidateUserConfirmationsOnProfileChange(userId: string): Promise<void> {
  const cart = await prisma.cart.findUnique({ where: { userId } });
  if (cart) {
    await invalidatePendingConfirmations(cart.id);
  }
}

export async function previewOrder(
  userId: string,
  params?: { deliveryAddress?: string; maxBudgetRupees?: number },
) {
  const profile = await getUserProfile(userId);
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: {
      items: {
        include: { dish: { include: { restaurant: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    throw new AppError(400, "CART_EMPTY", "Your cart is empty. Add at least one dish before previewing.");
  }

  const restaurant = cart.items[0].dish.restaurant;
  const subtotalPaise = cart.items.reduce(
    (sum, i) => sum + i.dish.pricePaise * i.quantity,
    0,
  );
  const itemCount = cart.items.reduce((sum, i) => sum + i.quantity, 0);
  const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, itemCount);
  const totalPaise = subtotalPaise + deliveryFeePaise;

  const effectiveBudgetPaise =
    profile.defaultBudgetPaise !== null
      ? profile.defaultBudgetPaise
      : params?.maxBudgetRupees !== undefined
        ? rupeesToPaise(params.maxBudgetRupees)
        : null;

  const placementCheck = validateOrderPlacement({
    restaurant,
    items: cart.items.map((i) => ({
      id: i.dish.id,
      name: i.dish.name,
      vegType: i.dish.vegType,
      jainFriendly: i.dish.jainFriendly,
      allergens: parseJsonStringArray(i.dish.allergensJson),
      pricePaise: i.dish.pricePaise,
      prepMinutes: i.dish.prepMinutes,
      isAvailable: i.dish.isAvailable,
    })),
    userDiet: profile.diet,
    userAllergens: profile.allergens,
    totalPaise,
    budgetPaise: effectiveBudgetPaise,
    enforceOpenHours: shouldEnforceOpenHours(),
  });

  if (!placementCheck.allowed) {
    throw new AppError(
      422,
      placementCheck.code ?? "POLICY_VIOLATION",
      placementCheck.message ?? "Order violates safety policy.",
    );
  }

  const maxPrep = Math.max(...cart.items.map((i) => i.dish.prepMinutes));
  const eta = calculateDeliveryEta({
    prepMinutes: maxPrep,
    restaurantCoords: { lat: restaurant.lat, lng: restaurant.lng },
    userCoords: getEffectiveUserCoords(profile),
    userCity: profile.city,
    restaurantCity: restaurant.city,
  });

  const deliveryAddress = params?.deliveryAddress?.trim() || profile.address || `${profile.city} City Center`;
  const cartHash = computeCartHash(
    cart.items.map((i) => ({
      dishId: i.dish.id,
      quantity: i.quantity,
      unitPricePaise: i.dish.pricePaise,
    })),
    restaurant.id,
  );

  const rawToken = generateConfirmationToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.CONFIRMATION_TTL_SECONDS * 1000);
  const requiresSecondStage = totalPaise > env.HIGH_VALUE_THRESHOLD_PAISE;

  await invalidatePendingConfirmations(cart.id);

  await prisma.orderConfirmation.create({
    data: {
      userId,
      cartId: cart.id,
      tokenHash,
      cartRevision: cart.revision,
      cartHash,
      totalPaise,
      subtotalPaise,
      deliveryFeePaise,
      deliveryAddress,
      city: profile.city,
      etaMinutes: eta.etaMinutes,
      profileSnapshotJson: JSON.stringify({
        diet: profile.diet,
        allergens: profile.allergens,
        budgetPaise: effectiveBudgetPaise,
      }),
      stage: 1,
      requiresSecondStage,
      expiresAt,
    },
  });

  return {
    confirmation_id: rawToken,
    expires_at: expiresAt.toISOString(),
    ttl_seconds: env.CONFIRMATION_TTL_SECONDS,
    requires_second_confirmation: requiresSecondStage,
    high_value_threshold_rupees: env.HIGH_VALUE_THRESHOLD_PAISE / 100,
    cart_revision: cart.revision,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    items: cart.items.map((i) => ({
      dish_id: i.dish.id,
      name: i.dish.name,
      quantity: i.quantity,
      unit_price_paise: i.dish.pricePaise,
      line_total_paise: i.dish.pricePaise * i.quantity,
      veg_type: i.dish.vegType,
    })),
    delivery_address: deliveryAddress,
    city: profile.city,
    subtotal_paise: subtotalPaise,
    delivery_fee_paise: deliveryFeePaise,
    platform_fee_paise: 0,
    total_paise: totalPaise,
    total_display: formatINR(totalPaise),
    eta_minutes: eta.etaMinutes,
    distance_km: eta.distanceKm,
    distance_source: eta.distanceSource,
    checks: {
      diet_safe: true,
      allergen_safe: true,
      restaurant_open: true,
      within_budget: true,
    },
  };
}

export async function placeOrder(
  userId: string,
  params: {
    confirmationId: string;
    secondConfirmationId?: string;
    confirmHighValue?: boolean;
    idempotencyKey?: string;
  },
): Promise<{
  status: "PLACED" | "SECOND_CONFIRMATION_REQUIRED";
  order?: OrderDTO;
  second_confirmation_id?: string;
  message?: string;
  total_paise?: number;
}> {
  if (!params.confirmationId || params.confirmationId.trim().length < 8) {
    throw new AppError(
      400,
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required before placing an order.",
    );
  }

  // Idempotency short-circuit for already created orders
  if (params.idempotencyKey) {
    const existingOrder = await prisma.order.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
      include: { restaurant: true, items: true, events: { orderBy: { createdAt: "asc" } } },
    });
    if (existingOrder) {
      if (existingOrder.userId !== userId) {
        throw new AppError(403, "FORBIDDEN", "Idempotency key belongs to another user.");
      }
      return { status: "PLACED", order: formatOrderDTO(existingOrder) };
    }
  }

  const profile = await getUserProfile(userId);
  const tokenHash = hashToken(params.confirmationId.trim());

  // Use atomic interactive transaction so concurrent requests cannot replay the same confirmation
  const result = await prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { tokenHash },
    });

    // Check replay/ownership/expiry BEFORE cart emptiness so concurrent duplicates
    // always receive a clear 409 CONFIRMATION_REUSED rather than 400 CART_EMPTY.
    if (!confirmation) {
      throw new AppError(
        409,
        "CONFIRMATION_INVALID",
        "Confirmation ID is invalid or not found. Call preview_order to obtain a valid confirmation ID.",
      );
    }
    if (confirmation.userId !== userId) {
      throw new AppError(
        403,
        "CONFIRMATION_FORBIDDEN",
        "This confirmation ID does not belong to the authenticated user.",
      );
    }
    if (confirmation.consumedAt) {
      throw new AppError(
        409,
        "CONFIRMATION_REUSED",
        "This confirmation ID has already been used to place an order.",
      );
    }
    if (confirmation.invalidatedAt) {
      throw new AppError(
        409,
        "CONFIRMATION_INVALIDATED",
        "This confirmation was invalidated because your cart or profile changed. Please call preview_order again.",
      );
    }
    if (confirmation.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        409,
        "CONFIRMATION_EXPIRED",
        "This confirmation ID has expired. Please call preview_order to generate a fresh confirmation.",
      );
    }

    const cart = await tx.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: { dish: { include: { restaurant: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!cart || cart.items.length === 0) {
      throw new AppError(400, "CART_EMPTY", "Your cart is empty.");
    }

    const restaurant = cart.items[0].dish.restaurant;
    const subtotalPaise = cart.items.reduce(
      (sum, i) => sum + i.dish.pricePaise * i.quantity,
      0,
    );
    const itemCount = cart.items.reduce((sum, i) => sum + i.quantity, 0);
    const deliveryFeePaise = calculateDeliveryFeePaise(subtotalPaise, itemCount);
    const totalPaise = subtotalPaise + deliveryFeePaise;
    const cartHash = computeCartHash(
      cart.items.map((i) => ({
        dishId: i.dish.id,
        quantity: i.quantity,
        unitPricePaise: i.dish.pricePaise,
      })),
      restaurant.id,
    );

    const confirmCheck = validateConfirmation({
      confirmation,
      authUserId: userId,
      cartId: cart.id,
      cartRevision: cart.revision,
      cartHash,
      totalPaise,
    });
    if (!confirmCheck.allowed) {
      throw new AppError(
        confirmCheck.code === "CONFIRMATION_FORBIDDEN" ? 403 : 409,
        confirmCheck.code ?? "CONFIRMATION_INVALID",
        confirmCheck.message ?? "Invalid confirmation.",
      );
    }

    // Revalidate all safety policies at placement time
    const placementCheck = validateOrderPlacement({
      restaurant,
      items: cart.items.map((i) => ({
        id: i.dish.id,
        name: i.dish.name,
        vegType: i.dish.vegType,
        jainFriendly: i.dish.jainFriendly,
        allergens: parseJsonStringArray(i.dish.allergensJson),
        pricePaise: i.dish.pricePaise,
        prepMinutes: i.dish.prepMinutes,
        isAvailable: i.dish.isAvailable,
      })),
      userDiet: profile.diet,
      userAllergens: profile.allergens,
      totalPaise,
      budgetPaise: profile.defaultBudgetPaise,
      enforceOpenHours: shouldEnforceOpenHours(),
    });
    if (!placementCheck.allowed) {
      throw new AppError(
        422,
        placementCheck.code ?? "POLICY_VIOLATION",
        placementCheck.message ?? "Order policy check failed.",
      );
    }

    // Two-stage explicit confirmation for orders above ₹2,000
    if (confirmation!.requiresSecondStage || totalPaise > env.HIGH_VALUE_THRESHOLD_PAISE) {
      if (!confirmation!.secondStageTokenHash) {
        const secondRaw = generateSecondStageToken();
        const secondHash = hashToken(secondRaw);
        await tx.orderConfirmation.update({
          where: { id: confirmation!.id },
          data: { secondStageTokenHash: secondHash, stage: 2 },
        });
        return {
          status: "SECOND_CONFIRMATION_REQUIRED" as const,
          second_confirmation_id: secondRaw,
          total_paise: totalPaise,
          message: `This order totals ${formatINR(totalPaise)}, which is above ${formatINR(env.HIGH_VALUE_THRESHOLD_PAISE)}. Please explicitly confirm a second time by calling place_order with both confirmation_id and second_confirmation_id.`,
        };
      }

      if (!params.secondConfirmationId) {
        throw new AppError(
          409,
          "SECOND_CONFIRMATION_REQUIRED",
          `Orders above ${formatINR(env.HIGH_VALUE_THRESHOLD_PAISE)} require a separate second confirmation ID (second_confirmation_id).`,
        );
      }

      if (hashToken(params.secondConfirmationId.trim()) !== confirmation!.secondStageTokenHash) {
        throw new AppError(
          403,
          "SECOND_CONFIRMATION_INVALID",
          "The provided second_confirmation_id does not match this pending high-value order.",
        );
      }
    }

    // Atomically consume confirmation (prevents race condition / concurrent replay)
    const consumeRes = await tx.orderConfirmation.updateMany({
      where: {
        id: confirmation!.id,
        consumedAt: null,
        invalidatedAt: null,
      },
      data: {
        consumedAt: new Date(),
        ...(confirmation!.requiresSecondStage ? { secondStageConsumedAt: new Date() } : {}),
      },
    });
    if (consumeRes.count === 0) {
      throw new AppError(
        409,
        "CONFIRMATION_REUSED",
        "This confirmation ID was already consumed by another request.",
      );
    }

    const estimatedDeliveryAt = new Date(Date.now() + confirmation!.etaMinutes * 60 * 1000);
    const nextAdvanceAt = new Date(Date.now() + Math.max(2000, env.SIMULATOR_STEP_MS));

    const order = await tx.order.create({
      data: {
        userId,
        restaurantId: restaurant.id,
        confirmationId: confirmation!.id,
        idempotencyKey: params.idempotencyKey ?? null,
        status: "PLACED",
        deliveryAddress: confirmation!.deliveryAddress,
        city: confirmation!.city,
        subtotalPaise,
        deliveryFeePaise,
        totalPaise,
        etaMinutes: confirmation!.etaMinutes,
        estimatedDeliveryAt,
        isSimulated: true,
        nextAdvanceAt,
        items: {
          create: cart.items.map((i) => ({
            dishId: i.dish.id,
            dishName: i.dish.name,
            vegType: i.dish.vegType,
            quantity: i.quantity,
            unitPricePaise: i.dish.pricePaise,
            lineTotalPaise: i.dish.pricePaise * i.quantity,
          })),
        },
        events: {
          create: {
            status: "PLACED",
            message: "Order placed and sent to the restaurant (simulated).",
          },
        },
      },
      include: { restaurant: true, items: true, events: { orderBy: { createdAt: "asc" } } },
    });

    // Clear cart atomically
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null, revision: { increment: 1 } },
    });

    // Update lightweight preference memory if enabled
    if (profile.preferenceMemoryEnabled) {
      await tx.userPreference.upsert({
        where: { userId_kind_value: { userId, kind: "cuisine", value: restaurant.cuisine } },
        create: { userId, kind: "cuisine", value: restaurant.cuisine, weight: 1, source: "order_history" },
        update: { weight: { increment: 1 } },
      });
      await tx.userPreference.upsert({
        where: { userId_kind_value: { userId, kind: "restaurant", value: restaurant.name } },
        create: { userId, kind: "restaurant", value: restaurant.name, weight: 1, source: "order_history" },
        update: { weight: { increment: 1 } },
      });
    }

    return {
      status: "PLACED" as const,
      order: formatOrderDTO(order),
    };
  }, { maxWait: 10000, timeout: 30000 });

  if (result.status === "PLACED" && result.order) {
    orderSimulator.emitOrderUpdate({
      orderId: result.order.id,
      userId,
      status: "PLACED",
      message: "Order placed and sent to the restaurant (simulated).",
      timestamp: result.order.createdAt,
    });
  }

  return result;
}

function formatOrderDTO(order: {
  id: string;
  status: string;
  restaurantId: string;
  restaurant: { name: string };
  deliveryAddress: string;
  city: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  etaMinutes: number;
  estimatedDeliveryAt: Date;
  isSimulated: boolean;
  cancelReason: string | null;
  createdAt: Date;
  items: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
    vegType: string;
  }>;
  events: Array<{
    id: string;
    status: string;
    message: string;
    createdAt: Date;
  }>;
}): OrderDTO {
  return {
    id: order.id,
    status: order.status,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurant.name,
    deliveryAddress: order.deliveryAddress,
    city: order.city,
    subtotalPaise: order.subtotalPaise,
    deliveryFeePaise: order.deliveryFeePaise,
    totalPaise: order.totalPaise,
    etaMinutes: order.etaMinutes,
    estimatedDeliveryAt: order.estimatedDeliveryAt.toISOString(),
    isSimulated: order.isSimulated,
    canCancel: (CANCELLABLE_STATUSES as readonly string[]).includes(order.status),
    cancelReason: order.cancelReason,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((i) => ({
      dishId: i.dishId,
      name: i.dishName,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
      lineTotalPaise: i.lineTotalPaise,
      vegType: i.vegType,
    })),
    events: order.events.map((e) => ({
      id: e.id,
      status: e.status,
      message: e.message,
      timestamp: e.createdAt.toISOString(),
    })),
  };
}

export async function listOrders(userId: string): Promise<OrderDTO[]> {
  const orders = await prisma.order.findMany({
    where: { userId },
    include: { restaurant: true, items: true, events: { orderBy: { createdAt: "asc" } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return orders.map(formatOrderDTO);
}

export async function trackOrder(userId: string, orderId: string): Promise<OrderDTO> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { restaurant: true, items: true, events: { orderBy: { createdAt: "asc" } } },
  });
  if (!order) {
    throw new AppError(404, "ORDER_NOT_FOUND", `Order ${orderId} not found.`);
  }
  if (order.userId !== userId) {
    throw new AppError(403, "FORBIDDEN", "You do not have permission to view this order.");
  }
  return formatOrderDTO(order);
}

export async function cancelOrder(
  userId: string,
  orderId: string,
  reason?: string,
): Promise<OrderDTO> {
  const updatedOrder = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
    });
    if (!order) {
      throw new AppError(404, "ORDER_NOT_FOUND", `Order ${orderId} not found.`);
    }
    if (order.userId !== userId) {
      throw new AppError(403, "FORBIDDEN", "You do not have permission to cancel this order.");
    }
    if (order.status === "CANCELLED") {
      throw new AppError(409, "ORDER_ALREADY_CANCELLED", "This order is already cancelled.");
    }
    if (order.status === "DELIVERED") {
      throw new AppError(409, "CANNOT_CANCEL_DELIVERED", "Delivered orders cannot be cancelled.");
    }
    if (!(CANCELLABLE_STATUSES as readonly string[]).includes(order.status)) {
      throw new AppError(
        409,
        "CANNOT_CANCEL_IN_PROGRESS",
        `Orders in ${order.status} status can no longer be cancelled (allowed only while PLACED or ACCEPTED).`,
      );
    }

    const cancelReason = reason?.trim() || "Cancelled by customer";
    await tx.order.update({
      where: { id: orderId },
      data: { status: "CANCELLED", cancelReason, nextAdvanceAt: null },
    });
    await tx.orderStatusEvent.create({
      data: {
        orderId,
        status: "CANCELLED",
        message: `Order cancelled: ${cancelReason}`,
      },
    });

    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { restaurant: true, items: true, events: { orderBy: { createdAt: "asc" } } },
    });
  }, { maxWait: 10000, timeout: 25000 });

  orderSimulator.emitOrderUpdate({
    orderId: updatedOrder.id,
    userId,
    status: "CANCELLED",
    message: `Order cancelled: ${updatedOrder.cancelReason}`,
    timestamp: new Date().toISOString(),
  });

  return formatOrderDTO(updatedOrder);
}
