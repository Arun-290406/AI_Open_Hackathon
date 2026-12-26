import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router, type Response, type Router as ExpressRouter } from "express";
import bcrypt from "bcryptjs";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  chatRequestSchema,
  evalTokenSchema,
  loginSchema,
  normalizeAllergens,
  normalizeCity,
  previewOrderInputSchema,
  placeOrderInputSchema,
  registerSchema,
  rupeesToPaise,
  searchRestaurantsInputSchema,
  updateCartItemInputSchema,
  updateProfileSchema,
} from "@twiggy/shared";
import { prisma } from "../db.js";
import { env } from "../config/env.js";
import { signUserToken } from "../auth/jwt.js";
import { AuthenticatedRequest, requireAuth } from "../auth/middleware.js";
import { AppError } from "../commerce/errors.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserProfile,
  invalidateUserConfirmationsOnProfileChange,
  listOrders,
  placeOrder,
  previewOrder,
  removeFromCart,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "../commerce/service.js";
import { orderSimulator } from "../simulator/orderSimulator.js";
import { runGenieTurn } from "../agent/genieAgent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const apiRouter: ExpressRouter = Router();

function sendError(res: Response, err: unknown) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  console.error("[api] error:", err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message } });
}

// Health check
apiRouter.get("/health", async (_req, res) => {
  try {
    const [restaurantCount, dishCount] = await Promise.all([
      prisma.restaurant.count(),
      prisma.dish.count(),
    ]);
    res.json({
      status: "ok",
      service: "twiggy-genie-server",
      mcpEndpoint: `${env.PUBLIC_SERVER_URL}/mcp`,
      restaurants: restaurantCount,
      dishes: dishCount,
      llmConfigured: Boolean(env.GEMINI_API_KEY || env.GROQ_API_KEY),
      llmProvider: env.GEMINI_API_KEY || env.GROQ_API_KEY ? env.LLM_PROVIDER : "local-deterministic-router",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Official Hackathon Evaluation Token Endpoint: POST /api/eval/token
// Creates a fresh isolated evaluation user and returns a working bearer token.
// -----------------------------------------------------------------------------
apiRouter.post("/eval/token", async (req, res) => {
  try {
    const parsed = evalTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid eval token payload.",
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const { diet, allergens, city, budget } = parsed.data;
    const normalizedCity = normalizeCity(city) ?? "Bengaluru";
    const normalizedAllergens = normalizeAllergens(allergens);
    const evalSuffix = crypto.randomBytes(6).toString("hex");
    const email = `eval_${evalSuffix}@twiggy-eval.local`;
    const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 8);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name: `Eval User ${evalSuffix.slice(0, 4)}`,
        isEvalUser: true,
        profile: {
          create: {
            city: normalizedCity,
            address: `${normalizedCity} Evaluation Hub`,
            diet,
            allergensJson: JSON.stringify(normalizedAllergens),
            defaultBudgetPaise: budget !== undefined ? rupeesToPaise(budget) : null,
            favoriteCuisinesJson: "[]",
          },
        },
        cart: { create: { revision: 1 } },
      },
    });

    const token = signUserToken({ userId: user.id, email: user.email, isEval: true });
    res.status(200).json({ token });
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Authentication
// -----------------------------------------------------------------------------
apiRouter.post("/auth/register", async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid registration input.",
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }
    const data = parsed.data;
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      res.status(409).json({
        error: { code: "EMAIL_EXISTS", message: "An account with this email already exists." },
      });
      return;
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const city = normalizeCity(data.city) ?? "Bengaluru";
    const allergens = normalizeAllergens(data.allergens);

    const user = await prisma.user.create({
      data: {
        email: data.email,
        passwordHash,
        name: data.name,
        profile: {
          create: {
            city,
            address: data.address ?? "",
            diet: data.diet ?? "veg",
            allergensJson: JSON.stringify(allergens),
            defaultBudgetPaise: data.budget !== undefined ? rupeesToPaise(data.budget) : 50000,
            favoriteCuisinesJson: JSON.stringify(data.favoriteCuisines ?? []),
          },
        },
        cart: { create: { revision: 1 } },
      },
    });

    const token = signUserToken({ userId: user.id, email: user.email, isEval: false });
    const profile = await getUserProfile(user.id);
    res.status(201).json({ token, user: profile });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/auth/login", async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid login credentials format." },
      });
      return;
    }
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (!user) {
      res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
      return;
    }
    const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!ok) {
      res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
      return;
    }
    const token = signUserToken({ userId: user.id, email: user.email, isEval: user.isEvalUser });
    const profile = await getUserProfile(user.id);
    res.json({ token, user: profile });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/auth/logout", (_req, res) => {
  res.json({ ok: true });
});

