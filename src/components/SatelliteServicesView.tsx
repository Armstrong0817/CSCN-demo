import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Server,
  Power,
  Send,
  X,
  HardDrive,
  Network,
  Clock,
  Cpu,
} from 'lucide-react';
import {
  DeployedServiceRecord,
  SatelliteServiceDef,
  ServiceCategory,
} from '../types/sim';
import { SERVICE_CATEGORY_LABEL } from '../data/geoAndConfig';

interface SatelliteServicesViewProps {
  services: SatelliteServiceDef[];
  deployedServices: DeployedServiceRecord[];
  onAddService: (service: SatelliteServiceDef) => void;
  onToggleServiceEnabled: (serviceId: string) => void;
  onRequestService: (serviceId: string) => void;
}

const NODE_KIND_LABELS: Record<'physical' | 'vm' | 'ground', string> = {
  physical: '物理板卡星',
  vm: '虚拟机 VM 星',
  ground: '地面昇腾中心',
};

const CATEGORY_TABS: Array<{ id: 'all' | ServiceCategory; label: string }> = [
  { id: 'all', label: '全部服务' },
  { id: 'vision', label: '图像处理' },
  { id: 'detection', label: '智能检测' },
  { id: 'analysis', label: '综合分析' },
  { id: 'relay', label: '链路中继' },
];

