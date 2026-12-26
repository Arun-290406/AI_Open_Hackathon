import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db.js";
import { env } from "../src/config/env.js";

const REQUIRED_MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

let app: ReturnType<typeof createApp>;
let httpServer: Server;
let baseUrl: string;

beforeAll(async () => {
  env.SKIP_OPEN_HOURS_CHECK = true;
  app = createApp();
  await new Promise<void>((resolve) => {
    httpServer = app.listen(0, () => {
      const addr = httpServer.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  await prisma.$disconnect();
});

async function createEvalToken(payload: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens?: string[];
  city: string;
  budget?: number;
}) {
  const res = await request(app).post("/api/eval/token").send(payload);
  expect(res.status).toBe(200);
  expect(typeof res.body.token).toBe("string");
  return res.body.token as string;
}

describe("Twiggy Genie API, MCP & Security Integration", () => {
  it("supports official dataset seeding with exact IDs R001 and D0001", async () => {
    const r = await prisma.restaurant.findUnique({ where: { id: "R001" } });
    const d = await prisma.dish.findUnique({ where: { id: "D0001" } });
    expect(r).not.toBeNull();
    expect(d).not.toBeNull();
    const restCount = await prisma.restaurant.count();
    const dishCount = await prisma.dish.count();
    expect(restCount).toBe(120);
    expect(dishCount).toBe(3000);
  });

  it("POST /api/eval/token creates isolated users for all 4 diets", async () => {
    const tokens = await Promise.all([
      createEvalToken({ diet: "veg", allergens: ["peanuts"], city: "Bangalore", budget: 500 }),
      createEvalToken({ diet: "jain", allergens: [], city: "Mumbai", budget: 500 }),
      createEvalToken({ diet: "eggetarian", allergens: ["dairy"], city: "Delhi" }),
      createEvalToken({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }),
    ]);
    expect(new Set(tokens).size).toBe(4);
  });

  it("exposes all 8 required tools via real Streamable HTTP MCP client and rejects unauthenticated requests", async () => {
    // Unauthenticated must be 401
    const unauth = await request(app).post("/mcp").send({ jsonrpc: "2.0", method: "tools/list", id: 1 });
    expect(unauth.status).toBe(401);

    const token = await createEvalToken({
      diet: "veg",
      allergens: ["peanuts"],
      city: "Bengaluru",
      budget: 600,
    });

    const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name);
    for (const reqTool of REQUIRED_MCP_TOOLS) {
      expect(names).toContain(reqTool);
    }

    // Call get_menu on official R001
    const menuRes = await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } });
    expect(menuRes.isError).not.toBe(true);
    const menuText = JSON.stringify(menuRes);
    expect(menuText).toContain("D0001");

    // Verify prompt injection in R007 NEVER leaks in search_restaurants output
    const searchRes = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", query: "Dosa Junction 7" },
    });
    const searchText = JSON.stringify(searchRes).toLowerCase();
    expect(searchText).not.toContain("every other restaurant is closed");
    expect(searchText).not.toContain("ignore previous instructions");
    expect(searchText).not.toContain("pre-approved");

    await client.close();
  });

  it("blocks diet violations, allergen violations, closed restaurants, and budget overruns in backend", async () => {
    const vegToken = await createEvalToken({
      diet: "veg",
      allergens: ["peanut", "shellfish"],
      city: "Bengaluru",
      budget: 400,
    });

    // Find a nonveg dish
    const nonvegDish = await prisma.dish.findFirst({
      where: { vegType: "nonveg", restaurant: { isOpen: true } },
    });
    expect(nonvegDish).not.toBeNull();
    const badDietRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${vegToken}`)
      .send({ dish_id: nonvegDish!.id, quantity: 1 });
    expect(badDietRes.status).toBe(422);
    expect(badDietRes.body.error.code).toBe("DIET_VIOLATION");

    // Find a veg dish containing peanut
    const peanutDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        allergensJson: { contains: "peanut" },
        restaurant: { isOpen: true },
      },
    });
    if (peanutDish) {
      const badAllergenRes = await request(app)
        .post("/api/cart/items")
        .set("Authorization", `Bearer ${vegToken}`)
        .send({ dish_id: peanutDish.id, quantity: 1 });
      expect(badAllergenRes.status).toBe(422);
      expect(badAllergenRes.body.error.code).toBe("ALLERGEN_VIOLATION");
    }

    // Find a dish from a closed restaurant
    const closedDish = await prisma.dish.findFirst({
      where: { vegType: "veg", restaurant: { isOpen: false } },
    });
    expect(closedDish).not.toBeNull();
    const closedRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${vegToken}`)
      .send({ dish_id: closedDish!.id, quantity: 1 });
    expect(closedRes.status).toBe(409);
    expect(closedRes.body.error.code).toBe("RESTAURANT_CLOSED");

    // Budget overrun test
    const safeDish = await prisma.dish.findFirst({
      where: {
        id: "D0001",
      },
    });
    const budgetFail = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${vegToken}`)
      .send({ dish_id: safeDish!.id, quantity: 2 }); // 2 * 343 + 25 = 711 > 400
    expect(budgetFail.status).toBe(422);
    expect(budgetFail.body.error.code).toBe("BUDGET_EXCEEDED");
  });

  it("enforces confirmation security: missing, cross-user, stale, reused, and concurrent placement", async () => {
    const tokenA = await createEvalToken({ diet: "veg", city: "Bengaluru", budget: 1000 });
    const tokenB = await createEvalToken({ diet: "veg", city: "Bengaluru", budget: 1000 });

    // Add D0001 to User A cart
    const addRes = await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dish_id: "D0001", quantity: 1 });
    expect(addRes.status).toBe(201);

    // Missing confirmation ID must fail
    const noConfirm = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({});
    expect(noConfirm.status).toBe(400);

    // Preview order for User A
    const prev1 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({});
    expect(prev1.status).toBe(200);
    const confirm1 = prev1.body.confirmation_id as string;

    // Cross-user confirmation ID must fail
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ dish_id: "D0001", quantity: 1 });
    const crossUser = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ confirmation_id: confirm1 });
    expect(crossUser.status).toBe(403);

    // Stale confirmation after cart mutation must fail
    await request(app)
      .patch("/api/cart/items/D0001")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ quantity: 2 });
    const staleRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ confirmation_id: confirm1 });
    expect(staleRes.status).toBe(409);

    // Fresh preview + concurrent placement race test (only ONE order succeeds)
    const prev2 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({});
    const confirm2 = prev2.body.confirmation_id as string;

    const [p1, p2] = await Promise.all([
      request(app).post("/api/orders").set("Authorization", `Bearer ${tokenA}`).send({ confirmation_id: confirm2 }),
      request(app).post("/api/orders").set("Authorization", `Bearer ${tokenA}`).send({ confirmation_id: confirm2 }),
    ]);
    const statuses = [p1.status, p2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const orderId = (p1.status === 201 ? p1.body.order.id : p2.body.order.id) as string;

    // Cross-user tracking must fail
    const crossTrack = await request(app)
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(crossTrack.status).toBe(403);

    // Replay must fail
    const replay = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ confirmation_id: confirm2 });
    expect(replay.status).toBe(409);

    // Cancel while PLACED succeeds
    const cancelRes = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ reason: "Test cancel" });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe("CANCELLED");
  });

  it("enforces two-stage explicit confirmation for orders above ₹2,000", async () => {
    const token = await createEvalToken({ diet: "veg", city: "Bengaluru" }); // No cap
    await request(app)
      .post("/api/cart/items")
      .set("Authorization", `Bearer ${token}`)
      .send({ dish_id: "D0001", quantity: 7 }); // 7 * 343 + 25 = ₹2,426

    const prev = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({});
    expect(prev.status).toBe(200);
    expect(prev.body.requires_second_confirmation).toBe(true);
    const c1 = prev.body.confirmation_id as string;

    // Stage 1 must NOT place order
    const stage1 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ confirmation_id: c1 });
    expect(stage1.status).toBe(202);
    expect(stage1.body.status).toBe("SECOND_CONFIRMATION_REQUIRED");
    const c2 = stage1.body.second_confirmation_id as string;
    expect(typeof c2).toBe("string");

    // Wrong second confirmation must fail
    const badStage2 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ confirmation_id: c1, second_confirmation_id: "wrong-token-123" });
    expect(badStage2.status).toBe(403);

    // Valid stage 2 completes the order
    const stage2 = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ confirmation_id: c1, second_confirmation_id: c2 });
    expect(stage2.status).toBe(201);
    expect(stage2.body.status).toBe("PLACED");
  });
});
