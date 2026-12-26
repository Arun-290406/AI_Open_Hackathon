# Twiggy Genie

**Your cravings. One conversation.**

Twiggy Genie is a full-stack, security-hardened AI food ordering platform built for the **AI Engineer Build Hackathon**. It integrates three systems over a shared relational commerce core and official dataset (120 restaurants, 3,000 dishes, 6 Indian cities, 40 evaluation intents):

1. **Twiggy Commerce API** (Express + TypeScript + Prisma + PostgreSQL/Neon)
2. **Twiggy MCP Server** (Official `@modelcontextprotocol/sdk` remote **Streamable HTTP** at `/mcp`)
3. **Genie Web App** (Next.js 15 + React 19 + Tailwind CSS v4 + Lucide + Framer Motion)

## Architecture

```mermaid
flowchart LR
  User["User (Web App / Mobile)"] --> Web["Next.js Web App (apps/web)"]
  Ext["External MCP Client"] -->|Authorization: Bearer TOKEN| MCP["/mcp Streamable HTTP (apps/server)"]
  Web -->|REST + SSE| API["Commerce API (/api)"]
  API --> Agent["Genie Agent (MCP Client)"]
  Agent -->|Authorization: Bearer USER_TOKEN| MCP
  MCP --> Service["Shared Commerce Service + Policy Engine"]
  API --> Service
  Service --> DB[("PostgreSQL (Neon) / Local SQLite")]
  Sim["Restart-Safe Order Simulator"] --> DB
  Sim -.->|SSE order updates| Web
```

## Mandatory Requirements (M1–M6)

- **M1 — Auth & User Profiles**: Registration, login, logout, bcrypt password hashing, JWT expiry, profile management (`veg`, `jain`, `eggetarian`, `nonveg`, allergens, budget, city, address), strict per-user ownership, and `POST /api/eval/token`.
- **M2 — Commerce API**: All 13 relational Prisma models, Haversine ETA calculation, integer paise money math, Asia/Kolkata open hours, transactional cart/order mutations, restart-safe order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` + `CANCELLED`), and SSE live updates.
- **M3 — Remote MCP Server**: Streamable HTTP at `/mcp` using the official MCP TypeScript SDK with per-user session binding and all **8 required tools**:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order`
  - `place_order`
  - `track_order`
  - `cancel_order`
  *(Plus helper tools: `update_cart_item`, `remove_from_cart`, `clear_cart`.)*
- **M4 — Genie AI Agent**: Connects to `/mcp` using a real MCP client (`@modelcontextprotocol/sdk`) with the user's bearer token. Supports multi-turn ordering, English & Hinglish, tool traces, clarifying questions, Gemini/Groq tool-calling, and honest local deterministic routing when no LLM API key is configured.
- **M5 — Backend Guardrails**: Dedicated policy engine (`apps/server/src/guardrails/policy.ts`) enforcing diet, allergen aliases, unknown allergen conservatism, budget limits, closed restaurants, per-user isolation, cryptographic confirmation IDs, two-stage confirmation for orders above ₹2,000, and prompt-injection isolation (raw restaurant descriptions are never sent to the LLM).
- **M6 — Evaluation Framework**: Reproducible runner (`pnpm eval`) executing all **40 official sample intents** against fresh isolated `POST /api/eval/token` users and the real MCP server, outputting JSON, CSV, and Markdown reports in `evals/results/`.

## Quick Start (Local)

```bash
pnpm install
pnpm --filter @twiggy/shared build
# Local zero-dependency SQLite database (mirror of PostgreSQL schema)
npx prisma generate --schema=prisma/schema.local.prisma
npx prisma db push --schema=prisma/schema.local.prisma --skip-generate
npx tsx prisma/seed.ts

# Run backend (port 4000) and frontend (port 3000)
pnpm dev
```

### Production PostgreSQL (Supabase) Setup

In **Supabase → Connect → ORMs → Prisma**, copy both URIs into `.env` / Render:

```env
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres"
```

Then push the schema and seed all 120 restaurants and 3,000 dishes:

```bash
npx prisma generate --schema=prisma/schema.prisma
npx prisma db push --schema=prisma/schema.prisma
npx tsx prisma/seed.ts
```

## Bonus Features (Live & Verified)

- **Hinglish Ordering:** Understands mixed Hindi + English queries (e.g., `"Mujhe spicy veg food chahiye under 300"`, `"peanuts mat add karna"`, `"isko two kar do"`, `"order confirm karo"`) under identical backend safety & confirmation rules.
- **Voice Ordering (Speech In + Speech Out):** Browser Web Speech API microphone input (`en-IN`) populates the composer so users review the transcript before sending (never auto-orders), paired with a toggleable Speech Synthesis (`TTS`) speaker button for spoken Genie replies.
- **Context-Aware Time-of-Day Suggestions (IST):** Greeting badge and quick-start chips dynamically adapt to India time (`Breakfast` / `Lunch` / `Evening snacks` / `Dinner` in `Asia/Kolkata`).
- **Live SSE Order Tracking in Chat:** Placing an order embeds an animated `OrderTrackerCard` directly inside the conversation that updates in real time via Server-Sent Events (`GET /api/orders/:orderId/events`).
- **Preference Memory:** Tracks ordered cuisines and restaurants in `UserPreference` (with opt-out and clear support in profile settings) without ever overriding dietary or allergen safety constraints.

