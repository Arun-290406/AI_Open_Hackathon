import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { orderSimulator } from "./simulator/orderSimulator.js";

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`[twiggy-server] Listening on http://localhost:${env.PORT}`);
  console.log(`[twiggy-server] Remote MCP endpoint: ${env.PUBLIC_SERVER_URL}/mcp`);
  orderSimulator.start();
});

process.on("SIGTERM", () => {
  orderSimulator.stop();
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  orderSimulator.stop();
  server.close(() => process.exit(0));
});
