import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Heart,
  Play,
  Pause,
  RotateCcw,
  X,
} from 'lucide-react';
import { navigation } from '../features/office/routes';
import { Card, Notice, SearchBox } from '../features/office/Common';
import { useDecision } from '@/components/shared/useDecision';
import {
  gallery,
  additions,
  styleFor,
  palettes,
  type SceneId,
  type SceneStyle,
} from './gallery';
import {
  useAppearance,
  chooseScene,
  defaults,
  persistAppearance,
  previewAppearance,
  themeValues,
  type Appearance,
} from './appearance';
const groups = [
  '全部',
  '本次新增',
  '收藏',
  '浅色',
  '深色',
  ...new Set(gallery.map((t) => t.family)),
];
function List({
  items,
  value,
  change,
}: {
  items: SceneStyle[];
  value: SceneId;
  change: (id: SceneId) => void;
}) {
  return (
    <select
      className="wo-field"
      value={value}
      onChange={(e) => change(e.target.value as SceneId)}
    >
      {items.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}
function apply(patch: Partial<Appearance>) {
  persistAppearance({ ...useAppearance.getState().saved, ...patch });
}
const modeNames = {
  manual: '手动选择',
  system: '跟随系统',
  time: '定时切换',
  daily: '每日轮换',
};
const rangeLabels = {
  speed: '动效速度',
  particles: '粒子密度',
  dim: '场景亮度',
  opacity: '面板不透明度',
  blur: '背景模糊',
  font: '界面字号',
};
const sliders = [
  ['speed', 0.25, 2, 0.25, '×'],
  ['particles', 0, 2, 0.25, '×'],
  ['dim', 30, 125, 5, '%'],
  ['opacity', 65, 100, 1, '%'],
  ['blur', 0, 22, 1, ' px'],
  ['font', 85, 125, 5, '%'],
] as const;
function Options() {
  const { saved: p, scene: t, reduced } = useAppearance();
  const decision = useDecision();
  const [page, select] = useState('/'),
    [id, change] = useState<SceneId>(t.id);
  const [status, set] = useState('');
  useEffect(() => {
    const check = () => set(document.documentElement.dataset.renderer ?? '');
    const observer = new MutationObserver(check);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-renderer'],
    });
    check();
    return () => observer.disconnect();
  }, []);
  const day = gallery.filter((t) => !t.dark),
    night = gallery.filter((t) => t.dark),
    colors = themeValues(t, p);
  return (
    <>
      <Card
        title="自动切换"
        sub="页面指定的主题优先。手动应用主题会切回手动模式。"
        action={
          <button
            className="wo-btn"
            onClick={async () => {
              if (
                await decision.confirm(
                  '重置配色、动效、页面指定和收藏列表？',
                  '恢复默认外观',
                  '恢复默认',
                )
              ) {
                previewAppearance();
                persistAppearance(defaults());
              }
            }}
          >
            <RotateCcw size={14} />
            恢复默认
          </button>
        }
      >
        {decision.dialog}
        <div className="wo-row">
          {(Object.keys(modeNames) as (keyof typeof modeNames)[]).map((k) => (
            <button
              key={k}
              className="wo-btn"
              aria-pressed={p.mode === k}
              onClick={() => {
                previewAppearance();
                apply({ mode: k });
              }}
            >
              {modeNames[k]}
            </button>
          ))}
        </div>
        {p.mode === 'daily' && (
          <p className="wo-sub pt-3">
            每天零点从收藏的主题中轮换。没有收藏时使用全部主题。
          </p>
        )}
        {['system', 'time'].includes(p.mode) && (
          <div className="wo-filter mt-3">
            <label className="wo-label">
              日间 / 浅色
              <List
                value={p.day}
                items={day}
                change={(day) => apply({ day })}
              />
            </label>
            <label className="wo-label">
              夜间 / 深色
              <List
                value={p.night}
                items={night}
                change={(night) => apply({ night })}
              />
            </label>
            {p.mode === 'time' &&
              (['sunrise', 'sunset'] as const).map((k, i) => (
                <label key={k} className="wo-label">
                  {i ? '夜间开始' : '日间开始'}
                  <select
                    className="wo-field"
                    value={p[k]}
                    onChange={(e) => apply({ [k]: +e.target.value })}
                  >
                    {Array.from({ length: 24 }, (_, n) => (
                      <option
                        disabled={n === p[i ? 'sunrise' : 'sunset']}
                        value={n}
                        key={n}
                      >
                        {String(n).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>
              ))}
          </div>
        )}
        <div className="wo-filter mt-4">
          <label className="wo-label">
            指定页面
            <select
              value={page}
              className="wo-field"
              onChange={(e) => select(e.target.value)}
            >
              {navigation.map((v) => (
                <option key={v.to} value={v.to}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className="wo-label">
            使用主题
            <List items={gallery} value={id} change={change} />
          </label>
          <button
            className="wo-btn"
            onClick={() => apply({ overrides: { ...p.overrides, [page]: id } })}
          >
            添加或更新
          </button>
        </div>
        <div className="wo-row pt-3">
          {Object.entries(p.overrides).map(([url, id]) => (
            <button
              className="wo-btn sm"
              key={url}
              title="点击移除指定"
              onClick={() => {
                const overrides = { ...p.overrides };
                delete overrides[url];
                apply({ overrides });
              }}
            >
              {navigation.find((v) => v.to === url)?.label ?? url} ·{' '}
              {styleFor(id).name} ×
            </button>
          ))}
        </div>
      </Card>
      <Card
        title="动效与性能"
        sub={
          t.id === 'paper'
            ? '浅纸不使用显卡绘制背景'
            : !p.motion || p.fps === 0
              ? '静态模式使用本机预览图，不启动 3D 渲染'
              : status === 'poster'
                ? '当前设备使用静态图回退'
                : reduced
                  ? '系统已开启减少动态效果，仅绘制静态帧'
                  : '切换场景后复用画布，窗口隐藏时停绘。默认上限 30 帧。'
        }
      >
        <div className="wo-row">
          {(
            [
              ['motion', '场景动画'],
              ['parallax', '鼠标视差'],
              ['adaptive', '繁忙时降帧'],
              ['idle', '空闲时降帧'],
              ['effects', '启动与操作反馈'],
            ] as const
          ).map(([key, label]) => (
            <label className="wo-btn" key={key}>
              <input
                type="checkbox"
                checked={key === 'motion' ? p.motion && p.fps > 0 : p[key]}
                onChange={(e) =>
                  apply(
                    key === 'motion'
                      ? { motion: e.target.checked, fps: p.fps || 30 }
                      : { [key]: e.target.checked },
                  )
                }
              />
              {label}
            </label>
          ))}
        </div>
        <div className="wo-row my-4">
          <span className="wo-sub">帧率上限</span>
          {([0, 15, 30, 60] as const).map((fps) => (
            <button
              className="wo-btn"
              key={fps}
              aria-pressed={fps === (p.motion ? p.fps : 0)}
              onClick={() => apply({ fps, motion: fps > 0 })}
            >
              {fps ? fps + ' 帧' : '静态'}
            </button>
          ))}
        </div>
        <div className="wo-grid">
          {sliders.map(([k, min, max, step, unit]) => (
            <label key={k} className="wo-label">
              <span className="wo-row spread">
                {rangeLabels[k]}
                <b>{p[k] + unit}</b>
              </span>
              <input
                type="range"
                aria-label={rangeLabels[k]}
                min={min}
                max={max}
                step={step}
                value={p[k]}
                onChange={(e) => apply({ [k]: e.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
      </Card>
      <Card
        title="界面与图表配色"
        sub="颜色只影响外观，不影响指标含义。强调色与当前面板的对比度不足时采用主题默认值。"
      >
        <div className="wo-filter">
          <label className="wo-label">
            自选强调色
            <input
              type="color"
              className="wo-field"
              value={p.accent || t.accent}
              onChange={(e) => apply({ accent: e.target.value })}
            />
          </label>
          <button className="wo-btn" onClick={() => apply({ accent: '' })}>
            使用主题色
          </button>
          <label className="wo-label">
            图表色板
            <select
              className="wo-field"
              value={p.palette}
              onChange={(e) =>
                apply({ palette: e.target.value as Appearance['palette'] })
              }
            >
              {Object.entries(palettes).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <span className="wo-row pb-2">
            {colors.colors.slice(0, 7).map((c, i) => (
              <i
                className="h-5 w-5 rounded-full"
                style={{ background: c }}
                key={i}
              />
            ))}
          </span>
        </div>
        {p.accent && colors.accent !== p.accent && (
          <Notice tone="info">
            已保留你的颜色选择。本主题下自动改用 {t.accent}，以便阅读。
          </Notice>
        )}
      </Card>
    </>
  );
}
export default function AppearancePage() {
  const { saved: p, preview, scene: t, error } = useAppearance();
  const [q, search] = useState(''),
    [which, set] = useState('全部'),
    [full, expand] = useState(false),
    [tab, section] = useState('主题库');
  const visible = gallery.filter(
    (s) =>
      [s.name, s.family, s.description]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()) &&
      (which === '全部' ||
        (which === '本次新增' && additions.some((a) => a.id === s.id)) ||
        which === s.family ||
        which === (s.dark ? '深色' : '浅色') ||
        (which === '收藏' && p.favorites.includes(s.id))),
  );
  const current = gallery.indexOf(t);
  function move(n: number) {
    previewAppearance(
      gallery[(current + n + gallery.length) % gallery.length].id,
    );
  }
  useEffect(() => () => previewAppearance(), []);
  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    root.dataset.immersive = 'true';
    window.dispatchEvent(new Event('wo-immersive'));
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false);
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        const i = gallery.indexOf(useAppearance.getState().scene);
        previewAppearance(
          gallery[
            (i + (e.key === 'ArrowRight' ? 1 : -1) + gallery.length) %
              gallery.length
          ].id,
        );
      }
    };
    document.addEventListener('keydown', keys);
    return () => {
      delete root.dataset.immersive;
      window.dispatchEvent(new Event('wo-immersive'));
      document.removeEventListener('keydown', keys);
    };
  }, [full]);
  const previous = (
    <button className="wo-btn" aria-label="上一套主题" onClick={() => move(-1)}>
      <ChevronLeft size={15} />
    </button>
  );
  const next = (
    <button className="wo-btn" aria-label="下一套主题" onClick={() => move(1)}>
      <ChevronRight size={15} />
    </button>
  );
  const controls = (
    <div className="wo-row">
      {previous}
      {next}
      {t.id !== 'paper' && (
        <button
          className="wo-btn"
          aria-label={p.motion && p.fps ? '暂停动画' : '播放动画'}
          onClick={() =>
            apply({ motion: !p.motion || !p.fps, fps: p.fps || 30 })
          }
        >
          {p.motion && p.fps ? <Pause size={15} /> : <Play size={15} />}
        </button>
      )}
      <button className="wo-btn" onClick={() => expand(!full)}>
        {full ? <X size={15} /> : <Expand size={15} />}
        {full ? '退出预览' : '沉浸预览'}
      </button>
      {preview && (
        <>
          <button
            className="wo-btn primary"
            onClick={() => {
              chooseScene(preview);
              expand(false);
            }}
          >
            <Check size={15} />
            应用主题
          </button>
          <button className="wo-btn" onClick={() => previewAppearance()}>
            还原预览
          </button>
        </>
      )}
    </div>
  );
  return (
    <div className="wo-wrap wo-appearance">
      {full &&
        createPortal(
          <div
            className="wo-theatre"
            role="dialog"
            aria-label="沉浸预览"
            data-world-zone=""
          >
            <div className="wo-card wo-row spread">
              <b>{t.name}</b>
              {controls}
            </div>
          </div>,
          document.body,
        )}
      <section className="wo-banner wo-stack" data-world-zone="">
        <div className="wo-row">
          <span className="wo-badge">
            {preview ? '预览中' : modeNames[p.mode]}
          </span>
          <span className="wo-sub">
            外观与主题 / {current + 1} · {gallery.length}
          </span>
        </div>
        <h1>{t.name}</h1>
        <p>{t.description}</p>
        {controls}
      </section>
      <Notice>{error}</Notice>
      <div className="wo-row spread">
        <div className="wo-row">
          {['主题库', '个性设置'].map((v) => (
            <button
              key={v}
              className="wo-btn"
              aria-pressed={tab === v}
              onClick={() => section(v)}
            >
              {v}
            </button>
          ))}
        </div>
        {tab === '主题库' && (
          <SearchBox
            value={q}
            onChange={search}
            placeholder="搜索名称或场景…"
          />
        )}
      </div>
      {tab === '主题库' ? (
        <>
          <div className="wo-row">
            {groups.map((v) => (
              <button
                className="wo-btn sm"
                key={v}
                aria-pressed={which === v}
                onClick={() => set(v)}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="wo-gallery">
            {visible.map((s) => {
              const fave = p.favorites.includes(s.id);
              return (
                <article
                  key={s.id}
                  className={'wo-tile ' + (s === t ? 'chosen' : '')}
                >
                  <button
                    className="wo-picture"
                    onClick={() => {
                      previewAppearance(s.id);
                      window.scrollTo({ top: 0, behavior: 'instant' });
                    }}
                    aria-label={'预览' + s.name}
                    aria-pressed={s === t}
                  >
                    {s.id === 'paper' ? (
                      <div className="wo-paper-preview">
                        <b>咻咻</b>
                        <span /> <span /> <span />
                      </div>
                    ) : (
                      <img
                        src={'/scenes/' + s.id + '.webp'}
                        alt=""
                        loading="lazy"
                      />
                    )}
                    <span className="wo-picture-action">预览</span>
                  </button>
                  <div className="wo-row spread px-4 pt-3">
                    <strong>{s.name}</strong>
                    <button
                      className="wo-btn sm link"
                      onClick={() =>
                        apply({
                          favorites: fave
                            ? p.favorites.filter((id) => id !== s.id)
                            : [s.id, ...p.favorites],
                        })
                      }
                      aria-label={(fave ? '取消收藏' : '收藏') + s.name}
                      aria-pressed={fave}
                    >
                      <Heart size={16} fill={fave ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="wo-row spread px-4 pb-4 pt-1">
                    <span className="wo-sub">
                      {s.family} · {s.dark ? '深色' : '浅色'}
                    </span>
                    <button
                      className="wo-btn sm"
                      aria-label={'应用' + s.name}
                      onClick={() => chooseScene(s.id)}
                    >
                      {t === s && !preview ? (
                        <>
                          <Check size={13} />
                          使用中
                        </>
                      ) : (
                        '应用'
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
          {!visible.length && <p className="wo-empty">没有符合条件的主题</p>}
        </>
      ) : (
        <Options />
      )}
    </div>
  );
}
