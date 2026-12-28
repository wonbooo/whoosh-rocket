import { createServer } from 'node:http';
import { TeamError } from './store.mjs';
const path = '/api/team/v1';
const limit = 1024 * 1024;
function respond(res, status, value) {
  const body = JSON.stringify(value);
  if (Buffer.byteLength(body) > 4 * limit)
    return respond(res, 413, { ok: false, error: '响应过大，请缩小范围' });
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}
export function createTeamServer(store, { origins = [] } = {}) {
  const allowed = new Set(origins);
  const server = createServer(
    { requestTimeout: 17000, headersTimeout: 10000, maxHeaderSize: 16384 },
    async (req, res) => {
      const error = (status, message) =>
        respond(res, status, { ok: false, error: message });
      if (req.url !== path) return error(404, '未知地址');
      const origin = req.headers.origin;
      if (origin) {
        if (!allowed.has(origin)) return error(403, '浏览器来源未授权');
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization',
        );
        res.setHeader('Access-Control-Allow-Methods', 'POST');
      }
      if (req.method === 'OPTIONS' && origin) {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== 'POST') return error(405, '仅支持 POST');
      if (
        req.headers['content-type']?.split(';')[0].toLowerCase() !==
        'application/json'
      )
        return error(415, '请使用 JSON');
      const match = req.headers.authorization?.match(
        /^Bearer (wr_[a-f0-9]{64})$/,
      );
      if (!match) return error(401, '请提供团队令牌');
      if (Number(req.headers['content-length']) > limit)
        return error(413, '请求过大');
      try {
        const chunks = [];
        let size = 0;
        for await (const c of req) {
          size += c.length;
          if (size > limit) return error(413, '请求过大');
          chunks.push(c);
        }
        let request;
        try {
          request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return error(400, '无法读取请求');
        }
        const data = store.request(match[1], request);
        return respond(res, 200, { ok: true, data });
      } catch (e) {
        if (e instanceof TeamError) return error(e.status, e.message);
        return error(500, '团队服务处理异常，请刷新后核实');
      }
    },
  );
  server.setTimeout(20000);
  return server;
}
