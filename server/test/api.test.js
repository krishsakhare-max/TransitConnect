// @ts-check
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { runMigrations } from "../src/migrate.js";

const testConfig = loadConfig({
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/transit_connect_test",
  JWT_SECRET: process.env.JWT_SECRET ?? "test-jwt-secret-that-is-at-least-32-characters-long",
  NODE_ENV: "test",
  PORT: "8787",
  CORS_ORIGINS: "http://localhost:5173",
  DATABASE_SSL: "false",
  CSP_MODE: "enforce",
  LOG_LEVEL: "silent",
  MIGRATE_ON_START: "true",
});

const pool = createPool(testConfig);
const app = createApp(pool, testConfig, { disableRateLimit: true });

const futureIso = (minutesAhead) => new Date(Date.now() + minutesAhead * 60 * 1000).toISOString();

async function registerUser(name, email, password = "password123") {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send({ name, email, password });
  return { agent, res };
}

beforeAll(async () => {
  await runMigrations(pool);
});

beforeEach(async () => {
  await pool.query(
    "TRUNCATE TABLE carpool_acceptances, carpool_requests, saved_routes, users RESTART IDENTITY CASCADE",
  );
});

afterAll(async () => {
  await pool.end();
});

describe("Health & Security", () => {
  it("GET /api/health returns ok: true", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it("rejects malformed JSON with 400 invalid_json", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_json");
  });

  it("blocks cross-origin state-changing requests with 403 bad_origin", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: "a@b.com", password: "password123" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("bad_origin");
  });

  it("returns 401 on every protected route when unauthenticated", async () => {
    const checks = [
      request(app).get("/api/auth/me"),
      request(app).get("/api/carpool/bangalore"),
      request(app).post("/api/carpool/bangalore").send({}),
      request(app).post("/api/carpool/bangalore/00000000-0000-4000-8000-000000000001/accept"),
      request(app).delete("/api/carpool/bangalore/00000000-0000-4000-8000-000000000001/accept"),
      request(app).delete("/api/carpool/bangalore/00000000-0000-4000-8000-000000000001"),
      request(app).get("/api/saved-routes/bangalore"),
      request(app).post("/api/saved-routes/bangalore").send({}),
      request(app).post("/api/saved-routes/bangalore/00000000-0000-4000-8000-000000000001/use"),
      request(app).delete("/api/saved-routes/bangalore/00000000-0000-4000-8000-000000000001"),
    ];

    const results = await Promise.all(checks);
    for (const res of results) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("unauthorized");
    }
  });
});

describe("Auth", () => {
  it("supports register, me, logout, and login", async () => {
    const agent = request.agent(app);
    const reg = await agent.post("/api/auth/register").send({
      name: "Asha",
      email: "  Asha@Example.com ",
      password: "password123",
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user).toMatchObject({ name: "Asha", email: "asha@example.com" });
    expect(reg.body.user.password_hash).toBeUndefined();

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("asha@example.com");

    const logout = await agent.post("/api/auth/logout");
    expect(logout.status).toBe(204);

    const meAfter = await agent.get("/api/auth/me");
    expect(meAfter.status).toBe(401);

    const login = await agent.post("/api/auth/login").send({
      email: "ASHA@EXAMPLE.COM",
      password: "password123",
    });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe("asha@example.com");
  });

  it("rejects duplicate email case-insensitively with 409 email_taken", async () => {
    await registerUser("Asha", "asha@example.com");
    const dup = await registerUser("Asha Two", "ASHA@example.com");
    expect(dup.res.status).toBe(409);
    expect(dup.res.body.error.code).toBe("email_taken");
  });

  it("prevents account enumeration with identical 401 message", async () => {
    await registerUser("Asha", "asha@example.com", "password123");

    const wrongPass = await request(app)
      .post("/api/auth/login")
      .send({ email: "asha@example.com", password: "wrong-password" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "wrong-password" });

    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body.error.message).toBe("Incorrect email or password.");
    expect(unknownEmail.body.error.message).toBe(wrongPass.body.error.message);
  });

  it("returns 400 validation_failed on invalid register input", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ name: "", email: "not-an-email", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_failed");
  });
});

