// @ts-check
import "express-async-errors";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import pino from "pino";
import pinoHttp from "pino-http";
import { createRequireAuth } from "./auth.js";
import { AppError, formatError } from "./errors.js";
import { createAlertsRouter } from "./routes/alerts.js";
import { createAuthRouter } from "./routes/auth.js";
import { createCarpoolRouter } from "./routes/carpool.js";
import { createSavedRoutesRouter } from "./routes/savedRoutes.js";

/**
 * Create logger instance with sensitive headers redacted.
 * @param {string} level
 */
export function createLogger(level = "info") {
  return pino({
    level,
    redact: {
      paths: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"],
      censor: "[REDACTED]",
    },
  });
}

/**
 * Build Helmet CSP configuration based on CSP_MODE and NODE_ENV.
 * @param {import("./config.js").AppConfig} config
 */
function buildHelmetOptions(config) {
  const isProd = config.nodeEnv === "production";

  /** @type {Record<string, string[] | null>} */
  const directives = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "https://maps.googleapis.com"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com"],
    imgSrc: [
      "'self'",
      "data:",
      "blob:",
      "https://*.tile.openstreetmap.org",
      "https://server.arcgisonline.com",
      "https://maps.googleapis.com",
      "https://maps.gstatic.com",
    ],
    connectSrc: [
      "'self'",
      "https://maps.googleapis.com",
      "https://places.googleapis.com",
      "https://nominatim.openstreetmap.org",
      "https://*.tile.openstreetmap.org",
      "https://server.arcgisonline.com",
    ],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'none'"],
  };

  if (isProd) {
    directives.upgradeInsecureRequests = [];
  } else {
    directives.upgradeInsecureRequests = null;
  }

  return {
    hsts: isProd,
    contentSecurityPolicy:
      config.cspMode === "off"
        ? false
        : {
            reportOnly: config.cspMode === "report-only",
            directives,
          },
  };
}

/**
 * Create the Express application.
 * @param {import("pg").Pool} pool
 * @param {import("./config.js").AppConfig} config
 * @param {{ logger?: import("pino").Logger, disableRateLimit?: boolean }} [options]
 * @returns {import("express").Express}
 */
export function createApp(pool, config, options = {}) {
  const app = express();
  const logger = options.logger ?? createLogger(config.logLevel);

  app.set("trust proxy", 1);

  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) => req.url === "/api/health",
      },
    }),
  );

  app.use(helmet(buildHelmetOptions(config)));

  if (config.corsOrigins.length > 0) {
    app.use(
      cors({
        origin: config.corsOrigins,
        credentials: true,
      }),
    );
  }

  app.use(cookieParser());
  app.use(express.json({ limit: "20kb" }));

  // CSRF defence-in-depth on top of SameSite=Lax for state-changing API requests.
  app.use("/api", (req, _res, next) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      return next();
    }

    const origin = req.headers.origin;
    if (!origin) {
      return next();
    }

    const host = req.headers.host;
    const allowedByHost = host && (origin === `http://${host}` || origin === `https://${host}`);
    const allowedByCors = config.corsOrigins.includes(origin);

    if (!allowedByHost && !allowedByCors) {
      throw new AppError(403, "bad_origin", "Cross-origin request blocked.");
    }

    return next();
  });

  if (!options.disableRateLimit) {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: config.nodeEnv === "production" ? 20 : 200,
      skip: (req) => req.method === "GET" || req.path === "/logout",
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        res
          .status(429)
          .json(formatError("rate_limited", "Too many authentication requests. Try again later."));
      },
    });

    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json(formatError("rate_limited", "Too many requests. Please slow down."));
      },
    });

    app.use("/api/auth", authLimiter);
    app.use("/api", apiLimiter);
  }

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.status(200).json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  const requireAuth = createRequireAuth(pool, config);
  app.use("/api/auth", createAuthRouter(pool, config, requireAuth));
  app.use("/api/alerts", createAlertsRouter(pool, requireAuth));
  app.use(
    "/api/carpool",
    createCarpoolRouter(pool, requireAuth, { carpoolJoinEnabled: config.carpoolJoinEnabled }),
  );
  app.use("/api/saved-routes", createSavedRoutesRouter(pool, requireAuth));

  app.get("/api/admin/stats", requireAuth, async (req, res) => {
    const user = /** @type {import("./auth.js").AuthUser} */ (/** @type {any} */ (req).user);
    if (!config.adminEmail || user.email.toLowerCase() !== config.adminEmail) {
      throw new AppError(403, "forbidden", "Admin access required.");
    }

    const [usersRes, recentRes, savedRes, carpoolRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total_users,
           COUNT(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS users_last_24h,
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS users_last_7d
         FROM users`,
      ),
      pool.query(
        `SELECT name, email, created_at
         FROM users
         ORDER BY created_at DESC
         LIMIT 15`,
      ),
      pool.query(`SELECT COUNT(*)::int AS total_saved_routes FROM saved_routes`),
      pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'open')::int AS open_carpool_requests,
           COUNT(*)::int AS total_carpool_requests
         FROM carpool_requests`,
      ),
    ]);

    res.status(200).json({
      totalUsers: usersRes.rows[0].total_users,
      usersLast24h: usersRes.rows[0].users_last_24h,
      usersLast7d: usersRes.rows[0].users_last_7d,
      totalSavedRoutes: savedRes.rows[0].total_saved_routes,
      openCarpoolRequests: carpoolRes.rows[0].open_carpool_requests,
      totalCarpoolRequests: carpoolRes.rows[0].total_carpool_requests,
      recentUsers: recentRes.rows.map((r) => ({
        name: r.name,
        email: r.email,
        createdAt: r.created_at,
      })),
    });
  });

  // Unknown API paths always return JSON 404.
  app.use("/api", (_req, res) => {
    res.status(404).json(formatError("not_found", "API route not found."));
  });

  if (config.staticDir) {
    const staticRoot = resolve(config.staticDir);
    if (existsSync(staticRoot)) {
      app.use(
        "/assets",
        express.static(join(staticRoot, "assets"), {
          maxAge: "365d",
          immutable: true,
          fallthrough: true,
        }),
      );

      app.use(
        express.static(staticRoot, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith("index.html") || filePath.endsWith("sw.js")) {
              res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            }
          },
        }),
      );

      app.get("*", (_req, res) => {
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.sendFile(join(staticRoot, "index.html"));
      });
    }
  }

  // Centralized error handler (no stack traces leaked).
  app.use(
    /**
     * @param {unknown} err
     * @param {import("express").Request} _req
     * @param {import("express").Response} res
     * @param {import("express").NextFunction} _next
     */
    (err, _req, res, _next) => {
      if (err instanceof AppError) {
        res.status(err.status).json(formatError(err.code, err.message, err.details));
        return;
      }

      const anyErr = /** @type {any} */ (err);
      if (anyErr?.type === "entity.too.large") {
        res.status(413).json(formatError("too_large", "Request body exceeds 20 KB limit."));
        return;
      }

      if (anyErr?.type === "entity.parse.failed" || err instanceof SyntaxError) {
        res.status(400).json(formatError("invalid_json", "Malformed JSON request body."));
        return;
      }

      logger.error({ err }, "Unhandled server error");
      res.status(500).json(formatError("internal_error", "An unexpected error occurred."));
    },
  );

  return app;
}
