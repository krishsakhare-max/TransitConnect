import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Bus, ChevronDown, Flame, Info, Layers, Map as MapIcon, Satellite, TrainFront, X } from "lucide-react";
import { findNodeByQuery } from "../../lib/planner/index.js";

const streetTiles = {
  url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
};

const satelliteTiles = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  attribution: "Tiles &copy; Esri",
};

const modeColors = {
  metro: "#0b7c67",
  brts: "#d97706",
  bus: "#c2410c",
  walk: "#526473",
  carpool: "#d9534f",
};

function getLineColor(edge) {
  const line = edge.line ?? "";
  if (/blue/i.test(line)) return "#1d70b8";
  if (/red/i.test(line)) return "#d4351c";
  if (/yellow/i.test(line)) return "#c28b00";
  if (/purple/i.test(line)) return "#7b2cbf";
  if (/green/i.test(line)) return "#0b7c67";
  if (edge.mode === "metro") return modeColors.metro;
  if (/brts|janmarg/i.test(line)) return modeColors.brts;
  return modeColors.bus;
}

export default function TransitMap({
  cityId,
  nodes,
  edges,
  selectedJourney = null,
  bounds,
  carpoolRequests = [],
  selectedCarpoolId = null,
  onSelectCarpool,
  onJoinCarpool: _onJoinCarpool,
  onLeaveCarpool,
  onCancelCarpool,
  gtfsData = null,
  metroGtfsData = null,
  pois = [],
  pickMode = null,
  onCancelPickMode,
  onMapPick,
  onSetOriginFromStop,
  onSetDestinationFromStop,
  onOpenAboutData,
  liveLocation = null,
  droppedOrigin = null,
  droppedDestination = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({
    heatmap: null,
    edges: null,
    route: null,
    nodes: null,
    carpool: null,
    pins: null,
    tileStreet: null,
    tileSat: null,
  });

  const [tileMode, setTileMode] = useState("street");
  const [showHeatmap, setShowHeatmap] = useState(false); // OFF by default
  const [activeMode, setActiveMode] = useState("all");
  const [layersOpen, setLayersOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStop, setSelectedStop] = useState(null);
  const [viewport, setViewport] = useState({ zoom: 12, bounds: null });

  const nodeLookup = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const selectedRide = useMemo(
    () => carpoolRequests.find((r) => r.id === selectedCarpoolId) ?? null,
    [carpoolRequests, selectedCarpoolId],
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return;
    }

    const centerLat = (bounds.minLat + bounds.maxLat) / 2;
    const centerLng = (bounds.minLng + bounds.maxLng) / 2;

    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom: 12,
      zoomControl: true,
    });

    const tileStreet = L.tileLayer(streetTiles.url, { attribution: streetTiles.attribution });
    const tileSat = L.tileLayer(satelliteTiles.url, { attribution: satelliteTiles.attribution });
    tileStreet.addTo(map);

    const heatmap = L.layerGroup().addTo(map);
    const edgesLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const nodesLayer = L.layerGroup().addTo(map);
    const carpoolLayer = L.layerGroup().addTo(map);
    const pinsLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    layersRef.current = {
      heatmap,
      edges: edgesLayer,
      route: routeLayer,
      nodes: nodesLayer,
      carpool: carpoolLayer,
      pins: pinsLayer,
      tileStreet,
      tileSat,
    };

    const syncViewport = () => {
      setViewport({
        zoom: map.getZoom(),
        bounds: map.getBounds(),
      });
    };
    map.on("moveend", syncViewport);
    map.on("zoomend", syncViewport);
    syncViewport();

    return () => {
      map.off("moveend", syncViewport);
      map.off("zoomend", syncViewport);
      map.remove();
      mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pan to city bounds when city changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !bounds) return;
    setSelectedStop(null);
    const centerLat = (bounds.minLat + bounds.maxLat) / 2;
    const centerLng = (bounds.minLng + bounds.maxLng) / 2;
    map.invalidateSize();
    map.setView([centerLat, centerLng], 12, { animate: false });
    map.fitBounds(
      [
        [bounds.minLat, bounds.minLng],
        [bounds.maxLat, bounds.maxLng],
      ],
      { padding: [24, 24], maxZoom: 13, animate: false },
    );
    setViewport({ zoom: map.getZoom(), bounds: map.getBounds() });
  }, [cityId, bounds]);

  // Handle map click to drop Origin or Destination pin when pickMode is active
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const container = map.getContainer();
    container.style.cursor = pickMode ? "crosshair" : "";

    const handleClick = (event) => {
      if (!pickMode || !onMapPick) return;
      onMapPick(pickMode, event.latlng.lat, event.latlng.lng);
    };

    map.on("click", handleClick);
    return () => {
      map.off("click", handleClick);
      container.style.cursor = "";
    };
  }, [pickMode, onMapPick]);

  // Render live location and dropped pins
  useEffect(() => {
    const { pins } = layersRef.current;
    if (!pins) return;
    pins.clearLayers();

    if (liveLocation) {
      L.circleMarker([liveLocation.lat, liveLocation.lng], {
        radius: 8,
        color: "#ffffff",
        weight: 2.5,
        fillColor: "#3b82f6",
        fillOpacity: 1,
      }).addTo(pins);
    }
    if (droppedOrigin) {
      L.circleMarker([droppedOrigin.lat, droppedOrigin.lng], {
        radius: 9,
        color: "#ffffff",
        weight: 2.5,
        fillColor: "#10b981",
        fillOpacity: 1,
      }).addTo(pins);
    }
    if (droppedDestination) {
      L.circleMarker([droppedDestination.lat, droppedDestination.lng], {
        radius: 9,
        color: "#ffffff",
        weight: 2.5,
        fillColor: "#ef4444",
        fillOpacity: 1,
      }).addTo(pins);
    }
  }, [liveLocation, droppedOrigin, droppedDestination]);

  // Switch tile layers
  useEffect(() => {
    const map = mapRef.current;
    const { tileStreet, tileSat } = layersRef.current;
    if (!map || !tileStreet || !tileSat) return;
    if (tileMode === "satellite") {
      if (map.hasLayer(tileStreet)) map.removeLayer(tileStreet);
      if (!map.hasLayer(tileSat)) tileSat.addTo(map);
    } else {
      if (map.hasLayer(tileSat)) map.removeLayer(tileSat);
      if (!map.hasLayer(tileStreet)) tileStreet.addTo(map);
    }
  }, [tileMode]);

  // Render transit lines, clustered/viewport-capped stops, optional heatmap, and carpool markers
  useEffect(() => {
    const { heatmap, edges: edgesLayer, route, nodes: nodesLayer, carpool } = layersRef.current;
    if (!heatmap || !edgesLayer || !route || !nodesLayer || !carpool) return;

    heatmap.clearLayers();
    edgesLayer.clearLayers();
    route.clearLayers();
    nodesLayer.clearLayers();
    carpool.clearLayers();

    const zoom = viewport.zoom ?? 12;
    const viewBounds = viewport.bounds;
    const maxGtfsStops = zoom >= 15 ? 350 : zoom >= 14 ? 200 : zoom >= 12 ? 90 : 40;

    const visibleGtfsStops = gtfsData?.stops?.length
      ? gtfsData.stops
          .filter((stop) => !viewBounds || viewBounds.contains([stop.lat, stop.lng]))
          .slice(0, maxGtfsStops)
      : [];

    if (showHeatmap) {
      const heatSource = visibleGtfsStops.length > 0 ? visibleGtfsStops : nodes;
      for (const stop of heatSource) {
        const intensity =
          typeof stop.heatmapIntensity === "number"
            ? stop.heatmapIntensity
            : (stop.demandScore ?? 50) / 100;
        if (intensity < 0.12) continue;

        L.circleMarker([stop.lat, stop.lng], {
          radius: 5 + intensity * 10,
          color: "transparent",
          fillColor: intensity > 0.7 ? "#d9534f" : "#d97706",
          fillOpacity: 0.08 + intensity * 0.14,
          interactive: false,
        }).addTo(heatmap);
      }
    }

    for (const edge of edges) {
      if (activeMode !== "all" && edge.mode !== activeMode) continue;
      const from = nodeLookup.get(edge.from);
      const to = nodeLookup.get(edge.to);
      if (!from || !to) continue;

      L.polyline(
        [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
        {
          color: getLineColor(edge),
          weight: edge.mode === "walk" ? 2 : 3.5,
          opacity: 0.65,
          dashArray: edge.mode === "walk" ? "4 6" : undefined,
        },
      ).addTo(edgesLayer);
    }

    // Draw all GTFS BRTS shapes so the full Janmarg BRTS network appears on the map
    if (activeMode !== "metro" && gtfsData?.routes?.length) {
      for (const pattern of gtfsData.routes) {
        if (pattern.mode !== "brts" || !Array.isArray(pattern.shape) || pattern.shape.length < 2) {
          continue;
        }
        L.polyline(pattern.shape, {
          color: modeColors.brts,
          weight: 2.5,
          opacity: 0.6,
        })
          .bindTooltip(`BRTS ${pattern.routeShortName}: ${pattern.routeLongName}`)
          .addTo(edgesLayer);
      }
    }

    // Draw all GTFS Metro shapes
    if (activeMode !== "bus" && metroGtfsData?.routes?.length) {
      for (const pattern of metroGtfsData.routes) {
        if (!Array.isArray(pattern.shape) || pattern.shape.length < 2) continue;
        L.polyline(pattern.shape, {
          color: modeColors.metro,
          weight: 3.5,
          opacity: 0.8,
        })
          .bindTooltip(`Metro ${pattern.routeShortName}: ${pattern.routeLongName}`)
          .addTo(edgesLayer);
      }
    }

    if (selectedJourney?.legs?.length) {
      for (const leg of selectedJourney.legs) {
        const legColor = modeColors[leg.mode] ?? modeColors.metro;
        const isDashed = leg.mode === "walk" || leg.mode === "auto" || leg.mode === "taxi";
        const points =
          Array.isArray(leg.shape) && leg.shape.length >= 2
            ? leg.shape
            : leg.fromCoords && leg.toCoords
              ? [leg.fromCoords, leg.toCoords]
              : [];

        if (points.length >= 2) {
          L.polyline(points, {
            color: legColor,
            weight: isDashed ? 3.5 : 5,
            opacity: 0.95,
            dashArray: isDashed ? "6 8" : undefined,
          })
            .bindTooltip(`${leg.routeName}: ${leg.from} → ${leg.to}`)
            .addTo(route);
        }

        if (leg.mode !== "walk" && leg.fromCoords) {
          L.circleMarker(leg.fromCoords, {
            radius: 7,
            color: "#ffffff",
            weight: 2,
            fillColor: legColor,
            fillOpacity: 1,
          })
            .bindPopup(`<strong>Board ${leg.routeName}</strong><br/>${leg.from}`)
            .addTo(route);
        }

        if (leg.mode !== "walk" && leg.toCoords) {
          L.circleMarker(leg.toCoords, {
            radius: 7,
            color: "#ffffff",
            weight: 2,
            fillColor: legColor,
            fillOpacity: 1,
          })
            .bindPopup(`<strong>Drop-off</strong><br/>${leg.to}`)
            .addTo(route);
        }
      }
    }

    // Cluster stops at low zoom by showing major hubs/interchanges when zoom <= 12
    const visibleNodes = nodes.filter((node) => {
      if (activeMode !== "all" && !node.modes?.includes(activeMode)) return false;
      if (zoom <= 12 && node.kind !== "interchange" && (node.demandScore ?? 0) < 60) {
        return false;
      }
      return true;
    });

    for (const node of visibleNodes) {
      const color = node.modes?.includes("metro") ? modeColors.metro : modeColors.brts;
      const marker = L.circleMarker([node.lat, node.lng], {
        radius: zoom >= 14 ? 6 : 4.5,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.95,
      });

      marker.on("click", () => {
        const outgoing = edges.filter((e) => e.from === node.id && e.mode !== "walk");
        const uniqueLines = Array.from(new Set(outgoing.map((e) => e.line))).slice(0, 4);
        setSelectedStop({
          id: node.id,
          name: node.name,
          kind: node.kind,
          modes: node.modes ?? [],
          lines: uniqueLines,
          lat: node.lat,
          lng: node.lng,
        });
      });

      marker.addTo(nodesLayer);
    }

    if (zoom >= 14 && visibleGtfsStops.length > 0 && activeMode !== "metro") {
      for (const stop of visibleGtfsStops) {
        const marker = L.circleMarker([stop.lat, stop.lng], {
          radius: 3.5,
          color: modeColors.bus,
          weight: 1,
          fillColor: modeColors.bus,
          fillOpacity: 0.8,
        });
        marker.on("click", () => {
          setSelectedStop({
            id: stop.id,
            name: stop.name,
            kind: "bus",
            modes: ["bus"],
            lines: [`${stop.routeCount} bus routes`],
            lat: stop.lat,
            lng: stop.lng,
          });
        });
        marker.addTo(nodesLayer);
      }
    }

    for (const ride of carpoolRequests) {
      const pickup = nodeLookup.get(ride.pickupNodeId);
      if (!pickup) continue;

      const marker = L.circleMarker([pickup.lat, pickup.lng], {
        radius: ride.id === selectedCarpoolId ? 10 : 8,
        color: "#ffffff",
        weight: 2,
        fillColor: modeColors.carpool,
        fillOpacity: 0.95,
      });
      marker.on("click", () => {
        onSelectCarpool?.(ride.id);
      });
      marker.addTo(carpool);
    }
  }, [
    cityId,
    nodes,
    edges,
    selectedJourney,
    activeMode,
    carpoolRequests,
    selectedCarpoolId,
    showHeatmap,
    gtfsData,
    metroGtfsData,
    viewport,
    nodeLookup,
    onSelectCarpool,
  ]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const match =
      findNodeByQuery(searchQuery, nodes) ??
      findNodeByQuery(searchQuery, gtfsData?.stops ?? []) ??
      findNodeByQuery(searchQuery, pois);
    if (match && mapRef.current) {
      mapRef.current.setView([match.lat, match.lng], 15, { animate: true });
      const outgoing = edges.filter((e) => e.from === match.id && e.mode !== "walk");
      setSelectedStop({
        id: match.id,
        name: match.name,
        kind: match.kind ?? "bus",
        modes: match.modes ?? ["bus"],
        lines:
          outgoing.length > 0
            ? Array.from(new Set(outgoing.map((e) => e.line))).slice(0, 4)
            : match.routeCount
              ? [`${match.routeCount} routes`]
              : [],
        lat: match.lat,
        lng: match.lng,
      });
    }
  };

  return (
    <div className="fullscreen-map-shell">
      <div className="map-floating-bar">
        <form className="map-floating-search" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            list="map-stops-datalist"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search stop or area..."
            aria-label="Search stop on map"
          />
          <datalist id="map-stops-datalist">
            {nodes.map((node) => (
              <option key={node.id} value={node.name} />
            ))}
          </datalist>
        </form>

        <div className="map-floating-actions">
          <div className="popover-wrap">
            <button
              type="button"
              className="floating-pill-btn"
              onClick={() => {
                setFilterOpen((prev) => !prev);
                setLayersOpen(false);
              }}
              aria-expanded={filterOpen}
            >
              <span>
                {activeMode === "all" ? "All modes" : activeMode === "metro" ? "Metro" : "Bus"}
              </span>
              <ChevronDown size={14} strokeWidth={1.5} />
            </button>
            {filterOpen ? (
              <div className="floating-popover" role="menu">
                {["all", "metro", "bus"].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={activeMode === mode ? "more-menu-item active" : "more-menu-item"}
                    onClick={() => {
                      setActiveMode(mode);
                      setFilterOpen(false);
                    }}
                  >
                    {mode === "all" ? (
                      "All modes"
                    ) : mode === "metro" ? (
                      <>
                        <TrainFront size={14} strokeWidth={1.5} /> Metro
                      </>
                    ) : (
                      <>
                        <Bus size={14} strokeWidth={1.5} /> Bus
                      </>
                    )}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="popover-wrap">
            <button
              type="button"
              className="floating-pill-btn"
              onClick={() => {
                setLayersOpen((prev) => !prev);
                setFilterOpen(false);
              }}
              aria-expanded={layersOpen}
              aria-label="Map layers"
            >
              <Layers size={15} strokeWidth={1.5} /> Layers
            </button>
            {layersOpen ? (
              <div className="floating-popover" role="menu">
                <button
                  type="button"
                  className={tileMode === "street" ? "more-menu-item active" : "more-menu-item"}
                  onClick={() => {
                    setTileMode("street");
                    setLayersOpen(false);
                  }}
                >
                  <MapIcon size={14} strokeWidth={1.5} /> Street map
                </button>
                <button
                  type="button"
                  className={tileMode === "satellite" ? "more-menu-item active" : "more-menu-item"}
                  onClick={() => {
                    setTileMode("satellite");
                    setLayersOpen(false);
                  }}
                >
                  <Satellite size={14} strokeWidth={1.5} /> Satellite
                </button>
                <button
                  type="button"
                  className={showHeatmap ? "more-menu-item active" : "more-menu-item"}
                  onClick={() => {
                    setShowHeatmap((prev) => !prev);
                    setLayersOpen(false);
                  }}
                >
                  <Flame size={14} strokeWidth={1.5} />{" "}
                  {showHeatmap ? "Hide heatmap" : "Show heatmap"}
                </button>
              </div>
            ) : null}
          </div>

          {onOpenAboutData ? (
            <button
              type="button"
              className="floating-pill-btn"
              onClick={onOpenAboutData}
              aria-label="About transit data"
              title="About transit data"
            >
              <Info size={15} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      {pickMode ? (
        <div className="map-pick-banner" role="status">
          <span>
            Tap anywhere on the map to set{" "}
            <strong>{pickMode === "origin" ? "Origin" : "Destination"}</strong>
          </span>
          <button type="button" className="ghost-btn" onClick={onCancelPickMode}>
            Cancel
          </button>
        </div>
      ) : null}

      <div ref={containerRef} className="leaflet-map fullscreen" />

      <div className="map-legend" aria-hidden="true">
        <span>
          <i style={{ background: modeColors.metro }} /> Metro
        </span>
        <span>
          <i style={{ background: modeColors.brts }} /> BRTS
        </span>
        <span>
          <i style={{ background: modeColors.bus }} /> Bus
        </span>
      </div>

      {selectedStop ? (
        <aside className="map-bottom-sheet" aria-live="polite">
          <div className="sheet-header">
            <div>
              <strong>{selectedStop.name}</strong>
              <div className="caption muted">
                {selectedStop.lines.length > 0
                  ? selectedStop.lines.join(" • ")
                  : selectedStop.modes.join(" • ")}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSelectedStop(null)}
              aria-label="Close stop sheet"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>

          <div className="sheet-actions">
            <button
              type="button"
              className="primary-cta"
              onClick={() => {
                onSetOriginFromStop?.(selectedStop);
                setSelectedStop(null);
              }}
            >
              Directions from here
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                onSetDestinationFromStop?.(selectedStop);
                setSelectedStop(null);
              }}
            >
              To here
            </button>
          </div>
        </aside>
      ) : null}

      {selectedRide && !selectedStop ? (
        <aside className="map-bottom-sheet" aria-live="polite">
          <div className="sheet-header">
            <strong>
              {nodeLookup.get(selectedRide.pickupNodeId)?.name ?? selectedRide.pickupNodeId} →{" "}
              {nodeLookup.get(selectedRide.destinationNodeId)?.name ??
                selectedRide.destinationNodeId}
            </strong>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onSelectCarpool?.(null)}
              aria-label="Close ride details"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>
          <p className="caption">
            Driver: <strong>{selectedRide.riderName}</strong> • {selectedRide.acceptedCount}/
            {selectedRide.seatsAvailable} seats
            {selectedRide.riderEmail
              ? ` • ${selectedRide.riderEmail}`
              : " • Registration paused for safety"}
          </p>
          <div className="sheet-actions">
            {selectedRide.isMine ? (
              <button
                type="button"
                className="danger-button"
                onClick={() => onCancelCarpool?.(selectedRide.id)}
              >
                Cancel ride
              </button>
            ) : selectedRide.hasJoined ? (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onLeaveCarpool?.(selectedRide.id)}
              >
                Leave ride
              </button>
            ) : (
              <button
                type="button"
                className="primary-cta"
                disabled
                aria-disabled="true"
                title="Carpool registration is paused while safety checks are finalized"
              >
                Registration paused
              </button>
            )}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