describe("Carpool", () => {
  it("enforces privacy: email hidden until joined, driver sees riders", async () => {
    const { agent: driver } = await registerUser("Driver", "driver@example.com");
    const { agent: rider } = await registerUser("Rider", "rider@example.com");

    const created = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "whitefield",
      departureAt: futureIso(60),
      seatsAvailable: 2,
      note: "Via Indiranagar",
    });
    expect(created.status).toBe(201);
    const rideId = created.body.request.id;
    expect(created.body.request.riderEmail).toBe("driver@example.com");
    expect(created.body.request.isMine).toBe(true);

    // Before joining, rider cannot see driver's email
    const beforeJoin = await rider.get("/api/carpool/bangalore");
    expect(beforeJoin.status).toBe(200);
    expect(beforeJoin.body.requests[0].riderEmail).toBeUndefined();
    expect(beforeJoin.body.requests[0].hasJoined).toBe(false);

    // City scoping: ahmedabad should be empty
    const otherCity = await rider.get("/api/carpool/ahmedabad");
    expect(otherCity.status).toBe(200);
    expect(otherCity.body.requests).toHaveLength(0);

    // Join ride
    const joined = await rider.post(`/api/carpool/bangalore/${rideId}/accept`);
    expect(joined.status).toBe(200);
    expect(joined.body.requests[0].riderEmail).toBe("driver@example.com");
    expect(joined.body.requests[0].hasJoined).toBe(true);
    expect(joined.body.requests[0].acceptedBy).toEqual([]);

    // Driver sees accepted rider list
    const driverView = await driver.get("/api/carpool/bangalore");
    expect(driverView.body.requests[0].acceptedCount).toBe(1);
    expect(driverView.body.requests[0].acceptedBy).toHaveLength(1);
    expect(driverView.body.requests[0].acceptedBy[0]).toMatchObject({
      riderName: "Rider",
      riderEmail: "rider@example.com",
    });
  });

  it("enforces own-ride, duplicate-join before fullness, full-ride, past-departure, and same-stop rules", async () => {
    const { agent: driver } = await registerUser("Driver", "driver@example.com");
    const { agent: r1 } = await registerUser("R1", "r1@example.com");
    const { agent: r2 } = await registerUser("R2", "r2@example.com");

    const sameStop = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "koramangala",
      departureAt: futureIso(60),
      seatsAvailable: 2,
    });
    expect(sameStop.status).toBe(400);

    const pastCreate = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "whitefield",
      departureAt: futureIso(-20),
      seatsAvailable: 2,
    });
    expect(pastCreate.status).toBe(400);

    const created = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "whitefield",
      departureAt: futureIso(60),
      seatsAvailable: 1,
    });
    const rideId = created.body.request.id;

    const ownJoin = await driver.post(`/api/carpool/bangalore/${rideId}/accept`);
    expect(ownJoin.status).toBe(400);
    expect(ownJoin.body.error.code).toBe("own_ride");

    const firstJoin = await r1.post(`/api/carpool/bangalore/${rideId}/accept`);
    expect(firstJoin.status).toBe(200);

    // Duplicate join checked BEFORE fullness
    const dupJoin = await r1.post(`/api/carpool/bangalore/${rideId}/accept`);
    expect(dupJoin.status).toBe(409);
    expect(dupJoin.body.error.code).toBe("already_joined");

    // Second rider sees ride_full
    const fullJoin = await r2.post(`/api/carpool/bangalore/${rideId}/accept`);
    expect(fullJoin.status).toBe(409);
    expect(fullJoin.body.error.code).toBe("ride_full");

    // Leave is idempotent
    const leave1 = await r1.delete(`/api/carpool/bangalore/${rideId}/accept`);
    expect(leave1.status).toBe(200);
    expect(leave1.body.requests[0].acceptedCount).toBe(0);
    const leave2 = await r1.delete(`/api/carpool/bangalore/${rideId}/accept`);
    expect(leave2.status).toBe(200);

    // Non-driver cannot cancel
    const badCancel = await r1.delete(`/api/carpool/bangalore/${rideId}`);
    expect(badCancel.status).toBe(403);

    // Driver can cancel
    const cancel = await driver.delete(`/api/carpool/bangalore/${rideId}`);
    expect(cancel.status).toBe(200);
    expect(cancel.body.requests).toHaveLength(0);
  });

  it("enforces per-user cap of 5 open future rides", async () => {
    const { agent: driver } = await registerUser("Driver", "driver@example.com");

    for (let i = 0; i < 5; i += 1) {
      const res = await driver.post("/api/carpool/bangalore").send({
        pickupNodeId: "koramangala",
        destinationNodeId: "whitefield",
        departureAt: futureIso(60 + i * 10),
        seatsAvailable: 2,
      });
      expect(res.status).toBe(201);
    }

    const sixth = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "whitefield",
      departureAt: futureIso(120),
      seatsAvailable: 2,
    });
    expect(sixth.status).toBe(409);
    expect(sixth.body.error.code).toBe("too_many_open_requests");
  });

  it("allows exactly one of five parallel joins for the last seat", async () => {
    const { agent: driver } = await registerUser("Driver", "driver@example.com");
    const created = await driver.post("/api/carpool/bangalore").send({
      pickupNodeId: "koramangala",
      destinationNodeId: "whitefield",
      departureAt: futureIso(60),
      seatsAvailable: 1,
    });
    const rideId = created.body.request.id;

    const riders = await Promise.all(
      [1, 2, 3, 4, 5].map((i) => registerUser(`Rider${i}`, `rider${i}@example.com`)),
    );

    const results = await Promise.all(
      riders.map(({ agent }) => agent.post(`/api/carpool/bangalore/${rideId}/accept`)),
    );

    const successes = results.filter((r) => r.status === 200);
    const fullErrors = results.filter((r) => r.status === 409 && r.body.error.code === "ride_full");

    expect(successes).toHaveLength(1);
    expect(fullErrors).toHaveLength(4);
  });

  it("hides expired rides (> 30m in the past) and blocks joining departed rides", async () => {
    const { agent: driver, res: regRes } = await registerUser("Driver", "driver@example.com");
    const { agent: rider } = await registerUser("Rider", "rider@example.com");
    const driverId = regRes.body.user.id;

    const departedInsert = await pool.query(
      `INSERT INTO carpool_requests
         (city_id, driver_id, pickup_node_id, destination_node_id, departure_at, seats_total)
       VALUES ('bangalore', $1, 'koramangala', 'whitefield', now() - interval '5 minutes', 2)
       RETURNING id`,
      [driverId],
    );
    const departedId = departedInsert.rows[0].id;

    const joinDeparted = await rider.post(`/api/carpool/bangalore/${departedId}/accept`);
    expect(joinDeparted.status).toBe(409);
    expect(joinDeparted.body.error.code).toBe("already_departed");

    await pool.query(
      `INSERT INTO carpool_requests
         (city_id, driver_id, pickup_node_id, destination_node_id, departure_at, seats_total)
       VALUES ('bangalore', $1, 'hebbal', 'airport', now() - interval '45 minutes', 2)`,
      [driverId],
    );

    const list = await driver.get("/api/carpool/bangalore");
    expect(list.status).toBe(200);
    expect(list.body.requests).toHaveLength(1);
    expect(list.body.requests[0].id).toBe(departedId);
  });
});

