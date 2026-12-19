// @ts-check
import { Router } from "express";
import { withTransaction } from "../db.js";
import { AppError } from "../errors.js";
import {
  cityAndIdParamSchema,
  cityParamSchema,
  createSavedRouteSchema,
  parseOrThrow,
} from "../schemas.js";

/**
 * @typedef {object} SavedRouteDto
 * @property {string} id
 * @property {string} label
 * @property {string} originId
 * @property {string} destinationId
 * @property {string} preference
 * @property {string} observedCrowd
 * @property {string} createdAt
 * @property {string} lastUsedAt
 */

/**
 * List saved routes for a user in a city, newest-used first.
 * @param {import("pg").Pool | import("pg").PoolClient} db
 * @param {string} userId
 * @param {string} cityId
 * @returns {Promise<SavedRouteDto[]>}
 */
async function listSavedRoutes(db, userId, cityId) {
  const result = await db.query(
    `SELECT id, label, origin_id, destination_id, preference, observed_crowd, created_at, last_used_at
     FROM saved_routes
     WHERE user_id = $1 AND city_id = $2
     ORDER BY last_used_at DESC
     LIMIT 50`,
    [userId, cityId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    label: row.label,
    originId: row.origin_id,
    destinationId: row.destination_id,
    preference: row.preference,
    observedCrowd: row.observed_crowd,
    createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: new Date(row.last_used_at).toISOString(),
  }));
}

/**
 * Create saved routes router.
 * @param {import("pg").Pool} pool
 * @param {import("express").RequestHandler} requireAuth
 * @returns {import("express").Router}
 */
export function createSavedRoutesRouter(pool, requireAuth) {
  const router = Router();
  router.use(requireAuth);

  router.get("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);
    const routes = await listSavedRoutes(pool, user.id, city);
    res.status(200).json({ routes });
  });

  router.post("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const body = parseOrThrow(createSavedRouteSchema, req.body);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const routes = await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO saved_routes
           (user_id, city_id, label, origin_id, destination_id, preference, observed_crowd, last_used_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (user_id, city_id, origin_id, destination_id, preference, observed_crowd)
         DO UPDATE SET
           label = EXCLUDED.label,
           last_used_at = now()`,
        [
          user.id,
          city,
          body.label,
          body.originId,
          body.destinationId,
          body.preference,
          body.observedCrowd,
        ],
      );

      // Keep at most 50 routes per user and city, dropping the least recently used.
      await client.query(
        `DELETE FROM saved_routes
         WHERE id IN (
           SELECT id FROM saved_routes
           WHERE user_id = $1 AND city_id = $2
           ORDER BY last_used_at DESC
           OFFSET 50
         )`,
        [user.id, city],
      );

      return listSavedRoutes(client, user.id, city);
    });

    res.status(201).json({ routes });
  });

  router.post("/:city/:id/use", async (req, res) => {
    const { city, id } = parseOrThrow(cityAndIdParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const updated = await pool.query(
      `UPDATE saved_routes
       SET last_used_at = now()
       WHERE id = $1 AND user_id = $2 AND city_id = $3
       RETURNING id`,
      [id, user.id, city],
    );

    if (updated.rowCount === 0) {
      throw new AppError(404, "not_found", "Saved route not found.");
    }

    const routes = await listSavedRoutes(pool, user.id, city);
    res.status(200).json({ routes });
  });

  router.delete("/:city/:id", async (req, res) => {
    const { city, id } = parseOrThrow(cityAndIdParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const deleted = await pool.query(
      `DELETE FROM saved_routes
       WHERE id = $1 AND user_id = $2 AND city_id = $3
       RETURNING id`,
      [id, user.id, city],
    );

    if (deleted.rowCount === 0) {
      throw new AppError(404, "not_found", "Saved route not found.");
    }

    const routes = await listSavedRoutes(pool, user.id, city);
    res.status(200).json({ routes });
  });

  return router;
}
