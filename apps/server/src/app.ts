import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { env } from "./config/env.js";
import { apiRouter } from "./routes/api.js";
import { handleMcpRequest } from "./mcp/server.js";

export function createApp(): express.Express {
  const app = express();

  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server, MCP clients, curl, configured web origins, and Twiggy Genie Vercel previews
        if (!origin) return callback(null, true);
        if (
          env.CORS_ALLOWED_ORIGINS.includes(origin) ||
          /^https:\/\/twiggy-genie(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin) ||
          env.NODE_ENV !== "production"
        ) {
          return callback(null, true);
        }
        return callback(new Error("Origin not allowed by CORS"));
      },
      credentials: true,
      exposedHeaders: ["mcp-session-id"],
      allowedHeaders: ["Content-Type", "Authorization", "mcp-session-id", "Last-Event-ID"],
    }),
  );

  app.use(express.json({ limit: "1mb" }));

  // Gentle rate limiting for abuse protection without interfering with automated evals
  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use("/api", generalLimiter);

  app.use("/api", apiRouter);

  // Remote Streamable HTTP MCP Endpoint
  app.all("/mcp", (req, res) => {
    void handleMcpRequest(req, res).catch((err) => {
      console.error("[mcp] unhandled error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal MCP server error" },
          id: null,
        });
      }
    });
  });

  // Safe root response
  app.get("/", (_req, res) => {
    res.json({
      name: "Twiggy Genie API",
      version: "1.0.0",
      endpoints: {
        health: "/api/health",
        evalToken: "POST /api/eval/token",
        mcp: "/mcp",
      },
    });
  });

  return app;
}
