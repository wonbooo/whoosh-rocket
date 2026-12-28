import { create } from 'zustand';

export type CheckState =
  | '未检查'
  | '检查中'
  | '已是最新版'
  | '有可用更新'
  | '检查失败'
  | '安装失败'
  | '需手动更新'
  | '下载或校验失败'
  | '已下载，待安装'
  | '正在安装'
  | '安装程序已启动'
  | '已安装，待重启';
type Operation =
  | '连接'
  | '金蝶查询'
  | '金蝶写单'
  | '本机存储'
  | '应用更新'
  | '可选组件'
  | '授权';
type Step =
  | '读写'
  | '请求'
  | '检查'
  | '下载或校验'
  | '安装'
  | '重启'
  | '核单'
  | '解析'
  | '初始化';
type Reason =
  | '请检查网络和连接配置'
  | '请检查权限和返回结果'
  | '请重新登录'
  | '请重试或联系管理员'
  | '请检查存储空间和权限'
  | '请在原批次核实';
export type Issue = {
  time: string;
  operation: Operation;
  step: Step;
  reason: Reason;
  trace: string;
};
type Source = '检验' | '到货';
interface Diagnostics {
  lastQuery: string;
  sources: Partial<Record<Source, { at: string; ok: boolean }>>;
  check: { state: CheckState; at: string };
  issues: Issue[];
}
const empty = () => ({ lastQuery: '', sources: {}, issues: [] });
export const useDiagnostics = create<Diagnostics>(() => ({
  ...empty(),
  check: { state: '未检查', at: '' },
}));
export const resetDiagnostics = () => useDiagnostics.setState(empty());
const now = () => new Date().toISOString();
export function noteQuery() {
  useDiagnostics.setState({ lastQuery: now() });
}
export function noteSource(name: Source, ok: boolean) {
  useDiagnostics.setState((s) => ({
    sources: { ...s.sources, [name]: { at: now(), ok } },
  }));
}
export function noteUpdate(state: CheckState) {
  useDiagnostics.setState({ check: { state, at: now() } });
}
// 只接收固定分类。原始报错、请求、登录配置以及业务行均不能进入诊断记录。
export function noteIssue(operation: Operation, step: Step, reason: Reason) {
  const issue: Issue = {
    operation,
    step,
    reason,
    time: now(),
    trace: crypto.randomUUID().slice(0, 8),
  };
  useDiagnostics.setState((s) => ({
    issues: [issue, ...s.issues].slice(0, 40),
  }));
}
export function exportDiagnostics(
  version: string,
  licensed: boolean,
  connected: boolean,
) {
  const { lastQuery, sources, check, issues } = useDiagnostics.getState();
  return JSON.stringify(
    { version, licensed, connected, lastQuery, sources, check, issues },
    null,
    2,
  );
}
export function localTime(time: string) {
  return time
    ? new Date(time).toLocaleString('zh-CN', { hour12: false })
    : '暂无';
}
