import { AerialCaptureCard, GroundNode, PhoneSurvivalPreset, TerminalId } from '../types/sim';

export const TOTAL_SATELLITES = 180;
export const ORBIT_PLANES = 6;
export const SATS_PER_PLANE = 30;
export const ORBIT_PERIOD_SEC = 5700; // ~95 min LEO orbit
export const ORBIT_ALTITUDE_KM = 550;
export const MAX_VIS_DISTANCE_KM = 2200; // LEO 550km typical slant range threshold
export const MIN_ELEVATION_DEG = 10;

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
    name: '公海搜救无人机',
    shortName: '搜救无人机',
    hardwareLabel: '机载飞控 / 光学+热红外吊舱',
    lat: 14.8,
    lon: 113.6,
    defaultTask: '公海遇难船只搜寻与目标识别',
    modelLocal: '机载航拍切片编码压缩',
    modelCloud: '验证基准海面目标检测-YOLO-B',
  },
  'term-pc': {
    name: '远洋搜救指挥船',
    shortName: '搜救指挥船',
    hardwareLabel: '船载 NVIDIA RTX 4080 16GB',
    lat: 15.4,
    lon: 114.2,
    defaultTask: '卫星切片复核与遇难船只漂移推演',
    modelLocal: '验证基准漂移推演与复核-7B (Local-FP16)',
    modelCloud: '验证基准跨星态势研判-13B',
  },
  'term-phone': {
    name: '野外无信号求救手机',
    shortName: '野外求救手机',
    hardwareLabel: 'Android 端侧 NPU + 卫星窄带直连',
    lat: 38.6,
    lon: 88.4,
    defaultTask: '野外无信号生存求助',
    modelLocal: '端侧轻量筛图/压缩/语音转写-1.5B (Int4)',
    modelCloud: '验证基准应急生存大模型 (昇腾)',
  },
};

export const AERIAL_PRESETS: Omit<AerialCaptureCard, 'id' | 'capturedAtLabel'>[] = [
  {
    title: '远海倾覆渔船线索抓拍',
    location: '南海洋面 · 14.82°N, 113.64°E',
    resolution: '4096 × 2160 · RGB+IR',
    flightInfo: '航时 01:42 · 航高 180m',
    sceneType: 'capsize',
    targetSummary: '识别海面疑似遇难船只、救生筏与漂浮残骸目标',
    sizeMb: 7.8,
  },
  {
    title: '漂浮救生筏群识别抓拍',
    location: '东海远海 · 28.15°N, 125.42°E',
    resolution: '3840 × 2160 · JPG',
    flightInfo: '航时 02:05 · 航高 150m',
    sceneType: 'liferaft',
    targetSummary: '识别海面疑似遇难船只、救生筏与漂浮残骸目标',
    sizeMb: 6.2,
  },
  {
    title: '油污带与疑似残骸定位',
    location: '南海东部远海 · 16.38°N, 116.28°E',
    resolution: '4096 × 2160 · 多光谱+JPG',
    flightInfo: '航时 01:18 · 航高 220m',
    sceneType: 'debris',
    targetSummary: '识别海面疑似遇难船只、救生筏与漂浮残骸目标',
    sizeMb: 8.9,
  },
];

export const PHONE_SURVIVAL_PRESETS: PhoneSurvivalPreset[] = [
  {
    id: 'desert-lost',
    title: '荒漠/戈壁迷路与饮水物资求助',
    location: '塔克拉玛干边缘 · 38.62°N, 88.41°E',
    inputMode: '随拍地形与装备照片',
    rawSummary: '原始地形+水壶装备照 4.8 MB',
    compressedSummary: '端侧筛图裁剪 + 语义摘要 62 KB',
    payloadKb: 62,
    rawSizeLabel: '4.8 MB',
    promptSnippet: '无地面信号，剩余饮水约 800ml，四周沙丘地形，请求行进方向与节水建议。',
    rescueAdviceHint: '建议原地避阳待援、优先朝低洼干河床标定特征点并开启间隔信标。',
  },
  {
    id: 'mountain-injury',
    title: '深山蛇咬/外伤现场应急处理',
    location: '横断山脉无人区 · 29.18°N, 99.64°E',
    inputMode: '语音转文字摘要 + 伤口初筛照片',
    rawSummary: '原始语音 1.2 MB + 伤口原图 3.6 MB',
    compressedSummary: '语音转写 148 B + 初筛切片 48 KB',
    payloadKb: 48,
    rawSizeLabel: '4.8 MB',
    promptSnippet: '小腿外侧疑似被蛇咬伤，已出现局部肿胀，无信号求急救步骤与后送协调。',
    rescueAdviceHint: '保持伤肢低于心脏、制动减少跑动、标记肿胀边界并等待卫星回传指引。',
  },
  {
    id: 'plateau-hypothermia',
    title: '高原失温/恶劣天气避险指导',
    location: '青藏腹地牧道 · 34.45°N, 92.36°E',
    inputMode: '低带宽文本 + 环境状态上报',
    rawSummary: '原始传感轨迹 + 气象抓拍 2.1 MB',
    compressedSummary: '端侧压包文本 + 状态码 1.2 KB',
    payloadKb: 1.2,
    rawSizeLabel: '2.1 MB',
    promptSnippet: '海拔 4620m，大风降雪气温 -9℃，同伴出现寒战嗜睡，请求失温处置指引。',
    rescueAdviceHint: '立即隔风保暖、更换湿衣、补充温热糖水，禁止剧烈揉搓四肢。',
  },
];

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
