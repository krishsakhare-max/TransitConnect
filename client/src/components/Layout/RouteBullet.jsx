const LINE_COLOR_MAP = [
  { test: /\bblue\b/i, color: "#1d70b8", code: "B", textColor: "#ffffff" },
  { test: /\bred\b/i, color: "#d4351c", code: "R", textColor: "#ffffff" },
  { test: /\byellow\b/i, color: "#eab308", code: "Y", textColor: "#111111" },
  { test: /\bpurple\b/i, color: "#7b2cbf", code: "P", textColor: "#ffffff" },
  { test: /\bgreen\b/i, color: "#0b7c67", code: "G", textColor: "#ffffff" },
  { test: /\bpink\b/i, color: "#c23b75", code: "PK", textColor: "#ffffff" },
  { test: /\bbrts\b|\bjanmarg\b/i, color: "#d97706", code: "BRTS", textColor: "#111111" },
  { test: /\bmetro\b|\bnamma metro\b|\bgmrc\b|\bbmrcl\b/i, color: "#0b7c67", code: "M", textColor: "#ffffff" },
  { test: /\bbmtc\b|\bamts\b/i, color: "#c2410c", code: "BUS", textColor: "#ffffff" },
];

function pickContrastText(hex) {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? "#111111" : "#ffffff";
}

export function getRouteBulletMeta(name = "", mode = "", routeColor = "") {
  const clean = String(name || "").trim();
  const normalizedColor = routeColor
    ? routeColor.startsWith("#")
      ? routeColor
      : `#${routeColor}`
    : "";

  for (const entry of LINE_COLOR_MAP) {
    if (entry.test.test(clean)) {
      const bg = normalizedColor || entry.color;
      return {
        code: entry.code,
        color: bg,
        textColor: normalizedColor ? pickContrastText(bg) : entry.textColor,
      };
    }
  }

  const token = clean.split(/[\s\-:]+/)[0] || mode || "T";
  const code = token.slice(0, 4).toUpperCase();
  const fallbackColor =
    mode === "metro"
      ? "#0b7c67"
      : mode === "brts"
        ? "#d97706"
        : mode === "bus" || mode === "amts"
          ? "#c2410c"
          : "#526473";

  const bg = normalizedColor || fallbackColor;
  return {
    code,
    color: bg,
    textColor: pickContrastText(bg),
  };
}

export default function RouteBullet({
  name,
  mode = "",
  routeColor = "",
  label = null,
  tileOnly = false,
}) {
  const { code, color, textColor } = getRouteBulletMeta(name, mode, routeColor);
  const bullet = (
    <span
      className={tileOnly ? "route-bullet tile-28" : "route-bullet"}
      style={{ backgroundColor: color, color: textColor }}
      aria-hidden="true"
    >
      {code}
    </span>
  );
  if (tileOnly) return bullet;
  return (
    <span className="route-bullet-row">
      {bullet}
      <span>{label ?? name}</span>
    </span>
  );
}
