/** 应用级共享类型：待办、环境（城市 + 天气），以及面板/聊天共用的 store 形状。 */

export type Todo = {
  id: string;
  text: string;
  /** 到期时刻（epoch ms）；null = 无期限、永不提醒。 */
  dueAt: number | null;
  done: boolean;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  /** 上次提醒时刻；改期限/重新打开会清空，让提醒重新排期。 */
  lastRemindedAt: number | null;
  /** 手动排序位置；全部为空时按到期自动排序。 */
  order?: number | null;
};

export type WeatherFacts = {
  city: string;
  temperatureC: number;
  apparentC: number;
  humidityPercent: number;
  windKph: number;
  code: number;
  summary: string;
  /** UAPI 给 `HH:mm` 或「N分钟前」；Open-Meteo 给本地 ISO 时刻。 */
  observedAt: string;
  precipitation?: number;
  aqi?: number;
  aqiCategory?: string;
};

export type ForecastHour = {
  time: string;
  temperatureC: number;
  code: number;
  summary: string;
  precipitationProbability?: number;
  precipitationMm?: number;
};

export type ForecastDay = {
  date: string;
  code: number;
  summary: string;
  temperatureMaxC: number;
  temperatureMinC: number;
  precipitationProbability?: number;
  precipitationMm?: number;
  windMaxKph?: number;
};

export type ForecastFacts = {
  hours: ForecastHour[];
  days: ForecastDay[];
  timezone: string;
};

export type AirQualityFacts = {
  usAqi?: number;
  pm25?: number;
  pm10?: number;
  category?: string;
};

export type WeatherAlert = {
  kind: string;
  level: string;
  title: string;
  detail: string;
};

export type EnvironmentFacts = {
  region?: string;
  city?: string;
  weather?: WeatherFacts;
  forecast?: ForecastFacts;
  air?: AirQualityFacts;
  alerts?: WeatherAlert[];
  alertsNote?: string;
};

export type TodoStore = {
  items: Todo[];
  pending: number;
  error: string;
  add: (text: string, dueAt: number | null) => Promise<boolean>;
  update: (
    id: string,
    patch: { text?: string; dueAt?: number | null },
    original?: Todo,
  ) => Promise<boolean>;
  toggle: (id: string) => void;
  remove: (id: string) => void;
  clearDone: () => void;
  /** 拖动排序：传入当前展示顺序的待办 id（只处理未完成项）。 */
  reorder: (ids: string[]) => void;
  /** 清掉手动排序，回到按到期时间。 */
  clearManualOrder: () => void;
  markReminded: (id: string, at: number) => void;
  /** 重新从磁盘读取（AI 工具改了待办后调用）。 */
  refresh: () => Promise<void>;
};

export type EnvironmentStore = {
  facts: EnvironmentFacts | null;
  /** 保存的城市覆盖；空串 = 按出口 IP 自动定位。 */
  city: string;
  loading: boolean;
  error: string;
  query: (options?: {
    fresh?: boolean;
    city?: string;
    ip?: boolean;
  }) => Promise<EnvironmentFacts | null>;
  /** 忽略已保存的城市，按出口 IP 检测一次，返回检测到的城市。 */
  detect: () => Promise<string | null>;
  /** 保存城市覆盖（空串 = 自动定位）并立即刷新。 */
  saveCity: (city: string) => Promise<boolean>;
  /** 强制刷新当前环境。 */
  refresh: () => void;
};

export type DiskStats = {
  name: string;
  mount: string;
  total: number;
  available: number;
};

export type GpuStats = {
  name: string;
  vendor: string;
  usage?: number;
  memoryUsed?: number;
  memoryTotal?: number;
};

export type SystemStats = {
  cpu: number;
  memoryUsed: number;
  memoryTotal: number;
  memoryPercent: number;
  swapUsed: number;
  swapTotal: number;
  uptime: number;
  disks: DiskStats[];
  gpus: GpuStats[];
  networkDownBps: number;
  networkUpBps: number;
  networkTotalReceived: number;
  networkTotalTransmitted: number;
};
