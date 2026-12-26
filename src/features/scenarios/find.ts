import { scenarios, searchable } from './registry';
import type { Scenario } from './definition';

// These rules suggest a view. Text is never translated into remote filter expressions.
const routing: [RegExp, string][] = [
  [/现金流|净流入|资金流|收付.*净|资金.*流向/, 'fund-flow'],
  [/借贷.*平衡|凭证.*平衡|借贷.*差|凭证.*不平/, 'ledger-check'],
  [/凭证.*过账|未过账|过账.*凭证/, 'ledger-post'],
  [/科目.*借方/, 'ledger-debit'],
  [/科目.*贷方/, 'ledger-credit'],
  [/科目.*发生/, 'ledger-net'],
  [/付款申请.*到期|未付.*申请|申请.*未付/, 'ap-due'],
  [/付款申请/, 'ap-application'],
  [/手续费|收付.*折扣/, 'fund-fees'],
  [/承担部门|费用.*科目/, 'fund-expense'],
  [/暂估|应付.*差异/, 'ap-estimate'],
  [/销售.*开票|应收.*开票/, 'ar-invoice'],
  [/采购.*开票|应付.*开票/, 'ap-invoice'],
  [/收款.*源单|源单.*收款/, 'receipt-link'],
  [/付款.*源单|源单.*付款/, 'payment-link'],
  [/店铺.*(回款|收款|退款)/, 'shop-cash'],
  [/货补|渠道.*折扣/, 'shop-ar'],
  [/店铺.*出库/, 'shop-outgoing'],
  [/店铺.*订单/, 'shop-order'],
  [/收款退款|客户退款/, 'ar-refund'],
  [/付款退款|供应商退款/, 'ap-return'],
  [/食品.*许可|生产许可/, 'permit'],
  [/营业执照/, 'vendor-license'],
  [/认证.*到期|体系认证/, 'certification'],
  [/合同.*待审|未审.*合同/, 'pending-contract'],
  [/供(应商|方).*合同/, 'partner-contract'],
  [/合同.*(到期|过期|失效)/, 'contracts'],
  [/采购.*(价目|阶梯价)/, 'tiers'],
  [/成本.*(组成|拆解|构成)/, 'breakdown'],
  [/商品.*上架|商品.*下架|下架.*商品/, 'launch'],
  [/仓库.*映射/, 'warehouse-map'],
  [/批号.*设置|效期.*设置/, 'product-lot'],
  [/盘盈.*盘亏|盘点|账实/, 'count-difference'],
  [/负库存/, 'stock-sign'],
  [/途损|调入.*损耗/, 'transfer-in'],
  [/调出|调拨.*在途/, 'transfer-out'],
  [/组装.*(子件|组件)|拆卸.*子件/, 'components'],
  [/组装|拆卸/, 'assemble'],
  [/委外.*(退料|退回)/, 'sub-return'],
  [/委外.*(报废|补领)/, 'sub-scrap'],
  [/委外.*(未领|缺料)/, 'sub-plan'],
  [/委外.*(入库率|完成率)/, 'sub-finish'],
  [/不合格.*批次|批次.*不合格/, 'reject'],
  [/缺陷/, 'defects'],
  [/质检.*周期/, 'inspect-time'],
  [/钉钉.*申请/, 'ding-approval'],
  [/钉钉.*付/, 'ding-payment'],
  [/wms.*(退|入库)/i, 'warehouse-trade'],
  [/聚水潭.*同步|聚水潭.*回传/, 'platform-trade'],
  [/销售.*退货.*原因|退货原因/, 'returns'],
  [/物流单号/, 'tracking'],
  [/销售.*限价/, 'minimum-price'],
  [/采购.*分批|分批.*交货/, 'po-schedule'],
  [/销售.*分批|分批.*发货/, 'sales-schedule'],
];
const index = scenarios.map((s) => ({ s, text: searchable(s) }));
export function findScenes(query: string, limit = 5): Scenario[] {
  const input = query.trim().toLowerCase();
  if (input.length < 2) return [];
  const targets = new Set(
    routing.filter(([rule]) => rule.test(input)).map(([, id]) => 'biz-' + id),
  );
  const pairs = Array.from(
    new Set(
      Array.from({ length: input.length - 1 }, (_, i) =>
        input.slice(i, i + 2),
      ).filter(
        (s) =>
          /^[\u4e00-\u9fff]{2}$/.test(s) &&
          !/查询|哪些|看看|一个|本月|今天|数据|情况|查看/.test(s),
      ),
    ),
  );
  return index
    .map(({ s, text }) => {
      const name = s.name.toLowerCase();
      const direct =
        input.includes(name) || name.includes(input)
          ? 100
          : text.includes(input)
            ? 24
            : 0;
      let score = (targets.has(s.id) ? 150 : 0) + direct;
      for (const part of pairs)
        score += name.includes(part) ? 7 : text.includes(part) ? 1 : 0;
      return { s, score };
    })
    .filter((x) => x.score >= 8)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s);
}
