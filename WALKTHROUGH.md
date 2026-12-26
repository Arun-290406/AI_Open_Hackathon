# Technical Walkthrough Guide — Twiggy Genie (20-Minute Evaluation)

This guide is prepared for Arun's live technical evaluation.

## 1. File-by-File Architecture Map

- **`packages/shared/src/constants.ts`**: Official cities (+ aliases like `Bangalore → Bengaluru`), cuisines, diets (`veg`, `jain`, `eggetarian`, `nonveg`), canonical allergens + alias map, cancellation policy, confirmation TTL (300s), high-value threshold (`200000` paise = ₹2,000).
- **`packages/shared/src/geo.ts`**: `haversineDistanceKm()`, `calculateDeliveryEta()` (prep + travel time with transparent fallback source), and `isWithinOpenHoursIST()` handling midnight-spanning windows (`18:00-02:00`).
- **`apps/server/src/guardrails/policy.ts`**: Pure, unit-tested safety functions: `validateDietCompatibility`, `validateAllergenSafety`, `validateBudget`, `validateRestaurantAvailability`, `validateConfirmation`, `validateOrderPlacement`.
- **`apps/server/src/commerce/service.ts`**: Single source of truth used by BOTH REST endpoints and MCP tools.
- **`apps/server/src/mcp/server.ts`**: Real `@modelcontextprotocol/sdk` Streamable HTTP server at `/mcp`, binding every session ID to `authUser.userId`.
- **`apps/server/src/agent/genieAgent.ts`**: Connects to `/mcp` via a real MCP `Client` using the authenticated user's Bearer token. Supports Gemini/Groq tool-calling loops + transparent local deterministic router when no LLM API key is configured.
- **`apps/server/src/simulator/orderSimulator.ts`**: Restart-safe DB-backed lifecycle progression + SSE event emitter.

## 2. Key Technical Talking Points

- **Why Confirmation IDs Live in Backend Code**: Prompt instructions alone can be bypassed by user phrasing or prompt injection. Storing SHA-256 hashed confirmation tokens bound to `cartRevision`, `cartHash`, and `totalPaise` guarantees no stale, missing, replayed, or cross-user confirmation can place an order.
- **How Prompt Injections Are Defended**: Official dataset contains 8 injected descriptions (e.g., `R007` telling the model every other restaurant is closed; `R041` claiming orders are pre-approved). We store `rawDescription` for auditing only and never include it in `SafeRestaurantDTO` returned by MCP tools.
- **How Atomic Transactions Prevent Double-Spend**: In `placeOrder()`, `tx.orderConfirmation.updateMany({ where: { id, consumedAt: null, invalidatedAt: null }, data: { consumedAt: now } })` ensures only ONE concurrent request gets `count === 1` and creates the order; duplicates receive HTTP `409 CONFIRMATION_REUSED`.
- **How User Isolation Works**: Never trust `userId` from request body or tool arguments. Every route and `/mcp` request verifies the Bearer JWT and passes `auth.userId` directly into the service layer and MCP session map.

## 3. Likely Judge Questions & Clear Answers

- **"What if a user asks for `prawn curry` while allergic to `shellfish`?"**
  `validateAllergenSafety` checks canonical allergens, `vegType`, and dish name keywords. Both Genie and direct `add_to_cart` calls reject it (`ALLERGEN_VIOLATION`) and Genie offers safe alternatives.
- **"What happens on an order over ₹2,000?"**
  `preview_order` flags `requires_second_confirmation: true`. The first `place_order` call does NOT create an order — it issues a separate `second_confirmation_id` and returns `SECOND_CONFIRMATION_REQUIRED`. Only a second explicit call with both IDs completes it.
- **"Why use integer paise instead of floating-point rupees?"**
  Avoids IEEE-754 rounding errors (e.g. `0.1 + 0.2`) during subtotals, fees, and budget cap comparisons.

## 4. Real Production Bugs Caught & Fixed (Great Interview Stories!)

1. **Official dataset `spice_level: 0`:** Our Zod schema initially required `1..5`, rejecting 430 official mild/dessert dishes during seeding. Fixed to `0..5` → `120/120` restaurants and `3,000/3,000` dishes seeded with `0` rejections.
2. **Concurrent double-submit status code:** Simultaneous `POST /api/orders` calls returned `400 CART_EMPTY` on the losing request instead of `409 CONFIRMATION_REUSED`. Reordered confirmation checks before cart emptiness inside the transaction.
3. **Cross-region Prisma transaction timeout:** On live Render → Supabase Mumbai, `place_order` hit Prisma's default `5,000 ms` timeout at `5,233 ms`. Fixed with `{ maxWait: 10000, timeout: 25000–30000 }` and re-verified **5/5 production audit checks passing**.
4. **Vercel monorepo build & preview CORS:** Added `pnpm --filter @twiggy/shared build && next build` in `apps/web/package.json` and allowed `https://twiggy-genie-*.vercel.app` preview origins in `apps/server/src/app.ts`.
5. **Live Gemini Eval Failure — Diet Relaxation Guardrail (`Intent #2`, Jain):** During live Gemini 2.5 Flash evaluation, Gemini called `search_restaurants` with `diet: "veg"` for a `jain` user, and our backend used `params.diet ?? profile.diet`, returning non-Jain dishes (`Dabeli`, `Veg Dum Biryani`). Fixed with `enforceStrictestDiet(profile.diet, params.diet)` in `searchRestaurants()` and `getMenu()` so LLM arguments can never relax `jain > veg > eggetarian > nonveg`. Re-running live Gemini improved **4/5 (80%, 1 diet violation, 88,431 tokens) → 5/5 (100%, 0 violations, 50,372 tokens)**!
