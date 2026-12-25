import React, { useEffect, useMemo, useState } from 'react';
import {
  Radar,
  Sliders,
  Sparkles,
  Rocket,
  Upload,
  CheckCircle2,
  MapPin,
  FileJson,
  Clock,
  X,
  Download,
  AlertTriangle,
  Boxes,
  ArrowRight,
  PlayCircle,
  Radio,
} from 'lucide-react';
import {
  ClientTransferRecord,
  DeployedServiceRecord,
  GroundNode,
  ResourceCandidate,
  SatelliteBase,
  SatelliteServiceDef,
  SchedulerRequest,
  ServiceDeployPhase,
  SmartPolicyId,
} from '../types/sim';
import { LINK_PROFILES } from '../data/geoAndConfig';
import {
  computeUploadTimeSec,
  formatSimClock,
  queryAreaAvailableResources,
} from '../engine/constellation';

interface ResourceSchedulerViewProps {
  services: SatelliteServiceDef[];
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  simTimeSec: number;
  faultedPairKeys: Set<string>;
  deployedNodeServices: Map<string, Set<string>>;
  serviceStatusMap: Map<string, ServiceDeployPhase>;
  deployedServices: DeployedServiceRecord[];
  transfers: ClientTransferRecord[];
  activeRequest: SchedulerRequest | null;
  preselectedServiceId?: string | null;
  rainAttenuation: boolean;
  onToggleRainAttenuation: () => void;
  onSubmitRequestQuery: (req: SchedulerRequest) => void;
  onPrestageService: (params: {
    candidate: ResourceCandidate;
    service: SatelliteServiceDef;
    dispatchType: 'manual' | 'smart';
  }) => void;
  onCallReadyService: (params: {
    candidate: ResourceCandidate;
    service: SatelliteServiceDef;
    dispatchType: 'manual' | 'smart';
  }) => void;
  onSendClientData: (serviceInstance: DeployedServiceRecord) => void;
  onLocateInSim: (nodeId: string, jumpToSec?: number) => void;
  onJumpToSimTime: (targetSimSec: number) => void;
  onOpenServicesCatalog: () => void;
}

const PHASE_LABEL: Record<ServiceDeployPhase, string> = {
  unprepared: '未部署',
  waiting_gw_window: '等待信关站可见窗口',
  prestaging_via_gw: '经信关站预置镜像',
  starting_container: '星上拉起服务容器',
  health_checking: '星上健康检查',
  ready: '已就绪 · 可直接调用',
};

const SMART_POLICIES: Array<{ id: SmartPolicyId; label: string }> = [
  { id: 'balanced', label: '综合均衡（优先就绪）' },
  { id: 'latency', label: '最低 RTT 时延优先' },
  { id: 'onboard_first', label: '星上就近优先' },
  { id: 'reuse_service', label: '复用已 ready 实例' },
];

const CLIENT_TYPE_OPTIONS: Array<{
  id: SchedulerRequest['clientType'];
  label: string;
}> = [
  { id: 'uav', label: '无人机 (30/80 Mbps)' },
  { id: 'pc', label: 'PC 终端 (40/200 Mbps)' },
  { id: 'mobile', label: '移动终端 (2/5 Mbps)' },
  { id: 'custom', label: '自定义 (30/80 Mbps)' },
];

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