export const SatelliteServicesView: React.FC<SatelliteServicesViewProps> = ({
  services,
  deployedServices,
  onAddService,
  onToggleServiceEnabled,
  onRequestService,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ServiceCategory>('all');
  const [keyword, setKeyword] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create service form state
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('detection');
  const [description, setDescription] = useState('');
  const [imageRef, setImageRef] = useState('registry.satbase.local/custom/service:v1.0');
  const [supportedNodeKinds, setSupportedNodeKinds] = useState<Array<'physical' | 'vm' | 'ground'>>([
    'physical',
    'vm',
    'ground',
  ]);
  const [minMemoryGb, setMinMemoryGb] = useState(4);
  const [estimatedLatencyMs, setEstimatedLatencyMs] = useState(100);
  const [defaultPort, setDefaultPort] = useState(8450);
  const [inputFormat, setInputFormat] = useState('图像帧 / 报文');
  const [outputFormat, setOutputFormat] = useState('结构化 JSON / 切片');
  const [typicalSizeMb, setTypicalSizeMb] = useState(5.0);
  const [formError, setFormError] = useState('');

  const instanceCountByService = useMemo(() => {
    const map = new Map<string, { total: number; nodes: string[] }>();
    for (const inst of deployedServices) {
      const entry = map.get(inst.serviceId) ?? { total: 0, nodes: [] };
      entry.total += 1;
      if (!entry.nodes.includes(inst.nodeLabel)) {
        entry.nodes.push(inst.nodeLabel);
      }
      map.set(inst.serviceId, entry);
    }
    return map;
  }, [deployedServices]);

  const filteredServices = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return services.filter((svc) => {
      if (categoryFilter !== 'all' && svc.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.code.toLowerCase().includes(q) ||
        svc.description.toLowerCase().includes(q) ||
        svc.imageRef.toLowerCase().includes(q)
      );
    });
  }, [services, categoryFilter, keyword]);

  const enabledCount = services.filter((s) => s.enabled).length;
  const totalInstances = deployedServices.length;

  const toggleNodeKind = (kind: 'physical' | 'vm' | 'ground') => {
    setSupportedNodeKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]
    );
  };

  const resetForm = () => {
    setName('');
    setCode('');
    setCategory('detection');
    setDescription('');
    setImageRef('registry.satbase.local/custom/service:v1.0');
    setSupportedNodeKinds(['physical', 'vm', 'ground']);
    setMinMemoryGb(4);
    setEstimatedLatencyMs(100);
    setDefaultPort(8450 + services.length);
    setInputFormat('图像帧 / 报文');
    setOutputFormat('结构化 JSON / 切片');
    setTypicalSizeMb(5.0);
    setFormError('');
  };

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedCode = code.trim().toUpperCase();
    if (!trimmedName) {
      setFormError('请输入服务名称');
      return;
    }
    if (!trimmedCode) {
      setFormError('请输入服务编码（例如：SHIP-DET）');
      return;
    }
    if (supportedNodeKinds.length === 0) {
      setFormError('请至少选择一种支持的运行节点类型');
      return;
    }
    const newService: SatelliteServiceDef = {
      id: `svc-custom-${Date.now()}`,
      code: trimmedCode,
      name: trimmedName,
      category,
      description: description.trim() || '自定义注册的星载/地面协同处理服务。',
      imageRef: imageRef.trim() || `registry.satbase.local/custom/${trimmedCode.toLowerCase()}:v1.0`,
      supportedNodeKinds: [...supportedNodeKinds],
      minMemoryGb: Math.max(1, Number(minMemoryGb) || 2),
      estimatedLatencyMs: Math.max(10, Number(estimatedLatencyMs) || 80),
      defaultPort: Math.max(1024, Math.min(65535, Number(defaultPort) || 8450)),
      inputFormat: inputFormat.trim() || '通用数据帧',
      outputFormat: outputFormat.trim() || '处理结果 JSON',
      typicalSizeMb: Math.max(0.05, Number(typicalSizeMb) || 1.0),
      enabled: true,
    };
    onAddService(newService);
    resetForm();
    setShowCreateModal(false);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#070B12] overflow-hidden">
      {/* Top Toolbar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[#0B111C] border-b border-[#1E2C44]">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <div>
            <h2 className="text-[14px] font-semibold text-slate-100">卫星服务目录</h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              统一维护可被客户端申请并部署至卫星或地面节点的容器化服务定义
            </p>
          </div>
          <div className="hidden md:flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-400 border-l border-[#1E2C44] pl-4">
            <span>
              目录总数 <strong className="text-slate-100">{services.length}</strong>
            </span>
            <span className="text-[#263854]">·</span>
            <span>
              已启用 <strong className="text-emerald-400">{enabledCount}</strong>
            </span>
            <span className="text-[#263854]">·</span>
            <span>
              已部署实例 <strong className="text-cyan-300">{totalInstances}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索服务名、编码或镜像..."
              className="h-8 pl-8 pr-3 w-56 bg-[#070B12] border border-[#22344F] rounded text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <button
            onClick={() => {
              resetForm();
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-cyan-500/20 border border-cyan-400/55 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>注册新服务</span>
          </button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 h-10 bg-[#080D16] border-b border-[#18253A]">
        <div className="flex items-center gap-1 h-full overflow-x-auto">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setCategoryFilter(tab.id)}
              className={`h-full px-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                categoryFilter === tab.id
                  ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
          显示 {filteredServices.length} 项
        </span>
      </div>

      {/* Service Catalog Grid */}
      <div className="flex-1 overflow-y-auto p-5">
        {filteredServices.length === 0 ? (
          <div className="h-60 flex flex-col items-center justify-center rounded border border-dashed border-[#243652] bg-[#0B111C] text-xs text-slate-400 gap-2">
            <span>未找到匹配的卫星服务</span>
            <button
              onClick={() => {
                setCategoryFilter('all');
                setKeyword('');
              }}
              className="text-cyan-300 hover:underline cursor-pointer"
            >
              清空筛选条件
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 max-w-[1600px]">
            {filteredServices.map((svc) => {
              const runtimeInfo = instanceCountByService.get(svc.id);
              const runningCount = runtimeInfo?.total ?? 0;
              return (
                <article
                  key={svc.id}
                  className={`flex flex-col rounded border transition-colors ${
                    svc.enabled
                      ? 'bg-[#0B111C] border-[#1E2C44] hover:border-[#2C4264]'
                      : 'bg-[#080D16] border-[#162033] opacity-75'
                  }`}
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5 border-b border-[#162236]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-[14px] font-semibold text-slate-100 truncate">
                          {svc.name}
                        </h3>
                        <span className="font-mono text-[10.5px] text-slate-400">
                          {svc.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                        <span>{SERVICE_CATEGORY_LABEL[svc.category]}</span>
                        <span className="text-[#263854]">·</span>
                        <span
                          className={
                            svc.enabled ? 'text-emerald-400' : 'text-slate-500'
                          }
                        >
                          {svc.enabled ? '可申请' : '已停用'}
                        </span>
                        {runningCount > 0 && (
                          <>
                            <span className="text-[#263854]">·</span>
                            <span className="text-cyan-300 font-mono tabular-nums">
                              运行实例 {runningCount}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      onClick={() => onToggleServiceEnabled(svc.id)}
                      className={`inline-flex items-center gap-1 h-7 px-2 rounded border text-[11px] transition-colors cursor-pointer shrink-0 ${
                        svc.enabled
                          ? 'bg-[#0F1726] border-[#243652] text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
                          : 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                      title={svc.enabled ? '停用该服务' : '启用该服务'}
                    >
                      <Power className="w-3 h-3" />
                      <span>{svc.enabled ? '停用' : '启用'}</span>
                    </button>
                  </div>

                  {/* Description & Technical Spec */}
                  <div className="p-4 flex-1 flex flex-col gap-3">
                    <p className="text-xs text-slate-300/90 leading-relaxed min-h-[38px]">
                      {svc.description}
                    </p>

                    <div className="space-y-1.5 text-[11px] bg-[#070B12] border border-[#17243A] rounded p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <HardDrive className="w-3 h-3" />
                          镜像地址
                        </span>
                        <span
                          className="font-mono text-slate-300 truncate"
                          title={svc.imageRef}
                        >
                          {svc.imageRef}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Network className="w-3 h-3" />
                          服务端口
                        </span>
                        <span className="font-mono tabular-nums text-cyan-300">
                          gRPC :{svc.defaultPort}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Cpu className="w-3 h-3" />
                          显存要求 / 单帧
                        </span>
                        <span className="font-mono tabular-nums text-slate-200">
                          ≥{svc.minMemoryGb} GB / {svc.typicalSizeMb} MB
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Clock className="w-3 h-3" />
                          估算推理耗时
                        </span>
                        <span className="font-mono tabular-nums text-amber-300">
                          ~{svc.estimatedLatencyMs} ms
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-slate-500 shrink-0">输入 → 输出</span>
                        <span className="text-slate-300 text-right">
                          {svc.inputFormat} → {svc.outputFormat}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-slate-500 shrink-0 inline-flex items-center gap-1">
                          <Server className="w-3 h-3" />
                          兼容节点
                        </span>
                        <span className="text-slate-200 text-right">
                          {svc.supportedNodeKinds
                            .map((k) => NODE_KIND_LABELS[k])
                            .join(' / ')}
                        </span>
                      </div>
                      {runtimeInfo && runtimeInfo.nodes.length > 0 && (
                        <div className="flex items-start justify-between gap-2 pt-1 border-t border-[#162236]">
                          <span className="text-slate-500 shrink-0">已部署节点</span>
                          <span className="font-mono text-cyan-300 text-right">
                            {runtimeInfo.nodes.join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Action */}
                  <div className="px-4 py-3 border-t border-[#162236] bg-[#090F19]">
                    <button
                      onClick={() => onRequestService(svc.id)}
                      disabled={!svc.enabled}
                      className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded bg-emerald-500/15 border border-emerald-400/50 text-xs font-medium text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>发起该服务调度申请</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Create New Service Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded border border-[#243652] bg-[#0B111C] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#080D16] border-b border-[#1E2C44]">
              <h3 className="text-sm font-semibold text-slate-100">注册新卫星服务</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-100 cursor-pointer"
                aria-label="关闭窗口"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCreate} className="p-4 space-y-3 text-xs">
              {formError && (
                <div className="px-3 py-2 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">服务名称 *</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="如：海面溢油检测"
                    className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">服务编码 *</span>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="如：OIL-DET"
                    className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">服务类别</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ServiceCategory)}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded text-slate-100 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="vision">图像处理</option>
                    <option value="detection">智能检测</option>
                    <option value="analysis">综合分析</option>
                    <option value="relay">链路中继</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">默认端口</span>
                  <input
                    type="number"
                    value={defaultPort}
                    onChange={(e) => setDefaultPort(Number(e.target.value))}
                    className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-slate-400">服务描述</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="简要描述输入数据、推理逻辑与输出结果"
                  className="w-full px-2.5 py-1.5 bg-[#070B12] border border-[#243652] rounded text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-400">容器镜像地址</span>
                <input
                  type="text"
                  value={imageRef}
                  onChange={(e) => setImageRef(e.target.value)}
                  className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-slate-400 block">兼容节点类型 *</span>
                <div className="flex flex-wrap gap-3">
                  {(['physical', 'vm', 'ground'] as const).map((kind) => (
                    <label
                      key={kind}
                      className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={supportedNodeKinds.includes(kind)}
                        onChange={() => toggleNodeKind(kind)}
                        className="accent-cyan-400 cursor-pointer"
                      />
                      <span>{NODE_KIND_LABELS[kind]}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">最低显存 (GB)</span>
                  <input
                    type="number"
                    min={1}
                    max={128}
                    value={minMemoryGb}
                    onChange={(e) => setMinMemoryGb(Number(e.target.value))}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">推理耗时 (ms)</span>
                  <input
                    type="number"
                    min={10}
                    value={estimatedLatencyMs}
                    onChange={(e) => setEstimatedLatencyMs(Number(e.target.value))}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">典型帧大小 (MB)</span>
                  <input
                    type="number"
                    step="0.1"
                    min={0.1}
                    value={typicalSizeMb}
                    onChange={(e) => setTypicalSizeMb(Number(e.target.value))}
                    className="w-full h-8 px-2 bg-[#070B12] border border-[#243652] rounded font-mono text-slate-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">输入格式</span>
                  <input
                    type="text"
                    value={inputFormat}
                    onChange={(e) => setInputFormat(e.target.value)}
                    className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded text-slate-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">输出格式</span>
                  <input
                    type="text"
                    value={outputFormat}
                    onChange={(e) => setOutputFormat(e.target.value)}
                    className="w-full h-8 px-2.5 bg-[#070B12] border border-[#243652] rounded text-slate-100"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1E2C44]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="h-8 px-3 rounded border border-[#243652] text-slate-300 hover:bg-[#111B2B] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded bg-cyan-500/20 border border-cyan-400/55 text-cyan-100 font-medium hover:bg-cyan-500/30 cursor-pointer"
                >
                  确认注册
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
