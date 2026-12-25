import React from 'react';
import { Play, Pause, Download, AlertTriangle, Globe2, Boxes, Layers } from 'lucide-react';
import { PlatformViewMode, VisibilityFilter } from '../types/sim';
import { ORBIT_PERIOD_SEC } from '../data/geoAndConfig';
import { formatSimClock } from '../engine/constellation';

interface TopControlBarProps {
  activePlatform: PlatformViewMode;
  onChangePlatform: (mode: PlatformViewMode) => void;
  serviceCount?: number;
  readyServiceCount?: number;
  simTimeSec: number;
  onScrubTime: (sec: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  speed: number;
  onChangeSpeed: (s: number) => void;
  ascendServers: 1 | 2;
  onChangeAscendServers: (n: 1 | 2) => void;
  physicalBoards: 2 | 4;
  onChangePhysicalBoards: (n: 2 | 4) => void;
  vmCount: number;
  softwareCount: number;
  onChangeVmCount: (n: number) => void;
  visibility: VisibilityFilter;
  onToggleVisibility: (key: keyof VisibilityFilter) => void;
  onExportSnapshot: () => void;
}

const SPEED_OPTIONS = [1, 5, 10, 60];

export const TopControlBar: React.FC<TopControlBarProps> = ({
  activePlatform,
  onChangePlatform,
  serviceCount,
  readyServiceCount = 0,
  simTimeSec,
  onScrubTime,
  isPlaying,
  onTogglePlay,
  speed,
  onChangeSpeed,
  ascendServers,
  onChangeAscendServers,
  physicalBoards,
  onChangePhysicalBoards,
  vmCount,
  softwareCount,
  onChangeVmCount,
  visibility,
  onToggleVisibility,
  onExportSnapshot,
}) => {
  const scrubbedVal = simTimeSec % ORBIT_PERIOD_SEC;

  return (
    <header className="shrink-0 bg-[#0B111C] border-b border-[#1E2C44]">
      {/* Row 1: Brand Title, Platform Tabs, Notice Tag, Time Controls, Snapshot Export */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 min-h-11 py-1.5">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <h1 className="text-[14px] md:text-[15px] font-semibold tracking-wide text-slate-100 whitespace-nowrap shrink-0">
            卫星互联网智能基座
          </h1>

          {/* Primary Dual-Platform Switcher */}
          <nav
            className="flex items-center h-7 bg-[#070B12] border border-[#22344F] rounded p-0.5 shrink-0"
            aria-label="平台视图切换"
          >
            <button
              onClick={() => onChangePlatform('sim')}
              className={`inline-flex items-center gap-1.5 h-full px-2.5 rounded-[2px] text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activePlatform === 'sim'
                  ? 'bg-cyan-500/20 text-cyan-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe2 className="w-3.5 h-3.5 shrink-0" />
              <span>仿真平台（180星）</span>
            </button>
            <button
              onClick={() => onChangePlatform('services')}
              className={`inline-flex items-center gap-1.5 h-full px-2.5 rounded-[2px] text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activePlatform === 'services'
                  ? 'bg-amber-500/20 text-amber-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              <span>卫星服务</span>
              {typeof serviceCount === 'number' && (
                <span className="font-mono text-[10px] text-amber-300/90 tabular-nums">
                  ({serviceCount})
                </span>
              )}
            </button>
            <button
              onClick={() => onChangePlatform('scheduler')}
              className={`inline-flex items-center gap-1.5 h-full px-2.5 rounded-[2px] text-[11.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activePlatform === 'scheduler'
                  ? 'bg-emerald-500/20 text-emerald-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>资源调度平台</span>
              {readyServiceCount > 0 && (
                <span className="font-mono text-[10px] text-emerald-300 tabular-nums">
                  ({readyServiceCount})
                </span>
              )}
            </button>
          </nav>

          <span className="hidden 2xl:inline-flex items-center gap-1 text-[11px] text-amber-200/90 whitespace-nowrap shrink-0">
            <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
            <span>模拟环境 · 验证用基准模型</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Clock */}
          <div className="hidden md:flex items-center gap-1.5 px-2.5 h-7 bg-[#070B12] border border-[#1E2C44] rounded text-xs font-mono tabular-nums text-cyan-300 whitespace-nowrap">
            <span className="text-[10px] font-sans text-slate-500">仿真时间</span>
            <span>T+{formatSimClock(simTimeSec)}</span>
          </div>

          <button
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isPlaying
                ? 'bg-[#141E30] border-cyan-500/40 text-cyan-200 hover:bg-[#19263D]'
                : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 hover:bg-cyan-500/30'
            }`}
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{isPlaying ? '暂停' : '播放'}</span>
          </button>

          <div
            className="flex items-center h-7 bg-[#070B12] border border-[#1E2C44] rounded p-0.5 shrink-0"
            role="group"
            aria-label="仿真倍速"
          >
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                onClick={() => onChangeSpeed(opt)}
                className={`h-full px-1.5 rounded-[2px] text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  speed === opt
                    ? 'bg-cyan-500/25 text-cyan-100 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt}×
              </button>
            ))}
          </div>

          <button
            onClick={onExportSnapshot}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded text-xs font-medium bg-[#142338] border border-cyan-500/40 text-cyan-100 hover:bg-[#192D47] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" />
            <span className="hidden sm:inline">导出快照</span>
          </button>
        </div>
      </div>

      {/* Row 2: Hardware Budget Controls, Timeline Scrubber & Layer Filter Checkboxes (shown in Simulation view) */}
      {activePlatform === 'sim' && (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-1.5 border-t border-[#162033] bg-[#080D16] text-[11px]">
        {/* Left: Budget Switches */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* Ascend Servers */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-slate-400 whitespace-nowrap">地面昇腾服务器</span>
            <div className="flex items-center bg-[#070B12] border border-[#1E2C44] rounded p-0.5">
              <button
                onClick={() => onChangeAscendServers(1)}
                className={`px-2 py-0.5 rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  ascendServers === 1
                    ? 'bg-violet-500/25 text-violet-200 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                1台(4卡)
              </button>
              <button
                onClick={() => onChangeAscendServers(2)}
                className={`px-2 py-0.5 rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  ascendServers === 2
                    ? 'bg-violet-500/25 text-violet-200 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                2台(8卡)
              </button>
            </div>
          </div>

          {/* Physical Boards */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-slate-400 whitespace-nowrap">星载板卡</span>
            <div className="flex items-center bg-[#070B12] border border-[#1E2C44] rounded p-0.5">
              <button
                onClick={() => onChangePhysicalBoards(2)}
                className={`px-2 py-0.5 rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  physicalBoards === 2
                    ? 'bg-amber-500/25 text-amber-200 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                2块
              </button>
              <button
                onClick={() => onChangePhysicalBoards(4)}
                className={`px-2 py-0.5 rounded-[2px] transition-colors whitespace-nowrap cursor-pointer ${
                  physicalBoards === 4
                    ? 'bg-amber-500/25 text-amber-200 font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                4块
              </button>
            </div>
          </div>

          {/* VM Slider */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-slate-400 whitespace-nowrap">VM 卫星</span>
            <input
              type="range"
              min={4}
              max={40}
              step={1}
              value={vmCount}
              onChange={(e) => onChangeVmCount(Number(e.target.value))}
              className="w-20 telemetry-slider"
              aria-label="虚拟机节点数量"
            />
            <span className="font-mono tabular-nums text-cyan-300 w-7">{vmCount}颗</span>
            <span className="text-slate-500 font-mono tabular-nums whitespace-nowrap hidden xl:inline">
              (软仿 {softwareCount})
            </span>
          </div>
        </div>

        {/* Center/Right: Orbital Timeline Scrubber */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-slate-400 whitespace-nowrap">轨道时间轴</span>
          <input
            type="range"
            min={0}
            max={ORBIT_PERIOD_SEC}
            step={15}
            value={Math.floor(scrubbedVal)}
            onChange={(e) => onScrubTime(Number(e.target.value))}
            className="w-24 sm:w-32 telemetry-slider"
            aria-label="轨道时间轴拖拽"
          />
          <span className="font-mono tabular-nums text-slate-300 w-[50px]">
            {formatSimClock(scrubbedVal).slice(0, 5)}
          </span>
        </div>

        {/* Right: Visibility Filter Checkboxes */}
        <div className="flex items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={visibility.physical}
              onChange={() => onToggleVisibility('physical')}
              className="accent-amber-400 rounded cursor-pointer"
            />
            <span>物理板卡</span>
          </label>
          <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={visibility.vm}
              onChange={() => onToggleVisibility('vm')}
              className="accent-cyan-400 rounded cursor-pointer"
            />
            <span>虚拟机</span>
          </label>
          <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={visibility.software}
              onChange={() => onToggleVisibility('software')}
              className="accent-slate-400 rounded cursor-pointer"
            />
            <span>纯软件仿真</span>
          </label>
          <label className="inline-flex items-center gap-1 text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={visibility.links}
              onChange={() => onToggleVisibility('links')}
              className="accent-cyan-400 rounded cursor-pointer"
            />
            <span>可见链路</span>
          </label>
        </div>
      </div>
      )}
    </header>
  );
};
