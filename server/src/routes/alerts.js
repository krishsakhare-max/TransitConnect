// @ts-check
import { Router } from "express";
import { cityParamSchema, parseOrThrow, reportAlertSchema } from "../schemas.js";

const REQUIRED_ALERT_REPORTS = 5;

const CACHE_TTL_MS = 10 * 60 * 1000;

const CITY_RSS_QUERIES = {
  ahmedabad:
    "https://news.google.com/rss/search?q=%22Ahmedabad+Metro%22+OR+%22Janmarg+BRTS%22+OR+%22AMTS+bus%22&hl=en-IN&gl=IN&ceid=IN:en",
  bangalore:
    "https://news.google.com/rss/search?q=%22Namma+Metro%22+OR+%22BMTC+bus%22&hl=en-IN&gl=IN&ceid=IN:en",
};

const LINE_PATTERNS = {
  ahmedabad: [
    { regex: /\bblue\s*line\b/i, label: "Blue Line" },
    { regex: /\bred\s*line\b/i, label: "Red Line" },
    { regex: /\byellow\s*line\b/i, label: "Yellow Line" },
    { regex: /\bmetro\b|\bgmrc\b/i, label: "Ahmedabad Metro" },
    { regex: /\bbrts\b|\bjanmarg\b/i, label: "Janmarg BRTS" },
    { regex: /\bamts\b/i, label: "AMTS Bus" },
  ],
  bangalore: [
    { regex: /\bpurple\s*line\b/i, label: "Purple Line" },
    { regex: /\bgreen\s*line\b/i, label: "Green Line" },
    { regex: /\byellow\s*line\b/i, label: "Yellow Line" },
    { regex: /\bpink\s*line\b/i, label: "Pink Line" },
    { regex: /\bnamma\s*metro\b|\bbmrcl\b/i, label: "Namma Metro" },
    { regex: /\bbmtc\b/i, label: "BMTC Bus" },
  ],
};

/** @type {Map<string, { fetchedAt: number, alerts: any[] }>} */
const cache = new Map();

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function classifySeverity(text) {
  if (
    /\b(delay|delayed|halt|halted|suspend|suspended|closed|breakdown|strike|accident|disrupt|cancel)/i.test(
      text,
    )
  ) {
    return "high";
  }
  if (/\b(divert|diversion|maintenance|schedule|timing|crowd|traffic|shut|restrict)/i.test(text)) {
    return "medium";
  }
  return "low";
}

function extractLines(text, city) {
  const patterns = LINE_PATTERNS[city] ?? [];
  const matched = [];
  for (const p of patterns) {
    if (p.regex.test(text) && !matched.includes(p.label)) {
      matched.push(p.label);
    }
  }
  return matched.length > 0
    ? matched
    : [city === "ahmedabad" ? "Ahmedabad Transit" : "Bengaluru Transit"];
}

function parseRssItems(xml, city) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "";
    const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? "";
    const pubDateRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "";
    const sourceRaw = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "";

    const fullTitle = decodeEntities(titleRaw);
    if (!fullTitle) continue;

    const source = decodeEntities(sourceRaw);
    const cleanTitle =
      source && fullTitle.endsWith(` - ${source}`)
        ? fullTitle.slice(0, -` - ${source}`.length).trim()
        : fullTitle;

    const publishedAt = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const publishedIso = Number.isNaN(publishedAt.getTime())
      ? new Date().toISOString()
      : publishedAt.toISOString();

    items.push({
      id: `live-${city}-${items.length + 1}`,
      title: cleanTitle,
      description: source ? `Reported by ${source}` : "Live transit update",
      severity: classifySeverity(cleanTitle),
      affectedLines: extractLines(cleanTitle, city),
      publishedAt: publishedIso,
      url: linkRaw.trim(),
      isLive: true,
    });
  }

  return items
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, 15);
}

/**
 * Fetch community-reported alerts that have reached the 5-user threshold in the last 6 hours.
 * @param {import("pg").Pool} pool
 * @param {string} city
 */
