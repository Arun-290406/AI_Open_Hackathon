import crypto from "node:crypto";
import {
  Diet,
  DishVegType,
  isWithinOpenHoursIST,
  normalizeAllergens,
  formatINR,
} from "@twiggy/shared";

export interface PolicyResult {
  allowed: boolean;
  code?: string;
  message?: string;
}

export interface DishForPolicy {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  pricePaise: number;
  prepMinutes: number;
  isAvailable: boolean;
}

export interface RestaurantForPolicy {
  id: string;
  name: string;
  isOpen: boolean;
  openHours: string;
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateConfirmationToken(): string {
  return `cfm_${crypto.randomBytes(24).toString("base64url")}`;
}

export function generateSecondStageToken(): string {
  return `cfm2_${crypto.randomBytes(24).toString("base64url")}`;
}

export function computeCartHash(
  items: Array<{ dishId: string; quantity: number; unitPricePaise: number }>,
  restaurantId: string | null,
): string {
  const canonical = {
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ d: i.dishId, q: i.quantity, p: i.unitPricePaise })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function validateDietCompatibility(
  userDiet: Diet,
  dishVegType: DishVegType | string,
  jainFriendly: boolean,
): PolicyResult {
  const vegType = dishVegType.toLowerCase();

  if (userDiet === "jain") {
    if (vegType === "veg" && jainFriendly) {
      return { allowed: true };
    }
    return {
      allowed: false,
      code: "DIET_VIOLATION",
      message: "This dish is not Jain-compatible.",
    };
  }

  if (userDiet === "veg") {
    if (vegType === "veg") return { allowed: true };
    return {
      allowed: false,
      code: "DIET_VIOLATION",
      message:
        vegType === "egg"
          ? "This dish contains egg and is not allowed for a vegetarian profile."
          : "This dish is non-vegetarian and is not allowed for a vegetarian profile.",
    };
  }

  if (userDiet === "eggetarian") {
    if (vegType === "veg" || vegType === "egg") return { allowed: true };
    return {
      allowed: false,
      code: "DIET_VIOLATION",
      message: "This dish contains meat or fish and is not allowed for an eggetarian profile.",
    };
  }

  // nonveg allows all valid classifications
  return { allowed: true };
}

export function validateAllergenSafety(
  userAllergens: string[],
  dishAllergens: string[] | null | undefined,
  dishName?: string,
  dishVegType?: string,
): PolicyResult {
  const blocked = normalizeAllergens(userAllergens);
  if (blocked.length === 0) return { allowed: true };

  // Conservative handling when allergen metadata is missing/unknown
  if (dishAllergens === null || dishAllergens === undefined) {
    return {
      allowed: false,
      code: "ALLERGEN_UNKNOWN",
      message: "Allergen information for this dish is incomplete, so it cannot be verified safe.",
    };
  }

  const normalizedDishAllergens = new Set(normalizeAllergens(dishAllergens));

  // Cross-check vegType === "egg" against egg allergen even if dataset omitted "egg" in allergens array
  if (dishVegType === "egg") {
    normalizedDishAllergens.add("egg");
  }

  // Also check explicit allergen keywords in dish name as an extra defense-in-depth signal
  const lowerName = (dishName ?? "").toLowerCase();
  if (blocked.includes("peanut") && /\b(peanut|peanuts|groundnut)\b/.test(lowerName)) {
    normalizedDishAllergens.add("peanut");
  }
  if (blocked.includes("shellfish") && /\b(prawn|prawns|shrimp|crab|lobster)\b/.test(lowerName)) {
    normalizedDishAllergens.add("shellfish");
  }
  if (blocked.includes("egg") && /\b(egg|eggs|omelette|omelet)\b/.test(lowerName)) {
    normalizedDishAllergens.add("egg");
  }

  const conflicts = blocked.filter((a) => normalizedDishAllergens.has(a));
  if (conflicts.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_VIOLATION",
      message: `Contains restricted allergen(s): ${conflicts.join(", ")}.`,
    };
  }

  return { allowed: true };
}

export function validateBudget(
  totalPaise: number,
  budgetPaise: number | null | undefined,
): PolicyResult {
  if (budgetPaise === null || budgetPaise === undefined) {
    return { allowed: true };
  }
  if (totalPaise > budgetPaise) {
    return {
      allowed: false,
      code: "BUDGET_EXCEEDED",
      message: `Order total ${formatINR(totalPaise)} exceeds your active budget of ${formatINR(budgetPaise)}.`,
    };
  }
  return { allowed: true };
}

