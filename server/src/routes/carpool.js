// @ts-check
import { Router } from "express";
import { withTransaction } from "../db.js";
import { AppError } from "../errors.js";
import {
  cityAndIdParamSchema,
  cityParamSchema,
  createCarpoolSchema,
  parseOrThrow,
} from "../schemas.js";

/**
 * @typedef {object} CarpoolAcceptanceDto
 * @property {string} riderName
 * @property {string} riderEmail
 * @property {string} acceptedAt
 */

/**
 * @typedef {object} CarpoolRequestDto
 * @property {string} id
 * @property {string} riderName
 * @property {string} [riderEmail]
 * @property {string} pickupNodeId
 * @property {string} destinationNodeId
 * @property {string} departureAt
 * @property {number} seatsAvailable
 * @property {string} note
 * @property {string} createdAt
 * @property {number} acceptedCount
 * @property {CarpoolAcceptanceDto[]} acceptedBy
 * @property {boolean} isMine
 * @property {boolean} hasJoined
 */

/**
 * Query open rides for a city, applying privacy rules for viewerUserId.
 * @param {import("pg").Pool | import("pg").PoolClient} db
 * @param {string} cityId
 * @param {string} viewerUserId
 * @returns {Promise<CarpoolRequestDto[]>}
 */
async function listOpenRides(db, cityId, viewerUserId) {
  const ridesResult = await db.query(
    `SELECT
       cr.id,
       cr.driver_id,
       u.name AS driver_name,
       u.email AS driver_email,
       cr.pickup_node_id,
       cr.destination_node_id,
       cr.departure_at,
       cr.seats_total,
       cr.note,
       cr.created_at,
       COUNT(ca.rider_id)::int AS accepted_count,
       BOOL_OR(ca.rider_id = $2) AS has_joined
     FROM carpool_requests cr
     JOIN users u ON u.id = cr.driver_id
     LEFT JOIN carpool_acceptances ca ON ca.request_id = cr.id
     WHERE cr.city_id = $1
       AND cr.status = 'open'
       AND cr.departure_at >= now() - interval '30 minutes'
     GROUP BY cr.id, u.name, u.email
     ORDER BY cr.created_at DESC
     LIMIT 100`,
    [cityId, viewerUserId],
  );

  const ownedRideIds = ridesResult.rows
    .filter((row) => row.driver_id === viewerUserId)
    .map((row) => row.id);

  /** @type {Map<string, CarpoolAcceptanceDto[]>} */
  const acceptancesByRide = new Map();

  if (ownedRideIds.length > 0) {
    const accResult = await db.query(
      `SELECT
         ca.request_id,
         u.name AS rider_name,
         u.email AS rider_email,
         ca.accepted_at
       FROM carpool_acceptances ca
       JOIN users u ON u.id = ca.rider_id
       WHERE ca.request_id = ANY($1::uuid[])
       ORDER BY ca.accepted_at ASC`,
      [ownedRideIds],
    );

    for (const acc of accResult.rows) {
      const list = acceptancesByRide.get(acc.request_id) ?? [];
      list.push({
        riderName: acc.rider_name,
        riderEmail: acc.rider_email,
        acceptedAt: new Date(acc.accepted_at).toISOString(),
      });
      acceptancesByRide.set(acc.request_id, list);
    }
  }

  return ridesResult.rows.map((row) => {
    const isMine = row.driver_id === viewerUserId;
    const hasJoined = Boolean(row.has_joined);

    /** @type {CarpoolRequestDto} */
    const dto = {
      id: row.id,
      riderName: row.driver_name,
      pickupNodeId: row.pickup_node_id,
      destinationNodeId: row.destination_node_id,
      departureAt: new Date(row.departure_at).toISOString(),
      seatsAvailable: row.seats_total,
      note: row.note,
      createdAt: new Date(row.created_at).toISOString(),
      acceptedCount: row.accepted_count,
      acceptedBy: isMine ? (acceptancesByRide.get(row.id) ?? []) : [],
      isMine,
      hasJoined,
    };

    if (isMine || hasJoined) {
      dto.riderEmail = row.driver_email;
    }

    return dto;
  });
}

/**
 * Create carpool router.
 * @param {import("pg").Pool} pool
 * @param {import("express").RequestHandler} requireAuth
 * @param {{ carpoolJoinEnabled?: boolean }} [options]
 * @returns {import("express").Router}
 */
