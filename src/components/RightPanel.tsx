import React, { useMemo, useState } from 'react';
import {
  Send,
  Link2,
  Server,
  Cpu,
  ArrowRightLeft,
  Unplug,
  Plus,
  Trash2,
  Boxes,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  GroundNode,
  GroundNodeId,
  LinkProfileId,
  SatelliteBase,
  SatelliteServiceDef,
  SchedulerRequest,
  StationFilterMode,
  StationSatSummary,
  TerminalId,
} from '../types/sim';
import { LINK_PROFILES, TERMINAL_META } from '../data/geoAndConfig';
import {
  analyzePairWindows,
  findNextPassTimeForStation,
  formatSimClock,
  pairKey,
} from '../engine/constellation';

export type RightTabId = 'launch' | 'pair' | 'binding' | 'detail';

interface RightPanelProps {
  activeTab: RightTabId;
  onChangeTab: (tab: RightTabId) => void;
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  simTimeSec: number;
  selectedNodeId: string;
  pairTargetId: string;
  onSelectNode: (id: string) => void;
  onSelectPairTarget: (id: string) => void;
  faultedPairKeys: Set<string>;
  onTogglePairFault: (nodeA: string, nodeB: string) => void;
  services: SatelliteServiceDef[];
  onDispatchRequestFromSim: (req: SchedulerRequest) => void;
  onOpenServicesCatalog: () => void;
  onBindSoftwareToVm: (satId: string) => void;
  onUnbindVmSat: (satId: string) => void;
  // Station filter synced with map highlight
  filterStationId: GroundNodeId;
  onChangeFilterStationId: (id: GroundNodeId) => void;
  stationFilterMode: StationFilterMode;
  onChangeStationFilterMode: (mode: StationFilterMode) => void;
  stationFilterComputeOnly: boolean;
  onChangeStationFilterComputeOnly: (v: boolean) => void;
  stationFilterHighlight: boolean;
  onToggleStationFilterHighlight: () => void;
  stationSummaries: StationSatSummary[];
  onJumpToSimTime: (targetSimSec: number, focusSatId?: string) => void;
  rainAttenuation?: boolean;
  onToggleRainAttenuation?: () => void;
}

