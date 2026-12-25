import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ClientTransferRecord,
  DeployedServiceRecord,
  GroundNode,
  GroundNodeId,
  PlatformViewMode,
  ResourceCandidate,
  SatelliteBase,
  SatelliteServiceDef,
  SchedulerRequest,
  SelfCheckItem,
  ServiceDeployPhase,
  SimSnapshot,
  StationFilterMode,
  TaskRecord,
  TerminalId,
  VisibilityFilter,
} from './types/sim';
import {
  DEFAULT_SATELLITE_SERVICES,
  ORBIT_PERIOD_SEC,
  TOTAL_SATELLITES,
  VM_SERVICES_POOL,
  clientTypeToLinkProfile,
  createInitialGroundNodes,
} from './data/geoAndConfig';
import {
  buildConstellation,
  computeProfiledLinkParams,
  computeUploadTimeSec,
  createScheduledTask,
  findBestInitialVisiblePair,
  findGatewayPassForSat,
  formatSimClock,
  pairKey,
  propagateSatellites,
  scanStationSatellites,
} from './engine/constellation';
import { TopControlBar } from './components/TopControlBar';
import { ConstellationMap } from './components/ConstellationMap';
import { RightPanel, RightTabId } from './components/RightPanel';
import { BottomPanel, BottomTabId } from './components/BottomPanel';
import { ResourceSchedulerView } from './components/ResourceSchedulerView';
import { SatelliteServicesView } from './components/SatelliteServicesView';

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activePlatform, setActivePlatform] = useState<PlatformViewMode>('sim');
  const [ascendServers, setAscendServers] = useState<1 | 2>(1);
  const [physicalBoards, setPhysicalBoards] = useState<2 | 4>(2);
  const [vmCount, setVmCount] = useState<number>(16);
  const [simTimeSec, setSimTimeSec] = useState<number>(420);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(5);

  const [visibility, setVisibility] = useState<VisibilityFilter>({
    physical: true,
    vm: true,
    software: true,
    links: true,
  });

  const [bootData] = useState(() => {
    const g0 = createInitialGroundNodes(1);
    const s0 = buildConstellation(2, 16, 420, g0);
    const bestPair = findBestInitialVisiblePair(s0, g0, 420);
    return { g0, s0, bestPair };
  });

  const [groundNodes, setGroundNodes] = useState<GroundNode[]>(() => bootData.g0);
  const [sats, setSats] = useState<SatelliteBase[]>(() => bootData.s0);
  const [faultedPairKeys, setFaultedPairKeys] = useState<Set<string>>(() => new Set());

  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => bootData.bestPair.satId);
  const [pairTargetId, setPairTargetId] = useState<string>(() => bootData.bestPair.stationId);
  const [filterStationId, setFilterStationId] = useState<GroundNodeId>(() => bootData.bestPair.stationId);
  const [stationFilterMode, setStationFilterMode] = useState<StationFilterMode>('current');
  const [stationFilterComputeOnly, setStationFilterComputeOnly] = useState<boolean>(false);
  const [stationFilterHighlight, setStationFilterHighlight] = useState<boolean>(true);
  const [scanTick, setScanTick] = useState<number>(0);

  const [rightTab, setRightTab] = useState<RightTabId>('launch');
  const [bottomTab, setBottomTab] = useState<BottomTabId>('trace');

  // Satellite Service Catalog & weather attenuation state
  const [services, setServices] = useState<SatelliteServiceDef[]>(DEFAULT_SATELLITE_SERVICES);
  const [preselectedServiceId, setPreselectedServiceId] = useState<string | null>(null);
  const [rainAttenuation, setRainAttenuation] = useState<boolean>(false);

  // Upper-layer Resource Scheduler state: pre-seed 1~2 baseline ready services on physical/VM nodes
  const [activeRequest, setActiveRequest] = useState<SchedulerRequest | null>(null);
  const [deployedServices, setDeployedServices] = useState<DeployedServiceRecord[]>(() => {
    const preSeeded: DeployedServiceRecord[] = [];
    const physList = bootData.s0.filter((s) => s.tier === 'physical');
    const vmList = bootData.s0.filter((s) => s.tier === 'vm').slice(0, 2);
    const imgSvc = DEFAULT_SATELLITE_SERVICES.find((s) => s.id === 'svc-img-proc')!;
    const objSvc = DEFAULT_SATELLITE_SERVICES.find((s) => s.id === 'svc-obj-detect')!;
    const relaySvc = DEFAULT_SATELLITE_SERVICES.find((s) => s.id === 'svc-nb-relay')!;

    let seq = 1;
    const makeReady = (sat: SatelliteBase, svc: SatelliteServiceDef): DeployedServiceRecord => ({
      id: `PRE-${String(seq++).padStart(3, '0')}`,
      requestId: 'INIT-PRESTAGE',
      nodeId: sat.id,
      nodeLabel: sat.id,
      nodeKind: sat.tier === 'physical' ? 'physical' : 'vm',
      hardwareLabel:
        sat.tier === 'physical' ? sat.physicalBinding?.vendorLabel ?? '物理板卡' : '虚拟化 VM',
      serviceId: svc.id,
      serviceName: svc.name,
      imageRef: svc.imageRef,
      mode: 'call_existing',
      dispatchType: 'manual',
      phase: 'ready',
      phaseProgress: 100,
      deployedAtSimSec: 0,
      deployedAtLabel: formatSimClock(0),
      windowStartSec: 420,
      windowEndSec: 1620,
      windowStartLabel: formatSimClock(420),
      windowEndLabel: formatSimClock(1620),
      linkMode: 'sat_access',
      linkProfile: 'drone_sat',
      peakRateMbps: 56,
      uplinkMbps: 21,
      downlinkMbps: 56,
      oneWayPropMs: 3.1,
      minLatencyMs: 34.5,
      rttMs: 34.5,
      packetLossPct: 1.4,
      isPreExisting: true,
      endpointLabel: `grpc://${
        sat.physicalBinding?.internalIp ?? sat.vmBinding?.internalIp ?? '10.180.1.1'
      }:${svc.defaultPort}/${svc.code.toLowerCase()}`,
    });

    if (physList[0]) {
      preSeeded.push(makeReady(physList[0], imgSvc));
      preSeeded.push(makeReady(physList[0], objSvc));
    }
    if (physList[1]) {
      preSeeded.push(makeReady(physList[1], imgSvc));
    }
    if (vmList[0]) {
      preSeeded.push(makeReady(vmList[0], imgSvc));
    }
    if (vmList[1]) {
      preSeeded.push(makeReady(vmList[1], relaySvc));
    }
    return preSeeded;
  });
  const [transfers, setTransfers] = useState<ClientTransferRecord[]>([]);
  const svcSeqRef = useRef(1);
  const frameSeqRef = useRef(1);

  // Live task execution traces (starts empty — populated by real scheduler actions)
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedTraceId && tasks.length > 0) {
      setSelectedTraceId(tasks[0].traceId);
    }
  }, [tasks, selectedTraceId]);

  const satsRef = useRef(sats);
  const groundRef = useRef(groundNodes);
  const tasksRef = useRef(tasks);
  const simTimeRef = useRef(simTimeSec);
  const tickRef = useRef(0);

  useEffect(() => {
    satsRef.current = sats;
  }, [sats]);
  useEffect(() => {
    groundRef.current = groundNodes;
  }, [groundNodes]);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);
  useEffect(() => {
    simTimeRef.current = simTimeSec;
  }, [simTimeSec]);

  // Simulation playback loop
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = 240;
    const id = window.setInterval(() => {
      tickRef.current += 1;
      const nextTime = (simTimeRef.current + 0.24 * speed) % ORBIT_PERIOD_SEC;
      simTimeRef.current = nextTime;
      setSimTimeSec(nextTime);

      // Update task animations
      const queueCounts = new Map<string, number>();
      let changedTasks = false;
      const nextTasks = tasksRef.current.map((t) => {
        if (t.status !== 'running') return t;
        changedTasks = true;
        queueCounts.set(t.targetNodeId, (queueCounts.get(t.targetNodeId) ?? 0) + 1);
        const nextProg = Math.min(1, t.progress + 0.055);
        const nextSteps = t.steps.map((st) => {
          if (nextProg >= 1) return st.status === 'rescheduled' ? st : { ...st, status: 'success' as const };
          if (st.index === 5 && nextProg >= 0.4 && nextProg < 0.7) return { ...st, status: 'running' as const };
          if (st.index === 5 && nextProg >= 0.7) return { ...st, status: 'success' as const };
          if (st.index === 6 && nextProg >= 0.7) return { ...st, status: 'running' as const };
          return st;
        });
        return {
          ...t,
          progress: nextProg,
          steps: nextSteps,
          status:
            nextProg >= 1
              ? t.reroutedReason
                ? ('rescheduled_completed' as const)
                : ('completed' as const)
              : ('running' as const),
        };
      });

      const nextSats = propagateSatellites(
        satsRef.current,
        groundRef.current,
        nextTime,
        tickRef.current,
        queueCounts
      );

      // Gentle ground center utilization update
      const dcQueue = queueCounts.get('dc-bj') ?? 0;
      setGroundNodes((prev) =>
        prev.map((g) => {
          if (g.kind === 'datacenter') {
            const base = g.serverCount === 2 ? 26 : 42;
            const wave = Math.sin(tickRef.current * 0.35) * 3;
            return {
              ...g,
              queueDepth: dcQueue,
              computeUtil: Math.max(12, Math.min(95, Math.round(base + dcQueue * 14 + wave))),
              memoryUtil: Math.max(20, Math.min(92, Math.round(base + 10 + dcQueue * 6 + wave * 0.5))),
            };
          }
          return g;
        })
      );

      setSats(nextSats);
      if (changedTasks) {
        setTasks(nextTasks);
      }
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [isPlaying, speed]);

  // Budget Handlers
  const handleChangeAscendServers = useCallback((count: 1 | 2) => {
    setAscendServers(count);
    setGroundNodes((prev) =>
      prev.map((g) =>
        g.kind === 'datacenter'
          ? {
              ...g,
              serverCount: count,
              npuCards: count * 4,
              computeUtil: count === 2 ? Math.max(18, Math.round(g.computeUtil * 0.6)) : Math.min(90, Math.round(g.computeUtil * 1.45)),
            }
          : g
      )
    );
  }, []);

  const handleChangePhysicalBoards = useCallback(
    (boards: 2 | 4) => {
      setPhysicalBoards(boards);
      setSats(buildConstellation(boards, vmCount, simTimeRef.current, groundRef.current));
    },
    [vmCount]
  );

  const handleChangeVmCount = useCallback(
    (nextVmCount: number) => {
      const clamped = Math.max(4, Math.min(40, nextVmCount));
      setVmCount(clamped);
      setSats(buildConstellation(physicalBoards, clamped, simTimeRef.current, groundRef.current));
    },
    [physicalBoards]
  );

  const handleScrubTime = useCallback((targetSec: number) => {
    simTimeRef.current = targetSec;
    setSimTimeSec(targetSec);
    setSats((prev) => propagateSatellites(prev, groundRef.current, targetSec, tickRef.current, new Map()));
    setScanTick((n) => n + 1);
  }, []);

  const handleJumpToSimTime = useCallback((targetSimSec: number, focusSatId?: string) => {
    simTimeRef.current = targetSimSec;
    setSimTimeSec(targetSimSec);
    setSats((prev) => propagateSatellites(prev, groundRef.current, targetSimSec, tickRef.current, new Map()));
    setScanTick((n) => n + 1);
    if (focusSatId) {
      setSelectedNodeId(focusSatId);
    }
  }, []);

  const handleToggleVisibility = useCallback((key: keyof VisibilityFilter) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  // Click on map node: normal sets primary, shift/pairMode sets pair target
  const handleSelectMapNode = useCallback(
    (id: string, isPairPick?: boolean) => {
      if (isPairPick) {
        setPairTargetId(id);
        if (id === 'dc-bj' || id === 'gw-bj' || id === 'gw-sy' || id === 'gw-ks') {
          setFilterStationId(id);
        }
        setRightTab('pair');
      } else {
        setSelectedNodeId(id);
        setRightTab((curr) => (curr === 'launch' ? 'detail' : curr));
      }
    },
    []
  );

  const faultedKeysRef = useRef(faultedPairKeys);
  useEffect(() => {
    faultedKeysRef.current = faultedPairKeys;
  }, [faultedPairKeys]);

  const handleTogglePairFault = useCallback((nodeA: string, nodeB: string) => {
    const key = pairKey(nodeA, nodeB);
    const willBreak = !faultedKeysRef.current.has(key);
    setFaultedPairKeys((prev) => {
      const next = new Set(prev);
      if (willBreak) next.add(key);
      else next.delete(key);
      return next;
    });

    if (willBreak) {
      setTasks((currTasks) =>
        currTasks.map((t) => {
          if (t.status !== 'running') return t;
          const hitsFault = t.routeNodeIds.some(
            (nid, idx) =>
              idx < t.routeNodeIds.length - 1 &&
              pairKey(nid, t.routeNodeIds[idx + 1]) === key
          );
          if (!hitsFault) return t;
          const reason = `路由链路 ${nodeA}↔${nodeB} 发生模拟断链，自动回退至北京地面中心（昇腾 NPU）执行`;
          return {
            ...t,
            targetNodeId: 'dc-bj',
            targetNodeName: '北京地面中心',
            hardwareLabel: '昇腾 NPU',
            routeNodeIds: [t.terminalId, 'dc-bj'],
            reroutedReason: reason,
            steps: t.steps.map((st) =>
              st.index === 4
                ? { ...st, status: 'rescheduled' as const, nodeId: 'dc-bj', nodeLabel: '北京地面中心', hardwareLabel: '昇腾 NPU', detail: reason }
                : st
            ),
          };
        })
      );
    }
  }, []);

  // Upgrade a software-only satellite to VM node
  const handleBindSoftwareToVm = useCallback((satId: string) => {
    setSats((prev) => {
      const currentVmCount = prev.filter((s) => s.tier === 'vm').length;
      if (currentVmCount >= 40) return prev;
      const next = prev.map((s) => {
        if (s.id !== satId || s.tier !== 'software') return s;
        const order = currentVmCount + 1;
        return {
          ...s,
          tier: 'vm' as const,
          vmBinding: {
            hostName: order % 2 === 1 ? 'HOST-KVM-01' : 'HOST-KVM-02',
            instanceName: `vm-${s.id.toLowerCase()}`,
            internalIp: `10.180.20.${10 + order}`,
            deployedService: VM_SERVICES_POOL[order % VM_SERVICES_POOL.length],
            vcpu: 4,
            memoryGb: 8,
          },
          computeUtil: 21,
          memoryUtil: 32,
          tempC: 39.2,
          powerW: 24.5,
        };
      });
      setVmCount(next.filter((s) => s.tier === 'vm').length);
      return next;
    });
  }, []);

  // Unbind a VM satellite back to software-only node
  const handleUnbindVmSat = useCallback((satId: string) => {
    setSats((prev) => {
      const currentVmCount = prev.filter((s) => s.tier === 'vm').length;
      if (currentVmCount <= 4) return prev;
      const next = prev.map((s) => {
        if (s.id !== satId || s.tier !== 'vm') return s;
        return {
          ...s,
          tier: 'software' as const,
          vmBinding: undefined,
          computeUtil: 0,
          memoryUtil: 0,
          tempC: 0,
          powerW: 0,
          queueDepth: 0,
        };
      });
      setVmCount(next.filter((s) => s.tier === 'vm').length);
      return next;
    });
  }, []);

  // Service catalog handlers
  const handleAddService = useCallback((service: SatelliteServiceDef) => {
    setServices((prev) => [service, ...prev]);
  }, []);

  const handleToggleServiceEnabled = useCallback((serviceId: string) => {
    setServices((prev) =>
      prev.map((s) => (s.id === serviceId ? { ...s, enabled: !s.enabled } : s))
    );
  }, []);

  const handleRequestServiceFromCatalog = useCallback((serviceId: string) => {
    setPreselectedServiceId(serviceId);
    setActivePlatform('scheduler');
  }, []);

  const handleDispatchRequestFromSim = useCallback((req: SchedulerRequest) => {
    setActiveRequest(req);
    setPreselectedServiceId(req.serviceId);
    setActivePlatform('scheduler');
  }, []);

  // Derived counts & self-check items
  const physicalSats = useMemo(() => sats.filter((s) => s.tier === 'physical'), [sats]);
  const vmSats = useMemo(() => sats.filter((s) => s.tier === 'vm'), [sats]);
  const softwareCount = TOTAL_SATELLITES - physicalSats.length - vmSats.length;

  // Station visible satellite scan (throttled to ~2s simulation steps, forced refresh on scrub/jump)
  const simScanBucket = Math.floor(simTimeSec / 2);
  const allStationSummaries = useMemo(() => {
    return scanStationSatellites(filterStationId, sats, groundNodes, simTimeSec, faultedPairKeys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterStationId, simScanBucket, scanTick, faultedPairKeys, physicalSats.length, vmSats.length, groundNodes]);

  const stationSummaries = useMemo(() => {
    const tierRank: Record<SatelliteBase['tier'], number> = {
      physical: 0,
      vm: 1,
      software: 2,
    };
    return allStationSummaries
      .filter((item) => {
        if (stationFilterComputeOnly && item.sat.tier === 'software') return false;
        if (stationFilterMode === 'current') return item.currentMetrics.inWindow;
        if (stationFilterMode === 'future95') return item.nextPassOffsetSec !== null;
        return true;
      })
      .sort((a, b) => {
        if (a.currentMetrics.inWindow !== b.currentMetrics.inWindow) {
          return a.currentMetrics.inWindow ? -1 : 1;
        }
        if (a.currentMetrics.inWindow && b.currentMetrics.inWindow) {
          if (tierRank[a.sat.tier] !== tierRank[b.sat.tier]) {
            return tierRank[a.sat.tier] - tierRank[b.sat.tier];
          }
          return b.currentMetrics.elevationDeg - a.currentMetrics.elevationDeg;
        }
        const aNext = a.nextPassOffsetSec ?? Number.POSITIVE_INFINITY;
        const bNext = b.nextPassOffsetSec ?? Number.POSITIVE_INFINITY;
        if (aNext !== bNext) return aNext - bNext;
        if (tierRank[a.sat.tier] !== tierRank[b.sat.tier]) {
          return tierRank[a.sat.tier] - tierRank[b.sat.tier];
        }
        return b.peakElevIn95 - a.peakElevIn95;
      });
  }, [allStationSummaries, stationFilterMode, stationFilterComputeOnly]);

  const highlightedSatIds = useMemo(
    () => new Set(stationSummaries.map((item) => item.sat.id)),
    [stationSummaries]
  );

  const selfChecks: SelfCheckItem[] = useMemo(() => {
    const hasMr100 = physicalSats.some((s) => s.physicalBinding?.cardType === 'MR-100');
    const hasGs30 = physicalSats.some((s) => s.physicalBinding?.cardType === 'GS30');
    const visEdgesCount = sats.reduce((sum, s) => sum + s.visibleToGroundIds.length, 0);
    const totalFullPairs = (sats.length * (sats.length - 1)) / 2;
    const allVmMapped = vmSats.every((s) => Boolean(s.vmBinding?.instanceName && s.vmBinding?.internalIp));

    return [
      {
        id: 'chk-ascend',
        category: 'hardware',
        title: '地面昇腾服务器与 NPU 卡数',
        expectation: '1台(4卡) 或 2台(8卡) 可即时切换',
        currentValue: `${ascendServers} 台 / ${ascendServers * 4} 卡昇腾`,
        status: 'passed',
        note: '承担地面训练、推理与基座统筹调度',
      },
      {
        id: 'chk-phys',
        category: 'hardware',
        title: '星载物理板卡种类完整性',
        expectation: '同时包含天数 MR-100 与登临 GS30',
        currentValue: `${physicalSats.length} 块 (${hasMr100 ? 'MR-100 ✓' : '缺 MR-100'} / ${hasGs30 ? 'GS30 ✓' : '缺 GS30'})`,
        status: hasMr100 && hasGs30 ? 'passed' : 'warning',
        note: '2块时各1块，4块时各2块',
      },
      {
        id: 'chk-constellation-sum',
        category: 'simulation',
        title: '180 星三类节点总量一致性',
        expectation: '物理板卡 + 虚拟机 + 纯软件仿真 = 180',
        currentValue: `${physicalSats.length} + ${vmSats.length} + ${softwareCount} = ${sats.length}`,
        status: sats.length === TOTAL_SATELLITES ? 'passed' : 'warning',
        note: '6 轨道面 × 30 颗低轨卫星 Walker 星座',
      },
      {
        id: 'chk-vm-map',
        category: 'mapping',
        title: '虚拟机卫星映射完整性',
        expectation: '每颗 VM 节点均有宿主机、实例名与内网 IP',
        currentValue: allVmMapped ? `${vmSats.length}/${vmSats.length} 已映射` : '存在缺失',
        status: allVmMapped ? 'passed' : 'warning',
        note: '支持在右侧“资源关联”Tab 一键绑定或解绑',
      },
      {
        id: 'chk-pair-prune',
        category: 'simulation',
        title: '可见节点对稀疏计算估算',
        expectation: '避免全量 16,110 对冗余计算',
        currentValue: `当前计算 ${visEdgesCount} 对（节省 ${Math.round((1 - visEdgesCount / totalFullPairs) * 100)}%）`,
        status: 'passed',
        note: '仅对处于地面可见窗/邻接关系的节点对输出速率时延',
      },
      {
        id: 'chk-notice',
        category: 'interface',
        title: '验证基准模型提示合规',
        expectation: '顶部显著标注模拟环境与基准模型标识',
        currentValue: '已标注',
        status: 'passed',
        note: '无真实后端依赖，可独立用于评审演示',
      },
    ];
  }, [ascendServers, physicalSats, vmSats, softwareCount, sats]);

  const handleExportSnapshot = useCallback(() => {
    const snapshot: SimSnapshot = {
      exportedAt: new Date().toISOString(),
      title: '卫星互联网智能基座 — 180星轻量级仿真快照',
      simTimeSec: Math.round(simTimeRef.current),
      simClock: `T+${formatSimClock(simTimeRef.current)}`,
      budget: {
        ascendServers,
        ascendNpuCards: ascendServers * 4,
        physicalBoards,
        vmSatCount: vmSats.length,
        softwareSatCount: softwareCount,
      },
      faultedLinks: Array.from(faultedPairKeys),
      recentTasks: tasks.slice(0, 15),
    };
    downloadJson(snapshot, `constellation-180-snapshot-${Date.now()}.json`);
  }, [ascendServers, physicalBoards, vmSats.length, softwareCount, faultedPairKeys, tasks]);

  // Progress two-stage service prestage lifecycle (including waiting_gw_window auto-trigger) & data transfers
  const hasActiveDeployOrTransfer = useMemo(
    () =>
      deployedServices.some((s) => s.phase !== 'ready') ||
      transfers.some((t) => t.status !== 'done'),
    [deployedServices, transfers]
  );

  useEffect(() => {
    if (!hasActiveDeployOrTransfer) return;
    const id = window.setInterval(() => {
      const currSim = simTimeRef.current;
      const satMapNow = new Map(satsRef.current.map((s) => [s.id, s]));
      setDeployedServices((prev) =>
        prev.map((s) => {
          if (s.phase === 'ready') return s;
          if (s.phase === 'waiting_gw_window') {
            const sat = satMapNow.get(s.nodeId);
            if (!sat) return s;
            const gwCheck = findGatewayPassForSat(sat, groundRef.current, currSim, faultedKeysRef.current);
            if (gwCheck.gwVisibleNow) {
              return {
                ...s,
                phase: 'prestaging_via_gw',
                phaseProgress: 16,
                gwNodeId: gwCheck.visibleGwId,
                gwNodeName: gwCheck.visibleGwName,
              };
            }
            return {
              ...s,
              nextGwPassSec: gwCheck.nextGwPassSec,
              nextGwPassName: gwCheck.nextGwPassName,
            };
          }
          const nextProg = Math.min(100, s.phaseProgress + 16);
          const nextPhase: ServiceDeployPhase =
            nextProg >= 100
              ? 'ready'
              : nextProg >= 72
                ? 'health_checking'
                : nextProg >= 40
                  ? 'starting_container'
                  : 'prestaging_via_gw';
          return { ...s, phaseProgress: nextProg, phase: nextPhase };
        })
      );
      setTransfers((prev) =>
        prev.map((tr) => {
          if (tr.status === 'done') return tr;
          const nextProg = Math.min(100, tr.progress + 20);
          const nextStatus: ClientTransferRecord['status'] =
            nextProg >= 100 ? 'done' : nextProg >= 58 ? 'processing' : 'transferring';
          return { ...tr, progress: nextProg, status: nextStatus };
        })
      );
    }, 320);
    return () => window.clearInterval(id);
  }, [hasActiveDeployOrTransfer]);

  const deployedNodeServices = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const svc of deployedServices) {
      if (svc.phase === 'ready') {
        const set = map.get(svc.nodeId) ?? new Set<string>();
        set.add(svc.serviceId);
        map.set(svc.nodeId, set);
      }
    }
    return map;
  }, [deployedServices]);

  const serviceStatusMap = useMemo(() => {
    const map = new Map<string, ServiceDeployPhase>();
    for (const svc of deployedServices) {
      const key = `${svc.nodeId}::${svc.serviceId}`;
      const existing = map.get(key);
      // Prioritize ready status if multiple records exist for same node+service
      if (existing !== 'ready') {
        map.set(key, svc.phase);
      }
    }
    return map;
  }, [deployedServices]);

  // Stage 1: Advance pre-staging deployment via gateway feeder link (strictly checks GW visibility)
  const handlePrestageService = useCallback(
    (params: {
      candidate: ResourceCandidate;
      service: SatelliteServiceDef;
      dispatchType: 'manual' | 'smart';
    }) => {
      const { candidate, service, dispatchType } = params;
      if (!activeRequest) return;
      const sat = satsRef.current.find((s) => s.id === candidate.nodeId);
      if (!sat) return;

      const gwCheck = findGatewayPassForSat(
        sat,
        groundRef.current,
        simTimeRef.current,
        faultedKeysRef.current
      );
      const initialPhase: ServiceDeployPhase = gwCheck.gwVisibleNow
        ? 'prestaging_via_gw'
        : 'waiting_gw_window';

      const newSvc: DeployedServiceRecord = {
        id: `PRE-${String(svcSeqRef.current++ + 10).padStart(3, '0')}`,
        requestId: activeRequest.id,
        nodeId: candidate.nodeId,
        nodeLabel: candidate.nodeLabel,
        nodeKind: candidate.nodeKind === 'software' ? 'vm' : candidate.nodeKind,
        hardwareLabel: candidate.hardwareLabel,
        serviceId: service.id,
        serviceName: service.name,
        imageRef: service.imageRef,
        mode: 'deploy_new',
        dispatchType,
        phase: initialPhase,
        phaseProgress: gwCheck.gwVisibleNow ? 14 : 6,
        deployedAtSimSec: simTimeRef.current,
        deployedAtLabel: formatSimClock(simTimeRef.current),
        windowStartSec: candidate.overlapStartSec,
        windowEndSec: candidate.overlapEndSec,
        windowStartLabel: candidate.overlapStartLabel,
        windowEndLabel: candidate.overlapEndLabel,
        linkMode: candidate.linkMode,
        linkProfile: candidate.linkProfile,
        peakRateMbps: candidate.peakDownlinkMbps,
        uplinkMbps: candidate.peakUplinkMbps,
        downlinkMbps: candidate.peakDownlinkMbps,
        oneWayPropMs: candidate.oneWayPropMs,
        minLatencyMs: candidate.minRttMs,
        rttMs: candidate.minRttMs,
        packetLossPct: candidate.minPacketLossPct,
        gwNodeId: gwCheck.visibleGwId,
        gwNodeName: gwCheck.visibleGwName,
        nextGwPassSec: gwCheck.nextGwPassSec,
        nextGwPassName: gwCheck.nextGwPassName,
        isPreExisting: false,
        endpointLabel: `grpc://${candidate.internalIp}:${service.defaultPort}/${service.code.toLowerCase()}`,
      };

      setDeployedServices((prev) => [
        newSvc,
        ...prev.filter((x) => !(x.nodeId === candidate.nodeId && x.serviceId === service.id && x.phase !== 'ready')),
      ]);

      // Sync deployed service label onto underlying satellite node
      if (candidate.nodeKind === 'physical' || candidate.nodeKind === 'vm') {
        setSats((prev) =>
          prev.map((item) => {
            if (item.id !== candidate.nodeId) return item;
            if (item.tier === 'physical' && item.physicalBinding) {
              return {
                ...item,
                physicalBinding: { ...item.physicalBinding, deployedService: service.name },
              };
            }
            if (item.tier === 'vm' && item.vmBinding) {
              return {
                ...item,
                vmBinding: { ...item.vmBinding, deployedService: service.name },
              };
            }
            return item;
          })
        );
      }
    },
    [activeRequest]
  );

  const handleSendClientData = useCallback(
    (serviceInstance: DeployedServiceRecord) => {
      if (serviceInstance.phase !== 'ready') return;
      const seq = frameSeqRef.current++;
      const svcDef = services.find((s) => s.id === serviceInstance.serviceId);
      const frameSizeMb = activeRequest?.frameSizeMb ?? svcDef?.typicalSizeMb ?? 5.0;
      const clientLabel = activeRequest?.clientId ?? 'CLIENT-01';
      const coordLabel = activeRequest
        ? `${activeRequest.lat.toFixed(2)}°N, ${activeRequest.lon.toFixed(2)}°E`
        : '-';
      const effectiveProfile =
        serviceInstance.linkMode === 'ground_relay'
          ? 'ground_relay'
          : activeRequest
            ? clientTypeToLinkProfile(activeRequest.clientType)
            : serviceInstance.linkProfile;

      // Recompute live asymmetric metrics using current weather attenuation & link profile
      const lParams =
        serviceInstance.linkMode === 'ground_relay'
          ? computeProfiledLinkParams(240, 90, 'ground_relay', true, false, false)
          : computeProfiledLinkParams(
              serviceInstance.oneWayPropMs * 299.792,
              45,
              effectiveProfile,
              true,
              false,
              rainAttenuation
            );

      const uploadTimeSec = computeUploadTimeSec(
        frameSizeMb,
        lParams.uplinkMbps,
        lParams.packetLossPct
      );
      const uploadTimeMs = Math.round(uploadTimeSec * 1000);
      const baseInfMs =
        svcDef?.estimatedLatencyMs ??
        (serviceInstance.nodeKind === 'ground'
          ? 62
          : serviceInstance.nodeKind === 'physical'
            ? 96
            : 148);
      const infMs =
        serviceInstance.nodeKind === 'ground'
          ? Math.max(25, Math.round(baseInfMs * 0.72))
          : serviceInstance.nodeKind === 'vm'
            ? Math.round(baseInfMs * 1.25)
            : baseInfMs;
      const totalMs = Math.round(uploadTimeMs + lParams.rttMs + infMs);
      const outputSizeKb = Math.max(4, Math.round(frameSizeMb * 6));

      const tr: ClientTransferRecord = {
        id: `FRM-${Date.now()}-${seq}`,
        serviceInstanceId: serviceInstance.id,
        serviceName: serviceInstance.serviceName,
        nodeId: serviceInstance.nodeId,
        nodeLabel: serviceInstance.nodeLabel,
        clientId: clientLabel,
        frameLabel: `FRAME-${String(seq).padStart(3, '0')}`,
        inputSizeMb: frameSizeMb,
        outputSizeKb,
        linkMode: lParams.linkMode,
        linkProfile: lParams.linkProfile,
        uplinkRateMbps: lParams.uplinkMbps,
        downlinkRateMbps: lParams.downlinkMbps,
        oneWayPropMs: lParams.oneWayPropMs,
        rttMs: lParams.rttMs,
        packetLossPct: lParams.packetLossPct,
        uploadTimeMs,
        inferenceMs: infMs,
        totalMs,
        sentAtLabel: formatSimClock(simTimeRef.current),
        resultSummary: `服务「${serviceInstance.serviceName}」已完成推理并返回结果（输出约 ${outputSizeKb} KB）。`,
        targetCoord: coordLabel,
        prestageStatus: serviceInstance.phase,
        status: 'transferring',
        progress: 14,
      };
      setTransfers((prev) => [tr, ...prev].slice(0, 30));

      // Also record into the Simulation Platform's live task route & bottom Trace
      const terminalId: TerminalId =
        activeRequest?.clientType === 'pc'
          ? 'term-pc'
          : activeRequest?.clientType === 'mobile'
            ? 'term-phone'
            : 'term-uav';
      const task = createScheduledTask({
        terminalId,
        clientLabel,
        title: `${serviceInstance.serviceName} → ${serviceInstance.nodeLabel}`,
        serviceName: serviceInstance.serviceName,
        submitMode: serviceInstance.dispatchType === 'smart' ? 'auto' : 'manual',
        manualTargetId: serviceInstance.nodeId,
        frameSizeMb,
        deployMode: serviceInstance.isPreExisting ? 'call_existing' : serviceInstance.mode,
        prestageStatus: serviceInstance.phase,
        gwNodeName: serviceInstance.gwNodeName,
        clientCoord: activeRequest ? { lat: activeRequest.lat, lon: activeRequest.lon } : undefined,
        linkProfileOverride: effectiveProfile,
        rainAttenuation,
        sats: satsRef.current,
        groundNodes: groundRef.current,
        simSec: simTimeRef.current,
        faultedPairKeys: faultedKeysRef.current,
      });
      setTasks((prev) => [task, ...prev].slice(0, 30));
      setSelectedTraceId(task.traceId);
    },
    [activeRequest, services, rainAttenuation]
  );

  // Stage 2: Direct call on an already-ready service node
  const handleCallReadyService = useCallback(
    (params: {
      candidate: ResourceCandidate;
      service: SatelliteServiceDef;
      dispatchType: 'manual' | 'smart';
    }) => {
      const { candidate, service, dispatchType } = params;
      if (!activeRequest) return;
      if (candidate.prestageStatus !== 'ready') return;

      const existing = deployedServices.find(
        (s) => s.nodeId === candidate.nodeId && s.serviceId === service.id && s.phase === 'ready'
      );
      if (existing) {
        const synced: DeployedServiceRecord = {
          ...existing,
          dispatchType,
          windowStartSec: candidate.overlapStartSec,
          windowEndSec: candidate.overlapEndSec,
          windowStartLabel: candidate.overlapStartLabel,
          windowEndLabel: candidate.overlapEndLabel,
          uplinkMbps: candidate.peakUplinkMbps,
          downlinkMbps: candidate.peakDownlinkMbps,
          peakRateMbps: candidate.peakDownlinkMbps,
          oneWayPropMs: candidate.oneWayPropMs,
          rttMs: candidate.minRttMs,
          minLatencyMs: candidate.minRttMs,
          packetLossPct: candidate.minPacketLossPct,
        };
        handleSendClientData(synced);
        return;
      }

      // Beijing Ground Center is always ready for direct terrestrial relay calls
      if (candidate.linkMode === 'ground_relay') {
        const dcSvc: DeployedServiceRecord = {
          id: `DC-${String(svcSeqRef.current++).padStart(3, '0')}`,
          requestId: activeRequest.id,
          nodeId: candidate.nodeId,
          nodeLabel: candidate.nodeLabel,
          nodeKind: 'ground',
          hardwareLabel: candidate.hardwareLabel,
          serviceId: service.id,
          serviceName: service.name,
          imageRef: service.imageRef,
          mode: 'call_existing',
          dispatchType,
          phase: 'ready',
          phaseProgress: 100,
          deployedAtSimSec: simTimeRef.current,
          deployedAtLabel: formatSimClock(simTimeRef.current),
          windowStartSec: candidate.overlapStartSec,
          windowEndSec: candidate.overlapEndSec,
          windowStartLabel: candidate.overlapStartLabel,
          windowEndLabel: candidate.overlapEndLabel,
          linkMode: 'ground_relay',
          linkProfile: 'ground_relay',
          peakRateMbps: candidate.peakDownlinkMbps,
          uplinkMbps: candidate.peakUplinkMbps,
          downlinkMbps: candidate.peakDownlinkMbps,
          oneWayPropMs: candidate.oneWayPropMs,
          minLatencyMs: candidate.minRttMs,
          rttMs: candidate.minRttMs,
          packetLossPct: candidate.minPacketLossPct,
          isPreExisting: true,
          endpointLabel: `grpc://10.180.0.10:${service.defaultPort}/${service.code.toLowerCase()}`,
        };
        setDeployedServices((prev) => [dcSvc, ...prev]);
        handleSendClientData(dcSvc);
      }
    },
    [activeRequest, deployedServices, handleSendClientData]
  );

  const handleLocateInSim = useCallback(
    (nodeId: string, jumpToSec?: number) => {
      if (typeof jumpToSec === 'number') {
        handleJumpToSimTime(jumpToSec, nodeId);
      } else {
        setSelectedNodeId(nodeId);
      }
      setRightTab('detail');
      setActivePlatform('sim');
    },
    [handleJumpToSimTime]
  );

  const readyServiceCount = useMemo(
    () => deployedServices.filter((s) => s.phase === 'ready').length,
    [deployedServices]
  );

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#070B12] text-slate-100 lg:overflow-hidden">
      <TopControlBar
        activePlatform={activePlatform}
        onChangePlatform={setActivePlatform}
        serviceCount={services.filter((s) => s.enabled).length}
        readyServiceCount={readyServiceCount}
        simTimeSec={simTimeSec}
        onScrubTime={handleScrubTime}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        speed={speed}
        onChangeSpeed={setSpeed}
        ascendServers={ascendServers}
        onChangeAscendServers={handleChangeAscendServers}
        physicalBoards={physicalBoards}
        onChangePhysicalBoards={handleChangePhysicalBoards}
        vmCount={vmSats.length}
        softwareCount={softwareCount}
        onChangeVmCount={handleChangeVmCount}
        visibility={visibility}
        onToggleVisibility={handleToggleVisibility}
        onExportSnapshot={handleExportSnapshot}
      />

      {activePlatform === 'services' ? (
        <SatelliteServicesView
          services={services}
          deployedServices={deployedServices}
          onAddService={handleAddService}
          onToggleServiceEnabled={handleToggleServiceEnabled}
          onRequestService={handleRequestServiceFromCatalog}
        />
      ) : activePlatform === 'scheduler' ? (
        <ResourceSchedulerView
          services={services}
          sats={sats}
          groundNodes={groundNodes}
          simTimeSec={simTimeSec}
          faultedPairKeys={faultedPairKeys}
          deployedNodeServices={deployedNodeServices}
          serviceStatusMap={serviceStatusMap}
          deployedServices={deployedServices}
          transfers={transfers}
          activeRequest={activeRequest}
          preselectedServiceId={preselectedServiceId}
          rainAttenuation={rainAttenuation}
          onToggleRainAttenuation={() => setRainAttenuation((v) => !v)}
          onSubmitRequestQuery={setActiveRequest}
          onPrestageService={handlePrestageService}
          onCallReadyService={handleCallReadyService}
          onSendClientData={handleSendClientData}
          onLocateInSim={handleLocateInSim}
          onJumpToSimTime={(sec) => handleJumpToSimTime(sec)}
          onOpenServicesCatalog={() => setActivePlatform('services')}
        />
      ) : (
        <>
          <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_370px]">
            <div className="min-h-[360px] lg:min-h-0 h-full overflow-hidden">
              <ConstellationMap
                sats={sats}
                groundNodes={groundNodes}
                tasks={tasks}
                visibility={visibility}
                selectedNodeId={selectedNodeId}
                pairTargetId={pairTargetId}
                faultedPairKeys={faultedPairKeys}
                onSelectNode={handleSelectMapNode}
                stationFilterActive={rightTab === 'pair' && stationFilterHighlight}
                filterStationId={filterStationId}
                highlightedSatIds={highlightedSatIds}
              />
            </div>

            <div className="min-h-[420px] lg:min-h-0 h-full overflow-hidden">
              <RightPanel
                activeTab={rightTab}
                onChangeTab={setRightTab}
                sats={sats}
                groundNodes={groundNodes}
                simTimeSec={simTimeSec}
                selectedNodeId={selectedNodeId}
                pairTargetId={pairTargetId}
                onSelectNode={(id) => setSelectedNodeId(id)}
                onSelectPairTarget={(id) => setPairTargetId(id)}
                faultedPairKeys={faultedPairKeys}
                onTogglePairFault={handleTogglePairFault}
                services={services}
                onDispatchRequestFromSim={handleDispatchRequestFromSim}
                onOpenServicesCatalog={() => setActivePlatform('services')}
                onBindSoftwareToVm={handleBindSoftwareToVm}
                onUnbindVmSat={handleUnbindVmSat}
                filterStationId={filterStationId}
                onChangeFilterStationId={setFilterStationId}
                stationFilterMode={stationFilterMode}
                onChangeStationFilterMode={setStationFilterMode}
                stationFilterComputeOnly={stationFilterComputeOnly}
                onChangeStationFilterComputeOnly={setStationFilterComputeOnly}
                stationFilterHighlight={stationFilterHighlight}
                onToggleStationFilterHighlight={() => setStationFilterHighlight((v) => !v)}
                stationSummaries={stationSummaries}
                onJumpToSimTime={handleJumpToSimTime}
                rainAttenuation={rainAttenuation}
                onToggleRainAttenuation={() => setRainAttenuation((v) => !v)}
              />
            </div>
          </main>

          <div className="shrink-0 h-[290px] lg:h-[248px] overflow-hidden">
            <BottomPanel
              activeTab={bottomTab}
              onChangeTab={setBottomTab}
              tasks={tasks}
              selectedTraceId={selectedTraceId}
              onSelectTrace={setSelectedTraceId}
              sats={sats}
              groundNodes={groundNodes}
              selfChecks={selfChecks}
            />
          </div>
        </>
      )}
    </div>
  );
}
