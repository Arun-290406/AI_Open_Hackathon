import crypto from "node:crypto";
import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  DIET_VALUES,
  MAX_ITEM_QUANTITY,
} from "@twiggy/shared";
import { authenticateTokenString, extractBearerToken } from "../auth/middleware.js";
import { AppError } from "../commerce/errors.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  placeOrder,
  previewOrder,
  removeFromCart,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "../commerce/service.js";

function toToolSuccess(payload: Record<string, unknown>, summary?: string) {
  return {
    content: [
      {
        type: "text" as const,
        text: summary ? `${summary}\n\n${JSON.stringify(payload, null, 2)}` : JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function toToolError(err: unknown) {
  if (err instanceof AppError) {
    const payload = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    };
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool execution error.";
  const payload = { error: { code: "INTERNAL_ERROR", message } };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

/**
 * Creates a fresh MCP Server instance bound strictly to one authenticated userId.
 * Raw prompt-injected restaurant descriptions are never exposed by any tool.
 */
export function createUserBoundMcpServer(userId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search open restaurants and matching dishes filtered by city, cuisine, diet, allergens, spice level, max price (INR), rating, and delivery ETA. Always respects the authenticated user's profile dietary and allergen safety rules.",
    {
      query: z.string().max(200).optional().describe("Keyword matching dish, cuisine, or restaurant name"),
      city: z.string().max(80).optional().describe("City name (defaults to user profile city)"),
      cuisine: z.string().max(80).optional().describe("Cuisine filter (e.g. South Indian, Chinese, Biryani, North Indian, Street Food, Healthy, Desserts, Seafood)"),
      diet: z.enum(DIET_VALUES).optional().describe("Dietary restriction override (veg, jain, eggetarian, nonveg)"),
      allergens: z.array(z.string().max(40)).max(20).optional().describe("Additional allergens to exclude"),
      minSpiceLevel: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0=non-spicy, 5=very spicy)"),
      maxSpiceLevel: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
      maxPrice: z.number().int().min(1).max(100000).optional().describe("Maximum dish price in INR"),
      minRating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
      maxEtaMinutes: z.number().int().min(5).max(180).optional().describe("Maximum delivery ETA in minutes"),
      openOnly: z.boolean().optional().describe("Only include open restaurants (default true)"),
      limit: z.number().int().min(1).max(30).optional().describe("Max number of restaurants to return"),
    },
    async (args) => {
      try {
        const result = await searchRestaurants(userId, args);
        return toToolSuccess(
          result as unknown as Record<string, unknown>,
          `Found ${result.totalRestaurantsMatched} open restaurant(s) matching your criteria in ${result.city}.`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Retrieve the full menu for a specific restaurant ID (e.g. R001) with dietary classification, allergens, price, prep time, availability, and compatibility flags for the authenticated user.",
    {
      restaurant_id: z.string().min(1).max(40).describe("Restaurant ID, e.g. R001"),
      diet: z.enum(DIET_VALUES).optional(),
      allergens: z.array(z.string().max(40)).max(20).optional(),
      minSpiceLevel: z.number().int().min(0).max(5).optional(),
      maxSpiceLevel: z.number().int().min(0).max(5).optional(),
      maxPrice: z.number().int().min(1).max(100000).optional(),
      query: z.string().max(120).optional(),
    },
    async (args) => {
      try {
        const result = await getMenu(userId, {
          restaurantId: args.restaurant_id,
          diet: args.diet,
          allergens: args.allergens,
          minSpiceLevel: args.minSpiceLevel,
          maxSpiceLevel: args.maxSpiceLevel,
          maxPrice: args.maxPrice,
          query: args.query,
        });
        return toToolSuccess(
          result as unknown as Record<string, unknown>,
          `Menu for ${result.restaurant.name} (${result.compatibleCount}/${result.totalDishes} compatible dishes).`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish (e.g. D0001) and quantity to the authenticated user's cart. Backend strictly enforces restaurant open status, diet compatibility, allergen safety, and budget.",
    {
      dish_id: z.string().min(1).max(40).describe("Dish ID, e.g. D0001"),
      quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY).default(1).describe("Quantity to add (1-25)"),
    },
    async (args) => {
      try {
        const cart = await addToCart(userId, {
          dishId: args.dish_id,
          quantity: args.quantity,
        });
        return toToolSuccess(
          cart as unknown as Record<string, unknown>,
          `Added ${args.quantity} item(s). Cart now has ${cart.itemCount} item(s), total ₹${(cart.totalPaise / 100).toFixed(0)}.`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "View the authenticated user's current cart, items, quantities, subtotal, delivery fee, total payable amount, ETA, safety status, and cart revision.",
    {},
    async () => {
      try {
        const cart = await viewCart(userId);
        return toToolSuccess(
          cart as unknown as Record<string, unknown>,
          cart.itemCount === 0
            ? "Your cart is empty."
            : `Cart has ${cart.itemCount} item(s) from ${cart.restaurantName}, total ₹${(cart.totalPaise / 100).toFixed(0)}.`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Revalidate the entire cart and user profile, compute the final price breakdown and ETA, and generate a short-lived cryptographically random confirmation_id required by place_order.",
    {
      delivery_address: z.string().min(3).max(300).optional().describe("Optional delivery address override"),
      max_budget: z.number().int().min(50).max(100000).optional().describe("Optional budget cap in INR if profile has none"),
    },
    async (args) => {
      try {
        const preview = await previewOrder(userId, {
          deliveryAddress: args.delivery_address,
          maxBudgetRupees: args.max_budget,
        });
        return toToolSuccess(
          preview as unknown as Record<string, unknown>,
          `Order preview ready. Total ${preview.total_display}. Confirmation ID expires in ${preview.ttl_seconds}s.${preview.requires_second_confirmation ? " Note: Above ₹2,000, requires a second confirmation stage." : ""}`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Place an order using a valid, unexpired, unused confirmation_id from preview_order. For orders above ₹2,000, the first call returns SECOND_CONFIRMATION_REQUIRED with a second_confirmation_id that must be explicitly confirmed and sent on a second call.",
    {
      confirmation_id: z.string().min(8).max(200).describe("Confirmation ID returned by preview_order"),
      second_confirmation_id: z
        .string()
        .min(8)
        .max(200)
        .optional()
        .describe("Required on the second explicit call for orders above ₹2,000"),
      idempotency_key: z.string().min(4).max(128).optional().describe("Optional idempotency key to prevent duplicates"),
    },
    async (args) => {
      try {
        const res = await placeOrder(userId, {
          confirmationId: args.confirmation_id,
          secondConfirmationId: args.second_confirmation_id,
          idempotencyKey: args.idempotency_key,
        });
        if (res.status === "SECOND_CONFIRMATION_REQUIRED") {
          return toToolSuccess(
            res as unknown as Record<string, unknown>,
            res.message ?? "Second explicit confirmation required for orders above ₹2,000.",
          );
        }
        return toToolSuccess(
          res as unknown as Record<string, unknown>,
          `Order ${res.order?.id} placed successfully (simulated delivery).`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Track an order owned by the authenticated user, returning current status, timeline events, and estimated delivery time.",
    {
      order_id: z.string().min(1).max(80).describe("Order ID to track"),
    },
    async (args) => {
      try {
        const order = await trackOrder(userId, args.order_id);
        return toToolSuccess(
          order as unknown as Record<string, unknown>,
          `Order ${order.id} status: ${order.status} (ETA ${order.etaMinutes} min, simulated).`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel an order owned by the authenticated user if eligible (PLACED or ACCEPTED status only). Delivered orders cannot be cancelled.",
    {
      order_id: z.string().min(1).max(80).describe("Order ID to cancel"),
      reason: z.string().max(250).optional().describe("Optional cancellation reason"),
    },
    async (args) => {
      try {
        const order = await cancelOrder(userId, args.order_id, args.reason);
        return toToolSuccess(
          order as unknown as Record<string, unknown>,
          `Order ${order.id} has been cancelled.`,
        );
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  // Bonus helper tools for smooth multi-turn ordering
  server.tool(
    "update_cart_item",
    "Update quantity of a dish already in the user's cart (0 removes it). Enforces budget validation.",
    {
      dish_id: z.string().min(1).max(40),
      quantity: z.number().int().min(0).max(MAX_ITEM_QUANTITY),
    },
    async (args) => {
      try {
        const cart = await updateCartItemQuantity(userId, args.dish_id, args.quantity);
        return toToolSuccess(cart as unknown as Record<string, unknown>, `Updated cart item ${args.dish_id} to quantity ${args.quantity}.`);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "remove_from_cart",
    "Remove a dish from the authenticated user's cart.",
    {
      dish_id: z.string().min(1).max(40),
    },
    async (args) => {
      try {
        const cart = await removeFromCart(userId, args.dish_id);
        return toToolSuccess(cart as unknown as Record<string, unknown>, `Removed ${args.dish_id} from cart.`);
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  server.tool(
    "clear_cart",
    "Remove all items from the authenticated user's cart.",
    {},
    async () => {
      try {
        const cart = await clearCart(userId);
        return toToolSuccess(cart as unknown as Record<string, unknown>, "Cart cleared.");
      } catch (err) {
        return toToolError(err);
      }
    },
  );

  return server;
}

interface SessionEntry {
  userId: string;
  transport: StreamableHTTPServerTransport;
  server: McpServer;
}

const sessions = new Map<string, SessionEntry>();

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  const authUser = await authenticateTokenString(token);
  if (!authUser) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: valid Authorization Bearer token required." },
      id: null,
    });
    return;
  }

  const sessionId = req.headers["mcp-session-id"] as string | undefined;

  if (req.method === "POST") {
    if (sessionId && sessions.has(sessionId)) {
      const entry = sessions.get(sessionId)!;
      // Strict per-user session binding: never allow User B to hijack User A's MCP session
      if (entry.userId !== authUser.userId) {
        res.status(403).json({
          jsonrpc: "2.0",
          error: { code: -32003, message: "Forbidden: MCP session belongs to another user." },
          id: null,
        });
        return;
      }
      await entry.transport.handleRequest(req, res, req.body);
      return;
    }

    if (!sessionId && isInitializeRequest(req.body)) {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => crypto.randomUUID(),
        onsessioninitialized: (sid) => {
          sessions.set(sid, { userId: authUser.userId, transport, server });
        },
      });
      const server = createUserBoundMcpServer(authUser.userId);
      transport.onclose = () => {
        if (transport.sessionId) {
          sessions.delete(transport.sessionId);
        }
      };
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      return;
    }

    // Stateless fallback for clients sending tool requests directly without initializing a session
    if (!sessionId && req.body && typeof req.body === "object") {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      const server = createUserBoundMcpServer(authUser.userId);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on("close", () => {
        void transport.close();
        void server.close();
      });
      return;
    }

    res.status(400).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Bad Request: invalid or expired mcp-session-id." },
      id: null,
    });
    return;
  }

  if (req.method === "GET") {
    if (!sessionId || !sessions.has(sessionId)) {
      res.status(400).send("Invalid or missing mcp-session-id header.");
      return;
    }
    const entry = sessions.get(sessionId)!;
    if (entry.userId !== authUser.userId) {
      res.status(403).send("Forbidden: MCP session belongs to another user.");
      return;
    }
    await entry.transport.handleRequest(req, res);
    return;
  }

  if (req.method === "DELETE") {
    if (sessionId && sessions.has(sessionId)) {
      const entry = sessions.get(sessionId)!;
      if (entry.userId !== authUser.userId) {
        res.status(403).send("Forbidden: MCP session belongs to another user.");
        return;
      }
      await entry.transport.handleRequest(req, res);
      sessions.delete(sessionId);
      return;
    }
    res.status(204).end();
    return;
  }

  res.status(405).send("Method Not Allowed");
}
