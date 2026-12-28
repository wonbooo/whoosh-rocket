import {
  ordinary,
  allowedRow,
  requiresFacts,
  scopeValue,
  restricted,
  policySchema,
  quotaSchema,
} from './policy.mjs';
const normalized = (s = '') => s.trim().toUpperCase();
const scale = 100000000n;
function units(s = '') {
  if (!/^\d{1,13}(\.\d{1,8})?$/.test(s)) throw Error('金额或数量格式无效');
  const [whole, part = ''] = s.split('.');
  return BigInt(whole) * scale + BigInt(part.padEnd(8, '0'));
}
const divide = (n, d) => (n + d / 2n) / d;

// Recalculate the shared review instead of using the author's display summary.
export function reviewCost(rows, currency, groups = []) {
  const freight = new Map();
  let total = 0n;
  if (!rows.length) throw Error('无复核行');
  for (const [i, r] of rows.entries()) {
    if (
      !currency ||
      normalized(r.currency) !== normalized(currency) ||
      r.priceSource === '临时估价' ||
      !['含税', '未税'].includes(r.basis) ||
      (!r.tax && r.basis === '未税')
    )
      throw Error('缺少一致的计价口径');
    const tax = units(r.tax || '0'),
      price = units(r.price),
      qty = units(r.qty),
      fee = units(r.freight || '0');
    if (tax > 100n * scale || price <= 0n || qty <= 0n || fee % 1000000n)
      throw Error('计价无效');
    const gross =
      r.basis === '含税'
        ? price
        : divide(price * (100n * scale + tax), 100n * scale);
    const amount = divide(gross * qty, (scale * scale) / 100n);
    if (amount <= 0n) throw Error('金额无效');
    total += amount;
    if (fee) {
      const k = groups[i] || 'row-' + i;
      const value = JSON.stringify([
        r.supplier,
        r.department,
        r.currency,
        r.freight,
      ]);
      if (freight.has(k) && freight.get(k) !== value)
        throw Error('运费分摊冲突');
      if (!freight.has(k)) total += fee / 1000000n;
      freight.set(k, value);
    }
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('总额超出范围');
  return Number(total);
}
export function canSee(p, body) {
  if (
    !p.price &&
    (body.rows.some(
      (r) =>
        r.price ||
        r.priceRef ||
        r.originalPrice ||
        r.priceNote ||
        r.tax ||
        r.freight,
    ) ||
      body.summary.length ||
      body.comment)
  )
    return false;
  return body.rows.every((r) => allowedRow(p, r));
}
export function checkApproval(p, body, reject) {
  if (!p.approve || !p.price || !canSee(p, body))
    reject(403, '复核权限或可见范围不足');
  if (p.approval != null) {
    let value;
    try {
      value = reviewCost(body.rows, p.currency, body.fees);
    } catch {
      reject(409, '无法按授权币别核实复核金额');
    }
    if (value > p.approval) reject(403, '金额超过当前主管的复核限额');
  }
}
const bookingDay = (at) =>
  new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 10);
const interval = (date, period) =>
  period === '累计'
    ? ''
    : period === '年'
      ? date.slice(0, 4)
      : period === '季'
        ? date.slice(0, 4) + 'Q' + Math.ceil(Number(date.slice(5, 7)) / 3)
        : date.slice(0, 7);
