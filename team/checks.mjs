import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { ordinary, scopeValue } from './policy.mjs';
import { reviewCost } from './limits.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, trainingScope as scope } from './store.mjs';
import { createTeamServer } from './http.mjs';

const digest = () => randomBytes(32).toString('hex');
const account = (name, role) => ({ name, role, team: '采购', scope });
const origin = 'http://localhost:5173';
async function mock(t) {
  const dir = mkdtempSync(join(tmpdir(), 'whoosh-virtual-team-'));
  const file = join(dir, 'test.sqlite');
  const db = openStore(file);
  const admin = db.provision(account('主管一', 'admin')),
    a = db.provision(account('成员一', 'member')),
    b = db.provision(account('成员二', 'member')),
    reader = db.provision(account('查看', 'viewer'));
  const server = createTeamServer(db, { origins: [origin] });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/team/v1';
  async function rpc(user, operation, body = {}, from = origin) {
    const req = await fetch(url, {
      method: 'POST',
      headers: {
        Origin: from,
        Authorization: 'Bearer ' + user.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ operation, scope, space: admin.space, ...body }),
    });
    const response = await req.json();
    return { status: req.status, ...response };
  }
  t.after(async () => {
    await new Promise((ok) => {
      server.close(ok);
      server.closeAllConnections();
    });
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, admin, a, b, reader, rpc, file };
}
test('团队空间、令牌撤销、读权限、浏览器来源与返回值隔离', async (t) => {
  const { db, a, reader, rpc } = await mock(t);
  const state = await rpc(a, 'state', { space: undefined });
  assert.equal(state.data.me.role, 'member');
  assert.equal(
    (await rpc(a, 'state', { since: state.data.revision })).data.unchanged,
    true,
  );
  assert(!JSON.stringify(state).includes('wr_'));
  assert(!JSON.stringify(db.list()).includes('wr_'));
  assert.equal((await rpc(a, 'state', { scope: digest() })).status, 403);
  assert.equal((await rpc(a, 'state', { space: randomUUID() })).status, 403);
  assert.equal(
    (await rpc(a, 'state', {}, 'https://not-configured.example')).status,
    403,
  );
  assert.equal(
    (
      await rpc(reader, 'reserve', {
        attempt: randomUUID(),
        fingerprint: digest(),
        action: 'create',
        kind: 'packaging',
      })
    ).status,
    403,
  );
  const reissued = db.provision(account('成员一', 'member'), true);
  assert.equal((await rpc(a, 'state')).status, 401);
  assert.equal((await rpc(reissued, 'state')).status, 200);
  db.disable(reissued.id);
  assert.equal((await rpc(reissued, 'state')).status, 401);
});
test('任务分派、跨端冲突、本人提交与主管复核、审计和重新打开数据库', async (t) => {
  const { a, b, admin, reader, rpc, file } = await mock(t);
  const data = {
    id: randomUUID(),
    version: 0,
    owner: a.id,
    title: '包装异常',
    note: '查验样本',
    due: '2027-01-01',
    progress: 0,
    status: 'open',
    source: digest(),
  };
  assert.equal((await rpc(reader, 'task', data)).status, 403);
  assert.equal((await rpc(admin, 'task', data)).data.version, 1);
  assert.equal(
    (await rpc(admin, 'task', { ...data, id: randomUUID() })).status,
    409,
  );
  assert.equal((await rpc(b, 'state')).data.tasks.length, 0);
  assert.equal((await rpc(b, 'task', { ...data, version: 1 })).status, 403);
  const edit = { ...data, version: 1, status: 'active', progress: 45 };
  const updates = await Promise.all([
    rpc(a, 'task', edit),
    rpc(admin, 'task', edit),
  ]);
  assert.deepEqual(updates.map((v) => v.status).sort(), [200, 409]);
  const review = {
    ...edit,
    version: 2,
    status: 'review',
    progress: 100,
    note: '已确认，待主管复核',
  };
  assert((await rpc(a, 'task', review)).ok);
  const close = { ...review, status: 'done', version: 3, note: '抽查验收' };
  assert.equal((await rpc(a, 'task', close)).status, 403);
  assert((await rpc(admin, 'task', close)).ok);
  assert.equal(
    (await rpc(a, 'history', { subject: data.id })).data.events.length,
    4,
  );
  const client = openStore(file);
  try {
    const state = client.request(a.token, { operation: 'state', scope });
    assert.equal(state.tasks[0].status, 'done');
    assert.equal(state.summary[0].completed, 100);
  } finally {
    client.close();
  }
  assert(
    (await rpc(admin, 'task', { ...edit, version: 4, note: '重新检查' })).ok,
  );
});
test('双端同时申请同一业务，未决时保持拦截，管理员核实后才可再试', async (t) => {
  const { a, b, admin, rpc } = await mock(t);
  const fp = digest();
  const x = {
      fingerprint: fp,
      attempt: randomUUID(),
      action: 'create',
      kind: 'subcontract',
    },
    y = { ...x, attempt: randomUUID() };
  const [r1, r2] = await Promise.all([
    rpc(a, 'reserve', x),
    rpc(b, 'reserve', y),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  const [ok, other] = r1.ok ? [a, b] : [b, a];
  const log = {
    fingerprint: fp,
    attempt: (r1.ok ? x : y).attempt,
    status: 'unknown',
  };
  assert.equal((await rpc(other, 'finish', log)).status, 403);
  const resolve = { ...log, status: 'failed', note: '已核对上游确认未创建' };
  assert.equal((await rpc(admin, 'resolve', resolve)).status, 409);
  assert((await rpc(ok, 'finish', log)).ok);
  assert.equal(
    (await rpc(other, 'reserve', { ...x, attempt: randomUUID() })).status,
    409,
  );
  assert.equal((await rpc(a, 'resolve', resolve)).status, 403);
  assert((await rpc(admin, 'resolve', resolve)).ok);
  const attempt = randomUUID();
  assert((await rpc(other, 'reserve', { ...x, attempt })).ok);
  assert.equal((await rpc(ok, 'finish', log)).status, 409);
  assert((await rpc(other, 'finish', { ...log, status: 'done', attempt })).ok);
  assert.equal(
    (await rpc(admin, 'reserve', { ...x, attempt: randomUUID() })).status,
    409,
  );
  assert.equal(
    (await rpc(admin, 'resolve', { ...resolve, attempt })).status,
    409,
  );
});
test('共享看板只传配置，成员可导入但不可覆盖，撤回即失效', async (t) => {
  const { admin, a, reader, rpc } = await mock(t);
  const config = {
    kind: 'whoosh-board',
    version: 1,
    name: '工作日报',
    filters: [],
    widgets: [],
    datasets: [],
    scenario: { id: 'biz-sales-book', period: 'month' },
  };
  const ref = { id: randomUUID(), version: 0 };
  const upload = {
    ...ref,
    title: '虚构看板',
    body: { kind: 'dashboard', config },
  };
  assert.equal(
    (
      await rpc(admin, 'board', {
        ...upload,
        body: { kind: 'dashboard', config: { ...config, rows: [] } },
      })
    ).status,
    422,
  );
  assert.equal((await rpc(a, 'board', upload)).status, 403);
  assert((await rpc(admin, 'board', upload)).ok);
  const v = { ...ref, version: 1 };
  assert.deepEqual((await rpc(reader, 'open', v)).data.body.config, config);
  assert.equal((await rpc(admin, 'board', upload)).status, 409);
  assert((await rpc(admin, 'withdraw', v)).ok);
  assert.equal((await rpc(a, 'open', v)).status, 409);
  assert.equal((await rpc(a, 'state')).data.boards.length, 0);
});

test('管理员命令可在独立数据库中开通、换令牌和停用，列表不包含凭据', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'whoosh-admin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'practice.db');
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  const run = (op, ...args) =>
    execFileSync(process.execPath, [cli, op, '--db', file, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: dir,
        USERPROFILE: dir,
        NODE_NO_WARNINGS: '1',
      },
    });
  const account = [
    '--team',
    'demo',
    '--scope',
    'demo',
    '--name',
    'operator',
    '--role',
  ];
  const token = (op) =>
    run(op, ...account, op === 'add' ? 'member' : 'admin').match(
      /wr_[a-f0-9]{64}/,
    )?.[0];
  const first = token('add');
  const text = run('list');
  assert(!text.includes('wr_'));
  const [accountInfo] = JSON.parse(text);
  assert.equal(accountInfo.scope, scope);
  assert.equal(accountInfo.role, 'member');
  const next = token('rotate');
  assert(first && next && first !== next);
  const db = openStore(file);
  try {
    const read = (key) => db.request(key, { operation: 'state', scope });
    assert.throws(() => read(first));
    assert.equal(read(next).me.role, 'admin');
    run('disable', '--id', accountInfo.id);
    assert.throws(() => read(next));
    assert.equal(JSON.parse(run('list'))[0].enabled, 0);
  } finally {
    db.close();
  }
});

