import { useEffect, useState, useMemo, useRef, type ReactNode } from 'react';
import { Box, Grid2X2, RotateCw, Pause } from 'lucide-react';
import { Card, SearchBox, Table, Notice } from '../office/Common';
import type { Sheet } from '../office/files';
import { fmt, match, group } from '../insights/lines';
import { type Book } from './model';
import { inventoryReport, type PlanOptions, pointLabel } from './inventory';
import {
  type Position,
  type Slot,
  type Mode,
  warehouseSlots,
  stockAmounts,
  paints,
  palettes,
  rackLayout,
  modes,
} from './warehouse';
import { Mark, Pick, Open, Dimension, Report, Stats, Task } from './Shared';
import { tableSheet } from './workbook';
import type { rackScene, Angle } from './rackScene';

type StageProps = {
  positions: Position[];
  allowed: Set<string>;
  selected: string;
  onSlot: (id: string) => void;
  mode: Mode;
};
function Map2d({ positions, allowed, selected, onSlot, mode }: StageProps) {
  return (
    <div className="op-racks" aria-label="二维货位图">
      {Array.from(
        group(positions, (p) => p.slot.row),
        ([id, pts]) => {
          const first = pts[0].slot,
            maxY = Math.max(...pts.map((p) => p.y));
          return (
            <section key={id}>
              <b>
                {first.zone} · {first.aisle} 巷
              </b>
              <div
                style={{
                  gridTemplateColumns:
                    'repeat(' +
                    (Math.max(...pts.map((p) => p.x)) + 1) +
                    ',minmax(90px,1fr))',
                }}
              >
                {pts.map(({ slot: s, x, y }) => (
                  <button
                    key={s.id}
                    disabled={!allowed.has(s.id)}
                    title={s.label}
                    aria-label={s.label}
                    aria-pressed={selected === s.id}
                    onClick={() => onSlot(s.id)}
                    style={{
                      gridColumn: x + 1,
                      gridRow: maxY - y + 1,
                      borderLeftColor: paints[s.codes[mode]],
                    }}
                  >
                    <b>
                      {s.bay} 架 {s.level} 层
                    </b>
                    <small>{stockAmounts(s.points)}</small>
                  </button>
                ))}
              </div>
            </section>
          );
        },
      )}
    </div>
  );
}
function Stage(props: StageProps) {
  const { positions, allowed, selected, onSlot, mode } = props;
  const container = useRef<HTMLDivElement>(null),
    tip = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(false),
    [failed, warn] = useState(false),
    [spin, rotate] = useState(false);
  const [scene, ready] = useState<ReturnType<typeof rackScene>>();
  const [angle, choose] = useState<Angle>('全景');
  useEffect(() => {
    const host = container.current;
    if (!host || flat) return;
    let engine: ReturnType<typeof rackScene> | undefined,
      disposed = false;
    const onFail = () => {
      if (!disposed) {
        warn(true);
        setFlat(true);
      }
    };
    import('./rackScene')
      .then(({ rackScene }) => {
        if (disposed) return;
        engine = rackScene(host, positions, {
          onSlot,
          onFail,
          onHover(index, x, y) {
            const el = tip.current;
            if (!el) return;
            el.hidden = index < 0;
            if (index < 0) return;
            const s = positions[index].slot;
            el.textContent = s.label + ' · ' + stockAmounts(s.points);
            el.style.left =
              Math.max(
                6,
                Math.min(host.clientWidth - el.offsetWidth - 6, x + 14),
              ) + 'px';
            el.style.top =
              Math.max(
                6,
                Math.min(host.clientHeight - el.offsetHeight - 6, y + 15),
              ) + 'px';
          },
        });
        ready(engine);
      })
      .catch(onFail);
    return () => {
      disposed = true;
      engine?.dispose();
      host.replaceChildren();
    };
  }, [flat, positions, onSlot]);
  useEffect(() => {
    scene?.update(mode, allowed, selected);
  }, [scene, mode, allowed, selected]);
  useEffect(() => {
    scene?.rotate(spin);
  }, [scene, spin]);
  useEffect(() => {
    scene?.reset(angle);
  }, [scene, angle]);
  return (
    <>
      <div
        className={'wo-row spread op-view-control' + (flat ? '' : ' overlay')}
        data-no-export=""
      >
        <div className="wo-row">
          <button
            className="wo-btn sm"
            aria-pressed={!flat}
            onClick={() => {
              warn(false);
              setFlat(false);
            }}
          >
            <Box size={15} />
            3D
          </button>
          <button
            className="wo-btn sm"
            aria-pressed={flat}
            onClick={() => setFlat(true)}
          >
            <Grid2X2 size={15} />
            二维货位
          </button>
        </div>
        {!flat && (
          <div className="wo-row">
            {(['全景', '俯视', '正面'] as const).map((v) => (
              <button
                className="wo-btn sm"
                key={v}
                aria-pressed={angle === v}
                onClick={() => {
                  choose(v);
                  rotate(false);
                  scene?.reset(v);
                }}
              >
                {v}
              </button>
            ))}
            <button
              className="wo-btn sm"
              aria-pressed={spin}
              onClick={() => rotate(!spin)}
            >
              {spin ? <Pause size={15} /> : <RotateCw size={15} />}
              {spin ? '停止旋转' : '自动旋转'}
            </button>
          </div>
        )}
      </div>
      {failed && (
        <Notice tone="info">
          当前环境无法绘制 WebGL 2，已切换二维货位图。可点击 3D 重试。
        </Notice>
      )}
      {flat ? (
        <Map2d {...props} />
      ) : (
        <div className="op-stage">
          <div className="op-gl" ref={container} />
          <div className="op-tooltip" hidden ref={tip} />
          {!scene && <span className="op-loading">正在载入 3D 货架…</span>}
          <span className="op-gesture" data-no-export="">
            拖动旋转 · 滚轮缩放 · 右键平移 · 点选货位
          </span>
        </div>
      )}
    </>
  );
}
function SlotView({ s, data, mode }: { s: Slot; data: Book; mode: Mode }) {
  return (
    <aside className="op-slot">
      <span className="wo-sub">
        {s.mapped ? '已匹配坐标' : '示意位置 · 未匹配实物坐标'}
      </span>
      <strong>{s.label}</strong>
      <Mark bad={s.codes[mode] === 2} ok={!s.codes[mode]}>
        {palettes[mode][s.codes[mode]]}
      </Mark>
      <h3>{stockAmounts(s.points)}</h3>
      <p className="wo-sub">
        {s.points.length} 条库存 · {s.items.length} 组物料
      </p>
      {s.items.slice(0, 3).map((g) => (
        <div key={g.id} className="op-slot-line">
          <Dimension r={g.r} />
          <p>
            同物料组 · {g.plan.status}
            {g.plan.suggestion ? ' ' + fmt(g.plan.suggestion, 6) : ''}
          </p>
          <p>
            {g.flow && !g.idleUnknown
              ? '组内呆滞 ' + fmt(g.idle, 6) + ' ' + g.r.unit
              : '组内呆滞待核对'}
          </p>
        </div>
      ))}
      {s.items.length > 3 && <div className="wo-sub">其余物料见下方明细</div>}
      <Task
        data={data}
        title={
          '核对 ' +
          s.points[0].r.warehouse +
          ' · ' +
          (s.mapped ? s.label : s.points[0].r.fid)
        }
      />
    </aside>
  );
}
function slotsExcel(list: Slot[]): Sheet[] {
  return [
    {
      name: '货位分布',
      rows: [
        [
          '仓库',
          '货位',
          '位置来源',
          '库存标识',
          '物料',
          '货主',
          '库存状态',
          '单位',
          '数量',
          '可用量',
          '差额',
          '独立冻结',
          '独立待检',
          '其他限制',
          '核对',
          '补货',
          '库龄',
        ],
        ...list.flatMap((s) =>
          s.points.map(({ r, loc, delta, status }) => [
            r.warehouse,
            s.label,
            s.mapped ? '匹配库位' : '示意位置',
            r.fid,
            pointLabel(r),
            r.owner,
            r.stockState,
            r.unit,
            r.qty,
            r.available,
            delta,
            loc?.frozen,
            loc?.testing,
            loc?.other,
            status,
            palettes.补货[s.codes.补货],
            palettes.库龄[s.codes.库龄],
          ]),
        ),
      ],
    },
    tableSheet(
      'stock',
      list.flatMap((s) => s.points.map((v) => v.r)),
    ),
    tableSheet(
      'locations',
      list.flatMap((s) => s.points.flatMap((v) => (v.loc ? [v.loc] : []))),
    ),
  ];
}
function Store({
  data,
  wh,
  slots,
  options,
  selector,
}: {
  data: Book;
  wh: string;
  slots: Slot[];
  options: PlanOptions;
  selector: (reset: () => void) => ReactNode;
}) {
  const [mode, color] = useState<Mode>('可用量'),
    [zone, area] = useState(''),
    [filter, choose] = useState(''),
    [q, search] = useState('');
  const [level, pickLevel] = useState(''),
    [page, turn] = useState(0),
    [id, onSlot] = useState('');
  const pages = useMemo(() => rackLayout(slots), [slots]);
  const visible = useMemo(
    () =>
      slots.filter(
        (s) =>
          (!zone || s.zone === zone) &&
          (!level || String(s.level) === level) &&
          (!filter || palettes[mode][s.codes[mode]] === filter) &&
          (!q.trim() ||
            s.label.toLowerCase().includes(q.toLowerCase().trim()) ||
            !!match(
              s.points.map((v) => v.r),
              q,
            ).length),
      ),
    [slots, zone, level, filter, mode, q],
  );
  const allowed = useMemo(() => new Set(visible.map((s) => s.id)), [visible]);
  const filteredPages = pages.filter((p) =>
    p.some((v) => allowed.has(v.slot.id)),
  );
  const index = Math.min(page, Math.max(0, filteredPages.length - 1)),
    positions = filteredPages[index];
  const list =
    positions?.map((p) => p.slot).filter((s) => allowed.has(s.id)) ?? [];
  const selected = list.find((s) => s.id === id) ?? list[0];
  const n = (k: number) => visible.filter((s) => s.codes[mode] === k).length;
  const reset = () => {
    area('');
    choose('');
    pickLevel('');
    search('');
    turn(0);
  };
  return (
    <Report
      visual
      action={selector(() => {
        reset();
        onSlot('');
      })}
      title={wh + ' · 货位图'}
      data={data}
      settings={[
        ['仓库', wh],
        ['库区', zone || '全部'],
        ['层', level || '全部'],
        ['着色', mode],
        ['消耗期天', options.history],
        ['呆滞阈值天', options.slow],
        ['默认采购天', options.lead],
        ['默认复核天', options.cycle],
        ['默认安全量', options.safety],
        ['筛选', filter || '全部'],
        ['检索', q],
        [
          '口径',
          '按货位展示匹配物料所在的整组库存。无坐标时仅为示意。库龄与补货按同仓同货主同物料组计算。',
        ],
      ]}
      sheets={() => slotsExcel(visible)}
    >
      <Stats
        items={[
          ['匹配货位', visible.length],
          ['已匹配坐标', visible.filter((s) => s.mapped).length],
          [
            '含可用量疑点',
            visible.filter((s) => s.codes.可用量 > 0).length,
            true,
          ],
          ['库存行', visible.reduce((a, s) => a + s.points.length, 0)],
        ]}
      />
      <Card className="op-map-card">
        <h2 className="sr-only">分区与货架</h2>
        <div className="wo-row op-map-filter" data-no-export="">
          <SearchBox
            value={q}
            onChange={(v) => {
              search(v);
              turn(0);
            }}
            placeholder="搜索货位、物料、批号"
          />
          <Pick
            all="全部区域"
            choices={slots.map((s) => s.zone)}
            value={zone}
            onChange={(v) => {
              area(v);
              turn(0);
            }}
          />
          <Pick
            all="全部层"
            choices={slots.map((s) => String(s.level))}
            value={level}
            onChange={(v) => {
              pickLevel(v);
              turn(0);
            }}
          />
          <label>
            着色{' '}
            <select
              className="wo-field"
              aria-label="着色"
              value={mode}
              onChange={(e) => {
                color(e.target.value as Mode);
                choose('');
                turn(0);
              }}
            >
              {modes.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <button className="wo-btn sm" onClick={reset}>
            清除筛选
          </button>
        </div>
        <div className="op-legend">
          {palettes[mode].map((t, i) => (
            <button
              key={t}
              aria-pressed={filter === t}
              onClick={() => {
                choose(t === filter ? '' : t);
                turn(0);
              }}
            >
              <i style={{ background: paints[i] }} />
              {t} · {n(i)}
            </button>
          ))}
        </div>
        {visible.some((s) => !s.mapped) && (
          <Notice tone="info">
            部分库存缺少巷道、货架或层号，统一放入示意区。示意位置不能用于实际拣货。
          </Notice>
        )}
        {selected && positions ? (
          <div className="op-warehouse">
            <div>
              <Stage
                key={wh}
                positions={positions}
                selected={selected.id}
                onSlot={onSlot}
                mode={mode}
                allowed={allowed}
              />
              {filteredPages.length > 1 && (
                <div className="wo-row mt-2" data-no-export="">
                  <button
                    className="wo-btn sm"
                    disabled={!index}
                    onClick={() => turn(index - 1)}
                  >
                    上一分区
                  </button>
                  第 {index + 1} / {filteredPages.length} 组 · 当前{' '}
                  {list.length} 个货位
                  <button
                    className="wo-btn sm"
                    disabled={index === filteredPages.length - 1}
                    onClick={() => turn(index + 1)}
                  >
                    下一分区
                  </button>
                </div>
              )}
            </div>
            <SlotView s={selected} data={data} mode={mode} />
          </div>
        ) : (
          <div className="wo-empty">没有符合条件的货位。</div>
        )}
        <p className="wo-sub mt-3">
          按实际编号顺序等距展示，筛选保留货位相对位置，命中任一物料会显示整个货位。补货和库龄按同仓、同货主、同物料组标记，采用{' '}
          {options.history} 天消耗期和 {options.slow}
          天呆滞阈值，优先使用库存参数。货位同时有多种状态时，优先显示已知的较高风险。数量查看明细，箱体大小固定。
        </p>
      </Card>
      {selected && (
        <Card
          title={'选中货位 · ' + selected.label}
          sub="库存依据按行核对，未合并不同计量单位。"
        >
          <Table
            key={selected.id}
            items={selected.points}
            columns={[
              '物料',
              '库存标识',
              '货主',
              '批号',
              '状态',
              '基本库存',
              '预留',
              '来源可用量',
              '差额',
              '核对',
            ]}
            render={(p) => [
              <Dimension r={p.r} />,
              p.r.fid,
              p.r.owner,
              p.r.lot,
              p.r.stockState,
              fmt(p.r.qty, 6),
              fmt(p.r.reserved, 6),
              fmt(p.r.available, 6),
              fmt(p.delta, 6),
              <Mark bad={!!p.issue}>{p.status}</Mark>,
            ]}
          />
        </Card>
      )}
      <Card
        title="货位列表"
        sub="可通过列表直接定位背面或被遮挡的货位。Excel 包含所有匹配分区。"
      >
        <Table
          key={JSON.stringify([filter, zone, q, level, page])}
          size={8}
          items={list}
          columns={[
            '货位',
            '位置来源',
            '物料',
            '基本库存',
            '库存行',
            '着色依据',
          ]}
          render={(s) => [
            <Open active={selected === s} onClick={() => onSlot(s.id)}>
              {s.label}
            </Open>,
            s.mapped ? '已匹配' : '示意',
            pointLabel(s.points[0].r) + (s.items.length > 1 ? ' 等' : ''),
            stockAmounts(s.points),
            s.points.length,
            <Mark bad={s.codes[mode] === 2}>
              {palettes[mode][s.codes[mode]]}
            </Mark>,
          ]}
        />
      </Card>
    </Report>
  );
}
export default function WarehouseView({
  data,
  options,
}: {
  data: Book;
  options: PlanOptions;
}) {
  const report = useMemo(() => inventoryReport(data, options), [data, options]);
  const names = Array.from(new Set(report.details.map((p) => p.r.warehouse!)));
  const [wh, warehouse] = useState(names[0]);
  const slots = useMemo(
    () => warehouseSlots(report, wh, options.slow),
    [report, wh, options.slow],
  );
  const selector = (reset: () => void) => (
    <div className="wo-row" data-no-export="">
      <label>
        仓库{' '}
        <select
          className="wo-field"
          aria-label="仓库"
          value={wh}
          onChange={(e) => {
            reset();
            warehouse(e.target.value);
          }}
        >
          {names.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <span className="wo-sub op-slot-count">
        共 {names.length} 个仓库 · 当前 {slots.length} 个货位
      </span>
    </div>
  );
  return (
    <div className="wo-stack">
      {report.notes.map((s) => (
        <Notice key={s} tone="info">
          {s}
        </Notice>
      ))}
      <Store
        selector={selector}
        data={data}
        wh={wh}
        slots={slots}
        options={options}
      />
    </div>
  );
}