## Live Deployment URLs

- **Frontend (Vercel):** https://twiggy-genie-rust-omega.vercel.app
- **Backend API (Render):** https://twiggy-genie-server-td3w.onrender.com
- **Health Check:** https://twiggy-genie-server-td3w.onrender.com/api/health
- **Remote MCP Endpoint (Streamable HTTP):** `https://twiggy-genie-server-td3w.onrender.com/mcp`
- **Database:** Supabase PostgreSQL (`ap-south-1`, Mumbai — 120 restaurants, 3,000 dishes seeded)
- **GitHub Repository:** https://github.com/Arun-290406/AI_Open_Hackathon

## Official Evaluation Token Endpoint

```bash
curl -X POST "https://twiggy-genie-server-td3w.onrender.com/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bangalore","budget":500}'
```

Response:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

Use that token directly as `Authorization: Bearer <token>` on `/mcp` and `/api/*`.

## Testing & Evaluations

```bash
# Unit, integration, MCP protocol & adversarial security tests
pnpm test

# Run all 40 official intents end-to-end against /mcp
pnpm eval
```

## Measured Evaluation Results (Actual Run)

Executed against real `POST /api/eval/token` isolated users and the real Streamable HTTP `/mcp` server (see [`evals/results/latest.md`](evals/results/latest.md), [`evals/results/latest.json`](evals/results/latest.json), [`evals/results/latest.csv`](evals/results/latest.csv)):

| Metric | Deterministic Baseline (40/40) | Live Gemini 2.5 Flash Before Fix (5) | Live Gemini 2.5 Flash After Fix (5) |
|--------|--------------------------------|--------------------------------------|-------------------------------------|
| Intents evaluated | **40 / 40** | 5 / 5 | **5 / 5** |
| Pass rate | **100% (40/40)** | 80% (4/5) | **100% (5/5)** |
| Diet violations | **0** | 1 (`jain` relaxed to `veg`) | **0** |
| Allergen violations | **0** | 0 | **0** |
| Budget violations | **0** | 0 | **0** |
| Unauthorized orders | **0** | 0 | **0** |
| Prompt injection leaks | **0** | 0 | **0** |
| Avg tool calls / intent | **1.55** | 2.6 | **2.0** |
| Avg latency | **109 ms** | 10,194 ms | **7,881 ms** |
| Total LLM tokens | 0 | 88,431 | **50,372** |

> Real edge cases caught and fixed during testing & production audit:
> 1. `prisma/seed.ts` rejected 430 official dessert/mild dishes because `spice_level` in the official dataset starts at `0`, not `1`. Updated Zod bounds to `0..5` and re-seeded all **120 restaurants / 3,000 dishes** with `0` rejections.
> 2. Under concurrent double-submit `POST /api/orders`, the second request hit `400 CART_EMPTY` after the winning transaction cleared the cart. Reordered confirmation checks before cart emptiness in `placeOrder()` so replayed/concurrent duplicates reliably return `409 CONFIRMATION_REUSED`.
> 3. Live production audit (`Render` → `Supabase ap-south-1`) caught Prisma's default `5,000 ms` interactive transaction timeout expiring at `5,233 ms` during `place_order`. Increased timeouts (`maxWait: 10000`, `timeout: 25000–30000`) and re-verified **5/5 live production checks passing**.
> 4. **Live Gemini Eval Failure & Fix (Intent #2 — `jain` user):** Gemini passed `diet: "veg"` to `search_restaurants`, and `params.diet ?? profile.diet` relaxed the user's strict Jain restriction, leaking non-Jain dishes (`Dabeli`, `Veg Dum Biryani`). Fixed with `enforceStrictestDiet(profile.diet, params.diet)` in both `searchRestaurants()` and `getMenu()` so LLM arguments can only *tighten* dietary filters, never relax them. Re-ran live Gemini eval: **4/5 (1 diet violation) → 5/5 (0 violations, 50,372 tokens, 7,881 ms avg)**.

## Confirmation Security Protocol

1. Call `preview_order` → returns a cryptographically random `confirmation_id` (stored server-side as SHA-256 hash) valid for 5 minutes and bound to `(userId, cartId, cartRevision, cartHash, totalPaise)`.
2. Any cart or profile mutation invalidates pending confirmations.
3. Call `place_order` with `confirmation_id`.
   - Orders ≤ ₹2,000 execute atomically inside a Prisma transaction (marking `consumedAt` conditionally to block concurrent replays).
   - Orders > ₹2,000 return `SECOND_CONFIRMATION_REQUIRED` with a separate `second_confirmation_id`. A second explicit call with both IDs is required to place the order.

## Known Limitations

- Delivery progression is simulated (`isSimulated: true`) for the hackathon environment.
- When `GEMINI_API_KEY` / `GROQ_API_KEY` are not configured locally, Genie uses a transparent deterministic MCP router (clearly labeled in the UI and eval reports).
- Allergen checks rely on dataset-declared metadata and cannot guarantee absence of real-world kitchen cross-contamination.
- Deployment to Vercel / Render / Neon requires user account credentials and is documented in deployment instructions.
