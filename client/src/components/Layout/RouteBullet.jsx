const LINE_COLOR_MAP = [
  { test: /\bblue\b/i, color: "#1d70b8", code: "B" },
  { test: /\bred\b/i, color: "#d4351c", code: "R" },
  { test: /\byellow\b/i, color: "#c28b00", code: "Y" },
  { test: /\bpurple\b/i, color: "#7b2cbf", code: "P" },
  { test: /\bgreen\b/i, color: "#0b7c67", code: "G" },
  { test: /\bpink\b/i, color: "#c23b75", code: "PK" },
  { test: /\bbrts\b|\bjanmarg\b/i, color: "#d97706", code: "BRTS" },
  { test: /\bmetro\b|\bnamma metro\b|\bgmrc\b|\bbmrcl\b/i, color: "#0b7c67", code: "M" },
  { test: /\bbmtc\b|\bamts\b/i, color: "#c2410c", code: "BUS" },
];

export function getRouteBulletMeta(name = "", mode = "", routeColor = "") {
  const clean = String(name || "").trim();
  const normalizedColor = routeColor
    ? routeColor.startsWith("#")
      ? routeColor
      : `#${routeColor}`
    : "";

  for (const entry of LINE_COLOR_MAP) {
    if (entry.test.test(clean)) {
      return {
        code: entry.code,
        color: normalizedColor || entry.color,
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

  return {
    code,
    color: normalizedColor || fallbackColor,
  };
}

export default function RouteBullet({ name, mode = "", routeColor = "", label = null }) {
  const { code, color } = getRouteBulletMeta(name, mode, routeColor);
  return (
    <span className="route-bullet-row">
      <span className="route-bullet" style={{ backgroundColor: color }} aria-hidden="true">
        {code}
      </span>
      <span>{label ?? name}</span>
    </span>
  );
}
