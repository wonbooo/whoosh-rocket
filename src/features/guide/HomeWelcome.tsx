import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  X,
  GraduationCap,
  Compass,
} from 'lucide-react';
import { coursePath, hideWelcome, lessons, useCourse } from './course';
import './welcome.css';
export default function HomeWelcome() {
  const { progress, current, count, hidden, temporary } = useCourse();
  if (hidden) return null;
  const first = !progress.recent && !Object.keys(progress.steps).length;
  const step = current ? progress.steps[current.id] || 0 : 0;
  return (
    <section
      data-guide="welcome"
      aria-label="新手入门"
      className="learn-welcome"
    >
      <span className="learn-insignia" aria-hidden>
        {current ? <GraduationCap size={25} /> : <Check size={22} />}
      </span>
      <div className="learn-intro">
        <h2>
          {!current
            ? '已完成全部新手练习'
            : first
              ? '第一次用？从一笔采购开始'
              : (step ? '继续练习 · ' : count ? '下一课 · ' : '入门练习 · ') +
                current.name}
        </h2>
        <p>
          {!current
            ? '需要时按 F1，边看当前页面边找答案。'
            : first
              ? '跟着算采购量、填草稿、查错。用模拟数据，不用登录，也不会真的下单。'
              : step
                ? '下一步是「' +
                  current.steps[step] +
                  '」。' +
                  (temporary
                    ? '进度仅在本次打开时保留。'
                    : '上次通过的步骤已保留。')
                : current.task}
        </p>
      </div>
      <div className="learn-welcome-actions">
        {current && (
          <Link className="wo-btn primary" to={coursePath(current)}>
            {step
              ? '继续练习'
              : count
                ? '开始下一课'
                : '开始练习 · ' + current.minutes + ' 分钟'}{' '}
            <ArrowRight size={15} />
          </Link>
        )}
        <button
          type="button"
          className="wo-btn"
          onClick={() => window.dispatchEvent(new Event('whoosh-guide-open'))}
        >
          <Compass size={15} />
          认识界面
        </button>
        <Link className="wo-btn" to="/work/guide/tasks">
          <BookOpen size={15} />
          按任务找功能
        </Link>
        <Link className="wo-btn link" to="/work/guide">
          {first ? '全部指南' : '全部指南 · ' + count + '/' + lessons.length}
        </Link>
      </div>
      <button
        type="button"
        title="收起，可在使用指南中恢复"
        aria-label="收起新手提示"
        className="learn-dismiss"
        onClick={() => hideWelcome(true)}
      >
        <X size={16} />
      </button>
    </section>
  );
}
