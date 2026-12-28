import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Compass,
  LocateFixed,
  Minus,
  X,
} from 'lucide-react';
import { guidedTopic } from './stages';
import { useStage, useHighlight } from './useHighlight';
import { PocketHelp } from './Support';
import { coursePath, findLesson } from './course';
import { goals } from './tasks';
import './guide.css';
import './helper.css';

const modes = ['跟着做', '查名词', '遇到问题'] as const;
function missing(anchor: string) {
  if (anchor === '@import-list')
    return '选好文件并读取成功后，这里才会出现工作表。';
  if (anchor === '@result') return '还没有结果？先用示例、导入或查询取得明细。';
  if (anchor === '@order-verify') return '切到预检并添加明细后，才能核验。';
  return '当前没有找到对应位置。检查所选模式，或先看下一步。';
}

export default function Walkthrough({
  path,
  close,
}: {
  path: string;
  close: () => void;
}) {
  const { screen, detail, welcome } = useStage();
  const { title, steps } = guidedTopic(path, screen, detail, welcome);
  const stage = [path, screen, detail, welcome].join('|');
  const [step, set] = useState({ stage, i: 0 });
  const i = step.stage === stage ? Math.min(step.i, steps.length - 1) : 0;
  // A real page change starts a new set of directions, even on the same URL.
  if (step.stage !== stage) set({ stage, i: 0 });
  const [mode, select] = useState<(typeof modes)[number]>('跟着做');
  const [mini, fold] = useState(false);
  const instructions = mode === modes[0];
  const panel = useRef<HTMLElement>(null);
  const [heading, body, anchor] = steps[i];
  const last = i === steps.length - 1;
  const { corner, status, locate, swap } = useHighlight(
    instructions && !mini ? anchor : undefined,
    panel,
    stage + '|' + i,
  );
  const course = findLesson(
    path === '/'
      ? 'order'
      : path === '/orders' && detail === 'excel'
        ? 'excel'
        : goals.find((t) => t.path.split('?')[0] === path && t.practice)
            ?.practice,
  );
  useEffect(() => {
    const open = () => {
      fold(false);
      select('跟着做');
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return;
      const node = e.target;
      if (
        node instanceof Element &&
        node.closest(
          'input,select,textarea,[contenteditable=true],[role=combobox],[role=grid]',
        )
      )
        return;
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (
        !instructions ||
        mini ||
        (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')
      )
        return;
      if (
        node instanceof Element &&
        node !== document.body &&
        !node.closest('[aria-label="分步引导"],[aria-label="本页引导"]')
      )
        return;
      e.preventDefault();
      set({
        stage,
        i: Math.max(
          0,
          Math.min(steps.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)),
        ),
      });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('whoosh-guide-open', open);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('whoosh-guide-open', open);
    };
  }, [close, i, instructions, mini, stage, steps.length]);
  return createPortal(
    <aside
      className={'learn-helper ' + (mini ? 'small' : corner)}
      aria-label="分步引导"
      ref={panel}
      aria-keyshortcuts="ArrowLeft ArrowRight Escape"
      data-no-export=""
    >
      {mini ? (
        <button
          type="button"
          className="wo-btn primary"
          onClick={() => fold(false)}
        >
          <Compass size={16} />
          继续引导
        </button>
      ) : (
        <>
          <div className="learn-bar">
            <Compass size={17} />
            <strong>{title}</strong>
            <button
              type="button"
              aria-label="移动引导位置"
              title="移到另一边"
              onClick={swap}
            >
              <ArrowLeftRight size={16} />
            </button>
            <button
              type="button"
              aria-label="收起引导"
              title="收起引导"
              onClick={() => fold(true)}
            >
              <Minus size={16} />
            </button>
            <button
              type="button"
              aria-label="关闭引导"
              title="关闭引导 (Esc)"
              onClick={close}
            >
              <X size={17} />
            </button>
          </div>
          <div className="learn-modes" role="group" aria-label="帮助方式">
            {modes.map((t) => (
              <button
                type="button"
                key={t}
                aria-pressed={mode === t}
                onClick={() => select(t)}
              >
                {t}
              </button>
            ))}
          </div>
          {instructions ? (
            <div>
              <div className="learn-index">
                <span>
                  第 {i + 1} / {steps.length} 步
                </span>
                <div aria-hidden>
                  {steps.map((_, n) => (
                    <i key={n} className={n <= i ? 'seen' : ''} />
                  ))}
                </div>
                {anchor && (
                  <button
                    type="button"
                    onClick={locate}
                    className="learn-link"
                    title="滚动到当前要操作的位置"
                  >
                    <LocateFixed size={14} />
                    {status === 'missing' ? '再次查找' : '定位'}
                  </button>
                )}
              </div>
              <div aria-live="polite" aria-atomic="true" className="learn-copy">
                <h2>{heading}</h2>
                <p>{body}</p>
                {anchor && status === 'missing' && (
                  <small>{missing(anchor)}</small>
                )}
                {anchor && status === 'disabled' && (
                  <small>
                    这个按钮暂时不可用。先检查上一步的内容和连接状态。
                  </small>
                )}
              </div>
              <div className="learn-nav">
                <span>仅切换说明</span>
                <button
                  type="button"
                  className="wo-btn sm"
                  disabled={!i}
                  onClick={() => set({ stage, i: i - 1 })}
                >
                  <ArrowLeft size={13} />
                  上一步
                </button>
                <button
                  type="button"
                  className="wo-btn primary sm"
                  onClick={() => (last ? close() : set({ stage, i: i + 1 }))}
                >
                  {last ? '完成引导' : '下一步'}
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          ) : (
            <PocketHelp
              key={mode}
              path={path}
              terms={mode === '查名词'}
              close={close}
            />
          )}
          <div className="learn-helper-foot">
            <Link to="/work/guide" onClick={close} className="learn-link">
              全部指南
            </Link>
            {course && (
              <Link
                to={coursePath(course)}
                className="learn-link"
                onClick={close}
              >
                练习 · {course.name}
              </Link>
            )}
          </div>
        </>
      )}
    </aside>,
    document.body,
  );
}
