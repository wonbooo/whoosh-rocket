import { type DataSet, type Line } from './lines';
import { catalog, defaultSettings, type Subject } from './registry';
import { addMonths, move, rangeFor } from './dates';
import { prepareResult } from './read';
const names = [
  '云杉包装',
  '海棠纸业',
  '远帆制品',
  '蓝屿印刷',
  '溪谷材料',
  '林深纸品',
  '晴川包装',
];
const items = [
  '外箱 M',
  '外箱 S',
  '白卡纸',
  '条码贴',
  '打包带',
  '封口贴',
  '缓冲袋',
];
const units = ['个', '个', '张', '张', '卷', '张', '个'];
export function sampleData(id: Subject, today: string): DataSet {
  const range = rangeFor(defaultSettings(id), today),
    rows: Line[] = [];
  const start = addMonths(today.slice(0, 7) + '-01', -5);
  function append(n: number, v: number, i: number, extra: Partial<Line> = {}) {
    const entry = String(rows.length + 1);
    rows.push({
      id: 'demo-' + entry,
      org: '示例组织',
      fid: String(n),
      bill: 'PO-' + n,
      entry,
      date: today,
      vendor: 'S00' + (v + 1),
      vendorName: names[v],
      item: 'M00' + (i + 1),
      itemName: items[i],
      unit: units[i],
      ...extra,
    });
  }
  if (
    id === 'arrivals' ||
    id === 'sales' ||
    id === 'subcontract' ||
    id === 'feeding' ||
    id === 'packages' ||
    id === 'requests' ||
    id === 'receipts' ||
    id === 'expiry'
  ) {
    const daily = [
      [101, 1, 2, 120],
      [102, 4, 4, 48],
      [103, 0, 0, 360],
      [104, 0, 0, 800],
      [104, 0, 1, 500],
      [105, 3, 5, 1200],
      [106, 3, 3, 620],
      [107, 2, 6, 400],
      [108, 2, 6, 600],
      [109, 1, 2, 300],
      [110, 1, 2, 60],
      [111, 3, 3, 800],
      [112, 4, 4, 90],
      [113, 0, 0, 240],
      [114, 4, 4, 30],
    ];
    const days = [0, 0, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5];
    daily.forEach(([n, v, i, balance], k) =>
      append(n, v, i, {
        qty: balance * 2,
        balance,
        due: move(today, days[k] - (id === 'arrivals' ? 0 : 2)),
        buyer: '示例采购员 ' + ((v % 2) + 1),
        date: move(today, -6),
        ...(id === 'sales'
          ? {
              vendor: 'C0' + (v + 1),
              vendorName: [
                '北辰商贸',
                '千帆零售',
                '川海商行',
                '雪山商贸',
                '月湾百货',
              ][v],
              bill: 'SO-' + n,
            }
          : {}),
        ...(id === 'subcontract' || id === 'feeding'
          ? {
              bill: 'SUB-' + n,
              stocked: balance,
              stage: id === 'subcontract' && k % 4 === 0 ? '5' : '3',
              finished:
                id === 'subcontract' && k % 4 === 0
                  ? move(today, -1)
                  : undefined,
              ...(id === 'feeding'
                ? {
                    picked: k % 3 === 0 ? 0 : Math.round(balance / 3),
                    picking: String((k % 4) + 1),
                  }
                : {}),
            }
          : {}),
        ...(id === 'packages'
          ? {
              bill: 'PK-' + n,
              warehouse: '收货仓 ' + (1 + (k % 3)),
              stocked: balance,
              inProcess: k % 2 ? 0 : 15,
              stage: k % 3 ? 'false' : 'true',
            }
          : {}),
        ...(id === 'requests'
          ? {
              bill: 'PR-' + n,
              qty: k % 2 ? balance : balance * 2,
              ordered: k % 2 ? 0 : balance,
              inProcess: k % 2 ? 0 : balance,
            }
          : {}),
        ...(id === 'receipts'
          ? {
              bill: 'RCV-' + n,
              date: move(today, -k * 3),
              due: undefined,
              stocked: balance,
              returned: k % 4 ? 0 : 10,
              bad: k % 6 ? 0 : 3,
            }
          : {}),
        ...(id === 'expiry'
          ? {
              bill: 'STK-' + n,
              warehouse: '仓库 ' + (1 + (k % 3)),
              owner: '示例货主',
              vendor: undefined,
              vendorName: undefined,
              lot: 'LT-' + n,
              date: move(today, -120 + k),
              balance: undefined,
              due: move(today, k * 2 - 4),
              stockState: '正常',
            }
          : {}),
      }),
    );
  } else if (id === 'prices') {
    const list = [
      [0, 0, 4000, 1.75, 2.1],
      [3, 3, 72000, 0.25, 0.28],
      [1, 2, 4600, 3, 3.15],
      [4, 4, 650, 36, 34.2],
      [2, 6, 10000, 0, 1.14],
    ];
    list.forEach(([v, i, qty, old, price], k) => {
      if (old)
        append(94 - k, v, i, {
          qty,
          amount: old * qty,
          currency: 'CNY',
          date: addMonths(today, -2),
        });
      append(104 + k, v, i, { qty, amount: price * qty, currency: 'CNY' });
    });
  } else if (id === 'spend') {
    [28, 21, 17, 14, 10, 6, 4].forEach((a, i) =>
      append(100 + i, i, i % 5, {
        qty: 10000,
        amount: a * 10000,
        currency: 'CNY',
        date: addMonths(start, i % 6),
      }),
    );
  } else if (id === 'returns') {
    [
      [0, 0, 3],
      [0, 1, 1],
      [6, 0, 1],
      [6, 5, 2],
      [5, 0, 1],
      [5, 2, 1],
      [1, 2, 2],
    ].forEach(([v, i, count]) => {
      for (let j = 0; j < count; j++) {
        const n = 210 - rows.length;
        append(n, v, i, {
          bill: 'RT-' + n,
          date: move(today, -(210 - n) * 13),
          qty: 100 + 10 * j,
          currency: 'CNY',
          amount: 201 + 32 * j,
        });
      }
    });
  } else
    for (let k = 0; k < 18; k++) {
      const v = k % 3,
        i = v === 0 ? 0 : v,
        date = addMonths(start, Math.floor(k / 3));
      const extras: Partial<Line> =
        id === 'quality'
          ? {
              inspected: 100,
              good: 96 - (k % 3) * 6,
              bad: 4 + (k % 3) * 6,
              unit: '个',
            }
          : id === 'stock'
            ? {
                warehouse: '仓库 ' + ((k % 2) + 1),
                owner: '示例货主',
                date: today,
                fid: 'ST-' + (180 + k),
                bill: 'ST-' + (180 + k),
                vendor: undefined,
                vendorName: undefined,
                qty: k * 3,
                threshold: 84,
                reserved: k === 8 ? 4 : 0,
                available: k === 6 ? 0 : k === 8 ? 20 : k * 3,
                stockState: k === 6 ? '待检' : '正常',
              }
            : id === 'payable' || id === 'receivable'
              ? {
                  bill: (id === 'receivable' ? 'AR-' : 'AP-') + (k + 120),
                  item: undefined,
                  itemName: undefined,
                  unit: undefined,
                  scheduled: 7000 + k * 638,
                  settled: 2000,
                  ...(id === 'receivable'
                    ? {
                        vendor: 'C0' + (v + 1),
                        vendorName: ['北辰商贸', '千帆零售', '川海商行'][v],
                      }
                    : {}),
                  due: move(today, k - 5),
                  amount: 5000 + k * 638,
                  currency: 'CNY',
                }
              : id === 'variance'
                ? {
                    received: 300,
                    stocked: 250 + k * 5,
                    returned: k % 2 ? 10 : 0,
                    unit: '个',
                  }
                : id === 'claims'
                  ? {
                      date: date.slice(0, 7),
                      category: ['外观', '尺寸', '缺件'][v],
                      company: 32 * k,
                      amount: 18 * k,
                      status: k % 3 ? '已处理' : '未结',
                      currency: 'CNY',
                    }
                  : {
                      category: ['包材下单', '委外下单', '售后包材下单'][v],
                      status: ['失败', '完成', '待核实', '完成'][k % 4],
                      retries: k % 3,
                      stage: k % 2 ? '审核' : '提交',
                    };
      append(180 + k, v, i, { date, ...extras });
    }
  return {
    id,
    range,
    source: catalog[id].source,
    at: Date.now(),
    notes: [],
    demo: true,
    ...prepareResult(id, rows, undefined, {}, today),
  };
}
