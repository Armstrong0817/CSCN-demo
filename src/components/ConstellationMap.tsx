import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  GroundNode,
  GroundNodeId,
  SatelliteBase,
  TaskRecord,
  VisibilityFilter,
} from '../types/sim';
import {
  CHINA_OUTLINE,
  MAX_VIS_DISTANCE_KM,
  MIN_ELEVATION_DEG,
  TERMINAL_META,
  WORLD_POLYGONS,
} from '../data/geoAndConfig';
import { computeElevationAndDistance, pairKey } from '../engine/constellation';

export type MapViewportMode = 'global' | 'apac';

interface ConstellationMapProps {
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  tasks: TaskRecord[];
  visibility: VisibilityFilter;
  selectedNodeId: string;
  pairTargetId: string;
  faultedPairKeys: Set<string>;
  onSelectNode: (id: string, isPairPick?: boolean) => void;
  stationFilterActive?: boolean;
  filterStationId?: GroundNodeId | null;
  highlightedSatIds?: Set<string>;
}

const BOUNDS: Record<MapViewportMode, { minLon: number; maxLon: number; minLat: number; maxLat: number }> = {
  global: { minLon: -180, maxLon: 180, minLat: -66, maxLat: 80 },
  apac: { minLon: 52, maxLon: 152, minLat: -4, maxLat: 58 },
};

