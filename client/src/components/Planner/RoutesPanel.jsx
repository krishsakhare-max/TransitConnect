import { useMemo, useState } from "react";
import { ArrowLeftRight, ChevronUp, Info } from "lucide-react";
import RouteBullet from "../Layout/RouteBullet.jsx";

function formatFrequency(pattern) {
  if (pattern.tripCount === 1 || pattern.headwayMinutes >= 720) {
    return `1 trip daily at ${pattern.firstDeparture}`;
  }
  return `Every ${pattern.headwayMinutes} min`;
}

function classifyMode(lineName, routeLongName = "") {
  const combined = `${lineName} ${routeLongName}`;
  if (/metro|purple|green|yellow|blue|red/i.test(combined)) return "metro";
  if (/brts|janmarg/i.test(combined)) return "brts";
  return "amts";
}

function getParentLineKey(shortName, longName = "") {
  const cleanShort = String(shortName || "").trim();
  const cleanLong = String(longName || "").trim();
  if (/red/i.test(cleanShort) || /motera|mahatma mandir|gift city/i.test(cleanLong)) {
    if (/metro|red/i.test(cleanShort)) return "Red Line (Metro)";
  }
  if (/blue/i.test(cleanShort) || /thaltej|vastral/i.test(cleanLong)) {
    if (/metro|blue/i.test(cleanShort)) return "Blue Line (Metro)";
  }
  return cleanShort || cleanLong;
}