export const ResourceSchedulerView: React.FC<ResourceSchedulerViewProps> = ({
  services,
  sats,
  groundNodes,
  simTimeSec,
  faultedPairKeys,
  deployedNodeServices,
  serviceStatusMap,
  deployedServices,
  transfers,
  activeRequest,
  preselectedServiceId,
  rainAttenuation,
  onToggleRainAttenuation,
  onSubmitRequestQuery,
  onPrestageService,
  onCallReadyService,
  onSendClientData,
  onLocateInSim,
  onJumpToSimTime,
  onOpenServicesCatalog,
}) => {
  const enabledServices = useMemo(() => services.filter((s) => s.enabled), [services]);

  const [clientId, setClientId] = useState<string>(activeRequest?.clientId ?? 'UAV-01');
  const [clientType, setClientType] = useState<SchedulerRequest['clientType']>(
    activeRequest?.clientType ?? 'uav'
  );
  const [draftLat, setDraftLat] = useState<string>(
    activeRequest ? String(activeRequest.lat) : '30.0'
  );
  const [draftLon, setDraftLon] = useState<string>(
    activeRequest ? String(activeRequest.lon) : '120.0'
  );
  const [draftServiceId, setDraftServiceId] = useState<string>(
    preselectedServiceId || activeRequest?.serviceId || enabledServices[0]?.id || ''
  );
  const [draftFrameSizeMb, setDraftFrameSizeMb] = useState<string>(() => {
    const svc =
      services.find((s) => s.id === (preselectedServiceId || activeRequest?.serviceId)) ??
      enabledServices[0];
    return String(activeRequest?.frameSizeMb ?? svc?.typicalSizeMb ?? 6.0);
  });
  const [draftStartMin, setDraftStartMin] = useState<string>(() =>
    String(Math.floor((activeRequest?.startSec ?? simTimeSec) / 60))
  );
  const [draftEndMin, setDraftEndMin] = useState<string>(() =>
    String(Math.floor((activeRequest?.endSec ?? simTimeSec + 1200) / 60))
  );
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (preselectedServiceId && services.some((s) => s.id === preselectedServiceId)) {
      setDraftServiceId(preselectedServiceId);
      const svc = services.find((s) => s.id === preselectedServiceId);
      if (svc) setDraftFrameSizeMb(String(svc.typicalSizeMb));
    }
  }, [preselectedServiceId, services]);

  useEffect(() => {
    if (!activeRequest) return;
    setClientId(activeRequest.clientId);
    setClientType(activeRequest.clientType);
    setDraftLat(String(activeRequest.lat));
    setDraftLon(String(activeRequest.lon));
    setDraftServiceId(activeRequest.serviceId);
    setDraftFrameSizeMb(String(activeRequest.frameSizeMb));
    setDraftStartMin(String(Math.floor(activeRequest.startSec / 60)));
    setDraftEndMin(String(Math.floor(activeRequest.endSec / 60)));
  }, [activeRequest]);

  const [dispatchTab, setDispatchTab] = useState<'manual' | 'smart'>('manual');
  const [smartPolicy, setSmartPolicy] = useState<SmartPolicyId>('balanced');
  const [compliantOnly, setCompliantOnly] = useState<boolean>(true);
  const [showSoftwareSats, setShowSoftwareSats] = useState<boolean>(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(null);
  const [showJsonModal, setShowJsonModal] = useState<boolean>(false);

  const selectedDraftService =
    enabledServices.find((s) => s.id === draftServiceId) ?? enabledServices[0] ?? null;

  const activeService = useMemo(() => {
    if (!activeRequest) return null;
    return services.find((s) => s.id === activeRequest.serviceId) ?? null;
  }, [activeRequest, services]);

  const allCandidates = useMemo(() => {
    if (!activeRequest || !activeService) return [];
    return queryAreaAvailableResources({
      request: activeRequest,
      service: activeService,
      sats,
      groundNodes,
      simSec: simTimeSec,
      faultedPairKeys,
      deployedNodeServices,
      serviceStatusMap,
      rainAttenuation,
      policy: smartPolicy,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeRequest,
    activeService,
    Math.floor(simTimeSec / 5),
    faultedPairKeys,
    deployedNodeServices,
    serviceStatusMap,
    rainAttenuation,
    smartPolicy,
    sats.length,
    groundNodes,
  ]);

  const visibleCandidates = useMemo(() => {
    return allCandidates.filter((c) => {
      if (!showSoftwareSats && c.nodeKind === 'software') return false;
      if (compliantOnly && !c.meetsHardwareReq) return false;
      return true;
    });
  }, [allCandidates, showSoftwareSats, compliantOnly]);

  const topSmartCandidate = useMemo(() => {
    return allCandidates.find((c) => c.deployable && c.meetsHardwareReq) ?? null;
  }, [allCandidates]);

  const pickedCandidate = useMemo(() => {
    if (dispatchTab === 'smart') return topSmartCandidate;
    if (selectedNodeId) {
      const found = visibleCandidates.find((c) => c.nodeId === selectedNodeId);
      if (found) return found;
    }
    return visibleCandidates.find((c) => c.deployable && c.meetsHardwareReq) ?? null;
  }, [dispatchTab, topSmartCandidate, selectedNodeId, visibleCandidates]);

  const activeInstance = useMemo(() => {
    if (selectedInstanceId) {
      const found = deployedServices.find((s) => s.id === selectedInstanceId);
      if (found) return found;
    }
    return deployedServices[0] ?? null;
  }, [deployedServices, selectedInstanceId]);

  const handleSetWindowFromNow = (durationMin: number) => {
    const startM = Math.floor(simTimeSec / 60);
    setDraftStartMin(String(startM));
    setDraftEndMin(String(startM + durationMin));
  };

  const handleServiceSelectChange = (nextId: string) => {
    setDraftServiceId(nextId);
    const svc = services.find((s) => s.id === nextId);
    if (svc) setDraftFrameSizeMb(String(svc.typicalSizeMb));
  };

  const handleQuerySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!selectedDraftService) {
      setFormError('当前无可用服务，请先在「卫星服务」模块启用或注册服务。');
      return;
    }
    const lat = Number(draftLat);
    const lon = Number(draftLon);
    const startMin = Number(draftStartMin);
    const endMin = Number(draftEndMin);
    const frameMb = Number(draftFrameSizeMb);

    if (Number.isNaN(lat) || lat < -90 || lat > 90) {
      setFormError('纬度范围需在 -90° ~ 90° 之间');
      return;
    }
    if (Number.isNaN(lon) || lon < -180 || lon > 180) {
      setFormError('经度范围需在 -180° ~ 180° 之间');
      return;
    }
    if (Number.isNaN(startMin) || Number.isNaN(endMin) || startMin < 0 || endMin <= startMin) {
      setFormError('请填写有效的时间段（结束分钟需大于开始分钟）');
      return;
    }
    const startSec = Math.round(startMin * 60);
    const endSec = Math.round(endMin * 60);

    const req: SchedulerRequest = {
      id: `REQ-${String(Math.floor(simTimeSec % 10000)).padStart(4, '0')}-${Math.floor(Math.random() * 90 + 10)}`,
      clientId: clientId.trim() || 'CLIENT-01',
      clientType,
      lat: Number(lat.toFixed(2)),
      lon: Number(lon.toFixed(2)),
      serviceId: selectedDraftService.id,
      serviceName: selectedDraftService.name,
      startSec,
      endSec,
      startLabel: formatSimClock(startSec),
      endLabel: formatSimClock(endSec),
      frameSizeMb: Math.max(0.05, Number.isNaN(frameMb) ? selectedDraftService.typicalSizeMb : frameMb),
      requestedAtSimSec: simTimeSec,
      requestedAtLabel: formatSimClock(simTimeSec),
    };
    setSelectedNodeId(null);
    onSubmitRequestQuery(req);
  };

  const isInstanceInWindow = useMemo(() => {
    if (!activeInstance) return false;
    return (
      activeInstance.linkMode === 'ground_relay' ||
      (simTimeSec >= activeInstance.windowStartSec && simTimeSec <= activeInstance.windowEndSec)
    );
  }, [activeInstance, simTimeSec]);

  const jsonPayload = useMemo(() => {
    if (!activeRequest || !activeService) return null;
    return {
      interface: 'SIM_180.QueryAreaTimeWindowResources',
      rainAttenuation,
      request: {
        requestId: activeRequest.id,
        clientId: activeRequest.clientId,
        clientType: activeRequest.clientType,
        coordinate: { lat: activeRequest.lat, lon: activeRequest.lon },
        service: {
          id: activeService.id,
          code: activeService.code,
          name: activeService.name,
          minMemoryGb: activeService.minMemoryGb,
          supportedNodeKinds: activeService.supportedNodeKinds,
        },
        timeWindow: {
          startSec: activeRequest.startSec,
          endSec: activeRequest.endSec,
          startLabel: `T+${activeRequest.startLabel}`,
          endLabel: `T+${activeRequest.endLabel}`,
        },
        frameSizeMb: activeRequest.frameSizeMb,
      },
      simulationTime: `T+${formatSimClock(simTimeSec)}`,
      totalCandidates: allCandidates.length,
      readyCandidates: allCandidates.filter((c) => c.meetsHardwareReq && c.prestageStatus === 'ready').length,
      resources: allCandidates.map((c) => ({
        nodeId: c.nodeId,
        nodeKind: c.nodeKind,
        hardware: c.hardwareLabel,
        memoryGb: c.memoryGb,
        meetsHardwareReq: c.meetsHardwareReq,
        linkMode: c.linkMode,
        linkProfile: c.linkProfile,
        uplinkMbps: c.peakUplinkMbps,
        downlinkMbps: c.peakDownlinkMbps,
        oneWayPropMs: c.oneWayPropMs,
        rttMs: c.minRttMs,
        packetLossPct: c.minPacketLossPct,
        estimatedUploadSec: Number(
          computeUploadTimeSec(activeRequest.frameSizeMb, c.peakUplinkMbps, c.minPacketLossPct).toFixed(2)
        ),
        prestageStatus: c.prestageStatus,
        gwVisibleNow: c.gwVisibleNow,
        visibleGwName: c.visibleGwName ?? null,
        overlapWindow: c.linkMode === 'ground_relay' ? '常驻可达' : `${c.overlapStartLabel}~${c.overlapEndLabel}`,
        overlapRatioPct: c.overlapRatioPct,
        peakElevationDeg: c.peakElevationDeg,
        score: c.scores.total,
      })),
    };
  }, [activeRequest, activeService, simTimeSec, allCandidates, rainAttenuation]);

  const canPrestagePicked = Boolean(
    pickedCandidate &&
      pickedCandidate.deployable &&
      pickedCandidate.meetsHardwareReq &&
      pickedCandidate.linkMode !== 'ground_relay' &&
      (pickedCandidate.prestageStatus === 'unprepared' || pickedCandidate.prestageStatus === 'waiting_gw_window')
  );

  const canCallPicked = Boolean(
    pickedCandidate &&
      pickedCandidate.deployable &&
      pickedCandidate.meetsHardwareReq &&
      pickedCandidate.prestageStatus === 'ready'
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[310px_1fr_360px] bg-[#070B12] overflow-y-auto lg:overflow-hidden">
      {/* COLUMN 1: REAL CLIENT SERVICE REQUEST FORM */}
      <section className="flex flex-col border-b lg:border-b-0 lg:border-r border-[#1E2C44] bg-[#0B111C] min-h-0">
        <div className="shrink-0 flex items-center justify-between px-3.5 h-10 bg-[#080D16] border-b border-[#1E2C44]">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Radar className="w-3.5 h-3.5 text-cyan-400" />
            <span>服务申请接入</span>
          </div>
          <span className="text-[10.5px] font-mono text-slate-500">客户端 → 调度平台</span>
        </div>

        <form onSubmit={handleQuerySubmit} className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {formError && (
            <div className="px-2.5 py-2 rounded bg-rose-500/15 border border-rose-500/40 text-[11px] text-rose-200 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
              <span>{formError}</span>
            </div>
          )}

          {/* Client Identity */}
          <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-3 space-y-2.5">
            <div className="text-[11px] font-semibold text-slate-200">1. 客户端与链路模型</div>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">客户端 ID</span>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="如 UAV-01"
                className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">终端类型（自动匹配链路参数）</span>
              <select
                value={clientType}
                onChange={(e) => setClientType(e.target.value as SchedulerRequest['clientType'])}
                className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                {CLIENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Target Coordinate */}
          <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-200">2. 自身地理坐标</span>
              <span className="text-[10px] font-mono text-slate-500">WGS-84</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">纬度 (°N)</span>
                <input
                  type="number"
                  step="0.1"
                  min={-90}
                  max={90}
                  value={draftLat}
                  onChange={(e) => setDraftLat(e.target.value)}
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
                  value={draftLon}
                  onChange={(e) => setDraftLon(e.target.value)}
                  className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </label>
            </div>
          </div>

          {/* Service Selection */}
          <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-200">3. 所需卫星服务</span>
              <button
                type="button"
                onClick={onOpenServicesCatalog}
                className="inline-flex items-center gap-1 text-[10.5px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                <Boxes className="w-3 h-3" />
                <span>管理服务目录</span>
              </button>
            </div>
            <select
              value={selectedDraftService?.id ?? ''}
              onChange={(e) => handleServiceSelectChange(e.target.value)}
              className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {enabledServices.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name} ({svc.code})
                </option>
              ))}
            </select>
            {selectedDraftService && (
              <div className="text-[10.5px] text-slate-400 space-y-0.5 leading-snug bg-[#080D16] border border-[#17243A] rounded p-2">
                <div className="text-slate-300">{selectedDraftService.description}</div>
                <div className="font-mono text-slate-500 pt-1">
                  显存 ≥{selectedDraftService.minMemoryGb}GB · 兼容{' '}
                  {selectedDraftService.supportedNodeKinds
                    .map((k) => (k === 'physical' ? '板卡' : k === 'vm' ? 'VM' : '地面'))
                    .join('/')}
                </div>
              </div>
            )}
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">单帧数据量 (MB)</span>
              <input
                type="number"
                step="0.1"
                min={0.05}
                value={draftFrameSizeMb}
                onChange={(e) => setDraftFrameSizeMb(e.target.value)}
                className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </label>
          </div>

          {/* Requested Time Window */}
          <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-200">4. 需要服务的时间段</span>
              <span className="text-[10px] font-mono text-cyan-300 tabular-nums">
                当前 T+{formatSimClock(simTimeSec).slice(0, 5)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">开始 (T+ 分钟)</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={draftStartMin}
                  onChange={(e) => setDraftStartMin(e.target.value)}
                  className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">结束 (T+ 分钟)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={draftEndMin}
                  onChange={(e) => setDraftEndMin(e.target.value)}
                  className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono tabular-nums text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </label>
            </div>
            <div className="flex items-center gap-1.5 text-[10.5px]">
              <button
                type="button"
                onClick={() => handleSetWindowFromNow(15)}
                className="flex-1 h-6 rounded bg-[#080D16] border border-[#1E2C44] text-slate-300 hover:border-cyan-400/50 cursor-pointer"
              >
                15 分
              </button>
              <button
                type="button"
                onClick={() => handleSetWindowFromNow(30)}
                className="flex-1 h-6 rounded bg-[#080D16] border border-[#1E2C44] text-slate-300 hover:border-cyan-400/50 cursor-pointer"
              >
                30 分
              </button>
              <button
                type="button"
                onClick={() => handleSetWindowFromNow(60)}
                className="flex-1 h-6 rounded bg-[#080D16] border border-[#1E2C44] text-slate-300 hover:border-cyan-400/50 cursor-pointer"
              >
                60 分
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded bg-cyan-500/20 border border-cyan-400/60 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 transition-colors cursor-pointer"
          >
            <Radar className="w-3.5 h-3.5" />
            <span>查询过境可用资源</span>
          </button>
        </form>
      </section>

      {/* COLUMN 2: AVAILABLE RESOURCE LIST & TWO-STAGE DISPATCH DECISION */}
      <section className="flex flex-col border-b lg:border-b-0 lg:border-r border-[#1E2C44] bg-[#070B12] min-h-0">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 h-10 bg-[#080D16] border-b border-[#1E2C44]">
          <div className="flex items-center gap-1 h-full">
            <button
              onClick={() => setDispatchTab('manual')}
              className={`inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                dispatchTab === 'manual'
                  ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>手动选择节点</span>
            </button>
            <button
              onClick={() => setDispatchTab('smart')}
              className={`inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                dispatchTab === 'smart'
                  ? 'border-amber-400 text-amber-200 bg-[#0B111C]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>智能调度（预留）</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={rainAttenuation}
                onChange={onToggleRainAttenuation}
                className="accent-amber-400 cursor-pointer"
              />
              <span>降雨衰减</span>
            </label>
            {activeRequest && (
              <button
                onClick={() => setShowJsonModal(true)}
                className="inline-flex items-center gap-1 h-6 px-2 rounded bg-[#0F1726] border border-[#243652] text-[10.5px] text-slate-300 hover:border-cyan-400/50 cursor-pointer whitespace-nowrap"
              >
                <FileJson className="w-3 h-3 text-cyan-300" />
                <span>回传报文</span>
              </button>
            )}
          </div>
        </div>

        {!activeRequest || !activeService ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-2.5 text-slate-400">
            <Radar className="w-8 h-8 text-slate-600" />
            <div className="text-sm font-medium text-slate-300">尚未发起资源查询</div>
            <p className="text-xs max-w-md leading-relaxed text-slate-500">
              请在左侧填写客户端 ID、终端类型、地理坐标、所需服务及服务时间段，然后点击「查询过境可用资源」。系统将区分已就绪可直接调用的实例与需提前经信关站预置部署的卫星节点。
            </p>
          </div>
        ) : (
          <>
            {/* Active Query Summary Bar */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#0B111C] border-b border-[#18253A] text-[11px]">
              <div className="flex flex-wrap items-center gap-2 font-mono text-slate-300">
                <span className="text-cyan-300 font-semibold">{activeRequest.clientId}</span>
                <span className="text-[#263854]">·</span>
                <span>
                  ({activeRequest.lat.toFixed(1)}°N, {activeRequest.lon.toFixed(1)}°E)
                </span>
                <span className="text-[#263854]">·</span>
                <span className="text-slate-100 font-sans font-medium">{activeService.name}</span>
                <span className="text-[#263854]">·</span>
                <span className="text-amber-300 tabular-nums">
                  T+{activeRequest.startLabel.slice(0, 5)}~T+{activeRequest.endLabel.slice(0, 5)}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={compliantOnly}
                    onChange={(e) => setCompliantOnly(e.target.checked)}
                    className="accent-cyan-400 cursor-pointer"
                  />
                  <span>仅看满足硬件要求</span>
                </label>
                <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={showSoftwareSats}
                    onChange={(e) => setShowSoftwareSats(e.target.checked)}
                    className="accent-slate-400 cursor-pointer"
                  />
                  <span>显示纯软仿</span>
                </label>
              </div>
            </div>

            {dispatchTab === 'smart' && (
              <div className="shrink-0 px-4 py-2 bg-[#0F1726] border-b border-[#1E2C44] space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-amber-200 font-medium">
                    智能策略评分引擎（优先选中已预置 ready 实例）
                  </span>
                  <span className="text-slate-500">预留扩展接口</span>
                </div>
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-1.5">
                  {SMART_POLICIES.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSmartPolicy(p.id)}
                      className={`text-left px-2 py-1.5 rounded border text-[10.5px] transition-colors cursor-pointer ${
                        smartPolicy === p.id
                          ? 'bg-amber-500/15 border-amber-400/55 text-amber-100 font-medium'
                          : 'bg-[#080D16] border-[#1E2C44] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Resource Table */}
            <div className="flex-1 overflow-auto min-h-0">
              {visibleCandidates.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                  <div>
                    在 T+{activeRequest.startLabel.slice(0, 5)} ~ T+{activeRequest.endLabel.slice(0, 5)} 期间，
                    坐标 ({activeRequest.lat.toFixed(1)}°N, {activeRequest.lon.toFixed(1)}°E) 上空暂无满足条件的过境资源。
                  </div>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-[#0B111C] border-b border-[#1E2C44] text-[10.5px] text-slate-400">
                    <tr>
                      <th className="py-2 px-3 font-medium">节点 / 链路语义</th>
                      <th className="py-2 px-2 font-medium">重叠窗口 / 覆盖率</th>
                      <th className="py-2 px-2 font-medium">上/下行 Mbps</th>
                      <th className="py-2 px-2 font-medium">RTT / 丢包</th>
                      <th className="py-2 px-2 font-medium">预置部署状态</th>
                      {dispatchTab === 'smart' && (
                        <th className="py-2 px-2 font-medium text-right">评分</th>
                      )}
                      <th className="py-2 px-3 font-medium text-right">定位</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#152033]">
                    {visibleCandidates.map((cand) => {
                      const isPicked = pickedCandidate?.nodeId === cand.nodeId;
                      const isTop = topSmartCandidate?.nodeId === cand.nodeId;
                      const disabledRow = !cand.deployable || !cand.meetsHardwareReq;
                      const isReady = cand.prestageStatus === 'ready';
                      const isWaitingGw = cand.prestageStatus === 'waiting_gw_window';
                      return (
                        <tr
                          key={cand.nodeId}
                          onClick={() => {
                            if (dispatchTab === 'manual' && !disabledRow) {
                              setSelectedNodeId(cand.nodeId);
                            }
                          }}
                          className={`transition-colors ${
                            disabledRow
                              ? 'opacity-55 bg-[#080C14]'
                              : isPicked
                                ? 'bg-[#102136] cursor-pointer'
                                : 'hover:bg-[#0D1625] cursor-pointer'
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <span className="font-mono font-semibold text-slate-100">
                                {cand.nodeLabel}
                              </span>
                              <span className="text-[10.5px] text-slate-400">
                                {cand.hardwareLabel}
                                {cand.memoryGb > 0 ? ` · ${cand.memoryGb}GB` : ''}
                              </span>
                              {dispatchTab === 'smart' && isTop && !disabledRow && (
                                <span className="text-[10px] text-amber-300 font-medium">推荐</span>
                              )}
                            </div>
                            <div className="text-[10px] mt-0.5 text-slate-500">
                              {cand.linkMode === 'ground_relay' ? (
                                <span className="text-violet-300/90">
                                  地面网络中转直达（不经卫星，作地面对照/兜底算力）
                                </span>
                              ) : (
                                <span>
                                  受卫星过境可见窗口约束 ·{' '}
                                  {cand.gwVisibleNow
                                    ? `信关站 [${cand.visibleGwName}] 当前可见`
                                    : '当前无信关站可见'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-[11px] whitespace-nowrap">
                            <div className="text-slate-100">
                              {cand.linkMode === 'ground_relay'
                                ? '常驻可达'
                                : `T+${cand.overlapStartLabel.slice(0, 5)}–${cand.overlapEndLabel.slice(0, 5)}`}
                            </div>
                            <div className="text-[10px] text-cyan-300">
                              {cand.overlapRatioPct}%
                              {cand.linkMode === 'sat_access' ? ` · 仰角 ${cand.peakElevationDeg}°` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-[11px] whitespace-nowrap">
                            <div className={cand.linkFaulted ? 'text-rose-400' : 'text-emerald-300'}>
                              ↑ {cand.peakUplinkMbps}
                            </div>
                            <div className={cand.linkFaulted ? 'text-rose-400' : 'text-cyan-300'}>
                              ↓ {cand.peakDownlinkMbps}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums text-[11px] whitespace-nowrap">
                            <div className="text-amber-300">
                              {cand.linkFaulted ? '断开' : `${cand.minRttMs} ms`}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              丢包 {cand.minPacketLossPct}%
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-[11px] whitespace-nowrap">
                            {!cand.deployable ? (
                              <span className="text-slate-500">纯软仿无算力</span>
                            ) : !cand.meetsHardwareReq ? (
                              <span className="text-rose-400">硬件/显存不足</span>
                            ) : isReady ? (
                              <span className="text-emerald-400 font-medium">
                                已就绪 · 可直接调用
                              </span>
                            ) : isWaitingGw ? (
                              <span className="text-amber-300">等待信关站可见窗口</span>
                            ) : cand.prestageStatus !== 'unprepared' ? (
                              <span className="text-cyan-300">
                                {PHASE_LABEL[cand.prestageStatus]}
                              </span>
                            ) : (
                              <span className="text-slate-400">未部署（需预置）</span>
                            )}
                          </td>
                          {dispatchTab === 'smart' && (
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-amber-300 whitespace-nowrap">
                              {disabledRow ? '-' : cand.scores.total}
                            </td>
                          )}
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onLocateInSim(
                                  cand.nodeId,
                                  cand.linkMode === 'ground_relay' ? undefined : cand.overlapStartSec
                                );
                              }}
                              className="inline-flex items-center gap-1 h-6 px-2 rounded bg-[#0F1726] border border-[#243652] text-[10.5px] text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 cursor-pointer"
                            >
                              <MapPin className="w-3 h-3" />
                              <span>地图</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Bottom Two-Stage Action Bar */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#0B111C] border-t border-[#1E2C44]">
              <div className="text-xs min-w-0">
                {pickedCandidate ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-cyan-300">
                      {pickedCandidate.nodeLabel}
                    </span>
                    <ArrowRight className="w-3 h-3 text-slate-600" />
                    <span className="text-slate-100 font-medium">{activeService.name}</span>
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        pickedCandidate.prestageStatus === 'ready'
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }
                    >
                      {PHASE_LABEL[pickedCandidate.prestageStatus]}
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-500">请选择一个满足硬件要求的节点</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {pickedCandidate && pickedCandidate.linkMode !== 'ground_relay' && (
                  <button
                    type="button"
                    disabled={!canPrestagePicked}
                    onClick={() =>
                      pickedCandidate &&
                      activeService &&
                      onPrestageService({
                        candidate: pickedCandidate,
                        service: activeService,
                        dispatchType: dispatchTab,
                      })
                    }
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-amber-500/15 border border-amber-400/55 text-xs font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>提前经信关站部署</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canCallPicked}
                  onClick={() =>
                    pickedCandidate &&
                    activeService &&
                    onCallReadyService({
                      candidate: pickedCandidate,
                      service: activeService,
                      dispatchType: dispatchTab,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded bg-emerald-500/20 border border-emerald-400/60 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>
                    {canCallPicked ? '直接调用' : '直接调用（需已 ready）'}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* COLUMN 3: PRE-STAGED SERVICE INSTANCES & CLIENT DATA TRANSFER */}
      <section className="flex flex-col bg-[#0B111C] min-h-0">
        <div className="shrink-0 flex items-center justify-between px-3.5 h-10 bg-[#080D16] border-b border-[#1E2C44]">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            <Rocket className="w-3.5 h-3.5 text-emerald-400" />
            <span>服务预置状态与数据调用</span>
          </div>
          <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
            {deployedServices.length} 个实例
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
          {deployedServices.length === 0 ? (
            <div className="rounded border border-dashed border-[#243652] bg-[#080D16] p-4 text-center text-[11px] text-slate-500">
              当前暂无服务实例。
            </div>
          ) : (
            <div className="space-y-2 max-h-[290px] overflow-y-auto pr-0.5">
              {deployedServices.map((svc) => {
                const selected = activeInstance?.id === svc.id;
                const waitingGw = svc.phase === 'waiting_gw_window';
                return (
                  <div
                    key={svc.id}
                    onClick={() => setSelectedInstanceId(svc.id)}
                    className={`w-full text-left rounded border p-2.5 space-y-1.5 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#111E33] border-cyan-400/60'
                        : 'bg-[#0F1726] border-[#1E2C44] hover:border-[#2B3F60]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-cyan-300 font-semibold">{svc.id}</span>
                      <span
                        className={
                          svc.phase === 'ready'
                            ? 'text-emerald-400'
                            : waitingGw
                              ? 'text-amber-300'
                              : 'text-cyan-300'
                        }
                      >
                        {svc.phase === 'ready' ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {svc.isPreExisting ? '预置就绪' : '已就绪'}
                          </span>
                        ) : (
                          PHASE_LABEL[svc.phase]
                        )}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-100 truncate">
                      {svc.serviceName} → {svc.nodeLabel}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>
                        {svc.linkMode === 'ground_relay' ? '地面中转直达' : svc.hardwareLabel}
                      </span>
                      <span>
                        {svc.linkMode === 'ground_relay'
                          ? '常驻可达'
                          : `T+${svc.windowStartLabel.slice(0, 5)}–${svc.windowEndLabel.slice(0, 5)}`}
                      </span>
                    </div>

                    <div className="w-full h-1.5 bg-[#070B12] rounded overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          svc.phase === 'ready'
                            ? 'bg-emerald-400'
                            : waitingGw
                              ? 'bg-amber-400'
                              : 'bg-cyan-400'
                        }`}
                        style={{ width: `${svc.phaseProgress}%` }}
                      />
                    </div>

                    {waitingGw && typeof svc.nextGwPassSec === 'number' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToSimTime(svc.nextGwPassSec! + 15);
                        }}
                        className="w-full mt-1 h-7 rounded bg-amber-500/20 border border-amber-400/55 text-[10.5px] text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                      >
                        快进至下次信关站可见窗下发 ({svc.nextGwPassName ?? '信关站'} · T+
                        {formatSimClock(svc.nextGwPassSec).slice(0, 5)})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Client Data Transmission Panel */}
          {activeInstance && (
            <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">业务调用与数据上行</span>
                <span className="font-mono text-[10px] text-slate-400 truncate max-w-[160px]">
                  {LINK_PROFILES[activeInstance.linkProfile].shortLabel}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px] tabular-nums">
                <div className="bg-[#070B12] border border-[#17243A] rounded py-1">
                  <div className="text-slate-500 font-sans">上/下行</div>
                  <div className="text-cyan-300">
                    {activeInstance.uplinkMbps}/{activeInstance.downlinkMbps}
                  </div>
                </div>
                <div className="bg-[#070B12] border border-[#17243A] rounded py-1">
                  <div className="text-slate-500 font-sans">RTT</div>
                  <div className="text-amber-300">{activeInstance.rttMs}ms</div>
                </div>
                <div className="bg-[#070B12] border border-[#17243A] rounded py-1">
                  <div className="text-slate-500 font-sans">丢包</div>
                  <div className="text-slate-200">{activeInstance.packetLossPct}%</div>
                </div>
              </div>

              {activeInstance.phase === 'ready' &&
                !isInstanceInWindow &&
                activeInstance.linkMode !== 'ground_relay' && (
                  <div className="rounded bg-amber-500/10 border border-amber-500/35 p-2 space-y-1.5 text-[11px] text-amber-200">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>当前仿真时钟不在业务过境窗口内</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToSimTime(activeInstance.windowStartSec + 30)}
                      className="w-full h-7 rounded bg-amber-500/20 border border-amber-400/55 text-[11px] text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                    >
                      快进至业务过境窗口 (T+{activeInstance.windowStartLabel.slice(0, 5)})
                    </button>
                  </div>
                )}

              <button
                type="button"
                disabled={activeInstance.phase !== 'ready'}
                onClick={() => onSendClientData(activeInstance)}
                className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded bg-emerald-500/20 border border-emerald-400/60 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {activeInstance.phase === 'ready'
                    ? `向 ${activeInstance.serviceName} 发送客户端数据`
                    : '实例未就绪（需先预置至 ready）'}
                </span>
              </button>
            </div>
          )}

          {/* Transfer Records */}
          {transfers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">
                数据处理与传输记录（{transfers.length}）
              </div>
              <div className="space-y-1.5">
                {transfers.map((tr) => (
                  <div
                    key={tr.id}
                    className="rounded bg-[#080D16] border border-[#19263B] p-2.5 text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-cyan-300">{tr.frameLabel}</span>
                      <span
                        className={
                          tr.status === 'done'
                            ? 'text-emerald-400'
                            : tr.status === 'processing'
                              ? 'text-amber-300'
                              : 'text-cyan-300'
                        }
                      >
                        {tr.status === 'done'
                          ? '处理完成'
                          : tr.status === 'processing'
                            ? '服务处理中'
                            : '数据上行中'}
                      </span>
                    </div>
                    <div className="text-slate-200 truncate">
                      {tr.clientId} → {tr.nodeLabel}（{tr.serviceName}）
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                      {tr.inputSizeMb}MB · ↑{tr.uplinkRateMbps}/↓{tr.downlinkRateMbps}Mbps · RTT {tr.rttMs}ms · 丢包 {tr.packetLossPct}%
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                      上传 {tr.uploadTimeMs}ms · 推理 {tr.inferenceMs}ms · 总计 {tr.totalMs}ms
                    </div>
                    <div className="w-full h-1 bg-[#0F1726] rounded overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          tr.status === 'done' ? 'bg-emerald-400' : 'bg-cyan-400'
                        }`}
                        style={{ width: `${tr.progress}%` }}
                      />
                    </div>
                    {tr.status === 'done' && (
                      <div className="text-[10.5px] text-slate-300 pt-1 border-t border-[#152033]">
                        {tr.resultSummary}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* JSON Contract Modal */}
      {showJsonModal && jsonPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded border border-[#243652] bg-[#0B111C] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#080D16] border-b border-[#1E2C44]">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <FileJson className="w-4 h-4 text-cyan-300" />
                <span>仿真平台回传资源清单（JSON 报文）</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    downloadJson(jsonPayload, `sim-resources-${activeRequest?.id ?? 'query'}.json`)
                  }
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-[11px] text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>下载 JSON</span>
                </button>
                <button
                  onClick={() => setShowJsonModal(false)}
                  className="text-slate-400 hover:text-slate-100 cursor-pointer"
                  aria-label="关闭窗口"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto p-4 text-[11px] font-mono text-cyan-100/90 bg-[#070B12] leading-relaxed">
              {JSON.stringify(jsonPayload, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
