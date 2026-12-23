// Deskling 语音 sidecar：把 @andresaya/edge-tts 包成一个只监听回环地址的 HTTP 服务。
//
// 启动：node voice/server.mjs
// 环境变量：VOICE_PORT（默认 3002）、VOICE_HOST（默认 127.0.0.1）
//
// 只用系统 Node 跑；Rust 负责启停、缓存与鉴权（不对外暴露端口）。这里不落盘、不记正文。

import http from 'node:http';

const PORT = Number(process.env.VOICE_PORT || 3002);
const HOST = process.env.VOICE_HOST || '127.0.0.1';
const MAX_TEXT = 1200;
const SYNTH_TIMEOUT_MS = 25_000;

// 内置音色：id 是 Edge 的 short name。展示名与标签给设置页用。
const VOICES = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓', tag: '女 · 温柔', lang: 'zh-CN' },
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊', tag: '女 · 活泼', lang: 'zh-CN' },
  { id: 'zh-CN-YunxiNeural', name: '云希', tag: '男 · 年轻', lang: 'zh-CN' },
  { id: 'zh-CN-YunjianNeural', name: '云健', tag: '男 · 沉稳', lang: 'zh-CN' },
  { id: 'zh-CN-YunyangNeural', name: '云扬', tag: '男 · 播报', lang: 'zh-CN' },
  { id: 'zh-CN-XiaochenNeural', name: '晓辰', tag: '女 · 自然', lang: 'zh-CN' },
  { id: 'zh-CN-XiaohanNeural', name: '晓涵', tag: '女 · 温暖', lang: 'zh-CN' },
  { id: 'zh-CN-YunfengNeural', name: '云枫', tag: '男 · 磁性', lang: 'zh-CN' },
];

let EdgeTTS = null;
async function loadEngine() {
  if (EdgeTTS) return EdgeTTS;
  const mod = await import('@andresaya/edge-tts');
  EdgeTTS = mod.EdgeTTS ?? mod.default?.EdgeTTS;
  if (!EdgeTTS) throw new Error('@andresaya/edge-tts 未导出 EdgeTTS');
  return EdgeTTS;
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeRate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const pct = Math.max(-50, Math.min(100, Math.round(value)));
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  if (typeof value === 'string' && /^[+-]?\d{1,3}%$/.test(value.trim())) {
    const n = Number(value.trim().replace('%', ''));
    const pct = Math.max(-50, Math.min(100, Number.isFinite(n) ? n : 0));
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }
  return '+0%';
}

async function synthesize(body) {
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw Object.assign(new Error('text is required'), { status: 400 });
  if (text.length > MAX_TEXT)
    throw Object.assign(new Error(`text too long (max ${MAX_TEXT})`), { status: 400 });
  const voice =
    typeof body.voice === 'string' && body.voice.trim() ? body.voice.trim() : 'zh-CN-XiaoyiNeural';
  if (!VOICES.some((v) => v.id === voice)) {
    throw Object.assign(new Error(`unknown voice: ${voice}`), { status: 400 });
  }
  const rate = normalizeRate(body.rate);
  const Engine = await loadEngine();
  const tts = new Engine();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SYNTH_TIMEOUT_MS);
  try {
    const result = await tts.generate(text, voice, {
      rate,
      signal: controller.signal,
      timeout: SYNTH_TIMEOUT_MS,
    });
    const audio = result?.audio;
    if (!audio || audio.length === 0) throw new Error('edge returned empty audio');
    return Buffer.from(audio);
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (req.method === 'GET' && url.pathname === '/health') {
      json(res, 200, { ok: true, app: 'deskling-voice', voices: VOICES.length });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/voices') {
      json(res, 200, { voices: VOICES });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/speak') {
      const body = await readBody(req);
      const audio = await synthesize(body);
      res.writeHead(200, {
        'content-type': 'audio/mpeg',
        'content-length': audio.length,
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
      });
      res.end(audio);
      return;
    }
    json(res, 404, { error: 'not found' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    const message = error instanceof Error ? error.message : String(error);
    // 不记录用户正文，只记错误类型/消息（edge 的错误不含 prompt）。
    console.error(`[voice] ${status}: ${message}`);
    json(res, status, { error: message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[voice] listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
