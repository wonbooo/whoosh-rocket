import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Compass, ArrowRight, X } from 'lucide-react';
const key = 'whoosh.hide-welcome.v1';
export default function HomeWelcome() {
  const [dismissed, hide] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  if (dismissed) return null;
  return (
    <section
      data-guide="welcome"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3"
    >
      <span className="rounded-xl bg-primary/10 p-2 text-primary">
        <Compass size={22} />
      </span>
      <div className="mr-auto">
        <h2 className="text-sm font-semibold">第一次使用？先试一张图</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          示例无需连接账套。随时按 F1 打开当前页引导。
        </p>
      </div>
      <Link
        className="wo-btn primary"
        to="/work/charts"
        state={{ startGuide: true }}
      >
        跟着做图 <ArrowRight size={14} />
      </Link>
      <Link className="wo-btn" to="/work/guide">
        全部指南
      </Link>
      <button
        type="button"
        title="收起新手提示"
        aria-label="收起新手提示"
        className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
        onClick={() => {
          hide(true);
          try {
            localStorage.setItem(key, '1');
          } catch {
            /* Dismissed until the page is closed. */
          }
        }}
      >
        <X size={15} />
      </button>
    </section>
  );
}
