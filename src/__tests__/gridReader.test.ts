import { afterEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { readBooks } from '@/features/office/readBooks';
import { excelBytes } from '@/features/office/files';
import { practiceSheets } from '@/lib/practiceExcel';
const synthetic = (name: string, bytes: ArrayBuffer) =>
  ({
    name,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.slice(0),
  }) as File;
afterEach(() => vi.unstubAllGlobals());
it('没有后台线程时按顺序读取文件，保留编码前导零并将 Excel 百分数转成百分点', async () => {
  vi.stubGlobal('Worker', undefined);
  const b = XLSX.utils.book_new(),
    sheet = XLSX.utils.aoa_to_sheet([
      ['供应商', '合格率百分点', '税率', '数量'],
      ['000123', 0.953, 0.13, 7],
    ]);
  sheet.B2.z = '0.0%';
  sheet.C2.z = '0%';
  XLSX.utils.book_append_sheet(b, sheet, '资料');
  const bytes = XLSX.write(b, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer;
  const progress = vi.fn();
  const grids = await readBooks(
    ['首份.xlsx', '次份.xlsx'].map((k) => synthetic(k, bytes)),
    { progress },
  );
  expect(progress.mock.calls).toEqual([
    [1, 2],
    [2, 2],
  ]);
  expect(grids.map((v) => v.title)).toEqual(['首份.xlsx', '次份.xlsx']);
  expect(grids[1].rows).toEqual([['000123', 95.3, 13, 7]]);
});
it('其他资料入口拒绝改名的演练工作簿，仅显式演练模式可以载入', async () => {
  vi.stubGlobal('Worker', undefined);
  const f = synthetic(
    'changed.xlsx',
    await excelBytes(
      practiceSheets([{ name: '样例', rows: [['物料编码'], ['A']] }], true),
    ),
  );
  await expect(readBooks([f])).rejects.toThrow(/changed.xlsx.*演练文件/);
  expect((await readBooks([f], { training: true }))[0].demo).toBe(true);
});
it('同一批文件复用一次后台线程，后一份失败时不会留下部分成功结果', async () => {
  const terminate = vi.fn(),
    started = vi.fn(),
    send = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        started();
      }
      terminate = terminate;
      onmessage?: (e: { data: unknown }) => void;
      postMessage(
        data: { name: string; bytes: ArrayBuffer },
        transfer: ArrayBuffer[],
      ) {
        send(data.name);
        expect(transfer[0]).toBe(data.bytes);
        this.onmessage?.({
          data:
            data.name === 'bad.xlsx'
              ? { error: '表头错误' }
              : {
                  grid: { title: data.name, headers: ['列'], rows: [['数据']] },
                },
        });
      }
    },
  );
  await expect(
    readBooks(
      ['a.xlsx', 'bad.xlsx', 'c.xlsx'].map((v) =>
        synthetic(v, new ArrayBuffer(1)),
      ),
    ),
  ).rejects.toThrow(/bad.xlsx.*表头错误/);
  expect(started).toHaveBeenCalledTimes(1);
  expect(send.mock.calls).toEqual([['a.xlsx'], ['bad.xlsx']]);
  expect(terminate).toHaveBeenCalledTimes(1);
});
it('解析中取消会释放后台任务并跳过后续文件', async () => {
  const ctl = new AbortController(),
    terminate = vi.fn(),
    send = vi.fn(() => ctl.abort());
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate;
      postMessage = send;
    },
  );
  await expect(
    readBooks(
      ['a.xls', 'b.xls'].map((v) => synthetic(v, new ArrayBuffer(1))),
      { signal: ctl.signal },
    ),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(terminate).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});
it('拒绝不符合文件规则的整批输入，校验阶段不创建后台任务', async () => {
  const worker = vi.fn();
  vi.stubGlobal('Worker', worker);
  await expect(readBooks([])).rejects.toThrow('1–30');
  await expect(
    readBooks([synthetic('a.csv', new ArrayBuffer(1))]),
  ).rejects.toThrow('16 MB');
  await expect(
    readBooks(
      Array.from(
        { length: 5 },
        () => ({ name: 'a.xlsx', size: 16 * 1024 * 1024 }) as File,
      ),
    ),
  ).rejects.toThrow('64 MB');
  expect(worker).not.toHaveBeenCalled();
});
