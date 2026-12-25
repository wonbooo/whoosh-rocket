import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { vi } from 'vitest';
import { KeywordPreview } from '@/features/supplier/KeywordPreview';
import { keywordPrompt } from '@/features/supplier/aftersaleKeywords';
import { seriesGradient } from '@/features/supplier/seriesColors';
import { AftersaleQualityPanel } from '@/features/supplier/AftersaleQualityPanel';
import {
  aftersalePreview,
  complaintBars,
  factoryPaySlices,
  loadAftersaleMonths,
  parseAftersaleQualityWorkbook,
  saveAftersaleMonth,
  saveAftersaleMonths,
  supplierSummaries,
  type ComplaintEvent,
} from '@/features/supplier/aftersaleQuality';
import type { PersistedRecord } from '@/lib/persistedRecord';

vi.mock('@antv/g2', () => ({
  Chart: class {
    options() {}
    render() {
      return Promise.resolve();
    }
    destroy() {}
  },
}));

const HEADERS = [
  '反馈人',
  '经销商',
  '厂家',
  '产品名称',
  '数量（个）',
  '产品问题大类',
  '处理方案',
  '我司赔付金额',
  '厂家赔付金额',
  '登记日期',
  '历史字段备注',
];

function line(input: {
  supplier: string;
  product?: string;
  qty?: string | number;
  category: string;
  solution: string;
  company?: string | number;
  factory?: string | number;
  date: string | number;
  dealer?: string;
}): unknown[] {
  return [
    '张三',
    input.dealer ?? '某经销商',
    input.supplier,
    input.product ?? '',
    input.qty ?? '',
    input.category,
    input.solution,
    input.company ?? '',
    input.factory ?? '',
    input.date,
    '历史',
  ];
}

function hesheng(input: {
  supplier?: string;
  product?: string;
  qty: string | number;
  category: string;
  company: number;
  date: string;
}): unknown[] {
  return line({
    supplier: input.supplier ?? '禾胜禾（福建）食品有限公司',
    product: input.product,
    qty: input.qty,
    category: input.category,
    solution: '退货退款',
    company: input.company,
    factory: input.company,
    date: input.date,
  });
}

function acceptanceRows(): unknown[][] {
  const linyi = (
    category: string,
    qty: string | number,
    amount?: number,
  ): unknown[] =>
    line({
      supplier: '临沂宏旭食品有限公司',
      qty,
      category,
      solution: '补发',
      company: amount,
      factory: amount,
      date: '2026-09-10',
    });
  const village = (
    category: string,
    qty: number,
    solution: string,
    amount?: number,
  ): unknown[] =>
    line({
      supplier: '龙岩市乡村爱情食品有限公司',
      qty,
      category,
      solution,
      company: amount,
      factory: amount,
      date: '2026-09-11',
    });
  return [
    hesheng({
      product: '商品甲\n商品乙\n商品丙',
      qty: 1117,
      category: '设备包装',
      company: 2000,
      date: '2026-09-02',
    }),
    hesheng({
      supplier: '禾胜禾（福建）\n食品有限公司',
      qty: 1000,
      category: '设备包装',
      company: 2000,
      date: '2026-09-03',
    }),
    hesheng({
      qty: 1000,
      category: '设备包装',
      company: 2000,
      date: '2026-09-04',
    }),
    hesheng({
      qty: 730,
      category: '设备包装',
      company: 2000,
      date: '2026-09-05',
    }),
    hesheng({
      qty: '10\n20',
      category: '设备包装',
      company: 1524.22,
      date: '2026-09-06',
    }),
    hesheng({
      qty: 970,
      category: '异物问题',
      company: 1000,
      date: '2026-09-18',
    }),
    linyi('设备包装', 20, 3207.41),
    linyi('设备包装', 20),
    linyi('设备包装', '-'),
    linyi('感官质量', 20),
    linyi('感官质量', 20),
    linyi('异物问题', 20),
    linyi('日期标识', 22),
    linyi('物流运输问题', 22),
    linyi('产品变质', 20),
    village('设备包装', 50, '退货退款', 1161.11),
    village('设备包装', 50, '补发'),
    village('产品变质', 50, '换货'),
    village('产品变质', 50, '待跟进'),
    village('日期标识', 11, '待跟进'),
    line({
      supplier: '漳州市云吉食品有限公司',
      qty: 100,
      category: '设备包装',
      solution: '退款',
      company: 568.56,
      factory: 568.56,
      date: '2026-09-12',
    }),
    line({
      supplier: '漳州市云吉食品有限公司',
      qty: 50,
      category: '设备包装',
      solution: '退款',
      date: '2026-09-12',
    }),
    line({
      supplier: '漳州市云吉食品有限公司',
      qty: 44,
      category: '异物问题',
      solution: '退款',
      date: '2026-09-13',
    }),
    line({
      supplier: '焕烨（福建）生物科技有限公司',
      qty: 8,
      category: '设备包装',
      solution: '退款',
      company: 31.68,
      factory: 31.68,
      date: '2026-09-14',
    }),
    line({
      supplier: '山东美致食品有限公司',
      qty: 2,
      category: '设备包装',
      solution: '待跟进',
      date: '2026-09-15',
    }),
  ];
}