describe("Saved routes", () => {
  it("supports upsert, user isolation, use, delete, and enum validation", async () => {
    const { agent: u1 } = await registerUser("User1", "u1@example.com");
    const { agent: u2 } = await registerUser("User2", "u2@example.com");

    const invalid = await u1.post("/api/saved-routes/bangalore").send({
      label: "Work",
      originId: "indiranagar",
      destinationId: "whitefield",
      preference: "invalid_pref",
      observedCrowd: "medium",
    });
    expect(invalid.status).toBe(400);

    const created = await u1.post("/api/saved-routes/bangalore").send({
      label: "Work",
      originId: "indiranagar",
      destinationId: "whitefield",
      preference: "fastest",
      observedCrowd: "medium",
    });
    expect(created.status).toBe(201);
    expect(created.body.routes).toHaveLength(1);
    const routeId = created.body.routes[0].id;

    // Upsert updates label on conflict
    const upserted = await u1.post("/api/saved-routes/bangalore").send({
      label: "Morning Work",
      originId: "indiranagar",
      destinationId: "whitefield",
      preference: "fastest",
      observedCrowd: "medium",
    });
    expect(upserted.status).toBe(201);
    expect(upserted.body.routes).toHaveLength(1);
    expect(upserted.body.routes[0].label).toBe("Morning Work");

    // User isolation: u2 sees 0 routes and cannot use/delete u1's route
    const u2List = await u2.get("/api/saved-routes/bangalore");
    expect(u2List.body.routes).toHaveLength(0);
    const u2Use = await u2.post(`/api/saved-routes/bangalore/${routeId}/use`);
    expect(u2Use.status).toBe(404);
    const u2Delete = await u2.delete(`/api/saved-routes/bangalore/${routeId}`);
    expect(u2Delete.status).toBe(404);

    // u1 can use and delete
    const useRes = await u1.post(`/api/saved-routes/bangalore/${routeId}/use`);
    expect(useRes.status).toBe(200);

    const delRes = await u1.delete(`/api/saved-routes/bangalore/${routeId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.routes).toHaveLength(0);
  });
});
