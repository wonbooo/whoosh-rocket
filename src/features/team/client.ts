import { z } from 'zod';
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import {
  useKingdeeStore,
  connectionKey,
  normalizeServerUrl,
  assertGeneration,
} from '@/store/useKingdeeStore';

import { policySchema } from '../../../team/policy.mjs';
const id = z.string().uuid(),
  text = z.string().max(2048),
  n = z.number().int().nonnegative();
export const statuses = ['open', 'active', 'review', 'done'] as const;
export const stateName = {
  open: '待处理',
  active: '处理中',
  review: '待复核',
  done: '已完成',
};
export const roleName = {
  admin: '管理员',
  manager: '主管',
  member: '成员',
  viewer: '只读',
};
const role = z.enum(['admin', 'manager', 'member', 'viewer']);
const member = z.object({ id, name: text, role });
const task = z.object({
  id,
  title: text,
  owner: id,
  due: text,
  status: z.enum(statuses),
  progress: n.max(100),
  note: text,
  source: text.nullable(),
  version: n,
  at: text,
});
const board = z.object({
  id,
  title: text,
  kind: z.enum(['lab', 'dashboard']),
  author: id,
  version: n,
  at: text,
});
const lock = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  attempt: id,
  actor: id,
  kind: z.enum([
    'aftersale',
    'subcontract',
    'packaging',
    'purchase',
    'request',
  ]),
  action: z.enum(['create', 'submit', 'audit', 'push']),
  status: z.enum(['held', 'done', 'failed', 'unknown']),
  at: text,
});
export const currentState = z.object({
  revision: n,
  space: id,
  me: member.extend({ team: text }),
  access: z
    .object({
      member: id,
      version: n,
      quotaVersion: n,
      policy: policySchema,
      needs: z.boolean(),
    })
    .optional(),
  members: z.array(member.extend({ enabled: z.number() })),
  tasks: z.array(task),
  boards: z.array(board),
  locks: z.array(lock),
  summary: z.array(z.object({ status: z.enum(statuses), n, completed: n })),
  page: n,
  count: n,
  pageSize: n.positive(),
  lockPage: n,
  lockCount: n,
});
export const activity = z.object({
  events: z.array(
    z.object({
      name: text,
      seq: n,
      at: text,
      actor: text,
      action: text,
      note: text,
      subject: text,
    }),
  ),
});
export type Team = z.infer<typeof currentState>;
export type SharedTask = Team['tasks'][number];
export type Board = Team['boards'][number];
export type TeamLock = Team['locks'][number];
export const manages = (s: Team) =>
  s.me.role === 'admin' || s.me.role === 'manager';