function summarize(lines, currency, strict, reject) {
  let sum = 0;
  for (const v of lines) {
    if (normalized(v.currency) !== normalized(currency) || !v.amount) {
      if (strict)
        reject(409, '存在未定价、不同币别或缺失金额的记录，无法核对团队额度');
      continue;
    }
    sum += v.amount;
    if (!Number.isSafeInteger(sum)) reject(409, '累计金额超限');
  }
  return sum;
}
export function accessFor(
  { get, all, run, log, hash, reject, allowed, stale },
  me,
  at,
) {
  const space = me.space;
  const policy = (id) => {
    const entry = get(
      'SELECT version,body FROM user_policy WHERE space=? AND member=?',
      space,
      id,
    );
    return {
      member: id,
      version: entry?.version ?? 0,
      policy: entry ? policySchema.parse(JSON.parse(entry.body)) : ordinary(),
    };
  };
  const config = get(
    'SELECT version,body FROM quota_policy WHERE space=?',
    space,
  );
  const limits = config
    ? quotaSchema.array().parse(JSON.parse(config.body))
    : [];
  const active = limits.filter((t) => t.enabled);
  const mine = policy(me.id),
    p = mine.policy;
  const needs = requiresFacts(p) || !!active.length;
  const summary = {
    ...mine,
    version: mine.version,
    quotaVersion: config?.version ?? 0,
    needs,
  };
  const today = bookingDay(at);
  const hashed = (type, value) => hash(scopeValue(space, type, value));
  const matches = (q, v) =>
    (!q.supplier || v.supplier === hashed('supplier', q.supplier)) &&
    (!q.department || v.department === hashed('department', q.department)) &&
    (!q.contract || v.contract === hashed('contract', q.contract));
  const existing = () =>
    all(
      "SELECT c.body,c.booked,c.approval,c.batch,l.actor,l.status FROM usage_log c JOIN locks l ON l.space=c.space AND l.fingerprint=c.fingerprint WHERE c.space=? AND l.status!='failed'",
      space,
    ).map((v) => ({ ...v, facts: JSON.parse(v.body) }));
  function totals(q, history) {
    const past = history
      .filter((h) => interval(h.booked, q.period) === interval(today, q.period))
      .flatMap((h) => h.facts)
      .filter((v) => matches(q, v));
    const valid = past.every(
      (v) =>
        (!q.qty || v.unit === hashed('unit', q.unit)) &&
        (!q.cap ||
          (v.amount && normalized(v.currency) === normalized(q.currency))),
    );
    return {
      amount: summarize(past, q.currency, false, reject),
      quantity: past.reduce((n, v) => n + units(v.qty), 0n),
      valid,
    };
  }
  function admin(r) {
    if (r.operation === 'permit') {
      allowed(p[r.purpose] === true);
      if (['export', 'restore'].includes(r.purpose)) allowed(p.price);
      return { ok: true, version: mine.version };
    }
    allowed(me.role === 'admin');
    if (r.operation === 'policyList') {
      const history = existing();
      return {
        version: config?.version ?? 0,
        limits,
        day: today,
        usage: limits.map((q) => {
          const t = totals(q, history);
          return {
            id: q.id,
            amount: t.amount,
            qty:
              (t.quantity / scale).toString() +
              '.' +
              (t.quantity % scale).toString().padStart(8, '0'),
            valid: t.valid,
          };
        }),
        members: all('SELECT id FROM seats WHERE space=?', space).map((v) =>
          policy(v.id),
        ),
      };
    }
    if (r.operation === 'policySet') {
      const seat = get(
        'SELECT id,role FROM seats WHERE space=? AND id=? AND token IS NOT NULL',
        space,
        r.member,
      );
      allowed(seat && seat.role !== 'admin');
      if (policy(r.member).version !== r.version) stale();
      run(
        'INSERT INTO user_policy(space,member,version,body) VALUES(?,?,?,?) ON CONFLICT(space,member) DO UPDATE SET version=excluded.version,body=excluded.body',
        space,
        r.member,
        r.version + 1,
        JSON.stringify(r.policy),
      );
      log(me, '设置成员权限', r.member, r.note);
    } else if (r.operation === 'quotaSet') {
      if ((config?.version ?? 0) !== r.version) stale();
      if (new Set(r.limits.map((q) => q.id)).size !== r.limits.length)
        reject(422, '额度编号重复');
      run(
        'INSERT INTO quota_policy(space,version,body) VALUES(?,?,?) ON CONFLICT(space) DO UPDATE SET version=excluded.version,body=excluded.body',
        space,
        r.version + 1,
        JSON.stringify(r.limits),
      );
      log(me, '设置团队额度', space, r.note);
    }
    return { version: r.version + 1 };
  }
  function reserve(r) {
    if (
      (r.policyVersion != null && r.policyVersion !== summary.version) ||
      (r.quotaVersion != null && r.quotaVersion !== summary.quotaVersion)
    )
      reject(409, '团队权限或额度版本已变化，请刷新后重新预检');
    allowed(p.kinds.includes(r.kind) && p.actions.includes(r.action));
    if (needs && !r.facts?.length)
      reject(403, '团队要求登记额度及范围，请刷新权限并在防重设置中确认');
    if (!r.facts) return;
    const facts = r.facts;
    for (const [field, key] of [
      ['supplier', 'suppliers'],
      ['warehouse', 'warehouses'],
      ['department', 'departments'],
    ]) {
      if (!p[key].length) continue;
      const allow = new Set(p[key].map((v) => hashed(field, v)));
      if (facts.some((v) => !allow.has(v[field])))
        reject(403, '当前单据超出部门、供应商或仓库权限');
    }
    if (r.action !== 'create') return;
    if (!p.editPrice && facts.some((v) => v.manual))
      reject(403, '当前成员不可使用手工调整价格');
    const history =
        p.daily || p.monthly || p.reviewAbove || active.length
          ? existing()
          : [],
      mine = history.filter((v) => v.actor === me.id);
    if (p.single || p.daily || p.monthly || p.reviewAbove) {
      const total = summarize(facts, p.currency, true, reject);
      if (p.single && total > p.single) reject(409, '超过成员单笔金额上限');
      for (const [cap, n, name] of [
        [p.daily, 10, '日'],
        [p.monthly, 7, '月'],
      ]) {
        if (!cap) continue;
        const occupied = mine
          .filter((v) => v.booked.slice(0, n) === today.slice(0, n))
          .flatMap((v) => v.facts);
        if (total + summarize(occupied, p.currency, true, reject) > cap)
          reject(409, '超过成员' + name + '累计额度');
      }
      if (p.reviewAbove && !r.batch)
        reject(403, '此成员的复核门槛按批次累计，请先核实批次编号');
      const prior = p.reviewAbove
        ? mine.filter((v) => v.batch === r.batch)
        : [];
      const batchTotal =
        total +
        summarize(
          prior.flatMap((v) => v.facts),
          p.currency,
          true,
          reject,
        );
      if (
        p.reviewAbove &&
        (batchTotal >= p.reviewAbove ||
          r.approval ||
          prior.some((v) => v.approval))
      ) {
        if (prior.some((v) => v.approval !== r.approval))
          reject(403, '同批次各组必须使用同一份复核凭证');
        const share =
          r.approval &&
          get(
            "SELECT body,owner FROM order_shares WHERE space=? AND id=? AND author=? AND claim=? AND status='claimed' AND category='review'",
            space,
            r.approval,
            me.id,
            r.batch || '',
          );
        if (!share) reject(403, '达到团队复核门槛，请先取得本批主管复核');
        const body = JSON.parse(share.body);
        checkApproval(policy(share.owner).policy, body, reject);
        let cap;
        try {
          cap = reviewCost(body.rows, p.currency, body.fees);
        } catch {
          reject(409, '无法核实原复核金额');
        }
        if (batchTotal > cap) reject(403, '本批累计超过复核金额');
      }
    }
    for (const q of active) {
      const rows = facts.filter((v) => matches(q, v));
      if (!rows.length) continue;
      const prev = totals(q, history);
      if (!prev.valid)
        reject(409, '额度历史的单位或币别不一致，请核对原始占用');
      if (
        q.cap &&
        summarize(rows, q.currency, true, reject) + prev.amount > q.cap
      )
        reject(409, '超过团队金额额度 · ' + q.name);
      if (q.qty) {
        if (rows.some((v) => v.unit !== hashed('unit', q.unit)))
          reject(409, '团队数量额度单位不一致');
        if (
          rows.reduce((n, v) => n + units(v.qty), prev.quantity) > units(q.qty)
        )
          reject(409, '超过团队数量额度 · ' + q.name);
      }
    }
  }
  function book(r) {
    if (r.action !== 'create') return;
    run(
      'DELETE FROM usage_log WHERE space=? AND fingerprint=?',
      space,
      r.fingerprint,
    );
    if (r.facts)
      run(
        'INSERT INTO usage_log(space,fingerprint,booked,batch,approval,body) VALUES (?,?,?,?,?,?)',
        space,
        r.fingerprint,
        today,
        r.batch ?? '',
        r.approval ?? '',
        JSON.stringify(r.facts),
      );
  }
  return { p, policy, admin, summary, reserve, book, limited: restricted(p) };
}
