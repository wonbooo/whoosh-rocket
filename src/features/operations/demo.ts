import { move } from '../insights/dates';
import { family, type Operation } from './catalog';
import { type Book, type Row, type TableId, createBook, round } from './model';
import { normalizeRow } from './workbook';
const vendors = [
  '云杉包装',
  '远帆纸业',
  '青岚科技',
  '海棠制品',
  '川海工贸',
  '辰光印刷',
  '星野新材',
  '锦松实业',
];
const items = [
  '外箱 M',
  '防潮袋',
  '封箱带',
  '隔板',
  '吊牌',
  '内衬',
  '条码贴',
  '气泡袋',
  '彩盒',
  '说明书',
  '护角',
  '礼品袋',
  '外箱 L',
  '内托',
  '扎带',
  '标签纸',
];
const product = (i: number) => ({
  item: 'MAT-' + String(i + 1).padStart(3, '0'),
  itemName: items[i],
  spec: ['标准', '加厚', '标准', '小号'][i % 4],
  unit: i % 6 === 2 ? '卷' : '个',
});
const vendor = (i: number) => ({
  vendor: 'S0' + (i + 1),
  vendorName: vendors[i],
});
const org = '100';
export const sampleOrder = 'CG-2608-01';
function add(data: Book, t: TableId, row: Partial<Row>) {
  (data.tables[t] ??= []).push(normalizeRow(t, { org, ...row }));
}

