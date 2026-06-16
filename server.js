import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const dataDir = join(__dirname, ".data");
const dataFile = join(dataDir, "transit-backend.json");
const port = Number(process.env.PORT || 8787);

const defaultState = {
  carpool: {},
  savedRoutes: {},
};

const sendJson = (res, statusCode, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(body);
};

const readBody = async (req) => {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
};

const readState = async () => {
  try {
    const raw = await readFile(dataFile, "utf8");
    const parsed = JSON.parse(raw);
    return {
      carpool: parsed.carpool ?? {},
      savedRoutes: parsed.savedRoutes ?? {},
    };
  } catch {
    return JSON.parse(JSON.stringify(defaultState));
  }
};

const writeState = async (state) => {
  await mkdir(dataDir, { recursive: true });
  await writeFile(dataFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
};

const normalizeCarpoolRequest = (request) => ({
  ...request,
  acceptedBy: Array.isArray(request.acceptedBy) ? request.acceptedBy : [],
});

const sortByRecentCarpool = (requests) =>
  [...requests].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );

const sortByRecentRoutes = (routes) =>
  [...routes].sort(
    (left, right) => new Date(right.lastUsedAt).getTime() - new Date(left.lastUsedAt).getTime(),
  );

const upsertRoute = (routes, nextRoute) => {
  const existingIndex = routes.findIndex(
    (route) =>
      route.id === nextRoute.id ||
      (route.originId === nextRoute.originId &&
        route.destinationId === nextRoute.destinationId &&
        route.preference === nextRoute.preference &&
        route.observedCrowd === nextRoute.observedCrowd),
  );

  if (existingIndex >= 0) {
    const nextRoutes = [...routes];
    nextRoutes[existingIndex] = {
      ...nextRoutes[existingIndex],
      ...nextRoute,
      id: nextRoutes[existingIndex].id,
      createdAt: nextRoutes[existingIndex].createdAt ?? nextRoute.createdAt,
    };
    return nextRoutes;
  }

  return [nextRoute, ...routes];
};

const withCors = (res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
};

const handler = async (req, res) => {
  withCors(res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const segments = url.pathname.split("/").filter(Boolean);

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (segments[0] !== "api") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  const state = await readState();

  if (segments[1] === "carpool" && segments[2]) {
    const cityId = segments[2];
    const current = sortByRecentCarpool(
      (state.carpool[cityId] ?? []).map(normalizeCarpoolRequest),
    );

    if (req.method === "GET" && segments.length === 3) {
      sendJson(res, 200, { requests: current });
      return;
    }

    if (req.method === "POST" && segments.length === 3) {
      const request = normalizeCarpoolRequest(await readBody(req));
      const nextRequests = sortByRecentCarpool([
        request,
        ...current.filter((item) => item.id !== request.id),
      ]).slice(0, 20);
      state.carpool[cityId] = nextRequests;
      await writeState(state);
      sendJson(res, 200, { requests: nextRequests });
      return;
    }

    if (req.method === "POST" && segments.length === 5 && segments[4] === "accept") {
      const requestId = segments[3];
      const acceptance = await readBody(req);
      const nextRequests = current.map((request) =>
        request.id === requestId
          ? {
              ...request,
              acceptedBy: [
                ...request.acceptedBy,
                {
                  riderName: acceptance.riderName,
                  riderEmail: acceptance.riderEmail,
                  acceptedAt: acceptance.acceptedAt ?? new Date().toISOString(),
                },
              ],
            }
          : request,
      );
      state.carpool[cityId] = sortByRecentCarpool(nextRequests).slice(0, 20);
      await writeState(state);
      sendJson(res, 200, { requests: state.carpool[cityId] });
      return;
    }
  }

  if (segments[1] === "saved-routes" && segments[2]) {
    const cityId = segments[2];
    const current = sortByRecentRoutes(state.savedRoutes[cityId] ?? []);

    if (req.method === "GET" && segments.length === 3) {
      sendJson(res, 200, { routes: current });
      return;
    }

    if (req.method === "POST" && segments.length === 3) {
      const route = await readBody(req);
      const nextRoute = {
        ...route,
        lastUsedAt: route.lastUsedAt ?? new Date().toISOString(),
        createdAt: route.createdAt ?? new Date().toISOString(),
      };
      const nextRoutes = sortByRecentRoutes(upsertRoute(current, nextRoute));
      state.savedRoutes[cityId] = nextRoutes.slice(0, 50);
      await writeState(state);
      sendJson(res, 200, { routes: state.savedRoutes[cityId] });
      return;
    }

    if (req.method === "POST" && segments.length === 5 && segments[4] === "use") {
      const routeId = segments[3];
      const nextRoutes = sortByRecentRoutes(
        current.map((route) =>
          route.id === routeId
            ? {
                ...route,
                lastUsedAt: new Date().toISOString(),
              }
            : route,
        ),
      );
      state.savedRoutes[cityId] = nextRoutes;
      await writeState(state);
      sendJson(res, 200, { routes: nextRoutes });
      return;
    }
  }

  sendJson(res, 404, { error: "Not found" });
};

createServer((req, res) => {
  void handler(req, res).catch((error) => {
    console.error("Backend error:", error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Internal server error" });
      return;
    }

    res.end();
  });
}).listen(port, () => {
  console.log(`Transit backend listening on http://localhost:${port}`);
});
