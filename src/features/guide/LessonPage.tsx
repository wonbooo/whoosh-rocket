import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Lightbulb,
  RotateCcw,
  ShieldCheck,
  BookOpen,
  AlertCircle,
} from 'lucide-react';
import {
  lessons,
  markStep,
  coursePath,
  useCourse,
  type Lesson,
} from './course';
import {
  exercises,
  validateStep,
  type Answers,
  type Control,
} from './exercises';
import Example from './Example';

function Input({
  field,
  value,
  set,
  error,
}: {
  field: Control;
  value: string;
  set: (v: string) => void;
  error?: string;
}) {
  const id = 'practice-' + field.id;
  const attributes = {
    id,
    name: field.id,
    'aria-invalid': !!error,
    'aria-describedby': error ? id + '-error' : undefined,
  };
  const errorText = error && (
    <span id={id + '-error'} className="learn-error">
      {error}
    </span>
  );
  if (field.kind === 'choose')
    return (
      <fieldset className="learn-choices">
        <legend>{field.label}</legend>
        {field.options?.map(([key, label]) => (
          <label
            key={key}
            className={'learn-choice' + (value === key ? ' chosen' : '')}
          >
            <input
              type="radio"
              name={field.id}
              value={key}
              checked={value === key}
              onChange={() => set(key)}
              aria-invalid={!!error}
              aria-describedby={attributes['aria-describedby']}
            />
            <span>{label}</span>
          </label>
        ))}
        {errorText}
      </fieldset>
    );
  return (
    <div className="learn-answer">
      <label htmlFor={id}>{field.label}</label>
      {field.kind === 'select' ? (
        <select
          {...attributes}
          value={value}
          onChange={(e) => set(e.target.value)}
          className="wo-field"
        >
          <option value="">请选择</option>
          {field.options?.map(([v, text]) => (
            <option value={v} key={v}>
              {text}
            </option>
          ))}
        </select>
      ) : (
        <div>
          <input
            {...attributes}
            autoComplete="off"
            maxLength={12}
            className="wo-field"
            placeholder="填写数字"
            inputMode="decimal"
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <span>{field.unit}</span>
        </div>
      )}
      {errorText}
    </div>
  );
}

