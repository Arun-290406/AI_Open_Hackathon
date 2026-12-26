import dotenv from "dotenv";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
dotenv.config();

const isProd = process.env.NODE_ENV === "production";

function resolveJwtSecret(): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (isProd) {
    throw new Error("JWT_SECRET must be set to at least 16 characters in production.");
  }
  // Ephemeral deterministic-free secret for local dev/test when unset
  return crypto.createHash("sha256").update(`twiggy-dev-${process.cwd()}`).digest("hex");
}

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  PORT: Number(process.env.PORT ?? "4000"),
  DATABASE_URL: process.env.DATABASE_URL ?? "file:./prisma/dev.db",
  JWT_SECRET: resolveJwtSecret(),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN ?? "7d",
  EVAL_TOKEN_EXPIRES_IN: process.env.EVAL_TOKEN_EXPIRES_IN ?? "24h",
  PUBLIC_SERVER_URL: (process.env.PUBLIC_SERVER_URL ?? "http://localhost:4000").replace(/\/$/, ""),
  CORS_ALLOWED_ORIGINS: (process.env.CORS_ALLOWED_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  LLM_PROVIDER: (process.env.LLM_PROVIDER ?? (process.env.GROQ_API_KEY ? "groq" : "gemini")).toLowerCase(),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY?.trim() ?? "",
  GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",
  GROQ_API_KEY: process.env.GROQ_API_KEY?.trim() ?? "",
  GROQ_MODEL: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
  SIMULATOR_TICK_MS: Number(process.env.SIMULATOR_TICK_MS ?? "5000"),
  SIMULATOR_STEP_MS: Number(process.env.SIMULATOR_STEP_MS ?? "15000"),
  CONFIRMATION_TTL_SECONDS: Number(process.env.CONFIRMATION_TTL_SECONDS ?? "300"),
  HIGH_VALUE_THRESHOLD_PAISE: Number(process.env.HIGH_VALUE_THRESHOLD_PAISE ?? "200000"),
  SKIP_OPEN_HOURS_CHECK: process.env.SKIP_OPEN_HOURS_CHECK === "true",
};
