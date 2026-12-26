# Security Architecture — Twiggy Genie

## Threat Model & Mitigations

| Threat | Mitigation |
|--------|-----------|
| **Prompt Injection in Restaurant Data** (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) | Raw restaurant descriptions (`rawDescription`) are stored for auditing only and **never included** in MCP tool responses or LLM prompts. System prompt also instructs treating all tool data as untrusted. |
| **Unauthorized / Accidental Order Placement** | `place_order` requires a cryptographically random `confirmation_id` (24 bytes `base64url`), stored hashed with SHA-256, expiring in 5 minutes, bound to user/cart/revision/hash/total. |
| **Confirmation Replay / Double-Spend Race** | Atomic conditional `updateMany` inside `prisma.$transaction` consumes `consumedAt` once. Concurrent identical requests yield exactly one `201` and one `409`. |
| **High-Value Order Risk (> ₹2,000)** | First `place_order` call returns `SECOND_CONFIRMATION_REQUIRED` with a separate `second_confirmation_id`. Order cannot complete until a second explicit call supplies both tokens. |
| **Cross-User Access (IDOR)** | Identity is derived solely from the signed JWT (`sub`). Carts, orders, conversations, confirmations, and MCP sessions are strictly checked against `authUser.userId`. |
| **Dietary / Allergen Bypass** | Enforced in backend `policy.ts` at search, cart mutation, preview, and placement. Allergen aliases (`peanuts`/`groundnut`, `prawns`/`shrimp`, etc.) are normalized; `vegType === "egg"` cross-checks against `egg` allergen; unknown allergen arrays fail closed (`ALLERGEN_UNKNOWN`). |
| **Budget Overrun** | All currency uses integer paise. Projected total (including flat ₹25 delivery fee) is validated against active profile budget on every mutation, preview, and placement. |
| **Closed Restaurant Ordering** | `isOpen === false` and IST `openHours` (supporting midnight-spanning ranges like `18:00-02:00`) are enforced on cart mutation, preview, and placement. |
| **Abuse / Injection / Header Attacks** | Helmet security headers, strict CORS allowlist, 1 MB JSON body limit, rate limiting, Zod schema validation on every endpoint, parameterized Prisma queries, bcrypt password hashing, JWT expiry. |

## Honest Residual Risks

- Server cannot observe human conversations happening inside external third-party MCP clients (e.g., MCP Inspector); it enforces the two-step preview → confirmation protocol strictly at the API/MCP boundary.
- Allergen safety reflects restaurant-declared dataset metadata and cannot guarantee absence of physical kitchen cross-contamination.
