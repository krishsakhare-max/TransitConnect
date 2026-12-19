// @ts-check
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
    res.status(200).json({ user: /** @type {any} */ (req).user });
  });

  return router;
}
