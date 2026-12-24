import {
  AerialCaptureCard,
  ComputeVendor,
  GroundNode,
  GroundNodeId,
  LinkCurvePoint,
  LinkMetrics,
  PcWindowMode,
  PhoneSurvivalPreset,
  SatelliteBase,
  StationSatSummary,
  SubmitMode,
  TaskRecord,
  TerminalId,
  TraceStep,
  VisibleWindow,
} from '../types/sim';
import {
  MAX_VIS_DISTANCE_KM,
  MIN_ELEVATION_DEG,
  ORBIT_ALTITUDE_KM,
  ORBIT_PERIOD_SEC,
  ORBIT_PLANES,
  SATS_PER_PLANE,
  TERMINAL_META,
  TOTAL_SATELLITES,
  VM_SERVICES_POOL,
} from '../data/geoAndConfig';

const EARTH_RADIUS_KM = 6371;
const EARTH_ROT_DEG_PER_SEC = 360 / 86164; // sidereal rotation
const SPEED_OF_LIGHT_KM_PER_MS = 299.792;

export function formatSimClock(simSec: number): string {
  const s = Math.max(0, Math.floor(simSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function normalizeLon(lon: number): number {
  let l = ((lon + 180) % 360 + 360) % 360 - 180;
  return l;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function latLonAltToEcef(latDeg: number, lonDeg: number, altKm: number): [number, number, number] {
  const r = EARTH_RADIUS_KM + altKm;
  const lat = degToRad(latDeg);
  const lon = degToRad(lonDeg);
  return [
    r * Math.cos(lat) * Math.cos(lon),
    r * Math.cos(lat) * Math.sin(lon),
    r * Math.sin(lat),
  ];
}

export function computeSatLatLon(
  sat: Pick<SatelliteBase, 'raanDeg' | 'meanAnomaly0Deg' | 'inclinationDeg'>,
  simSec: number
): { lat: number; lon: number } {
  const meanMotionDegPerSec = 360 / ORBIT_PERIOD_SEC;
  const uDeg = (sat.meanAnomaly0Deg + meanMotionDegPerSec * simSec) % 360;
  const u = degToRad(uDeg);
  const inc = degToRad(sat.inclinationDeg);

  const sinLat = Math.sin(inc) * Math.sin(u);
  const lat = radToDeg(Math.asin(Math.max(-1, Math.min(1, sinLat))));

  const y = Math.cos(inc) * Math.sin(u);
  const x = Math.cos(u);
  const lonInertial = sat.raanDeg + radToDeg(Math.atan2(y, x));
  // Shift slightly so Asia-Pacific / China always has rich coverage around t=0..5700
  const lon = normalizeLon(lonInertial - EARTH_ROT_DEG_PER_SEC * simSec + 96);
  return { lat, lon };
}

export function computeElevationAndDistance(
  groundLat: number,
  groundLon: number,
  satLat: number,
  satLon: number,
  satAltKm = ORBIT_ALTITUDE_KM
): { distanceKm: number; elevationDeg: number } {
  const [gx, gy, gz] = latLonAltToEcef(groundLat, groundLon, 0);
  const [sx, sy, sz] = latLonAltToEcef(satLat, satLon, satAltKm);
  const dx = sx - gx;
  const dy = sy - gy;
  const dz = sz - gz;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

  // Local zenith unit vector at ground station
  const gNorm = Math.sqrt(gx * gx + gy * gy + gz * gz);
  const dot = (dx * gx + dy * gy + dz * gz) / (dist * gNorm);
  const elev = radToDeg(Math.asin(Math.max(-1, Math.min(1, dot))));
  return { distanceKm: dist, elevationDeg: elev };
}

export function computeIslDistance(
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
  altKm = ORBIT_ALTITUDE_KM
): number {
  const [ax, ay, az] = latLonAltToEcef(latA, lonA, altKm);
  const [bx, by, bz] = latLonAltToEcef(latB, lonB, altKm);
  return Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2);
}

// Compute physically plausible link metrics between any two nodes
export function estimateLinkMetrics(
  nodeAId: string,
  nodeBId: string,
  satMap: Map<string, SatelliteBase>,
  groundMap: Map<string, GroundNode>,
  simSec: number,
  faultedPairKeys: Set<string>
): LinkMetrics {
  const key = pairKey(nodeAId, nodeBId);
  const broken = faultedPairKeys.has(key);

  const satA = satMap.get(nodeAId);
  const satB = satMap.get(nodeBId);
  const gndA = groundMap.get(nodeAId);
  const gndB = groundMap.get(nodeBId);

  if (gndA && gndB) {
    // Terrestrial fiber backbone
    const dist = computeIslDistance(gndA.lat, gndA.lon, gndB.lat, gndB.lon, 0);
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(dist),
      elevationDeg: 90,
      inWindow: !broken,
      rateMbps: broken ? 0 : Math.round(Math.max(820, 1000 - dist * 0.03)),
      latencyMs: broken ? 999 : Number(Math.max(2, dist / 200 + 1.5).toFixed(1)),
      lossPct: broken ? 100 : 0.05,
      broken,
    };
  }

  if (satA && satB) {
    const posA = computeSatLatLon(satA, simSec);
    const posB = computeSatLatLon(satB, simSec);
    const dist = computeIslDistance(posA.lat, posA.lon, posB.lat, posB.lon, ORBIT_ALTITUDE_KM);
    const maxIslRange = 3600;
    const inWindow = !broken && dist <= maxIslRange;
    const rate = inWindow
      ? Math.round(Math.max(120, 950 * (1 - (dist / maxIslRange) * 0.72)))
      : 0;
    const propMs = dist / SPEED_OF_LIGHT_KM_PER_MS;
    const latency = inWindow ? Number((propMs + 4.5).toFixed(1)) : 999;
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(dist),
      elevationDeg: 90,
      inWindow,
      rateMbps: rate,
      latencyMs: latency,
      lossPct: broken ? 100 : inWindow ? Number((0.15 + (dist / maxIslRange) * 1.1).toFixed(2)) : 100,
      broken,
    };
  }

  // Satellite <-> Ground (center or gateway)
  const sat = satA ?? satB;
  const gnd = gndA ?? gndB;
  if (sat && gnd) {
    const pos = computeSatLatLon(sat, simSec);
    const { distanceKm, elevationDeg } = computeElevationAndDistance(
      gnd.lat,
      gnd.lon,
      pos.lat,
      pos.lon,
      sat.altKm
    );
    // Physical LEO 550km visibility: elevation >= 10° or (elevation >= 5° and slant range <= 2200km)
    const inWindow =
      !broken &&
      (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM));

    // Parabolic rate peak (100 ~ 890 Mbps) & U-shaped latency valley (~2.6 ~ 14.2 ms)
    const norm = Math.max(0, Math.min(1, (elevationDeg - 5) / 85));
    const rate = inWindow
      ? Math.round(100 + Math.pow(Math.sin(norm * Math.PI * 0.5), 1.2) * 790)
      : 0;
    const propMs = distanceKm / SPEED_OF_LIGHT_KM_PER_MS; // ~1.83ms at zenith to ~7.3ms at horizon
    const overheadMs = 0.8 + Math.pow(1 - norm, 1.35) * 6.2;
    const latency = inWindow ? Number((propMs + overheadMs).toFixed(1)) : 0;
    const loss = broken
      ? 100
      : inWindow
        ? Number((0.15 + Math.pow(1 - norm, 1.5) * 2.6).toFixed(2))
        : 100;
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(distanceKm),
      elevationDeg: Number(elevationDeg.toFixed(1)),
      inWindow,
      rateMbps: rate,
      latencyMs: latency,
      lossPct: loss,
      broken,
    };
  }

  return {
    nodeAId,
    nodeBId,
    distanceKm: 0,
    elevationDeg: 0,
    inWindow: false,
    rateMbps: 0,
    latencyMs: 999,
    lossPct: 100,
    broken,
  };
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}__${b}` : `${b}__${a}`;
}

// Physical satellite deterministic placement so at t=0..300s some are nicely over China/APAC and spread across planes
export const PHYSICAL_SLOT_INDICES_4 = [
  1 * 30 + 6,  // SAT-P2-07 -> MR-100 #1
  2 * 30 + 18, // SAT-P3-19 -> GS30 #1
  3 * 30 + 10, // SAT-P4-11 -> MR-100 #2
  4 * 30 + 22, // SAT-P5-23 -> GS30 #2
];

// Curated default indices for VM satellites (diverse planes/slots)
export const DEFAULT_VM_INDICES_POOL: number[] = Array.from({ length: 48 }, (_, i) => {
  const plane = (i % 6);
  const slot = (i * 5 + plane * 3 + 2) % 30;
  return plane * 30 + slot;
}).filter((idx, i, arr) => arr.indexOf(idx) === i && !PHYSICAL_SLOT_INDICES_4.includes(idx));

export function buildConstellation(
  physicalCount: 2 | 4,
  vmCount: number,
  simSec: number,
  groundNodes: GroundNode[],
  customVmIndices?: Set<number>
): SatelliteBase[] {
  const activePhysicalIndices =
    physicalCount === 2 ? PHYSICAL_SLOT_INDICES_4.slice(0, 2) : PHYSICAL_SLOT_INDICES_4;

  const vmSet = new Set<number>();
  if (customVmIndices) {
    for (const idx of customVmIndices) {
      if (!activePhysicalIndices.includes(idx)) {
        vmSet.add(idx);
      }
    }
  } else {
    for (const idx of DEFAULT_VM_INDICES_POOL) {
      if (vmSet.size >= vmCount) break;
      if (!activePhysicalIndices.includes(idx)) {
        vmSet.add(idx);
      }
    }
  }

  const sats: SatelliteBase[] = [];
  for (let p = 0; p < ORBIT_PLANES; p++) {
    const raanDeg = p * 60; // 6 planes evenly distributed over 360°
    for (let s = 0; s < SATS_PER_PLANE; s++) {
      const idx = p * SATS_PER_PLANE + s;
      const id = `SAT-P${p + 1}-${String(s + 1).padStart(2, '0')}`;
      // Walker phase offset between adjacent planes
      const meanAnomaly0Deg = (s * (360 / SATS_PER_PLANE) + p * 8) % 360;
      const inclinationDeg = 53;

      const physRank = activePhysicalIndices.indexOf(idx);
      const isPhysical = physRank !== -1;
      const isVm = !isPhysical && vmSet.has(idx);
      const tier = isPhysical ? 'physical' : isVm ? 'vm' : 'software';

      const pos = computeSatLatLon({ raanDeg, meanAnomaly0Deg, inclinationDeg }, simSec);

      let visibleToGroundIds: GroundNodeId[] = [];
      let bestGroundId: GroundNodeId | null = null;
      let bestElev = -90;
      let bestDist = 99999;

      for (const g of groundNodes) {
        const { distanceKm, elevationDeg } = computeElevationAndDistance(
          g.lat,
          g.lon,
          pos.lat,
          pos.lon,
          ORBIT_ALTITUDE_KM
        );
        if (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM)) {
          visibleToGroundIds.push(g.id);
        }
        if (elevationDeg > bestElev) {
          bestElev = elevationDeg;
          bestGroundId = g.id;
          bestDist = distanceKm;
        }
      }

      const seed = (idx * 7 + 13) % 100;
      let physicalBinding = undefined;
      let vmBinding = undefined;

      if (isPhysical) {
        const isMr100 = physRank % 2 === 0;
        const cardNum = Math.floor(physRank / 2) + 1;
        physicalBinding = {
          boardId: isMr100 ? `BOARD-MR100-${cardNum}` : `BOARD-GS30-${cardNum}`,
          cardType: (isMr100 ? 'MR-100' : 'GS30') as 'MR-100' | 'GS30',
          vendorLabel: (isMr100 ? '天数 MR-100' : '登临 GS30') as '天数 MR-100' | '登临 GS30',
          slotInfo: `PCIe Gen4 x16 · 槽位 ${physRank + 1}`,
          internalIp: `10.180.1.${11 + physRank}`,
          deployedService: isMr100
            ? '验证基准多模态推理 + 星载向量缓存'
            : '验证基准视觉检测 YOLO-B + 协同路由',
          powerLimitW: isMr100 ? 150 : 120,
          memoryGb: isMr100 ? 32 : 24,
        };
      } else if (isVm) {
        const vmOrder = Array.from(vmSet).indexOf(idx) + 1;
        vmBinding = {
          hostName: vmOrder % 2 === 1 ? 'HOST-KVM-01' : 'HOST-KVM-02',
          instanceName: `vm-sat-p${p + 1}-${String(s + 1).padStart(2, '0')}`,
          internalIp: `10.180.20.${10 + vmOrder}`,
          deployedService: VM_SERVICES_POOL[vmOrder % VM_SERVICES_POOL.length],
          vcpu: 4,
          memoryGb: 8,
        };
      }

      sats.push({
        id,
        numericIndex: idx,
        plane: p + 1,
        slot: s + 1,
        raanDeg,
        meanAnomaly0Deg,
        inclinationDeg,
        altitudeKm: ORBIT_ALTITUDE_KM,
        tier,
        physicalBinding,
        vmBinding,
        computeUtil: isPhysical ? 26 + (seed % 28) : isVm ? 18 + (seed % 32) : 0,
        memoryUtil: isPhysical ? 34 + (seed % 24) : isVm ? 28 + (seed % 26) : 0,
        tempC: isPhysical ? 43 + (seed % 12) : isVm ? 38 + (seed % 8) : 0,
        powerW: isPhysical ? 68 + (seed % 38) : isVm ? 22 + (seed % 12) : 0,
        queueDepth: 0,
        lat: pos.lat,
        lon: pos.lon,
        altKm: ORBIT_ALTITUDE_KM,
        visibleToGroundIds,
        bestGroundId,
        bestGroundElevDeg: Math.round(bestElev),
        bestGroundDistKm: Math.round(bestDist),
      });
    }
  }

  return sats;
}

export function propagateSatellites(
  sats: SatelliteBase[],
  groundNodes: GroundNode[],
  simSec: number,
  tick: number,
  queueCounts: Map<string, number>
): SatelliteBase[] {
  return sats.map((sat) => {
    const pos = computeSatLatLon(sat, simSec);
    const visibleToGroundIds: GroundNodeId[] = [];
    let bestGroundId: GroundNodeId | null = null;
    let bestElev = -90;
    let bestDist = 99999;

    for (const g of groundNodes) {
      const { distanceKm, elevationDeg } = computeElevationAndDistance(
        g.lat,
        g.lon,
        pos.lat,
        pos.lon,
        sat.altKm
      );
      if (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM)) {
        visibleToGroundIds.push(g.id);
      }
      if (elevationDeg > bestElev) {
        bestElev = elevationDeg;
        bestGroundId = g.id;
        bestDist = distanceKm;
      }
    }

    const q = queueCounts.get(sat.id) ?? 0;
    let computeUtil = sat.computeUtil;
    let memoryUtil = sat.memoryUtil;
    let tempC = sat.tempC;
    let powerW = sat.powerW;

    if (sat.tier !== 'software') {
      const wave = Math.sin(tick * 0.4 + sat.numericIndex * 0.7) * 3;
      const base = sat.tier === 'physical' ? 32 : 24;
      computeUtil = Math.max(8, Math.min(96, Math.round(base + q * 16 + wave)));
      memoryUtil = Math.max(12, Math.min(94, Math.round(base + 12 + q * 9 + wave * 0.6)));
      tempC = Number(((sat.tier === 'physical' ? 42 : 36) + computeUtil * 0.24).toFixed(1));
      const limit = sat.physicalBinding?.powerLimitW ?? 45;
      powerW = Number((limit * (0.35 + (computeUtil / 100) * 0.55)).toFixed(1));
    }

    return {
      ...sat,
      lat: pos.lat,
      lon: pos.lon,
      visibleToGroundIds,
      bestGroundId,
      bestGroundElevDeg: Math.round(bestElev),
      bestGroundDistKm: Math.round(bestDist),
      queueDepth: q,
      computeUtil,
      memoryUtil,
      tempC,
      powerW,
    };
  });
}

// Compute future visible windows and rate/latency curve for a selected pair (next 95 minutes)
export function analyzePairWindows(
  nodeAId: string,
  nodeBId: string,
  satMap: Map<string, SatelliteBase>,
  groundMap: Map<string, GroundNode>,
  startSimSec: number,
  faultedPairKeys: Set<string>
): { windows: VisibleWindow[]; curve: LinkCurvePoint[]; current: LinkMetrics } {
  const stepSec = 30; // smooth 30s sampling over 95 min orbit (~190 pts)
  const totalSpanSec = ORBIT_PERIOD_SEC;
  const curve: LinkCurvePoint[] = [];
  const windows: VisibleWindow[] = [];

  let activeWin: {
    startSec: number;
    peakElev: number;
    peakRate: number;
    minLat: number;
  } | null = null;

  for (let offset = 0; offset <= totalSpanSec; offset += stepSec) {
    const t = startSimSec + offset;
    const m = estimateLinkMetrics(nodeAId, nodeBId, satMap, groundMap, t, faultedPairKeys);
    curve.push({
      timeSec: t,
      timeLabel: formatSimClock(t).slice(0, 5),
      rateMbps: m.rateMbps,
      latencyMs: m.inWindow ? m.latencyMs : null,
      elevationDeg: m.elevationDeg,
      inWindow: m.inWindow ? 1 : 0,
    });

    if (m.inWindow) {
      if (!activeWin) {
        activeWin = {
          startSec: t,
          peakElev: m.elevationDeg,
          peakRate: m.rateMbps,
          minLat: m.latencyMs,
        };
      } else {
        activeWin.peakElev = Math.max(activeWin.peakElev, m.elevationDeg);
        activeWin.peakRate = Math.max(activeWin.peakRate, m.rateMbps);
        activeWin.minLat = Math.min(activeWin.minLat, m.latencyMs);
      }
    } else if (activeWin) {
      windows.push({
        startSec: activeWin.startSec,
        endSec: t,
        startLabel: formatSimClock(activeWin.startSec),
        endLabel: formatSimClock(t),
        durationSec: t - activeWin.startSec,
        peakElevationDeg: Number(activeWin.peakElev.toFixed(1)),
        peakRateMbps: activeWin.peakRate,
        minLatencyMs: activeWin.minLat,
      });
      activeWin = null;
    }
  }

  if (activeWin) {
    const endT = startSimSec + totalSpanSec;
    windows.push({
      startSec: activeWin.startSec,
      endSec: endT,
      startLabel: formatSimClock(activeWin.startSec),
      endLabel: formatSimClock(endT),
      durationSec: endT - activeWin.startSec,
      peakElevationDeg: Number(activeWin.peakElev.toFixed(1)),
      peakRateMbps: activeWin.peakRate,
      minLatencyMs: activeWin.minLat,
    });
  }

  const current = estimateLinkMetrics(nodeAId, nodeBId, satMap, groundMap, startSimSec, faultedPairKeys);
  return { windows, curve, current };
}

// Fast scan of all 180 satellites wrt a single ground station for current + future 95 min visibility
export function scanStationSatellites(
  stationId: GroundNodeId,
  sats: SatelliteBase[],
  groundNodes: GroundNode[],
  startSimSec: number,
  faultedPairKeys: Set<string>
): StationSatSummary[] {
  const groundMap = new Map(groundNodes.map((g) => [g.id, g]));
  const satMap = new Map(sats.map((s) => [s.id, s]));
  const gnd = groundMap.get(stationId);
  if (!gnd) return [];

  const stepSec = 90; // fast 90s scan (~64 steps * 180 sats = instant <5ms)
  const totalSpanSec = ORBIT_PERIOD_SEC;

  return sats.map((sat) => {
    const currentMetrics = estimateLinkMetrics(sat.id, stationId, satMap, groundMap, startSimSec, faultedPairKeys);
    let nextPassOffsetSec: number | null = currentMetrics.inWindow ? 0 : null;
    let peakRateIn95 = currentMetrics.rateMbps;
    let minLatencyIn95: number | null = currentMetrics.inWindow ? currentMetrics.latencyMs : null;
    let peakElevIn95 = currentMetrics.elevationDeg;

    for (let offset = stepSec; offset <= totalSpanSec; offset += stepSec) {
      const m = estimateLinkMetrics(sat.id, stationId, satMap, groundMap, startSimSec + offset, faultedPairKeys);
      if (m.inWindow) {
        if (nextPassOffsetSec === null) nextPassOffsetSec = offset;
        if (m.rateMbps > peakRateIn95) peakRateIn95 = m.rateMbps;
        if (minLatencyIn95 === null || m.latencyMs < minLatencyIn95) minLatencyIn95 = m.latencyMs;
        if (m.elevationDeg > peakElevIn95) peakElevIn95 = m.elevationDeg;
      }
    }

    return {
      sat,
      currentMetrics,
      nextPassOffsetSec,
      peakRateIn95,
      minLatencyIn95,
      peakElevIn95,
    };
  });
}

// Find the earliest simulation timestamp where at least one (optionally compute-capable) satellite is visible to stationId
export function findNextPassTimeForStation(
  stationId: GroundNodeId,
  sats: SatelliteBase[],
  groundNodes: GroundNode[],
  startSimSec: number,
  computeOnly: boolean
): { targetSimSec: number; satId: string } | null {
  const gnd = groundNodes.find((g) => g.id === stationId);
  if (!gnd) return null;
  const candidates = computeOnly ? sats.filter((s) => s.tier !== 'software') : sats;

  for (let offset = 30; offset <= ORBIT_PERIOD_SEC; offset += 30) {
    const t = (startSimSec + offset) % ORBIT_PERIOD_SEC;
    for (const sat of candidates) {
      const pos = computeSatLatLon(sat, t);
      const { distanceKm, elevationDeg } = computeElevationAndDistance(gnd.lat, gnd.lon, pos.lat, pos.lon, sat.altKm);
      if (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM)) {
        // Advance slightly into pass so rate curve shows a nice visible link immediately
        return { targetSimSec: (t + 60) % ORBIT_PERIOD_SEC, satId: sat.id };
      }
    }
  }
  return null;
}

// Pick an initial visible (preferably physical or VM) sat <-> gateway pair so first render has live visible curves
export function findBestInitialVisiblePair(
  sats: SatelliteBase[],
  groundNodes: GroundNode[],
  simSec: number
): { satId: string; stationId: GroundNodeId } {
  const satMap = new Map(sats.map((s) => [s.id, s]));
  const groundMap = new Map(groundNodes.map((g) => [g.id, g]));
  const emptyFaults = new Set<string>();

  const tiers: Array<SatelliteBase['tier']> = ['physical', 'vm', 'software'];
  for (const tier of tiers) {
    let best: { satId: string; stationId: GroundNodeId; elev: number } | null = null;
    for (const sat of sats) {
      if (sat.tier !== tier) continue;
      for (const g of groundNodes) {
        const m = estimateLinkMetrics(sat.id, g.id, satMap, groundMap, simSec, emptyFaults);
        if (m.inWindow && (!best || m.elevationDeg > best.elev)) {
          best = { satId: sat.id, stationId: g.id, elev: m.elevationDeg };
        }
      }
    }
    if (best) return { satId: best.satId, stationId: best.stationId };
  }

  // Fallback: pick physical sat with highest future peak in 95 min
  const phys = sats.find((s) => s.tier === 'physical') ?? sats[0];
  return { satId: phys.id, stationId: 'gw-bj' };
}

let traceSeq = 201;
export function resetTraceCounter() {
  traceSeq = 201;
}

export function createScheduledTask(params: {
  terminalId: TerminalId;
  title: string;
  submitMode: SubmitMode;
  manualTargetId: string;
  localFirst: boolean;
  aerialCard?: AerialCaptureCard;
  pcWindowMode?: PcWindowMode;
  phonePreset?: PhoneSurvivalPreset;
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  simSec: number;
  faultedPairKeys: Set<string>;
}): TaskRecord {
  const {
    terminalId,
    title,
    submitMode,
    manualTargetId,
    localFirst,
    aerialCard,
    pcWindowMode = 'collab',
    phonePreset,
    sats,
    groundNodes,
    simSec,
    faultedPairKeys,
  } = params;

  const term = TERMINAL_META[terminalId];
  const satMap = new Map(sats.map((s) => [s.id, s]));
  const groundMap = new Map(groundNodes.map((g) => [g.id, g]));
  const dc = groundMap.get('dc-bj')!;
  const traceId = `TR-${String(Math.floor(simSec % 10000)).padStart(4, '0')}-${traceSeq++}`;
  const createdAtLabel = formatSimClock(simSec);

  const getBestGroundLink = (sat: SatelliteBase): { gw: GroundNode; metrics: LinkMetrics } | null => {
    let best: { gw: GroundNode; metrics: LinkMetrics } | null = null;
    for (const g of groundNodes) {
      const m = estimateLinkMetrics(sat.id, g.id, satMap, groundMap, simSec, faultedPairKeys);
      if (m.inWindow) {
        if (!best || m.rateMbps > best.metrics.rateMbps) {
          best = { gw: g, metrics: m };
        }
      }
    }
    return best;
  };

  const visiblePhysical = sats
    .filter((s) => s.tier === 'physical')
    .map((s) => ({ sat: s, link: getBestGroundLink(s) }))
    .filter((x): x is { sat: SatelliteBase; link: { gw: GroundNode; metrics: LinkMetrics } } => x.link !== null);

  const visibleVm = sats
    .filter((s) => s.tier === 'vm')
    .map((s) => ({ sat: s, link: getBestGroundLink(s) }))
    .filter((x): x is { sat: SatelliteBase; link: { gw: GroundNode; metrics: LinkMetrics } } => x.link !== null);

  const pickBestRelaySat = () => {
    const pool = [...visiblePhysical, ...visibleVm];
    if (pool.length === 0) return null;
    pool.sort((a, b) => b.link.metrics.rateMbps - a.link.metrics.rateMbps);
    return pool[0];
  };

  let targetNodeId = 'dc-bj';
  let targetNodeName = dc.shortName;
  let hardwareLabel: ComputeVendor = '昇腾 NPU';
  let modelName = term.modelCloud;
  let routeNodeIds: string[] = [terminalId, 'gw-bj', 'dc-bj'];
  let windowRateMbps = 860;
  let windowLatencyMs = 8.4;
  let computeLatencyMs = 74;
  let reroutedReason: string | undefined;
  let status: TaskRecord['status'] = 'running';

  // Determine route mode
  const isPcOfflineCache =
    terminalId === 'term-pc' &&
    ((submitMode === 'auto' && pcWindowMode === 'offline') ||
      (submitMode === 'manual' && manualTargetId === 'term-pc'));

  const isPhoneManualLocal =
    terminalId === 'term-phone' && submitMode === 'manual' && manualTargetId === 'term-phone';

  if (isPcOfflineCache) {
    targetNodeId = 'term-pc';
    targetNodeName = '远洋搜救指挥船（本地缓存）';
    hardwareLabel = 'NVIDIA PC';
    modelName = TERMINAL_META['term-pc'].modelLocal;
    routeNodeIds = ['term-pc'];
    windowRateMbps = 0;
    windowLatencyMs = 0;
    computeLatencyMs = 68;
  } else if (isPhoneManualLocal) {
    targetNodeId = 'term-phone';
    targetNodeName = '野外求救手机（纯端侧应急）';
    hardwareLabel = '安卓终端';
    modelName = TERMINAL_META['term-phone'].modelLocal;
    routeNodeIds = ['term-phone'];
    windowRateMbps = 0;
    windowLatencyMs = 0;
    computeLatencyMs = 148;
  } else if (submitMode === 'manual' && manualTargetId !== 'dc-bj') {
    const targetSat = satMap.get(manualTargetId);
    if (targetSat && targetSat.tier !== 'software') {
      const bestLink = getBestGroundLink(targetSat);
      if (bestLink) {
        targetNodeId = targetSat.id;
        targetNodeName = targetSat.id;
        hardwareLabel =
          targetSat.tier === 'physical'
            ? targetSat.physicalBinding!.vendorLabel
            : '虚拟化 VM';
        modelName =
          targetSat.tier === 'physical'
            ? targetSat.physicalBinding!.deployedService
            : targetSat.vmBinding!.deployedService;
        routeNodeIds = [terminalId, targetSat.id, bestLink.gw.id];
        windowRateMbps = bestLink.metrics.rateMbps;
        windowLatencyMs = bestLink.metrics.latencyMs;
        computeLatencyMs = targetSat.tier === 'physical' ? 96 : 168;
      } else {
        reroutedReason = `指定节点 ${targetSat.id} 当前不在地面可见窗口或链路故障，基座自动回退至北京地面中心（昇腾 NPU）执行`;
        targetNodeId = 'dc-bj';
        targetNodeName = dc.shortName;
        hardwareLabel = '昇腾 NPU';
        modelName = term.modelCloud;
        routeNodeIds = [terminalId, terminalId === 'term-phone' ? 'gw-ks' : 'gw-sy', 'dc-bj'];
        windowRateMbps = 680;
        windowLatencyMs = 9.4;
        computeLatencyMs = dc.serverCount === 2 ? 54 : 78;
      }
    } else {
      targetNodeId = 'dc-bj';
      targetNodeName = dc.shortName;
      hardwareLabel = '昇腾 NPU';
      modelName = term.modelCloud;
      routeNodeIds = [terminalId, terminalId === 'term-phone' ? 'gw-ks' : 'gw-sy', 'dc-bj'];
      windowRateMbps = 760;
      windowLatencyMs = 8.2;
      computeLatencyMs = dc.serverCount === 2 ? 52 : 76;
    }
  } else if (submitMode === 'manual' && manualTargetId === 'dc-bj') {
    const relay = pickBestRelaySat();
    targetNodeId = 'dc-bj';
    targetNodeName = dc.shortName;
    hardwareLabel = '昇腾 NPU';
    modelName = term.modelCloud;
    routeNodeIds = relay
      ? [terminalId, relay.sat.id, relay.link.gw.id, 'dc-bj']
      : [terminalId, terminalId === 'term-phone' ? 'gw-ks' : 'gw-sy', 'dc-bj'];
    windowRateMbps = relay ? relay.link.metrics.rateMbps : 540;
    windowLatencyMs = relay ? relay.link.metrics.latencyMs : 10.2;
    computeLatencyMs = dc.serverCount === 2 ? 52 : 76;
  } else if (terminalId === 'term-phone') {
    // Off-grid phone survival rescue: always edge compress/transcribe -> satellite direct -> ground Ascend LLM
    const relay = pickBestRelaySat();
    targetNodeId = 'dc-bj';
    targetNodeName = dc.shortName;
    hardwareLabel = '昇腾 NPU';
    modelName = TERMINAL_META['term-phone'].modelCloud;
    routeNodeIds = relay
      ? ['term-phone', relay.sat.id, relay.link.gw.id, 'dc-bj']
      : ['term-phone', 'gw-ks', 'dc-bj'];
    windowRateMbps = relay ? Math.max(12, Math.round(relay.link.metrics.rateMbps * 0.08)) : 16;
    windowLatencyMs = relay ? Number((relay.link.metrics.latencyMs + 4.8).toFixed(1)) : 14.5;
    computeLatencyMs = dc.serverCount === 2 ? 62 : 88;
  } else {
    // Auto scheduling: UAV strongly prefers passing onboard nodes (MR-100 / GS30 / VM); PC collab prefers Ascend/MR-100/GS30
    const candidates: Array<{
      id: string;
      name: string;
      hw: ComputeVendor;
      model: string;
      route: string[];
      rate: number;
      lat: number;
      comp: number;
      score: number;
    }> = [];

    visiblePhysical.forEach(({ sat, link }) => {
      const comp = sat.physicalBinding!.cardType === 'MR-100' ? 92 : 104;
      const uavBonus = terminalId === 'term-uav' ? -120 : -20;
      candidates.push({
        id: sat.id,
        name: sat.id,
        hw: sat.physicalBinding!.vendorLabel,
        model: sat.physicalBinding!.deployedService,
        route: [terminalId, sat.id, link.gw.id],
        rate: link.metrics.rateMbps,
        lat: link.metrics.latencyMs,
        comp,
        score: comp + link.metrics.latencyMs * 2 + sat.computeUtil * 1.1 + uavBonus,
      });
    });

    visibleVm.forEach(({ sat, link }) => {
      const comp = 158;
      const uavBonus = terminalId === 'term-uav' ? -70 : 10;
      candidates.push({
        id: sat.id,
        name: sat.id,
        hw: '虚拟化 VM',
        model: sat.vmBinding!.deployedService,
        route: [terminalId, sat.id, link.gw.id],
        rate: link.metrics.rateMbps,
        lat: link.metrics.latencyMs,
        comp,
        score: comp + link.metrics.latencyMs * 2 + sat.computeUtil * 1.2 + uavBonus,
      });
    });

    const dcComp = dc.serverCount === 2 ? 56 : 84;
    const relay = pickBestRelaySat();
    candidates.push({
      id: 'dc-bj',
      name: dc.shortName,
      hw: '昇腾 NPU',
      model: term.modelCloud,
      route: relay
        ? [terminalId, relay.sat.id, relay.link.gw.id, 'dc-bj']
        : [terminalId, terminalId === 'term-uav' ? 'gw-sy' : 'gw-sy', 'dc-bj'],
      rate: relay ? relay.link.metrics.rateMbps : 620,
      lat: relay ? relay.link.metrics.latencyMs : 9.6,
      comp: dcComp,
      score: dcComp + 18 + dc.computeUtil * 0.9,
    });

    candidates.sort((a, b) => a.score - b.score);
    const best = candidates[0];
    targetNodeId = best.id;
    targetNodeName = best.name;
    hardwareLabel = best.hw;
    modelName = best.model;
    routeNodeIds = best.route;
    windowRateMbps = best.rate;
    windowLatencyMs = best.lat;
    computeLatencyMs = best.comp;
  }

  const transmissionLatencyMs =
    windowRateMbps <= 0
      ? 0
      : terminalId === 'term-phone'
        ? Math.round(windowLatencyMs * 2 + ((phonePreset?.payloadKb ?? 48) * 8) / Math.max(4, windowRateMbps))
        : terminalId === 'term-uav'
          ? Math.round(windowLatencyMs * 2 + ((aerialCard?.sizeMb ?? 7.8) * 0.05 * 8) / Math.max(10, windowRateMbps) * 18 + 14)
          : Math.round(windowLatencyMs * 2 + 16);

  const step1 = 12;
  const step2 = isPcOfflineCache ? 14 : terminalId === 'term-phone' ? (localFirst ? 36 : 12) : 18;
  const step3 = isPcOfflineCache ? 16 : 24;
  const step4 = reroutedReason ? 38 : isPcOfflineCache ? 10 : 16;
  const totalLatencyMs = step1 + step2 + step3 + step4 + computeLatencyMs + transmissionLatencyMs;

  const visComputeCount = sats.filter((s) => s.tier !== 'software' && s.visibleToGroundIds.length > 0).length;
  let kgEvidence = '';
  let steps: TraceStep[] = [];

  if (terminalId === 'term-uav') {
    const isSpaceNode = targetNodeId !== 'dc-bj';
    kgEvidence = `命中图谱 [公海搜救-海面目标 → 过境星载节点]：当前可见可算星 ${visComputeCount} 颗，优先就近上星推理以节省窄带回传。`;
    steps = [
      {
        index: 1,
        title: '公海航拍采集',
        moduleName: '终端接入',
        nodeId: 'term-uav',
        nodeLabel: '搜救无人机',
        hardwareLabel: term.hardwareLabel,
        durationMs: step1,
        status: 'success',
        detail: aerialCard
          ? `公海无地面网络，抓拍「${aerialCard.title}」（${aerialCard.sizeMb} MB · ${aerialCard.flightInfo}）。`
          : '公海无地面网络，完成海面光学与热红外图像采集。',
      },
      {
        index: 2,
        title: '智能体就近编排',
        moduleName: '智能体开发与集群协作',
        nodeId: routeNodeIds[Math.min(1, routeNodeIds.length - 1)],
        nodeLabel: '星地协同编排代理',
        hardwareLabel: '智能体集群',
        durationMs: step2,
        status: 'success',
        detail: '识别为公海断网搜救任务，策略：原图上星就近推理，仅回传告警坐标与目标切片。',
      },
      {
        index: 3,
        title: '可见星历图谱检索',
        moduleName: '数据处理与领域知识图谱',
        nodeId: targetNodeId,
        nodeLabel: '星载/图谱索引',
        hardwareLabel: '知识图谱',
        durationMs: step3,
        status: 'success',
        detail: '检索海面搜救航区过境星（优先 MR-100 / GS30 / VM）与信关站可见窗口。',
        evidence: kgEvidence,
      },
      {
        index: 4,
        title: isSpaceNode ? '命中过境星载节点' : '回退调度地面昇腾',
        moduleName: '星地协同算力调度',
        nodeId: targetNodeId,
        nodeLabel: targetNodeName,
        hardwareLabel,
        durationMs: step4,
        status: reroutedReason ? 'rescheduled' : 'success',
        detail: reroutedReason
          ? reroutedReason
          : isSpaceNode
            ? `上传图像至过境星载节点 ${targetNodeName}（${hardwareLabel}），实时速率 ${windowRateMbps} Mbps / 时延 ${windowLatencyMs} ms。`
            : `当前过境可算星稀缺，经信关站回退至北京地面中心（昇腾 NPU）执行检测。`,
        evidence: `路径：${routeNodeIds.join(' → ')}`,
      },
      {
        index: 5,
        title: '星上目标检测推理',
        moduleName: '模型开发部署与协同推理',
        nodeId: targetNodeId,
        nodeLabel: targetNodeName,
        hardwareLabel,
        durationMs: computeLatencyMs,
        status: 'running',
        detail: `调用 ${modelName} 识别海面疑似遇难船只、救生筏与漂浮残骸（基准验证模型）。`,
      },
      {
        index: 6,
        title: '回传告警坐标与切片',
        moduleName: '星地协同传输',
        nodeId: 'term-uav',
        nodeLabel: '搜救指挥链路',
        hardwareLabel: '目标切片 38KB',
        durationMs: transmissionLatencyMs,
        status: 'pending',
        detail: '原图留存星上缓存，仅回传告警坐标与 38 KB 目标截图切片，大幅降低星地带宽占用。',
      },
    ];
  } else if (terminalId === 'term-pc') {
    if (isPcOfflineCache) {
      kgEvidence = '海上断链窗口触发本地续算：命中上一过境窗口缓存的 12 帧目标切片与洋流矢量记录。';
      steps = [
        {
          index: 1,
          title: '读取缓存目标切片',
          moduleName: '终端接入',
          nodeId: 'term-pc',
          nodeLabel: '搜救指挥船',
          hardwareLabel: '本地缓存库',
          durationMs: step1,
          status: 'success',
          detail: '当前处于海上断链窗口，读取上一过境窗口星上回传的 12 张海面目标切片与态势快照。',
        },
        {
          index: 2,
          title: '离线协同代理启动',
          moduleName: '智能体开发与集群协作',
          nodeId: 'term-pc',
          nodeLabel: '船载离线代理',
          hardwareLabel: '离线模式',
          durationMs: step2,
          status: 'success',
          detail: '检测无可用地面宽带，自动切换为「断链窗口 · 缓存离线续算」工作流。',
        },
        {
          index: 3,
          title: '本地海况图谱检索',
          moduleName: '数据处理与领域知识图谱',
          nodeId: 'term-pc',
          nodeLabel: '船载轻量图谱',
          hardwareLabel: '离线索引',
          durationMs: step3,
          status: 'success',
          detail: '加载海区历史漂移样本、风浪流参数与疑似遇难船型特征对照表。',
          evidence: kgEvidence,
        },
        {
          index: 4,
          title: '命中船载 GPU 本地算力',
          moduleName: '星地协同算力调度',
          nodeId: 'term-pc',
          nodeLabel: 'NVIDIA RTX 4080',
          hardwareLabel: 'NVIDIA PC',
          durationMs: step4,
          status: 'success',
          detail: '无星地链路依赖，直接调度船载 NVIDIA GPU 执行切片离线复核与漂移计算。',
          evidence: '路径：船载缓存 → NVIDIA RTX 4080 本地闭环',
        },
        {
          index: 5,
          title: '切片复核与漂移推演',
          moduleName: '模型开发部署与协同推理',
          nodeId: 'term-pc',
          nodeLabel: 'NVIDIA RTX 4080',
          hardwareLabel: 'NVIDIA PC',
          durationMs: computeLatencyMs,
          status: 'running',
          detail: `调用 ${modelName} 完成疑似遇难船只置信度复核及未来 6h 漂移路径推演。`,
        },
        {
          index: 6,
          title: '态势落盘待窗同步',
          moduleName: '星地协同传输',
          nodeId: 'term-pc',
          nodeLabel: '搜救指挥大屏',
          hardwareLabel: '待下窗同步',
          durationMs: 0,
          status: 'pending',
          detail: '更新指挥船搜救航线扇区，并将复核结论写入待传队列，待下次卫星过境自动回传。',
        },
      ];
    } else {
      kgEvidence = `过境窗口星地协同：关联当前可见可算星 ${visComputeCount} 颗，融合跨星目标切片与船载历史轨迹。`;
      steps = [
        {
          index: 1,
          title: '拉取过境卫星切片',
          moduleName: '终端接入',
          nodeId: 'term-pc',
          nodeLabel: '搜救指挥船',
          hardwareLabel: term.hardwareLabel,
          durationMs: step1,
          status: 'success',
          detail: '当前处于卫星过境窗口，指挥船发起卫星目标切片与跨星态势同步拉取请求。',
        },
        {
          index: 2,
          title: '星船云任务编排',
          moduleName: '智能体开发与集群协作',
          nodeId: routeNodeIds[Math.min(1, routeNodeIds.length - 1)],
          nodeLabel: '跨星协同代理',
          hardwareLabel: '智能体集群',
          durationMs: step2,
          status: 'success',
          detail: '编排 [拉取跨星切片 → 结合船载缓存 → 联合漂移推演 → 态势分发] 流程。',
        },
        {
          index: 3,
          title: '海事搜救图谱关联',
          moduleName: '数据处理与领域知识图谱',
          nodeId: targetNodeId,
          nodeLabel: '图谱检索服务',
          hardwareLabel: '知识图谱',
          durationMs: step3,
          status: 'success',
          detail: '关联遇难船只最后 AIS 位置、海流矢量及多星过境疑似目标切片。',
          evidence: kgEvidence,
        },
        {
          index: 4,
          title: '随过境窗口星地协同',
          moduleName: '星地协同算力调度',
          nodeId: targetNodeId,
          nodeLabel: targetNodeName,
          hardwareLabel,
          durationMs: step4,
          status: reroutedReason ? 'rescheduled' : 'success',
          detail: reroutedReason
            ? reroutedReason
            : `命中 ${targetNodeName}（${hardwareLabel}），实时速率 ${windowRateMbps} Mbps / 时延 ${windowLatencyMs} ms。`,
          evidence: `路径：${routeNodeIds.join(' → ')}`,
        },
        {
          index: 5,
          title: '跨星复核与漂移推演',
          moduleName: '模型开发部署与协同推理',
          nodeId: targetNodeId,
          nodeLabel: targetNodeName,
          hardwareLabel,
          durationMs: computeLatencyMs,
          status: 'running',
          detail: `调用 ${modelName} 融合多星切片，输出遇难船只置信排序与漂移预测走廊。`,
        },
        {
          index: 6,
          title: '回传指挥态势包',
          moduleName: '星地协同传输',
          nodeId: 'term-pc',
          nodeLabel: '搜救指挥船',
          hardwareLabel: 'NVIDIA PC',
          durationMs: transmissionLatencyMs,
          status: 'pending',
          detail: '向指挥船同步复核后目标切片与漂移矢量，并同步更新本地断链离线缓存。',
        },
      ];
    }
  } else {
    // Phone off-grid survival rescue
    const preset = phonePreset;
    kgEvidence = `命中野外生存图谱 [${preset?.title ?? '应急求救'}]：窄带优先压缩（${preset?.rawSizeLabel ?? '4.8 MB'} → ${preset?.payloadKb ?? 62} KB）经卫星直连上送昇腾大模型。`;
    steps = [
      {
        index: 1,
        title: '野外无信号求救采集',
        moduleName: '终端接入',
        nodeId: 'term-phone',
        nodeLabel: '野外求救手机',
        hardwareLabel: 'Android 终端',
        durationMs: step1,
        status: 'success',
        detail: preset
          ? `${preset.location}，采集「${preset.inputMode}」（${preset.rawSummary}）。`
          : '无地面蜂窝信号区域采集现场求救图文/语音信息。',
      },
      {
        index: 2,
        title: isPhoneManualLocal || localFirst ? '端侧轻量筛图与压缩' : '窄带文本直传打包',
        moduleName: '智能体开发与集群协作',
        nodeId: 'term-phone',
        nodeLabel: '端侧轻量代理',
        hardwareLabel: 'Android NPU',
        durationMs: step2,
        status: 'success',
        detail:
          isPhoneManualLocal || localFirst
            ? `端侧 1.5B 模型先筛图/压缩/语音转写省窄带：${preset?.compressedSummary ?? '原图压缩至 62 KB'}。`
            : '跳过端侧压缩直接截取核心文本摘要打包发送。',
      },
      {
        index: 3,
        title: '生存知识图谱校验',
        moduleName: '数据处理与领域知识图谱',
        nodeId: isPhoneManualLocal ? 'term-phone' : 'dc-bj',
        nodeLabel: isPhoneManualLocal ? '端侧离线手册' : '应急生存图谱',
        hardwareLabel: '知识图谱',
        durationMs: step3,
        status: 'success',
        detail: '匹配高原/荒漠/深山急救处置条目与区域救援协调点约束。',
        evidence: kgEvidence,
      },
      {
        index: 4,
        title: isPhoneManualLocal ? '纯端侧应急模式' : '直连卫星上送昇腾',
        moduleName: '星地协同算力调度',
        nodeId: targetNodeId,
        nodeLabel: targetNodeName,
        hardwareLabel,
        durationMs: step4,
        status: reroutedReason ? 'rescheduled' : 'success',
        detail: isPhoneManualLocal
          ? '未建立卫星直连，使用手机端侧轻量模型生成离线急救指引。'
          : reroutedReason
            ? reroutedReason
            : `压缩包经卫星窄带直连链路发送至北京地面中心（昇腾 NPU），链路速率 ${windowRateMbps} Mbps / 时延 ${windowLatencyMs} ms。`,
        evidence: `路径：${routeNodeIds.join(' → ')}`,
      },
      {
        index: 5,
        title: isPhoneManualLocal ? '端侧离线生存推理' : '地面昇腾大模型研判',
        moduleName: '模型开发部署与协同推理',
        nodeId: targetNodeId,
        nodeLabel: targetNodeName,
        hardwareLabel,
        durationMs: computeLatencyMs,
        status: 'running',
        detail: `调用 ${modelName} 综合位置与求救摘要生成分级自救步骤（基准验证模型）。`,
      },
      {
        index: 6,
        title: '回传生存指导与建议',
        moduleName: '星地协同传输',
        nodeId: 'term-phone',
        nodeLabel: '野外求救手机',
        hardwareLabel: '窄带短报文',
        durationMs: transmissionLatencyMs,
        status: 'pending',
        detail: preset
          ? `窄带回传：「${preset.rescueAdviceHint}」`
          : '经直连卫星窄带回传生存指导与附近救援协调建议。',
      },
    ];
  }

  return {
    traceId,
    terminalId,
    terminalName: term.shortName,
    title,
    submitMode,
    targetNodeId,
    targetNodeName,
    hardwareLabel,
    modelName,
    createdAtSimSec: simSec,
    createdAtLabel,
    routeNodeIds,
    status,
    progress: 0.05,
    windowRateMbps,
    windowLatencyMs,
    totalLatencyMs,
    computeLatencyMs,
    transmissionLatencyMs,
    reroutedReason,
    kgEvidence,
    aerialCard,
    pcWindowMode: terminalId === 'term-pc' ? pcWindowMode : undefined,
    phonePreset: terminalId === 'term-phone' ? phonePreset : undefined,
    steps,
  };
}
