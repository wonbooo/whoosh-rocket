import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { openStore, trainingScope, TeamError } from './store.mjs';
import { createTeamServer } from './http.mjs';
const usage =
  'node team/cli.mjs add|rotate --team 名称 --scope 范围标识或demo --name 成员名 --role admin|manager|member|viewer\nnode team/cli.mjs list\nnode team/cli.mjs disable --id 成员ID\nnode team/cli.mjs serve [--port 9850] [--origin http://localhost:5173]\n以上命令均可指定 --db 文件名';
const options = Object.fromEntries(
  ['db', 'role', 'team', 'scope', 'name', 'id', 'port', 'origin'].map((k) => [
    k,
    { type: 'string' },
  ]),
);
async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options,
  });
  const [cmd] = positionals;
  if (
    positionals.length !== 1 ||
    !['add', 'rotate', 'list', 'disable', 'serve'].includes(cmd)
  ) {
    console.log(usage);
    return;
  }
  process.umask(0o077);
  const filename = resolve(v.db ?? join(homedir(), '.whoosh-team', 'team.db'));
  mkdirSync(dirname(filename), { mode: 0o700, recursive: true });
  const store = openStore(filename);
  let serving = false;
  try {
    switch (cmd) {
      case 'list':
        console.log(JSON.stringify(store.list(), null, 2));
        break;
      case 'disable':
        store.disable(v.id ?? '');
        console.log('已停用');
        break;
      case 'rotate':
      case 'add': {
        const result = store.provision(
          {
            team: v.team,
            name: v.name,
            scope: v.scope === 'demo' ? trainingScope : v.scope,
            role: v.role,
          },
          cmd === 'rotate',
        );
        console.log(
          '成员标识 ' +
            result.id +
            '\n团队空间 ' +
            result.space +
            '\n请私下保管以下令牌，仅本次显示\n' +
            result.token,
        );
        break;
      }
      case 'serve': {
        const port = Number(v.port ?? 9850);
        if (!Number.isInteger(port) || port < 1 || port > 65535)
          throw new Error();
        const origins = v.origin ? v.origin.split(',') : [];
        for (const s of origins) {
          const u = new URL(s);
          if (
            u.origin !== s ||
            !(
              u.protocol === 'https:' ||
              (u.protocol === 'http:' &&
                ['127.0.0.1', 'localhost'].includes(u.hostname))
            )
          )
            throw new Error();
        }
        const server = createTeamServer(store, { origins });
        await new Promise((ok, fail) =>
          server.once('error', fail).listen(port, '127.0.0.1', ok),
        );
        serving = true;
        console.log(
          '团队服务仅监听 http://127.0.0.1:' +
            port +
            ' ，跨设备请配置 HTTPS 反向代理。',
        );
        let closing = false;
        const stop = () => {
          if (!closing) {
            closing = true;
            server.close(() => store.close());
          }
        };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
        break;
      }
    }
  } finally {
    if (!serving) store.close();
  }
}
main().catch((e) => {
  console.error(
    e instanceof TeamError
      ? e.message
      : '无法完成操作。请核对 Node.js 版本、参数、存储路径及端口。',
  );
  console.error(usage);
  process.exitCode = 1;
});
