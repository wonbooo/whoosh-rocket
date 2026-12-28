import { encodePieces, type Part } from './pieces';
self.onmessage = async (e: MessageEvent<Part[]>) => {
  try {
    self.postMessage({ parts: await encodePieces(e.data) });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : '分块保存失败',
    });
  }
};
