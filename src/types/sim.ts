export type SatelliteTier = 'physical' | 'vm' | 'software';

export type PhysicalCardType = 'MR-100' | 'GS30';

export type ComputeVendor =
  | '昇腾 NPU'
  | '天数 MR-100'
  | '登临 GS30'
  | '虚拟化 VM'
  | 'NVIDIA PC'
  | '安卓终端';

export type GroundNodeId = 'dc-bj' | 'gw-bj' | 'gw-sy' | 'gw-ks';

export type TerminalId = 'term-uav' | 'term-pc' | 'term-phone';

export interface GroundNode {
  id: GroundNodeId;
  name: string;
  shortName: string;
  kind: 'datacenter' | 'gateway';
  lat: number;
  lon: number;
  roleDesc: string;
  // Dynamic for datacenter based on serverCount (1 or 2)
  serverCount?: 1 | 2;
  npuCards?: number;
  computeUtil: number;
  memoryUtil: number;
  queueDepth: number;
  status: 'online' | 'overloaded';
}

export interface VmBinding {
  hostName: string;
  instanceName: string;
  internalIp: string;
  deployedService: string;
  vcpu: number;
  memoryGb: number;
}

export interface PhysicalBinding {
  boardId: string;
  cardType: PhysicalCardType;
  vendorLabel: '天数 MR-100' | '登临 GS30';
  slotInfo: string;
  internalIp: string;
  deployedService: string;
  powerLimitW: number;
  memoryGb: number;
}

export interface SatelliteBase {
  id: string; // e.g. SAT-P1-01
  numericIndex: number; // 0..179
  plane: number; // 1..6
  slot: number; // 1..30
  raanDeg: number; // Right Ascension of Ascending Node
  meanAnomaly0Deg: number; // Initial phase
  inclinationDeg: number;
  altitudeKm: number;
  // Tier & hardware bindings
  tier: SatelliteTier;
  physicalBinding?: PhysicalBinding;
  vmBinding?: VmBinding;
  // Runtime telemetry (for compute-capable nodes)
  computeUtil: number;
  memoryUtil: number;
  tempC: number;
  powerW: number;
  queueDepth: number;
  // Runtime ephemeris updated every simulation tick
  lat: number;
  lon: number;
  altKm: number;
  visibleToGroundIds: GroundNodeId[];
  bestGroundId: GroundNodeId | null;
  bestGroundElevDeg: number;
  bestGroundDistKm: number;
}

export interface VisibilityFilter {
  physical: boolean;
  vm: boolean;
  software: boolean;
  links: boolean;
}

export interface LinkMetrics {
  nodeAId: string;
  nodeBId: string;
  distanceKm: number;
  elevationDeg: number; // -90..90 (for sat-ground), or 90 for ISL
  inWindow: boolean;
  rateMbps: number;
  latencyMs: number;
  lossPct: number;
  broken: boolean;
}

export interface VisibleWindow {
  startSec: number;
  endSec: number;
  startLabel: string;
  endLabel: string;
  durationSec: number;
  peakElevationDeg: number;
  peakRateMbps: number;
  minLatencyMs: number;
}

export interface LinkCurvePoint {
  timeSec: number;
  timeLabel: string;
  rateMbps: number;
  latencyMs: number | null;
  elevationDeg: number;
  inWindow: number;
}

export type StationFilterMode = 'current' | 'future95' | 'all';

export interface StationSatSummary {
  sat: SatelliteBase;
  currentMetrics: LinkMetrics;
  nextPassOffsetSec: number | null; // 0 if currently visible, >0 if upcoming in 95 min, null if none
  peakRateIn95: number;
  minLatencyIn95: number | null;
  peakElevIn95: number;
}

export interface AerialCaptureCard {
  id: string;
  title: string;
  location: string;
  capturedAtLabel: string;
  resolution: string;
  flightInfo: string;
  sceneType: 'capsize' | 'liferaft' | 'debris';
  targetSummary: string;
  sizeMb: number;
}

export type PcWindowMode = 'collab' | 'offline';

export interface PhoneSurvivalPreset {
  id: string;
  title: string;
  location: string;
  inputMode: string;
  rawSummary: string;
  compressedSummary: string;
  payloadKb: number;
  rawSizeLabel: string;
  promptSnippet: string;
  rescueAdviceHint: string;
}

export type SubmitMode = 'auto' | 'manual';

export interface TraceStep {
  index: number;
  title: string;
  moduleName: string;
  nodeId: string;
  nodeLabel: string;
  hardwareLabel: string;
  durationMs: number;
  status: 'pending' | 'running' | 'success' | 'rescheduled' | 'failed';
  detail: string;
  evidence?: string;
}

export interface TaskRecord {
  traceId: string;
  terminalId: TerminalId;
  terminalName: string;
  title: string;
  submitMode: SubmitMode;
  targetNodeId: string;
  targetNodeName: string;
  hardwareLabel: ComputeVendor;
  modelName: string;
  createdAtSimSec: number;
  createdAtLabel: string;
  routeNodeIds: string[]; // e.g. ['term-uav', 'SAT-P2-08', 'gw-sy']
  status: 'running' | 'completed' | 'rescheduled_completed' | 'retrying' | 'failed';
  progress: number; // 0..1
  windowRateMbps: number;
  windowLatencyMs: number;
  totalLatencyMs: number;
  computeLatencyMs: number;
  transmissionLatencyMs: number;
  reroutedReason?: string;
  kgEvidence: string;
  aerialCard?: AerialCaptureCard;
  pcWindowMode?: PcWindowMode;
  phonePreset?: PhoneSurvivalPreset;
  steps: TraceStep[];
}

export interface SelfCheckItem {
  id: string;
  category: 'hardware' | 'mapping' | 'simulation' | 'interface';
  title: string;
  expectation: string;
  currentValue: string;
  status: 'passed' | 'warning';
  note: string;
}

export interface SimSnapshot {
  exportedAt: string;
  title: string;
  simTimeSec: number;
  simClock: string;
  budget: {
    ascendServers: 1 | 2;
    ascendNpuCards: number;
    physicalBoards: 2 | 4;
    vmSatCount: number;
    softwareSatCount: number;
  };
  faultedLinks: string[];
  recentTasks: TaskRecord[];
}