export function createCarpoolRouter(pool, requireAuth, options = {}) {
  const carpoolJoinEnabled = options.carpoolJoinEnabled ?? true;
  const router = Router();
  router.use(requireAuth);

  router.get("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);
    const requests = await listOpenRides(pool, city, user.id);
    res.status(200).json({ requests });
  });

  router.post("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const body = parseOrThrow(createCarpoolSchema, req.body);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const departureMs = new Date(body.departureAt).getTime();
    const nowMs = Date.now();
    if (departureMs < nowMs - 5 * 60 * 1000) {
      throw new AppError(
        400,
        "validation_failed",
        "Departure time cannot be more than 5 minutes in the past.",
      );
    }
    if (departureMs > nowMs + 7 * 24 * 60 * 60 * 1000) {
      throw new AppError(
        400,
        "validation_failed",
        "Departure time cannot be more than 7 days in the future.",
      );
    }

    const createdId = await withTransaction(pool, async (client) => {
      // Serialize per-user open ride creation to enforce the 5-ride cap under concurrency.
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`carpool-cap:${user.id}`]);

      const countResult = await client.query(
        `SELECT COUNT(*)::int AS open_count
         FROM carpool_requests
         WHERE driver_id = $1
           AND status = 'open'
           AND departure_at > now()`,
        [user.id],
      );

      if (countResult.rows[0].open_count >= 5) {
        throw new AppError(
          409,
          "too_many_open_requests",
          "You can have at most 5 open future carpool rides at a time.",
        );
      }

      const insertResult = await client.query(
        `INSERT INTO carpool_requests
           (city_id, driver_id, pickup_node_id, destination_node_id, departure_at, seats_total, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          city,
          user.id,
          body.pickupNodeId,
          body.destinationNodeId,
          body.departureAt,
          body.seatsAvailable,
          body.note,
        ],
      );

      return insertResult.rows[0].id;
    });

    const requests = await listOpenRides(pool, city, user.id);
    const request = requests.find((item) => item.id === createdId) ?? null;
    res.status(201).json({ request, requests });
  });

  router.post("/:city/:id/accept", async (req, res) => {
    if (!carpoolJoinEnabled) {
      throw new AppError(
        403,
        "carpool_paused",
        "Carpool registration is paused while safety verification is being finalized.",
      );
    }
    const { city, id } = parseOrThrow(cityAndIdParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    await withTransaction(pool, async (client) => {
      const rideResult = await client.query(
        `SELECT id, driver_id, departure_at, seats_total, status
         FROM carpool_requests
         WHERE id = $1 AND city_id = $2
         FOR UPDATE`,
        [id, city],
      );

      const ride = rideResult.rows[0];
      if (!ride || ride.status !== "open") {
        throw new AppError(404, "not_found", "Carpool ride not found or no longer open.");
      }

      if (ride.driver_id === user.id) {
        throw new AppError(400, "own_ride", "You cannot join your own carpool ride.");
      }

      if (new Date(ride.departure_at).getTime() <= Date.now()) {
        throw new AppError(409, "already_departed", "This carpool ride has already departed.");
      }

      const existingAcceptance = await client.query(
        `SELECT 1 FROM carpool_acceptances
         WHERE request_id = $1 AND rider_id = $2`,
        [id, user.id],
      );
      if (existingAcceptance.rowCount && existingAcceptance.rowCount > 0) {
        throw new AppError(409, "already_joined", "You have already joined this carpool ride.");
      }

      const countResult = await client.query(
        `SELECT COUNT(*)::int AS accepted_count
         FROM carpool_acceptances
         WHERE request_id = $1`,
        [id],
      );
      if (countResult.rows[0].accepted_count >= ride.seats_total) {
        throw new AppError(409, "ride_full", "This carpool ride is already full.");
      }

      await client.query(
        `INSERT INTO carpool_acceptances (request_id, rider_id)
         VALUES ($1, $2)`,
        [id, user.id],
      );
    });

    const requests = await listOpenRides(pool, city, user.id);
    res.status(200).json({ requests });
  });

  router.delete("/:city/:id/accept", async (req, res) => {
    const { city, id } = parseOrThrow(cityAndIdParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const rideResult = await pool.query(
      "SELECT id FROM carpool_requests WHERE id = $1 AND city_id = $2",
      [id, city],
    );
    if (rideResult.rowCount === 0) {
      throw new AppError(404, "not_found", "Carpool ride not found.");
    }

    await pool.query("DELETE FROM carpool_acceptances WHERE request_id = $1 AND rider_id = $2", [
      id,
      user.id,
    ]);

    const requests = await listOpenRides(pool, city, user.id);
    res.status(200).json({ requests });
  });

  router.delete("/:city/:id", async (req, res) => {
    const { city, id } = parseOrThrow(cityAndIdParamSchema, req.params);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const rideResult = await pool.query(
      "SELECT id, driver_id, status FROM carpool_requests WHERE id = $1 AND city_id = $2",
      [id, city],
    );
    const ride = rideResult.rows[0];
    if (!ride || ride.status !== "open") {
      throw new AppError(404, "not_found", "Carpool ride not found.");
    }

    if (ride.driver_id !== user.id) {
      throw new AppError(403, "forbidden", "Only the driver can cancel this ride.");
    }

    await pool.query("UPDATE carpool_requests SET status = 'cancelled' WHERE id = $1", [id]);

    const requests = await listOpenRides(pool, city, user.id);
    res.status(200).json({ requests });
  });

  return router;
}
