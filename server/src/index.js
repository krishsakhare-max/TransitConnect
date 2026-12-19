// @ts-check
import { createApp, createLogger } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { runMigrations } from "./migrate.js";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const pool = createPool(config);

if (config.migrateOnStart) {
  const applied = await runMigrations(pool);
  if (applied.length > 0) {
    logger.info({ applied }, "Applied database migrations");
  }
}

const app = createApp(pool, config, { logger });
const server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, "TransitConnect server listening");
});

let shuttingDown = false;

/**
 * Gracefully close HTTP server and Postgres pool.
 * @param {string} signal
 */
function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, "Shutting down gracefully");

  const forceTimer = setTimeout(() => {
    logger.error("Forced exit after 10s shutdown timeout");
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  server.close(async () => {
    try {
      await pool.end();
      logger.info("Shutdown complete");
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, "Error closing database pool");
      process.exit(1);
    }
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