// -----------------------------------------------------------------------------
// User Profile & Preferences (authenticated)
// -----------------------------------------------------------------------------
apiRouter.get("/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const profile = await getUserProfile(req.auth!.userId);
    const preferences = await prisma.userPreference.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { weight: "desc" },
      take: 20,
    });
    res.json({ profile, preferences });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.put("/profile", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid profile update payload.",
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }
    const data = parsed.data;
    const userId = req.auth!.userId;

    if (data.name !== undefined) {
      await prisma.user.update({ where: { id: userId }, data: { name: data.name } });
    }

    const updatePayload: Record<string, unknown> = {};
    if (data.city !== undefined) updatePayload.city = normalizeCity(data.city) ?? data.city;
    if (data.address !== undefined) updatePayload.address = data.address;
    if (data.lat !== undefined) updatePayload.lat = data.lat;
    if (data.lng !== undefined) updatePayload.lng = data.lng;
    if (data.diet !== undefined) updatePayload.diet = data.diet;
    if (data.allergens !== undefined) {
      updatePayload.allergensJson = JSON.stringify(normalizeAllergens(data.allergens));
    }
    if (data.budget !== undefined) {
      updatePayload.defaultBudgetPaise = data.budget === null ? null : rupeesToPaise(data.budget);
    }
    if (data.favoriteCuisines !== undefined) {
      updatePayload.favoriteCuisinesJson = JSON.stringify(data.favoriteCuisines);
    }
    if (data.preferenceMemoryEnabled !== undefined) {
      updatePayload.preferenceMemoryEnabled = data.preferenceMemoryEnabled;
    }

    await prisma.userProfile.upsert({
      where: { userId },
      create: {
        userId,
        city: (updatePayload.city as string) ?? "Bengaluru",
        address: (updatePayload.address as string) ?? "",
        diet: (updatePayload.diet as string) ?? "veg",
        allergensJson: (updatePayload.allergensJson as string) ?? "[]",
        defaultBudgetPaise: (updatePayload.defaultBudgetPaise as number | null) ?? 50000,
        favoriteCuisinesJson: (updatePayload.favoriteCuisinesJson as string) ?? "[]",
        preferenceMemoryEnabled: (updatePayload.preferenceMemoryEnabled as boolean) ?? true,
      },
      update: updatePayload,
    });

    // Safety invariant: profile changes invalidate any pending order confirmations
    if (data.diet !== undefined || data.allergens !== undefined || data.budget !== undefined || data.city !== undefined) {
      await invalidateUserConfirmationsOnProfileChange(userId);
    }

    const profile = await getUserProfile(userId);
    res.json({ profile });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.delete("/profile/preferences", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    await prisma.userPreference.deleteMany({ where: { userId: req.auth!.userId } });
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Restaurant Discovery & Menu
// -----------------------------------------------------------------------------
apiRouter.get("/restaurants", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const q = req.query;
    const input = searchRestaurantsInputSchema.parse({
      query: typeof q.query === "string" ? q.query : undefined,
      city: typeof q.city === "string" ? q.city : undefined,
      cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
      diet: typeof q.diet === "string" ? q.diet : undefined,
      allergens: typeof q.allergens === "string" && q.allergens ? q.allergens.split(",") : undefined,
      minSpiceLevel: q.minSpiceLevel ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel ? Number(q.maxSpiceLevel) : undefined,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      minRating: q.minRating ? Number(q.minRating) : undefined,
      maxEtaMinutes: q.maxEtaMinutes ? Number(q.maxEtaMinutes) : undefined,
      openOnly: q.openOnly !== "false",
      limit: q.limit ? Number(q.limit) : 20,
    });
    const result = await searchRestaurants(req.auth!.userId, input);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/restaurants/search", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = searchRestaurantsInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid search filters." } });
      return;
    }
    const result = await searchRestaurants(req.auth!.userId, parsed.data);
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.get("/restaurants/:restaurantId/menu", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const q = req.query;
    const result = await getMenu(req.auth!.userId, {
      restaurantId: String(req.params.restaurantId),
      diet: typeof q.diet === "string" ? (q.diet as "veg" | "jain" | "eggetarian" | "nonveg") : undefined,
      allergens: typeof q.allergens === "string" && q.allergens ? q.allergens.split(",") : undefined,
      minSpiceLevel: q.minSpiceLevel ? Number(q.minSpiceLevel) : undefined,
      maxSpiceLevel: q.maxSpiceLevel ? Number(q.maxSpiceLevel) : undefined,
      maxPrice: q.maxPrice ? Number(q.maxPrice) : undefined,
      query: typeof q.query === "string" ? q.query : undefined,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Cart Endpoints
// -----------------------------------------------------------------------------
apiRouter.get("/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const cart = await viewCart(req.auth!.userId);
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/cart/items", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = addToCartInputSchema.safeParse({
      dish_id: req.body.dish_id ?? req.body.dishId,
      quantity: req.body.quantity ?? 1,
      budget_override: req.body.budget_override,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid cart item payload." } });
      return;
    }
    const cart = await addToCart(req.auth!.userId, {
      dishId: parsed.data.dish_id,
      quantity: parsed.data.quantity,
      budgetOverrideRupees: parsed.data.budget_override,
    });
    res.status(201).json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.patch("/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = updateCartItemInputSchema.safeParse({
      dish_id: String(req.params.dishId),
      quantity: req.body.quantity,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid quantity." } });
      return;
    }
    const cart = await updateCartItemQuantity(req.auth!.userId, parsed.data.dish_id, parsed.data.quantity);
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.delete("/cart/items/:dishId", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const cart = await removeFromCart(req.auth!.userId, String(req.params.dishId));
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.delete("/cart", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const cart = await clearCart(req.auth!.userId);
    res.json(cart);
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Orders, Confirmation, History & SSE Tracking
// -----------------------------------------------------------------------------
apiRouter.post("/orders/preview", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = previewOrderInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid preview payload." } });
      return;
    }
    const preview = await previewOrder(req.auth!.userId, {
      deliveryAddress: parsed.data.delivery_address,
      maxBudgetRupees: parsed.data.max_budget,
    });
    res.json(preview);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = placeOrderInputSchema.safeParse({
      confirmation_id: req.body.confirmation_id ?? req.body.confirmationId,
      second_confirmation_id: req.body.second_confirmation_id ?? req.body.secondConfirmationId,
      confirm_high_value: req.body.confirm_high_value,
      idempotency_key: req.body.idempotency_key ?? req.body.idempotencyKey,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "CONFIRMATION_REQUIRED",
          message: "A valid confirmation_id from order preview is required.",
        },
      });
      return;
    }
    const outcome = await placeOrder(req.auth!.userId, {
      confirmationId: parsed.data.confirmation_id,
      secondConfirmationId: parsed.data.second_confirmation_id,
      confirmHighValue: parsed.data.confirm_high_value,
      idempotencyKey: parsed.data.idempotency_key,
    });
    if (outcome.status === "SECOND_CONFIRMATION_REQUIRED") {
      res.status(202).json(outcome);
      return;
    }
    res.status(201).json(outcome);
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.get("/orders", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const orders = await listOrders(req.auth!.userId);
    res.json({ orders });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.get("/orders/:orderId", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const order = await trackOrder(req.auth!.userId, String(req.params.orderId));
    res.json({ order });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/orders/:orderId/cancel", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = cancelOrderInputSchema.safeParse({
      order_id: String(req.params.orderId),
      reason: req.body?.reason,
    });
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Invalid cancel request." } });
      return;
    }
    const order = await cancelOrder(req.auth!.userId, parsed.data.order_id, parsed.data.reason);
    res.json({ order });
  } catch (err) {
    sendError(res, err);
  }
});

