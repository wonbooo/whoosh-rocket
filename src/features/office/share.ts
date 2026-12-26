import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '@/apis/kingdee/transport';
import { assertGeneration, useKingdeeStore } from '@/store/useKingdeeStore';

export const platforms = {
  wecom: {
    name: '企业微信',
    prefix: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=',
  },
  ding: {
    name: '钉钉',
    prefix: 'https://oapi.dingtalk.com/robot/send?access_token=',
  },
  feishu: {
    name: '飞书',
    prefix: 'https://open.feishu.cn/open-apis/bot/v2/hook/',
  },
} as const;
export type Destination = keyof typeof platforms;
export type Outgoing = {
  platform: Destination;
  endpoint: string;
  secret: string;
  text: string;
  label: string;
};
export function reviewMessage(m: Outgoing) {
  const target = platforms[m.platform];
  const token = m.endpoint.slice(target.prefix.length);
  if (!m.label.trim()) throw new Error('请填写目标群名称，便于核对');
  if (
    !m.endpoint.startsWith(target.prefix) ||
    !/^[A-Za-z0-9_-]{8,512}$/.test(token)
  )
    throw new Error('请输入与所选平台匹配的原始机器人地址');
  if (
    (m.platform === 'wecom' && m.secret) ||
    m.secret.length > 512 ||
    /\s/.test(m.secret)
  )
    throw new Error('请检查签名密钥');
  const bytes = new TextEncoder().encode(m.text).length;
  if (!m.text.trim() || bytes > 2000)
    throw new Error('正文不能为空或超过 2000 字节');
  if (
    /<at|@所有人|@all/i.test(m.text) ||
    Array.from(m.text).some(
      (c) =>
        (c.charCodeAt(0) < 32 && !'\n\r\t'.includes(c)) ||
        c.charCodeAt(0) === 127,
    )
  )
    throw new Error('不能发送全员提醒、提及标签和控制符');
  return {
    label: target.name + ' · ' + m.label.trim(),
    address: new URL(target.prefix).host + ' / ••••' + token.slice(-4),
    bytes,
  };
}
export async function sendMessage(
  m: Outgoing,
  confirmed: boolean,
  generation: number,
) {
  if (!confirmed) throw new Error('请先核对目标群和完整正文');
  assertGeneration(generation);
  if (!isTauriRuntime() || !useKingdeeStore.getState().sessionId)
    throw new Error('请在桌面端连接后发送');
  reviewMessage(m);
  const { platform, endpoint, secret, text } = m;
  try {
    await invoke<void>('send_office_message', {
      message: { platform, endpoint, secret, text, confirmed },
    });
  } catch {
    // Do not echo a network stack exception containing a Webhook or request.
    throw new Error(
      '未能确认送达，请先查看群消息，再核对地址、加签、关键词和网络。不会自动重发。',
    );
  }
}
