import {
  ComputeVendor,
  GroundNode,
  GroundNodeId,
  LinkCurvePoint,
  LinkMetrics,
  LinkMode,
  LinkProfileId,
  ResourceCandidate,
  SatelliteBase,
  SatelliteServiceDef,
  SchedulerRequest,
  ServiceDeployPhase,
  SmartPolicyId,
  StationSatSummary,
  SubmitMode,
  TaskRecord,
  TerminalId,
  TraceStep,
  VisibleWindow,
} from '../types/sim';
import {
  LINK_PROFILES,
  MAX_VIS_DISTANCE_KM,
  MIN_ELEVATION_DEG,
  ORBIT_ALTITUDE_KM,
  ORBIT_PERIOD_SEC,
  ORBIT_PLANES,
  RAIN_LOSS_BONUS_PCT,
  RAIN_WEATHER_FACTOR,
  SATS_PER_PLANE,
  TERMINAL_META,
  TOTAL_SATELLITES,
  VM_SERVICES_POOL,
  clientTypeToLinkProfile,
  terminalIdToLinkProfile,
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

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeUploadTimeSec(
  payloadSizeMb: number,
  uplinkMbps: number,
  packetLossPct: number
): number {
  if (uplinkMbps <= 0 || packetLossPct >= 100) return 0;
  const effectiveFactor = Math.max(0.05, 1 - packetLossPct / 100);
  return (payloadSizeMb * 8) / uplinkMbps / effectiveFactor;
}

export function computeProfiledLinkParams(
  distanceKm: number,
  elevationDeg: number,
  profileId: LinkProfileId,
  inWindow: boolean,
  broken: boolean,
  rainAttenuation = false
): {
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  uplinkMbps: number;
  downlinkMbps: number;
  oneWayPropMs: number;
  rttMs: number;
  packetLossPct: number;
} {
  const linkMode: LinkMode = profileId === 'ground_relay' ? 'ground_relay' : 'sat_access';

  if (profileId === 'ground_relay') {
    if (broken) {
      return {
        linkMode,
        linkProfile: profileId,
        uplinkMbps: 0,
        downlinkMbps: 0,
        oneWayPropMs: 0,
        rttMs: 0,
        packetLossPct: 100,
      };
    }
    return {
      linkMode,
      linkProfile: profileId,
      uplinkMbps: 150,
      downlinkMbps: 320,
      oneWayPropMs: 1.2,
      rttMs: 24.0,
      packetLossPct: 0.2,
    };
  }

  const profile = LINK_PROFILES[profileId];
  const oneWayPropMs = round2(distanceKm / SPEED_OF_LIGHT_KM_PER_MS);
  if (!inWindow || broken) {
    return {
      linkMode,
      linkProfile: profileId,
      uplinkMbps: 0,
      downlinkMbps: 0,
      oneWayPropMs,
      rttMs: 0,
      packetLossPct: 100,
    };
  }

  const elevRad = degToRad(clamp(elevationDeg, 0, 90));
  const sinElev = Math.sin(elevRad);
  const elevFactor = 0.25 + 0.75 * sinElev;
  const weatherFactor = rainAttenuation ? RAIN_WEATHER_FACTOR : 1.0;
  const weatherLossBonus = rainAttenuation ? RAIN_LOSS_BONUS_PCT : 0;

  const uplinkMbps = round2(profile.peakUpMbps * elevFactor * weatherFactor);
  const downlinkMbps = round2(profile.peakDownMbps * elevFactor * weatherFactor);
  const rttMs = round1(
    2 * oneWayPropMs + profile.baseOverheadMs + (1 - sinElev) * profile.lowElevPenaltyMs
  );
  const packetLossPct = clamp(
    round2(profile.baseLossPct + (1 - sinElev) * profile.lowElevLossPct + weatherLossBonus),
    0.05,
    15
  );

  return {
    linkMode,
    linkProfile: profileId,
    uplinkMbps,
    downlinkMbps,
    oneWayPropMs,
    rttMs,
    packetLossPct,
  };
}

// Compute physically plausible asymmetric link metrics between any two nodes
export function estimateLinkMetrics(
  nodeAId: string,
  nodeBId: string,
  satMap: Map<string, SatelliteBase>,
  groundMap: Map<string, GroundNode>,
  simSec: number,
  faultedPairKeys: Set<string>,
  profileOverride?: LinkProfileId,
  rainAttenuation = false
): LinkMetrics {
  const key = pairKey(nodeAId, nodeBId);
  const broken = faultedPairKeys.has(key);

  const satA = satMap.get(nodeAId);
  const satB = satMap.get(nodeBId);
  const gndA = groundMap.get(nodeAId);
  const gndB = groundMap.get(nodeBId);

  if (gndA && gndB) {
    // Terrestrial ground relay backbone (does not vary with orbit)
    const dist = computeIslDistance(gndA.lat, gndA.lon, gndB.lat, gndB.lon, 0);
    const params = computeProfiledLinkParams(dist, 90, 'ground_relay', !broken, broken, false);
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(dist),
      elevationDeg: 90,
      inWindow: !broken,
      ...params,
      rateMbps: params.downlinkMbps,
      latencyMs: params.rttMs,
      lossPct: params.packetLossPct,
      broken,
    };
  }

  if (satA && satB) {
    const posA = computeSatLatLon(satA, simSec);
    const posB = computeSatLatLon(satB, simSec);
    const dist = computeIslDistance(posA.lat, posA.lon, posB.lat, posB.lon, ORBIT_ALTITUDE_KM);
    const maxIslRange = 3600;
    const inWindow = !broken && dist <= maxIslRange;
    const params = computeProfiledLinkParams(
      dist,
      inWindow ? Math.max(15, 90 * (1 - dist / maxIslRange)) : 0,
      'gw_sat',
      inWindow,
      broken,
      false
    );
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(dist),
      elevationDeg: 90,
      inWindow,
      ...params,
      rateMbps: params.downlinkMbps,
      latencyMs: params.rttMs,
      lossPct: params.packetLossPct,
      broken,
    };
  }

  // Satellite <-> Ground (datacenter ground relay vs gateway feeder vs user-access profile)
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
    // Keep existing LEO 550km visibility formula unchanged: elev >= 10° or (elev >= 5° and dist <= 2200km)
    const inWindow =
      !broken &&
      (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM));

    const effectiveProfile: LinkProfileId = profileOverride ?? 'gw_sat';
    const params = computeProfiledLinkParams(
      distanceKm,
      elevationDeg,
      effectiveProfile,
      inWindow,
      broken,
      rainAttenuation
    );
    return {
      nodeAId,
      nodeBId,
      distanceKm: Math.round(distanceKm),
      elevationDeg: Number(elevationDeg.toFixed(1)),
      inWindow,
      ...params,
      rateMbps: params.downlinkMbps,
      latencyMs: params.rttMs,
      lossPct: params.packetLossPct,
      broken,
    };
  }

  return {
    nodeAId,
    nodeBId,
    distanceKm: 0,
    elevationDeg: 0,
    inWindow: false,
    linkMode: 'sat_access',
    linkProfile: profileOverride ?? 'gw_sat',
    uplinkMbps: 0,
    downlinkMbps: 0,
    oneWayPropMs: 0,
    rttMs: 0,
    packetLossPct: 100,
    rateMbps: 0,
    latencyMs: 0,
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

// Compute future visible windows and asymmetric rate/RTT curve for a selected pair (next 95 minutes, 30s step unchanged)
export function analyzePairWindows(
  nodeAId: string,
  nodeBId: string,
  satMap: Map<string, SatelliteBase>,
  groundMap: Map<string, GroundNode>,
  startSimSec: number,
  faultedPairKeys: Set<string>,
  profileOverride?: LinkProfileId,
  rainAttenuation = false
): { windows: VisibleWindow[]; curve: LinkCurvePoint[]; current: LinkMetrics } {
  const stepSec = 30; // Keep existing 30s sampling unchanged
  const totalSpanSec = ORBIT_PERIOD_SEC;
  const curve: LinkCurvePoint[] = [];
  const windows: VisibleWindow[] = [];

  let activeWin: {
    startSec: number;
    peakElev: number;
    peakRate: number;
    peakUp: number;
    peakDown: number;
    minLat: number;
    minRtt: number;
    minLoss: number;
  } | null = null;

  for (let offset = 0; offset <= totalSpanSec; offset += stepSec) {
    const t = startSimSec + offset;
    const m = estimateLinkMetrics(
      nodeAId,
      nodeBId,
      satMap,
      groundMap,
      t,
      faultedPairKeys,
      profileOverride,
      rainAttenuation
    );
    curve.push({
      timeSec: t,
      timeLabel: formatSimClock(t).slice(0, 5),
      rateMbps: m.downlinkMbps,
      uplinkMbps: m.uplinkMbps,
      downlinkMbps: m.downlinkMbps,
      latencyMs: m.inWindow ? m.rttMs : null,
      rttMs: m.inWindow ? m.rttMs : null,
      packetLossPct: m.packetLossPct,
      elevationDeg: m.elevationDeg,
      inWindow: m.inWindow ? 1 : 0,
    });

    if (m.inWindow) {
      if (!activeWin) {
        activeWin = {
          startSec: t,
          peakElev: m.elevationDeg,
          peakRate: m.downlinkMbps,
          peakUp: m.uplinkMbps,
          peakDown: m.downlinkMbps,
          minLat: m.rttMs,
          minRtt: m.rttMs,
          minLoss: m.packetLossPct,
        };
      } else {
        activeWin.peakElev = Math.max(activeWin.peakElev, m.elevationDeg);
        activeWin.peakRate = Math.max(activeWin.peakRate, m.downlinkMbps);
        activeWin.peakUp = Math.max(activeWin.peakUp, m.uplinkMbps);
        activeWin.peakDown = Math.max(activeWin.peakDown, m.downlinkMbps);
        activeWin.minLat = Math.min(activeWin.minLat, m.rttMs);
        activeWin.minRtt = Math.min(activeWin.minRtt, m.rttMs);
        activeWin.minLoss = Math.min(activeWin.minLoss, m.packetLossPct);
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
        peakUplinkMbps: activeWin.peakUp,
        peakDownlinkMbps: activeWin.peakDown,
        minLatencyMs: activeWin.minLat,
        minRttMs: activeWin.minRtt,
        minPacketLossPct: activeWin.minLoss,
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
      peakUplinkMbps: activeWin.peakUp,
      peakDownlinkMbps: activeWin.peakDown,
      minLatencyMs: activeWin.minLat,
      minRttMs: activeWin.minRtt,
      minPacketLossPct: activeWin.minLoss,
    });
  }

  const current = estimateLinkMetrics(
    nodeAId,
    nodeBId,
    satMap,
    groundMap,
    startSimSec,
    faultedPairKeys,
    profileOverride,
    rainAttenuation
  );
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

export function findGatewayPassForSat(
  sat: SatelliteBase,
  groundNodes: GroundNode[],
  simSec: number,
  faultedPairKeys: Set<string>
): {
  gwVisibleNow: boolean;
  visibleGwId?: GroundNodeId;
  visibleGwName?: string;
  nextGwPassSec: number | null;
  nextGwPassName?: string;
} {
  const gateways = groundNodes.filter((g) => g.kind === 'gateway');
  let bestVis: { id: GroundNodeId; name: string; elev: number } | null = null;
  for (const gw of gateways) {
    if (faultedPairKeys.has(pairKey(sat.id, gw.id))) continue;
    const pos = computeSatLatLon(sat, simSec);
    const { distanceKm, elevationDeg } = computeElevationAndDistance(
      gw.lat,
      gw.lon,
      pos.lat,
      pos.lon,
      sat.altKm
    );
    const visible =
      elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM);
    if (visible && (!bestVis || elevationDeg > bestVis.elev)) {
      bestVis = { id: gw.id, name: gw.shortName, elev: elevationDeg };
    }
  }
  if (bestVis) {
    return {
      gwVisibleNow: true,
      visibleGwId: bestVis.id,
      visibleGwName: bestVis.name,
      nextGwPassSec: simSec,
      nextGwPassName: bestVis.name,
    };
  }

  // Scan next 95 minutes at 30s step to locate earliest feeder gateway window
  for (let offset = 30; offset <= ORBIT_PERIOD_SEC; offset += 30) {
    const t = simSec + offset;
    const pos = computeSatLatLon(sat, t);
    for (const gw of gateways) {
      if (faultedPairKeys.has(pairKey(sat.id, gw.id))) continue;
      const { distanceKm, elevationDeg } = computeElevationAndDistance(
        gw.lat,
        gw.lon,
        pos.lat,
        pos.lon,
        sat.altKm
      );
      const visible =
        elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM);
      if (visible) {
        return {
          gwVisibleNow: false,
          nextGwPassSec: t,
          nextGwPassName: gw.shortName,
        };
      }
    }
  }

  return { gwVisibleNow: false, nextGwPassSec: null };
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
  prestageStatus?: ServiceDeployPhase;
  gwNodeName?: string;
  clientCoord?: { lat: number; lon: number };
  linkProfileOverride?: LinkProfileId;
  rainAttenuation?: boolean;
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
    deployMode = 'call_existing',
    prestageStatus = 'ready',
    gwNodeName,
    clientCoord,
    linkProfileOverride,
    rainAttenuation = false,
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

  let targetNodeId = 'dc-bj';
  let targetNodeName = dc.shortName;
  let hardwareLabel: ComputeVendor = '昇腾 NPU';
  let routeNodeIds: string[] = [terminalId, 'gw-bj', 'dc-bj'];
  let linkMode: LinkMode = 'ground_relay';
  let linkProfile: LinkProfileId = 'ground_relay';
  let uplinkMbps = 150;
  let downlinkMbps = 320;
  let oneWayPropMs = 1.2;
  let rttMs = 24;
  let packetLossPct = 0.2;
  let computeLatencyMs = dc.serverCount === 2 ? 56 : 82;
  let reroutedReason: string | undefined;

  if (manualTargetId && manualTargetId !== 'dc-bj' && satMap.has(manualTargetId)) {
    const targetSat = satMap.get(manualTargetId)!;
    targetNodeId = targetSat.id;
    targetNodeName = targetSat.id;
    linkMode = 'sat_access';
    linkProfile = linkProfileOverride ?? terminalIdToLinkProfile(terminalId);
    hardwareLabel =
      targetSat.tier === 'physical'
        ? targetSat.physicalBinding?.vendorLabel ?? '天数 MR-100'
        : '虚拟化 VM';
    computeLatencyMs = targetSat.tier === 'physical' ? 96 : 148;

    const pos = computeSatLatLon(targetSat, simSec);
    const refLat = clientCoord?.lat ?? term.lat;
    const refLon = clientCoord?.lon ?? term.lon;
    const { distanceKm, elevationDeg } = computeElevationAndDistance(
      refLat,
      refLon,
      pos.lat,
      pos.lon,
      targetSat.altKm
    );
    const broken = Array.from(faultedPairKeys).some((k) => k.includes(targetSat.id));
    const inClientWindow =
      !broken &&
      (elevationDeg >= MIN_ELEVATION_DEG || (elevationDeg >= 5 && distanceKm <= MAX_VIS_DISTANCE_KM));

    const lParams = computeProfiledLinkParams(
      distanceKm,
      elevationDeg,
      linkProfile,
      inClientWindow,
      broken,
      rainAttenuation
    );
    uplinkMbps = lParams.uplinkMbps;
    downlinkMbps = lParams.downlinkMbps;
    oneWayPropMs = lParams.oneWayPropMs;
    rttMs = lParams.rttMs;
    packetLossPct = lParams.packetLossPct;

    routeNodeIds = [terminalId, targetSat.id];
    if (!inClientWindow) {
      reroutedReason = `目标卫星 ${targetSat.id} 当前不在客户端可见窗口内（仰角 ${elevationDeg.toFixed(1)}° / 斜距 ${Math.round(distanceKm)}km）`;
    }
  } else {
    targetNodeId = 'dc-bj';
    targetNodeName = dc.shortName;
    hardwareLabel = '昇腾 NPU';
    linkMode = 'ground_relay';
    linkProfile = 'ground_relay';
    const gParams = computeProfiledLinkParams(240, 90, 'ground_relay', true, false, false);
    uplinkMbps = gParams.uplinkMbps;
    downlinkMbps = gParams.downlinkMbps;
    oneWayPropMs = gParams.oneWayPropMs;
    rttMs = gParams.rttMs;
    packetLossPct = gParams.packetLossPct;
    routeNodeIds = [terminalId, 'dc-bj'];
  }

  const uploadTimeSec = computeUploadTimeSec(frameSizeMb, uplinkMbps, packetLossPct);
  const transmissionLatencyMs =
    uplinkMbps <= 0 ? 0 : Math.round(uploadTimeSec * 1000 + rttMs);

  const step1 = 10;
  const step2 = deployMode === 'call_existing' ? 4 : 18;
  const step3 = 16;
  const step4 = reroutedReason ? 28 : 10;
  const totalLatencyMs = step1 + step2 + step3 + step4 + computeLatencyMs + transmissionLatencyMs;
  const displayClient = clientLabel || term.shortName;

  const groundRelayNote =
    linkMode === 'ground_relay' && (terminalId === 'term-uav' || terminalId === 'term-phone')
      ? '当前经地面试验网中转模拟回传至北京中心（真实无网环境需经星地/信关站回传）'
      : undefined;

  const kgEvidence = `链路：${linkMode === 'ground_relay' ? '地面中转直达' : LINK_PROFILES[linkProfile].shortLabel} · 上行 ${uplinkMbps} / 下行 ${downlinkMbps} Mbps · RTT ${rttMs} ms · 丢包 ${packetLossPct}%`;

  const prestageDetail =
    linkMode === 'ground_relay'
      ? `地面网络中转直达（不经卫星，作地面对照/兜底算力）。${groundRelayNote ? ` ${groundRelayNote}` : ''}`
      : deployMode === 'call_existing'
        ? `命中已预置就绪实例 → 过境窗口内直接调用推理（${serviceName} @ ${targetNodeName}）。`
        : `运维预置阶段：经信关站 [${gwNodeName ?? '地面信关站'}] 提前下发并开放服务 → 业务调用阶段：过境窗口直接调用。`;

  const steps: TraceStep[] = [
    {
      index: 1,
      title: '客户端提交申请',
      moduleName: '终端接入',
      nodeId: terminalId,
      nodeLabel: displayClient,
      hardwareLabel: LINK_PROFILES[linkProfile].shortLabel,
      durationMs: step1,
      status: 'success',
      detail: `${displayClient} 提交服务「${serviceName}」请求（单帧 ${frameSizeMb} MB，${LINK_PROFILES[linkProfile].label}）。${groundRelayNote ? ` ${groundRelayNote}` : ''}`,
    },
    {
      index: 2,
      title: deployMode === 'call_existing' ? '命中已就绪服务' : '预置部署与就绪',
      moduleName: '两阶段服务编排',
      nodeId: targetNodeId,
      nodeLabel: targetNodeName,
      hardwareLabel,
      durationMs: step2,
      status: 'success',
      detail: prestageDetail,
    },
    {
      index: 3,
      title: '过境窗口与链路核查',
      moduleName: '180星仿真平台',
      nodeId: targetNodeId,
      nodeLabel: linkMode === 'ground_relay' ? '地面试验网' : '星地接入链路',
      hardwareLabel: linkMode === 'ground_relay' ? 'ground_relay' : 'sat_access',
      durationMs: step3,
      status: 'success',
      detail:
        linkMode === 'ground_relay'
          ? '地面中转直达基线，不受卫星过境可见窗口约束。'
          : '受卫星过境可见窗口约束，按实际仰角/斜距与丢包系数计算传输耗时。',
      evidence: kgEvidence,
    },
    {
      index: 4,
      title: reroutedReason ? '等待过境窗口' : '业务通道就绪',
      moduleName: '资源调度平台',
      nodeId: targetNodeId,
      nodeLabel: targetNodeName,
      hardwareLabel,
      durationMs: step4,
      status: reroutedReason ? 'rescheduled' : 'success',
      detail: reroutedReason
        ? reroutedReason
        : `通道就绪：上行 ${uplinkMbps} Mbps / 下行 ${downlinkMbps} Mbps / RTT ${rttMs} ms / 丢包 ${packetLossPct}%。`,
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
      detail: `在 ${targetNodeName}（${hardwareLabel}）执行「${serviceName}」推理。`,
    },
    {
      index: 6,
      title: '数据上行与回传',
      moduleName: '上下行传输统计',
      nodeId: terminalId,
      nodeLabel: displayClient,
      hardwareLabel: `上行耗时 ${Math.round(uploadTimeSec * 1000)}ms`,
      durationMs: transmissionLatencyMs,
      status: 'pending',
      detail:
        uplinkMbps > 0
          ? `上行 ${frameSizeMb} MB（含重传系数）耗时 ${uploadTimeSec.toFixed(2)}s，单向光速 ${oneWayPropMs} ms，RTT ${rttMs} ms。`
          : '当前不在过境可见窗口内，链路断开。',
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
    windowRateMbps: downlinkMbps,
    windowLatencyMs: rttMs,
    linkMode,
    linkProfile,
    uplinkMbps,
    downlinkMbps,
    oneWayPropMs,
    rttMs,
    packetLossPct,
    prestageStatus,
    totalLatencyMs,
    computeLatencyMs,
    transmissionLatencyMs,
    reroutedReason: reroutedReason ?? groundRelayNote,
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

      const passTimeliness = Math.min(
        26,
        Math.round((c.overlapRatioPct / 100) * 16 + (c.inWindowNow ? 10 : Math.max(0, 10 - c.waitMinutes * 0.25)))
      );
      const linkQuality = c.linkFaulted
        ? 1
        : Math.min(
            22,
            Math.max(
              3,
              Math.round(
                (Math.min(200, c.peakDownlinkMbps) / 200) * 15 +
                  (1 - Math.min(1, c.minRttMs / 90)) * 7
              )
            )
          );
      const hardwareFit =
        c.nodeKind === 'physical'
          ? c.hardwareLabel.includes('MR-100')
            ? 18
            : 16
          : c.nodeKind === 'ground'
            ? 15
            : 12;
      // Strongly prefer already pre-staged & ready services so clients can call directly in-pass
      const reuseBonus = c.prestageStatus === 'ready' ? 24 : c.prestageStatus === 'waiting_gw_window' ? 5 : 2;
      const loadBalance = Math.max(1, Math.min(10, Math.round((100 - c.computeUtil) / 10)));

      let totalRaw = 0;
      if (policy === 'latency') {
        totalRaw = passTimeliness * 1.3 + linkQuality * 1.25 + hardwareFit * 0.65 + reuseBonus * 0.9 + loadBalance * 0.5;
      } else if (policy === 'onboard_first') {
        const spaceBoost = c.nodeKind === 'physical' ? 16 : c.nodeKind === 'vm' ? 9 : -14;
        totalRaw = passTimeliness + linkQuality + hardwareFit + reuseBonus + loadBalance + spaceBoost;
      } else if (policy === 'reuse_service') {
        totalRaw = passTimeliness * 0.75 + linkQuality * 0.75 + hardwareFit * 0.75 + reuseBonus * 1.8 + loadBalance * 0.65;
      } else {
        totalRaw = passTimeliness + linkQuality + hardwareFit + reuseBonus + loadBalance;
      }
      if (c.linkFaulted) totalRaw = Math.max(4, totalRaw - 35);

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
  serviceStatusMap?: Map<string, ServiceDeployPhase>; // `${nodeId}::${serviceId}` -> phase
  rainAttenuation?: boolean;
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
    serviceStatusMap = new Map(),
    rainAttenuation = false,
    policy = 'balanced',
  } = params;

  const reqStart = Math.max(0, request.startSec);
  const reqEnd = Math.max(reqStart + 60, request.endSec);
  const reqSpan = reqEnd - reqStart;
  const stepSec = 30; // Keep existing 30s sampling unchanged
  const clientProfile = clientTypeToLinkProfile(request.clientType);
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
    const linkFaulted = Array.from(faultedPairKeys).some((k) => k.includes(sat.id));

    const lParams = computeProfiledLinkParams(
      minDist,
      peakElev,
      clientProfile,
      true,
      linkFaulted,
      rainAttenuation
    );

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

    const statusKey = `${sat.id}::${service.id}`;
    const runningSvcs = deployedNodeServices.get(sat.id);
    const mappedPhase = serviceStatusMap.get(statusKey);
    const prestageStatus: ServiceDeployPhase =
      mappedPhase ?? (runningSvcs && runningSvcs.has(service.id) ? 'ready' : 'unprepared');
    const hasExistingService = prestageStatus === 'ready';

    const gwPass = findGatewayPassForSat(sat, groundNodes, simSec, faultedPairKeys);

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
      linkMode: 'sat_access',
      linkProfile: clientProfile,
      peakRateMbps: lParams.downlinkMbps,
      peakUplinkMbps: lParams.uplinkMbps,
      peakDownlinkMbps: lParams.downlinkMbps,
      oneWayPropMs: lParams.oneWayPropMs,
      minLatencyMs: lParams.rttMs,
      minRttMs: lParams.rttMs,
      minPacketLossPct: lParams.packetLossPct,
      computeUtil: sat.computeUtil,
      hasExistingService,
      existingServiceName: hasExistingService ? service.name : '',
      prestageStatus,
      gwVisibleNow: gwPass.gwVisibleNow,
      visibleGwId: gwPass.visibleGwId,
      visibleGwName: gwPass.visibleGwName,
      nextGwPassSec: gwPass.nextGwPassSec,
      nextGwPassName: gwPass.nextGwPassName,
      linkFaulted,
      scores: { passTimeliness: 0, linkQuality: 0, hardwareFit: 0, reuseBonus: 0, loadBalance: 0, total: 0 },
    });
  }

  // Always evaluate Beijing Ground Center as terrestrial relay baseline (not constrained by satellite pass)
  const dc = groundNodes.find((g) => g.id === 'dc-bj');
  if (dc) {
    const dcMem = (dc.npuCards ?? 4) * 32;
    const meetsGround = service.supportedNodeKinds.includes('ground');
    const dcStatusKey = `${dc.id}::${service.id}`;
    const dcRunning = deployedNodeServices.get(dc.id);
    const dcMappedPhase = serviceStatusMap.get(dcStatusKey);
    const dcPrestage: ServiceDeployPhase =
      dcMappedPhase ?? (dcRunning && dcRunning.has(service.id) ? 'ready' : 'ready');
    const gParams = computeProfiledLinkParams(240, 90, 'ground_relay', true, false, false);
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
      linkMode: 'ground_relay',
      linkProfile: 'ground_relay',
      peakRateMbps: gParams.downlinkMbps,
      peakUplinkMbps: gParams.uplinkMbps,
      peakDownlinkMbps: gParams.downlinkMbps,
      oneWayPropMs: gParams.oneWayPropMs,
      minLatencyMs: gParams.rttMs,
      minRttMs: gParams.rttMs,
      minPacketLossPct: gParams.packetLossPct,
      computeUtil: dc.computeUtil,
      hasExistingService: dcPrestage === 'ready',
      existingServiceName: dcPrestage === 'ready' ? service.name : '',
      prestageStatus: dcPrestage,
      gwVisibleNow: true,
      visibleGwId: 'dc-bj',
      visibleGwName: '地面网络直达',
      nextGwPassSec: simSec,
      nextGwPassName: '地面网络直达',
      linkFaulted: false,
      scores: { passTimeliness: 0, linkQuality: 0, hardwareFit: 0, reuseBonus: 0, loadBalance: 0, total: 0 },
    });
  }

  return scoreCandidatesByPolicy(candidates, policy);
}


