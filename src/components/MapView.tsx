import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertCircle,
  ArrowRight,
  Compass,
  Crosshair,
  FilePlus2,
  FileText,
  Filter,
  MapPin,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  Ship,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentTargetRef,
  FamilyTreeData,
  GeoCoords,
  MapEventKind,
  MapMode,
} from '../types/genealogy';
import { geocodePlaceOnline, normalizePlaceKey } from '../services/geocoding';
import {
  buildMigrationArcs,
  clusterEventsByLocation,
  DOCUMENT_CATEGORIES,
  extractMapEvents,
  getAncestorIds,
  type MapPinEvent,
  type MigrationArc,
  type PlaceCluster,
} from '../utils/mapData';
import { getFullName } from '../utils/relationships';

interface MapViewProps {
  data: FamilyTreeData;
  focusPersonId?: string;
  onSelectPerson: (personId: string) => void;
  onOpenDocument: (docId: string) => void;
  onAttachDocument: (
    target: DocumentTargetRef,
    defaultCategory?: DocumentCategory,
    defaultTitle?: string
  ) => void;
  onSavePlaceCoords: (placeKey: string, coords: GeoCoords) => void;
}

const KIND_LABELS: Record<MapEventKind, string> = {
  birth: 'Nacimientos',
  death: 'Defunciones',
  marriage: 'Matrimonios',
  migration: 'Migraciones',
  residence: 'Residencias',
};

const KIND_SHORT: Record<MapEventKind, string> = {
  birth: 'Nacimiento',
  death: 'Defunción',
  marriage: 'Matrimonio',
  migration: 'Migración',
  residence: 'Residencia',
};

const KIND_COLORS: Record<MapEventKind | 'mixed', string> = {
  birth: '#244b3c',
  death: '#a65336',
  marriage: '#b08238',
  migration: '#435b6b',
  residence: '#6c6252',
  mixed: '#244b3c',
};

