import { helpSuggestion } from '../guide/helpLinks';
// Spoken phrases resolve to existing tools. No automatic server lookup.
const aliases: [RegExp, string][] = [
  [/催货|催单|催交|跟催|催供应商|追单/, '/work/follow'],
  [
    /到期没到|到期未到|逾期未到|欠货|没来货|到货时间|什么时候到/,
    '/work/insight/arrivals',
  ],
  [/来料合格率|供应商合格率|供应商不良|质量合格率/, '/work/insight/quality'],
  [/涨价|降价|价格波动|价格变动/, '/work/insight/prices'],
  [/要付|该付|需付|应付多少|付款计划|待付款/, '/work/insight/payable'],
  [/收回多少钱|回款|该收|待收款/, '/work/insight/receivable'],
  [/临期|快过期|保质期/, '/work/insight/expiry'],
  [/缺货|补多少|缺口|备货/, '/work/replenishment'],
  [/可用量|能用多少|锁库/, '/work/availability'],
  [/采购额|支出多少|采购占比/, '/work/insight/spend'],
  [/收货没入库|收料未入库/, '/work/insight/receipts'],
  [/下单模板|下载模板|模板下载|批量下单/, '/orders'],
  [/厂家表现|供方评分/, '/analysis/supplier'],
  [/未开票|对发票|重复付款|采购对账/, '/work/matching'],
  [/有没有错|漏单|和金蝶对账|核对报表/, '/work/accuracy'],
  [/省了多少|采购成本|节省金额/, '/work/cost'],
  [/异常处理|整改|谁负责/, '/work/cases'],
  [/团队|指派|分配任务/, '/work/team'],
];
export function rankedMatches(rows: string[][], query: string) {
  const term = query.trim().toLowerCase().replace(/\s+/g, '');
  const intent = new Set(
    aliases.filter(([p]) => p.test(term)).map(([, uri]) => uri),
  );
  const normalize = (v: string) => v.toLowerCase().replace(/\s+/g, '');
  const matches = rows
    .map((r) => {
      const name = normalize(r[0]);
      const score =
        name === term
          ? 0
          : intent.has(r[1])
            ? 1
            : name.includes(term)
              ? 2
              : normalize([r[2], r[3]].join(' ')).includes(term)
                ? 3
                : 4;
      return { r, score };
    })
    .filter((x) => x.score < 4)
    .sort((a, b) => a.score - b.score)
    .slice(0, 34);
  const list = matches.map((x) => x.r);
  if (term) {
    const direct = matches[0]?.score === 0;
    const help = direct ? undefined : helpSuggestion(term);
    const natural =
      /哪些|多少|什么时候|怎么|谁|到期没到|本月|上月|上季|今年|去年|未来\d+天/.test(
        term,
      );
    if (help) list.unshift(help);
    else if (natural && !direct)
      list.unshift([
        '智能问数 · ' + query.trim(),
        '/work/ask',
        '本地识别，确认后查询',
      ]);
    const code = /^[a-z]{0,12}[-_./]?\d[\w./-]+$/i.test(term);
    list.splice(
      !direct && (code || !list.length) ? 0 : Math.min(list.length, 4),
      0,
      [
        '在金蝶查询 “' + query.trim() + '”',
        '/work/find',
        '单号 / 物料 / 供应商',
      ],
    );
  }
  return list;
}
