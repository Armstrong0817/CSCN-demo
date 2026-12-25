import {
  GroundNode,
  LinkProfileDef,
  LinkProfileId,
  SatelliteServiceDef,
  SchedulerRequest,
  TerminalId,
} from '../types/sim';

export const TOTAL_SATELLITES = 180;
export const ORBIT_PLANES = 6;
export const SATS_PER_PLANE = 30;
export const ORBIT_PERIOD_SEC = 5700; // ~95 min LEO orbit
export const ORBIT_ALTITUDE_KM = 550;
export const MAX_VIS_DISTANCE_KM = 2200; // LEO 550km typical slant range threshold
export const MIN_ELEVATION_DEG = 10;

export const RAIN_WEATHER_FACTOR = 0.6;
export const RAIN_LOSS_BONUS_PCT = 2.5;

export const LINK_PROFILES: Record<LinkProfileId, LinkProfileDef> = {
  phone_sat: {
    id: 'phone_sat',
    label: '移动终端直连（用户接入）',
    shortLabel: '手机直连',
    peakUpMbps: 2.0,
    peakDownMbps: 5.0,
    baseOverheadMs: 30,
    lowElevPenaltyMs: 35,
    baseLossPct: 1.0,
    lowElevLossPct: 5.0,
    description: '典型上行 0.2~2.0 / 下行 0.5~5.0 Mbps，RTT 35~85 ms',
  },
  drone_sat: {
    id: 'drone_sat',
    label: '无人机终端（用户接入）',
    shortLabel: '无人机接入',
    peakUpMbps: 30,
    peakDownMbps: 80,
    baseOverheadMs: 20,
    lowElevPenaltyMs: 25,
    baseLossPct: 0.5,
    lowElevLossPct: 3.0,
    description: '典型上行 5~30 / 下行 15~80 Mbps，RTT 25~65 ms',
  },
  pc_sat: {
    id: 'pc_sat',
    label: 'PC 终端（用户接入）',
    shortLabel: 'PC 接入',
    peakUpMbps: 40,
    peakDownMbps: 200,
    baseOverheadMs: 20,
    lowElevPenaltyMs: 25,
    baseLossPct: 0.3,
    lowElevLossPct: 2.5,
    description: '典型上行 10~40 / 下行 50~200 Mbps，RTT 25~60 ms',
  },
  gw_sat: {
    id: 'gw_sat',
    label: '信关站馈电/部署链路',
    shortLabel: '信关馈电',
    peakUpMbps: 600,
    peakDownMbps: 600,
    baseOverheadMs: 15,
    lowElevPenaltyMs: 15,
    baseLossPct: 0.1,
    lowElevLossPct: 1.0,
    description: '典型上下行 150~600 Mbps，RTT 20~50 ms',
  },
  ground_relay: {
    id: 'ground_relay',
    label: '地面网络中转直达',
    shortLabel: '地面中转',
    peakUpMbps: 150,
    peakDownMbps: 320,
    baseOverheadMs: 18,
    lowElevPenaltyMs: 0,
    baseLossPct: 0.2,
    lowElevLossPct: 0,
    description: '稳定基线：上行 50~200 / 下行 100~500 Mbps，RTT 15~40 ms',
  },
};

export function clientTypeToLinkProfile(
  clientType: SchedulerRequest['clientType']
): LinkProfileId {
  if (clientType === 'mobile') return 'phone_sat';
  if (clientType === 'pc') return 'pc_sat';
  return 'drone_sat';
}

export function terminalIdToLinkProfile(terminalId: TerminalId): LinkProfileId {
  if (terminalId === 'term-phone') return 'phone_sat';
  if (terminalId === 'term-pc') return 'pc_sat';
  return 'drone_sat';
}