export default function RoutesPanel({ city, gtfsBundle, onOpenAboutData }) {
  const [query, setQuery] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [expandedGroups, setExpandedGroups] = useState({});
  const [flippedDirection, setFlippedDirection] = useState({});
  const [visibleCount, setVisibleCount] = useState(200);

  const groupedLines = useMemo(() => {
    const groups = new Map();
    const metroPatterns = gtfsBundle?.metro?.routes ?? [];
    const busPatterns = gtfsBundle?.bus?.routes ?? [];
    const curated = city.routeReferences ?? [];

    const addEntry = (item) => {
      const existing = groups.get(item.parentKey);
      if (!existing) {
        groups.set(item.parentKey, {
          key: item.parentKey,
          name: item.parentKey,
          mode: item.mode,
          directions: [item],
        });
      } else {
        existing.directions.push(item);
      }
    };

    for (const p of metroPatterns) {
      const mode = "metro";
      const parentKey = getParentLineKey(p.routeShortName, p.routeLongName);
      addEntry({
        id: `m-${p.id}`,
        parentKey,
        mode,
        routeName: p.routeLongName,
        headsign: p.headsign,
        firstDeparture: p.firstDeparture,
        lastDeparture: p.lastDeparture,
        frequencyLabel: formatFrequency(p),
        stopCount: p.stopIds?.length ?? 0,
      });
    }

    for (const ref of curated) {
      const mode = classifyMode(ref.line, ref.routeName);
      const parentKey = getParentLineKey(ref.line, ref.routeName);
      addEntry({
        id: `c-${ref.line}-${ref.routeName}`,
        parentKey,
        mode,
        routeName: `${ref.startStop} ⇄ ${ref.endStop}`,
        headsign: ref.endStop,
        firstDeparture: ref.firstDeparture,
        lastDeparture: ref.lastDeparture,
        frequencyLabel: formatFrequency({
          tripCount: 20,
          headwayMinutes: ref.headwayMinutes,
          firstDeparture: ref.firstDeparture,
        }),
        stopCount: ref.stopCount,
      });
    }

    for (const p of busPatterns) {
      const mode = p.mode === "brts" ? "brts" : classifyMode(p.routeShortName, p.routeLongName);
      const parentKey = getParentLineKey(p.routeShortName, p.routeLongName);
      addEntry({
        id: `b-${p.id}`,
        parentKey,
        mode,
        routeName: p.routeLongName,
        headsign: p.headsign,
        firstDeparture: p.firstDeparture,
        lastDeparture: p.lastDeparture,
        frequencyLabel: formatFrequency(p),
        stopCount: p.stopIds?.length ?? 0,
      });
    }

    return Array.from(groups.values());
  }, [city.routeReferences, gtfsBundle]);

  const cleanQuery = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return groupedLines.filter((group) => {
      if (modeFilter !== "all" && group.mode !== modeFilter) return false;
      if (!cleanQuery) return true;
      return (
        group.name.toLowerCase().includes(cleanQuery) ||
        group.directions.some((d) =>
          `${d.routeName} ${d.headsign}`.toLowerCase().includes(cleanQuery),
        )
      );
    });
  }, [groupedLines, modeFilter, cleanQuery]);

  const shown = filtered.slice(0, visibleCount);
  const filterOptions =
    city.id === "ahmedabad"
      ? [
          { id: "all", label: "All" },
          { id: "metro", label: "Metro" },
          { id: "brts", label: "BRTS" },
          { id: "amts", label: "AMTS" },
        ]
      : [
          { id: "all", label: "All" },
          { id: "metro", label: "Metro" },
          { id: "amts", label: "BMTC Bus" },
        ];

  return (
    <section className="surface-card" aria-label="Routes and timetables">
      <div className="section-header-row">
        <h1 className="screen-title">{city.label} Routes</h1>
        {onOpenAboutData ? (
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenAboutData}
            aria-label="About timetable data"
            title="About timetable data"
          >
            <Info size={16} strokeWidth={1.5} />
          </button>
        ) : null}
      </div>

      <div className="routes-controls">
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setVisibleCount(200);
          }}
          placeholder="Search line, route, or stop..."
          aria-label="Search routes"
        />

        <div className="pill-row" role="group" aria-label="Filter routes by mode">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={modeFilter === opt.id ? "pill-chip active" : "pill-chip"}
              onClick={() => {
                setModeFilter(opt.id);
                setVisibleCount(200);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="caption muted">
          Showing {shown.length} of {filtered.length} routes
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="empty-state">No routes match &ldquo;{query}&rdquo;.</p>
      ) : (
        <>
          <ul className="compact-list">
            {shown.map((group) => {
              const dirIdx = flippedDirection[group.key] ? 1 % group.directions.length : 0;
              const primary = group.directions[dirIdx] ?? group.directions[0];
              const isExpanded = Boolean(expandedGroups[group.key]);
              const hasVariants = group.directions.length > 1;

              return (
                <li key={group.key} className="compact-row">
                  <div className="compact-row-main">
                    <div className="compact-row-text">
                      <div className="compact-row-top">
                        <RouteBullet name={group.name} mode={group.mode} />
                        <span className="caption muted">
                          {primary.firstDeparture}–{primary.lastDeparture}
                        </span>
                      </div>
                      <div className="caption muted">
                        {primary.routeName} • {primary.frequencyLabel}
                      </div>
                    </div>

                    {hasVariants ? (
                      <div className="compact-row-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Flip direction"
                          aria-label={`Flip direction for ${group.name}`}
                          onClick={() =>
                            setFlippedDirection((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                        >
                          <ArrowLeftRight size={15} strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-expanded={isExpanded}
                          aria-label={`Show ${group.directions.length} variants for ${group.name}`}
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                        >
                          {isExpanded ? (
                            <ChevronUp size={15} strokeWidth={1.5} />
                          ) : (
                            `+${group.directions.length - 1}`
                          )}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {isExpanded && hasVariants ? (
                    <ul className="variant-sublist">
                      {group.directions.map((variant) => (
                        <li key={variant.id} className="caption muted">
                          {variant.routeName} • {variant.firstDeparture}–{variant.lastDeparture} •{" "}
                          {variant.frequencyLabel}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {filtered.length > shown.length ? (
            <div className="load-more-wrap">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setVisibleCount(filtered.length)}
              >
                Show all ({filtered.length})
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
