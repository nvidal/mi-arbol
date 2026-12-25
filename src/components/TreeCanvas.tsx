import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  GitBranch,
  Maximize2,
  Minus,
  Plus,
  UserPlus,
} from 'lucide-react';
import type { FamilyTreeData, Gender, Person, TreeMode } from '../types/genealogy';
import { formatLifespan } from '../utils/dates';
import { getFullName, getInitials } from '../utils/relationships';
import { CARD_H, CARD_W, computeTreeLayout } from '../utils/treeLayout';

interface TreeCanvasProps {
  data: FamilyTreeData;
  focusPersonId: string | undefined;
  selectedPersonId: string | undefined;
  onSelectPerson: (id: string) => void;
  onFocusPerson: (id: string) => void;
  onAddStandalonePerson: () => void;
}

function avatarToneClass(gender: Gender): string {
  if (gender === 'M') return 'avatar-m';
  if (gender === 'F') return 'avatar-f';
  return 'avatar-u';
}

export const TreeCanvas: React.FC<TreeCanvasProps> = ({
  data,
  focusPersonId,
  selectedPersonId,
  onSelectPerson,
  onFocusPerson,
  onAddStandalonePerson,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<TreeMode>('hourglass');
  const [maxDepth, setMaxDepth] = useState<number>(4);
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 0.92 });
  const [isDragging, setIsDragging] = useState(false);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    transform: { x: number; y: number; scale: number };
  } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const movedRef = useRef(false);

  const layout = useMemo(
    () => computeTreeLayout(data, focusPersonId, mode, maxDepth, maxDepth),
    [data, focusPersonId, mode, maxDepth]
  );

  const focusPerson: Person | undefined = focusPersonId
    ? data.people[focusPersonId]
    : data.meta.rootPersonId
      ? data.people[data.meta.rootPersonId]
      : undefined;

  const fitToScreen = useCallback(() => {
    const el = viewportRef.current;
    if (!el || layout.nodes.length === 0) return;
    const rect = el.getBoundingClientRect();
    const isMobile = rect.width < 680;
    const padX = isMobile ? 20 : 80;
    const padTop = isMobile ? 104 : 96;
    const padBottom = isMobile ? 74 : 76;
    const availW = Math.max(160, rect.width - padX * 2);
    const availH = Math.max(160, rect.height - padTop - padBottom);

    const scaleX = availW / Math.max(layout.bounds.width, CARD_W);
    const scaleY = availH / Math.max(layout.bounds.height, CARD_H);
    const minScale = isMobile ? 0.22 : 0.35;
    const scale = Math.min(1.05, Math.max(minScale, Math.min(scaleX, scaleY)));

    const centerX = (layout.bounds.minX + layout.bounds.maxX) / 2;
    const centerY = (layout.bounds.minY + layout.bounds.maxY) / 2;

    setTransform({
      x: rect.width / 2 - centerX * scale,
      y: padTop + availH / 2 - centerY * scale,
      scale,
    });
  }, [layout]);

  const centerOnFocus = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const scale = rect.width < 680 ? 0.85 : 0.95;
    setTransform({
      x: rect.width / 2 - layout.focusCenter.x * scale,
      y: rect.height / 2 - layout.focusCenter.y * scale,
      scale,
    });
  }, [layout.focusCenter.x, layout.focusCenter.y]);

  // Fit whenever focus person or mode changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fitToScreen();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [focusPersonId, mode, maxDepth, fitToScreen]);

  // Re-fit on viewport resize / orientation change
  useEffect(() => {
    let resizeTimer: number | null = null;
    const handleResize = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => fitToScreen(), 120);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (resizeTimer) window.clearTimeout(resizeTimer);
    };
  }, [fitToScreen]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.91;
    setTransform((prev) => {
      const nextScale = Math.min(2, Math.max(0.22, prev.scale * zoomFactor));
      const worldX = (pointerX - prev.x) / prev.scale;
      const worldY = (pointerY - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: pointerX - worldX * nextScale,
        y: pointerY - worldY * nextScale,
      };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const el = viewportRef.current;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      movedRef.current = false;
      pinchRef.current = null;
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        tx: transform.x,
        ty: transform.y,
      };
      setIsDragging(false);
    } else if (pointersRef.current.size === 2 && el) {
      const pts = Array.from(pointersRef.current.values());
      const rect = el.getBoundingClientRect();
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      pinchRef.current = {
        distance: Math.hypot(dx, dy) || 1,
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        transform: { ...transform },
      };
      dragStartRef.current = null;
      movedRef.current = true;
      setIsDragging(true);
      el.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const el = viewportRef.current;
    if (pointersRef.current.size >= 2 && pinchRef.current && el) {
      const pts = Array.from(pointersRef.current.values());
      const rect = el.getBoundingClientRect();
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const curMidX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const curMidY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const base = pinchRef.current;
      const nextScale = Math.min(2, Math.max(0.22, base.transform.scale * (dist / base.distance)));
      const worldX = (base.midX - base.transform.x) / base.transform.scale;
      const worldY = (base.midY - base.transform.y) / base.transform.scale;
      movedRef.current = true;
      setTransform({
        scale: nextScale,
        x: curMidX - worldX * nextScale,
        y: curMidY - worldY * nextScale,
      });
      return;
    }

    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (!movedRef.current && Math.hypot(dx, dy) > 6) {
      movedRef.current = true;
      setIsDragging(true);
      try {
        el?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer already released
      }
    }
    if (movedRef.current) {
      setTransform((prev) => ({
        ...prev,
        x: dragStartRef.current!.tx + dx,
        y: dragStartRef.current!.ty + dy,
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      dragStartRef.current = {
        x: remaining.x,
        y: remaining.y,
        tx: transform.x,
        ty: transform.y,
      };
    } else if (pointersRef.current.size === 0) {
      setIsDragging(false);
      dragStartRef.current = null;
    }
  };

  const zoomBy = (factor: number) => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setTransform((prev) => {
      const nextScale = Math.min(2, Math.max(0.22, prev.scale * factor));
      const worldX = (cx - prev.x) / prev.scale;
      const worldY = (cy - prev.y) / prev.scale;
      return {
        scale: nextScale,
        x: cx - worldX * nextScale,
        y: cy - worldY * nextScale,
      };
    });
  };

  if (layout.nodes.length === 0) {
    return (
      <div className="tree-viewport" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="surface-card" style={{ textAlign: 'center', maxWidth: 400 }}>
          <h2>Tu árbol aún está vacío</h2>
          <p className="page-subtitle" style={{ marginBottom: 18 }}>
            Agregá la primera persona o importá tu archivo GEDCOM desde MyHeritage.
          </p>
          <button id="btn-empty-add-person" className="btn btn-primary" onClick={onAddStandalonePerson}>
            <UserPlus size={16} /> Agregar primera persona
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={viewportRef}
      id="tree-viewport"
      className={`tree-viewport ${isDragging ? 'dragging' : ''}`}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Top Left Mode & Focus Controls */}
      <div className="tree-toolbar-top">
        <div className="segmented-control" role="group" aria-label="Modo de visualización del árbol">
          <button
            id="mode-hourglass"
            className={`segmented-btn ${mode === 'hourglass' ? 'active' : ''}`}
            onClick={() => setMode('hourglass')}
          >
            Completo
          </button>
          <button
            id="mode-ancestors"
            className={`segmented-btn ${mode === 'ancestors' ? 'active' : ''}`}
            onClick={() => setMode('ancestors')}
          >
            Ancestros
          </button>
          <button
            id="mode-descendants"
            className={`segmented-btn ${mode === 'descendants' ? 'active' : ''}`}
            onClick={() => setMode('descendants')}
          >
            Descendientes
          </button>
        </div>

        <div className="segmented-control" role="group" aria-label="Profundidad de generaciones">
          {[3, 4, 5].map((d) => (
            <button
              key={d}
              id={`depth-${d}`}
              className={`segmented-btn ${maxDepth === d ? 'active' : ''}`}
              onClick={() => setMaxDepth(d)}
              title={`Mostrar hasta ${d} generaciones`}
            >
              {d} gen.
            </button>
          ))}
        </div>

        {focusPerson && (
          <div className="focus-pill">
            <GitBranch size={14} style={{ color: 'var(--accent-forest)' }} />
            <span>
              Centro: <strong>{getFullName(focusPerson)}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Stage with SVG edges & HTML person cards */}
      <div
        className="tree-stage"
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
        }}
      >
        <svg className="tree-edges-svg" width="1" height="1">
          {layout.edges.map((edge) => (
            <g key={edge.id}>
              <path
                d={edge.d}
                className={edge.kind === 'marriage' ? 'edge-marriage' : 'edge-lineage'}
              />
              {edge.label && edge.labelX !== undefined && edge.labelY !== undefined && (
                <text x={edge.labelX} y={edge.labelY} className="edge-label-pill">
                  {edge.label}
                </text>
              )}
            </g>
          ))}
        </svg>

        {layout.nodes.map((node) => {
          const { person } = node;
          const isSelected = selectedPersonId === person.id;
          const isFocus = node.role === 'focus';
          const lifespan = formatLifespan(person.birth?.date, person.death?.date, person.isLiving);

          return (
            <div
              key={node.key}
              id={`tree-node-${person.id}`}
              className={`person-node ${isSelected ? 'is-selected' : ''} ${isFocus ? 'is-focus' : ''}`}
              style={{ left: node.x, top: node.y, width: CARD_W, height: CARD_H }}
              onClick={(e) => {
                e.stopPropagation();
                if (movedRef.current) return;
                onSelectPerson(person.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onFocusPerson(person.id);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPerson(person.id);
                }
              }}
              aria-label={`${getFullName(person)} ${lifespan}`}
            >
              {isFocus && <span className="focus-badge">Foco</span>}

              {node.hasHiddenAncestors && (
                <button
                  className="node-expand-hint top"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusPerson(person.id);
                  }}
                  title="Centrar árbol en esta persona para ver sus ancestros"
                >
                  ↑ Ver ancestros
                </button>
              )}

              {node.hasHiddenDescendants && (
                <button
                  className="node-expand-hint bottom"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusPerson(person.id);
                  }}
                  title="Centrar árbol en esta persona para ver su descendencia"
                >
                  ↓ Ver descendencia
                </button>
              )}

              <div className={`person-avatar ${avatarToneClass(person.gender)}`}>
                {person.photoUrl ? (
                  <img src={person.photoUrl} alt={getFullName(person)} loading="lazy" />
                ) : (
                  <span>{getInitials(person)}</span>
                )}
              </div>

              <div className="person-node-body">
                <div className="person-node-name">{person.firstName || 'Sin nombre'}</div>
                <div className="person-node-surname">{person.lastName || '—'}</div>
                <div className="person-node-meta">
                  <span>{lifespan || 'Sin fechas'}</span>
                </div>
              </div>

              {!isFocus && (
                <button
                  className="node-focus-btn"
                  title="Centrar árbol en esta persona"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFocusPerson(person.id);
                  }}
                >
                  <Crosshair size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Left Zoom Controls */}
      <div className="tree-toolbar-bottom">
        <button
          id="btn-zoom-out"
          className="btn-icon"
          onClick={() => zoomBy(0.85)}
          title="Alejar"
          aria-label="Alejar"
        >
          <Minus size={15} />
        </button>
        <span className="zoom-readout">{Math.round(transform.scale * 100)}%</span>
        <button
          id="btn-zoom-in"
          className="btn-icon"
          onClick={() => zoomBy(1.18)}
          title="Acercar"
          aria-label="Acercar"
        >
          <Plus size={15} />
        </button>
        <button
          id="btn-fit-tree"
          className="btn-icon"
          onClick={fitToScreen}
          title="Ajustar árbol completo en pantalla"
          aria-label="Ajustar a pantalla"
        >
          <Maximize2 size={15} />
        </button>
        <button
          id="btn-center-focus"
          className="btn-icon"
          onClick={centerOnFocus}
          title="Centrar en persona foco"
          aria-label="Centrar en foco"
        >
          <Crosshair size={15} />
        </button>
      </div>

      {/* Subtle Bottom Right Legend */}
      <div className="tree-legend" aria-hidden="true">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--accent-ochre)' }} />
          Unión / matrimonio
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: 'var(--accent-forest)' }} />
          Doble clic para centrar rama
        </span>
      </div>
    </div>
  );
};