export function createInitialGroundNodes(ascendServers: 1 | 2): GroundNode[] {
  return [
    {
      id: 'dc-bj',
      name: '北京地面中心（昇腾集群）',
      shortName: '北京地面中心',
      kind: 'datacenter',
      lat: 39.9,
      lon: 116.4,
      roleDesc: '承担基座统筹、模型开发部署、知识图谱检索与地面侧大模型协同推理。',
      serverCount: ascendServers,
      npuCards: ascendServers * 4,
      computeUtil: ascendServers === 2 ? 28 : 44,
      memoryUtil: ascendServers === 2 ? 36 : 51,
      queueDepth: 1,
      status: 'online',
    },
    {
      id: 'gw-bj',
      name: '北京信关站',
      shortName: '北京信关站',
      kind: 'gateway',
      lat: 40.3,
      lon: 116.9,
      roleDesc: '华北核心馈电信关站，负责过境卫星状态汇聚与星地高速链路转发。',
      computeUtil: 31,
      memoryUtil: 38,
      queueDepth: 0,
      status: 'online',
    },
    {
      id: 'gw-sy',
      name: '三亚信关站',
      shortName: '三亚信关站',
      kind: 'gateway',
      lat: 18.3,
      lon: 109.5,
      roleDesc: '南海低纬信关站，保障南向海洋与低纬航线过境卫星接入。',
      computeUtil: 25,
      memoryUtil: 34,
      queueDepth: 0,
      status: 'online',
    },
    {
      id: 'gw-ks',
      name: '喀什信关站',
      shortName: '喀什信关站',
      kind: 'gateway',
      lat: 39.5,
      lon: 76.0,
      roleDesc: '西部高原信关站，扩展西北过境可见弧段并降低欧亚方向接力时延。',
      computeUtil: 22,
      memoryUtil: 30,
      queueDepth: 0,
      status: 'online',
    },
  ];
}

export const TERMINAL_META: Record<
  TerminalId,
  {
    name: string;
    shortName: string;
    hardwareLabel: string;
    lat: number;
    lon: number;
    defaultTask: string;
    modelLocal: string;
    modelCloud: string;
  }
> = {
  'term-uav': {
    name: '无人机终端',
    shortName: '无人机终端',
    hardwareLabel: '机载采集与图传端',
    lat: 30.0,
    lon: 120.0,
    defaultTask: '服务申请任务',
    modelLocal: '端侧采集编码',
    modelCloud: '基准验证推理服务',
  },
  'term-pc': {
    name: 'PC 计算终端',
    shortName: 'PC 终端',
    hardwareLabel: '本地 GPU 工作站',
    lat: 39.9,
    lon: 116.4,
    defaultTask: '服务申请任务',
    modelLocal: '本地推理服务',
    modelCloud: '基准验证推理服务',
  },
  'term-phone': {
    name: '移动终端',
    shortName: '移动终端',
    hardwareLabel: '端侧 NPU 终端',
    lat: 31.2,
    lon: 121.5,
    defaultTask: '服务申请任务',
    modelLocal: '端侧轻量压缩',
    modelCloud: '基准验证推理服务',
  },
};

