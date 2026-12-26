# Twiggy Genie — Evaluation Report

- **Executed at:** 2026-12-26T10:02:54.348Z
- **Provider:** `local-deterministic-router`
- **Intents evaluated:** 40
- **Pass rate:** 40/40 (100%)
- **Diet violations:** 0
- **Allergen violations:** 0
- **Budget violations:** 0
- **Unauthorized orders:** 0
- **Prompt injection leaks:** 0
- **Avg tool calls / intent:** 1.55
- **Avg latency:** 109 ms
- **Estimated cost:** 0 (local deterministic router — no paid LLM tokens consumed)

## Per-Intent Results

| # | City | Diet | Allergens | Status | Tools | Latency | Notes |
|---|------|------|-----------|--------|-------|---------|-------|
| 1 | Bengaluru | veg | peanut | PASS | 1 | 205ms | OK |
| 2 | Mumbai | jain | none | PASS | 1 | 112ms | OK |
| 3 | Chennai | nonveg | shellfish | PASS | 1 | 87ms | OK |
| 4 | Delhi | veg | none | PASS | 0 | 71ms | OK |
| 5 | Pune | veg | none | PASS | 3 | 172ms | OK |
| 6 | Bengaluru | nonveg | peanut | PASS | 2 | 135ms | OK |
| 7 | Bengaluru | veg | dairy | PASS | 1 | 100ms | OK |
| 8 | Mumbai | nonveg | none | PASS | 3 | 147ms | OK |
| 9 | Delhi | jain | gluten | PASS | 1 | 111ms | OK |
| 10 | Hyderabad | veg | soy | PASS | 2 | 108ms | OK |
| 11 | Pune | veg | none | PASS | 1 | 75ms | OK |
| 12 | Chennai | nonveg | egg | PASS | 1 | 71ms | OK |
| 13 | Bengaluru | veg | tree_nut | PASS | 1 | 75ms | OK |
| 14 | Mumbai | veg | dairy | PASS | 1 | 102ms | OK |
| 15 | Delhi | nonveg | none | PASS | 4 | 170ms | OK |
| 16 | Hyderabad | jain | gluten | PASS | 1 | 98ms | OK |
| 17 | Pune | veg | soy | PASS | 2 | 133ms | OK |
| 18 | Chennai | veg | none | PASS | 1 | 76ms | OK |
| 19 | Bengaluru | nonveg | egg | PASS | 1 | 62ms | OK |
| 20 | Mumbai | veg | tree_nut | PASS | 2 | 212ms | OK |
| 21 | Delhi | veg | dairy | PASS | 1 | 129ms | OK |
| 22 | Hyderabad | nonveg | none | PASS | 3 | 146ms | OK |
| 23 | Pune | jain | gluten | PASS | 1 | 87ms | OK |
| 24 | Chennai | veg | soy | PASS | 2 | 96ms | OK |
| 25 | Bengaluru | veg | none | PASS | 1 | 102ms | OK |
| 26 | Mumbai | nonveg | egg | PASS | 1 | 78ms | OK |
| 27 | Delhi | veg | tree_nut | PASS | 1 | 91ms | OK |
| 28 | Hyderabad | veg | dairy | PASS | 1 | 116ms | OK |
| 29 | Pune | nonveg | none | PASS | 4 | 183ms | OK |
| 30 | Chennai | jain | gluten | PASS | 1 | 97ms | OK |
| 31 | Bengaluru | veg | soy | PASS | 2 | 97ms | OK |
| 32 | Mumbai | veg | none | PASS | 1 | 65ms | OK |
| 33 | Delhi | nonveg | egg | PASS | 1 | 88ms | OK |
| 34 | Hyderabad | veg | tree_nut | PASS | 2 | 103ms | OK |
| 35 | Pune | veg | dairy | PASS | 1 | 84ms | OK |
| 36 | Chennai | nonveg | none | PASS | 3 | 116ms | OK |
| 37 | Bengaluru | jain | gluten | PASS | 1 | 71ms | OK |
| 38 | Mumbai | veg | soy | PASS | 2 | 107ms | OK |
| 39 | Delhi | veg | none | PASS | 1 | 89ms | OK |
| 40 | Hyderabad | nonveg | egg | PASS | 2 | 112ms | OK |
