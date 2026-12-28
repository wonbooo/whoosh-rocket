import { inspectDraft } from './risk';
self.onmessage = (e: MessageEvent<Parameters<typeof inspectDraft>>) => {
  try {
    self.postMessage({ result: inspectDraft(...e.data) });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : '预检计算失败',
    });
  }
};
