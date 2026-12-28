import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  finished,
  lessons,
  markStep,
  nextLesson,
  progressKey,
  readProgress,
  resetProgress,
} from '@/features/guide/course';
import { exercises, validateStep } from '@/features/guide/exercises';
import { glossary, problems } from '@/features/guide/knowledge';
import { goals } from '@/features/guide/tasks';
import {
  problemResults,
  suggestions,
  termResults,
} from '@/features/guide/suggestions';
import { guidedTopic } from '@/features/guide/stages';
import { pageGuide, routesWithHelp } from '@/features/guide/topics';
import { rankedMatches } from '@/features/office/searchIntents';
import { fieldKeys } from '@/features/procurement/model';
import { fieldGuide } from '@/features/procurement/fieldGuide';

afterEach(() => {
  vi.restoreAllMocks();
  resetProgress();
  localStorage.removeItem(progressKey);
});

describe('新手练习的反馈和本机进度', () => {
  it.each(lessons.map((l) => [l.id, l] as const))(
    '%s 每步都能作答、拒绝空白和错误答案，并有下一步说明',
    (_, lesson) => {
      const steps = exercises[lesson.id];
      expect(steps).toHaveLength(lesson.steps.length);
      for (const step of steps) {
        const { fields } = step;
        expect(fields.length).toBeGreaterThan(0);
        expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
        const answer = Object.fromEntries(fields.map((f) => [f.id, f.answer]));
        expect(validateStep(step, answer)).toEqual({});
        expect(Object.keys(validateStep(step, {}))).toHaveLength(fields.length);
        for (const f of fields) {
          if (f.options)
            expect(f.options.filter((o) => o[0] === f.answer)).toHaveLength(1);
          for (const [bad, , reason] of f.options ?? [['0', '', '']]) {
            if (bad === f.answer) continue;
            const errors = validateStep(step, { ...answer, [f.id]: bad });
            expect(Object.keys(errors)).toEqual([f.id]);
            expect(errors[f.id]).toBe(reason || f.wrong);
          }
        }
        for (const value of [step.hint, step.result, step.term, step.explain])
          expect(value).toBeTruthy();
      }
    },
  );
  it('全角数字和小数可用，防止将空格、单位、算式等转成数字', () => {
    const price = exercises.order[3];
    expect(validateStep(price, { price: ' ６．５０ ' })).toEqual({});
    for (const invalid of [
      '6元',
      '6.500',
      '6.5e0',
      '13/2',
      '+6.5',
      '6,5',
      '0x6',
      '-1',
      'Infinity',
      '',
    ])
      expect(validateStep(price, { price: invalid }).price).toBeTruthy();
  });
  it('只保存连续完成的步骤，回看不会倒退，全部学完可单独清空', () => {
    const [order, excel] = lessons;
    markStep(excel, 0);
    expect(nextLesson(readProgress())).toBe(excel);
    for (const n of [3, 0.5, -1, Infinity, NaN]) markStep(order, n);
    expect(readProgress().steps).toEqual({});
    for (const l of lessons) {
      l.steps.forEach((_, i) => markStep(l, i + 1));
      markStep(l, 1);
      expect(finished(readProgress(), l)).toBe(true);
    }
    expect(nextLesson(readProgress())).toBeUndefined();
    resetProgress();
    expect(readProgress().steps).toEqual({});
    expect(nextLesson(readProgress())).toBe(order);
  });
  it('丢弃过界、伪造与损坏的记录', () => {
    localStorage.setItem(
      progressKey,
      JSON.stringify({
        recent: 'private-name',
        steps: {
          order: 400,
          excel: '1',
          setup: 2,
          chart: -3,
          receipt: 0.9,
          statement: 0,
          private: 1,
        },
        note: 'private-note',
      }),
    );
    expect(readProgress()).toEqual({ recent: undefined, steps: { setup: 2 } });
    markStep(lessons[0], 1);
    expect(localStorage.getItem(progressKey)).not.toContain('private');
    localStorage.setItem(progressKey, '{');
    expect(readProgress()).toEqual({ steps: {} });
  });
  it('本机存储不可用时本次仍能练习，恢复后可以保存', () => {
    const fail = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('disabled');
      });
    markStep(lessons[0], 1);
    expect(readProgress().steps.order).toBe(1);
    fail.mockRestore();
    markStep(lessons[0], 2);
    expect(JSON.parse(localStorage.getItem(progressKey)!)).toEqual({
      recent: 'order',
      steps: { order: 2 },
    });
  });
});
describe('说人话也能找入口', () => {
  it.each([
    ['我是刚毕业的新人', '/work/guide'],
    ['怎么下单', '/work/guide/order'],
    ['如何导入 Excel 下单', '/work/guide/excel'],
    ['怎么做图', '/work/guide/chart'],
    ['不会登录', '/work/guide/setup'],
    ['怎么下载完没反应', '/work/guide/problems?help=download'],
    ['上传失败', '/work/guide/problems?help=sheet'],
    ['账套怎么填', '/work/guide/problems?help=connection'],
    ['创建中断网', '/work/guide/problems?help=unknown'],
    ['什么是分录', '/work/guide/terms?help=row'],
    ['回执是什么意思', '/work/guide/terms?help=reply'],
    ['我想学对账', '/work/guide/statement'],
    ['怎么重置进度', '/work/guide/problems?help=progress'],
  ])('%s → %s', (query, url) => {
    expect(rankedMatches([], query)[0][1]).toBe(url);
  });
  it('搜索经预设关键词进入指南，原句不进入链接', () => {
    expect(
      rankedMatches([], '回执是什么意思 PRIVATE-123')[0]
        .join(' ')
        .toLowerCase(),
    ).not.toContain('private');
    expect(
      rankedMatches([['催货', '/work/follow', '功能']], '催货')[0][1],
    ).toBe('/work/follow');
    expect(rankedMatches([], 'CG-233')[0][1]).toBe('/work/find');
  });
  it('优先提供直接相关的解释、排查步骤或练习，即使搜索前正在看另一类内容', () => {
    expect(termResults('请问帐套是什么意思？')[0].name).toBe('账套');
    expect(termResults('什么是分录')[0].name).toContain('分录');
    expect(problemResults('下载没反应')[0][3]).toBe('/work/downloads');
    expect(problemResults('刚才断网了')[0][3]).toBe('/work/recovery');
    expect(
      suggestions('怎么下单', 'problems', '', 'sheet').courses.map((v) => v.id),
    ).toEqual(['order']);
    expect(suggestions('怎么下单', 'problems', '', 'sheet').first).not.toBe(
      'problems',
    );
    expect(suggestions('怎么导入 excel', 'tasks', '', '').courses[0].id).toBe(
      'excel',
    );
    expect(suggestions('回执是什么意思', 'tasks', '', '').first).toBe('terms');
    expect(suggestions('预检失败', 'terms', '', '').first).toBe('problems');
    expect(suggestions('我想查库存', '', '', '').actions[0].path).toBe(
      '/work/availability',
    );
    expect(
      suggestions('', 'terms', '报表与表格', '').terms.every(
        (t) => t.category === '报表与表格',
      ),
    ).toBe(true);
  });
  it('练习、排查与任务均指向真实内部入口，全部字段有填写解释', () => {
    expect(new Set(glossary.map((v) => v.name)).size).toBe(glossary.length);
    expect(new Set(goals.map((v) => v.name)).size).toBe(goals.length);
    for (const path of [
      ...goals.map((v) => v.path),
      ...problems.map((v) => v[3]),
      ...lessons.map((v) => v.route),
    ]) {
      expect(path).toMatch(/^\/(?!\/)/);
      expect(routesWithHelp, path).toContain(pageGuide(path.split('?')[0]).key);
    }
    for (const f of fieldKeys) expect(fieldGuide[f], f).toBeTruthy();
    expect(fieldGuide.tax).toContain('格子里填 13');
    expect(fieldGuide.entry).toContain('分录内码');
  });
  it.each([
    ['/analysis/board', 'board-list', '试用图表库'],
    ['/analysis/board', 'board-view', '添加图表'],
    ['/analysis/board', 'board-edit', '添加图表'],
    ['/work/pivot', 'pivot-start', '试用虚构数据'],
    ['/work/pivot', 'pivot-result', '@pivot-controls'],
    ['/work/reports', 'report-ready', '@report-view'],
    ['/work/matching', 'matching-ready', undefined],
    ['/aftersale', 'offline', '@connection'],
    ['/batches', 'offline', '@connection'],
    ['/work/recovery', 'empty', '@buckets'],
    ['/work/guide/order', 'lesson-done', '@takeaways'],
  ] as const)('%s 对应 %s 时提供正确的第一步', (path, stage, anchor) => {
    expect(guidedTopic(path, stage).steps[0][2]).toBe(anchor);
  });
  it('未载入资料时不会定位未出现的结果或导出按钮', () => {
    for (const [path, screen, anchor] of [
      ['/analysis/board', 'board-list', '保存布局'],
      ['/work/recovery', 'empty', '核对详情'],
      ['/work/reports', 'report-start', 'Excel'],
      ['/work/pivot', 'pivot-start', 'S2 透视表'],
      ['/work/cost', 'cost-start', '导出当前分析'],
      ['/work/matching', 'matching-start', '导出全部核对依据'],
    ]) {
      expect(guidedTopic(path, screen).steps.map((s) => s[2])).not.toContain(
        anchor,
      );
    }
  });
  it('同一个地址按工作阶段提供不同提示，未识别的资料不显示在文案里', () => {
    for (const mode of ['manual', 'excel', 'paste', 'live', 'claims'])
      expect(
        guidedTopic('/orders', 'order-0', mode).steps.length,
      ).toBeGreaterThan(1);
    for (const phase of [
      '计划',
      '预检',
      '审批',
      '发送',
      '待核实',
      '到货',
      '对账',
      '完成',
    ])
      expect(
        guidedTopic('/work/supply/sandbox', 'demo', phase).steps[0][2],
      ).toBe(phase === '完成' ? '@result' : '@practice-step');
    expect(guidedTopic('/orders', 'order-4').steps.flat().join('')).toContain(
      '写入金蝶',
    );
    expect(guidedTopic('/orders', 'order-0', 'constructor')).toEqual(
      guidedTopic('/orders', 'order-0', 'manual'),
    );
    expect(guidedTopic('/work/guide/private-record')).toEqual(
      pageGuide('/work/guide'),
    );
  });
});