export const RightPanel: React.FC<RightPanelProps> = ({
  activeTab,
  onChangeTab,
  sats,
  groundNodes,
  simTimeSec,
  selectedNodeId,
  pairTargetId,
  onSelectNode,
  onSelectPairTarget,
  faultedPairKeys,
  onTogglePairFault,
  services,
  onDispatchRequestFromSim,
  onOpenServicesCatalog,
  onBindSoftwareToVm,
  onUnbindVmSat,
  filterStationId,
  onChangeFilterStationId,
  stationFilterMode,
  onChangeStationFilterMode,
  stationFilterComputeOnly,
  onChangeStationFilterComputeOnly,
  stationFilterHighlight,
  onToggleStationFilterHighlight,
  stationSummaries,
  onJumpToSimTime,
  rainAttenuation = false,
  onToggleRainAttenuation,
}) => {
  // Tab 1 state: generic preset-free service request form
  const enabledServices = useMemo(() => services.filter((s) => s.enabled), [services]);
  const [reqClientId, setReqClientId] = useState<string>('UAV-01');
  const [reqClientType, setReqClientType] = useState<SchedulerRequest['clientType']>('uav');
  const [reqLat, setReqLat] = useState<string>('30.0');
  const [reqLon, setReqLon] = useState<string>('120.0');
  const [reqServiceId, setReqServiceId] = useState<string>(enabledServices[0]?.id ?? '');
  const [reqStartMin, setReqStartMin] = useState<string>(() => String(Math.floor(simTimeSec / 60)));
  const [reqEndMin, setReqEndMin] = useState<string>(() => String(Math.floor((simTimeSec + 1200) / 60)));
  const [reqError, setReqError] = useState<string>('');

  const selectedService =
    enabledServices.find((s) => s.id === reqServiceId) ?? enabledServices[0] ?? null;

  // Tab 3 state
  const softwareSats = useMemo(() => sats.filter((s) => s.tier === 'software'), [sats]);
  const [upgradeCandidateId, setUpgradeCandidateId] = useState<string>('');
  const activeUpgradeId =
    upgradeCandidateId && softwareSats.some((s) => s.id === upgradeCandidateId)
      ? upgradeCandidateId
      : softwareSats[0]?.id ?? '';

  const physicalSats = useMemo(() => sats.filter((s) => s.tier === 'physical'), [sats]);
  const vmSats = useMemo(() => sats.filter((s) => s.tier === 'vm'), [sats]);

  const satMap = useMemo(() => new Map(sats.map((s) => [s.id, s])), [sats]);
  const groundMap = useMemo(() => new Map(groundNodes.map((g) => [g.id, g])), [groundNodes]);

  // Tab 2 pair analysis
  const validPairA =
    satMap.has(selectedNodeId) || groundMap.has(selectedNodeId as GroundNode['id'])
      ? selectedNodeId
      : physicalSats[0]?.id ?? 'dc-bj';
  const validPairB =
    (satMap.has(pairTargetId) || groundMap.has(pairTargetId as GroundNode['id'])) &&
    pairTargetId !== validPairA
      ? pairTargetId
      : groundNodes[1]?.id ?? 'gw-bj';

  const [pairProfile, setPairProfile] = useState<LinkProfileId>('gw_sat');

  const pairAnalysis = useMemo(() => {
    return analyzePairWindows(
      validPairA,
      validPairB,
      satMap,
      groundMap,
      simTimeSec,
      faultedPairKeys,
      pairProfile,
      rainAttenuation
    );
    // Recompute smoothly every ~5s step or when selection/fault/profile/weather changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validPairA, validPairB, Math.floor(simTimeSec / 5), faultedPairKeys, physicalSats.length, vmSats.length, pairProfile, rainAttenuation]);

  const rateAxisMax = useMemo(() => {
    const prof = LINK_PROFILES[pairAnalysis.current.linkProfile];
    const peak = Math.max(prof.peakDownMbps, prof.peakUpMbps);
    if (peak <= 6) return 6;
    if (peak <= 90) return 90;
    if (peak <= 220) return 220;
    return 650;
  }, [pairAnalysis.current.linkProfile]);

  const rttAxisMax = useMemo(() => {
    if (pairAnalysis.current.linkProfile === 'phone_sat') return 95;
    if (pairAnalysis.current.linkProfile === 'gw_sat') return 55;
    return 75;
  }, [pairAnalysis.current.linkProfile]);

  const isPairBroken = faultedPairKeys.has(pairKey(validPairA, validPairB));

  // Tab 4 detail node resolution
  const detailSat = satMap.get(selectedNodeId);
  const detailGround = groundMap.get(selectedNodeId as GroundNode['id']);
  const detailTerm = TERMINAL_META[selectedNodeId as TerminalId];

  // Compact selectable list for Tab 2 dropdowns (prioritize ground + physical + vm + a few software sats)
  const pairSelectableOptions = useMemo(() => {
    const swSample = softwareSats.slice(0, 18);
    return {
      ground: groundNodes,
      physical: physicalSats,
      vm: vmSats,
      software: swSample,
    };
  }, [groundNodes, physicalSats, vmSats, softwareSats]);

  const handleDispatchFromSim = (e: React.FormEvent) => {
    e.preventDefault();
    setReqError('');
    if (!selectedService) {
      setReqError('暂无已启用的卫星服务');
      return;
    }
    const lat = Number(reqLat);
    const lon = Number(reqLon);
    const startMin = Number(reqStartMin);
    const endMin = Number(reqEndMin);
    if (Number.isNaN(lat) || lat < -90 || lat > 90) {
      setReqError('纬度范围需在 -90° ~ 90°');
      return;
    }
    if (Number.isNaN(lon) || lon < -180 || lon > 180) {
      setReqError('经度范围需在 -180° ~ 180°');
      return;
    }
    if (Number.isNaN(startMin) || Number.isNaN(endMin) || startMin < 0 || endMin <= startMin) {
      setReqError('结束分钟需大于开始分钟');
      return;
    }
    const startSec = Math.round(startMin * 60);
    const endSec = Math.round(endMin * 60);
    onDispatchRequestFromSim({
      id: `REQ-${String(Math.floor(simTimeSec % 10000)).padStart(4, '0')}-${Math.floor(Math.random() * 90 + 10)}`,
      clientId: reqClientId.trim() || 'CLIENT-01',
      clientType: reqClientType,
      lat: Number(lat.toFixed(2)),
      lon: Number(lon.toFixed(2)),
      serviceId: selectedService.id,
      serviceName: selectedService.name,
      startSec,
      endSec,
      startLabel: formatSimClock(startSec),
      endLabel: formatSimClock(endSec),
      frameSizeMb: selectedService.typicalSizeMb,
      requestedAtSimSec: simTimeSec,
      requestedAtLabel: formatSimClock(simTimeSec),
    });
  };

  return (
    <aside className="flex flex-col h-full bg-[#0B111C] border-l border-[#1E2C44] min-h-0">
      {/* 4 Tabs Header */}
      <div className="grid grid-cols-4 border-b border-[#1E2C44] bg-[#080D16] shrink-0">
        {(
          [
            { id: 'launch', label: '服务请求', icon: Send },
            { id: 'pair', label: '链路仿真', icon: Link2 },
            { id: 'binding', label: '资源关联', icon: Server },
            { id: 'detail', label: '节点详情', icon: Cpu },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => onChangeTab(id)}
            className={`flex items-center justify-center gap-1 h-9 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === id
                ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="w-3 h-3 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {/* TAB 1: GENERIC CLIENT SERVICE REQUEST */}
        {activeTab === 'launch' && (
          <form onSubmit={handleDispatchFromSim} className="space-y-3 text-xs">
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">客户端服务申请</span>
                <button
                  type="button"
                  onClick={onOpenServicesCatalog}
                  className="inline-flex items-center gap-1 text-[10.5px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  <Boxes className="w-3 h-3" />
                  <span>服务目录</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                填写客户端坐标、所需卫星服务与期望时间段，提交后自动跳转「资源调度平台」筛选该时空窗口内的过境可用节点。
              </p>

              {reqError && (
                <div className="px-2.5 py-1.5 rounded bg-rose-500/15 border border-rose-500/40 text-[11px] text-rose-200">
                  {reqError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">客户端 ID</span>
                  <input
                    type="text"
                    value={reqClientId}
                    onChange={(e) => setReqClientId(e.target.value)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">终端类型</span>
                  <select
                    value={reqClientType}
                    onChange={(e) =>
                      setReqClientType(e.target.value as SchedulerRequest['clientType'])
                    }
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="uav">无人机</option>
                    <option value="pc">PC 终端</option>
                    <option value="mobile">移动终端</option>
                    <option value="custom">自定义</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">纬度 (°N)</span>
                  <input
                    type="number"
                    step="0.1"
                    min={-90}
                    max={90}
                    value={reqLat}
                    onChange={(e) => setReqLat(e.target.value)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">经度 (°E)</span>
                  <input
                    type="number"
                    step="0.1"
                    min={-180}
                    max={180}
                    value={reqLon}
                    onChange={(e) => setReqLon(e.target.value)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">所需卫星服务</span>
                <select
                  value={selectedService?.id ?? ''}
                  onChange={(e) => setReqServiceId(e.target.value)}
                  className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  {enabledServices.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name} ({svc.code})
                    </option>
                  ))}
                </select>
              </label>

              {selectedService && (
                <div className="rounded bg-[#080D16] border border-[#18253A] p-2 text-[10.5px] text-slate-400 space-y-0.5">
                  <div className="text-slate-300 leading-snug">{selectedService.description}</div>
                  <div className="font-mono text-slate-500">
                    显存 ≥{selectedService.minMemoryGb}GB · 帧大小 {selectedService.typicalSizeMb}MB
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">开始 (T+ 分钟)</span>
                  <input
                    type="number"
                    min={0}
                    value={reqStartMin}
                    onChange={(e) => setReqStartMin(e.target.value)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">结束 (T+ 分钟)</span>
                  <input
                    type="number"
                    min={1}
                    value={reqEndMin}
                    onChange={(e) => setReqEndMin(e.target.value)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded bg-cyan-500/20 border border-cyan-400/60 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>提交至资源调度平台查询过境资源</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: NODE PAIR LINK SIMULATION + STATION VISIBLE SAT FILTER */}
        {activeTab === 'pair' && (
          <>
            {/* Station Visible Satellite Filter */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">按信关站筛选可见卫星</span>
                <button
                  onClick={onToggleStationFilterHighlight}
                  className={`h-5 px-1.5 rounded text-[10px] border cursor-pointer transition-colors whitespace-nowrap ${
                    stationFilterHighlight
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                      : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {stationFilterHighlight ? '地图高亮：开' : '地图高亮：关'}
                </button>
              </div>

              <select
                value={filterStationId}
                onChange={(e) => {
                  const sid = e.target.value as GroundNodeId;
                  onChangeFilterStationId(sid);
                  onSelectPairTarget(sid);
                }}
                className="w-full h-7 px-2 bg-[#070B12] border border-[#243652] rounded text-[11px] text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                {groundNodes.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.lat.toFixed(1)}°N, {g.lon.toFixed(1)}°E)
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'current', label: '当前可见' },
                    { id: 'future95', label: '未来95分' },
                    { id: 'all', label: '全部(180)' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => onChangeStationFilterMode(m.id)}
                    className={`h-6 rounded text-[10.5px] border transition-colors cursor-pointer whitespace-nowrap ${
                      stationFilterMode === m.id
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 font-medium'
                        : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between text-[10.5px]">
                <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stationFilterComputeOnly}
                    onChange={(e) => onChangeStationFilterComputeOnly(e.target.checked)}
                    className="accent-cyan-400 cursor-pointer"
                  />
                  <span>仅看可算节点(物理板卡/VM)</span>
                </label>
                <span className="font-mono tabular-nums text-cyan-300">
                  {stationSummaries.length} 颗
                </span>
              </div>

              {/* Scrollable Matching Satellites */}
              {stationSummaries.length === 0 ? (
                <div className="rounded border border-dashed border-[#243652] bg-[#080D16] p-2.5 text-center space-y-2">
                  <div className="text-[11px] text-slate-400">
                    {stationFilterMode === 'current'
                      ? `当前时刻该站视野内暂无匹配卫星${stationFilterComputeOnly ? '（可算节点）' : ''}`
                      : '暂无匹配卫星'}
                  </div>
                  {stationFilterMode === 'current' && (
                    <button
                      onClick={() => {
                        const hit = findNextPassTimeForStation(
                          filterStationId,
                          sats,
                          groundNodes,
                          simTimeSec,
                          stationFilterComputeOnly
                        );
                        if (hit) {
                          onJumpToSimTime(hit.targetSimSec, hit.satId);
                          onSelectPairTarget(filterStationId);
                        }
                      }}
                      className="h-7 px-2.5 rounded bg-amber-500/20 border border-amber-400/55 text-[11px] text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                    >
                      跳转到该站下次过境时刻
                    </button>
                  )}
                </div>
              ) : (
                <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                  {stationSummaries.slice(0, 60).map((item) => {
                    const isPicked = validPairA === item.sat.id && validPairB === filterStationId;
                    const tierLabel =
                      item.sat.tier === 'physical'
                        ? item.sat.physicalBinding?.cardType ?? 'GPU'
                        : item.sat.tier === 'vm'
                          ? 'VM'
                          : '软仿';
                    const tierColor =
                      item.sat.tier === 'physical'
                        ? 'text-amber-300'
                        : item.sat.tier === 'vm'
                          ? 'text-cyan-300'
                          : 'text-slate-400';
                    return (
                      <button
                        key={item.sat.id}
                        onClick={() => {
                          onSelectNode(item.sat.id);
                          onSelectPairTarget(filterStationId);
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded border transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-[#122238] border-cyan-400/60'
                            : 'bg-[#080D16] border-[#18253A] hover:border-[#2C4264]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[10.5px] font-mono">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="text-slate-100 font-medium">{item.sat.id}</span>
                            <span className={tierColor}>{tierLabel}</span>
                          </span>
                          {item.currentMetrics.inWindow ? (
                            <span className="text-emerald-400 tabular-nums shrink-0">
                              {item.currentMetrics.elevationDeg.toFixed(1)}° / {item.currentMetrics.distanceKm}km
                            </span>
                          ) : item.nextPassOffsetSec !== null ? (
                            <span className="text-amber-300/90 tabular-nums shrink-0">
                              距下次过境 {Math.max(1, Math.round(item.nextPassOffsetSec / 60))} 分
                            </span>
                          ) : (
                            <span className="text-slate-500 shrink-0">95分内无窗</span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                          {item.currentMetrics.inWindow ? (
                            <>
                              <span className="text-cyan-300">{item.currentMetrics.rateMbps} Mbps</span>
                              <span className="text-amber-300">{item.currentMetrics.latencyMs} ms</span>
                            </>
                          ) : item.nextPassOffsetSec !== null ? (
                            <>
                              <span>峰值速率 {item.peakRateIn95} Mbps</span>
                              <span>仰角 {item.peakElevIn95.toFixed(1)}°</span>
                            </>
                          ) : (
                            <span>当前仰角 {item.currentMetrics.elevationDeg.toFixed(1)}°</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Node-Pair Selector + Metrics */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">节点对链路与可见窗口</span>
                <span
                  className={`text-[11px] font-medium ${
                    isPairBroken
                      ? 'text-rose-400'
                      : pairAnalysis.current.inWindow
                        ? 'text-emerald-400'
                        : 'text-slate-400'
                  }`}
                >
                  {isPairBroken
                    ? '模拟断链'
                    : pairAnalysis.current.inWindow
                      ? '当前可见窗内'
                      : '当前不可见'}
                </span>
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                <select
                  value={validPairA}
                  onChange={(e) => onSelectNode(e.target.value)}
                  className="h-7 px-1.5 bg-[#070B12] border border-[#243652] rounded text-[11px] text-slate-100 truncate"
                >
                  <optgroup label="地面节点">
                    {pairSelectableOptions.ground.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.shortName}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="物理板卡星">
                    {pairSelectableOptions.physical.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} ({s.physicalBinding?.cardType})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="VM 卫星">
                    {pairSelectableOptions.vm.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} (VM)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="软仿星样本">
                    {pairSelectableOptions.software.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <select
                  value={validPairB}
                  onChange={(e) => onSelectPairTarget(e.target.value)}
                  className="h-7 px-1.5 bg-[#070B12] border border-[#243652] rounded text-[11px] text-slate-100 truncate"
                >
                  <optgroup label="地面节点">
                    {pairSelectableOptions.ground.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.shortName}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="物理板卡星">
                    {pairSelectableOptions.physical.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} ({s.physicalBinding?.cardType})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="VM 卫星">
                    {pairSelectableOptions.vm.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} (VM)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="软仿星样本">
                    {pairSelectableOptions.software.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {/* Link Profile & Weather Attenuation Controls */}
              <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px]">
                <select
                  value={pairProfile}
                  onChange={(e) => setPairProfile(e.target.value as LinkProfileId)}
                  disabled={pairAnalysis.current.linkMode === 'ground_relay'}
                  className="flex-1 h-7 px-1.5 bg-[#070B12] border border-[#243652] rounded text-[10.5px] text-slate-200 disabled:opacity-50"
                  aria-label="链路类型"
                >
                  <option value="gw_sat">信关馈电/部署链路 (600/600)</option>
                  <option value="pc_sat">PC 用户接入 (40/200)</option>
                  <option value="drone_sat">无人机用户接入 (30/80)</option>
                  <option value="phone_sat">手机直连用户接入 (2/5)</option>
                </select>
                {onToggleRainAttenuation && (
                  <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap shrink-0">
                    <input
                      type="checkbox"
                      checked={rainAttenuation}
                      onChange={onToggleRainAttenuation}
                      className="accent-amber-400 cursor-pointer"
                    />
                    <span>降雨衰减</span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
                <span>
                  链路语义：
                  <strong className="text-slate-200 font-medium">
                    {pairAnalysis.current.linkMode === 'ground_relay'
                      ? '地面中转直达'
                      : pairAnalysis.current.linkProfile === 'gw_sat'
                        ? '信关馈电'
                        : '用户接入'}
                  </strong>
                </span>
                <span className="font-mono text-slate-500">
                  单向光速 {pairAnalysis.current.oneWayPropMs}ms
                </span>
              </div>

              {/* Current Metrics: slant range/elev, up/down, RTT/loss */}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">斜距 / 仰角</div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-100 mt-0.5 whitespace-nowrap">
                    {pairAnalysis.current.distanceKm}km/{pairAnalysis.current.elevationDeg.toFixed(0)}°
                  </div>
                </div>
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">上/下行 Mbps</div>
                  <div className="text-[10px] font-mono tabular-nums text-cyan-300 mt-0.5 whitespace-nowrap">
                    {pairAnalysis.current.uplinkMbps}/{pairAnalysis.current.downlinkMbps}
                  </div>
                </div>
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">RTT / 丢包</div>
                  <div className="text-[10px] font-mono tabular-nums text-amber-300 mt-0.5 whitespace-nowrap">
                    {pairAnalysis.current.inWindow
                      ? `${pairAnalysis.current.rttMs}ms/${pairAnalysis.current.packetLossPct}%`
                      : '断开/100%'}
                  </div>
                </div>
              </div>

              {/* Link Fault Switch */}
              <button
                onClick={() => onTogglePairFault(validPairA, validPairB)}
                className={`w-full inline-flex items-center justify-center gap-1.5 h-7 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                  isPairBroken
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                    : 'bg-rose-500/15 border-rose-400/50 text-rose-200 hover:bg-rose-500/25'
                }`}
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>{isPairBroken ? '恢复链路（当前：模拟断链）' : '仅输出链路参数 | 点击模拟断链'}</span>
              </button>
            </div>

            {/* Dual Y-Axis Asymmetric Uplink/Downlink & RTT Curve */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-medium text-slate-200">未来 95 分钟上下行与 RTT 曲线</span>
                <span className="text-[10px] font-mono">
                  <span className="text-emerald-400">上行</span>
                  <span className="text-slate-600 mx-1">/</span>
                  <span className="text-cyan-300">下行</span>
                  <span className="text-slate-600 mx-1">/</span>
                  <span className="text-amber-300">RTT</span>
                </span>
              </div>
              <div className="h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pairAnalysis.curve} margin={{ top: 4, right: 2, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#17243A" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="timeLabel" tick={{ fill: '#64748B', fontSize: 9 }} axisLine={false} tickLine={false} interval={30} />
                    <YAxis
                      yAxisId="left"
                      domain={[0, rateAxisMax]}
                      tick={{ fill: '#22D3EE', fontSize: 9 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, rttAxisMax]}
                      width={28}
                      tick={{ fill: '#F59E0B', fontSize: 9 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B111C',
                        borderColor: '#243652',
                        fontSize: '11px',
                        borderRadius: '4px',
                      }}
                      formatter={(val: unknown, name: unknown) => {
                        if (val === null || val === undefined) return ['断开', String(name)];
                        return [String(val), String(name)];
                      }}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="uplinkMbps"
                      name="上行 (Mbps)"
                      stroke="#34D399"
                      strokeWidth={1.5}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="downlinkMbps"
                      name="下行 (Mbps)"
                      stroke="#22D3EE"
                      strokeWidth={1.8}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="rttMs"
                      name="RTT (ms)"
                      stroke="#F59E0B"
                      strokeWidth={1.6}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                {rainAttenuation
                  ? '已开启降雨/遮挡衰减（速率×0.6，丢包+2.5%）。'
                  : '左轴速率 Mbps（上行绿/下行青），右轴 RTT 时延 ms（琥珀）。'}
              </p>
            </div>

            {/* Future Visible Windows Detail List */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-200">可见窗口明细（未来 95 分钟）</span>
                <span className="font-mono text-slate-400">{pairAnalysis.windows.length} 段</span>
              </div>
              {pairAnalysis.windows.length === 0 ? (
                <div className="text-[11px] text-slate-500 py-2 text-center">
                  未来 95 分钟内无可见窗口（或处于模拟断链状态）
                </div>
              ) : (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {pairAnalysis.windows.map((win, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-[10px] px-2 py-1.5 rounded bg-[#080D16] border border-[#19263B] font-mono tabular-nums"
                    >
                      <span className="text-slate-100">
                        {win.startLabel.slice(0, 5)}–{win.endLabel.slice(0, 5)}
                      </span>
                      <span className="text-emerald-400">{win.peakElevationDeg.toFixed(0)}°</span>
                      <span className="text-cyan-300">
                        {win.peakUplinkMbps}/{win.peakDownlinkMbps}
                      </span>
                      <span className="text-amber-300">{win.minRttMs}ms</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 3: SATELLITE <-> RESOURCE BINDING */}
        {activeTab === 'binding' && (
          <>
            {/* Physical Board Bindings */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-amber-200">物理板卡绑定（{physicalSats.length} 块）</span>
                <span className="text-[10px] text-slate-400">天数 MR-100 / 登临 GS30</span>
              </div>
              <div className="space-y-1.5">
                {physicalSats.map((sat) => (
                  <div
                    key={sat.id}
                    onClick={() => onSelectNode(sat.id)}
                    className="p-2 rounded bg-[#080D16] border border-[#2A261B] hover:border-amber-400/50 transition-colors cursor-pointer text-[11px]"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-slate-100 font-semibold">{sat.id}</span>
                      <span className="text-amber-300">{sat.physicalBinding?.vendorLabel}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {sat.physicalBinding?.internalIp} · {sat.physicalBinding?.slotInfo}
                    </div>
                    <div className="text-[10px] text-slate-300/90 mt-0.5 truncate">
                      服务：{sat.physicalBinding?.deployedService}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Upgrade Software -> VM */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-2">
              <div className="text-xs font-semibold text-slate-100">纯软件节点一键绑定 VM</div>
              <div className="flex gap-1.5">
                <select
                  value={activeUpgradeId}
                  onChange={(e) => setUpgradeCandidateId(e.target.value)}
                  className="flex-1 h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-[11px] font-mono text-slate-100"
                >
                  {softwareSats.slice(0, 30).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id} (P{s.plane} · 纯软件)
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => activeUpgradeId && onBindSoftwareToVm(activeUpgradeId)}
                  disabled={!activeUpgradeId || vmSats.length >= 40}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-[11px] text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>绑定 VM</span>
                </button>
              </div>
            </div>

            {/* VM Bindings Table */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-cyan-200">虚拟机绑定（{vmSats.length} 颗）</span>
                <span className="text-[10px] text-slate-400">范围 4~40</span>
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                {vmSats.map((sat) => (
                  <div
                    key={sat.id}
                    className="p-2 rounded bg-[#080D16] border border-[#19283D] text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => onSelectNode(sat.id)}
                        className="font-mono text-cyan-300 font-medium hover:underline cursor-pointer"
                      >
                        {sat.id}
                      </button>
                      <button
                        onClick={() => onUnbindVmSat(sat.id)}
                        disabled={vmSats.length <= 4}
                        className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                        title="解绑释放为纯软件仿真节点"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>解绑</span>
                      </button>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {sat.vmBinding?.hostName} / {sat.vmBinding?.instanceName} · {sat.vmBinding?.internalIp}
                    </div>
                    <div className="text-[10px] text-slate-300 truncate">
                      {sat.vmBinding?.deployedService}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* TAB 4: NODE DETAIL & LOAD */}
        {activeTab === 'detail' && (
          <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-3 space-y-3">
            {detailGround ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-100">{detailGround.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {detailGround.kind === 'datacenter'
                        ? `${detailGround.serverCount} 台服务器 · ${detailGround.npuCards}×昇腾 NPU`
                        : '星地馈电信关站'}
                    </div>
                  </div>
                  <span className="text-[11px] text-emerald-400 shrink-0">在线</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">{detailGround.roleDesc}</p>
                {detailGround.kind === 'datacenter' && (
                  <div className="px-2.5 py-1.5 rounded bg-violet-500/10 border border-violet-400/35 text-[10.5px] text-violet-200 leading-snug">
                    链路语义：地面网络中转直达（不经卫星，作地面对照/兜底算力）
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">地理坐标</div>
                    <div className="font-mono text-slate-100 mt-0.5">
                      {detailGround.lat.toFixed(1)}°N, {detailGround.lon.toFixed(1)}°E
                    </div>
                  </div>
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">算力 / 显存利用率</div>
                    <div className="font-mono text-cyan-300 mt-0.5">
                      {detailGround.computeUtil}% / {detailGround.memoryUtil}%
                    </div>
                  </div>
                </div>
              </>
            ) : detailSat ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-mono font-semibold text-slate-100">{detailSat.id}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      轨道面 P{detailSat.plane} · 槽位 {detailSat.slot}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      detailSat.tier === 'physical'
                        ? 'text-amber-300'
                        : detailSat.tier === 'vm'
                          ? 'text-cyan-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {detailSat.tier === 'physical'
                      ? detailSat.physicalBinding?.vendorLabel
                      : detailSat.tier === 'vm'
                        ? '虚拟机 VM'
                        : '纯软件仿真'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">星下点经纬度</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                      {detailSat.lat.toFixed(1)}°, {detailSat.lon.toFixed(1)}°
                    </div>
                  </div>
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">轨道高度</div>
                    <div className="font-mono tabular-nums text-slate-100 mt-0.5">
                      {detailSat.altKm} km
                    </div>
                  </div>
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">最佳信关站仰角</div>
                    <div className="font-mono tabular-nums text-cyan-300 mt-0.5">
                      {detailSat.bestGroundElevDeg}° ({detailSat.bestGroundDistKm}km)
                    </div>
                  </div>
                  <div className="bg-[#070B12] border border-[#18253A] rounded p-2">
                    <div className="text-[10px] text-slate-500">当前可见地面节点</div>
                    <div className="font-mono text-slate-200 mt-0.5 truncate">
                      {detailSat.visibleToGroundIds.length > 0
                        ? detailSat.visibleToGroundIds.join(', ')
                        : '无'}
                    </div>
                  </div>
                </div>

                {detailSat.tier === 'software' ? (
                  <div className="space-y-2 pt-1">
                    <p className="text-[11px] text-slate-400 bg-[#080D16] border border-[#19263B] rounded p-2 leading-relaxed">
                      该节点为纯软件仿真节点，仅维护位置、可见窗口、传输速率与时延数据，不执行实际计算任务。
                    </p>
                    <button
                      onClick={() => onBindSoftwareToVm(detailSat.id)}
                      disabled={vmSats.length >= 40}
                      className="w-full h-8 rounded bg-cyan-500/15 border border-cyan-400/50 text-xs text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40 cursor-pointer"
                    >
                      绑定空闲 VM 并升级为虚拟机节点
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 text-center pt-1">
                    <div className="bg-[#070B12] border border-[#18253A] rounded py-2">
                      <div className="text-[10px] text-slate-500">算力负载</div>
                      <div className="font-mono text-cyan-300 font-semibold">{detailSat.computeUtil}%</div>
                    </div>
                    <div className="bg-[#070B12] border border-[#18253A] rounded py-2">
                      <div className="text-[10px] text-slate-500">温度</div>
                      <div className="font-mono text-slate-100 font-semibold">{detailSat.tempC}°C</div>
                    </div>
                    <div className="bg-[#070B12] border border-[#18253A] rounded py-2">
                      <div className="text-[10px] text-slate-500">任务队列</div>
                      <div className="font-mono text-amber-300 font-semibold">{detailSat.queueDepth}</div>
                    </div>
                  </div>
                )}
              </>
            ) : detailTerm ? (
              <>
                <div className="text-sm font-semibold text-slate-100">{detailTerm.name}</div>
                <div className="text-[11px] text-slate-400">{detailTerm.hardwareLabel}</div>
                <div className="text-xs font-mono text-slate-300">
                  坐标：{detailTerm.lat.toFixed(1)}°N, {detailTerm.lon.toFixed(1)}°E
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 text-center py-6">请在地图上点击任意节点查看详情</div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
