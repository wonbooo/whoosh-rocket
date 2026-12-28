import { useProtection } from '../team/orderGuard';
import { useWriteBlocked } from '@/apis/kingdee/access';
import { quoteDraft, forgetQuote } from './quoteDraft';
import { useDecision } from '@/components/shared/useDecision';
import { usePendingWork } from '@/lib/usePendingWork';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { importExcel } from '@/lib/importExcel';
import { businessDay, BUSINESS_TIME_ZONE } from '@/lib/businessDate';
import {
  groupLines,
  quantityText,
  orderLabels,
  type OrderKind,
  type OrderImport,
} from './types';
import { resolveOwner } from './resolveOwner';
import { freezeBatch, useBatches } from './batches';
import { executeBatch } from './operations';
import { RangePager } from '@/components/shared/RangePager';
import { PreviewTable } from './PreviewTable';
import { BatchDetails } from './BatchDetails';
import { checkMasters, type MasterCheck } from './masterData';

type EditOption = { onEdit?: (data: OrderImport) => Promise<void> };
export function OrderWorkspace({
  kind,
  onEdit,
}: { kind: OrderKind } & EditOption) {
  return <ScopedOrderForm key={kind} kind={kind} onEdit={onEdit} />;
}

// 只有这个页面本次离线读取的文件可移交给第一次登录。绝不传递勾选和核验结果。
function ScopedOrderForm({ kind, onEdit }: { kind: OrderKind } & EditOption) {
  const account = useKingdeeStore(connectionKey);
  const connected = useKingdeeStore((s) => !!s.sessionId);
  const [offline, setOffline] = useState<OrderImport>();
  useEffect(() => {
    if (connected) setOffline(undefined);
  }, [connected]);
  return (
    <OrderForm
      kind={kind}
      key={connected ? account : 'offline'}
      onEdit={onEdit}
      restore={connected ? offline : undefined}
      remember={connected ? undefined : setOffline}
    />
  );
}