export const DEFAULT_SATELLITE_SERVICES: SatelliteServiceDef[] = [
  {
    id: 'svc-img-proc',
    code: 'IMG-PROC',
    name: '图像处理',
    category: 'vision',
    description: '对原始可见光或热红外图像执行辐射校正、去噪增强、感兴趣区域裁剪与编码输出。',
    imageRef: 'registry.satbase.local/vision/img-proc:v1.2',
    supportedNodeKinds: ['physical', 'vm', 'ground'],
    minMemoryGb: 4,
    estimatedLatencyMs: 92,
    defaultPort: 8441,
    inputFormat: 'RGB / IR 图像帧',
    outputFormat: '处理后图像 / 目标切片',
    typicalSizeMb: 6.5,
    enabled: true,
  },
  {
    id: 'svc-fire-detect',
    code: 'FIRE-DET',
    name: '火点检测',
    category: 'detection',
    description: '基于热红外与可见光双通道特征识别异常高温火点与烟羽区域，输出告警坐标与置信度。',
    imageRef: 'registry.satbase.local/detect/fire-det:v2.0',
    supportedNodeKinds: ['physical', 'vm', 'ground'],
    minMemoryGb: 6,
    estimatedLatencyMs: 108,
    defaultPort: 8442,
    inputFormat: 'RGB + 热红外双波段帧',
    outputFormat: '火点坐标列表 / 告警切片',
    typicalSizeMb: 8.2,
    enabled: true,
  },
  {
    id: 'svc-obj-detect',
    code: 'OBJ-DET',
    name: '目标检测',
    category: 'detection',
    description: '通用遥感与航拍目标识别推理服务，支持多类别目标定位、框选及轻量摘要回传。',
    imageRef: 'registry.satbase.local/detect/obj-det:v1.8',
    supportedNodeKinds: ['physical', 'ground'],
    minMemoryGb: 12,
    estimatedLatencyMs: 96,
    defaultPort: 8443,
    inputFormat: '高分辨率图像帧',
    outputFormat: '目标框 + 坐标 + 置信度',
    typicalSizeMb: 7.8,
    enabled: true,
  },
  {
    id: 'svc-slice-review',
    code: 'SLICE-REV',
    name: '切片复核',
    category: 'analysis',
    description: '对多帧目标切片执行高置信度二次复核、跨时相变化比对与态势聚合输出。',
    imageRef: 'registry.satbase.local/analysis/slice-review:v1.1',
    supportedNodeKinds: ['physical', 'ground'],
    minMemoryGb: 16,
    estimatedLatencyMs: 125,
    defaultPort: 8444,
    inputFormat: '多帧切片包',
    outputFormat: '复核结果与态势摘要',
    typicalSizeMb: 4.5,
    enabled: true,
  },
  {
    id: 'svc-cloud-analysis',
    code: 'MET-CLOUD',
    name: '气象云图分析',
    category: 'analysis',
    description: '分析区域云团覆盖率、云顶亮温与对流趋势，为终端航路或观测窗口提供参考。',
    imageRef: 'registry.satbase.local/analysis/met-cloud:v1.0',
    supportedNodeKinds: ['vm', 'ground'],
    minMemoryGb: 4,
    estimatedLatencyMs: 140,
    defaultPort: 8445,
    inputFormat: '多光谱云图帧',
    outputFormat: '云量栅格与态势JSON',
    typicalSizeMb: 5.0,
    enabled: true,
  },
  {
    id: 'svc-nb-relay',
    code: 'NB-RELAY',
    name: '窄带数据中继',
    category: 'relay',
    description: '对低带宽终端上送的压缩报文、文本摘要或传感遥测进行汇聚、缓存与星地透明转发。',
    imageRef: 'registry.satbase.local/relay/nb-relay:v1.4',
    supportedNodeKinds: ['physical', 'vm', 'ground'],
    minMemoryGb: 2,
    estimatedLatencyMs: 28,
    defaultPort: 8446,
    inputFormat: '压缩报文 / 遥测流',
    outputFormat: '转发确认 / 下行回执',
    typicalSizeMb: 0.1,
    enabled: true,
  },
];

export const SERVICE_CATEGORY_LABEL: Record<SatelliteServiceDef['category'], string> = {
  vision: '图像处理',
  detection: '智能检测',
  analysis: '综合分析',
  relay: '链路中继',
};

export const VM_SERVICES_POOL = [
  '星载路由转发代理 + 轻量检测',
  '遥测特征摘要 + 知识缓存节点',
  '边缘目标初筛服务 (ONNX-CPU)',
  '时延敏感消息中继 + 缓存补传',
];

