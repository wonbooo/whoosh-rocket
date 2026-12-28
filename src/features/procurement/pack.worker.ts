import { schemaV1 } from './model';
import { packOrder } from './storage';
self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    const result = schemaV1.safeParse(JSON.parse(data));
    if (!result.success) {
      self.postMessage({
        error:
          '记录格式或数量超限，请检查 ' + result.error.issues[0].path.join('.'),
      });
      return;
    }
    self.postMessage({ raw: packOrder(data) });
  } catch {
    self.postMessage({
      error: '下单记录过大或格式异常，原记录已保留，请先导出复核稿。',
    });
  }
};
