// @ts-check
import { resolveMx } from "node:dns/promises";
import { Router } from "express";
import {
  clearSessionCookie,
  DUMMY_PASSWORD_HASH,
  hashPassword,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from "../auth.js";
import { AppError } from "../errors.js";
import { loginSchema, parseOrThrow, registerSchema } from "../schemas.js";

const BLOCKED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "localhost",
  "invalid",
  "mailinator.com",
  "tempmail.com",
  "temp-mail.org",
  "guerrillamail.com",
  "guerrillamail.net",
  "yopmail.com",
  "10minutemail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "dispostable.com",
  "fakeinbox.com",
  "throwawaymail.com",
  "mohmal.com",
  "maildrop.cc",
]);

/**
 * Reject disposable, reserved, and non-existent email domains (no MX records).
 * @param {string} email
 * @param {string} nodeEnv
 */
async function assertRealEmailDomain(email, nodeEnv) {
  if (nodeEnv === "test") return;

  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (!domain || BLOCKED_EMAIL_DOMAINS.has(domain) || domain.endsWith(".local")) {
    throw new AppError(
      400,
      "invalid_email_domain",
      "Please enter a real email address (disposable or test domains are not allowed).",
    );
  }

  try {
    const mxRecords = await Promise.race([
      resolveMx(domain),
      new Promise((_, reject) =>
        setTimeout(() => reject(Object.assign(new Error("DNS timeout"), { code: "ETIMEOUT" })), 3000),
      ),
    ]);
    if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
      throw new AppError(
        400,
        "invalid_email_domain",
        "That email domain cannot receive mail. Please enter a real email address.",
      );
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    const code = /** @type {any} */ (err)?.code;
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "ENOTIMP") {
      throw new AppError(
        400,
        "invalid_email_domain",
        "That email domain does not exist. Please enter a real email address.",
      );
    }
  }
}

/**
 * Create authentication router.
 * @param {import("pg").Pool} pool
 * @param {import("../config.js").AppConfig} config
 * @param {import("express").RequestHandler} requireAuth
 * @returns {import("express").Router}
 */
export function createAuthRouter(pool, config, requireAuth) {
  const router = Router();

  router.post("/register", async (req, res) => {
    const { name, email, password } = parseOrThrow(registerSchema, req.body);
    await assertRealEmailDomain(email, config.nodeEnv);
    const passwordHash = await hashPassword(password);

    try {
      const result = await pool.query(
        `INSERT INTO users (name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, name, email`,
        [name, email, passwordHash],
      );
      const user = result.rows[0];
      const token = signSessionToken(user.id, config.jwtSecret);
      setSessionCookie(res, token, config.nodeEnv);
      res.status(201).json({ user });
    } catch (error) {
      if (/** @type {any} */ (error)?.code === "23505") {
        throw new AppError(409, "email_taken", "An account with this email already exists.");
      }
      throw error;
    }
  });

  router.post("/login", async (req, res) => {
    const { email, password } = parseOrThrow(loginSchema, req.body);

    const result = await pool.query(
      "SELECT id, name, email, password_hash FROM users WHERE lower(email) = $1",
      [email],
    );
    const row = result.rows[0];

    const hashToCompare = row ? row.password_hash : DUMMY_PASSWORD_HASH;
    const isMatch = await verifyPassword(password, hashToCompare);

    if (!row || !isMatch) {
      throw new AppError(401, "unauthorized", "Incorrect email or password.");
    }

    const user = { id: row.id, name: row.name, email: row.email };
    const token = signSessionToken(user.id, config.jwtSecret);
    setSessionCookie(res, token, config.nodeEnv);
    res.status(200).json({ user });
  });

  router.post("/logout", (_req, res) => {
    clearSessionCookie(res, config.nodeEnv);
    res.status(204).end();
  });

  router.get("/me", requireAuth, (req, res) => {
    const u = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);
    const isAdmin = Boolean(config.adminEmail && u.email.toLowerCase() === config.adminEmail);
    res.status(200).json({ user: { ...u, isAdmin } });
  });

  return router;
}