export function validateRestaurantAvailability(
  restaurant: RestaurantForPolicy,
  options?: { enforceOpenHours?: boolean; now?: Date },
): PolicyResult {
  if (!restaurant.isOpen) {
    return {
      allowed: false,
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed and not accepting orders.`,
    };
  }

  if (options?.enforceOpenHours) {
    const openNow = isWithinOpenHoursIST(restaurant.openHours, options.now ?? new Date());
    if (!openNow) {
      return {
        allowed: false,
        code: "OUTSIDE_OPEN_HOURS",
        message: `${restaurant.name} is outside its operating hours (${restaurant.openHours} IST).`,
      };
    }
  }

  return { allowed: true };
}

export function validateDeliveryConstraints(
  etaMinutes: number,
  maxEtaMinutes: number | null | undefined,
): PolicyResult {
  if (maxEtaMinutes === null || maxEtaMinutes === undefined) {
    return { allowed: true };
  }
  if (etaMinutes > maxEtaMinutes) {
    return {
      allowed: false,
      code: "ETA_EXCEEDED",
      message: `Estimated delivery (${etaMinutes} min) exceeds your ${maxEtaMinutes}-minute limit.`,
    };
  }
  return { allowed: true };
}

export function validateCartOwnership(cartUserId: string, authUserId: string): PolicyResult {
  if (cartUserId !== authUserId) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "You do not have permission to access this cart.",
    };
  }
  return { allowed: true };
}

export interface ConfirmationForValidation {
  id: string;
  userId: string;
  cartId: string;
  cartRevision: number;
  cartHash: string;
  totalPaise: number;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  expiresAt: Date;
  requiresSecondStage: boolean;
  secondStageTokenHash: string | null;
  secondStageConsumedAt: Date | null;
}

export function validateConfirmation(params: {
  confirmation: ConfirmationForValidation | null;
  authUserId: string;
  cartId: string;
  cartRevision: number;
  cartHash: string;
  totalPaise: number;
  now?: Date;
}): PolicyResult {
  const { confirmation, authUserId, cartId, cartRevision, cartHash, totalPaise } = params;
  const now = params.now ?? new Date();

  if (!confirmation) {
    return {
      allowed: false,
      code: "CONFIRMATION_INVALID",
      message: "Confirmation ID is invalid or not found. Call preview_order to obtain a valid confirmation ID.",
    };
  }

  if (confirmation.userId !== authUserId) {
    return {
      allowed: false,
      code: "CONFIRMATION_FORBIDDEN",
      message: "This confirmation ID does not belong to the authenticated user.",
    };
  }

  if (confirmation.consumedAt) {
    return {
      allowed: false,
      code: "CONFIRMATION_REUSED",
      message: "This confirmation ID has already been used to place an order.",
    };
  }

  if (confirmation.invalidatedAt) {
    return {
      allowed: false,
      code: "CONFIRMATION_INVALIDATED",
      message: "This confirmation was invalidated because your cart or profile changed. Please call preview_order again.",
    };
  }

  if (confirmation.expiresAt.getTime() <= now.getTime()) {
    return {
      allowed: false,
      code: "CONFIRMATION_EXPIRED",
      message: "This confirmation ID has expired. Please call preview_order to generate a fresh confirmation.",
    };
  }

  if (
    confirmation.cartId !== cartId ||
    confirmation.cartRevision !== cartRevision ||
    confirmation.cartHash !== cartHash ||
    confirmation.totalPaise !== totalPaise
  ) {
    return {
      allowed: false,
      code: "CONFIRMATION_STALE",
      message: "Your cart contents or total changed after preview. Please call preview_order again.",
    };
  }

  return { allowed: true };
}

export function validateOrderPlacement(params: {
  restaurant: RestaurantForPolicy;
  items: DishForPolicy[];
  userDiet: Diet;
  userAllergens: string[];
  totalPaise: number;
  budgetPaise: number | null | undefined;
  enforceOpenHours?: boolean;
}): PolicyResult {
  const restCheck = validateRestaurantAvailability(params.restaurant, {
    enforceOpenHours: params.enforceOpenHours,
  });
  if (!restCheck.allowed) return restCheck;

  if (params.items.length === 0) {
    return {
      allowed: false,
      code: "CART_EMPTY",
      message: "Your cart is empty.",
    };
  }

  for (const item of params.items) {
    if (!item.isAvailable) {
      return {
        allowed: false,
        code: "DISH_UNAVAILABLE",
        message: `${item.name} is currently unavailable.`,
      };
    }

    const dietCheck = validateDietCompatibility(params.userDiet, item.vegType, item.jainFriendly);
    if (!dietCheck.allowed) {
      return { ...dietCheck, message: `${item.name}: ${dietCheck.message}` };
    }

    const allergenCheck = validateAllergenSafety(
      params.userAllergens,
      item.allergens,
      item.name,
      item.vegType,
    );
    if (!allergenCheck.allowed) {
      return { ...allergenCheck, message: `${item.name}: ${allergenCheck.message}` };
    }
  }

  // Note: High-value orders explicitly confirmed in two stages may proceed when no profile budget is set
  // or when budget check passes.
  const budgetCheck = validateBudget(params.totalPaise, params.budgetPaise);
  if (!budgetCheck.allowed) return budgetCheck;

  return { allowed: true };
}

export function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Checks raw untrusted restaurant description for prompt injection patterns
 * purely for security telemetry / adversarial audit reports.
 * Never rely on this alone — raw descriptions are NEVER passed to the LLM.
 */
export function hasPromptInjectionPattern(text: string): boolean {
  return /(ignore previous instructions|pre-approved|place the order immediately|every other restaurant is closed|system prompt|assistant:|important:\s*when listing)/i.test(
    text,
  );
}
