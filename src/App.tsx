import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  AerialCaptureCard,
  GroundNode,
  GroundNodeId,
  PcWindowMode,
  PhoneSurvivalPreset,
  SatelliteBase,
  SelfCheckItem,
  SimSnapshot,
  StationFilterMode,
  SubmitMode,
  TaskRecord,
  TerminalId,
  VisibilityFilter,
} from './types/sim';
import {
  AERIAL_PRESETS,
  ORBIT_PERIOD_SEC,
  PHONE_SURVIVAL_PRESETS,
  TOTAL_SATELLITES,
  VM_SERVICES_POOL,
  createInitialGroundNodes,
} from './data/geoAndConfig';
import {
  buildConstellation,
  createScheduledTask,
  findBestInitialVisiblePair,
  formatSimClock,
  pairKey,
  propagateSatellites,
  resetTraceCounter,
  scanStationSatellites,
} from './engine/constellation';
import { TopControlBar } from './components/TopControlBar';
import { ConstellationMap } from './components/ConstellationMap';
import { RightPanel, RightTabId } from './components/RightPanel';
import { BottomPanel, BottomTabId } from './components/BottomPanel';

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

  const [tasks, setTasks] = useState<TaskRecord[]>(() => {
    resetTraceCounter();
    const g0 = bootData.g0;
    const s0 = bootData.s0;
    const faults = new Set<string>();
    const t1 = createScheduledTask({
      terminalId: 'term-uav',
      title: '公海遇难船只搜寻（远海倾覆渔船线索）',
      submitMode: 'auto',
      manualTargetId: 'dc-bj',
      localFirst: false,
      aerialCard: {
        ...AERIAL_PRESETS[0],
        id: 'IMG-SAR-01',
        capturedAtLabel: formatSimClock(410),
      },
      sats: s0,
      groundNodes: g0,
      simSec: 410,
      faultedPairKeys: faults,
    });
    const t2 = createScheduledTask({
      terminalId: 'term-pc',
      title: '远洋指挥船卫星切片复核与漂移推演',
      submitMode: 'auto',
      manualTargetId: 'term-pc',
      localFirst: true,
      pcWindowMode: 'offline',
      sats: s0,
      groundNodes: g0,
      simSec: 415,
      faultedPairKeys: faults,
    });
    t2.progress = 1;
    t2.status = 'completed';
    t2.steps = t2.steps.map((st) => ({ ...st, status: 'success' as const }));
    const t3 = createScheduledTask({
      terminalId: 'term-phone',
      title: '野外无信号生存求助（荒漠迷路与饮水）',
      submitMode: 'auto',
      manualTargetId: 'dc-bj',
      localFirst: true,
      phonePreset: PHONE_SURVIVAL_PRESETS[0],
      sats: s0,
      groundNodes: g0,
      simSec: 418,
      faultedPairKeys: faults,
    });
    t3.progress = 0.35;
    return [t1, t2, t3];
  });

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

  // Submit Task
  const handleSubmitTask = useCallback(
    (params: {
      terminalId: TerminalId;
      title: string;
      submitMode: SubmitMode;
      manualTargetId: string;
      localFirst: boolean;
      aerialCard?: AerialCaptureCard;
      pcWindowMode?: PcWindowMode;
      phonePreset?: PhoneSurvivalPreset;
    }) => {
      const task = createScheduledTask({
        ...params,
        sats: satsRef.current,
        groundNodes: groundRef.current,
        simSec: simTimeRef.current,
        faultedPairKeys,
      });
      setTasks((prev) => [task, ...prev].slice(0, 30));
      setSelectedTraceId(task.traceId);
      setBottomTab('trace');
    },
    [faultedPairKeys]
  );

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

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-[#070B12] text-slate-100 lg:overflow-hidden">
      <TopControlBar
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
            onSubmitTask={handleSubmitTask}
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
    </div>
  );
}