function workbookBytes(rows: unknown[][], extraSheet = true): Uint8Array {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['售后问题登记表'],
    HEADERS,
    ...rows,
    Array.from({ length: HEADERS.length }, () => ''),
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '登记表');
  if (extraSheet) {
    const ignored = XLSX.utils.aoa_to_sheet([
      ['标题'],
      HEADERS,
      line({
        supplier: '不应读到的厂家',
        qty: 1,
        category: '设备包装',
        solution: '待跟进',
        company: 9,
        factory: 9,
        date: '2026-10-01',
      }),
    ]);
    XLSX.utils.book_append_sheet(book, ignored, '其他');
  }
  return new Uint8Array(
    XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
  );
}

const CLEANED_HEADERS = [
  '登记日期',
  '反馈人',
  '经销商',
  '渠道/平台',
  '产品名称',
  '口味/规格',
  '数量（个）',
  'ERP商品编码',
  '厂家',
  '商品条码',
  '生产日期',
  '商品大类',
  '生产日期（历史字段）',
  '问题描述（可备注产品名称规格+问题）',
  '处理方案',
  '备注',
  '我司赔付金额',
  '厂家赔付金额',
  '罚款',
  '问题凭证',
  '问题大类',
  '问题小类',
  '责任判定',
  '其他情况内容补充描述',
  '平台/店铺',
  '买家账号',
  '订单编号（历史字段）',
  '任务描述（历史字段）',
  '附件（历史字段）',
  '问题类型（历史字段）',
  '产品包装或者快递纸箱图片（历史字段）',
  '自动编号（历史字段）',
];

function cleanedWorkbookBytes(quantity = '4个'): Uint8Array {
  const sheet = XLSX.utils.json_to_sheet(
    [
      {
        登记日期: '2025-05-16',
        厂家: '甲公司',
        '数量（个）': 5,
        处理方案: '退货退款',
        问题大类: '设备包装',
        问题小类: '漏气',
        我司赔付金额: 50,
        厂家赔付金额: 50,
        责任判定: '厂家问题',
      },
      {
        登记日期: '2026-09-04',
        厂家: '甲公司XLS',
        '数量（个）': 8,
        处理方案: '待跟进',
        问题大类: '产品变质',
        问题小类: '结块',
        '问题描述（可备注产品名称规格+问题）': '客户反馈产品结块',
        罚款: 100,
        责任判定: '厂家问题',
      },
      {
        登记日期: '旧系统',
        厂家: '乙公司',
        '数量（个）': 3,
        处理方案: '其他',
        问题大类: '设备包装',
      },
      {
        登记日期: '2026-09-05',
        厂家: '',
        '数量（个）': 2,
        处理方案: '退款',
        问题大类: '设备包装',
      },
      {
        登记日期: '2026-09-06',
        厂家: '甲公司',
        '数量（个）': quantity,
        处理方案: '退款',
        问题大类: '设备包装',
        问题小类: '开胶',
        我司赔付金额: 20,
        厂家赔付金额: 20,
        责任判定: '厂家问题',
      },
    ],
    { header: CLEANED_HEADERS },
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '售后问题登记表');
  return new Uint8Array(
    XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
  );
}