export const useTeam = create<{
  data?: Team;
  endpoint: string;
  at?: number;
  message: string;
}>(() => ({ endpoint: '', message: '' }));
const envelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().max(300) }),
]);
export function teamEndpoint(input: string) {
  const raw = input.trim();
  const error =
    '请输入 HTTPS 服务根地址，或带端口的本机地址 http://127.0.0.1:9850';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(error);
  }
  if (
    !/^https?:\/\/[^/?#\\\s]+\/?$/i.test(raw) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        url.hostname === '127.0.0.1' &&
        url.port &&
        /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(raw))
    )
  )
    throw new Error(error);
  return url.origin;
}
export async function teamDigest(value: string) {
  if (!globalThis.crypto?.subtle)
    throw new Error('此环境无法计算团队标识，请在桌面或受保护的浏览器环境使用');
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}
export async function teamScope() {
  const s = useKingdeeStore.getState();
  if (!s.sessionId) return teamDigest('whoosh-team-demo');
  if (!s.orgId || !s.acctName || !normalizeServerUrl(s.serverUrl))
    throw new Error('请先确认账套及组织');
  return teamDigest(
    JSON.stringify([
      'whoosh-team-v1',
      normalizeServerUrl(s.serverUrl),
      s.acctName.trim().toLowerCase(),
      s.orgId,
    ]),
  );
}
type Login = {
  endpoint: string;
  token: string;
  scope: string;
  space?: string;
  generation: number;
};
let session: Login | undefined;
let sequence = 0;
let latest = 0;
export function disconnectTeam() {
  session = undefined;
  sequence++;
  latest++;
  useTeam.setState({
    endpoint: '',
    data: undefined,
    message: '',
    at: undefined,
  });
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) disconnectTeam();
});
const missing = '团队服务未确认结果，请刷新后核实';
export type View = {
  view?: 'mine' | 'open' | 'all' | 'review' | 'done';
  page?: number;
  lockPage?: number;
};
async function rpc(
  auth: Login,
  operation: string,
  payload: Record<string, unknown> = {},
) {
  assertGeneration(auth.generation);
  const { endpoint, token, scope, space } = auth;
  const request = { ...payload, operation, scope, space };
  const json = JSON.stringify(request);
  if (new TextEncoder().encode(json).byteLength > 1024 * 1024)
    throw new Error('共享配置超过 1 MB，请精简后重新分享');
  let value: unknown;
  try {
    if (isTauriRuntime()) {
      value = await invoke<unknown>('team_request', {
        endpoint,
        token,
        request,
      });
    } else {
      const c = new AbortController();
      const timeout = setTimeout(() => c.abort(), 16000);
      try {
        const result = await fetch(endpoint + '/api/team/v1', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token,
          },
          signal: c.signal,
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          body: json,
        });
        if (
          !result.body ||
          !result.headers.get('Content-Type')?.startsWith('application/json')
        )
          throw new Error();
        const reader = result.body.getReader();
        const decoder = new TextDecoder();
        let size = 0,
          body = '';
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 4 * 1024 * 1024) {
            await reader.cancel();
            throw new Error();
          }
          body += decoder.decode(part.value, { stream: true });
        }
        value = JSON.parse(body + decoder.decode());
        if (
          !result.ok &&
          !(
            value &&
            typeof value === 'object' &&
            'ok' in value &&
            value.ok === false
          )
        )
          throw new Error();
      } finally {
        clearTimeout(timeout);
      }
    }
  } catch {
    throw new Error(missing);
  }
  assertGeneration(auth.generation);
  const parsed = envelope.safeParse(value);
  if (!parsed.success) throw new Error(missing);
  if (!parsed.data.ok) throw new Error(parsed.data.error);
  return parsed.data.data;
}
export async function connectTeam(endpoint: string, value: string) {
  const token = value.trim();
  if (!/^wr_[0-9a-f]{64}$/.test(token))
    throw new Error('请填入团队服务发放的专用令牌');
  const generation = useKingdeeStore.getState().generation;
  const current = ++sequence;
  const auth: Login = {
    endpoint: teamEndpoint(endpoint),
    generation,
    token,
    scope: await teamScope(),
  };
  const data = currentState.parse(await rpc(auth, 'state'));
  if (sequence !== current) throw new Error('团队连接已变更');
  auth.space = data.space;
  session = auth;
  useTeam.setState({
    data,
    endpoint: auth.endpoint,
    at: Date.now(),
    message: '',
  });
  return data;
}
export async function sendTeam(
  op: string,
  payload: Record<string, unknown> = {},
) {
  const auth = session;
  if (!auth) throw new Error('请连接当前组织的团队服务');
  const result = await rpc(auth, op, payload);
  if (auth !== session) throw new Error('团队连接已变化，请重新核实');
  return result;
}
export async function refreshTeam(view: View = {}, incremental = false) {
  const rev = ++latest;
  const prev = useTeam.getState().data;
  try {
    const raw = await sendTeam('state', {
      ...view,
      since: incremental ? prev?.revision : undefined,
    });
    if (latest !== rev) return;
    const same = z
      .object({ unchanged: z.literal(true), revision: n, space: id })
      .safeParse(raw);
    const data =
      same.success && prev?.revision === same.data.revision
        ? prev
        : currentState.parse(raw);
    if (data.space !== prev?.space || data.me.id !== prev.me.id)
      throw new Error('团队身份变化，请重新连接');
    useTeam.setState({ data, at: Date.now(), message: '' });
  } catch (e) {
    if (latest === rev)
      useTeam.setState({
        message: '刷新未完成，以下为上次同步结果。请确认服务状态及令牌。',
      });
    throw e;
  }
}