// Simplified low-detail world landmass polygons [lon, lat] for crisp 2D equirectangular canvas rendering
export const WORLD_POLYGONS: Array<Array<[number, number]>> = [
  // North America
  [
    [-168, 65], [-162, 70], [-138, 70], [-125, 70], [-95, 72], [-80, 62],
    [-64, 60], [-55, 52], [-68, 44], [-75, 36], [-80, 25], [-84, 30],
    [-95, 29], [-97, 22], [-87, 21], [-83, 10], [-78, 8], [-82, 8],
    [-92, 14], [-105, 20], [-112, 31], [-124, 42], [-130, 54], [-148, 61], [-162, 58],
  ],
  // Greenland
  [
    [-44, 60], [-20, 70], [-18, 80], [-42, 83], [-60, 81], [-70, 76], [-54, 66],
  ],
  // South America
  [
    [-78, 10], [-62, 11], [-50, 1], [-35, -6], [-38, -14], [-41, -22],
    [-48, -28], [-53, -34], [-62, -42], [-68, -54], [-75, -50], [-72, -35],
    [-71, -18], [-81, -5], [-79, 4],
  ],
  // Europe + Asia (Eurasia)
  [
    [-9, 37], [-9, 43], [-2, 48], [5, 52], [10, 58], [5, 62], [18, 70],
    [32, 70], [45, 68], [62, 70], [82, 73], [108, 76], [135, 72], [160, 70],
    [175, 66], [162, 58], [156, 51], [142, 54], [136, 44], [129, 38], [126, 35],
    [122, 40], [118, 38], [122, 31], [118, 24], [110, 20], [108, 12], [102, 13],
    [104, 1], [100, 5], [97, 16], [90, 22], [82, 16], [77, 8], [72, 20],
    [66, 25], [57, 25], [48, 30], [50, 24], [43, 12], [35, 30], [36, 36],
    [27, 38], [22, 38], [14, 41], [12, 45], [5, 43], [0, 38],
  ],
  // Africa
  [
    [-17, 15], [-13, 28], [-6, 36], [10, 37], [15, 32], [25, 32], [33, 31],
    [43, 12], [51, 11], [41, -2], [40, -14], [35, -25], [27, -33], [18, -34],
    [14, -22], [12, -8], [8, 4], [-2, 5], [-12, 8],
  ],
  // UK & Ireland
  [
    [-6, 50], [2, 51], [1, 55], [-3, 58], [-6, 57],
  ],
  // Japan
  [
    [130, 31], [136, 34], [141, 36], [142, 41], [145, 44], [140, 44], [136, 37], [130, 33],
  ],
  // Taiwan & Hainan hints
  [[120.0, 22.0], [121.9, 22.8], [121.8, 25.2], [120.4, 24.4]],
  [[108.6, 18.2], [111.0, 18.6], [110.8, 20.1], [108.9, 19.6]],
  // Philippines
  [
    [120, 14], [123, 18], [126, 12], [125, 6], [122, 8], [120, 11],
  ],
  // Indonesia simplified
  [
    [96, 5], [105, -5], [116, -8], [124, -8], [119, -2], [109, 1], [101, 2],
  ],
  // Australia
  [
    [114, -22], [124, -17], [136, -12], [143, -12], [153, -26], [150, -37],
    [138, -36], [124, -33], [115, -34], [113, -27],
  ],
  // Madagascar
  [[44, -25], [47, -25], [50, -14], [47, -14], [44, -20]],
];

// Simplified China outline for gentle visual reference on Asia-Pacific & Global map
export const CHINA_OUTLINE: Array<[number, number]> = [
  [73.5, 39.2], [79.0, 41.2], [87.0, 49.0], [96.0, 43.0], [106.0, 42.2],
  [116.5, 45.2], [120.0, 52.8], [134.8, 48.2], [131.0, 42.6], [124.2, 40.0],
  [122.0, 37.5], [121.8, 31.2], [119.5, 25.0], [113.8, 22.2], [108.2, 21.5],
  [104.2, 22.5], [97.8, 24.0], [92.0, 27.6], [85.0, 28.4], [79.0, 31.5], [75.0, 36.2],
];

