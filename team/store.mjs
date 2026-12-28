import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { protocol, seat } from './protocol.mjs';
import { accessFor, canSee, checkApproval } from './limits.mjs';

const hash = (s) => createHash('sha256').update(s).digest('hex');
export const trainingScope = hash('whoosh-team-demo');
const today = () => new Date().toISOString();
export class TeamError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const reject = (status, message) => {
  throw new TeamError(status, message);
};
const stale = () => reject(409, '记录已有新版本，请刷新并核对后重试');
const allowed = (condition) => {
  if (!condition) reject(403, '当前成员无此操作权限');
};
const conflict = (condition, message) => {
  if (condition) reject(409, message);
};
const pageSize = 60;
export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec(
    'PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;',
  );
  db.exec(
    [
      'CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY,team TEXT NOT NULL,scope TEXT NOT NULL,UNIQUE(team,scope))',
      'CREATE TABLE IF NOT EXISTS seats(id TEXT PRIMARY KEY,space TEXT NOT NULL REFERENCES spaces(id),name TEXT NOT NULL,role TEXT NOT NULL,token TEXT UNIQUE,UNIQUE(space,name))',
      'CREATE TABLE IF NOT EXISTS tasks(space TEXT NOT NULL REFERENCES spaces(id),id TEXT NOT NULL,title TEXT NOT NULL,owner TEXT NOT NULL REFERENCES seats(id),due TEXT NOT NULL,status TEXT NOT NULL,progress INTEGER NOT NULL,note TEXT NOT NULL,source TEXT,version INTEGER NOT NULL,at TEXT NOT NULL,PRIMARY KEY(space,id),UNIQUE(space,source))',
      'CREATE TABLE IF NOT EXISTS order_shares(space TEXT NOT NULL REFERENCES spaces(id),id TEXT NOT NULL,author TEXT NOT NULL,owner TEXT NOT NULL,category TEXT NOT NULL,title TEXT NOT NULL,body TEXT,fingerprint TEXT NOT NULL,claim TEXT,status TEXT NOT NULL,version INTEGER NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(space,id))',
      'CREATE INDEX IF NOT EXISTS order_shares_actor ON order_shares(space,author,owner,at)',
      'CREATE TABLE IF NOT EXISTS boards(space TEXT NOT NULL REFERENCES spaces(id),id TEXT NOT NULL,title TEXT NOT NULL,kind TEXT NOT NULL,body TEXT,author TEXT NOT NULL,version INTEGER NOT NULL,at TEXT NOT NULL,PRIMARY KEY(space,id))',
      'CREATE TABLE IF NOT EXISTS locks(space TEXT NOT NULL REFERENCES spaces(id),fingerprint TEXT NOT NULL,attempt TEXT NOT NULL,actor TEXT NOT NULL,kind TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(space,fingerprint),UNIQUE(space,attempt))',
      'CREATE TABLE IF NOT EXISTS order_lines(space TEXT NOT NULL,summary TEXT NOT NULL,fingerprint TEXT NOT NULL,batch TEXT NOT NULL,PRIMARY KEY(space,summary,fingerprint))',
      'CREATE INDEX IF NOT EXISTS order_lines_doc ON order_lines(space,fingerprint)',
      'CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,space TEXT NOT NULL,actor TEXT NOT NULL,name TEXT NOT NULL,action TEXT NOT NULL,subject TEXT NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL)',
      'CREATE INDEX IF NOT EXISTS audit_space ON audit(space,seq)',
      'CREATE INDEX IF NOT EXISTS audit_subject ON audit(space,subject,seq)',
      'CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(space,owner,status,due)',
      'CREATE TABLE IF NOT EXISTS user_policy(space TEXT NOT NULL,member TEXT NOT NULL,version INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(space,member))',
      'CREATE TABLE IF NOT EXISTS quota_policy(space TEXT PRIMARY KEY,version INTEGER NOT NULL,body TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS usage_log(space TEXT NOT NULL,fingerprint TEXT NOT NULL,booked TEXT NOT NULL,batch TEXT NOT NULL,approval TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(space,fingerprint))',
      'CREATE INDEX IF NOT EXISTS locks_time ON locks(space,at)',
    ].join(';'),
  );
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  if (!all('PRAGMA table_info(usage_log)').some((c) => c.name === 'batch')) {
    transact(() => {
      if (all('PRAGMA table_info(usage_log)').some((c) => c.name === 'batch'))
        return;
      db.exec(
        "ALTER TABLE usage_log ADD COLUMN batch TEXT NOT NULL DEFAULT ''",
      );
      db.exec(
        "UPDATE usage_log SET batch=COALESCE((SELECT batch FROM order_lines l WHERE l.space=usage_log.space AND l.fingerprint=usage_log.fingerprint LIMIT 1),'')",
      );
    });
  }
  function transact(fn, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const value = fn();
      db.exec('COMMIT');
      return value;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  const log = (me, action, subject, note = '') =>
    run(
      'INSERT INTO audit(space,actor,name,action,subject,note,at) VALUES(?,?,?,?,?,?,?)',
      me.space,
      me.id,
      me.name,
      action,
      subject,
      note,
      today(),
    );
  function provision(input, replace = false) {
    const account = seat.parse(input);
    return transact(() => {
      run(
        'INSERT OR IGNORE INTO spaces(id,team,scope) VALUES(?,?,?)',
        randomUUID(),
        account.team,
        account.scope,
      );
      const space = get(
        'SELECT id FROM spaces WHERE team=? AND scope=?',
        account.team,
        account.scope,
      ).id;
      const current = get(
        'SELECT id FROM seats WHERE space=? AND name=?',
        space,
        account.name,
      );
      conflict(
        !!current && !replace,
        '已存在同名成员，请使用 rotate 更新并作废旧令牌',
      );
      conflict(!current && replace, '原成员不存在');
      conflict(
        !current &&
          get('SELECT COUNT(*) AS n FROM seats WHERE space=?', space).n >= 500,
        '单团队成员数达到上限',
      );
      const token = 'wr_' + randomBytes(32).toString('hex');
      const id = current?.id ?? randomUUID();
      run(
        'INSERT INTO seats(id,space,name,role,token) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET token=excluded.token,role=excluded.role',
        id,
        space,
        account.name,
        account.role,
        hash(token),
      );
      log(
        { space, name: '本机管理', id: 'console' },
        replace ? '重新授权' : '开通成员',
        id,
        account.name + ' · ' + account.role,
      );
      return { id, space, token };
    });
  }
  function disable(id) {
    return transact(() => {
      const member = get(
        'SELECT space,name FROM seats WHERE id=? AND token IS NOT NULL',
        id,
      );
      if (!member) reject(404, '成员不存在或已经停用');
      run('UPDATE seats SET token=NULL WHERE id=?', id);
      log(
        { space: member.space, id: 'console', name: '本机管理' },
        '停用成员',
        id,
        member.name,
      );
    });
  }
  function list() {
    return all(
      'SELECT s.id,team,scope,name,role,s.token IS NOT NULL AS enabled FROM seats s JOIN spaces t ON t.id=s.space ORDER BY team,name',
    );
  }
  function process(me, r) {
    const { space, role } = me;
    const manager = role === 'admin' || role === 'manager';
    const writer = role !== 'viewer';
    const op = r.operation;
    const at = today();
    const access = accessFor(
      { get, all, run, log, hash, reject, allowed, stale },
      me,
      at,
    );
    if (['policyList', 'policySet', 'quotaSet', 'permit'].includes(op))
      return access.admin(r);
    if (op === 'state') {
      const revision = get(
        'SELECT COALESCE(MAX(seq),0) AS v FROM audit WHERE space=?',
        space,
      ).v;
      if (r.since === revision) return { revision, unchanged: true, space };
      const members = all(
        'SELECT id,name,role,token IS NOT NULL AS enabled FROM seats WHERE space=? ORDER BY name',
        space,
      );
      const boards = all(
        'SELECT id,title,kind,version,author,at FROM boards WHERE space=? AND body IS NOT NULL ORDER BY at DESC',
        space,
      );
      let condition = 'space=?';
      const args = [space];
      if (!manager || r.view === 'mine') {
        condition += ' AND owner=?';
        args.push(me.id);
      }
      const summary = all(
        'SELECT status,COUNT(*) AS n,SUM(progress) AS completed FROM tasks WHERE ' +
          condition +
          ' GROUP BY status',
        ...args,
      );
      if (r.view === 'open') condition += " AND status!='done'";
      if (r.view === 'review' || r.view === 'done') {
        condition += ' AND status=?';
        args.push(r.view);
      }
      const count = get(
        'SELECT COUNT(*) AS n FROM tasks WHERE ' + condition,
        ...args,
      ).n;
      const page = Math.min(
        r.page ?? 0,
        Math.max(0, Math.ceil(count / pageSize) - 1),
      );
      const tasks = all(
        'SELECT id,title,owner,due,status,progress,note,source,version,at FROM tasks WHERE ' +
          condition +
          " ORDER BY status='done',due,at DESC,id LIMIT ? OFFSET ?",
        ...args,
        pageSize,
        page * pageSize,
      );
      const lockWhere = manager ? 'space=?' : 'space=? AND actor=?';
      const lockArgs = manager ? [space] : [space, me.id];
      const lockCount = get(
        'SELECT COUNT(*) AS n FROM locks WHERE ' + lockWhere,
        ...lockArgs,
      ).n;
      const lockPage = Math.min(
        r.lockPage ?? 0,
        Math.max(0, Math.ceil(lockCount / pageSize) - 1),
      );
      const locks = all(
        'SELECT fingerprint,attempt,actor,kind,action,status,at FROM locks WHERE ' +
          lockWhere +
          " ORDER BY status IN ('held','unknown') DESC,at DESC,fingerprint LIMIT ? OFFSET ?",
        ...lockArgs,
        pageSize,
        lockPage * pageSize,
      );
      const { id, name, team } = me;
      return {
        revision,
        space,
        me: { id, name, role, team },
        access: access.summary,
        members,
        summary,
        boards,
        tasks,
        locks,
        page,
        count,
        pageSize,
        lockPage,
        lockCount,
      };
    }
    const coverage = (lines, batch) => {
      const results = [];
      for (const summary of new Set(lines)) {
        const found = all(
          "SELECT l.status,d.batch,l.actor FROM order_lines d JOIN locks l ON d.space=l.space AND l.fingerprint=d.fingerprint WHERE d.space=? AND d.summary=? AND l.status!='failed'",
          space,
          summary,
        );
        const conflicts = found.filter(
          (v) =>
            !batch ||
            v.batch !== batch ||
            v.actor !== me.id ||
            v.status !== 'done',
        );
        if (conflicts.length)
          results.push({
            summary,
            pending: conflicts.some((v) => v.status !== 'done'),
            count: conflicts.length,
          });
      }
      return results;
    };
    if (op === 'orderCoverage') {
      allowed(writer);
      return { matches: coverage(r.lines, r.batch) };
    }
    if (op.startsWith('order')) {
      allowed(writer);
      const projection =
        'id,author,owner,title,category,status,version,at,note,fingerprint,claim';
      if (op === 'orderList') {
        const clause = manager
          ? 'space=?'
          : "space=? AND (author=? OR owner=? OR category IN ('list','rule'))";
        const args = manager ? [space] : [space, me.id, me.id];
        if (access.limited) {
          const offset = (r.page ?? 0) * pageSize;
          const visible = [],
            last = [];
          let count = 0;
          const rows = db
            .prepare(
              'SELECT ' +
                projection +
                ',body FROM order_shares WHERE ' +
                clause +
                " AND body IS NOT NULL ORDER BY status='pending' DESC,at DESC,id",
            )
            .iterate(...args);
          for (const { body, ...entry } of rows) {
            if (!canSee(access.p, JSON.parse(body))) continue;
            if (count % pageSize === 0) last.length = 0;
            last.push(entry);
            if (count >= offset && count < offset + pageSize)
              visible.push(entry);
            count++;
          }
          const page = Math.min(
            r.page ?? 0,
            Math.max(0, Math.ceil(count / pageSize) - 1),
          );
          return {
            page,
            count,
            pageSize,
            rows: visible.length ? visible : last,
          };
        }
        const count = get(
          'SELECT COUNT(*) AS n FROM order_shares WHERE ' +
            clause +
            ' AND body IS NOT NULL',
          ...args,
        ).n;
        const page = Math.min(
          r.page ?? 0,
          Math.max(0, Math.ceil(count / pageSize) - 1),
        );
        return {
          count,
          page,
          pageSize,
          rows: all(
            'SELECT ' +
              projection +
              ' FROM order_shares WHERE ' +
              clause +
              " AND body IS NOT NULL ORDER BY status='pending' DESC,at DESC,id LIMIT ? OFFSET ?",
            ...args,
            pageSize,
            page * pageSize,
          ),
        };
      }
      const prev = get(
        'SELECT * FROM order_shares WHERE space=? AND id=?',
        space,
        r.id,
      );
      if (op === 'orderShare') {
        if (prev) stale();
        const owner = get(
          'SELECT role FROM seats WHERE id=? AND space=? AND token IS NOT NULL',
          r.owner,
          space,
        );
        allowed(owner && owner.role !== 'viewer');
        const review = r.category === 'review';
        const receiver = access.policy(r.owner).policy;
        allowed(canSee(access.p, r.body) && canSee(receiver, r.body));
        if (r.category === 'rule') allowed(access.p.rules);
        if (review) allowed(receiver.approve);
        if (!access.p.editPrice)
          allowed(
            !r.body.rows.some(
              (t) =>
                t.price &&
                (!t.priceSource ||
                  ['手工', '临时估价'].includes(t.priceSource)),
            ),
          );
        if (review)
          allowed(
            r.owner !== me.id && ['manager', 'admin'].includes(owner.role),
          );
        if (r.category === 'rule' || r.category === 'list') allowed(manager);
        if (r.category === 'rule' ? r.body.rows.length : !r.body.rows.length)
          reject(422, '请核对共享内容');
        if (
          review &&
          get(
            "SELECT 1 FROM order_shares WHERE space=? AND category='review' AND author=? AND fingerprint=? AND status IN ('pending','approved','claimed')",
            space,
            me.id,
            r.fingerprint,
          )
        )
          reject(409, '相同申请已登记，请刷新后核实');
        run(
          'INSERT INTO order_shares(space,id,author,owner,category,title,body,fingerprint,status,version,note,at) VALUES(?,?,?,?,?,?,?,?,?,1,?,?)',
          space,
          r.id,
          me.id,
          r.owner,
          r.category,
          r.title,
          JSON.stringify(r.body),
          r.fingerprint,
          review ? 'pending' : 'shared',
          '',
          at,
        );
        log(
          me,
          review ? '申请下单复核' : '共享下单资料',
          r.id,
          r.category + ' · ' + r.title + ' · ' + r.owner,
        );
      } else {
        if (!prev || !prev.body) reject(404, '下单资料不存在或已撤回');
        allowed(
          manager ||
            prev.author === me.id ||
            prev.owner === me.id ||
            ['rule', 'list'].includes(prev.category),
        );
        const shared = JSON.parse(prev.body);
        allowed(canSee(access.p, shared));
        if (op === 'orderRead') {
          log(me, '读取下单资料', r.id, prev.title);
          return {
            info: get(
              'SELECT ' +
                projection +
                ' FROM order_shares WHERE space=? AND id=?',
              space,
              r.id,
            ),
            body: JSON.parse(prev.body),
          };
        }
        if (op === 'orderClaim') {
          allowed(
            prev.author === me.id &&
              prev.category === 'review' &&
              r.fingerprint === prev.fingerprint,
          );
          if (
            prev.status !== 'approved' &&
            !(prev.status === 'claimed' && prev.claim === r.batch)
          )
            reject(409, '该版本未经复核或已被其他批次使用');
          if (!prev.claim) {
            checkApproval(access.policy(prev.owner).policy, shared, reject);
            run(
              "UPDATE order_shares SET claim=?,status='claimed',version=version+1,at=? WHERE space=? AND id=?",
              r.batch,
              at,
              space,
              r.id,
            );
            log(me, '关联下单批次', r.id, r.batch);
          }
        } else if (op === 'orderDecide') {
          if (r.version !== prev.version || prev.claim) stale();
          if (r.decision === 'withdrawn') {
            allowed(prev.author === me.id || manager);
            run(
              "UPDATE order_shares SET status='withdrawn',body=NULL,note=?,version=version+1,at=? WHERE space=? AND id=?",
              r.note,
              at,
              space,
              r.id,
            );
          } else {
            allowed(
              manager &&
                prev.owner === me.id &&
                prev.author !== me.id &&
                prev.category === 'review',
            );
            if (prev.status !== 'pending') stale();
            if (r.decision === 'approved')
              checkApproval(access.p, shared, reject);
            run(
              'UPDATE order_shares SET status=?,note=?,version=version+1,at=? WHERE space=? AND id=?',
              r.decision,
              r.note,
              at,
              space,
              r.id,
            );
          }
          log(
            me,
            r.decision === 'returned'
              ? '退回下单申请'
              : r.decision === 'approved'
                ? '通过下单复核'
                : '撤回下单资料',
            r.id,
            r.note,
          );
        } else reject(422, '未识别的操作');
      }
      return get(
        'SELECT ' + projection + ' FROM order_shares WHERE space=? AND id=?',
        space,
        r.id,
      );
    }
    if (op === 'history') {
      const args = [space, r.before || Number.MAX_SAFE_INTEGER];
      let sql =
        'SELECT seq,actor,name,action,subject,note,at FROM audit WHERE space=? AND seq<?';
      if (r.subject) {
        sql += ' AND subject=?';
        args.push(r.subject);
      }
      if (!manager) {
        if (
          r.subject &&
          get(
            'SELECT 1 FROM tasks WHERE space=? AND id=? AND owner=?',
            space,
            r.subject,
            me.id,
          )
        ) {
          sql += ' AND action IN (?,?,?)';
          args.push('新建任务', '更新任务', '复核任务');
        } else {
          sql += ' AND actor=?';
          args.push(me.id);
        }
      }
      const events = all(sql + ' ORDER BY seq DESC LIMIT 100', ...args);
      if (access.limited) for (const e of events) e.note = '';
      return { events };
    }
    if (op === 'task') {
      allowed(writer);
      const prev = get(
        'SELECT * FROM tasks WHERE space=? AND id=?',
        space,
        r.id,
      );
      if (r.version !== (prev?.version ?? 0)) stale();
      const person = get(
        "SELECT id FROM seats WHERE space=? AND id=? AND role!='viewer' AND token IS NOT NULL",
        space,
        r.owner,
      );
      if (!person) reject(422, '请分派给有效且可处理任务的团队成员');
      if (!prev) {
        allowed(
          (manager || r.owner === me.id) &&
            r.status === 'open' &&
            r.progress === 0,
        );
        if (r.source)
          conflict(
            get(
              'SELECT 1 FROM tasks WHERE space=? AND source=?',
              space,
              r.source,
            ),
            '此本机事项已登记为团队任务',
          );
      } else {
        if (!manager)
          allowed(
            prev.owner === me.id &&
              prev.owner === r.owner &&
              prev.title === r.title &&
              prev.due === r.due,
          );
        allowed((prev.source ?? null) === (r.source ?? null));
        const next = {
          open: ['open', 'active', 'review'],
          active: ['active', 'review'],
          review: manager ? ['active', 'done', 'review'] : ['review'],
          done: manager ? ['active'] : [],
        };
        allowed(next[prev.status].includes(r.status));
      }
      if (
        ((r.status === 'done' || r.status === 'review') &&
          r.progress !== 100) ||
        (r.status === 'open' && r.progress !== 0) ||
        (r.status === 'active' && r.progress >= 100)
      )
        reject(422, '进度与处理状态不一致');
      run(
        'INSERT INTO tasks(space,id,title,owner,due,status,progress,note,source,version,at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(space,id) DO UPDATE SET title=excluded.title,owner=excluded.owner,due=excluded.due,status=excluded.status,progress=excluded.progress,note=excluded.note,version=excluded.version,at=excluded.at',
        space,
        r.id,
        r.title,
        r.owner,
        r.due,
        r.status,
        r.progress,
        r.note,
        r.source ?? null,
        r.version + 1,
        at,
      );
      log(
        me,
        !prev ? '新建任务' : r.status === 'done' ? '复核任务' : '更新任务',
        r.id,
        [r.title, r.owner, r.due, r.status, r.progress + '%', r.note].join(
          ' · ',
        ),
      );
      return { version: r.version + 1 };
    }
    if (['board', 'open', 'withdraw'].includes(op)) {
      const prev = get(
        'SELECT * FROM boards WHERE space=? AND id=?',
        space,
        r.id,
      );
      if ((prev?.version ?? 0) !== r.version || (prev && !prev.body)) stale();
      if (op === 'open') {
        if (!prev) reject(404, '共享配置已撤回');
        log(me, '读取配置', r.id, prev.title);
        return { title: prev.title, body: JSON.parse(prev.body) };
      }
      allowed(manager);
      if (op === 'withdraw') {
        if (!prev) stale();
        run(
          'UPDATE boards SET body=NULL,version=version+1,at=? WHERE space=? AND id=?',
          at,
          space,
          r.id,
        );
        log(me, '撤回配置', r.id, prev.title);
      } else {
        conflict(
          !prev &&
            get(
              'SELECT COUNT(*) AS n FROM boards WHERE space=? AND body IS NOT NULL',
              space,
            ).n >= 200,
          '共享配置最多 200 份',
        );
        conflict(
          get(
            'SELECT 1 FROM boards WHERE space=? AND title=? AND id!=? AND body IS NOT NULL',
            space,
            r.title,
            r.id,
          ),
          '此名称已存在，请指定要更新的版本',
        );
        run(
          'INSERT INTO boards(space,id,title,kind,body,author,version,at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(space,id) DO UPDATE SET title=excluded.title,kind=excluded.kind,body=excluded.body,author=excluded.author,version=excluded.version,at=excluded.at',
          space,
          r.id,
          r.title,
          r.body.kind,
          JSON.stringify(r.body),
          me.id,
          r.version + 1,
          at,
        );
        log(
          me,
          prev ? '更新配置' : '分享配置',
          r.id,
          r.title + ' · v' + (r.version + 1),
        );
      }
      return { version: r.version + 1 };
    }
    allowed(writer);
    const { fingerprint, attempt } = r;
    const lock = get(
      'SELECT * FROM locks WHERE space=? AND fingerprint=?',
      space,
      fingerprint,
    );
    if (op === 'reserve') {
      access.reserve(r);
      if (r.lines?.length) {
        if (!r.batch || r.action !== 'create')
          reject(422, '请确认本次创建批次');
        const overlaps = coverage(r.lines, r.batch);
        conflict(
          overlaps.some((v) => v.pending),
          '存在待核实的重叠下单明细，请核对原批次',
        );
        conflict(
          overlaps.some((v) => !r.confirmed?.includes(v.summary)),
          '存在相同交期的下单明细，请在下单中心重新核实',
        );
        if (overlaps.length && !r.reviewed)
          reject(409, '需核实当前团队的重叠记录数');
        if (r.reviewed) {
          const checked = new Map(r.reviewed.map((v) => [v.summary, v.count]));
          conflict(
            checked.size !== overlaps.length ||
              overlaps.some((v) => checked.get(v.summary) !== v.count),
            '团队重叠记录在预检后变化，请重新核实',
          );
        }
      }
      conflict(
        lock && lock.status !== 'failed',
        '同一业务已占用、已完成或结果待核，停止重复发送',
      );
      conflict(
        get('SELECT 1 FROM locks WHERE space=? AND attempt=?', space, attempt),
        '本次申请已经处理',
      );
      run(
        "INSERT INTO locks(space,fingerprint,attempt,actor,kind,action,status,at) VALUES(?,?,?,?,?,?,'held',?) ON CONFLICT(space,fingerprint) DO UPDATE SET attempt=excluded.attempt,actor=excluded.actor,status='held',at=excluded.at,kind=excluded.kind,action=excluded.action",
        space,
        fingerprint,
        attempt,
        me.id,
        r.kind,
        r.action,
        at,
      );
      run(
        'DELETE FROM order_lines WHERE space=? AND fingerprint=?',
        space,
        fingerprint,
      );
      for (const line of new Set(r.lines ?? []))
        run(
          'INSERT INTO order_lines(space,summary,fingerprint,batch) VALUES(?,?,?,?)',
          space,
          line,
          fingerprint,
          r.batch,
        );
      log(
        me,
        '登记防重',
        fingerprint,
        r.kind + ' · ' + r.action + ' · ' + attempt,
      );
      access.book(r);
      return { attempt, status: 'held' };
    }
    if (!lock || lock.attempt !== attempt) stale();
    if (op === 'finish') {
      allowed(lock.actor === me.id);
      if (lock.status !== 'held') stale();
      log(me, '登记回执', fingerprint, r.status + ' · ' + attempt);
    } else if (op === 'resolve') {
      allowed(role === 'admin');
      conflict(
        lock.status === 'held' && Date.now() - Date.parse(lock.at) < 30 * 60000,
        '仍在处理保护期内，30 分钟后再核实',
      );
      conflict(!['held', 'unknown'].includes(lock.status), '仅限待核回执');
      log(
        me,
        '人工核实',
        fingerprint,
        r.status + ' · ' + attempt + ' · ' + r.note,
      );
    } else reject(400, '不支持此操作');
    run(
      'UPDATE locks SET status=?,at=? WHERE space=? AND fingerprint=?',
      r.status,
      at,
      space,
      fingerprint,
    );
    return { attempt, status: r.status };
  }
  function request(token, raw) {
    if (!/^wr_[a-f0-9]{64}$/.test(token)) reject(401, '团队令牌无效');
    const r = protocol.safeParse(raw);
    if (!r.success)
      reject(422, '团队请求格式无效。请核对配置、日期、版本和必填项。');
    return transact(() => {
      const me = get(
        'SELECT s.id,s.name,s.space,s.role,t.team,t.scope FROM seats s JOIN spaces t ON t.id=s.space WHERE s.token=?',
        hash(token),
      );
      if (!me) reject(401, '团队令牌未授权或已失效');
      if (
        me.scope !== r.data.scope ||
        (r.data.space && r.data.space !== me.space)
      )
        reject(403, '团队与当前账套及组织范围不一致');
      return process(me, r.data);
    }, !['state', 'history'].includes(r.data.operation));
  }
  return { request, provision, disable, list, close: () => db.close() };
}
