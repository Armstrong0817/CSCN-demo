import {
  ComputeVendor,
  GroundNode,
  GroundNodeId,
  LinkCurvePoint,
  LinkMetrics,
  ResourceCandidate,
  SatelliteBase,
  SatelliteServiceDef,
  SchedulerRequest,
  SmartPolicyId,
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
  clientLabel?: string;
  title: string;
  serviceName: string;
  submitMode: SubmitMode;
  manualTargetId: string;
  frameSizeMb?: number;
  deployMode?: 'deploy_new' | 'call_existing';
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  simSec: number;
  faultedPairKeys: Set<string>;
}): TaskRecord {
  const {
    terminalId,
    clientLabel,
    title,
    serviceName,
    submitMode,
    manualTargetId,
    frameSizeMb = 6.5,
    deployMode = 'deploy_new',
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
      if (m.inWindow && (!best || m.rateMbps > best.metrics.rateMbps)) {
        best = { gw: g, metrics: m };
      }
    }
    return best;
  };

  let targetNodeId = 'dc-bj';
  let targetNodeName = dc.shortName;
  let hardwareLabel: ComputeVendor = '昇腾 NPU';
  let routeNodeIds: string[] = [terminalId, 'gw-bj', 'dc-bj'];
  let windowRateMbps = 820;
  let windowLatencyMs = 9.2;
  let computeLatencyMs = dc.serverCount === 2 ? 56 : 82;
  let reroutedReason: string | undefined;

  if (manualTargetId && manualTargetId !== 'dc-bj' && satMap.has(manualTargetId)) {
    const targetSat = satMap.get(manualTargetId)!;
    const bestLink = getBestGroundLink(targetSat);
    targetNodeId = targetSat.id;
    targetNodeName = targetSat.id;
    hardwareLabel =
      targetSat.tier === 'physical'
        ? targetSat.physicalBinding?.vendorLabel ?? '天数 MR-100'
        : '虚拟化 VM';
    computeLatencyMs = targetSat.tier === 'physical' ? 96 : 148;
    if (bestLink) {
      routeNodeIds = [terminalId, targetSat.id, bestLink.gw.id];
      windowRateMbps = bestLink.metrics.rateMbps;
      windowLatencyMs = bestLink.metrics.latencyMs;
    } else {
      routeNodeIds = [terminalId, targetSat.id, 'gw-bj'];
      windowRateMbps = 0;
      windowLatencyMs = 0;
      reroutedReason = `目标卫星 ${targetSat.id} 当前不在信关站可见窗口内，等待进入窗口后建立星地回传`;
    }
  } else {
    targetNodeId = 'dc-bj';
    targetNodeName = dc.shortName;
    hardwareLabel = '昇腾 NPU';
    routeNodeIds = [terminalId, 'gw-bj', 'dc-bj'];
  }

  const transmissionLatencyMs =
    windowRateMbps <= 0
      ? 0
      : Math.round(windowLatencyMs * 2 + (frameSizeMb * 8) / Math.max(10, windowRateMbps) * 18 + 10);

  const step1 = 10;
  const step2 = deployMode === 'call_existing' ? 6 : 24;
  const step3 = 18;
  const step4 = reroutedReason ? 32 : 12;
  const totalLatencyMs = step1 + step2 + step3 + step4 + computeLatencyMs + transmissionLatencyMs;
  const displayClient = clientLabel || term.shortName;
  const kgEvidence = `查询参数：服务「${serviceName}」· 目标节点 ${targetNodeName}（${hardwareLabel}）· 调度方式 ${submitMode === 'auto' ? '智能调度' : '手动选点'}`;

  const steps: TraceStep[] = [
    {
      index: 1,
      title: '客户端提交申请',
      moduleName: '终端接入',
      nodeId: terminalId,
      nodeLabel: displayClient,
      hardwareLabel: term.hardwareLabel,
      durationMs: step1,
      status: 'success',
      detail: `${displayClient} 提交服务「${serviceName}」处理请求（数据量 ${frameSizeMb} MB）。`,
    },
    {
      index: 2,
      title: deployMode === 'call_existing' ? '复用已部署服务' : '服务部署与启动',
      moduleName: '卫星服务编排',
      nodeId: targetNodeId,
      nodeLabel: targetNodeName,
      hardwareLabel,
      durationMs: step2,
      status: 'success',
      detail:
        deployMode === 'call_existing'
          ? `节点 ${targetNodeName} 已运行「${serviceName}」，直接建立调用会话。`
          : `向 ${targetNodeName} 下发「${serviceName}」容器并完成健康检查拉起。`,
    },
    {
      index: 3,
      title: '过境窗口与链路核查',
      moduleName: '180星仿真平台',
      nodeId: targetNodeId,
      nodeLabel: '轨道/窗口接口',
      hardwareLabel: '仿真查询',
      durationMs: step3,
      status: 'success',
      detail: '核验节点可见窗口、可用显存与星地链路参数。',
      evidence: kgEvidence,
    },
    {
      index: 4,
      title: reroutedReason ? '等待过境窗口' : '资源通道就绪',
      moduleName: '资源调度平台',
      nodeId: targetNodeId,
      nodeLabel: targetNodeName,
      hardwareLabel,
      durationMs: step4,
      status: reroutedReason ? 'rescheduled' : 'success',
      detail: reroutedReason
        ? reroutedReason
        : `通道建立完成，实时速率 ${windowRateMbps} Mbps / 时延 ${windowLatencyMs} ms。`,
      evidence: `路径：${routeNodeIds.join(' → ')}`,
    },
    {
      index: 5,
      title: '服务推理处理',
      moduleName: '卫星服务执行',
      nodeId: targetNodeId,
      nodeLabel: targetNodeName,
      hardwareLabel,
      durationMs: computeLatencyMs,
      status: 'running',
      detail: `在 ${targetNodeName}（${hardwareLabel}）上执行「${serviceName}」任务。`,
    },
    {
      index: 6,
      title: '结果数据回传',
      moduleName: '星地协同传输',
      nodeId: terminalId,
      nodeLabel: displayClient,
      hardwareLabel: '下行回传',
      durationMs: transmissionLatencyMs,
      status: 'pending',
      detail:
        windowRateMbps > 0
          ? `经可见链路回传处理结果至 ${displayClient}。`
          : '等待过境窗口建立后回传结果。',
    },
  ];

  return {
    traceId,
    terminalId,
    terminalName: displayClient,
    title,
    submitMode,
    targetNodeId,
    targetNodeName,
    hardwareLabel,
    modelName: serviceName,
    createdAtSimSec: simSec,
    createdAtLabel,
    routeNodeIds,
    status: 'running',
    progress: 0.08,
    windowRateMbps,
    windowLatencyMs,
    totalLatencyMs,
    computeLatencyMs,
    transmissionLatencyMs,
    reroutedReason,
    kgEvidence,
    steps,
  };
}