test('下单复核隔离成员、锁定版本、禁止自批与重复占用', async (t) => {
  const { rpc, a, b, admin, reader } = await mock(t);
  const id = randomUUID(),
    fingerprint = digest();
  const request = {
    id,
    category: 'review',
    owner: admin.id,
    title: '测试采购',
    fingerprint,
    body: {
      scene: 'purchase',
      comment: '测试用途',
      grouping: { fields: ['warehouse'], limit: 50, merge: false },
      rows: [{ material: 'X', qty: '2' }],
      summary: ['模拟数据'],
    },
  };
  assert.equal((await rpc(admin, 'orderShare', request)).status, 403);
  assert.equal(
    (await rpc(a, 'orderShare', { ...request, owner: b.id })).status,
    403,
  );
  assert.notEqual(
    (
      await rpc(a, 'orderShare', {
        ...request,
        body: { ...request.body, rows: [{ password: 'test' }] },
      })
    ).status,
    200,
  );
  assert.equal((await rpc(a, 'orderShare', request)).data.status, 'pending');
  assert.equal(
    (await rpc(a, 'orderShare', { ...request, id: randomUUID() })).status,
    409,
  );
  assert.equal((await rpc(b, 'orderList')).data.count, 0);
  assert.equal((await rpc(reader, 'orderList')).status, 403);
  assert.equal((await rpc(b, 'orderRead', { id })).status, 403);
  assert.deepEqual(
    (await rpc(admin, 'orderRead', { id })).data.body,
    request.body,
  );
  const accept = { id, version: 1, note: '确认申请', decision: 'approved' };
  assert.equal((await rpc(a, 'orderDecide', accept)).status, 403);
  const batch = randomUUID();
  const claim = { id, batch, fingerprint };
  assert.equal((await rpc(a, 'orderClaim', claim)).status, 409);
  const results = await Promise.all([
    rpc(admin, 'orderDecide', accept),
    rpc(admin, 'orderDecide', accept),
  ]);
  assert.deepEqual(results.map((v) => v.status).sort(), [200, 409]);
  assert.equal(
    (await rpc(a, 'orderClaim', { ...claim, fingerprint: digest() })).status,
    403,
  );
  assert.equal((await rpc(b, 'orderClaim', claim)).status, 403);
  assert.equal((await rpc(a, 'orderClaim', claim)).data.claim, batch);
  assert.equal((await rpc(a, 'orderClaim', claim)).data.claim, batch);
  assert.equal(
    (await rpc(a, 'orderClaim', { ...claim, batch: randomUUID() })).status,
    409,
  );
  assert.equal(
    (
      await rpc(a, 'orderDecide', {
        ...accept,
        version: 3,
        decision: 'withdrawn',
      })
    ).status,
    409,
  );
  const other = { ...request, id: randomUUID(), fingerprint: digest() };
  await rpc(a, 'orderShare', other);
  assert.equal(
    (
      await rpc(admin, 'orderDecide', {
        ...accept,
        id: other.id,
        decision: 'returned',
      })
    ).data.status,
    'returned',
  );
  assert.equal(
    (
      await rpc(a, 'orderClaim', {
        ...claim,
        id: other.id,
        fingerprint: other.fingerprint,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await rpc(a, 'orderDecide', {
        ...accept,
        id: other.id,
        version: 2,
        decision: 'withdrawn',
      })
    ).data.status,
    'withdrawn',
  );
  assert.equal((await rpc(admin, 'orderRead', { id: other.id })).status, 404);
  const list = {
    ...request,
    id: randomUUID(),
    category: 'list',
    owner: admin.id,
  };
  assert.equal((await rpc(a, 'orderShare', list)).status, 403);
  assert.equal((await rpc(admin, 'orderShare', list)).status, 200);
  assert.equal(
    (await rpc(b, 'orderRead', { id: list.id })).data.info.status,
    'shared',
  );
  assert.equal((await rpc(reader, 'orderRead', { id: list.id })).status, 403);
});

test('跨端部分重叠按业务行摘要复核，未决不可覆盖', async (t) => {
  const { rpc, a, b } = await mock(t);
  const line = digest(),
    batch = randomUUID(),
    fingerprint = digest(),
    attempt = randomUUID();
  const first = {
    fingerprint,
    batch,
    attempt,
    action: 'create',
    kind: 'purchase',
    lines: [line, digest()],
  };
  assert.equal((await rpc(a, 'reserve', first)).status, 200);
  const second = {
    ...first,
    batch: randomUUID(),
    attempt: randomUUID(),
    fingerprint: digest(),
    lines: [line],
  };
  const found = await rpc(b, 'orderCoverage', { lines: [line] });
  assert.deepEqual(found.data.matches, [
    { summary: line, count: 1, pending: true },
  ]);
  assert.equal(
    (await rpc(b, 'reserve', { ...second, confirmed: [line] })).status,
    409,
  );
  assert.equal(
    (await rpc(a, 'finish', { fingerprint, attempt, status: 'done' })).status,
    200,
  );
  assert.deepEqual(
    (await rpc(a, 'orderCoverage', { lines: [line], batch })).data.matches,
    [],
  );
  assert.equal((await rpc(b, 'reserve', second)).status, 409);
  assert.equal(
    (await rpc(b, 'reserve', { ...second, confirmed: [line] })).status,
    409,
  );
  const approved = {
    confirmed: [line],
    reviewed: [{ summary: line, count: 1 }],
  };
  assert.equal(
    (await rpc(b, 'reserve', { ...second, ...approved })).status,
    200,
  );
  assert.equal(
    (
      await rpc(b, 'finish', {
        fingerprint: second.fingerprint,
        attempt: second.attempt,
        status: 'failed',
      })
    ).status,
    200,
  );
  assert.equal(
    (await rpc(b, 'orderCoverage', { lines: [line] })).data.matches[0].count,
    1,
  );
  const third = {
    ...second,
    batch: randomUUID(),
    attempt: randomUUID(),
    fingerprint: digest(),
    ...approved,
  };
  assert.equal((await rpc(a, 'reserve', third)).status, 200);
  assert.equal(
    (
      await rpc(a, 'finish', {
        fingerprint: third.fingerprint,
        attempt: third.attempt,
        status: 'done',
      })
    ).status,
    200,
  );
  const stale = {
    ...third,
    batch: randomUUID(),
    attempt: randomUUID(),
    fingerprint: digest(),
  };
  assert.equal((await rpc(b, 'reserve', stale)).status, 409);
  assert.equal(
    (
      await rpc(b, 'reserve', {
        ...stale,
        reviewed: [{ summary: line, count: 2 }],
      })
    ).status,
    200,
  );
});

function scopeFact(space, patch = {}) {
  const code = (type, key) =>
    createHash('sha256')
      .update(scopeValue(space, type, key))
      .digest('hex');
  return {
    warehouse: code('warehouse', 'W01'),
    supplier: code('supplier', 'S1'),
    department: code('department', 'D1'),
    unit: code('unit', 'EA'),
    contract: code('contract', 'C01'),
    amount: 5600,
    currency: 'CNY',
    qty: '2.1',
    manual: false,
    ...patch,
  };
}
const take = (space, patch = {}) => ({
  fingerprint: digest(),
  attempt: randomUUID(),
  action: 'create',
  kind: 'purchase',
  facts: [scopeFact(space)],
  ...patch,
});
const done = (r, status) => ({
  fingerprint: r.fingerprint,
  attempt: r.attempt,
  status,
});
test('管理员修订授权时按版本比较，成员跨范围、越权、变更手工价格均被服务拒绝', async (t) => {
  const { rpc, a, admin } = await mock(t);
  const policy = {
    ...ordinary(),
    departments: ['d1'],
    warehouses: ['w01'],
    suppliers: ['S1'],
    kinds: ['purchase'],
    actions: ['create'],
    editPrice: false,
    export: false,
    restore: false,
    rules: false,
  };
  const request = { member: a.id, version: 0, policy, note: '模拟变更' };
  assert.equal((await rpc(a, 'policySet', request)).status, 403);
  assert.equal((await rpc(admin, 'policySet', request)).status, 200);
  assert.equal((await rpc(admin, 'policySet', request)).status, 409);
  const access = (await rpc(a, 'state')).data.access;
  assert.equal(access.needs, true);
  assert.equal(access.policy.export, false);
  assert.equal(
    (await rpc(a, 'reserve', take(admin.space, { policyVersion: 0 }))).status,
    409,
  );
  assert.equal(
    (
      await rpc(
        a,
        'reserve',
        take(admin.space, { policyVersion: access.version, quotaVersion: 12 }),
      )
    ).status,
    409,
  );
  for (const purpose of ['export', 'restore', 'rules', 'editPrice'])
    assert.equal((await rpc(a, 'permit', { purpose })).status, 403);
  for (const patch of [
    { facts: undefined },
    { action: 'audit' },
    { kind: 'aftersale' },
    ...[
      { supplier: digest() },
      { warehouse: digest() },
      { department: null },
      { manual: true },
    ].map((v) => ({ facts: [scopeFact(admin.space, v)] })),
  ]) {
    assert.equal(
      (await rpc(a, 'reserve', take(admin.space, patch))).status,
      403,
    );
  }
  assert.equal((await rpc(a, 'reserve', take(admin.space))).status, 200);
});
test('抢占同一合同的共享额度只允许一个成功，未知不释放，明确失败才可再次登记', async (t) => {
  const { rpc, a, b, admin } = await mock(t),
    space = admin.space;
  const q = {
    id: randomUUID(),
    name: '演练合同',
    cap: 10000,
    qty: '4.1',
    unit: 'EA',
    period: '累计',
    department: 'D1',
    supplier: 'S1',
    contract: 'C01',
    enabled: true,
    currency: 'CNY',
  };
  assert.equal(
    (await rpc(admin, 'quotaSet', { version: 0, limits: [q], note: '演练' }))
      .status,
    200,
  );
  const first = take(space),
    second = take(space);
  const r = await Promise.all([
    rpc(a, 'reserve', first),
    rpc(b, 'reserve', second),
  ]);
  assert.deepEqual(r.map((v) => v.status).sort(), [200, 409]);
  const [actor, entry, other, task] = r[0].ok
    ? [a, first, b, second]
    : [b, second, a, first];
  assert.equal(
    (await rpc(actor, 'finish', done(entry, 'unknown'))).status,
    200,
  );
  assert.equal((await rpc(other, 'reserve', task)).status, 409);
  const stats = (await rpc(admin, 'policyList')).data.usage[0];
  assert.equal(stats.amount, 5600);
  assert.equal(Number(stats.qty), 2.1);
  assert.equal(
    (
      await rpc(admin, 'resolve', {
        ...done(entry, 'failed'),
        note: '模拟主管已核实未创建',
      })
    ).status,
    200,
  );
  assert.equal((await rpc(other, 'reserve', task)).status, 200);
  assert.equal((await rpc(other, 'finish', done(task, 'done'))).status, 200);
  const check = (v) =>
    rpc(a, 'reserve', take(space, { facts: [scopeFact(space, v)] }));
  assert.equal((await check({ amount: 1 })).status, 409);
  assert.equal((await check({ amount: null, qty: '1' })).status, 409);
  assert.equal((await check({ currency: 'USD', qty: '1' })).status, 409);
  assert.equal(
    (await check({ amount: 1, qty: '2', unit: digest() })).status,
    409,
  );
  assert.equal((await check({ amount: 4400, qty: '2' })).status, 200);
  assert.equal((await rpc(admin, 'policyList')).data.usage[0].amount, 10000);
  assert.equal((await rpc(a, 'policyList')).status, 403);
});
test('主管复核按订单行计算价税和运费，共享资料检索、正文与批准都校验权限', async (t) => {
  const { rpc, db, a, b, admin } = await mock(t);
  const manager = db.provision(account('模拟受限主管', 'manager'));
  const policy = { ...ordinary(), approval: 10000 };
  const setup = async (member, p, version = 0) =>
    assert.equal(
      (
        await rpc(admin, 'policySet', {
          version,
          member: member.id,
          policy: p,
          note: '演练',
        })
      ).status,
      200,
    );
  await setup(manager, policy);
  const row = {
    material: 'X',
    price: '50',
    qty: '2',
    basis: '未税',
    tax: '13',
    currency: 'CNY',
    warehouse: 'W01',
    supplier: 'S1',
    department: 'D1',
    freight: '5',
  };
  assert.equal(reviewCost([row, row], 'CNY', ['1', '1']), 23100);
  const request = {
    id: randomUUID(),
    title: '超限复核',
    owner: manager.id,
    category: 'review',
    fingerprint: digest(),
    body: {
      scene: 'purchase',
      comment: '',
      rows: [row],
      summary: ['故意填成 1 元'],
      grouping: { fields: [], limit: 20, merge: false },
    },
  };
  assert.equal((await rpc(a, 'orderShare', request)).status, 200);
  const agree = {
    id: request.id,
    version: 1,
    decision: 'approved',
    note: '确认',
  };
  assert.equal((await rpc(manager, 'orderDecide', agree)).status, 403);
  await setup(manager, { ...policy, approval: 11800 }, 1);
  assert.equal((await rpc(manager, 'orderDecide', agree)).status, 200);
  const list = { ...request, id: randomUUID(), category: 'list', owner: b.id };
  assert.equal((await rpc(admin, 'orderShare', list)).status, 200);
  await setup(b, { ...ordinary(), price: false });
  assert.equal((await rpc(b, 'orderList')).data.count, 0);
  assert.equal((await rpc(b, 'orderRead', { id: list.id })).status, 403);
  await setup(b, { ...ordinary(), warehouses: ['W02'] }, 1);
  assert.equal((await rpc(b, 'orderRead', { id: list.id })).status, 403);
});
test('成员单笔、日、月累计独立校验且明确失败自动释放，达到复核门槛需已关联的审批', async (t) => {
  const { rpc, a, admin } = await mock(t),
    space = admin.space;
  const policy = {
    ...ordinary(),
    single: 9000,
    daily: 9900,
    monthly: 10000,
    reviewAbove: 7000,
  };
  assert.equal(
    (
      await rpc(admin, 'policySet', {
        member: a.id,
        version: 0,
        policy,
        note: '演练',
      })
    ).status,
    200,
  );
  const attempt = (amount) =>
    take(space, { batch: randomUUID(), facts: [scopeFact(space, { amount })] });
  assert.equal((await rpc(a, 'reserve', attempt(9001))).status, 409);
  assert.equal((await rpc(a, 'reserve', attempt(7000))).status, 403);
  const prior = attempt(5600);
  assert.equal((await rpc(a, 'reserve', prior)).status, 200);
  assert.equal((await rpc(a, 'reserve', attempt(4400))).status, 409);
  assert.equal((await rpc(a, 'finish', done(prior, 'failed'))).status, 200);
  assert.equal((await rpc(a, 'reserve', attempt(4400))).status, 200);
});

test('同批次折成多单仍按累计金额复核，不能复用其他批次或超过获批金额', async (t) => {
  const { rpc, a, db, admin } = await mock(t),
    space = admin.space;
  const policy = { ...ordinary(), reviewAbove: 7000 };
  assert.equal(
    (
      await rpc(admin, 'policySet', {
        member: a.id,
        version: 0,
        policy,
        note: '演练',
      })
    ).status,
    200,
  );
  const attempt = (batch, amount, approval) =>
    take(space, { batch, approval, facts: [scopeFact(space, { amount })] });
  const unapproved = randomUUID();
  assert.equal(
    (await rpc(a, 'reserve', attempt(unapproved, 4500))).status,
    200,
  );
  assert.equal(
    (await rpc(a, 'reserve', attempt(unapproved, 2500))).status,
    403,
  );
  const manager = db.provision(account('模拟主管', 'manager'));
  const row = {
    material: 'X',
    price: '50',
    qty: '2',
    basis: '含税',
    currency: 'CNY',
    warehouse: 'W01',
    supplier: 'S1',
    department: 'D1',
  };
  const batch = randomUUID(),
    id = randomUUID(),
    fingerprint = digest();
  const request = {
    id,
    title: '分两次登记',
    owner: manager.id,
    category: 'review',
    fingerprint,
    body: {
      scene: 'purchase',
      comment: '',
      rows: [row],
      summary: ['已核'],
      grouping: { fields: [], limit: 20, merge: false },
    },
  };
  assert.equal((await rpc(a, 'orderShare', request)).status, 200);
  assert.equal(
    (
      await rpc(manager, 'orderDecide', {
        id,
        version: 1,
        decision: 'approved',
        note: '确认',
      })
    ).status,
    200,
  );
  assert.equal(
    (await rpc(a, 'orderClaim', { id, batch, fingerprint })).status,
    200,
  );
  assert.equal(
    (await rpc(a, 'reserve', attempt(randomUUID(), 5500, id))).status,
    403,
  );
  const first = attempt(batch, 5500, id);
  assert.equal((await rpc(a, 'reserve', first)).status, 200);
  assert.equal((await rpc(a, 'finish', done(first, 'unknown'))).status, 200);
  assert.equal((await rpc(a, 'reserve', attempt(batch, 4501, id))).status, 403);
  assert.equal((await rpc(a, 'reserve', attempt(batch, 4500))).status, 403);
  assert.equal((await rpc(a, 'reserve', attempt(batch, 4500, id))).status, 200);
});
