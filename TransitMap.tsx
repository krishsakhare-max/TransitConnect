import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { loadBangaloreBusOverlay } from "./bmtcGtfs";
import {
  CarpoolRequest,
  CityId,
  TransitEdge,
  TransitMode,
  TransitMapBounds,
  TransitNode,
  TransitRouteReference,
} from "./types";

interface TransitMapProps {
  cityId: CityId;
  nodes: TransitNode[];
  edges: TransitEdge[];
  routeEdges: TransitEdge[];
  routeReferences?: TransitRouteReference[];
  cityLabel: string;
  bounds: TransitMapBounds;
  activeMode: "all" | TransitMode;
  carpoolRequests: CarpoolRequest[];
  currentUserEmail: string;
  selectedCarpoolId: string | null;
  onAcceptCarpoolRequest: (requestId: string) => void;
  onSelectCarpoolRequest: (requestId: string | null) => void;
}

interface BusClusterPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  usageScore: number;
  tripCount: number;
  routeCount: number;
  memberCount: number;
}

const streetTiles = {
  url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};

const satelliteTiles = {
  url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  attribution:
    "Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community",
};

const modeColor: Record<Exclude<TransitMode, "walk">, string> = {
  metro: "#47d7bb",
  bus: "#ffb454",
};
const busRouteColor = {
  brts: "#ffb454",
  amts: "#ff7a59",
};
const metroLineColor = {
  "Purple Line": "#8b5cf6",
  "Green Line": "#10b981",
  "Yellow Line": "#f59e0b",
  "Metro Line 1": "#ffd400",
  "Metro Line 2": "#ff5a5f",
  "Metro Line 3": "#4d7cff",
  "Metro Line 4": "#c45cff",
};
const carpoolColor = "#ff6f61";

const isAmtsLine = (line: string) => /amts/i.test(line);
const isMetroReference = (reference: TransitRouteReference) =>
  /metro|purple line|green line|yellow line/i.test(`${reference.line} ${reference.routeName}`);
const normalizeLookupKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\.\-_/()]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\bbrts\b/g, "")
    .replace(/\bmetro\b/g, "")
    .replace(/\bstation\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

const getBusRouteColor = (line: string) =>
  isAmtsLine(line) ? busRouteColor.amts : busRouteColor.brts;

const getMetroLineColor = (line: string) =>
  metroLineColor[line as keyof typeof metroLineColor] ?? modeColor.metro;

const popupTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  day: "numeric",
  month: "short",
});

const getVisibleNodes = (nodes: TransitNode[], activeMode: "all" | TransitMode) =>
  nodes.filter((node) => (activeMode === "all" ? true : node.modes.includes(activeMode)));