function Activity({
  lesson,
  index,
  go,
  unlocked,
}: {
  lesson: Lesson;
  index: number;
  go: (i: number) => void;
  unlocked: number;
}) {
  const [answers, change] = useState<Answers>({}),
    [errors, report] = useState<Answers>({}),
    [answered, pass] = useState(false),
    [hint, toggle] = useState(false);
  const passed = answered && unlocked > index;
  const form = useRef<HTMLFormElement>(null),
    next = useRef<HTMLButtonElement>(null);
  const step = exercises[lesson.id][index];
  const last = index === lesson.steps.length - 1;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (passed) return;
    const issues = validateStep(step, answers);
    report(issues);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid=true]')
          ?.focus(),
      );
      return;
    }
    pass(true);
    markStep(lesson, index + 1);
  };
  useEffect(() => {
    if (passed) next.current?.focus({ preventScroll: true });
    if (!passed && !hint) return;
    const target = passed
      ? next.current
      : form.current?.querySelector<HTMLElement>('#learn-hint');
    if (
      target &&
      target.getBoundingClientRect().bottom > window.innerHeight - 30
    )
      target.scrollIntoView?.({ block: 'nearest' });
  }, [passed, hint]);
  const invalid = Object.keys(errors).length > 0;
  return (
    <div className="learn-practice-layout">
      <section
        className="wo-card learn-activity"
        aria-labelledby="practice-question"
      >
        <div className="learn-kicker">
          第 {index + 1} 步，共 {lesson.steps.length} 步 · {lesson.steps[index]}
        </div>
        <h2 id="practice-question" data-guide="practice-question">
          {step.question}
        </h2>
        <p className="learn-direction">{step.direction}</p>
        <div className="learn-sample">
          <Example
            id={lesson.id}
            index={index}
            answers={answers}
            passed={passed}
          />
        </div>
        <form ref={form} onSubmit={submit} noValidate>
          <fieldset className="learn-inputs" disabled={passed}>
            {step.fields.map((f) => (
              <Input
                key={f.id}
                field={f}
                value={answers[f.id] ?? ''}
                error={errors[f.id]}
                set={(value) => {
                  change((old) => ({ ...old, [f.id]: value }));
                  report((old) => {
                    const copy = { ...old };
                    delete copy[f.id];
                    return copy;
                  });
                }}
              />
            ))}
          </fieldset>
          {invalid && (
            <p role="alert" className="learn-error-summary">
              <AlertCircle size={16} />
              按上面的提示改一下，再试一次。
              <span className="sr-only">{Object.values(errors).join(' ')}</span>
            </p>
          )}
          <div aria-live="polite">
            {passed && (
              <div className="learn-feedback">
                <CheckCircle2 size={19} />
                <div>
                  <strong>这一步完成了</strong>
                  <p>{step.result}</p>
                </div>
              </div>
            )}
          </div>
          {hint && !passed && (
            <div role="status" id="learn-hint" className="learn-clue">
              <Lightbulb size={17} />
              <p>{step.hint}</p>
            </div>
          )}
          <div className="learn-action-row" data-guide="practice-action">
            {index > 0 && (
              <button
                type="button"
                onClick={() => go(index - 1)}
                className="wo-btn link"
              >
                <ArrowLeft size={15} />
                上一步
              </button>
            )}
            {!passed && (
              <button
                type="button"
                className="wo-btn link"
                onClick={() => toggle(!hint)}
                aria-expanded={hint}
                aria-controls="learn-hint"
              >
                <Lightbulb size={15} />
                {hint ? '收起提示' : invalid ? '看看怎么做' : '给我提示'}
              </button>
            )}
            {passed ? (
              <button
                key="next"
                ref={next}
                type="button"
                className="wo-btn primary"
                onClick={() => go(index + 1)}
              >
                {last ? '查看本课小结' : '下一步 · ' + lesson.steps[index + 1]}
                <ArrowRight size={15} />
              </button>
            ) : (
              <button key="check" className="wo-btn primary" type="submit">
                {step.action}
                <Check size={15} />
              </button>
            )}
          </div>
        </form>
      </section>
      <aside className="learn-rail" aria-label="这一步的说明">
        <div className="wo-card">
          <span className="learn-kicker">
            <BookOpen size={15} />
            这个词是什么意思
          </span>
          <h3>{step.term}</h3>
          <p>{step.explain}</p>
        </div>
        <div className="learn-quiet">
          <ShieldCheck size={17} />
          <p>
            这里用的是模拟资料。不会发单、连接金蝶或修改工作区。离开后可以从上次通过的步骤继续。
          </p>
        </div>
      </aside>
    </div>
  );
}
const tips: Record<Lesson['id'], string[]> = {
  order: [
    '先看可用量，再算要买多少。',
    '在「下单中心」选业务场景，点「新增明细」。双击格子填编码、数量、交期等。',
    '打开「风险预检」，先处理阻止项。只想练习时，请勿创建真实订单。',
  ],
  excel: [
    '在「下单中心」下载模板与示例，第一张表填写业务明细。',
    '编码用文本，金额和数量用数字。核对行数和单位。',
    '点「导入 Excel → 选择文件」，只添加需要的工作表。',
  ],
  receipt: [
    '待核实不等于失败。先不要重复发送。',
    '在「回执恢复中心」查原批次，点「核对详情」。',
    '核对原单和明细，无法确认时保留待核实状态，请负责人协助。',
  ],
  statement: [
    '在「供应商月度对账」选择月份和供应商。',
    '差异按我方减供方计算。缺对方数据时不按零元处理。',
    '在差异行点「跟进」，登记责任人和处理期限。',
  ],
  chart: [
    '在「图表实验室」先用示例或导入自己的表格。',
    '选分组和指标。看大小用柱状图，看时间变化用折线图。',
    '发给同事前核对范围、单位和筛选条件。',
  ],
  setup: [
    '向管理员索取正确的服务地址、账套 ID 和个人登录方式。',
    '在「系统设置」确认只读保护，区分练习环境和正式环境。',
    '用自己的账号连接，核对组织、权限和当前状态后再开始工作。',
  ],
};
function Summary({ lesson, again }: { lesson: Lesson; again: () => void }) {
  const { current, count } = useCourse();
  return (
    <section className="wo-card learn-complete" aria-label="本课小结">
      <div className="learn-kicker">
        <CheckCircle2 size={18} />
        练习已完成 · 共完成 {count} / {lessons.length} 课
      </div>
      <h2 data-guide="takeaways">下次遇到这件事，记住这三步</h2>
      <ol>
        {tips[lesson.id].map((t, i) => (
          <li key={i}>
            <span>{i + 1}</span>
            {t}
          </li>
        ))}
      </ol>
      <div className="wo-row">
        {current && (
          <Link className="wo-btn primary" to={coursePath(current)}>
            下一课 · {current.name}
            <ArrowRight size={16} />
          </Link>
        )}
        <button className="wo-btn" onClick={again}>
          <RotateCcw size={15} />
          再练一次
        </button>
        <Link className="wo-btn" to="/work/guide">
          回到使用指南
        </Link>
      </div>
      <div className="learn-continue" data-guide="continue">
        <b>准备去实际页面看看？</b>
        <p>
          以下入口会离开本练习。请核对当前账号和工作区，练习数据不会带过去。
        </p>
        <div className="wo-row">
          <Link
            to={lesson.route}
            state={{
              startGuide: true,
              orderEntry: lesson.id === 'excel' ? 'excel' : undefined,
            }}
            className="learn-link"
          >
            去{lesson.destination}，跟着提示找按钮
            <ChevronRight size={15} />
          </Link>
          {['order', 'receipt', 'statement'].includes(lesson.id) && (
            <Link
              className="learn-link"
              to="/work/supply/sandbox"
              state={{ startGuide: true }}
            >
              练习完整采购流程
              <ChevronRight size={15} />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
export default function LessonPage({ lesson }: { lesson: Lesson }) {
  const { progress, temporary } = useCourse();
  const unlocked = progress.steps[lesson.id] ?? 0;
  const [index, set] = useState(unlocked);
  // A reset in another window must also lock later questions on this device.
  if (index > unlocked) set(unlocked);
  const heading = useRef<HTMLHeadingElement>(null);
  const done = index === lesson.steps.length;
  useEffect(() => {
    markStep(lesson, 0);
  }, [lesson]);
  useEffect(() => {
    const node = heading.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    const r = node.getBoundingClientRect();
    if (r.top < 64 || r.top > window.innerHeight / 2)
      node.scrollIntoView?.({ block: 'start' });
  }, [index]);
  return (
    <div
      className="wo-wrap learn-shell learn-lab"
      data-help-screen={done ? 'lesson-done' : 'lesson'}
      data-help-detail={index}
    >
      <div className="wo-row spread">
        <Link className="learn-link" to="/work/guide">
          <ArrowLeft size={15} />
          使用指南
        </Link>
        <Link to="/" className="wo-btn sm">
          {done ? '回到工作台' : '暂停并回工作台'}
        </Link>
      </div>
      <div className="wo-row spread">
        <h1 ref={heading} tabIndex={-1} className="wo-title">
          {lesson.name}
        </h1>
        <span className="learn-flag">
          <ShieldCheck size={15} />
          模拟练习 · 不会下单
        </span>
      </div>
      <ol className="learn-steps" aria-label="本课步骤">
        {lesson.steps.map((s, i) => {
          const reached = i <= unlocked;
          return (
            <li key={s}>
              <button
                type="button"
                onClick={() => set(i)}
                disabled={!reached}
                aria-current={index === i ? 'step' : undefined}
              >
                <span>{i < unlocked ? <Check size={15} /> : i + 1}</span>
                {s}
              </button>
            </li>
          );
        })}
      </ol>
      {temporary && (
        <p role="status">
          本机存储暂时不可用。关闭或刷新后，练习进度可能丢失。
        </p>
      )}
      {done ? (
        <Summary lesson={lesson} again={() => set(0)} />
      ) : (
        <Activity
          key={index}
          lesson={lesson}
          index={index}
          unlocked={unlocked}
          go={set}
        />
      )}
    </div>
  );
}
