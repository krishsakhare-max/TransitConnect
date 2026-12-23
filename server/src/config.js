// @ts-check
import "dotenv/config";
import { z } from "zod";

const booleanString = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((value) => value === "true" || value === "1");

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CORS_ORIGINS: z.string().optional().default(""),
  DATABASE_SSL: booleanString,
  CSP_MODE: z.enum(["enforce", "report-only", "off"]).default("enforce"),
  STATIC_DIR: z.string().optional().default(""),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  MIGRATE_ON_START: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((value) => value !== "false" && value !== "0"),
  CARPOOL_JOIN_ENABLED: z.enum(["true", "false", "1", "0", ""]).optional(),
  ADMIN_EMAIL: z.string().optional().default(""),
});

/**
 * @typedef {object} AppConfig
 * @property {string} databaseUrl
 * @property {string} jwtSecret
 * @property {"development" | "test" | "production"} nodeEnv
 * @property {number} port
 * @property {string[]} corsOrigins
 * @property {boolean} databaseSsl
 * @property {"enforce" | "report-only" | "off"} cspMode
 * @property {string} staticDir
 * @property {string} logLevel
 * @property {boolean} migrateOnStart
 * @property {boolean} carpoolJoinEnabled
 * @property {string} adminEmail
 */

/**
 * Parse and validate environment variables. Throws fast if invalid.
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {AppConfig}
 */
export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join("\n")}`);
  }

  const data = parsed.data;
  const corsOrigins = data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const carpoolJoinEnabled =
    data.CARPOOL_JOIN_ENABLED !== undefined && data.CARPOOL_JOIN_ENABLED !== ""
      ? data.CARPOOL_JOIN_ENABLED === "true" || data.CARPOOL_JOIN_ENABLED === "1"
      : data.NODE_ENV !== "production";

  return {
    databaseUrl: data.DATABASE_URL,
    jwtSecret: data.JWT_SECRET,
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    corsOrigins,
    databaseSsl: data.DATABASE_SSL,
    cspMode: data.CSP_MODE,
    staticDir: data.STATIC_DIR.trim(),
    logLevel: data.NODE_ENV === "test" && !env.LOG_LEVEL ? "silent" : data.LOG_LEVEL,
    migrateOnStart: data.MIGRATE_ON_START,
    carpoolJoinEnabled,
    adminEmail: data.ADMIN_EMAIL.trim().toLowerCase(),
  };
}