// SSE live order updates endpoint
apiRouter.get("/orders/:orderId/events", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const orderId = String(req.params.orderId);
    const order = await trackOrder(req.auth!.userId, orderId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    res.write(`event: snapshot\ndata: ${JSON.stringify(order)}\n\n`);

    const onUpdate = (evt: unknown) => {
      res.write(`event: update\ndata: ${JSON.stringify(evt)}\n\n`);
    };

    orderSimulator.on(`order:${orderId}`, onUpdate);

    const keepAlive = setInterval(() => {
      res.write(": ping\n\n");
    }, 15000);

    req.on("close", () => {
      clearInterval(keepAlive);
      orderSimulator.off(`order:${orderId}`, onUpdate);
      res.end();
    });
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Conversations & Genie Agent Chat
// -----------------------------------------------------------------------------
apiRouter.get("/conversations", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const conversations = await prisma.conversation.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, title: true, updatedAt: true, createdAt: true },
    });
    res.json({ conversations });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.get("/conversations/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const conv = await prisma.conversation.findFirst({
      where: { id: String(req.params.id), userId: req.auth!.userId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!conv) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Conversation not found." } });
      return;
    }
    res.json({
      id: conv.id,
      title: conv.title,
      messages: conv.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        metadata: m.metadataJson ? JSON.parse(m.metadataJson) : null,
        createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    sendError(res, err);
  }
});

apiRouter.post("/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid chat request.",
          details: parsed.error.flatten().fieldErrors,
        },
      });
      return;
    }

    const result = await runGenieTurn({
      userId: req.auth!.userId,
      bearerToken: req.auth!.token,
      conversationId: parsed.data.conversationId,
      message: parsed.data.message,
      action: parsed.data.action,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

// -----------------------------------------------------------------------------
// Latest Evaluation Artifacts (read-only engineering dashboard)
// -----------------------------------------------------------------------------
apiRouter.get("/evals/latest", (_req, res) => {
  const resultsPath = path.resolve(__dirname, "../../../../evals/results/latest.json");
  if (!fs.existsSync(resultsPath)) {
    res.json({ available: false, summary: null, results: [] });
    return;
  }
  try {
    const data = JSON.parse(fs.readFileSync(resultsPath, "utf-8"));
    res.json({ available: true, ...data });
  } catch {
    res.json({ available: false, summary: null, results: [] });
  }
});
