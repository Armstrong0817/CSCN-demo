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

export type LinkMode = 'ground_relay' | 'sat_access';

export type LinkProfileId =
  | 'phone_sat'
  | 'drone_sat'
  | 'pc_sat'
  | 'gw_sat'
  | 'ground_relay';

export interface LinkProfileDef {
  id: LinkProfileId;
  label: string;
  shortLabel: string;
  peakUpMbps: number;
  peakDownMbps: number;
  baseOverheadMs: number;
  lowElevPenaltyMs: number;
  baseLossPct: number;
  lowElevLossPct: number;
  description: string;
}

export interface LinkMetrics {
  nodeAId: string;
  nodeBId: string;
  distanceKm: number;
  elevationDeg: number; // -90..90 (for sat-ground), or 90 for ISL
  inWindow: boolean;
  // Asymmetric physical link model
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  uplinkMbps: number;
  downlinkMbps: number;
  oneWayPropMs: number;
  rttMs: number;
  packetLossPct: number;
  // Backward-compatible aliases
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
  peakUplinkMbps: number;
  peakDownlinkMbps: number;
  minLatencyMs: number;
  minRttMs: number;
  minPacketLossPct: number;
}

export interface LinkCurvePoint {
  timeSec: number;
  timeLabel: string;
  rateMbps: number;
  uplinkMbps: number;
  downlinkMbps: number;
  latencyMs: number | null;
  rttMs: number | null;
  packetLossPct: number;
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
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  uplinkMbps: number;
  downlinkMbps: number;
  oneWayPropMs: number;
  rttMs: number;
  packetLossPct: number;
  prestageStatus: ServiceDeployPhase;
  totalLatencyMs: number;
  computeLatencyMs: number;
  transmissionLatencyMs: number;
  reroutedReason?: string;
  kgEvidence: string;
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

export type PlatformViewMode = 'sim' | 'services' | 'scheduler';

export type ServiceCategory = 'vision' | 'detection' | 'analysis' | 'relay';

export interface SatelliteServiceDef {
  id: string;
  code: string;
  name: string;
  category: ServiceCategory;
  description: string;
  imageRef: string;
  supportedNodeKinds: Array<'physical' | 'vm' | 'ground'>;
  minMemoryGb: number;
  estimatedLatencyMs: number;
  defaultPort: number;
  inputFormat: string;
  outputFormat: string;
  typicalSizeMb: number;
  enabled: boolean;
}

export type SmartPolicyId = 'latency' | 'onboard_first' | 'reuse_service' | 'balanced';

export interface SchedulerRequest {
  id: string;
  clientId: string;
  clientType: 'uav' | 'pc' | 'mobile' | 'custom';
  lat: number;
  lon: number;
  serviceId: string;
  serviceName: string;
  startSec: number;
  endSec: number;
  startLabel: string;
  endLabel: string;
  frameSizeMb: number;
  requestedAtSimSec: number;
  requestedAtLabel: string;
}

export interface ResourceCandidate {
  nodeId: string;
  nodeLabel: string;
  nodeKind: 'physical' | 'vm' | 'software' | 'ground';
  hardwareLabel: string;
  internalIp: string;
  memoryGb: number;
  deployable: boolean;
  meetsHardwareReq: boolean;
  inWindowNow: boolean;
  windowStartSec: number;
  windowEndSec: number;
  windowStartLabel: string;
  windowEndLabel: string;
  overlapStartSec: number;
  overlapEndSec: number;
  overlapStartLabel: string;
  overlapEndLabel: string;
  durationSec: number;
  overlapRatioPct: number;
  waitMinutes: number;
  peakElevationDeg: number;
  minDistanceKm: number;
  // Asymmetric link & semantic fields
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  peakRateMbps: number;
  peakUplinkMbps: number;
  peakDownlinkMbps: number;
  oneWayPropMs: number;
  minLatencyMs: number;
  minRttMs: number;
  minPacketLossPct: number;
  computeUtil: number;
  hasExistingService: boolean;
  existingServiceName: string;
  prestageStatus: ServiceDeployPhase;
  gwVisibleNow: boolean;
  visibleGwId?: GroundNodeId;
  visibleGwName?: string;
  nextGwPassSec?: number | null;
  nextGwPassName?: string;
  linkFaulted: boolean;
  scores: {
    passTimeliness: number;
    linkQuality: number;
    hardwareFit: number;
    reuseBonus: number;
    loadBalance: number;
    total: number;
  };
}

export type ServiceDeployPhase =
  | 'unprepared'
  | 'waiting_gw_window'
  | 'prestaging_via_gw'
  | 'starting_container'
  | 'health_checking'
  | 'ready';

export interface DeployedServiceRecord {
  id: string;
  requestId: string;
  nodeId: string;
  nodeLabel: string;
  nodeKind: 'physical' | 'vm' | 'ground';
  hardwareLabel: string;
  serviceId: string;
  serviceName: string;
  imageRef: string;
  mode: 'deploy_new' | 'call_existing';
  dispatchType: 'manual' | 'smart';
  phase: ServiceDeployPhase;
  phaseProgress: number; // 0..100
  deployedAtSimSec: number;
  deployedAtLabel: string;
  windowStartSec: number;
  windowEndSec: number;
  windowStartLabel: string;
  windowEndLabel: string;
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  peakRateMbps: number;
  uplinkMbps: number;
  downlinkMbps: number;
  oneWayPropMs: number;
  minLatencyMs: number;
  rttMs: number;
  packetLossPct: number;
  gwNodeId?: GroundNodeId;
  gwNodeName?: string;
  nextGwPassSec?: number | null;
  nextGwPassName?: string;
  isPreExisting?: boolean;
  endpointLabel: string;
}

export interface ClientTransferRecord {
  id: string;
  serviceInstanceId: string;
  serviceName: string;
  nodeId: string;
  nodeLabel: string;
  clientId: string;
  frameLabel: string;
  inputSizeMb: number;
  outputSizeKb: number;
  linkMode: LinkMode;
  linkProfile: LinkProfileId;
  uplinkRateMbps: number;
  downlinkRateMbps: number;
  oneWayPropMs: number;
  rttMs: number;
  packetLossPct: number;
  uploadTimeMs: number;
  inferenceMs: number;
  totalMs: number;
  sentAtLabel: string;
  resultSummary: string;
  targetCoord: string;
  prestageStatus: ServiceDeployPhase;
  status: 'transferring' | 'processing' | 'done';
  progress: number; // 0..100
}


