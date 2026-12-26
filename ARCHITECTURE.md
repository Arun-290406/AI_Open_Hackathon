# Architecture — Twiggy Genie

## 1. Monorepo Layout

- `packages/shared`: Shared domain constants, city/allergen normalizers, integer paise currency utilities, Haversine ETA & IST open-hours calculator, Zod schemas, and DTO types.
- `apps/server`: Express 5 backend hosting:
  - `src/auth/`: JWT signing/verification and Bearer auth middleware.
  - `src/guardrails/policy.ts`: Reusable policy engine for diet, allergen, budget, restaurant availability, ownership, confirmation, and order placement checks.
  - `src/commerce/service.ts`: Single source of truth for all commerce operations (shared identically by REST API and MCP tools).
  - `src/mcp/server.ts`: Remote Streamable HTTP MCP server built on `@modelcontextprotocol/sdk` with strict per-user session binding.
  - `src/agent/genieAgent.ts`: Conversational agent connected to `/mcp` via a real MCP `Client` over `StreamableHTTPClientTransport`.
  - `src/simulator/orderSimulator.ts`: Restart-safe database-backed order lifecycle simulator emitting SSE events.
  - `src/evals/runner.ts`: End-to-end evaluation runner over all 40 official intents.
- `apps/web`: Next.js 15 App Router frontend with warm cream (`#FFF8F3`) and orange (`#FF5C35`) consumer design system.
- `prisma/`:
  - `schema.prisma`: Primary PostgreSQL (Neon) schema.
  - `schema.local.prisma`: Exact SQLite mirror for zero-dependency local dev/CI.
  - `seed.ts`: Idempotent official dataset importer preserving IDs `R001`–`R120` and `D0001`–`D3000`.

## 2. Why Backend Enforces Everything

LLMs are probabilistic and vulnerable to prompt injection or reasoning mistakes. Therefore:

- The **MCP server** and **Commerce API** call the exact same `commerce/service.ts` functions.
- Every mutation validates identity from the verified JWT (`req.auth.userId`), never from client or LLM arguments.
- Raw `rawDescription` fields containing intentional prompt injections (e.g., `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are stored for auditing only and **never projected into MCP tool outputs**.

## 3. Confirmation State Machine

1. `preview_order` creates an `OrderConfirmation` row storing `SHA-256(confirmation_id)`, `cartRevision`, `cartHash`, `totalPaise`, `profileSnapshotJson`, `expiresAt` (+300s), and `requiresSecondStage = totalPaise > 200000`.
2. Cart updates (`add`, `update`, `remove`, `clear`) and safety profile edits (`diet`, `allergens`, `budget`, `city`) call `invalidatePendingConfirmations()`.
3. `place_order` runs inside `prisma.$transaction`:
   - Verifies hash, ownership, expiry, invalidation, revision, canonical cart hash, and total.
   - Revalidates diet, allergens, budget, and restaurant open status.
   - If `totalPaise > ₹2,000` and no `second_confirmation_id` was issued, generates and persists a second token hash and returns `SECOND_CONFIRMATION_REQUIRED` without placing the order.
   - Atomically executes `updateMany({ where: { id, consumedAt: null, invalidatedAt: null }, data: { consumedAt: now } })`; if `count === 0`, throws `CONFIRMATION_REUSED`.
   - Creates `Order`, `OrderItem[]`, initial `OrderStatusEvent`, and clears the cart atomically.

## 4. Restart-Safe Order Simulator & SSE

Each placed order persists `nextAdvanceAt`. A periodic interval (plus immediate tick on server startup) finds overdue orders and advances them atomically inside a transaction (`updateMany({ where: { id, status: currentStatus } })`) so restarts or concurrent ticks never skip or duplicate events. Active SSE clients connected to `GET /api/orders/:orderId/events` receive an initial snapshot followed by live status updates.

## 5. Production Deployment Topology

- **Frontend:** Vercel (`https://twiggy-genie-rust-omega.vercel.app`, Root Directory `apps/web`, auto-builds `@twiggy/shared` first).
- **Backend + `/mcp` + SSE:** Render (`https://twiggy-genie-server-td3w.onrender.com`).
- **Database:** Supabase PostgreSQL (`ap-south-1`, Mumbai — Transaction Pooler `6543` for runtime `DATABASE_URL`, Session Pooler `5432` for `DIRECT_URL`).
- **Cross-region resilience:** All Prisma interactive transactions set explicit `{ maxWait: 10000, timeout: 25000–30000 }` so multi-query atomic commits succeed reliably across Render ↔ Supabase latency.
- **CORS:** Allowlist covers `CORS_ALLOWED_ORIGINS` plus `https://twiggy-genie-*.vercel.app` preview deployments.