function fileFrom(bytes: Uint8Array, name: string): File {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const file = new File([buffer], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  Object.defineProperty(file, 'arrayBuffer', {
    value: () => Promise.resolve(buffer),
  });
  return file;
}

function memoryRecord(): PersistedRecord {
  const bucket = new Map<string, string>();
  return {
    get: (key) => bucket.get(key) ?? null,
    set: (key, value) => {
      bucket.set(key, value);
    },
    remove: (key) => {
      bucket.delete(key);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  localStorage.removeItem('supplier-aftersale-layout');
  vi.unstubAllGlobals();
});

describe('aftersale chart colors', () => {
  it('gives each series its own gradient', () => {
    const fills = Array.from({ length: 6 }, (_, index) =>
      seriesGradient(index, 'pie'),
    );
    expect(new Set(fills).size).toBe(fills.length);
    for (const fill of fills) {
      expect(fill).toMatch(/^l\(90\) 0:#[0-9A-F]{6} 1:#[0-9A-F]{6}$/);
    }
    expect(seriesGradient(0, 'bar')).toMatch(/^l\(0\) /);
    expect(seriesGradient(0, 'pie')).not.toBe(seriesGradient(0, 'bar'));
  });
});

describe('aftersale quality workbook', () => {
  it('summarizes the acceptance sheet without mixing in the inspection rate', () => {
    const parsed = parseAftersaleQualityWorkbook(
      workbookBytes(acceptanceRows()),
    );
    const september = parsed.months[0];
    expect(september?.month).toBe('2026-09');
    expect(september?.events).toHaveLength(25);
    expect(september?.events.map((event) => event.supplier)).not.toContain(
      '某经销商',
    );
    expect(september?.events.map((event) => event.supplier)).not.toContain(
      '不应读到的厂家',
    );

    const rows = supplierSummaries(september?.events ?? []);
    expect(rows.map((row) => row.supplier)).toEqual([
      '禾胜禾（福建）食品有限公司',
      '临沂宏旭食品有限公司',
      '龙岩市乡村爱情食品有限公司',
      '漳州市云吉食品有限公司',
      '焕烨（福建）生物科技有限公司',
      '山东美致食品有限公司',
    ]);
    expect(rows.map((row) => row.eventCount)).toEqual([6, 9, 5, 3, 1, 1]);
    expect(rows.map((row) => row.quantity)).toEqual([
      4847, 164, 211, 194, 8, 2,
    ]);
    expect(rows[0]?.categories).toBe('设备包装 5个、异物问题 1个');
    expect(rows[1]?.categories).toBe(
      '设备包装 3个、感官质量 2个、产品变质 1个、日期标识 1个、物流运输问题 1个、异物问题 1个',
    );
    expect(rows[2]?.categories).toBe(
      '产品变质 2个、设备包装 2个、日期标识 1个',
    );
    expect(rows[3]?.categories).toBe('设备包装 2个、异物问题 1个');
    expect(rows.map((row) => row.closure)).toEqual([
      '已结案 6个，待跟进 0个',
      '已结案 9个，待跟进 0个',
      '已结案 3个，待跟进 2个',
      '已结案 3个，待跟进 0个',
      '已结案 1个，待跟进 0个',
      '已结案 0个，待跟进 1个',
    ]);
    expect(rows.map((row) => row.companyPayText)).toEqual([
      '10524.22',
      '3207.41',
      '1161.11',
      '568.56',
      '31.68',
      '—',
    ]);
    expect(rows.map((row) => row.factoryPayText)).toEqual([
      '10524.22',
      '3207.41',
      '1161.11',
      '568.56',
      '31.68',
      '—',
    ]);
    expect(rows.map((row) => row.payRateText)).toEqual([
      '100.00%',
      '100.00%',
      '100.00%',
      '100.00%',
      '100.00%',
      '—',
    ]);

    const slices = factoryPaySlices(rows);
    expect(slices.map((item) => item.name)).toEqual([
      '禾胜禾（福建）食品有限公司',
      '临沂宏旭食品有限公司',
      '龙岩市乡村爱情食品有限公司',
      '漳州市云吉食品有限公司',
      '焕烨（福建）生物科技有限公司',
    ]);
    expect(
      slices.reduce((sum, item) => sum + Math.round(item.value * 100), 0) / 100,
    ).toBe(15492.98);
    expect(
      complaintBars(rows).map((item) => `${item.name}:${item.value}`),
    ).toEqual([
      '临沂宏旭食品有限公司:9',
      '禾胜禾（福建）食品有限公司:6',
      '龙岩市乡村爱情食品有限公司:5',
      '漳州市云吉食品有限公司:3',
      '焕烨（福建）生物科技有限公司:1',
      '山东美致食品有限公司:1',
    ]);
  });

  it('keeps XLS as part of the supplier name in the table and charts', () => {
    const parsed = parseAftersaleQualityWorkbook(
      workbookBytes(
        [
          line({
            supplier: '禾胜禾（福建）食品有限公司XLS',
            qty: 10,
            category: '设备包装',
            solution: '退款',
            company: 100,
            factory: 80,
            date: '2026-09-02',
          }),
          line({
            supplier: '禾胜禾（福建）食品有限公司',
            qty: 5,
            category: '异物问题',
            solution: '退款',
            company: 40,
            factory: 40,
            date: '2026-09-03',
          }),
        ],
        false,
      ),
    );
    const rows = supplierSummaries(parsed.months[0]?.events ?? []);
    expect(rows.map((row) => row.supplier)).toEqual([
      '禾胜禾（福建）食品有限公司XLS',
      '禾胜禾（福建）食品有限公司',
    ]);
    expect(factoryPaySlices(rows).map((item) => item.name)).toEqual([
      '禾胜禾（福建）食品有限公司XLS',
      '禾胜禾（福建）食品有限公司',
    ]);
    expect(complaintBars(rows).map((item) => item.name)).toEqual([
      '禾胜禾（福建）食品有限公司XLS',
      '禾胜禾（福建）食品有限公司',
    ]);
  });

  it('parses comma amounts and excel serial dates', () => {
    const serial = (Date.UTC(2026, 8, 8) - Date.UTC(1899, 11, 30)) / 86_400_000;
    const bytes = workbookBytes(
      [
        line({
          supplier: '甲公司',
          qty: '1,117',
          category: '设备包装',
          solution: '退款',
          company: '1,234.50',
          factory: '617.25',
          date: serial,
        }),
      ],
      false,
    );
    const parsed = parseAftersaleQualityWorkbook(bytes);
    expect(parsed.months[0]?.month).toBe('2026-09');
    const row = supplierSummaries(parsed.months[0]?.events ?? [])[0];
    expect(row?.quantity).toBe(1117);
    expect(row?.companyPayText).toBe('1234.50');
    expect(row?.factoryPayText).toBe('617.25');
    expect(row?.payRateText).toBe('50.00%');
  });

  it('splits one workbook into months and still reports a missing column', () => {
    const parsed = parseAftersaleQualityWorkbook(
      workbookBytes([
        line({
          supplier: '甲公司',
          qty: 1,
          category: '设备包装',
          solution: '退款',
          date: '2026-09-01',
        }),
        line({
          supplier: '甲公司',
          qty: 1,
          category: '设备包装',
          solution: '退款',
          date: '2026-10-01',
        }),
      ]),
    );
    expect(parsed.months.map((item) => item.month)).toEqual([
      '2026-09',
      '2026-10',
    ]);
    expect(parsed.months.map((item) => item.events.length)).toEqual([1, 1]);
    expect(parsed.skipped).toEqual({ noDate: 0, noSupplier: 0 });
    const sheet = XLSX.utils.aoa_to_sheet([
      ['标题'],
      ['厂家', '数量（个）'],
      ['甲公司', 1],
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, '登记表');
    const bytes = new Uint8Array(
      XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
    );
    expect(() => parseAftersaleQualityWorkbook(bytes)).toThrow('处理方案');
  });

  it('rejects a quantity expressed in boxes in the pieces column', () => {
    expect(() =>
      parseAftersaleQualityWorkbook(cleanedWorkbookBytes('4盒')),
    ).toThrow('第 6 行数量无效');
  });

  it('reads the cleaned registry with headers on the first row', () => {
    const parsed = parseAftersaleQualityWorkbook(cleanedWorkbookBytes());
    expect(parsed.months.map((item) => item.month)).toEqual([
      '2025-05',
      '2026-09',
    ]);
    expect(parsed.months.map((item) => item.events.length)).toEqual([1, 2]);
    expect(parsed.skipped).toEqual({ noDate: 1, noSupplier: 1 });

    const september = parsed.months[1];
    const summary = supplierSummaries(september?.events ?? []);
    expect(summary.map((row) => row.supplier).sort()).toEqual([
      '甲公司',
      '甲公司XLS',
    ]);
    expect(summary.map((row) => row.categories).sort()).toEqual([
      '产品变质 1个',
      '设备包装 1个',
    ]);
    expect(summary.find((row) => row.supplier === '甲公司')?.quantity).toBe(4);
    const detailed = september?.events.find(
      (item) => item.supplier === '甲公司XLS',
    );
    expect(detailed?.issue).toBe('结块');
    expect(detailed?.description).toBe('客户反馈产品结块');

    const preview = aftersalePreview(september!);
    expect(preview.headers).not.toContain('罚款');
    expect(preview.headers).toContain('问题小类');
    expect(preview.rows).toHaveLength(2);
  });

  it('overwrites the same month and keeps other months', async () => {
    const record = memoryRecord();
    const first: ComplaintEvent = {
      supplier: '甲公司',
      quantity: 1,
      companyPay: 1,
      factoryPay: 1,
      category: '设备包装',
      pending: false,
    };
    const replacement: ComplaintEvent = {
      ...first,
      supplier: '乙公司',
    };
    const october: ComplaintEvent = {
      ...first,
      supplier: '丙公司',
    };
    await saveAftersaleMonth(record, { month: '2026-09', events: [first] });
    await saveAftersaleMonth(record, { month: '2026-10', events: [october] });
    await saveAftersaleMonth(record, {
      month: '2026-09',
      events: [replacement],
    });
    expect(loadAftersaleMonths(record)).toMatchObject([
      { month: '2026-09', events: [replacement] },
      { month: '2026-10', events: [october] },
    ]);
  });

  it('saves every month from one upload and keeps earlier months', async () => {
    const record = memoryRecord();
    const base: ComplaintEvent = {
      supplier: '甲公司',
      quantity: 1,
      companyPay: 1,
      factoryPay: 1,
      category: '设备包装',
      pending: false,
    };
    await saveAftersaleMonth(record, { month: '2026-08', events: [base] });
    await saveAftersaleMonths(record, [
      { month: '2026-09', events: [{ ...base, supplier: '乙公司' }] },
      { month: '2026-10', events: [{ ...base, supplier: '丙公司' }] },
    ]);
    expect(loadAftersaleMonths(record).map((item) => item.month)).toEqual([
      '2026-08',
      '2026-09',
      '2026-10',
    ]);
  });
});

function MonthHost({ record }: { record: PersistedRecord }) {
  const [month, setMonth] = useState('');
  return (
    <>
      <select
        aria-label="年月"
        value={month}
        onChange={(event) => setMonth(event.target.value)}
      >
        <option value="">全部</option>
        <option value="2026-09">2026-09</option>
        <option value="2026-10">2026-10</option>
      </select>
      <AftersaleQualityPanel
        record={record}
        monthFrom={month}
        monthTo={month}
        onMonth={setMonth}
      />
    </>
  );
}

describe('AftersaleQualityPanel', () => {
  it('shows the uploaded month and replaces it on a later upload', async () => {
    const record = memoryRecord();
    render(<MonthHost record={record} />);
    expect(
      screen.getByRole('heading', { name: '售后质量指标' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
      target: {
        files: [fileFrom(workbookBytes(acceptanceRows()), '2026-09.xlsx')],
      },
    });
    const importButton = await screen.findByRole('button', {
      name: '确认导入',
    });
    expect(loadAftersaleMonths(record)).toEqual([]);
    fireEvent.click(importButton);

    expect(
      await screen.findByRole('cell', { name: '禾胜禾（福建）食品有限公司' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('年月')).toHaveValue('2026-09');
    expect(
      screen.getByRole('img', {
        name: '工厂赔付金额：禾胜禾（福建）食品有限公司 10524.22、临沂宏旭食品有限公司 3207.41、龙岩市乡村爱情食品有限公司 1161.11、漳州市云吉食品有限公司 568.56、焕烨（福建）生物科技有限公司 31.68',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: '客诉事件：临沂宏旭食品有限公司 9、禾胜禾（福建）食品有限公司 6、龙岩市乡村爱情食品有限公司 5、漳州市云吉食品有限公司 3、焕烨（福建）生物科技有限公司 1、山东美致食品有限公司 1',
      }),
    ).toBeInTheDocument();
    const meizhi = screen.getByRole('row', { name: /山东美致食品有限公司/ });
    expect(within(meizhi).getAllByText('—')).toHaveLength(3);
    for (const title of ['客诉汇总', '工厂赔付金额', '客诉事件']) {
      const card = screen
        .getByRole('heading', { name: title })
        .closest('section');
      expect(card?.querySelector('.widget-drag')).not.toBeNull();
      expect(
        within(card as HTMLElement).getByRole('button', { name: '放大' }),
      ).toBeInTheDocument();
    }
    fireEvent.click(
      within(
        screen
          .getByRole('heading', { name: '客诉汇总' })
          .closest('section') as HTMLElement,
      ).getByRole('button', { name: '放大' }),
    );
    expect(screen.getByRole('button', { name: '缩小' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(
      screen.queryByRole('button', { name: '缩小' }),
    ).not.toBeInTheDocument();

    const october = workbookBytes(
      [
        line({
          supplier: '十月供应商有限公司',
          qty: 3,
          category: '设备包装',
          solution: '退款',
          company: 10,
          factory: 10,
          date: '2026-10-02',
        }),
      ],
      false,
    );
    fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
      target: { files: [fileFrom(october, '2026-10.xlsx')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: '确认导入' }));
    expect(
      await screen.findByRole('cell', { name: '十月供应商有限公司' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('年月')).toHaveValue('2026-10');
    fireEvent.change(screen.getByLabelText('年月'), {
      target: { value: '2026-09' },
    });
    expect(
      screen.getByRole('cell', { name: '禾胜禾（福建）食品有限公司' }),
    ).toBeInTheDocument();

    const replaced = workbookBytes(
      [
        line({
          supplier: '替换后的供应商',
          qty: 4,
          category: '异物问题',
          solution: '待跟进',
          date: '2026-09-18',
        }),
      ],
      false,
    );
    fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
      target: { files: [fileFrom(replaced, '2026-09-new.xlsx')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: '确认覆盖' }));
    expect(
      await screen.findByRole('cell', { name: '替换后的供应商' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('cell', { name: '禾胜禾（福建）食品有限公司' }),
    ).not.toBeInTheDocument();
    expect(loadAftersaleMonths(record).map((item) => item.month)).toEqual([
      '2026-09',
      '2026-10',
    ]);
  });

  it('跨月预览保留未选择月份，显示已填赔付差异，放弃导入不保存', async () => {
    const record = memoryRecord();
    const original: ComplaintEvent = {
      supplier: '甲厂',
      quantity: 1,
      companyPay: 10.01,
      factoryPay: 5,
      category: '外箱',
      pending: false,
    };
    await saveAftersaleMonth(record, { month: '2026-09', events: [original] });
    render(<MonthHost record={record} />);
    const next = {
      supplier: '甲厂',
      qty: 1,
      company: 13.41,
      factory: 0,
      solution: '退款',
      category: '外箱',
      date: '2026-09-19',
    };
    const input = fileFrom(
      workbookBytes([
        line(next),
        line({ ...next, date: '2026-10-06' }),
        line({ ...next, date: '2026-10-06' }),
        line({ ...next, date: '' }),
      ]),
      '两个月.xlsx',
    );
    const preview = async () => {
      fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
        target: { files: [input] },
      });
      return within(
        await screen.findByRole('region', { name: '月表导入预览' }),
      );
    };
    const first = await preview();
    expect(
      first.getByText('我司赔付 10.01 → 13.41（+3.40）'),
    ).toBeInTheDocument();
    expect(
      first.getByText('厂家赔付 5.00 → 0.00（-5.00）'),
    ).toBeInTheDocument();
    expect(first.getByText(/估计变更 1/)).toBeInTheDocument();
    expect(first.getByText(/1 行统计字段相同/)).toBeInTheDocument();
    expect(first.getByText(/缺登记日期 1 行/)).toBeInTheDocument();
    expect(first.getByRole('button', { name: '确认导入' })).toBeDisabled();
    fireEvent.click(first.getByText('全选月份'));
    expect(first.getByRole('button', { name: '确认导入并覆盖' })).toBeEnabled();
    fireEvent.click(first.getByText('放弃导入'));
    expect(loadAftersaleMonths(record)).toMatchObject([
      { version: 1, events: [original] },
    ]);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    const second = await preview();
    fireEvent.click(second.getByText('仅选新增月份'));
    expect(
      second.getByRole('checkbox', { name: '导入 2026-09' }),
    ).not.toBeChecked();
    expect(
      second.getByRole('checkbox', { name: '导入 2026-10' }),
    ).toBeChecked();
    fireEvent.click(second.getByRole('button', { name: '确认导入' }));
    await screen.findByText(/已导入 1 个月份/);
    expect(screen.getByLabelText('年月')).toHaveValue('2026-10');
    expect(loadAftersaleMonths(record)).toMatchObject([
      { month: '2026-09', version: 1, events: [original] },
      {
        month: '2026-10',
        version: 1,
        events: [{ companyPay: 13.41 }, { companyPay: 13.41 }],
      },
    ]);
  });
  it('快照更新后旧的覆盖确认失效，缺金额也不会显示负差', async () => {
    const record = memoryRecord();
    const original: ComplaintEvent = {
      supplier: '甲厂',
      quantity: 1,
      companyPay: 10.01,
      factoryPay: 5,
      category: '外箱',
      pending: false,
    };
    await saveAftersaleMonth(record, { month: '2026-09', events: [original] });
    render(<MonthHost record={record} />);
    const bytes = workbookBytes([
      line({
        supplier: '甲厂',
        qty: 2,
        category: '封口',
        solution: '退款',
        date: '2026-09-15',
      }),
    ]);
    fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
      target: { files: [fileFrom(bytes, '旧预览.xlsx')] },
    });
    const button = await screen.findByRole('button', { name: '确认覆盖' });
    expect(
      screen.getByText('我司赔付 10.01 → —（未填 0 → 1 行）'),
    ).toBeInTheDocument();
    await saveAftersaleMonth(record, {
      month: '2026-09',
      events: [{ ...original, quantity: 99 }],
    });
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '月份版本已变化',
    );
    expect(loadAftersaleMonths(record)).toMatchObject([
      { version: 2, events: [{ quantity: 99 }] },
    ]);
  });
  it('月表损坏需先恢复，禁止当成空数据覆盖', async () => {
    const record = memoryRecord();
    const raw =
      '[{"month":"2026-09","events":[]},{"month":"2026-09","events":[]}]';
    await record.set('months', raw);
    render(<MonthHost record={record} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('月表损坏');
    expect(record.get('months')).toBe(raw);
  });
  it('月表明细每页只挂载 50 条记录', async () => {
    const record = memoryRecord();
    const rows = Array.from({ length: 51 }, (_, i) =>
      line({
        supplier: '验收厂',
        date: '2026-09-10',
        qty: 1,
        solution: '退货',
        category: '外箱',
        company: i,
        factory: 1,
      }),
    );
    const parsed = parseAftersaleQualityWorkbook(workbookBytes(rows));
    await saveAftersaleMonths(record, parsed.months);
    render(<MonthHost record={record} />);
    fireEvent.click(screen.getByText('上传 Excel'));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: /2026-09/ }));
    expect(dialog.getAllByRole('row')).toHaveLength(51);
    fireEvent.click(dialog.getByRole('button', { name: '下一页售后记录' }));
    expect(dialog.getAllByRole('row')).toHaveLength(2);
    expect(dialog.getByRole('cell', { name: '50' })).toBeInTheDocument();
  });
  it('预览与实际发送的描述截断、去重和重试范围一致', () => {
    const desc = '破损' + ' '.repeat(180) + '封口';
    const row: ComplaintEvent = {
      supplier: '验收厂',
      quantity: 1,
      companyPay: 10,
      factoryPay: 1,
      category: '外箱',
      pending: false,
    };
    const start = vi.fn();
    render(
      <KeywordPreview
        months={[
          {
            month: '2026-09',
            events: [
              { ...row, keywords: [], description: '已完成' },
              { ...row, description: desc },
              { ...row, description: desc },
            ],
          },
        ]}
        onStart={start}
      />,
    );
    expect(screen.getByText(keywordPrompt([desc]))).toBeInTheDocument();
    expect(screen.queryByText('1. 已完成')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: '仅解析未完成项（1 条）' }),
    );
    expect(start).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText('1. 已完成')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: '重新解析全部（2 条）' }),
    );
    expect(start).toHaveBeenCalledWith(true);
  });
  it('shows uploaded months before opening the file picker', async () => {
    const click = vi
      .spyOn(HTMLInputElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const record = memoryRecord();
    const event: ComplaintEvent = {
      supplier: '禾胜禾',
      quantity: 2,
      companyPay: 10,
      factoryPay: 8,
      category: '设备包装',
      pending: false,
    };
    await saveAftersaleMonth(record, {
      month: '2026-09',
      events: [event],
      sheet: {
        headers: ['厂家', '产品名称'],
        rows: [['禾胜禾', '原表商品']],
      },
    });
    render(<AftersaleQualityPanel record={record} />);
    fireEvent.click(screen.getByRole('button', { name: '上传 Excel' }));
    expect(click).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /2026-09/ }));
    expect(
      within(dialog).getByRole('cell', { name: '原表商品' }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('button', { name: '选择文件上传' }),
    );
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it('scrolls the uploaded sheet sideways instead of squeezing its columns', async () => {
    const record = memoryRecord();
    render(<MonthHost record={record} />);
    fireEvent.change(screen.getByLabelText('上传售后问题登记表'), {
      target: {
        files: [fileFrom(workbookBytes(acceptanceRows()), '2026-09.xlsx')],
      },
    });
    const importButton = await screen.findByRole('button', {
      name: '确认导入',
    });
    expect(loadAftersaleMonths(record)).toEqual([]);
    fireEvent.click(importButton);
    await screen.findByRole('cell', { name: '禾胜禾（福建）食品有限公司' });

    fireEvent.click(screen.getByRole('button', { name: '上传 Excel' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /2026-09/ }));
    const table = within(dialog).getByRole('table');
    expect(table.className).toContain('w-max');
    expect(table.parentElement?.className).toContain('overflow-auto');
    expect(
      within(table).queryByRole('columnheader', { name: '历史字段备注' }),
    ).not.toBeInTheDocument();
    const firstColumn = within(table).getAllByRole('columnheader')[0];
    expect(firstColumn?.className).toContain('sticky');
    expect(firstColumn?.className).toContain('left-0');
  });
});
