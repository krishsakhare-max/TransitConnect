// @ts-check
import { Router } from "express";
import { cityParamSchema, parseOrThrow } from "../schemas.js";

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
 * Create live alerts router.
 * @param {import("express").RequestHandler} requireAuth
 * @returns {import("express").Router}
 */
export function createAlertsRouter(requireAuth) {
  const router = Router();
  router.use(requireAuth);

  router.get("/:city", async (req, res) => {
    const { city } = parseOrThrow(cityParamSchema, req.params);
    const force = req.query.refresh === "1";

    const cached = cache.get(city);
    if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      res.status(200).json({
        alerts: cached.alerts,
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
      const alerts = parseRssItems(xml, city);
      const now = Date.now();
      cache.set(city, { fetchedAt: now, alerts });

      res.status(200).json({
        alerts,
        source: "live",
        updatedAt: new Date(now).toISOString(),
      });
    } catch {
      if (cached) {
        res.status(200).json({
          alerts: cached.alerts,
          source: "cached",
          updatedAt: new Date(cached.fetchedAt).toISOString(),
        });
        return;
      }
      res.status(200).json({
        alerts: [],
        source: "unavailable",
        updatedAt: new Date().toISOString(),
      });
    }
  });

  return router;
}