export function scoreCandidatesByPolicy(
  candidates: ResourceCandidate[],
  policy: SmartPolicyId
): ResourceCandidate[] {
  return candidates
    .map((c) => {
      if (!c.deployable || !c.meetsHardwareReq) {
        return {
          ...c,
          scores: {
            passTimeliness: 0,
            linkQuality: 0,
            hardwareFit: 0,
            reuseBonus: 0,
            loadBalance: 0,
            total: 0,
          },
        };
      }

      const passTimeliness = Math.min(30, Math.round((c.overlapRatioPct / 100) * 20 + (c.inWindowNow ? 10 : Math.max(0, 10 - c.waitMinutes * 0.25))));
      const linkQuality = c.linkFaulted
        ? 2
        : Math.min(25, Math.max(4, Math.round((c.peakRateMbps / 880) * 20 + (1 - Math.min(1, c.minLatencyMs / 18)) * 5)));
      const hardwareFit =
        c.nodeKind === 'physical'
          ? c.hardwareLabel.includes('MR-100')
            ? 20
            : 18
          : c.nodeKind === 'ground'
            ? 17
            : 13;
      const reuseBonus = c.hasExistingService ? 15 : 3;
      const loadBalance = Math.max(1, Math.min(10, Math.round((100 - c.computeUtil) / 10)));

      let totalRaw = 0;
      if (policy === 'latency') {
        totalRaw = passTimeliness * 1.45 + linkQuality * 1.2 + hardwareFit * 0.7 + reuseBonus * 0.7 + loadBalance * 0.65;
      } else if (policy === 'onboard_first') {
        const spaceBoost = c.nodeKind === 'physical' ? 18 : c.nodeKind === 'vm' ? 9 : -10;
        totalRaw = passTimeliness + linkQuality + hardwareFit + reuseBonus + loadBalance + spaceBoost;
      } else if (policy === 'reuse_service') {
        totalRaw = passTimeliness * 0.85 + linkQuality * 0.85 + hardwareFit * 0.85 + reuseBonus * 2.1 + loadBalance * 0.75;
      } else {
        totalRaw = passTimeliness + linkQuality + hardwareFit + reuseBonus + loadBalance;
      }
      if (c.linkFaulted) totalRaw = Math.max(5, totalRaw - 35);

      return {
        ...c,
        scores: {
          passTimeliness,
          linkQuality,
          hardwareFit,
          reuseBonus,
          loadBalance,
          total: Math.max(0, Math.min(100, Math.round(totalRaw))),
        },
      };
    })
    .sort((a, b) => {
      const aOk = a.deployable && a.meetsHardwareReq;
      const bOk = b.deployable && b.meetsHardwareReq;
      if (aOk !== bOk) return aOk ? -1 : 1;
      if (a.deployable !== b.deployable) return a.deployable ? -1 : 1;
      if (b.scores.total !== a.scores.total) return b.scores.total - a.scores.total;
      return a.overlapStartSec - b.overlapStartSec;
    });
}