async function getVerifiedCommunityAlerts(pool, city) {
  const result = await pool.query(
    `WITH counts AS (
       SELECT
         location_key,
         COUNT(DISTINCT user_id)::int AS report_count,
         MAX(created_at) AS latest_at
       FROM community_alert_reports
       WHERE city_id = $1
         AND created_at >= now() - interval '6 hours'
       GROUP BY location_key
       HAVING COUNT(DISTINCT user_id) >= $2
     ),
     latest_reports AS (
       SELECT DISTINCT ON (location_key)
         location_key,
         location_name,
         line_name,
         severity,
         title,
         description
       FROM community_alert_reports
       WHERE city_id = $1
         AND created_at >= now() - interval '6 hours'
       ORDER BY location_key, created_at DESC
     )
     SELECT
       c.location_key,
       c.report_count,
       c.latest_at,
       l.location_name,
       l.line_name,
       l.severity,
       l.title,
       l.description
     FROM counts c
     JOIN latest_reports l ON l.location_key = c.location_key
     ORDER BY c.latest_at DESC
     LIMIT 20`,
    [city, REQUIRED_ALERT_REPORTS],
  );

  return result.rows.map((row) => ({
    id: `community-${city}-${row.location_key}`,
    title: `${row.title} (${row.location_name})`,
    description: row.description
      ? `Verified by ${row.report_count} commuters at ${row.location_name} • ${row.description}`
      : `Verified by ${row.report_count} commuters at ${row.location_name}`,
    severity: row.severity,
    affectedLines: [row.line_name],
    publishedAt: new Date(row.latest_at).toISOString(),
    isLive: true,
    isCommunityVerified: true,
    reportCount: row.report_count,
  }));
}

/**
 * Create live alerts router.
 * @param {import("pg").Pool} pool
 * @param {import("express").RequestHandler} requireAuth
 * @returns {import("express").Router}
 */
export function createAlertsRouter(pool, requireAuth) {
  const router = Router();
  router.use(requireAuth);

  router.get("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const force = req.query.refresh === "1";

    const communityAlerts = await getVerifiedCommunityAlerts(pool, city);

    const cached = cache.get(city);
    if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      res.status(200).json({
        alerts: [...communityAlerts, ...cached.alerts],
        source: "live",
        updatedAt: new Date(cached.fetchedAt).toISOString(),
      });
      return;
    }

    const rssUrl = CITY_RSS_QUERIES[city];
    try {
      const response = await fetch(rssUrl, {
        headers: { "User-Agent": "TransitConnect/1.0" },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        throw new Error(`RSS HTTP ${response.status}`);
      }
      const xml = await response.text();
      const rssAlerts = parseRssItems(xml, city);
      const now = Date.now();
      cache.set(city, { fetchedAt: now, alerts: rssAlerts });

      res.status(200).json({
        alerts: [...communityAlerts, ...rssAlerts],
        source: "live",
        updatedAt: new Date(now).toISOString(),
      });
    } catch {
      if (cached) {
        res.status(200).json({
          alerts: [...communityAlerts, ...cached.alerts],
          source: "cached",
          updatedAt: new Date(cached.fetchedAt).toISOString(),
        });
        return;
      }
      res.status(200).json({
        alerts: communityAlerts,
        source: communityAlerts.length > 0 ? "live" : "unavailable",
        updatedAt: new Date().toISOString(),
      });
    }
  });

  router.post("/:city/report", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const body = parseOrThrow(reportAlertSchema, req.body);
    const user = /** @type {import("../auth.js").AuthUser} */ (/** @type {any} */ (req).user);

    const locationKey = body.locationName.trim().toLowerCase().replace(/\s+/g, " ");

    await pool.query(
      `INSERT INTO community_alert_reports
         (city_id, user_id, location_key, location_name, line_name, severity, title, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (city_id, location_key, user_id)
       DO UPDATE SET
         location_name = EXCLUDED.location_name,
         line_name = EXCLUDED.line_name,
         severity = EXCLUDED.severity,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         created_at = now()`,
      [
        city,
        user.id,
        locationKey,
        body.locationName,
        body.lineName,
        body.severity,
        body.title,
        body.description,
      ],
    );

    const countRes = await pool.query(
      `SELECT COUNT(DISTINCT user_id)::int AS report_count
       FROM community_alert_reports
       WHERE city_id = $1
         AND location_key = $2
         AND created_at >= now() - interval '6 hours'`,
      [city, locationKey],
    );

    const reportCount = countRes.rows[0]?.report_count ?? 1;
    res.status(201).json({
      verified: reportCount >= REQUIRED_ALERT_REPORTS,
      reportCount,
      requiredCount: REQUIRED_ALERT_REPORTS,
      locationName: body.locationName,
    });
  });

  return router;
}
