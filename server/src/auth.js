// @ts-check
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { AppError } from "./errors.js";

export const SESSION_COOKIE_NAME = "tc_session";
export const BCRYPT_COST = 12;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Precomputed bcrypt cost-12 hash used to equalize timing when email does not exist.
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync("transit-connect-dummy-password", BCRYPT_COST);

/**
 * @typedef {object} AuthUser
 * @property {string} id
 * @property {string} name
 * @property {string} email
 */

/**
 * Hash a plaintext password with bcrypt cost 12.
 * @param {string} password
 * @returns {Promise<string>}
 */
export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

/**
 * Verify a password against a bcrypt hash.
 * @param {string} password
 * @param {string} hash
 * @returns {Promise<boolean>}
 */
export function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

/**
 * Sign a 7-day HS256 JWT for a user id.
 * @param {string} userId
 * @param {string} jwtSecret
 * @returns {string}
 */
export function signSessionToken(userId, jwtSecret) {
  return jwt.sign({}, jwtSecret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: "7d",
  });
}

/**
 * Verify a session JWT and return the subject user id, or null.
 * @param {string} token
 * @param {string} jwtSecret
 * @returns {string | null}
 */
export function verifySessionToken(token, jwtSecret) {
  try {
    const payload = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
    if (typeof payload === "object" && payload && typeof payload.sub === "string") {
      return payload.sub;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Set the HttpOnly session cookie on the response.
 * @param {import("express").Response} res
 * @param {string} token
 * @param {"development" | "test" | "production"} nodeEnv
 */
export function setSessionCookie(res, token, nodeEnv) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: nodeEnv === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS,
  });
}

/**
 * Clear the session cookie on the response.
 * @param {import("express").Response} res
 * @param {"development" | "test" | "production"} nodeEnv
 */
export function clearSessionCookie(res, nodeEnv) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: nodeEnv === "production",
    sameSite: "lax",
    path: "/",
  });
}

/**
 * Express middleware that authenticates the caller via tc_session cookie and reloads the user from Postgres.
 * @param {import("pg").Pool} pool
 * @param {import("./config.js").AppConfig} config
 * @returns {import("express").RequestHandler}
 */
export function createRequireAuth(pool, config) {
  return async (req, _res, next) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token || typeof token !== "string") {
      throw new AppError(401, "unauthorized", "Authentication required");
    }

    const userId = verifySessionToken(token, config.jwtSecret);
    if (!userId) {
      throw new AppError(401, "unauthorized", "Invalid or expired session");
    }

    const result = await pool.query("SELECT id, name, email FROM users WHERE id = $1", [userId]);
    const user = result.rows[0];
    if (!user) {
      throw new AppError(401, "unauthorized", "Session user no longer exists");
    }

    /** @type {any} */ (req).user = user;
    next();
  };
}