function inventory(data: Book) {
  const day = data.day;
  for (let i = 0; i < 28; i++) {
    const wh = i < 16 ? '一号仓' : '二号仓';
    const base = { ...product(i % 16), owner: '示例货主', warehouse: wh };
    const old = i % 5 === 3,
      held = i % 7 === 1,
      incompatible = i === 19;
    const opening = old ? 360 : 70 + i * 3,
      issue = old ? 0 : 84 + (i % 4) * 16;
    const extra = old ? 0 : 50 + (i % 3) * 40;
    const qty = opening + extra - issue;
    const start = move(day, -149),
      threshold = old ? 40 : 36 + (i % 5) * 18;
    add(data, 'policy', {
      ...base,
      date: start,
      through: day,
      opening: opening + (incompatible ? 1 : 0),
      openingDate: i === 8 ? undefined : move(day, -180 - 3 * i),
      horizon: move(day, 100),
      threshold,
      lead: 10 + (i % 4),
      cycle: 10,
      minOrder: 48,
      pack: 12,
      currency: i === 14 ? 'USD' : 'CNY',
      cost: round(2.3 + i * 0.67),
    });
    if (!old) {
      add(data, 'moves', {
        ...base,
        bill: 'RK-' + (301 + i),
        entry: '1',
        date: move(day, -41),
        qty: extra,
        kind: '入库',
      });
      [27, 19, 11, 2].forEach((d, j) =>
        add(data, 'moves', {
          ...base,
          bill: 'LY-' + (i * 10 + 1000 + j),
          entry: '1',
          date: move(day, -d),
          qty: issue / 4,
          kind: '消耗',
        }),
      );
    }
    if (i % 4 === 2)
      add(data, 'incoming', {
        ...base,
        bill: 'CG-' + (1234 + i),
        entry: '1',
        due: move(day, i === 6 ? -2 : 6),
        qty: 36,
      });
    for (let j = 0; j < 4; j++) {
      const slot = (i % 16) * 4 + j;
      const count = Math.floor(qty / 4) + (j === 0 ? qty % 4 : 0);
      const reserved = j === 1 ? Math.min(5, count) : 0;
      const fid = 'INV-' + (1000 + i * 4 + j);
      const stop = held && j === 0 ? count : 0,
        freeze = i % 9 === 4 && j === 2 ? Math.min(6, count) : 0;
      add(data, 'stock', {
        ...base,
        fid,
        qty: count,
        reserved,
        stockState: stop ? '待检' : freeze ? '冻结' : '正常',
        available: count - reserved - stop - freeze,
        date: day,
        threshold,
        lot: 'LOT-' + (201 + i) + '-' + (j + 1),
      });
      add(data, 'locations', {
        fid,
        zone: slot < 32 ? 'A 区' : 'B 区',
        aisle: 1 + Math.floor(slot / 16),
        bay: 1 + Math.floor((slot % 16) / 4),
        level: (slot % 4) + 1,
        frozen: freeze,
        testing: i === 1 && stop ? Math.max(0, stop - 2) : stop,
        other: 0,
      });
    }
  }
}
function trade(data: Book) {
  const day = data.day;
  for (let v = 0; v < 8; v++) {
    for (let i = 0; i < 4; i++) {
      const m = (v * 2 + i) % 12,
        base = { ...vendor(v), ...product(m) };
      const unit = { ...base, currency: v === 7 ? 'USD' : 'CNY' };
      const price = round(0.8 + m * 0.37 + v * 0.09);
      for (let j = 0; j < 6; j++) {
        const id = 1000 + v * 60 + i * 6 + j;
        const qty = 100 + 40 * j;
        const rate =
          j === 5 && v % 3 === 0 && i < 2
            ? 1.18
            : j === 5 && v === 1 && i === 2
              ? 0.8
              : 1;
        add(data, 'orders', {
          ...unit,
          date: move(day, -[99, 76, 46, 33, 14, 3][j]),
          bill: 'PO-' + id,
          fid: String(id),
          entry: '1',
          qty,
          amount: round(qty * price * rate),
        });
      }
      if (v !== 5)
        for (const kind of ['报价', '合同']) {
          const value = price * (kind === '报价' ? 1.02 : v === 2 ? 0.88 : 1);
          add(data, 'offers', {
            ...unit,
            transaction: (kind === '报价' ? 'RFQ-' : 'HT-') + (300 + v * 4 + i),
            date: move(day, -45),
            due: move(day, 30),
            kind,
            price: round(value),
            qty: 100,
          });
        }
      if ((v + i) % 3 === 0)
        add(data, 'delays', {
          ...base,
          fid: String(1000 + v * 60 + i * 6 + 4),
          entry: '1',
          date: move(day, -14),
          due: move(day, v === 3 ? 3 : -3 - v),
          qty: 52 + i * 25,
          bill: 'PO-' + (1000 + v * 60 + i * 6 + 4),
        });
      for (let j = 0; j < 2; j++) {
        const id = 8000 + v * 90 + i * 10 + j;
        const bad = v % 4 === 0 && i === 1 && j === 1 ? 14 : j + 1;
        add(data, 'inspections', {
          ...base,
          date: move(day, j === 1 ? -6 : -42),
          bill: 'IQC-' + id,
          fid: String(id),
          entry: '1',
          inspected: 100,
          good: 100 - bad,
          bad,
        });
      }
      if (v % 3 === 0 && i === 0)
        for (let j = 0; j < 3; j++) {
          const id = 6000 + v * 3 + j;
          add(data, 'refunds', {
            ...base,
            bill: 'TH-' + id,
            fid: String(id),
            entry: '1',
            date: move(day, -5 - 6 * j),
            qty: 8 + j,
          });
        }
    }
  }
}
function procurement(data: Book) {
  for (let i = 0; i < 2; i++) {
    const item = product(i),
      qty = i ? 500 : 800,
      entry = String(111 + i),
      status = '已审核';
    const step = (
      stage: string,
      bill: string,
      fid: string,
      days: number,
      quantity: number,
      parent?: string,
      parentFid?: string,
    ) => {
      add(data, 'steps', {
        ...item,
        ...vendor(0),
        entry,
        stage,
        bill,
        fid,
        date: move(data.day, -days),
        qty: quantity,
        status,
        parent,
        parentFid,
        parentEntry: parent ? entry : undefined,
      });
    };
    step('采购申请', 'SQ-2607-21', '6100', 35, qty, '', undefined);
    step('采购订单', sampleOrder, '6200', 30, qty, '采购申请', '6100');
    step('收料通知', 'SL-2608-06', '6300', 25, qty, '采购订单', '6200');
    step('采购入库', 'RK-2608-07', '6400', 24, qty, '收料通知', '6300');
    if (i === 0)
      step('采购退料', 'TL-2608-09', '6500', 22, 20, '采购入库', '6400');
    const amount = i ? 1850 : 3900;
    add(data, 'payables', {
      entry,
      bill: 'YF-2608-20',
      fid: '6600',
      date: move(data.day, -19),
      due: move(data.day, 5),
      status,
      item: item.item,
      parent: '采购入库',
      parentFid: '6400',
      parentEntry: entry,
      currency: 'CNY',
      amount,
      balance: i ? 1000 : 0,
    });
    add(data, 'payments', {
      entry,
      bill: 'FK-2608-28',
      fid: '6700',
      date: move(data.day, -10),
      status,
      parent: '应付分录',
      parentFid: '6600',
      parentEntry: entry,
      currency: 'CNY',
      amount: i ? 850 : 3000,
    });
    if (!i)
      add(data, 'payments', {
        entry,
        bill: 'FK-2609-02',
        fid: '6800',
        date: move(data.day, -5),
        status,
        parent: '应付分录',
        parentFid: '6600',
        parentEntry: entry,
        currency: 'CNY',
        amount: 900,
      });
  }
}
export function demoBook(op: Operation, day: string) {
  const data = createBook(day, '示例');
  ({ trade, inventory, chain: procurement })[family(op)](data);
  return data;
}