export const MapView: React.FC<MapViewProps> = ({
  data,
  focusPersonId,
  onSelectPerson,
  onOpenDocument,
  onAttachDocument,
  onSavePlaceCoords,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const [mapTick, setMapTick] = useState(0);

  // Modes & filters
  const [mode, setMode] = useState<MapMode>('places');
  const [activeKinds, setActiveKinds] = useState<Set<MapEventKind>>(
    () => new Set<MapEventKind>(['birth', 'death', 'marriage', 'migration', 'residence'])
  );
  const [onlyWithDocs, setOnlyWithDocs] = useState(false);
  const [scope, setScope] = useState<string>('all'); // 'all' | 'ancestors' | 'surname:<X>'
  const [migPerspective, setMigPerspective] = useState<'individual' | 'lineage'>('individual');
  const [migPersonId, setMigPersonId] = useState<string>('all');
  const [onlyDocumentedArcs, setOnlyDocumentedArcs] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Selection & unlocated places
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [selectedArcId, setSelectedArcId] = useState<string | null>(null);
  const [unlocatedOpen, setUnlocatedOpen] = useState(false);
  const [placingPlace, setPlacingPlace] = useState<string | null>(null);
  const [geocodingBusy, setGeocodingBusy] = useState(false);
  const [geocodeStatus, setGeocodeStatus] = useState<string | null>(null);
  const [extraCache, setExtraCache] = useState<Record<string, GeoCoords>>({});
  const placingPlaceRef = useRef<string | null>(null);
  const onSaveCoordsRef = useRef(onSavePlaceCoords);

  useEffect(() => {
    placingPlaceRef.current = placingPlace;
  }, [placingPlace]);

  useEffect(() => {
    onSaveCoordsRef.current = onSavePlaceCoords;
  }, [onSavePlaceCoords]);

  const surnames = useMemo(() => {
    const s = new Set<string>();
    for (const p of Object.values(data.people)) {
      const primary = p.lastName?.trim().split(/\s+/)[0];
      if (primary) s.add(primary);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [data.people]);

  const ancestorSet = useMemo(
    () => getAncestorIds(data, focusPersonId || data.meta.rootPersonId),
    [data, focusPersonId]
  );

  const { located: allLocated, unlocated } = useMemo(
    () => extractMapEvents(data, extraCache),
    [data, extraCache]
  );

  const scopedEvents = useMemo(() => {
    return allLocated.filter((ev) => {
      if (scope === 'ancestors') {
        if (!ancestorSet.has(ev.personId)) return false;
      } else if (scope.startsWith('surname:')) {
        const target = scope.slice('surname:'.length).toLowerCase();
        const person = data.people[ev.personId];
        if (!person || !person.lastName.toLowerCase().includes(target)) return false;
      }
      return true;
    });
  }, [allLocated, scope, ancestorSet, data.people]);

  const filteredPlaceEvents = useMemo(() => {
    return scopedEvents.filter((ev) => {
      if (!activeKinds.has(ev.kind)) return false;
      if (onlyWithDocs && ev.documentIds.length === 0) return false;
      return true;
    });
  }, [scopedEvents, activeKinds, onlyWithDocs]);

  const clusters = useMemo(
    () => clusterEventsByLocation(filteredPlaceEvents),
    [filteredPlaceEvents]
  );

  const allArcs = useMemo(
    () => buildMigrationArcs(data, scopedEvents, migPerspective, extraCache),
    [data, scopedEvents, migPerspective, extraCache]
  );

  const peopleWithArcs = useMemo(() => {
    const ids = new Set<string>();
    for (const a of allArcs) ids.add(a.personId);
    return Array.from(ids)
      .map((id) => data.people[id])
      .filter(Boolean)
      .sort((a, b) => getFullName(a).localeCompare(getFullName(b)));
  }, [allArcs, data]);

  const visibleArcs = useMemo(() => {
    return allArcs.filter((arc) => {
      if (onlyDocumentedArcs && !arc.documented && arc.documentIds.length === 0) return false;
      if (migPersonId !== 'all' && arc.personId !== migPersonId && arc.childPersonId !== migPersonId) {
        return false;
      }
      return true;
    });
  }, [allArcs, onlyDocumentedArcs, migPersonId]);

  const selectedCluster: PlaceCluster | undefined = useMemo(
    () => clusters.find((c) => c.id === selectedClusterId),
    [clusters, selectedClusterId]
  );

  const selectedArc: MigrationArc | undefined = useMemo(
    () => visibleArcs.find((a) => a.id === selectedArcId),
    [visibleArcs, selectedArcId]
  );

  const uniqueUnlocatedPlaces = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of unlocated) {
      map.set(ev.place, (map.get(ev.place) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [unlocated]);

  // Mount Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [-34.6, -56.8],
      zoom: 6,
      minZoom: 2,
      maxZoom: 18,
      zoomControl: false,
      worldCopyJump: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      className: 'map-archival-tiles',
    }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = markersLayer;

    let rafId = 0;
    const scheduleTick = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setMapTick((t) => t + 1);
      });
    };

    map.on('move', scheduleTick);
    map.on('zoom', scheduleTick);
    map.on('resize', scheduleTick);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!placingPlaceRef.current) return;
      const placeName = placingPlaceRef.current;
      const key = normalizePlaceKey(placeName);
      const coords: GeoCoords = {
        lat: Number(e.latlng.lat.toFixed(4)),
        lng: Number(e.latlng.lng.toFixed(4)),
        precision: 'exact',
        source: 'manual',
      };
      onSaveCoordsRef.current(key, coords);
      setExtraCache((prev) => ({ ...prev, [key]: coords }));
      setPlacingPlace(null);
      setGeocodeStatus(`Ubicado manualmente: ${placeName}`);
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setMapSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
      map.invalidateSize();
      scheduleTick();
    });
    ro.observe(el);

    setMapSize({ width: el.clientWidth, height: el.clientHeight });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Fit bounds helper
  const fitAll = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const points: [number, number][] = [];
    if (mode === 'places') {
      for (const c of clusters) points.push([c.lat, c.lng]);
    } else {
      for (const a of visibleArcs) {
        points.push([a.from.lat, a.from.lng], [a.to.lat, a.to.lng]);
      }
    }

    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 9, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(points);
    const isMobile = window.innerWidth <= 680;
    map.fitBounds(bounds, {
      paddingTopLeft: isMobile ? [32, 110] : [60, 90],
      paddingBottomRight: isMobile ? [32, 100] : [60, 80],
      maxZoom: mode === 'migrations' ? 7 : 10,
      animate: true,
    });
  }, [mode, clusters, visibleArcs]);

  // Fit when switching modes or on initial load
  const lastFitModeRef = useRef<string>('');
  useEffect(() => {
    const signature = `${mode}-${clusters.length > 0}-${visibleArcs.length > 0}`;
    if (lastFitModeRef.current === signature) return;
    if ((mode === 'places' && clusters.length > 0) || (mode === 'migrations' && visibleArcs.length > 0)) {
      lastFitModeRef.current = signature;
      const timer = window.setTimeout(fitAll, 60);
      return () => window.clearTimeout(timer);
    }
  }, [mode, clusters.length, visibleArcs.length, fitAll]);

  // Sync Leaflet markers layer
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (mode === 'places') {
      for (const cluster of clusters) {
        const isSelected = cluster.id === selectedClusterId;
        const count = cluster.events.length;
        const color = KIND_COLORS[cluster.dominantKind];
        const hasDocs = cluster.docCount > 0;
        const iconHtml = `
          <div class="map-pin-wrap ${isSelected ? 'is-selected' : ''}">
            <div class="map-pin ${count > 1 ? 'is-cluster' : ''}" style="background:${color}">
              <span>${count > 1 ? count : '•'}</span>
            </div>
            ${hasDocs ? '<span class="map-pin-doc-dot" title="Tiene documentos"></span>' : ''}
          </div>
        `;
        const marker = L.marker([cluster.lat, cluster.lng], {
          icon: L.divIcon({
            className: 'map-div-icon',
            html: iconHtml,
            iconSize: count > 1 ? [36, 36] : [26, 26],
            iconAnchor: count > 1 ? [18, 18] : [13, 13],
          }),
        });
        marker.on('click', () => {
          if (placingPlaceRef.current) return;
          setSelectedArcId(null);
          setSelectedClusterId(cluster.id);
        });
        marker.bindTooltip(
          `${cluster.placeLabel} (${count})`,
          { direction: 'top', offset: [0, -14], className: 'map-tooltip' }
        );
        marker.addTo(layer);
      }
    } else {
      // Migration endpoints
      const endpoints = new Map<string, { lat: number; lng: number; label: string; isDoc: boolean }>();
      for (const arc of visibleArcs) {
        const fk = `${arc.from.lat.toFixed(2)},${arc.from.lng.toFixed(2)}`;
        const tk = `${arc.to.lat.toFixed(2)},${arc.to.lng.toFixed(2)}`;
        if (!endpoints.has(fk)) {
          endpoints.set(fk, { lat: arc.from.lat, lng: arc.from.lng, label: arc.fromPlace, isDoc: arc.documented });
        }
        if (!endpoints.has(tk)) {
          endpoints.set(tk, { lat: arc.to.lat, lng: arc.to.lng, label: arc.toPlace, isDoc: arc.documented });
        }
      }
      for (const ep of endpoints.values()) {
        const marker = L.marker([ep.lat, ep.lng], {
          icon: L.divIcon({
            className: 'map-div-icon',
            html: `<div class="map-endpoint-dot ${ep.isDoc ? 'is-doc' : ''}"></div>`,
            iconSize: [14, 14],
            iconAnchor: [7, 7],
          }),
        });
        marker.bindTooltip(ep.label, { direction: 'top', offset: [0, -10], className: 'map-tooltip' });
        marker.addTo(layer);
      }
    }
  }, [mode, clusters, visibleArcs, selectedClusterId]);

  const toggleKind = (kind: MapEventKind) => {
    setActiveKinds((prev) => {
      const allFive = prev.size === 5;
      if (allFive) {
        return new Set<MapEventKind>([kind]);
      }
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
        if (next.size === 0) {
          return new Set<MapEventKind>(['birth', 'death', 'marriage', 'migration', 'residence']);
        }
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  const resetAllKinds = () => {
    setActiveKinds(new Set<MapEventKind>(['birth', 'death', 'marriage', 'migration', 'residence']));
  };

  const handleAutoGeocodeAll = async () => {
    if (geocodingBusy || uniqueUnlocatedPlaces.length === 0) return;
    setGeocodingBusy(true);
    let resolvedCount = 0;
    for (let i = 0; i < uniqueUnlocatedPlaces.length; i++) {
      const [placeName] = uniqueUnlocatedPlaces[i];
      setGeocodeStatus(`Ubicando ${i + 1} de ${uniqueUnlocatedPlaces.length}: ${placeName}…`);
      const coords = await geocodePlaceOnline(placeName);
      if (coords) {
        const key = normalizePlaceKey(placeName);
        onSavePlaceCoords(key, coords);
        setExtraCache((prev) => ({ ...prev, [key]: coords }));
        resolvedCount += 1;
      }
    }
    setGeocodingBusy(false);
    setGeocodeStatus(
      resolvedCount > 0
        ? `Se ubicaron ${resolvedCount} lugares automáticamente.`
        : 'No pudimos ubicar los lugares automáticamente; podés marcarlos haciendo clic en el mapa.'
    );
  };

  // Compute SVG screen coordinates for migration arcs via rAF so mapRef isn't read during render
  const [svgArcs, setSvgArcs] = useState<
    { arc: MigrationArc; d: string; mx: number; my: number; len: number }[]
  >([]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const map = mapRef.current;
      if (mode !== 'migrations' || !map || mapSize.width === 0) {
        setSvgArcs([]);
        return;
      }

      const computed = visibleArcs.map((arc) => {
        const p1 = map.latLngToContainerPoint([arc.from.lat, arc.from.lng]);
        const p2 = map.latLngToContainerPoint([arc.to.lat, arc.to.lng]);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const baseCurve = Math.min(110, Math.max(24, len * 0.22));
        const offset = baseCurve * (arc.curveIndex === 0 ? 1 : 1 + arc.curveIndex * 0.55);
        const cx = (p1.x + p2.x) / 2 + nx * offset;
        const cy = (p1.y + p2.y) / 2 + ny * offset;
        const mx = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
        const my = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;
        return {
          arc,
          d: `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
          mx,
          my,
          len,
        };
      });
      setSvgArcs(computed);
    });
    return () => cancelAnimationFrame(raf);
  }, [mode, visibleArcs, mapSize.width, mapTick]);

  const activeFilterCount =
    (activeKinds.size < 5 ? 1 : 0) + (onlyWithDocs ? 1 : 0) + (scope !== 'all' ? 1 : 0);

  const selectedArcPersonStops = useMemo(() => {
    if (!selectedArc || selectedArc.perspective !== 'individual') return [];
    return allLocated
      .filter((ev) => ev.personId === selectedArc.personId)
      .sort((a, b) => a.sortKey - b.sortKey);
  }, [selectedArc, allLocated]);

  const renderDocChips = (docIds: string[]) => {
    if (!docIds.length) return null;
    return (
      <div className="map-doc-chips">
        {docIds.map((docId) => {
          const doc = data.documents?.[docId];
          if (!doc) return null;
          return (
            <button
              key={docId}
              type="button"
              id={`map-doc-chip-${docId}`}
              className="doc-chip"
              onClick={() => onOpenDocument(docId)}
            >
              <FileText size={12} />
              <span>{doc.title}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const hasPanel = Boolean(selectedCluster || selectedArc);

  const orderedSvgArcs = useMemo(() => {
    return [...svgArcs].sort((a, b) => {
      const aActive = a.arc.id === selectedArcId ? 2 : a.arc.documented ? 1 : 0;
      const bActive = b.arc.id === selectedArcId ? 2 : b.arc.documented ? 1 : 0;
      return aActive - bActive;
    });
  }, [svgArcs, selectedArcId]);

  return (
    <div
      id="map-workspace"
      className={`map-workspace ${placingPlace ? 'is-placing' : ''} ${hasPanel ? 'has-panel' : ''}`}
    >
      <div ref={containerRef} id="leaflet-map-container" className="map-container" />

      {/* Synchronized SVG overlay for curved Migration Arrows */}
      {mode === 'migrations' && mapSize.width > 0 && (
        <svg
          className="map-arc-svg"
          width={mapSize.width}
          height={mapSize.height}
          viewBox={`0 0 ${mapSize.width} ${mapSize.height}`}
          aria-hidden="false"
        >
          <defs>
            <marker
              id="map-arrow-doc"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#435b6b" />
            </marker>
            <marker
              id="map-arrow-inferred"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#768078" />
            </marker>
            <marker
              id="map-arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 9 5 L 0 9 z" fill="#a65336" />
            </marker>
          </defs>

          {orderedSvgArcs.map(({ arc, d, mx, my, len }) => {
            const isActive = arc.id === selectedArcId;
            const hasSelection = Boolean(selectedArcId);
            const dimmed = hasSelection && !isActive;
            const strokeColor = isActive
              ? '#a65336'
              : arc.documented
                ? '#435b6b'
                : '#768078';
            const markerId = isActive
              ? 'url(#map-arrow-active)'
              : arc.documented
                ? 'url(#map-arrow-doc)'
                : 'url(#map-arrow-inferred)';
            const badgeText = arc.label.length > 26 ? `${arc.label.slice(0, 25)}…` : arc.label;
            const badgeW = Math.max(76, Math.round(badgeText.length * 6.4 + 22));

            return (
              <g
                key={arc.id}
                className={`map-arc-group ${dimmed ? 'is-dimmed' : ''} ${isActive ? 'is-active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedClusterId(null);
                  setSelectedArcId(arc.id);
                }}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isActive ? 3.2 : arc.documented ? 2.5 : 1.8}
                  strokeDasharray={arc.documented ? undefined : '6 5'}
                  strokeLinecap="round"
                  markerEnd={markerId}
                />
                {/* Wide transparent hit path for easy mobile/desktop tapping */}
                <path
                  id={`map-arc-hit-${arc.id}`}
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="18"
                  className="map-arc-hit"
                />
                {(len > 65 || isActive) && (
                  <g transform={`translate(${mx.toFixed(1)}, ${my.toFixed(1)})`} className="map-arc-badge-g">
                    <rect
                      x={-badgeW / 2}
                      y={-11}
                      width={badgeW}
                      height={22}
                      rx={11}
                      fill={isActive ? '#a65336' : arc.documented ? '#fdfbf7' : '#f7f3ec'}
                      stroke={strokeColor}
                      strokeWidth={isActive ? 1.5 : 1}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="10.5"
                      fontWeight="600"
                      fill={isActive ? '#fdfbf7' : '#1d2420'}
                    >
                      {badgeText}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {/* Top Floating Controls */}
      <div className="map-toolbar-top">
        <div className="map-toolbar-row">
          <div className="segmented-control" role="group" aria-label="Modo del mapa">
            <button
              id="map-mode-places"
              className={`segmented-btn ${mode === 'places' ? 'active' : ''}`}
              onClick={() => {
                setMode('places');
                setSelectedArcId(null);
              }}
            >
              <MapPin size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
              Lugares
            </button>
            <button
              id="map-mode-migrations"
              className={`segmented-btn ${mode === 'migrations' ? 'active' : ''}`}
              onClick={() => {
                setMode('migrations');
                setSelectedClusterId(null);
              }}
            >
              <Navigation size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
              Migraciones
            </button>
          </div>

          <button
            id="btn-map-mobile-filters"
            type="button"
            className={`btn btn-secondary btn-sm map-mobile-filter-btn ${mobileFiltersOpen ? 'is-open' : ''}`}
            onClick={() => setMobileFiltersOpen((v) => !v)}
          >
            <Filter size={13} />
            Filtros
            {activeFilterCount > 0 && <span className="filter-count-dot">{activeFilterCount}</span>}
          </button>

          {uniqueUnlocatedPlaces.length > 0 && (
            <button
              id="btn-map-unlocated"
              type="button"
              className="btn btn-sm map-unlocated-pill"
              onClick={() => setUnlocatedOpen((v) => !v)}
            >
              <AlertCircle size={13} />
              {uniqueUnlocatedPlaces.length} sin ubicar
            </button>
          )}
        </div>

        {/* Filter Chips Row */}
        <div className={`map-filter-strip ${mobileFiltersOpen ? 'is-mobile-open' : ''}`}>
          {mode === 'places' ? (
            <>
              <button
                id="map-filter-all"
                type="button"
                className={`map-chip ${activeKinds.size === 5 ? 'active' : ''}`}
                onClick={resetAllKinds}
              >
                Todos ({scopedEvents.length})
              </button>
              {(['birth', 'death', 'marriage', 'migration', 'residence'] as MapEventKind[]).map(
                (k) => {
                  const count = scopedEvents.filter((e) => e.kind === k).length;
                  const active = activeKinds.size < 5 && activeKinds.has(k);
                  return (
                    <button
                      key={k}
                      id={`map-filter-${k}`}
                      type="button"
                      className={`map-chip ${active ? 'active' : ''}`}
                      onClick={() => toggleKind(k)}
                    >
                      <span className="legend-swatch" style={{ background: KIND_COLORS[k] }} />
                      {KIND_LABELS[k]} ({count})
                    </button>
                  );
                }
              )}
              <button
                id="map-filter-docs"
                type="button"
                className={`map-chip ${onlyWithDocs ? 'active' : ''}`}
                onClick={() => setOnlyWithDocs((v) => !v)}
              >
                <FileText size={12} /> Con documentos
              </button>
              <select
                id="map-scope-select"
                className="map-inline-select"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                aria-label="Alcance de personas"
              >
                <option value="all">Todo el árbol</option>
                <option value="ancestors">Solo ancestros del foco</option>
                {surnames.map((sn) => (
                  <option key={sn} value={`surname:${sn}`}>
                    Apellido: {sn}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <div className="segmented-control">
                <button
                  id="mig-mode-individual"
                  type="button"
                  className={`segmented-btn ${migPerspective === 'individual' ? 'active' : ''}`}
                  onClick={() => {
                    setMigPerspective('individual');
                    setSelectedArcId(null);
                  }}
                >
                  Por persona
                </button>
                <button
                  id="mig-mode-lineage"
                  type="button"
                  className={`segmented-btn ${migPerspective === 'lineage' ? 'active' : ''}`}
                  onClick={() => {
                    setMigPerspective('lineage');
                    setSelectedArcId(null);
                  }}
                >
                  Por linaje
                </button>
              </div>
              <select
                id="mig-person-select"
                className="map-inline-select"
                value={migPersonId}
                onChange={(e) => {
                  setMigPersonId(e.target.value);
                  setSelectedArcId(null);
                }}
                aria-label="Filtrar por persona"
              >
                <option value="all">Todas las rutas ({allArcs.length})</option>
                {peopleWithArcs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getFullName(p)}
                  </option>
                ))}
              </select>
              <button
                id="mig-filter-documented"
                type="button"
                className={`map-chip ${onlyDocumentedArcs ? 'active' : ''}`}
                onClick={() => setOnlyDocumentedArcs((v) => !v)}
              >
                <Ship size={12} /> Solo con respaldo / viaje
              </button>
            </>
          )}
        </div>

        {/* Manual Placement Banner */}
        {placingPlace && (
          <div className="map-placing-banner">
            <Crosshair size={14} />
            <span>
              Hacé clic en el mapa para ubicar <strong>{placingPlace}</strong>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPlacingPlace(null)}
            >
              Cancelar
            </button>
          </div>
        )}

        {/* Unlocated Places Popover */}
        {unlocatedOpen && uniqueUnlocatedPlaces.length > 0 && (
          <div className="map-unlocated-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>Lugares sin coordenadas</strong>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 26, height: 26 }}
                onClick={() => setUnlocatedOpen(false)}
              >
                <X size={13} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
              {uniqueUnlocatedPlaces.map(([placeName, count]) => (
                <div key={placeName} className="relation-chip" style={{ padding: '6px 9px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="relation-name" style={{ fontSize: 12.5 }}>{placeName}</div>
                    <div className="relation-meta">{count} evento(s)</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setPlacingPlace(placeName);
                      setUnlocatedOpen(false);
                    }}
                  >
                    Ubicar
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ width: '100%', marginTop: 10 }}
              disabled={geocodingBusy}
              onClick={handleAutoGeocodeAll}
            >
              <Sparkles size={13} />
              {geocodingBusy ? 'Buscando coordenadas…' : 'Ubicar automáticamente'}
            </button>
            {geocodeStatus && (
              <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 6 }}>
                {geocodeStatus}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom-left Map Controls */}
      <div className="tree-toolbar-bottom">
        <button
          id="btn-map-zoom-out"
          className="btn-icon"
          aria-label="Alejar mapa"
          onClick={() => mapRef.current?.zoomOut()}
        >
          <Minus size={15} />
        </button>
        <button
          id="btn-map-zoom-in"
          className="btn-icon"
          aria-label="Acercar mapa"
          onClick={() => mapRef.current?.zoomIn()}
        >
          <Plus size={15} />
        </button>
        <button
          id="btn-map-fit"
          className="btn-icon"
          aria-label="Ajustar vista al árbol"
          title="Ver todos los puntos o rutas"
          onClick={fitAll}
        >
          <Maximize2 size={15} />
        </button>
      </div>

      {/* Bottom-right Legend (hidden when detail panel is open on desktop) */}
      {!selectedCluster && !selectedArc && (
        <div className="tree-legend map-legend" aria-hidden="true">
          {mode === 'places' ? (
            <>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: KIND_COLORS.birth }} />
                Nacimiento
              </span>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: KIND_COLORS.death }} />
                Defunción
              </span>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: KIND_COLORS.marriage }} />
                Matrimonio
              </span>
              <span className="legend-item">
                <span className="legend-swatch" style={{ background: KIND_COLORS.migration }} />
                Migración
              </span>
            </>
          ) : (
            <>
              <span className="legend-item">
                <span className="legend-line solid" />
                Viaje documentado
              </span>
              <span className="legend-item">
                <span className="legend-line dashed" />
                Movimiento inferido
              </span>
            </>
          )}
        </div>
      )}

      {/* Detail Panel (Right Drawer on Desktop, Bottom Sheet on Mobile) */}
      {selectedCluster && (
        <aside id="map-detail-panel" className="map-detail-panel" aria-label="Eventos en este lugar">
          <div className="map-panel-header">
            <div style={{ minWidth: 0 }}>
              <div className="map-panel-eyebrow">
                <MapPin size={12} /> {selectedCluster.events.length}{' '}
                {selectedCluster.events.length === 1 ? 'evento' : 'eventos'}
              </div>
              <h2 className="map-panel-title">{selectedCluster.placeLabel}</h2>
            </div>
            <button
              id="btn-close-map-panel"
              className="btn-icon"
              aria-label="Cerrar detalle del lugar"
              onClick={() => setSelectedClusterId(null)}
            >
              <X size={15} />
            </button>
          </div>

          <div className="map-panel-body">
            {selectedCluster.events.map((ev: MapPinEvent) => (
              <div key={ev.id} className="map-event-card">
                <div className="map-event-head">
                  <span
                    className="doc-badge"
                    style={{
                      background: `${KIND_COLORS[ev.kind]}1a`,
                      color: KIND_COLORS[ev.kind],
                    }}
                  >
                    {KIND_SHORT[ev.kind]}
                  </span>
                  {ev.dateDisplay && <span className="doc-date-mono">{ev.dateDisplay}</span>}
                </div>
                <div className="map-event-title">{ev.title}</div>
                {ev.vessel && (
                  <div className="map-event-sub">
                    <Ship size={12} /> {ev.vessel}
                    {ev.port ? ` · ${ev.port}` : ''}
                  </div>
                )}

                {renderDocChips(ev.documentIds)}

                <div className="map-event-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onAttachDocument(
                        ev.target,
                        ev.defaultDocCategory,
                        `${DOCUMENT_CATEGORIES[ev.defaultDocCategory].label} — ${ev.subtitle}`
                      )
                    }
                  >
                    <FilePlus2 size={13} /> Adjuntar doc
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onSelectPerson(ev.personId)}
                  >
                    <User size={13} /> Ver perfil
                  </button>
                </div>
              </div>
            ))}
          </div>
        </aside>
      )}

      {selectedArc && (
        <aside id="map-detail-panel" className="map-detail-panel" aria-label="Detalle de migración">
          <div className="map-panel-header">
            <div style={{ minWidth: 0 }}>
              <div className="map-panel-eyebrow">
                <Compass size={12} />{' '}
                {selectedArc.documented ? 'Travesía registrada' : 'Movimiento inferido'} ·{' '}
                {selectedArc.distanceKm.toLocaleString('es-UY')} km
              </div>
              <h2 className="map-panel-title">{selectedArc.personName}</h2>
            </div>
            <button
              id="btn-close-map-panel"
              className="btn-icon"
              aria-label="Cerrar detalle de ruta"
              onClick={() => setSelectedArcId(null)}
            >
              <X size={15} />
            </button>
          </div>

          <div className="map-panel-body">
            <div className="map-route-card">
              <div className="map-route-endpoints">
                <div>
                  <div className="fact-label">Origen</div>
                  <div className="fact-value">{selectedArc.fromPlace}</div>
                </div>
                <ArrowRight size={16} style={{ color: 'var(--accent-terracotta)', flexShrink: 0 }} />
                <div>
                  <div className="fact-label">Destino</div>
                  <div className="fact-value">{selectedArc.toPlace}</div>
                </div>
              </div>
              {selectedArc.dateLabel && (
                <div className="map-event-sub" style={{ marginTop: 8 }}>
                  Fecha: <strong>{selectedArc.dateLabel}</strong>
                </div>
              )}
              {selectedArc.vessel && (
                <div className="map-event-sub">
                  <Ship size={13} /> Embarcación: <strong>{selectedArc.vessel}</strong>
                  {selectedArc.port ? ` (${selectedArc.port})` : ''}
                </div>
              )}
            </div>

            <div>
              <h3 className="drawer-section-title">Documentos de respaldo</h3>
              {selectedArc.documentIds.length > 0 ? (
                renderDocChips(selectedArc.documentIds)
              ) : (
                <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--ink-muted)' }}>
                  Todavía no hay una lista de pasajeros o acta adjunta a este tramo.
                </p>
              )}
              <button
                type="button"
                id="btn-arc-attach-doc"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: 8 }}
                onClick={() =>
                  onAttachDocument(
                    selectedArc.target,
                    selectedArc.documented ? 'passenger_list' : 'immigration',
                    `Registro migratorio — ${selectedArc.personName}`
                  )
                }
              >
                <FilePlus2 size={13} /> Adjuntar documento
              </button>
            </div>

            {selectedArcPersonStops.length > 0 && (
              <div>
                <h3 className="drawer-section-title">Recorrido vital</h3>
                <div className="relation-group">
                  {selectedArcPersonStops.map((stop) => (
                    <div key={stop.id} className="relation-chip" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
                        <span className="relation-name" style={{ fontSize: 12.5 }}>
                          {KIND_SHORT[stop.kind]} · {stop.place}
                        </span>
                        <span className="doc-date-mono">{stop.year || ''}</span>
                      </div>
                      {stop.documentIds.length > 0 && renderDocChips(stop.documentIds)}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => onSelectPerson(selectedArc.childPersonId || selectedArc.personId)}
            >
              <User size={13} /> Ver perfil completo
            </button>
          </div>
        </aside>
      )}
    </div>
  );
};
