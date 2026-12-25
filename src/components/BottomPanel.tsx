import React from 'react';
import {
  GitBranch,
  BarChart3,
  ClipboardCheck,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from 'recharts';
import {
  ComputeVendor,
  GroundNode,
  SatelliteBase,
  SelfCheckItem,
  TaskRecord,
} from '../types/sim';

export type BottomTabId = 'trace' | 'stats' | 'selfcheck';

interface BottomPanelProps {
  activeTab: BottomTabId;
  onChangeTab: (tab: BottomTabId) => void;
  tasks: TaskRecord[];
  selectedTraceId: string | null;
  onSelectTrace: (id: string) => void;
  sats: SatelliteBase[];
  groundNodes: GroundNode[];
  selfChecks: SelfCheckItem[];
}

export const BottomPanel: React.FC<BottomPanelProps> = ({
  activeTab,
  onChangeTab,
  tasks,
  selectedTraceId,
  onSelectTrace,
  sats,
  groundNodes,
  selfChecks,
}) => {
  const activeTask = tasks.find((t) => t.traceId === selectedTraceId) ?? tasks[0] ?? null;

  const physCount = sats.filter((s) => s.tier === 'physical').length;
  const vmCount = sats.filter((s) => s.tier === 'vm').length;
  const swCount = sats.filter((s) => s.tier === 'software').length;
  const visComputeCount = sats.filter(
    (s) => s.tier !== 'software' && s.visibleToGroundIds.length > 0
  ).length;
  const ascendCards = groundNodes[0]?.npuCards ?? 4;

  const tierChartData = [
    { name: '物理板卡', count: physCount, color: '#F59E0B' },
    { name: '虚拟机', count: vmCount, color: '#22D3EE' },
    { name: '纯软件仿真', count: swCount, color: '#64748B' },
  ];

  const hwVendors: ComputeVendor[] = [
    '昇腾 NPU',
    '天数 MR-100',
    '登临 GS30',
    '虚拟化 VM',
    'NVIDIA PC',
    '安卓终端',
  ];

  const hwStats = hwVendors.map((vendor) => {
    const matched = tasks.filter((t) => t.hardwareLabel === vendor);
    const avgMs =
      matched.length === 0
        ? 0
        : Math.round(matched.reduce((a, b) => a + b.totalLatencyMs, 0) / matched.length);
    return {
      vendor: vendor.replace('虚拟化 ', '').replace('天数 ', '').replace('登临 ', ''),
      count: matched.length,
      avgMs,
    };
  });

  const passedChecks = selfChecks.filter((c) => c.status === 'passed').length;

  return (
    <section className="flex flex-col h-full bg-[#0B111C] border-t border-[#1E2C44] min-h-0">
      {/* Tabs Ribbon */}
      <div className="flex items-center justify-between gap-4 px-3 h-9 border-b border-[#1A263A] bg-[#080D16] shrink-0">
        <div className="flex items-center gap-1 h-full">
          <button
            onClick={() => onChangeTab('trace')}
            className={`inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'trace'
                ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>任务全链路 Trace</span>
          </button>
          <button
            onClick={() => onChangeTab('stats')}
            className={`inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'stats'
                ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>节点规模与算力分布</span>
          </button>
          <button
            onClick={() => onChangeTab('selfcheck')}
            className={`inline-flex items-center gap-1.5 h-full px-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'selfcheck'
                ? 'border-cyan-400 text-cyan-200 bg-[#0B111C]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>资源与接口自检清单</span>
            <span className="font-mono text-[10px] text-slate-500 ml-0.5">
              {passedChecks}/{selfChecks.length}
            </span>
          </button>
        </div>

        <div className="hidden md:flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
          <span>
            昇腾 <strong className="text-violet-300 font-medium">{ascendCards}卡</strong>
          </span>
          <span className="text-[#263854]">·</span>
          <span>
            物理 <strong className="text-amber-300 font-medium">{physCount}</strong>
          </span>
          <span className="text-[#263854]">·</span>
          <span>
            VM <strong className="text-cyan-300 font-medium">{vmCount}</strong>
          </span>
          <span className="text-[#263854]">·</span>
          <span>
            软仿 <strong className="text-slate-300 font-medium">{swCount}</strong>
          </span>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'trace' && (
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] h-full min-h-0">
            <div className="border-r border-[#17243A] overflow-y-auto p-2 space-y-1 bg-[#090F19]">
              {tasks.map((t) => {
                const selected = activeTask?.traceId === t.traceId;
                return (
                  <button
                    key={t.traceId}
                    onClick={() => onSelectTrace(t.traceId)}
                    className={`w-full text-left px-2.5 py-2 rounded border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#111D30] border-cyan-500/50 text-slate-100'
                        : 'bg-transparent border-transparent hover:bg-[#0D1625] text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-cyan-300 truncate">{t.traceId}</span>
                      <span
                        className={`text-[10px] shrink-0 ${
                          t.reroutedReason
                            ? 'text-amber-300'
                            : t.status === 'running'
                              ? 'text-cyan-300'
                              : 'text-emerald-400'
                        }`}
                      >
                        {t.reroutedReason ? '回退重调度' : t.status === 'running' ? '执行中' : '已完成'}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-slate-200 truncate mt-0.5">
                      {t.terminalName} · {t.title}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mt-0.5">
                      <span className="truncate">{t.hardwareLabel}</span>
                      <span className="tabular-nums shrink-0">{t.totalLatencyMs}ms</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="overflow-y-auto p-3 space-y-2.5">
              {!activeTask ? (
                <div className="text-xs text-slate-500 flex items-center justify-center h-full px-4 text-center">
                  暂无任务执行记录。请在「资源调度平台」提交服务申请、选定节点并启动服务后查看全链路 Trace。
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs pb-2 border-b border-[#18253A]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-cyan-300 font-medium">{activeTask.traceId}</span>
                      <span className="text-[#263854]">·</span>
                      <span className="text-slate-100 font-medium">{activeTask.title}</span>
                      <span className="text-[#263854]">·</span>
                      <span className="text-amber-300">{activeTask.hardwareLabel}</span>
                      <span className="text-[#263854]">·</span>
                      <span className={activeTask.linkMode === 'ground_relay' ? 'text-violet-300' : 'text-slate-400'}>
                        {activeTask.linkMode === 'ground_relay' ? '地面中转直达' : '卫星过境接入'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-300">
                        上/下行 <strong className="text-cyan-300">{activeTask.uplinkMbps}/{activeTask.downlinkMbps}Mbps</strong>
                      </span>
                      <span className="text-slate-300">
                        RTT <strong className="text-amber-300">{activeTask.rttMs}ms</strong>
                      </span>
                      <span className="text-slate-300">
                        丢包 <strong className="text-slate-200">{activeTask.packetLossPct}%</strong>
                      </span>
                      <span className="text-slate-300">
                        总耗时 <strong className="text-emerald-400">{activeTask.totalLatencyMs}ms</strong>
                      </span>
                    </div>
                  </div>

                  {activeTask.reroutedReason && (
                    <div className="px-3 py-1.5 rounded bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>{activeTask.reroutedReason}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-2">
                    {activeTask.steps.map((step, i) => (
                      <div key={step.index} className="relative flex flex-col">
                        <div
                          className={`flex-1 rounded border p-2.5 flex flex-col gap-1 ${
                            step.status === 'rescheduled'
                              ? 'border-amber-400/55 bg-amber-500/5'
                              : step.status === 'running'
                                ? 'border-cyan-400/50 bg-cyan-500/5'
                                : 'border-[#1C2A40] bg-[#0D1524]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono">
                            <span className="text-slate-400">0{step.index}</span>
                            <span className="text-cyan-300 tabular-nums">{step.durationMs}ms</span>
                          </div>
                          <div className="text-[11px] font-semibold text-slate-100">{step.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {step.nodeLabel} · {step.hardwareLabel}
                          </div>
                          <p className="text-[10px] text-slate-300/90 leading-relaxed line-clamp-3 mt-0.5">
                            {step.detail}
                          </p>
                          {step.evidence && (
                            <div className="mt-auto pt-1 text-[10px] text-cyan-200/80 border-t border-[#1A273B] line-clamp-2">
                              {step.evidence}
                            </div>
                          )}
                        </div>
                        {i < activeTask.steps.length - 1 && (
                          <ArrowRight className="hidden xl:block w-3 h-3 text-slate-600 absolute -right-[10px] top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === 'stats' && (
          <div className="h-full overflow-y-auto p-3 space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] px-3 py-2">
                <div className="text-[11px] text-slate-400">星座总规模</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-slate-100">
                  {sats.length} <span className="text-[11px] text-slate-500">颗 (6×30)</span>
                </div>
              </div>
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] px-3 py-2">
                <div className="text-[11px] text-slate-400">地面可见可算星</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-cyan-300">
                  {visComputeCount} <span className="text-[11px] text-slate-500">/ {physCount + vmCount}</span>
                </div>
              </div>
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] px-3 py-2">
                <div className="text-[11px] text-slate-400">地面昇腾 NPU 卡</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-violet-300">
                  {ascendCards} <span className="text-[11px] text-slate-500">卡</span>
                </div>
              </div>
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] px-3 py-2">
                <div className="text-[11px] text-slate-400">累计任务总数</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-emerald-400">
                  {tasks.length} <span className="text-[11px] text-slate-500">条</span>
                </div>
              </div>
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] px-3 py-2">
                <div className="text-[11px] text-slate-400">平均端到端耗时</div>
                <div className="text-lg font-mono tabular-nums font-semibold text-amber-300">
                  {tasks.length === 0
                    ? 0
                    : Math.round(tasks.reduce((s, t) => s + t.totalLatencyMs, 0) / tasks.length)}{' '}
                  <span className="text-[11px] text-slate-500">ms</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* 3-Tier Satellite Proportion */}
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-2.5">
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <span className="font-medium text-slate-200">180 颗星三类节点占比构成</span>
                  <span className="text-slate-500">总数严格 = 180</span>
                </div>
                <div className="h-28 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={tierChartData} layout="vertical" margin={{ top: 2, right: 18, left: 10, bottom: 0 }}>
                      <CartesianGrid stroke="#17243A" strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" domain={[0, 180]} tick={{ fill: '#64748B', fontSize: 9 }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={70} tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B111C',
                          borderColor: '#243652',
                          fontSize: '11px',
                          borderRadius: '4px',
                        }}
                      />
                      <Bar dataKey="count" name="卫星数" radius={[0, 3, 3, 0]} isAnimationActive={false}>
                        {tierChartData.map((d) => (
                          <Cell key={d.name} fill={d.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Heterogeneous Hardware Task Count & Avg Latency */}
              <div className="rounded bg-[#0F1726] border border-[#1E2C44] p-2.5">
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <span className="font-medium text-slate-200">异构硬件任务计数与平均耗时</span>
                  <span className="text-slate-500">任务数 / ms</span>
                </div>
                <div className="h-28 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={hwStats} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                      <CartesianGrid stroke="#17243A" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="vendor" tick={{ fill: '#94A3B8', fontSize: 9.5 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: '#64748B', fontSize: 9 }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B111C',
                          borderColor: '#243652',
                          fontSize: '11px',
                          borderRadius: '4px',
                        }}
                      />
                      <Bar dataKey="count" name="任务数" fill="#22D3EE" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="avgMs" name="平均耗时 ms" fill="#F59E0B" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'selfcheck' && (
          <div className="h-full overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#0D1524] border-b border-[#1E2C44] text-[11px] text-slate-400">
                <tr>
                  <th className="py-2 px-3 font-medium">检查类别</th>
                  <th className="py-2 px-3 font-medium">自检项</th>
                  <th className="py-2 px-3 font-medium">目标要求</th>
                  <th className="py-2 px-3 font-medium">当前状态值</th>
                  <th className="py-2 px-3 font-medium">结果</th>
                  <th className="py-2 px-3 font-medium hidden xl:table-cell">说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {selfChecks.map((item) => (
                  <tr key={item.id} className="hover:bg-[#0F1726]/60">
                    <td className="py-2 px-3 text-[11px] text-slate-400 whitespace-nowrap">
                      {item.category === 'hardware'
                        ? '硬件资源'
                        : item.category === 'mapping'
                          ? '资源映射'
                          : item.category === 'simulation'
                            ? '仿真计算'
                            : '接口合规'}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-100 whitespace-nowrap">{item.title}</td>
                    <td className="py-2 px-3 text-slate-300">{item.expectation}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-cyan-300 whitespace-nowrap">
                      {item.currentValue}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {item.status === 'passed' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          通过
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          注意
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-slate-400 hidden xl:table-cell">
                      {item.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