function OrderForm({
  kind,
  restore,
  remember,
  onEdit,
}: EditOption & {
  kind: OrderKind;
  restore?: OrderImport;
  remember?: (file: OrderImport | undefined) => void;
}) {
  const decision = useDecision();
  const [quote, offer] = useState(() => quoteDraft(kind));
  useEffect(() => {
    if (quote) forgetQuote();
  }, [quote]);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const writeLock = useRef(false);
  const [data, setData] = useState<OrderImport>();
  const [backup, setBackup] = useState<OrderImport | undefined>(restore);
  useEffect(() => {
    remember?.(data ?? backup);
  }, [remember, data, backup]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [issuePage, setIssuePage] = useState(0);
  const currentIssuePage = Math.max(
    0,
    Math.min(issuePage, Math.ceil((data?.issues.length ?? 0) / 50) - 1),
  );
  const [check, setCheck] = useState<MasterCheck>();
  const [manual, setManual] = useState(false);
  const [newIntent, setNewIntent] = useState(false);
  const [batchId, setBatchId] = useState('');
  const session = useKingdeeStore();
  const history = useBatches();
  const batch = history.batches.find((b) => b.id === batchId);
  const duplicate =
    data &&
    history.batches.find(
      (b) =>
        b.kind === kind &&
        (data.digest ? data.digest === b.digest : data.filename === b.filename),
    );
  const chosen = useMemo(
    () => data?.lines.filter((r) => selected.has(r.id)) || [],
    [data, selected],
  );
  const plan = useMemo(() => groupLines(chosen), [chosen]);
  usePendingWork('下单草稿', !!data || !!loading || !!backup);
  const disabled = working || !!loading;
  const canCheck =
    !!session.sessionId &&
    !!session.orgId &&
    !!data &&
    !data.issues.length &&
    !!chosen.length &&
    !disabled;
  const writeBlocked = useWriteBlocked();
  const guard = useProtection();
  const canSend =
    !writeBlocked &&
    canCheck &&
    !!check &&
    !check.issues.length &&
    (!check.unverified.length || manual) &&
    (!duplicate || newIntent) &&
    history.ready &&
    !history.error;
  useEffect(() => () => active.current?.abort(), []);
  function choose(next: Set<string>) {
    setSelected(next);
    setCheck(undefined);
    setManual(false);
  }
  function clear() {
    active.current?.abort();
    setError('');
    setIssuePage(0);
    setLoading('');
    setData(undefined);
    choose(new Set());
    setBatchId('');
    setNewIntent(false);
  }
  async function load(file: File) {
    if (writeLock.current) return;
    offer(undefined);
    if (data && !batchId && !data.issues.length) setBackup(data);
    clear();
    const controller = new AbortController();
    active.current = controller;
    setLoading(file.name);
    try {
      const imported = await importExcel(kind, file, controller.signal);
      if (controller.signal.aborted) return;
      setData(imported);
      if (!imported.issues.length) setBackup(undefined);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          file.name + ' · ' + (e instanceof Error ? e.message : '读取失败'),
        );
    } finally {
      if (!controller.signal.aborted) setLoading('');
    }
  }
  const handle = async (fn: () => Promise<void>) => {
    if (writeLock.current) return;
    writeLock.current = true;
    setWorking(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      writeLock.current = false;
      setWorking(false);
    }
  };
  const send = async () => {
    if (!data || !canSend) return;
    const frozen = freezeBatch(data, selected);
    const summary = frozen.items.map((item) => {
      const first = item.lines[0];
      return [
        first.supplier,
        first.purchaser,
        'owner' in first ? first.owner : '',
        quantityText(item.lines),
      ]
        .filter(Boolean)
        .join(' · ');
    });
    const ok = await decision.confirm(
      [
        target,
        data.filename + ' · ' + data.sheet,
        '业务日 ' + frozen.documentDate + ' · ' + BUSINESS_TIME_ZONE,
        '已选 ' +
          chosen.length +
          ' 行 · 排除 ' +
          frozen.excluded.length +
          ' 行 · ' +
          quantityText(chosen),
        kind === 'aftersale'
          ? '估价和含税单价按 0.01 创建'
          : kind === 'packaging'
            ? '收货组织由金蝶表单默认带出'
            : '委外组织使用当前登录组织',
        ...summary.slice(0, 50),
        summary.length > 50
          ? '另有 ' + (summary.length - 50) + ' 组，请在预览中逐一核对'
          : '',
        '请核对组织、仓库和数量。创建后可在批次记录继续处理。',
      ]
        .filter(Boolean)
        .join('\n'),
      '确认创建 ' + plan.length + ' 张' + orderLabels[kind].form,
      '确认创建',
    );
    if (!ok) return;
    await executeBatch(
      frozen,
      'create',
      frozen.items.map((i) => i.id),
      true,
      () => {
        setBatchId(frozen.id);
        setData(undefined);
        setBackup(undefined);
        choose(new Set());
      },
    );
  };
  const operator = session.userName || session.username || '离线预检';
  const target = session.sessionId
    ? session.serverUrl +
      ' · ' +
      session.acctName +
      ' · ' +
      (session.orgName || session.orgId || '组织未确认') +
      ' · ' +
      operator
    : '离线预检 · 在当前页面连接金蝶后可恢复文件，需重新勾选并核验';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-sm">
      {decision.dialog}
      {(guard.protection || guard.error) && (
        <div className="text-xs text-muted-foreground">
          {guard.error ||
            '已启用团队防重 · ' +
              guard.protection?.team +
              ' · 下单前将核对业务摘要及步骤'}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          aria-label="上传 Excel 文件"
          className="hidden"
          accept=".xlsx,.xls"
          type="file"
          disabled={working}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void load(file);
          }}
        />
        <Button
          variant="outline"
          disabled={working}
          data-guide="quick-upload"
          onClick={() => input.current?.click()}
        >
          {data || batchId ? '更换 Excel' : '上传 Excel'}
        </Button>
        {onEdit && data && !data.issues.length && (
          <Button
            variant="outline"
            disabled={working}
            onClick={() => void handle(() => onEdit(data))}
          >
            移交可编辑草稿
          </Button>
        )}
        {loading && (
          <Button
            variant="ghost"
            onClick={() => {
              clear();
              setError('已取消读取');
            }}
          >
            取消读取
          </Button>
        )}
        {backup && !loading && !batchId && (
          <Button
            variant="outline"
            disabled={working}
            onClick={() => {
              clear();
              setData(backup);
              setBackup(undefined);
            }}
          >
            恢复草稿 {backup.filename}
          </Button>
        )}
        {(data || backup) && !loading && !batchId && (
          <Button
            variant="ghost"
            disabled={working}
            onClick={async () => {
              if (
                await decision.confirm(
                  '将清空本次上传的文件、勾选及更正。已登记批次不受影响。',
                  '清空预检？',
                  '清空',
                )
              ) {
                clear();
                setBackup(undefined);
              }
            }}
          >
            清空
          </Button>
        )}
        <span
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
          title={target}
        >
          {target}
        </span>
      </div>
      {quote && (
        <div className="wo-note info">
          <button
            type="button"
            className="wo-btn primary"
            disabled={disabled}
            onClick={() => void load(quote)}
          >
            读取比价清单并预检
          </button>
          仅带入选定的采购数量和单据字段。单价、币别和运费不写入金蝶，请核对物料单位。
        </div>
      )}
      {(error || history.error) && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-2 text-red-800 dark:bg-red-950 dark:text-red-200"
        >
          {error || history.error}
        </p>
      )}
      <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-auto pr-1">
        {loading ? (
          <p role="status">正在检查 {loading}…</p>
        ) : batchId ? (
          batch ? (
            <fieldset className="min-w-0" disabled={!!history.error}>
              <BatchDetails key={batch.id} batch={batch} />
            </fieldset>
          ) : (
            !error && !history.error && <p>正在保存批次…</p>
          )
        ) : !data ? (
          <div className="grid h-full min-h-44 place-content-center rounded-xl border border-dashed px-8 text-center">
            <b>在系统中新增{orderLabels[kind].form}</b>
            <p className="mt-2 text-muted-foreground">
              先检查工作表，再核对分单和金蝶资料。仅导入首张表，支持 .xlsx 和
              .xls，最大 16 MB。多文件和手工编辑请从下单中心进入。
            </p>
            {kind === 'packaging' && (
              <p className="mt-2">
                基础信息按供应商、采购员和货主拆单。每条明细填货主，有多家候选时请指定归属。
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <b className="break-all">{data.filename}</b>
              <span>
                {data.sheet} · 第 1 / {data.sheetCount} 张表
              </span>
              <span>有效 {data.lines.length} 行</span>
              <span>空白 {data.empty} 行</span>
              <span className={data.issues.length ? 'text-destructive' : ''}>
                异常 {data.issues.length} 行
              </span>
            </div>
            {data.issues.length > 0 && (
              <section className="space-y-2 rounded-lg border border-amber-400 p-3">
                <div className="flex items-center justify-between">
                  <b>请先解决全部异常</b>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void handle(async () => {
                        const { downloadWorkbook } =
                          await import('@/lib/downloadWorkbook');
                        await downloadWorkbook('预检错误清单.xlsx', {
                          rows: [
                            ['工作表', '源行', '原因'],
                            ...data.issues.map((i) => [
                              data.sheet,
                              i.row,
                              i.reason,
                            ]),
                          ],
                        });
                      })
                    }
                  >
                    导出错误清单
                  </Button>
                </div>
                <RangePager
                  page={currentIssuePage}
                  size={50}
                  count={data.issues.length}
                  label="异常"
                  onPage={setIssuePage}
                />
                {data.issues
                  .slice(currentIssuePage * 50, (currentIssuePage + 1) * 50)
                  .map((i) => (
                    <p key={i.row}>
                      第 {i.row} 行 · {i.reason} {i.line?.materialNumber}
                      {i.candidates && (
                        <select
                          className="ml-2 rounded border bg-background p-1"
                          aria-label={'第 ' + i.row + ' 行选择供应商'}
                          value=""
                          onChange={(e) => {
                            setData(
                              resolveOwner(
                                data,
                                i.row,
                                e.target.value,
                                operator,
                              ),
                            );
                            choose(new Set());
                          }}
                        >
                          <option value="" disabled>
                            确认表头
                          </option>
                          {i.candidates.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.supplier} / {c.purchaser || '未指定采购员'} /
                              第 {c.id.slice(1)} 行
                            </option>
                          ))}
                        </select>
                      )}
                    </p>
                  ))}
              </section>
            )}
            {duplicate && (
              <label className="flex items-start gap-2 rounded-lg border border-amber-400 p-3">
                <input
                  type="checkbox"
                  checked={newIntent}
                  disabled={working}
                  onChange={(e) => setNewIntent(e.target.checked)}
                />
                已存在相同{data.digest ? '内容' : '文件名'}的批次（
                {duplicate.createdAt.slice(0, 10)}
                ）。我已核对批次记录，确认这是新的采购需求。
              </label>
            )}
            {!!data.lines.length && (
              <fieldset disabled={working} className="min-w-0">
                <PreviewTable
                  key={data.id}
                  lines={data.lines}
                  selected={selected}
                  onChange={choose}
                />
              </fieldset>
            )}
            {check && (
              <div className="space-y-1 rounded-lg bg-muted/40 p-3">
                <b>金蝶基础资料已核验 {check.checked} 项</b>
                {[...check.issues, ...check.unverified].map((msg) => (
                  <p key={msg}>{msg}</p>
                ))}
                {!!check.unverified.length && !check.issues.length && (
                  <label>
                    <input
                      type="checkbox"
                      checked={manual}
                      onChange={(e) => setManual(e.target.checked)}
                    />{' '}
                    我已在金蝶逐项核对未验证的资料
                  </label>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {data && (
        <footer className="shrink-0 space-y-2 border-t pt-3">
          <p className="text-xs text-muted-foreground">
            {kind === 'aftersale'
              ? '估价及含税单价固定为 0.01，请确认适用。'
              : kind === 'packaging'
                ? '收货组织由金蝶自定义表单带出，请确认当前组织。'
                : '委外组织使用当前登录组织。'}{' '}
            {businessDay()} · {BUSINESS_TIME_ZONE} ·{' '}
            {check ? '已检查金蝶资料' : '金蝶资料待核验'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto">
              原表 {data.lines.length + data.issues.length} 行 · 已选{' '}
              {chosen.length} · 排除 {data.lines.length - chosen.length} ·
              待确认 {data.issues.length} · <b>{quantityText(chosen)}</b>
            </span>
            <Button
              disabled={!canCheck}
              variant={canSend ? 'outline' : 'default'}
              onClick={() =>
                void handle(async () => {
                  setCheck(undefined);
                  setManual(false);
                  const controller = new AbortController();
                  active.current = controller;
                  const result = await checkMasters(chosen, controller.signal);
                  if (!controller.signal.aborted) setCheck(result);
                })
              }
            >
              核验金蝶资料
            </Button>
            {writeBlocked && (
              <span className="text-xs">当前只允许预检，未开放写入</span>
            )}
            <Button disabled={!canSend} onClick={() => void handle(send)}>
              创建 {plan.length} 张{orderLabels[kind].form}
            </Button>
          </div>
        </footer>
      )}
    </div>
  );
}