export default function TransitMap({
  cityId,
  nodes,
  edges,
  routeEdges,
  routeReferences = [],
  cityLabel,
  bounds: _bounds,
  activeMode,
  carpoolRequests,
  currentUserEmail,
  selectedCarpoolId,
  onAcceptCarpoolRequest,
  onSelectCarpoolRequest,
}: TransitMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const nodeLayerRef = useRef<L.LayerGroup | null>(null);
  const edgeLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const carpoolLayerRef = useRef<L.LayerGroup | null>(null);
  const busLayerRef = useRef<L.LayerGroup | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [mapZoom, setMapZoom] = useState(12);
  const [busOverlay, setBusOverlay] = useState<Awaited<ReturnType<typeof loadBangaloreBusOverlay>> | null>(null);

  const nodeLookup = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const edgeLookup = useMemo(() => new Map(edges.map((edge) => [edge.id, edge])), [edges]);
  const normalizedNodeLookup = useMemo(() => {
    const lookup = new Map<string, TransitNode>();

    const addKey = (key: string, node: TransitNode) => {
      const normalized = normalizeLookupKey(key);
      if (normalized) {
        lookup.set(normalized, node);
      }
    };

    nodes.forEach((node) => {
      addKey(node.name, node);
      node.aliases.forEach((alias) => addKey(alias, node));
    });

    return lookup;
  }, [nodes]);
  const visibleNodes = useMemo(() => getVisibleNodes(nodes, activeMode), [nodes, activeMode]);
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () =>
      edges.filter((edge) => {
        if (edge.mode === "walk") {
          return false;
        }

        if (activeMode !== "all" && edge.mode !== activeMode) {
          return false;
        }

        return visibleIds.has(edge.from) && visibleIds.has(edge.to);
      }),
    [activeMode, edges, visibleIds],
  );
  const routeEdgeIds = useMemo(() => new Set(routeEdges.map((edge) => edge.id)), [routeEdges]);
  const routeLineKeys = useMemo(
    () => new Set(routeEdges.map((edge) => normalizeLookupKey(edge.line))),
    [routeEdges],
  );
  const routeNodeIds = useMemo(
    () => new Set(routeEdges.flatMap((edge) => [edge.from, edge.to])),
    [routeEdges],
  );

  const selectedCarpool = carpoolRequests.find((request) => request.id === selectedCarpoolId) ?? null;
  const selectedNode = selectedNodeId ? nodeLookup.get(selectedNodeId) ?? null : null;
  const hoveredNode = hoveredNodeId ? nodeLookup.get(hoveredNodeId) ?? null : null;
  const hoveredEdge = hoveredEdgeId ? edgeLookup.get(hoveredEdgeId) ?? null : null;
  const selectedEdge = selectedEdgeId ? edgeLookup.get(selectedEdgeId) ?? null : null;
  const activeNode = hoveredNode ?? selectedNode;
  const activeEdge = hoveredEdge ?? selectedEdge;

  const getRouteReferenceColor = (reference: TransitRouteReference) => {
    if (/metro/i.test(reference.line)) {
      return getMetroLineColor(reference.line);
    }

    const paletteSeed = normalizeLookupKey(reference.routeName)
      .split("")
      .reduce((sum, char) => sum + char.charCodeAt(0), 0);
    const hue = paletteSeed % 360;
    return `hsl(${hue} 92% 60%)`;
  };

  const resolveRouteReferenceStops = (reference: TransitRouteReference) =>
    reference.stopNames
      .map((stopName) => normalizedNodeLookup.get(normalizeLookupKey(stopName)) ?? null)
      .filter((node): node is TransitNode => Boolean(node));

  const clusterBusStops = (stops: Awaited<ReturnType<typeof loadBangaloreBusOverlay>>["stops"]) => {
    const map = mapRef.current;
    if (!map) {
      return [] as BusClusterPoint[];
    }

    const zoom = map.getZoom();
    const bounds = map.getBounds().pad(0.12);
    const visibleStops = stops.filter((stop) => bounds.contains([stop.lat, stop.lng]));

    if (visibleStops.length === 0) {
      return [];
    }

    if (zoom >= 15) {
      return visibleStops
        .slice()
        .sort((left, right) => right.usageScore - left.usageScore)
        .map((stop) => ({
          ...stop,
          memberCount: 1,
        }));
    }

    const cellSize =
      zoom < 11.5 ? 0.06 : zoom < 12.5 ? 0.035 : zoom < 13.5 ? 0.02 : 0.0125;
    const clusters = new Map<string, BusClusterPoint>();

    visibleStops.forEach((stop) => {
      const cellLat = Math.floor(stop.lat / cellSize);
      const cellLng = Math.floor(stop.lng / cellSize);
      const key = `${cellLat}:${cellLng}`;
      const current = clusters.get(key);

      if (!current || stop.usageScore > current.usageScore) {
        clusters.set(key, {
          id: stop.id,
          name: stop.name,
          lat: stop.lat,
          lng: stop.lng,
          usageScore: stop.usageScore,
          tripCount: stop.tripCount,
          routeCount: stop.routeCount,
          memberCount: (current?.memberCount ?? 0) + 1,
        });
        return;
      }

      current.memberCount += 1;
    });

    return [...clusters.values()].sort((left, right) => right.usageScore - left.usageScore);
  };

  useEffect(() => {
    if (cityId !== "bangalore") {
      setBusOverlay(null);
      return;
    }

    let cancelled = false;

    loadBangaloreBusOverlay()
      .then((overlay) => {
        if (!cancelled) {
          setBusOverlay(overlay);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to load Bengaluru bus overlay:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [cityId]);

  useEffect(() => {
    if (!mapContainerRef.current) {
      return;
    }

    mapRef.current?.remove();
    mapRef.current = null;
    nodeLayerRef.current = null;
    edgeLayerRef.current = null;
    carpoolLayerRef.current = null;

    const map = L.map(mapContainerRef.current, {
      zoomControl: true,
      scrollWheelZoom: false,
      preferCanvas: true,
    });
    mapRef.current = map;

    const streetLayer = L.tileLayer(streetTiles.url, {
      attribution: streetTiles.attribution,
      maxZoom: 19,
    });
    const satelliteLayer = L.tileLayer(satelliteTiles.url, {
      attribution: satelliteTiles.attribution,
      maxZoom: 19,
    });

    const isAhmedabad = cityId === "ahmedabad";
    (isAhmedabad ? satelliteLayer : streetLayer).addTo(map);

    L.control
      .layers(
        {
          Street: streetLayer,
          Satellite: satelliteLayer,
        },
        undefined,
        { position: "topright", collapsed: true },
      )
      .addTo(map);

    nodeLayerRef.current = L.layerGroup().addTo(map);
    edgeLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    carpoolLayerRef.current = L.layerGroup().addTo(map);
    busLayerRef.current = L.layerGroup().addTo(map);

    const syncZoom = () => {
      setMapZoom(map.getZoom());
    };
    map.on("zoomend", syncZoom);
    map.on("moveend", syncZoom);
    syncZoom();

    const fitPoints = nodes.map((node) => [node.lat, node.lng] as [number, number]);
    if (fitPoints.length > 0) {
      map.fitBounds(L.latLngBounds(fitPoints).pad(0.15), {
        animate: false,
        maxZoom: 13,
      });
    }

    if (isAhmedabad) {
      map.setView([23.075, 72.585], 10.7, { animate: false });
      window.setTimeout(() => {
        map.invalidateSize();
      }, 0);
    } else {
      window.setTimeout(() => {
        map.invalidateSize();
      }, 0);
    }

    return () => {
      map.remove();
      mapRef.current = null;
      nodeLayerRef.current = null;
      edgeLayerRef.current = null;
      routeLayerRef.current = null;
      carpoolLayerRef.current = null;
      busLayerRef.current = null;
    };
  }, [cityId, nodes]);

  useEffect(() => {
    const nodeLayer = nodeLayerRef.current;
    const edgeLayer = edgeLayerRef.current;
    const routeLayer = routeLayerRef.current;
    const carpoolLayer = carpoolLayerRef.current;
    const busLayer = busLayerRef.current;

    if (!nodeLayer || !edgeLayer || !routeLayer || !carpoolLayer || !busLayer) {
      return;
    }

    nodeLayer.clearLayers();
    edgeLayer.clearLayers();
    routeLayer.clearLayers();
    carpoolLayer.clearLayers();
    busLayer.clearLayers();

    if (routeReferences.length > 0 && (activeMode === "all" || activeMode === "bus")) {
      const shouldRenderReferenceStops = routeReferences.length <= 120;
      routeReferences.forEach((reference) => {
        if (activeMode === "bus" && isMetroReference(reference)) {
          return;
        }

        const routeStops = resolveRouteReferenceStops(reference);

        if (routeStops.length < 2) {
          return;
        }

        const routeColor = getRouteReferenceColor(reference);
        const isPrimaryRoute =
          routeLineKeys.has(normalizeLookupKey(reference.line)) ||
          routeLineKeys.has(normalizeLookupKey(reference.routeName)) ||
          routeEdges.some(
            (edge) =>
              normalizeLookupKey(edge.line) === normalizeLookupKey(reference.line) ||
              normalizeLookupKey(edge.line).includes(normalizeLookupKey(reference.routeName)) ||
              normalizeLookupKey(reference.routeName).includes(normalizeLookupKey(edge.line)),
          );

        const routePoints = routeStops.map((node) => [node.lat, node.lng] as [number, number]);
        const routePolyline = L.polyline(routePoints, {
          color: routeColor,
          weight: isPrimaryRoute ? 6 : 4,
          opacity: isPrimaryRoute ? 0.96 : 0.7,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(routeLayer);

        routePolyline.bindTooltip(
          `${reference.routeName} ${reference.line} • ${routeStops.length} mapped stops`,
          {
            sticky: true,
            direction: "top",
            opacity: 0.95,
          },
        );

        routePolyline.bringToFront();

        if (shouldRenderReferenceStops) {
          routeStops.forEach((stop, index) => {
            L.circleMarker([stop.lat, stop.lng], {
              radius: index === 0 || index === routeStops.length - 1 ? 5.5 : 3.5,
              color: "#ffffff",
              weight: 1.5,
              fillColor: routeColor,
              fillOpacity: 0.95,
              opacity: 0.9,
            })
              .addTo(routeLayer)
              .bindTooltip(
                `${index + 1}. ${stop.name} • ${reference.routeName}`,
                {
                  sticky: true,
                  direction: "top",
                  opacity: 0.96,
                },
              );
          });
        }
      });
    }

    visibleEdges.forEach((edge) => {
      const from = nodeLookup.get(edge.from);
      const to = nodeLookup.get(edge.to);

      if (!from || !to) {
        return;
      }

      const isHighlighted = routeEdgeIds.has(edge.id);
      const isInteractive = selectedEdgeId === edge.id;
      const color =
        edge.mode === "metro"
          ? getMetroLineColor(edge.line)
          : getBusRouteColor(edge.line);

      const polyline = L.polyline(
        [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ],
        {
          color,
          weight: isHighlighted || isInteractive ? 7 : 3,
          opacity: isHighlighted || isInteractive ? 0.96 : 0.5,
          lineCap: "round",
          lineJoin: "round",
        },
      ).addTo(edgeLayer);

      polyline.on("mouseover", () => setHoveredEdgeId(edge.id));
      polyline.on("mouseout", () => setHoveredEdgeId(null));
      polyline.on("click", () => setSelectedEdgeId(edge.id));
      polyline.bindTooltip(`${edge.line}: ${from.name} to ${to.name}`, {
        sticky: true,
        direction: "top",
        opacity: 0.92,
      });
    });

    visibleNodes.forEach((node) => {
      const isHighlighted = routeNodeIds.has(node.id);
      const isSelected = selectedNodeId === node.id;
      const fillColor =
        node.modes.includes("metro") && !node.modes.includes("bus")
          ? modeColor.metro
          : node.modes.includes("bus") && !node.modes.includes("metro")
            ? modeColor.bus
            : "#f3fffb";

      const marker = L.circleMarker([node.lat, node.lng], {
        radius: isSelected ? 9 : isHighlighted ? 7.2 : 5.4,
        color: "rgba(4, 15, 24, 0.92)",
        weight: 2,
        fillColor,
        fillOpacity: 1,
        opacity: selectedNodeId && !isSelected ? 0.8 : 1,
      }).addTo(nodeLayer);

      marker.on("mouseover", () => setHoveredNodeId(node.id));
      marker.on("mouseout", () => setHoveredNodeId(null));
      marker.on("click", () => setSelectedNodeId(node.id));
      marker.bindTooltip(node.name, {
        direction: "top",
        sticky: true,
        opacity: 0.95,
      });
    });

    carpoolRequests.forEach((request) => {
      const pickupNode = nodeLookup.get(request.pickupNodeId);
      const destinationNode = nodeLookup.get(request.destinationNodeId);

      if (!pickupNode || !destinationNode) {
        return;
      }

      const samePickupRequests = carpoolRequests.filter(
        (candidate) => candidate.pickupNodeId === request.pickupNodeId,
      );
      const samePickupIndex = samePickupRequests.findIndex((candidate) => candidate.id === request.id);
      const offsetRadius = samePickupRequests.length > 1 ? 0.00025 : 0;
      const angle =
        samePickupRequests.length > 1 ? (samePickupIndex / samePickupRequests.length) * Math.PI * 2 : 0;
      const lat = pickupNode.lat + Math.sin(angle) * offsetRadius;
      const lng = pickupNode.lng + Math.cos(angle) * offsetRadius;
      const isSelected = request.id === selectedCarpoolId;
      const marker = L.circleMarker([lat, lng], {
        radius: isSelected ? 9 : 7,
        color: "#ffffff",
        weight: 2,
        fillColor: carpoolColor,
        fillOpacity: 1,
      }).addTo(carpoolLayer);

      marker.on("click", () => onSelectCarpoolRequest(request.id));
      marker.bindTooltip(
        `${request.riderName}: ${pickupNode.name} to ${destinationNode.name}`,
        {
          direction: "top",
          sticky: true,
          opacity: 0.95,
        },
      );
    });

    if (cityId === "bangalore" && activeMode !== "metro" && busOverlay) {
      const busClusters = clusterBusStops(busOverlay.stops).slice(0, mapZoom < 12 ? 60 : mapZoom < 13.5 ? 120 : 280);
      const visibleBounds = mapRef.current?.getBounds().pad(0.18) ?? null;
      const busRoutesInView = busOverlay.routes.filter((route) => {
        if (route.points.length < 2) {
          return false;
        }

        if (!visibleBounds) {
          return true;
        }

        return route.points.some(([lat, lng]) => visibleBounds.contains(L.latLng(lat, lng)));
      });

      busRoutesInView.forEach((route) => {
        const polyline = L.polyline(route.points, {
          color: isAmtsLine(route.routeShortName) ? busRouteColor.amts : busRouteColor.brts,
          weight: mapZoom < 13 ? 3.2 : 4.8,
          opacity: mapZoom < 13 ? 0.72 : 0.88,
          lineCap: "round",
          lineJoin: "round",
          dashArray: mapZoom < 13 ? "6 6" : undefined,
        }).addTo(busLayer);

        if (mapZoom >= 13) {
          polyline.bindTooltip(
            `${route.routeShortName} ${route.headsign} • ${route.stopNames.length} stops • ${route.firstDeparture}-${route.lastDeparture} • every ${route.headwayMinutes} min • est. fare ₹${route.estimatedFare}`,
            {
              sticky: true,
              direction: "top",
              opacity: 0.92,
            },
          );
        }

        polyline.bringToFront();
      });

      busClusters.forEach((stop) => {
        const isMajor = stop.usageScore >= 55 || stop.routeCount >= 8;
        const marker = L.circleMarker([stop.lat, stop.lng], {
          radius: mapZoom < 12 ? 4.2 : mapZoom < 13.5 ? 5.2 : isMajor ? 6.2 : 5.4,
          color: "rgba(4, 15, 24, 0.88)",
          weight: 1.4,
          fillColor: isMajor ? "#ff8f3d" : "#ffd08a",
          fillOpacity: 0.95,
          opacity: 0.95,
        }).addTo(busLayer);

        marker.bindTooltip(
          `${stop.name}${stop.memberCount > 1 ? ` +${stop.memberCount - 1} nearby` : ""}`,
          {
            sticky: true,
            direction: "top",
            opacity: 0.95,
          },
        );
      });
    }

  }, [
    carpoolRequests,
    cityId,
    nodeLookup,
    busOverlay,
    mapZoom,
    normalizedNodeLookup,
    routeEdgeIds,
    routeNodeIds,
    routeLineKeys,
    routeEdges,
    routeReferences,
    selectedCarpoolId,
    selectedEdgeId,
    selectedNodeId,
    visibleEdges,
    visibleNodes,
    onSelectCarpoolRequest,
  ]);

  const selectedMarker = selectedCarpool
    ? {
        request: selectedCarpool,
        pickupNode: nodeLookup.get(selectedCarpool.pickupNodeId) ?? null,
        destinationNode: nodeLookup.get(selectedCarpool.destinationNodeId) ?? null,
      }
    : null;

  return (
    <div className="map-shell">
      <div
        ref={mapContainerRef}
        className="transit-map"
        aria-label={`${cityLabel} transit map`}
      />

      {activeNode || activeEdge ? (
        <div className="map-tooltip">
          {activeNode ? (
            <>
              <strong>{activeNode.name}</strong>
              <span>
                {activeNode.kind} stop | {activeNode.zone}
              </span>
              <p>{activeNode.description}</p>
            </>
          ) : null}
          {activeEdge ? (
            <>
              <strong>{activeEdge.line}</strong>
              <span>
                {activeEdge.mode} | {activeEdge.travelMinutes} min | headway{" "}
                {activeEdge.headwayMinutes} min
              </span>
              <p>
                {nodeLookup.get(activeEdge.from)?.name} to {nodeLookup.get(activeEdge.to)?.name}
              </p>
            </>
          ) : null}
        </div>
      ) : null}

      {selectedMarker && selectedMarker.pickupNode && selectedMarker.destinationNode ? (
        <div className="map-popup">
          <div className="map-popup-card-stack">
            <strong className="popup-title">{selectedMarker.request.riderName}</strong>
            <p className="popup-copy">
              {selectedMarker.pickupNode.name} to {selectedMarker.destinationNode.name}
            </p>
            <p className="popup-copy">
              {popupTimeFormatter.format(new Date(selectedMarker.request.departureAt))}
            </p>
            <p className="popup-copy">
              {Math.max(
                selectedMarker.request.seatsAvailable - selectedMarker.request.acceptedBy.length,
                0,
              )} seats available
            </p>
            <p className="popup-note">Contact: {selectedMarker.request.riderEmail}</p>
            {selectedMarker.request.riderEmail !== currentUserEmail &&
            !selectedMarker.request.acceptedBy.some(
              (acceptance) => acceptance.riderEmail === currentUserEmail,
            ) &&
            Math.max(
              selectedMarker.request.seatsAvailable - selectedMarker.request.acceptedBy.length,
              0,
            ) > 0 ? (
              <div className="popup-controls">
                <button
                  className="popup-action accept"
                  onClick={() => onAcceptCarpoolRequest(selectedMarker.request.id)}
                  type="button"
                >
                  Yes
                </button>
                <button
                  className="popup-action decline"
                  onClick={() => onSelectCarpoolRequest(null)}
                  type="button"
                >
                  No
                </button>
              </div>
            ) : (
              <div className="popup-status">
                {selectedMarker.request.riderEmail === currentUserEmail
                  ? "Your route listing"
                  : selectedMarker.request.acceptedBy.some(
                        (acceptance) => acceptance.riderEmail === currentUserEmail,
                      )
                    ? "You already accepted this ride"
                    : `${Math.max(
                        selectedMarker.request.seatsAvailable -
                          selectedMarker.request.acceptedBy.length,
                        0,
                      )} seats left`}
              </div>
            )}
          </div>
        </div>
      ) : null}

      <div className="map-legend">
        <span>
          <i className="legend-dot label-dot" />
          Click or hover a stop
        </span>
        <span>
          <i className="legend-dot route-dot" />
          Click or hover a route
        </span>
        <span>
          <i className="legend-dot metro-dot" />
          Metro corridor
        </span>
        <span>
          <i className="legend-dot brts-dot" />
          BRTS corridor
        </span>
        <span>
          <i className="legend-dot amts-dot" />
          AMTS corridor
        </span>
        <span>
          <i className="legend-dot route-dot" />
          Planned fastest path
        </span>
        <span>
          <i className="legend-dot carpool-dot" />
          Carpool request popup
        </span>
      </div>
    </div>
  );
}
