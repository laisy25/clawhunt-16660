import { VERSION, RULES } from "../shared/version.js";
import { startGameServer } from "./server.js";

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8080);
const server = await startGameServer({ host, port });

console.log("TIDEMARK " + VERSION + " server");
console.log("Listening on http://" + host + ":" + addressPort(server) + "/");
console.log("Bind host: " + host + " (set HOST/PORT to change). Tick: " + RULES.tickRate + " Hz.");
console.log("Press Ctrl+C to stop.");

function addressPort(instance) {
  const address = instance.httpServer.address();
  return address && typeof address === "object" ? address.port : port;
}

async function shutdown() {
  try {
    await server.close();
  } finally {
    process.exit(0);
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