// Core simulation-platform API: find all satellites passing over (lat, lon) during requested [startSec, endSec]
export function queryAreaAvailableResources(params: {
  request: SchedulerRequest;
  service: SatelliteServiceDef;
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  simSec: number;
  faultedPairKeys: Set<string>;
  deployedNodeServices?: Map<string, Set<string>>; // nodeId -> Set<serviceId>
  policy?: SmartPolicyId;
}): ResourceCandidate[] {
  const {
    request,
    service,
    sats,
    groundNodes,
    simSec,
    faultedPairKeys,
    deployedNodeServices = new Map(),
    policy = 'balanced',
  } = params;

  const reqStart = Math.max(0, request.startSec);
  const reqEnd = Math.max(reqStart + 60, request.endSec);
  const reqSpan = reqEnd - reqStart;
  const stepSec = 30;
  const candidates: ResourceCandidate[] = [];

  for (const sat of sats) {
    let winStart: number | null = null;
    let winEnd: number | null = null;
    let peakElev = -90;
    let minDist = 99999;

    for (let t = reqStart; t <= reqEnd; t += stepSec) {
      const pos = computeSatLatLon(sat, t);
      const { distanceKm, elevationDeg } = computeElevationAndDistance(
        request.lat,
        request.lon,
        pos.lat,
        pos.lon,
        sat.altKm
      );
      const visible =
        elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM);

      if (visible) {
        if (winStart === null) winStart = t;
        winEnd = Math.min(reqEnd, t + stepSec);
        if (elevationDeg > peakElev) peakElev = elevationDeg;
        if (distanceKm < minDist) minDist = distanceKm;
      } else if (winStart !== null) {
        break;
      }
    }

    if (winStart === null || winEnd === null) continue;

    const overlapSec = Math.max(0, winEnd - winStart);
    const overlapRatioPct = Math.min(100, Math.round((overlapSec / Math.max(1, reqSpan)) * 100));
    const inWindowNow = simSec >= winStart && simSec <= winEnd;
    const waitMinutes = inWindowNow ? 0 : Math.max(0, Math.round((winStart - simSec) / 60));
    const norm = Math.max(0, Math.min(1, (peakElev - 5) / 80));
    const linkFaulted = Array.from(faultedPairKeys).some((k) => k.includes(sat.id));
    const peakRateMbps = linkFaulted ? 0 : Math.round(120 + Math.pow(norm, 0.85) * 760);
    const minLatencyMs = linkFaulted ? 999 : Number((2.6 + Math.pow(1 - norm, 1.35) * 11.4).toFixed(1));

    const memGb =
      sat.tier === 'physical'
        ? sat.physicalBinding?.memoryGb ?? 0
        : sat.tier === 'vm'
          ? sat.vmBinding?.memoryGb ?? 0
          : 0;
    const deployable = sat.tier !== 'software';
    const meetsHardwareReq =
      sat.tier !== 'software' &&
      service.supportedNodeKinds.includes(sat.tier) &&
      memGb >= service.minMemoryGb;

    const runningSvcs = deployedNodeServices.get(sat.id);
    const hasExistingService = Boolean(runningSvcs && runningSvcs.has(service.id));

    candidates.push({
      nodeId: sat.id,
      nodeLabel: sat.id,
      nodeKind: sat.tier,
      hardwareLabel:
        sat.tier === 'physical'
          ? sat.physicalBinding?.vendorLabel ?? '物理板卡'
          : sat.tier === 'vm'
            ? '虚拟化 VM'
            : '纯软件仿真（无算力）',
      internalIp:
        sat.tier === 'physical'
          ? sat.physicalBinding?.internalIp ?? '-'
          : sat.tier === 'vm'
            ? sat.vmBinding?.internalIp ?? '-'
            : '-',
      memoryGb: memGb,
      deployable,
      meetsHardwareReq,
      inWindowNow,
      windowStartSec: winStart,
      windowEndSec: winEnd,
      windowStartLabel: formatSimClock(winStart),
      windowEndLabel: formatSimClock(winEnd),
      overlapStartSec: winStart,
      overlapEndSec: winEnd,
      overlapStartLabel: formatSimClock(winStart),
      overlapEndLabel: formatSimClock(winEnd),
      durationSec: overlapSec,
      overlapRatioPct,
      waitMinutes,
      peakElevationDeg: Number(peakElev.toFixed(1)),
      minDistanceKm: Math.round(minDist),
      peakRateMbps,
      minLatencyMs,
      computeUtil: sat.computeUtil,
      hasExistingService,
      existingServiceName: hasExistingService ? service.name : '',
      linkFaulted,
      scores: { passTimeliness: 0, linkQuality: 0, hardwareFit: 0, reuseBonus: 0, loadBalance: 0, total: 0 },
    });
  }

  // Always evaluate Beijing Ground Center if service supports ground deployment
  const dc = groundNodes.find((g) => g.id === 'dc-bj');
  if (dc) {
    const dcMem = (dc.npuCards ?? 4) * 32;
    const meetsGround = service.supportedNodeKinds.includes('ground');
    const dcRunning = deployedNodeServices.get(dc.id);
    const dcHasService = Boolean(dcRunning && dcRunning.has(service.id));
    candidates.push({
      nodeId: dc.id,
      nodeLabel: dc.shortName,
      nodeKind: 'ground',
      hardwareLabel: `昇腾 NPU (${dc.npuCards ?? 4}卡)`,
      internalIp: '10.180.0.10',
      memoryGb: dcMem,
      deployable: true,
      meetsHardwareReq: meetsGround,
      inWindowNow: true,
      windowStartSec: reqStart,
      windowEndSec: reqEnd,
      windowStartLabel: formatSimClock(reqStart),
      windowEndLabel: formatSimClock(reqEnd),
      overlapStartSec: reqStart,
      overlapEndSec: reqEnd,
      overlapStartLabel: formatSimClock(reqStart),
      overlapEndLabel: formatSimClock(reqEnd),
      durationSec: reqSpan,
      overlapRatioPct: 100,
      waitMinutes: 0,
      peakElevationDeg: 90,
      minDistanceKm: 0,
      peakRateMbps: 920,
      minLatencyMs: 9.8,
      computeUtil: dc.computeUtil,
      hasExistingService: dcHasService,
      existingServiceName: dcHasService ? service.name : '',
      linkFaulted: false,
      scores: { passTimeliness: 0, linkQuality: 0, hardwareFit: 0, reuseBonus: 0, loadBalance: 0, total: 0 },
    });
  }

  return scoreCandidatesByPolicy(candidates, policy);
}