export const ConstellationMap: React.FC<ConstellationMapProps> = ({
  sats,
  groundNodes,
  tasks,
  visibility,
  selectedNodeId,
  pairTargetId,
  faultedPairKeys,
  onSelectNode,
  stationFilterActive = false,
  filterStationId = null,
  highlightedSatIds,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [viewportMode, setViewportMode] = useState<MapViewportMode>('global');
  const [pairPickMode, setPairPickMode] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ label: string; x: number; y: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 960, h: 420 });

  // Measure container dynamically
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const project = useCallback(
    (lon: number, lat: number, w: number, h: number) => {
      const b = BOUNDS[viewportMode];
      const padX = 28;
      const padY = 20;
      const drawW = w - padX * 2;
      const drawH = h - padY * 2;
      const x = padX + ((lon - b.minLon) / (b.maxLon - b.minLon)) * drawW;
      const y = padY + ((b.maxLat - lat) / (b.maxLat - b.minLat)) * drawH;
      return { x, y };
    },
    [viewportMode]
  );

  // Main Canvas draw loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = size;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background
    ctx.fillStyle = '#070B12';
    ctx.fillRect(0, 0, w, h);

    const b = BOUNDS[viewportMode];
    const padX = 28;
    const padY = 20;
    const drawW = w - padX * 2;
    const drawH = h - padY * 2;

    // Map border frame
    ctx.fillStyle = '#080E18';
    ctx.fillRect(padX, padY, drawW, drawH);

    // Clip to projection box
    ctx.save();
    ctx.beginPath();
    ctx.rect(padX, padY, drawW, drawH);
    ctx.clip();

    // 2. Graticule grid
    ctx.strokeStyle = '#121D2E';
    ctx.lineWidth = 0.8;
    ctx.font = '9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#475569';

    const lonStep = viewportMode === 'global' ? 30 : 10;
    const latStep = viewportMode === 'global' ? 20 : 10;

    for (let lon = Math.ceil(b.minLon / lonStep) * lonStep; lon <= b.maxLon; lon += lonStep) {
      const p = project(lon, 0, w, h);
      ctx.beginPath();
      ctx.moveTo(p.x, padY);
      ctx.lineTo(p.x, padY + drawH);
      ctx.stroke();
    }
    for (let lat = Math.ceil(b.minLat / latStep) * latStep; lat <= b.maxLat; lat += latStep) {
      const p = project(0, lat, w, h);
      ctx.beginPath();
      ctx.strokeStyle = lat === 0 ? '#1C304A' : '#121D2E';
      ctx.moveTo(padX, p.y);
      ctx.lineTo(padX + drawW, p.y);
      ctx.stroke();
    }

    // 3. World simplified landmasses
    ctx.fillStyle = '#111A29';
    ctx.strokeStyle = '#1F2F47';
    ctx.lineWidth = 0.9;
    for (const poly of WORLD_POLYGONS) {
      ctx.beginPath();
      poly.forEach(([lon, lat], i) => {
        const pt = project(lon, lat, w, h);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Highlight China region subtly for domestic evaluation clarity
    ctx.beginPath();
    CHINA_OUTLINE.forEach(([lon, lat], i) => {
      const pt = project(lon, lat, w, h);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // 4. Ground station visibility footprints (approx 20° angular radius ~ 2200km)
    const rx = (20.2 / (b.maxLon - b.minLon)) * drawW;
    const ry = (19.6 / (b.maxLat - b.minLat)) * drawH;
    for (const g of groundNodes) {
      const pt = project(g.lon, g.lat, w, h);
      const isFilterFocus = stationFilterActive && filterStationId === g.id;
      const isDimmed = stationFilterActive && filterStationId && filterStationId !== g.id;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, rx * (1 / Math.max(0.55, Math.cos((g.lat * Math.PI) / 180))), ry, 0, 0, Math.PI * 2);
      if (isFilterFocus) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.10)';
        ctx.fill();
        ctx.setLineDash([6, 3]);
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = isDimmed
          ? 'rgba(148, 163, 184, 0.01)'
          : g.kind === 'datacenter'
            ? 'rgba(167, 139, 250, 0.05)'
            : 'rgba(34, 211, 238, 0.04)';
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isDimmed
          ? 'rgba(100, 116, 139, 0.12)'
          : g.kind === 'datacenter'
            ? 'rgba(167, 139, 250, 0.28)'
            : 'rgba(34, 211, 238, 0.26)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const groundMap = new Map(groundNodes.map((g) => [g.id, g]));
    const satMap = new Map(sats.map((s) => [s.id, s]));

    const getCoord = (id: string): { x: number; y: number } | null => {
      const g = groundMap.get(id as GroundNode['id']);
      if (g) return project(g.lon, g.lat, w, h);
      const s = satMap.get(id);
      if (s) return project(s.lon, s.lat, w, h);
      const term = TERMINAL_META[id as keyof typeof TERMINAL_META];
      if (term) return project(term.lon, term.lat, w, h);
      return null;
    };

    // 5. Visible links layer
    if (visibility.links) {
      // Backbone fiber between gateways and Beijing Ground Center
      const dc = groundMap.get('dc-bj')!;
      const dcPt = project(dc.lon, dc.lat, w, h);
      for (const g of groundNodes) {
        if (g.kind === 'gateway') {
          const gp = project(g.lon, g.lat, w, h);
          const broken = faultedPairKeys.has(pairKey(dc.id, g.id));
          ctx.beginPath();
          ctx.moveTo(dcPt.x, dcPt.y);
          ctx.lineTo(gp.x, gp.y);
          if (broken) {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = '#F43F5E';
            ctx.lineWidth = 1.6;
          } else {
            ctx.strokeStyle = 'rgba(96, 165, 250, 0.45)';
            ctx.lineWidth = 1.3;
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Satellite-to-ground visible links
      for (const sat of sats) {
        if (sat.tier === 'physical' && !visibility.physical) continue;
        if (sat.tier === 'vm' && !visibility.vm) continue;
        if (sat.tier === 'software' && !visibility.software) continue;
        if (!sat.bestGroundId || sat.visibleToGroundIds.length === 0) continue;

        const sp = project(sat.lon, sat.lat, w, h);
        for (const gid of sat.visibleToGroundIds) {
          const g = groundMap.get(gid);
          if (!g) continue;
          const gp = project(g.lon, g.lat, w, h);
          const broken = faultedPairKeys.has(pairKey(sat.id, g.id));
          const isMatchedFilterLink =
            stationFilterActive &&
            filterStationId === gid &&
            (!highlightedSatIds || highlightedSatIds.has(sat.id));
          const isDimmedLink = stationFilterActive && !isMatchedFilterLink;

          if (broken) {
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = isDimmedLink ? 'rgba(244, 63, 94, 0.22)' : '#F43F5E';
            ctx.lineWidth = isMatchedFilterLink ? 1.8 : 1.5;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(gp.x, gp.y);
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (isMatchedFilterLink) {
            ctx.beginPath();
            ctx.strokeStyle =
              sat.tier === 'physical'
                ? 'rgba(251, 191, 36, 0.92)'
                : sat.tier === 'vm'
                  ? 'rgba(34, 211, 238, 0.85)'
                  : 'rgba(147, 197, 253, 0.55)';
            ctx.lineWidth = sat.tier === 'physical' ? 1.8 : sat.tier === 'vm' ? 1.4 : 0.95;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(gp.x, gp.y);
            ctx.stroke();
          } else if (sat.tier === 'physical') {
            ctx.beginPath();
            ctx.strokeStyle = isDimmedLink ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.65)';
            ctx.lineWidth = 1.3;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(gp.x, gp.y);
            ctx.stroke();
          } else if (sat.tier === 'vm') {
            ctx.beginPath();
            ctx.strokeStyle = isDimmedLink ? 'rgba(34, 211, 238, 0.08)' : 'rgba(34, 211, 238, 0.36)';
            ctx.lineWidth = 0.9;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(gp.x, gp.y);
            ctx.stroke();
          } else if (!isDimmedLink) {
            ctx.beginPath();
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
            ctx.lineWidth = 0.65;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(gp.x, gp.y);
            ctx.stroke();
          }
        }
      }
    }

    // Helper to check whether a link segment is broken or outside visibility window
    const satMapForLinks = new Map(sats.map((s) => [s.id, s]));
    const checkLinkState = (a: string, b: string): 'ok' | 'broken' | 'out_of_window' => {
      if (faultedPairKeys.has(pairKey(a, b))) return 'broken';
      const satA = satMapForLinks.get(a);
      const satB = satMapForLinks.get(b);
      const gndA = groundMap.get(a as GroundNodeId);
      const gndB = groundMap.get(b as GroundNodeId);
      if (satA && gndB) {
        return satA.visibleToGroundIds.includes(gndB.id) ? 'ok' : 'out_of_window';
      }
      if (satB && gndA) {
        return satB.visibleToGroundIds.includes(gndA.id) ? 'ok' : 'out_of_window';
      }
      const termA = TERMINAL_META[a as keyof typeof TERMINAL_META];
      const termB = TERMINAL_META[b as keyof typeof TERMINAL_META];
      if (satA && termB) {
        const res = computeElevationAndDistance(termB.lat, termB.lon, satA.lat, satA.lon, satA.altKm);
        return res.elevationDeg >= MIN_ELEVATION_DEG || (res.elevationDeg >= 5 && res.distanceKm <= MAX_VIS_DISTANCE_KM)
          ? 'ok'
          : 'out_of_window';
      }
      if (satB && termA) {
        const res = computeElevationAndDistance(termA.lat, termA.lon, satB.lat, satB.lon, satB.altKm);
        return res.elevationDeg >= MIN_ELEVATION_DEG || (res.elevationDeg >= 5 && res.distanceKm <= MAX_VIS_DISTANCE_KM)
          ? 'ok'
          : 'out_of_window';
      }
      return 'ok';
    };

    const drawMidBadge = (x1: number, y1: number, x2: number, y2: number, text: string, fgColor: string) => {
      const mx = Math.max(padX + 54, Math.min(padX + drawW - 54, (x1 + x2) / 2));
      const my = Math.max(padY + 12, Math.min(padY + drawH - 12, (y1 + y2) / 2));
      ctx.save();
      ctx.font = '600 9.5px "IBM Plex Sans", "PingFang SC", sans-serif';
      const tw = ctx.measureText(text).width;
      const bw = tw + 10;
      const bh = 16;
      ctx.fillStyle = 'rgba(11, 17, 28, 0.92)';
      ctx.strokeStyle = fgColor;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(mx - bw / 2, my - bh / 2, bw, bh, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fgColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, mx, my + 0.5);
      ctx.restore();
    };

    // 6. Selected Node-Pair indicator line (respecting visibility window!)
    if (selectedNodeId && pairTargetId && selectedNodeId !== pairTargetId) {
      const pA = getCoord(selectedNodeId);
      const pB = getCoord(pairTargetId);
      if (pA && pB) {
        const state = checkLinkState(selectedNodeId, pairTargetId);
        ctx.beginPath();
        if (state === 'ok') {
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 1.6;
        } else {
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = state === 'broken' ? '#F43F5E' : 'rgba(251, 113, 133, 0.85)';
          ctx.lineWidth = 1.5;
        }
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (state === 'broken') {
          drawMidBadge(pA.x, pA.y, pB.x, pB.y, '模拟断链', '#FB7185');
        } else if (state === 'out_of_window') {
          drawMidBadge(pA.x, pA.y, pB.x, pB.y, '超距 / 等待过境窗口', '#FB7185');
        }
      }
    }

    // 7. Active Task Routes & Pulsing Packet Dots (checked segment by segment)
    for (const task of tasks) {
      if (task.status !== 'running' || task.routeNodeIds.length < 2) continue;
      const validSegments: Array<{
        a: { x: number; y: number };
        b: { x: number; y: number };
        state: 'ok' | 'broken' | 'out_of_window';
      }> = [];
      for (let i = 0; i < task.routeNodeIds.length - 1; i++) {
        const idA = task.routeNodeIds[i];
        const idB = task.routeNodeIds[i + 1];
        const pA = getCoord(idA);
        const pB = getCoord(idB);
        if (!pA || !pB) continue;
        validSegments.push({ a: pA, b: pB, state: checkLinkState(idA, idB) });
      }
      if (validSegments.length === 0) continue;

      const baseColor =
        task.hardwareLabel === '天数 MR-100' || task.hardwareLabel === '登临 GS30'
          ? '#F59E0B'
          : task.reroutedReason
            ? '#FB7185'
            : '#22D3EE';

      for (const seg of validSegments) {
        ctx.beginPath();
        if (seg.state === 'ok') {
          ctx.setLineDash([]);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = 2.1;
        } else {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
          ctx.lineWidth = 1.6;
        }
        ctx.moveTo(seg.a.x, seg.a.y);
        ctx.lineTo(seg.b.x, seg.b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (seg.state === 'out_of_window') {
          drawMidBadge(seg.a.x, seg.a.y, seg.b.x, seg.b.y, '超距/等待过境', '#FB7185');
        } else if (seg.state === 'broken') {
          drawMidBadge(seg.a.x, seg.a.y, seg.b.x, seg.b.y, '断链', '#FB7185');
        }
      }

      // Animate packet dot only along reachable segments
      const reachable = validSegments.filter((s) => s.state === 'ok');
      if (reachable.length > 0) {
        const t = task.progress <= 0.5 ? task.progress * 2 : 2 - task.progress * 2;
        const scaled = Math.max(0, Math.min(reachable.length - 0.001, t * reachable.length));
        const idx = Math.floor(scaled);
        const localT = scaled - idx;
        const seg = reachable[idx];
        const px = seg.a.x + (seg.b.x - seg.a.x) * localT;
        const py = seg.a.y + (seg.b.y - seg.a.y) * localT;

        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fillStyle = baseColor === '#F59E0B' ? 'rgba(245, 158, 11, 0.28)' : 'rgba(34, 211, 238, 0.28)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
    }

    // 8. Draw 180 Satellites (Layer order: software -> vm -> physical)
    // 8a. Software-only satellites (brightened slightly so all 6 orbital planes read crisply)
    if (visibility.software) {
      for (const sat of sats) {
        if (sat.tier !== 'software') continue;
        const pt = project(sat.lon, sat.lat, w, h);
        const isSel = sat.id === selectedNodeId || sat.id === pairTargetId;
        const isMatch = !stationFilterActive || !highlightedSatIds || highlightedSatIds.has(sat.id);
        const isFilterFocus = stationFilterActive && highlightedSatIds?.has(sat.id);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSel ? 4.4 : isFilterFocus ? 3.5 : 2.6, 0, Math.PI * 2);
        if (isSel) {
          ctx.fillStyle = '#F8FAFC';
        } else if (!isMatch) {
          ctx.fillStyle = 'rgba(129, 140, 248, 0.16)';
        } else if (isFilterFocus || sat.visibleToGroundIds.length > 0) {
          ctx.fillStyle = 'rgba(186, 230, 253, 0.88)';
        } else {
          ctx.fillStyle = 'rgba(165, 180, 252, 0.54)';
        }
        ctx.fill();
        if (isSel) {
          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }

    // 8b. VM satellites (cyan/blue circle + edge-safe VM label)
    if (visibility.vm) {
      ctx.font = '8.5px "IBM Plex Mono", monospace';
      for (const sat of sats) {
        if (sat.tier !== 'vm') continue;
        const pt = project(sat.lon, sat.lat, w, h);
        const isSel = sat.id === selectedNodeId || sat.id === pairTargetId;
        const isMatch = !stationFilterActive || !highlightedSatIds || highlightedSatIds.has(sat.id);

        if (isSel) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSel ? 5 : 3.9, 0, Math.PI * 2);
        if (!isMatch && !isSel) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        } else {
          ctx.fillStyle = sat.visibleToGroundIds.length > 0 ? '#22D3EE' : '#0EA5E9';
        }
        ctx.fill();
        ctx.strokeStyle = '#070B12';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        if ((viewportMode === 'apac' && isMatch) || isSel) {
          const vmText = 'VM';
          const vmW = ctx.measureText(vmText).width;
          const flipLeft = pt.x + 6 + vmW > padX + drawW - 2;
          ctx.fillStyle = isMatch ? '#7DD3FC' : 'rgba(125, 211, 252, 0.4)';
          ctx.fillText(vmText, flipLeft ? pt.x - 6 - vmW : pt.x + 6, Math.max(padY + 10, Math.min(padY + drawH - 4, pt.y + 3)));
        }
      }
    }

    // 8c. Physical Board satellites (bright gold/orange diamond + edge-safe MR-100 / GS30 label)
    if (visibility.physical) {
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      for (const sat of sats) {
        if (sat.tier !== 'physical') continue;
        const pt = project(sat.lon, sat.lat, w, h);
        const isSel = sat.id === selectedNodeId || sat.id === pairTargetId;
        const isMatch = !stationFilterActive || !highlightedSatIds || highlightedSatIds.has(sat.id);
        const isMr = sat.physicalBinding?.cardType === 'MR-100';
        const color = isMr ? '#F59E0B' : '#FB923C';
        const r = isSel ? 7.5 : 6.2;

        ctx.save();
        if (!isMatch && !isSel) {
          ctx.globalAlpha = 0.28;
        }

        if (isSel) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
          ctx.strokeStyle = '#FDE047';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - r);
        ctx.lineTo(pt.x + r, pt.y);
        ctx.lineTo(pt.x, pt.y + r);
        ctx.lineTo(pt.x - r, pt.y);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#070B12';
        ctx.lineWidth = 1;
        ctx.stroke();

        const tag = sat.physicalBinding?.cardType ?? 'GPU';
        const tagW = tag.length * 6.4 + 10;
        const tagH = 14;
        // Flip label left when near right map border (±180°) to prevent clipping!
        const flipLeft = pt.x + 9 + tagW > padX + drawW - 2;
        const labelX = flipLeft ? pt.x - 9 - tagW : pt.x + 9;
        const labelY = Math.max(padY + 2, Math.min(padY + drawH - tagH - 2, pt.y - 7));

        ctx.fillStyle = 'rgba(11, 17, 28, 0.92)';
        ctx.fillRect(labelX, labelY, tagW, tagH);
        ctx.strokeStyle = color;
        ctx.lineWidth = 0.85;
        ctx.strokeRect(labelX, labelY, tagW, tagH);
        ctx.fillStyle = '#FEF3C7';
        ctx.fillText(tag, labelX + 5, labelY + 10.5);
        ctx.restore();
      }
    }

    // 9. Terminals (subtle pins for UAV, PC, Phone)
    ctx.font = '9px "IBM Plex Sans", "Noto Sans SC", sans-serif';
    for (const [tid, meta] of Object.entries(TERMINAL_META)) {
      const pt = project(meta.lon, meta.lat, w, h);
      const isSel = tid === selectedNodeId;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSel ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = tid === 'term-uav' ? '#34D399' : tid === 'term-pc' ? '#60A5FA' : '#CBD5E1';
      ctx.fill();
      if (viewportMode === 'apac') {
        ctx.fillStyle = '#CBD5E1';
        const yOff = tid === 'term-pc' ? -5 : tid === 'term-uav' ? 11 : 3;
        ctx.fillText(meta.shortName, pt.x + 6, pt.y + yOff);
      }
    }

    // 10. Ground Nodes (Gateways & Beijing Ground Center)
    for (const g of groundNodes) {
      const pt = project(g.lon, g.lat, w, h);
      const isSel = g.id === selectedNodeId || g.id === pairTargetId;

      if (g.kind === 'datacenter') {
        if (isSel) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 13, 0, Math.PI * 2);
          ctx.strokeStyle = '#C4B5FD';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.fillStyle = '#A78BFA';
        ctx.fillRect(pt.x - 6, pt.y - 6, 12, 12);
        ctx.strokeStyle = '#070B12';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(pt.x - 6, pt.y - 6, 12, 12);
        ctx.font = '600 10px "IBM Plex Sans", "Noto Sans SC", sans-serif';
        ctx.fillStyle = '#EDE9FE';
        ctx.fillText(`${g.shortName} · ${g.npuCards}卡`, pt.x + 9, pt.y - 6);
      } else {
        if (isSel) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
          ctx.strokeStyle = '#22D3EE';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        // Antenna triangle
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y - 6.5);
        ctx.lineTo(pt.x + 6, pt.y + 5);
        ctx.lineTo(pt.x - 6, pt.y + 5);
        ctx.closePath();
        ctx.fillStyle = '#10B981';
        ctx.fill();
        ctx.strokeStyle = '#070B12';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = '500 9.5px "IBM Plex Sans", "Noto Sans SC", sans-serif';
        ctx.fillStyle = '#A7F3D0';
        const offsetX = g.id === 'gw-ks' ? -46 : g.id === 'gw-sy' ? 8 : 9;
        const offsetY = g.id === 'gw-bj' ? 14 : 4;
        ctx.fillText(g.shortName.replace('信关站', '站'), pt.x + offsetX, pt.y + offsetY);
      }
    }

    ctx.restore();

    // Outer frame border & axis ticks
    ctx.strokeStyle = '#1E2C44';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, padY, drawW, drawH);

    ctx.font = '9px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    for (let lon = Math.ceil(b.minLon / lonStep) * lonStep; lon <= b.maxLon; lon += lonStep) {
      const p = project(lon, 0, w, h);
      ctx.fillText(`${lon}°`, p.x, padY + drawH + 12);
    }
    ctx.textAlign = 'right';
    for (let lat = Math.ceil(b.minLat / latStep) * latStep; lat <= b.maxLat; lat += latStep) {
      const p = project(0, lat, w, h);
      ctx.fillText(`${lat}°`, padX - 4, p.y + 3);
    }
    ctx.textAlign = 'left';
  }, [
    size,
    sats,
    groundNodes,
    tasks,
    visibility,
    viewportMode,
    selectedNodeId,
    pairTargetId,
    faultedPairKeys,
    project,
    stationFilterActive,
    filterStationId,
    highlightedSatIds,
  ]);

  const findNearestNodeAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    let best: { id: string; label: string; dist: number } | null = null;

    const test = (id: string, label: string, lon: number, lat: number, maxR: number) => {
      const pt = project(lon, lat, size.w, size.h);
      const d = Math.hypot(mx - pt.x, my - pt.y);
      if (d <= maxR && (!best || d < best.dist)) {
        best = { id, label, dist: d };
      }
    };

    for (const g of groundNodes) test(g.id, g.name, g.lon, g.lat, 16);
    if (visibility.physical) {
      for (const s of sats) {
        if (s.tier === 'physical') test(s.id, `${s.id} (${s.physicalBinding?.vendorLabel})`, s.lon, s.lat, 14);
      }
    }
    if (visibility.vm) {
      for (const s of sats) {
        if (s.tier === 'vm') test(s.id, `${s.id} (VM 节点)`, s.lon, s.lat, 11);
      }
    }
    if (visibility.software) {
      for (const s of sats) {
        if (s.tier === 'software') test(s.id, `${s.id} (纯软件仿真)`, s.lon, s.lat, 8);
      }
    }
    for (const [tid, meta] of Object.entries(TERMINAL_META)) {
      test(tid, meta.name, meta.lon, meta.lat, 10);
    }

    return best as { id: string; label: string; dist: number } | null;
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = findNearestNodeAt(e.clientX, e.clientY);
    if (hit) {
      onSelectNode(hit.id, e.shiftKey || pairPickMode);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = findNearestNodeAt(e.clientX, e.clientY);
    if (hit) {
      const rect = e.currentTarget.getBoundingClientRect();
      setHoverInfo({ label: hit.label, x: e.clientX - rect.left, y: e.clientY - rect.top });
    } else {
      setHoverInfo(null);
    }
  };

  const physCount = sats.filter((s) => s.tier === 'physical').length;
  const vmCount = sats.filter((s) => s.tier === 'vm').length;
  const swCount = sats.filter((s) => s.tier === 'software').length;
  const visComputeCount = sats.filter((s) => s.tier !== 'software' && s.visibleToGroundIds.length > 0).length;
  const visTotalCount = sats.filter((s) => s.visibleToGroundIds.length > 0).length;

  return (
    <div className="flex flex-col h-full bg-[#070B12] select-none overflow-hidden">
      {/* Canvas Toolbar */}
      <div className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-[#141E30] bg-[#090E17] shrink-0">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className="font-medium text-slate-100 whitespace-nowrap">2D 星座星下点地图</span>
          <span className="text-[#263854]">·</span>
          <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap truncate">
            总计 <strong className="text-slate-200">{sats.length}</strong> 颗 · 地面窗内可算{' '}
            <strong className="text-cyan-300">{visComputeCount}</strong> 颗 · 当前总可见星{' '}
            <strong className="text-indigo-200">{visTotalCount}</strong> 颗
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setPairPickMode((p) => !p)}
            className={`h-6 px-2 rounded text-[11px] border transition-colors whitespace-nowrap cursor-pointer ${
              pairPickMode
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                : 'bg-[#0D1524] border-[#1E2C44] text-slate-400 hover:text-slate-200'
            }`}
            title="开启后点击地图节点将设为节点对的第二个端点"
          >
            {pairPickMode ? '选对模式：点击设 B 端' : 'Shift+点击选节点对'}
          </button>

          <div className="flex items-center bg-[#070B12] border border-[#1E2C44] rounded p-0.5 text-[11px]">
            <button
              onClick={() => setViewportMode('global')}
              className={`px-2 py-0.5 rounded-[2px] cursor-pointer whitespace-nowrap ${
                viewportMode === 'global' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              全球视图
            </button>
            <button
              onClick={() => setViewportMode('apac')}
              className={`px-2 py-0.5 rounded-[2px] cursor-pointer whitespace-nowrap ${
                viewportMode === 'apac' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              亚太聚焦
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Stage */}
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          className="block w-full h-full cursor-crosshair"
        />
        {hoverInfo && (
          <div
            className="pointer-events-none absolute z-20 px-2 py-1 rounded bg-[#0B111C]/95 border border-[#2A3F60] text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-lg"
            style={{
              left: Math.min(size.w - 190, hoverInfo.x + 12),
              top: Math.max(8, hoverInfo.y - 26),
            }}
          >
            {hoverInfo.label}
          </div>
        )}
      </div>

      {/* Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1.5 border-t border-[#141E30] bg-[#090E17] text-[11px] text-slate-400 shrink-0">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 bg-violet-400 rounded-[2px]" />
            <span>地面中心(昇腾)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-b-[9px] border-b-emerald-400" />
            <span>信关站(京/琼/喀)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 bg-amber-400 rotate-45" />
            <span className="font-mono tabular-nums text-amber-200">物理板卡 {physCount}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-cyan-400" />
            <span className="font-mono tabular-nums text-cyan-200">虚拟机 {vmCount}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-indigo-300/60" />
            <span className="font-mono tabular-nums text-slate-300">纯软件仿真 {swCount}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-rose-500" />
            <span>断链/故障</span>
          </span>
        </div>
        <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
          节点对：{selectedNodeId} ↔ {pairTargetId}
        </span>
      </div>
    </div>
  );
};
