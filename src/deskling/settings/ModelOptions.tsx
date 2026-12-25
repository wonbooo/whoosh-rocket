import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Section, TextInput } from './SettingsControls';
import { useDecision } from '@/components/shared/useDecision';

function builtIn(base: string) {
  try {
    const url = new URL(base.trim());
    return (
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.protocol === 'http:' &&
      url.port === '3001' &&
      url.pathname.replace(/\/+$/, '') === '/v1'
    );
  } catch {
    return false;
  }
}
export function ModelOptions() {
  const [aiBase, setAiBase] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [aiStatus, setAiStatus] = useState('');

  const [savedBase, setSavedBase] = useState('');
  const [temperature, setTemperature] = useState(0.8);
  const [busy, setBusy] = useState(true);
  const decision = useDecision();
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) {
      setAiStatus('模型配置仅在桌面版可用');
      return;
    }
    let active = true;
    void (async () => {
      try {
        const saved = await invoke<{
          base_url: string;
          model: string;
          temperature: number;
        }>('ai_get_settings');
        if (!active) return;
        setAiBase(saved.base_url);
        setSavedBase(saved.base_url);
        setAiModel(saved.model);
        setTemperature(saved.temperature);
        const hasKey = await invoke<boolean>('ai_has_key');
        if (active)
          setAiStatus(
            builtIn(saved.base_url)
              ? '内置路由器自行管理凭据。'
              : hasKey
                ? '当前地址已保存 Key。'
                : '当前地址未保存 Key。旧版未绑定地址的 Key 需要重新填写。',
          );
      } catch {
        if (active) setAiStatus('读取模型配置失败，请重新打开设置。');
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  const saveAi = async (test = false) => {
    if (busy) return;
    const baseUrl = aiBase.trim();
    if (!baseUrl || !aiModel.trim()) {
      setAiStatus('请填写模型地址与模型名。');
      return;
    }
    if (
      baseUrl !== savedBase &&
      !builtIn(baseUrl) &&
      !(await decision.confirm(
        '聊天内容和主动发送的图片将交给 ' +
          baseUrl +
          ' 处理。' +
          (baseUrl.startsWith('http://')
            ? '该地址使用明文 HTTP，请核实网络。'
            : '') +
          '不会沿用其他地址的 Key。',
        '确认桌宠模型地址？',
        '保存地址',
      ))
    )
      return;
    setBusy(true);
    setAiStatus('保存中…');
    let saved = false;
    try {
      await invoke('ai_set_settings', {
        settings: { base_url: baseUrl, model: aiModel.trim(), temperature },
      });
      saved = true;
      setSavedBase(baseUrl);
      if (aiKey.trim() && !builtIn(baseUrl)) {
        await invoke('ai_set_key', { baseUrl, key: aiKey.trim() });
        setAiKey('');
      }
      if (test) {
        setAiStatus('已保存，正在测试连接…');
        setAiStatus(await invoke<string>('ai_test'));
      } else {
        const hasKey = await invoke<boolean>('ai_has_key');
        setAiStatus(
          builtIn(baseUrl) || hasKey
            ? '模型设置已保存。'
            : '地址已保存，当前地址尚未设置 Key。',
        );
      }
    } catch (e) {
      setAiStatus(
        (saved ? '模型地址已保存，后续操作失败。' : '保存失败。') + String(e),
      );
    } finally {
      setBusy(false);
    }
  };
  const clearKey = async () => {
    if (busy || builtIn(savedBase) || aiBase.trim() !== savedBase) return;
    if (
      !(await decision.confirm(
        '仅清除 ' + savedBase + ' 的凭据。',
        '清除当前地址的 Key？',
        '清除',
      ))
    )
      return;
    setBusy(true);
    try {
      await invoke('ai_set_key', { baseUrl: savedBase, key: '' });
      setAiKey('');
      setAiStatus('当前地址的 Key 已清除。');
    } catch (e) {
      setAiStatus('清除失败。' + String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {decision.dialog}
      <fieldset disabled={busy} className="min-w-0">
        {' '}
        <div className="flex max-w-[620px] flex-col gap-4">
          <Section
            title="模型服务"
            note="桌宠服务独立保存。Key 按服务地址存入系统凭据库。更改地址会清空输入框。"
          >
            <label className="block">
              <span className="cute-label">Base URL</span>
              <TextInput
                value={aiBase}
                onChange={(value) => {
                  setAiKey('');
                  setAiBase(value);
                  setAiStatus('地址已更改，保存后生效。');
                }}
                placeholder="http://127.0.0.1:3001/v1"
              />
            </label>
            <label className="block">
              <span className="cute-label">模型</span>
              <TextInput
                value={aiModel}
                onChange={setAiModel}
                placeholder="auto"
              />
            </label>
            {!builtIn(aiBase) && (
              <label className="block">
                <span className="cute-label">API Key</span>
                <TextInput
                  value={aiKey}
                  onChange={setAiKey}
                  type="password"
                  placeholder="留空保持不变"
                />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="cute-btn-primary"
                onClick={() => void saveAi(true)}
              >
                保存并测试连接
              </button>
              <button
                type="button"
                className="cute-btn"
                onClick={() => void saveAi()}
              >
                保存模型设置
              </button>
              <button
                type="button"
                className="cute-btn"
                disabled={
                  builtIn(aiBase) || !savedBase || aiBase.trim() !== savedBase
                }
                onClick={() => void clearKey()}
              >
                清除 Key
              </button>
            </div>
            <div
              role="status"
              className="text-[11px] text-[rgba(43,43,43,0.5)]"
            >
              {aiStatus}
            </div>
          </Section>
        </div>
      </fieldset>
    </>
  );
}
