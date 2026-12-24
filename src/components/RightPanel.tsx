import React, { useMemo, useState } from 'react';
import {
  Send,
  Camera,
  Link2,
  Server,
  Cpu,
  ArrowRightLeft,
  Unplug,
  Plus,
  Trash2,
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
  AerialCaptureCard,
  GroundNode,
  GroundNodeId,
  PcWindowMode,
  PhoneSurvivalPreset,
  SatelliteBase,
  StationFilterMode,
  StationSatSummary,
  SubmitMode,
  TerminalId,
} from '../types/sim';
import { AERIAL_PRESETS, PHONE_SURVIVAL_PRESETS, TERMINAL_META } from '../data/geoAndConfig';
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
  onSubmitTask: (params: {
    terminalId: TerminalId;
    title: string;
    submitMode: SubmitMode;
    manualTargetId: string;
    localFirst: boolean;
    aerialCard?: AerialCaptureCard;
    pcWindowMode?: PcWindowMode;
    phonePreset?: PhoneSurvivalPreset;
  }) => void;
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
}

const AerialThumbnail: React.FC<{ sceneType: AerialCaptureCard['sceneType'] }> = ({ sceneType }) => {
  return (
    <svg viewBox="0 0 120 72" className="w-24 h-14 rounded border border-[#243959] shrink-0 bg-[#081A2B]">
      <rect width="120" height="72" fill="#071B2E" />
      {/* Subtle ocean swell contours */}
      <path d="M0 24 Q30 19 60 24 T120 22" fill="none" stroke="#123A5C" strokeWidth="1" />
      <path d="M0 40 Q35 34 70 40 T120 38" fill="none" stroke="#134066" strokeWidth="1.2" />
      <path d="M0 56 Q28 50 56 56 T120 53" fill="none" stroke="#0F3352" strokeWidth="1" />
      {sceneType === 'capsize' && (
        <>
          <path d="M44 43 L62 31 L77 37 L69 47 Z" fill="#CBD5E1" opacity="0.85" />
          <path d="M48 42 L68 38 L73 43 Z" fill="#F97316" opacity="0.9" />
          <ellipse cx="60" cy="40" rx="22" ry="11" fill="none" stroke="#38BDF8" strokeWidth="0.6" strokeDasharray="3 2" opacity="0.6" />
          <rect x="40" y="27" width="42" height="24" fill="none" stroke="#F59E0B" strokeWidth="1.1" />
          <text x="41" y="24" fill="#FCD34D" fontSize="5.5" fontFamily="monospace">
            VESSEL? 0.91
          </text>
        </>
      )}
      {sceneType === 'liferaft' && (
        <>
          <circle cx="51" cy="36" r="4.5" fill="#F97316" stroke="#FED7AA" strokeWidth="0.8" />
          <circle cx="67" cy="42" r="3.8" fill="#F97316" stroke="#FED7AA" strokeWidth="0.8" />
          <circle cx="59" cy="47" r="2.2" fill="#FB923C" />
          <rect x="42" y="28" width="34" height="26" fill="none" stroke="#F59E0B" strokeWidth="1.1" strokeDasharray="2 2" />
          <text x="42" y="25" fill="#FCD34D" fontSize="5.5" fontFamily="monospace">
            RAFT×2 0.88
          </text>
        </>
      )}
      {sceneType === 'debris' && (
        <>
          <path d="M18 46 Q46 31 86 35 Q102 38 106 44 Q78 52 44 50 Z" fill="#1E293B" opacity="0.72" />
          <rect x="50" y="34" width="8" height="3" transform="rotate(-18 50 34)" fill="#F59E0B" />
          <rect x="68" y="40" width="6" height="2.6" transform="rotate(14 68 40)" fill="#E2E8F0" />
          <rect x="44" y="28" width="38" height="22" fill="none" stroke="#F59E0B" strokeWidth="1.1" />
          <text x="44" y="25" fill="#FCD34D" fontSize="5.5" fontFamily="monospace">
            DEBRIS 0.84
          </text>
        </>
      )}
      <line x1="4" y1="6" x2="14" y2="6" stroke="#22D3EE" strokeWidth="0.9" />
      <line x1="4" y1="6" x2="4" y2="14" stroke="#22D3EE" strokeWidth="0.9" />
      <text x="6" y="66" fill="#7DD3FC" fontSize="5.8" fontFamily="monospace">
        SAR-EO/IR
      </text>
    </svg>
  );
};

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
  onSubmitTask,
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
}) => {
  // Tab 1 state
  const [terminalId, setTerminalId] = useState<TerminalId>('term-uav');
  const [submitMode, setSubmitMode] = useState<SubmitMode>('auto');
  const [manualTargetId, setManualTargetId] = useState<string>('dc-bj');
  const [localFirst, setLocalFirst] = useState(true);
  const [pcWindowMode, setPcWindowMode] = useState<PcWindowMode>('collab');
  const [phonePresetIdx, setPhonePresetIdx] = useState(0);
  const [aerialIdx, setAerialIdx] = useState(0);
  const [aerialCard, setAerialCard] = useState<AerialCaptureCard>(() => ({
    ...AERIAL_PRESETS[0],
    id: `IMG-INIT`,
    capturedAtLabel: formatSimClock(simTimeSec),
  }));
  const activePhonePreset = PHONE_SURVIVAL_PRESETS[phonePresetIdx] ?? PHONE_SURVIVAL_PRESETS[0];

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

  const pairAnalysis = useMemo(() => {
    return analyzePairWindows(
      validPairA,
      validPairB,
      satMap,
      groundMap,
      simTimeSec,
      faultedPairKeys
    );
    // Recompute smoothly every ~5s step or when selection/fault changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validPairA, validPairB, Math.floor(simTimeSec / 5), faultedPairKeys, physicalSats.length, vmSats.length]);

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

  const handleCaptureAerial = () => {
    const nextIdx = (aerialIdx + 1) % AERIAL_PRESETS.length;
    setAerialIdx(nextIdx);
    const preset = AERIAL_PRESETS[nextIdx];
    setAerialCard({
      ...preset,
      id: `IMG-${Math.floor(simTimeSec)}-${nextIdx + 1}`,
      capturedAtLabel: formatSimClock(simTimeSec),
    });
  };

  const handleSubmit = () => {
    const title =
      terminalId === 'term-uav'
        ? aerialCard.title
        : terminalId === 'term-pc'
          ? pcWindowMode === 'offline'
            ? '卫星切片缓存离线复核与漂移推演'
            : '跨星切片拉取与联合漂移推演'
          : activePhonePreset.title;
    onSubmitTask({
      terminalId,
      title,
      submitMode,
      manualTargetId,
      localFirst,
      aerialCard: terminalId === 'term-uav' ? aerialCard : undefined,
      pcWindowMode: terminalId === 'term-pc' ? pcWindowMode : undefined,
      phonePreset: terminalId === 'term-phone' ? activePhonePreset : undefined,
    });
  };

  return (
    <aside className="flex flex-col h-full bg-[#0B111C] border-l border-[#1E2C44] min-h-0">
      {/* 4 Tabs Header */}
      <div className="grid grid-cols-4 border-b border-[#1E2C44] bg-[#080D16] shrink-0">
        {(
          [
            { id: 'launch', label: '任务发起', icon: Send },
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
        {/* TAB 1: TERMINAL TASK LAUNCH */}
        {activeTab === 'launch' && (
          <>
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">无地面网络应急救援终端</span>
                <span className="text-[10px] text-amber-300 font-mono">SAR / OFF-GRID</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'term-uav', label: '搜救无人机' },
                    { id: 'term-pc', label: '搜救指挥船' },
                    { id: 'term-phone', label: '求救手机' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setTerminalId(item.id)}
                    className={`h-8 rounded text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                      terminalId === item.id
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 font-medium'
                        : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] text-slate-400">
                端侧配置：{TERMINAL_META[terminalId].hardwareLabel}
              </div>

              {/* Drone Maritime SAR Capture Card */}
              {terminalId === 'term-uav' && (
                <div className="rounded bg-[#080D16] border border-[#1E2E47] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-emerald-300">公海遇难船只搜寻抓拍</span>
                    <button
                      onClick={handleCaptureAerial}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded bg-emerald-500/15 border border-emerald-400/40 text-[10.5px] text-emerald-200 hover:bg-emerald-500/25 cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-3 h-3" />
                      <span>拍摄新图像</span>
                    </button>
                  </div>
                  <div className="flex gap-2.5">
                    <AerialThumbnail sceneType={aerialCard.sceneType} />
                    <div className="min-w-0 text-[10.5px] space-y-0.5">
                      <div className="text-slate-100 font-medium truncate">{aerialCard.title}</div>
                      <div className="text-slate-400 truncate">{aerialCard.location}</div>
                      <div className="text-slate-500 font-mono truncate">
                        {aerialCard.sizeMb} MB · {aerialCard.flightInfo}
                      </div>
                    </div>
                  </div>
                  <div className="text-[10.5px] text-slate-300">
                    识别目标：{aerialCard.targetSummary}
                  </div>
                  <div className="text-[10px] text-amber-300/90 leading-snug">
                    策略：公海无地面网络 → 上传过境星载节点就近推理 → 仅回传告警坐标与 38KB 目标切片。
                  </div>
                </div>
              )}

              {/* Command Ship PC Card */}
              {terminalId === 'term-pc' && (
                <div className="rounded bg-[#080D16] border border-[#1E2E47] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-cyan-300">卫星切片复核与漂移推演</span>
                    <span className="text-[10px] font-mono text-slate-500">南海海区</span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      onClick={() => setPcWindowMode('collab')}
                      className={`h-7 px-2 rounded text-[10.5px] border text-left transition-colors cursor-pointer ${
                        pcWindowMode === 'collab'
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 font-medium'
                          : 'bg-[#0B111C] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      随过境窗口星地协同（拉取卫星切片与跨星态势）
                    </button>
                    <button
                      onClick={() => setPcWindowMode('offline')}
                      className={`h-7 px-2 rounded text-[10.5px] border text-left transition-colors cursor-pointer ${
                        pcWindowMode === 'offline'
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100 font-medium'
                          : 'bg-[#0B111C] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      断链窗口 · 缓存离线续算（本地 NVIDIA GPU）
                    </button>
                  </div>
                  <p className="text-[10.5px] text-slate-300 leading-relaxed">
                    {pcWindowMode === 'collab'
                      ? '当前海上无地面宽带，趁卫星过境窗口拉取星载目标切片与跨星态势，协同地面昇腾/星载节点联合推演漂移航迹。'
                      : '当前无可见卫星窗口，直接调度船载 NVIDIA RTX 4080 对上一窗口缓存的 12 帧切片做离线复核与未来 6h 漂移路径推演。'}
                  </p>
                </div>
              )}

              {/* Off-grid Phone Survival Rescue Card */}
              {terminalId === 'term-phone' && (
                <div className="rounded bg-[#080D16] border border-[#1E2E47] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-amber-300">野外无信号生存求助</span>
                    <span className="text-[10px] font-mono text-slate-500">窄带直连</span>
                  </div>
                  <div className="space-y-1">
                    {PHONE_SURVIVAL_PRESETS.map((preset, idx) => (
                      <button
                        key={preset.id}
                        onClick={() => setPhonePresetIdx(idx)}
                        className={`w-full text-left px-2 py-1.5 rounded border transition-colors cursor-pointer ${
                          phonePresetIdx === idx
                            ? 'bg-amber-500/15 border-amber-400/55 text-amber-100'
                            : 'bg-[#0B111C] border-[#1C2A40] text-slate-300 hover:border-[#2C4264]'
                        }`}
                      >
                        <div className="text-[10.5px] font-medium leading-tight">{preset.title}</div>
                        <div className="text-[9.5px] text-slate-400 font-mono mt-0.5 truncate">
                          {preset.inputMode} · {preset.rawSizeLabel} → {preset.payloadKb} KB
                        </div>
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-300 leading-snug border-t border-[#18253A] pt-1.5">
                    <div>位置：{activePhonePreset.location}</div>
                    <div className="text-slate-400 mt-0.5">{activePhonePreset.promptSnippet}</div>
                  </div>
                  <label className="flex items-center gap-2 px-2 py-1.5 rounded bg-[#0B111C] border border-[#1E2E47] text-[10.5px] text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localFirst}
                      onChange={(e) => setLocalFirst(e.target.checked)}
                      className="accent-cyan-400 cursor-pointer"
                    />
                    <span>端侧轻量推理先筛图/压缩/转写省窄带</span>
                  </label>
                </div>
              )}
            </div>

            {/* Target Mode */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-3 space-y-2.5">
              <div className="text-xs font-semibold text-slate-100">提交与调度方式</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={() => setSubmitMode('auto')}
                  className={`h-8 rounded text-xs border cursor-pointer transition-colors ${
                    submitMode === 'auto'
                      ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 font-medium'
                      : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  基座智能调度
                </button>
                <button
                  onClick={() => setSubmitMode('manual')}
                  className={`h-8 rounded text-xs border cursor-pointer transition-colors ${
                    submitMode === 'manual'
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-100 font-medium'
                      : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  指定目标节点
                </button>
              </div>

              {submitMode === 'auto' ? (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {terminalId === 'term-uav'
                    ? '公海断网优先命中过境星载节点（MR-100 / GS30 / VM）就近推理，仅回传告警坐标与目标切片。'
                    : terminalId === 'term-pc'
                      ? pcWindowMode === 'offline'
                        ? '断链窗口直接调用船载 NVIDIA GPU 对缓存切片执行离线复核与漂移推演。'
                        : '过境窗口协同星载节点与北京昇腾集群，融合跨星切片与漂移态势。'
                      : '端侧先压缩筛图与转写省窄带，再经直连卫星链路发送至地面昇腾大模型返回生存指导。'}
                </p>
              ) : (
                <label className="block text-[11px] text-slate-400">
                  指定目标算力节点
                  <select
                    value={manualTargetId}
                    onChange={(e) => setManualTargetId(e.target.value)}
                    className="mt-1 w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="dc-bj">
                      北京地面中心（{groundNodes[0]?.npuCards ?? 4}×昇腾 NPU）
                    </option>
                    <optgroup label="星载物理板卡节点">
                      {physicalSats.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id} · {s.physicalBinding?.vendorLabel}{' '}
                          {s.visibleToGroundIds.length > 0 ? '[可见]' : '[窗外]'}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="虚拟机卫星节点">
                      {vmSats.slice(0, 16).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.id} · VM {s.visibleToGroundIds.length > 0 ? '[可见]' : '[窗外]'}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="端侧本地推理">
                      <option value="term-pc">搜救指挥船本地（NVIDIA GPU 离线续算）</option>
                      <option value="term-phone">野外求救手机端侧（离线应急指引）</option>
                    </optgroup>
                  </select>
                </label>
              )}

              <button
                onClick={handleSubmit}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded bg-cyan-500/20 border border-cyan-400/60 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>提交任务并运行协同仿真</span>
              </button>
            </div>
          </>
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

              {/* Current Metrics: slant range + elevation together! */}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">斜距 / 仰角</div>
                  <div className="text-[10.5px] font-mono tabular-nums text-slate-100 mt-0.5 whitespace-nowrap">
                    {pairAnalysis.current.distanceKm}km / {pairAnalysis.current.elevationDeg.toFixed(1)}°
                  </div>
                </div>
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">传输速率</div>
                  <div className="text-[11px] font-mono tabular-nums text-cyan-300 mt-0.5">
                    {pairAnalysis.current.rateMbps} Mbps
                  </div>
                </div>
                <div className="bg-[#070B12] border border-[#18253A] rounded py-1.5 px-1">
                  <div className="text-[10px] text-slate-500">传输时延</div>
                  <div className="text-[11px] font-mono tabular-nums text-amber-300 mt-0.5">
                    {pairAnalysis.current.inWindow ? `${pairAnalysis.current.latencyMs} ms` : '断开'}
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

            {/* Dual Y-Axis Rate & Latency Curve */}
            <div className="border border-[#1E2C44] rounded bg-[#0F1726] p-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-medium text-slate-200">未来 95 分钟速率与时延曲线</span>
                <span className="text-[10px] font-mono">
                  <span className="text-cyan-300">左:Mbps</span>
                  <span className="text-slate-600 mx-1">/</span>
                  <span className="text-amber-300">右:ms</span>
                </span>
              </div>
              <div className="h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pairAnalysis.curve} margin={{ top: 4, right: 2, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#17243A" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="timeLabel" tick={{ fill: '#64748B', fontSize: 9 }} axisLine={false} tickLine={false} interval={30} />
                    <YAxis
                      yAxisId="left"
                      domain={[0, 960]}
                      tick={{ fill: '#22D3EE', fontSize: 9 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 16]}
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
                      dataKey="rateMbps"
                      name="速率 (Mbps)"
                      stroke="#22D3EE"
                      strokeWidth={1.8}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="latencyMs"
                      name="时延 (ms)"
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
                默认按可见/邻接关系筛选计算，避免 180 星全量约 1.6 万对冗余计算。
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
                      <span className="text-slate-400">{Math.max(1, Math.round(win.durationSec / 60))}分</span>
                      <span className="text-emerald-400">最大{win.peakElevationDeg.toFixed(1)}°</span>
                      <span className="text-cyan-300">{win.peakRateMbps}Mbps</span>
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
