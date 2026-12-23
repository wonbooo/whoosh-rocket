import { parseStockEntry, type StockEntry, type StockKind } from './model';

export type PopularStock = StockEntry & { aliases: string[]; group: string };

function stock(
  symbol: string,
  name: string,
  aliases: string[],
  kind: StockKind,
  secid: string | undefined,
  group: string,
): PopularStock {
  const entry = parseStockEntry({ symbol, name, kind, secid });
  if (!entry) throw new Error(`invalid popular stock: ${symbol}`);
  return { ...entry, aliases, group };
}

/** 常用品种：空查询时直接列出来，避免用户不知道填什么。 */
export const POPULAR_STOCKS: PopularStock[] = [
  stock('sh600519', '贵州茅台', ['gzmt', 'maotai'], 'stock', undefined, 'A股'),
  stock('sz000001', '平安银行', ['payh', 'pingan'], 'stock', undefined, 'A股'),
  stock(
    'sz300750',
    '宁德时代',
    ['ndsd', 'ningde', 'catl'],
    'stock',
    undefined,
    'A股',
  ),
  stock('sz002594', '比亚迪', ['byd', 'biyadi'], 'stock', undefined, 'A股'),
  stock('sh601318', '中国平安', ['zgpa', 'pingan'], 'stock', undefined, 'A股'),
  stock('sh600036', '招商银行', ['zsyh', 'cmb'], 'stock', undefined, 'A股'),
  stock(
    'sz300059',
    '东方财富',
    ['dfcf', 'eastmoney'],
    'stock',
    undefined,
    'A股',
  ),
  stock('sz000858', '五粮液', ['wly', 'wuliangye'], 'stock', undefined, 'A股'),
  stock('sz000725', '京东方A', ['jdf', 'boe'], 'stock', undefined, 'A股'),
  stock('sh601012', '隆基绿能', ['ljln', 'longi'], 'stock', undefined, 'A股'),
  stock('sh688981', '中芯国际', ['zxgj', 'smic'], 'stock', undefined, 'A股'),
  stock('bj920870', '恒进感应', ['hjgy'], 'stock', undefined, 'A股'),
  stock('sh601899', '紫金矿业', ['zjky', 'zijin'], 'stock', undefined, 'A股'),
  stock('sh600900', '长江电力', ['cjdl', 'cypc'], 'stock', undefined, 'A股'),
  stock('sh601398', '工商银行', ['gsyh', 'icbc'], 'stock', undefined, 'A股'),
  stock(
    'sz002475',
    '立讯精密',
    ['lxjm', 'luxshare'],
    'stock',
    undefined,
    'A股',
  ),
  stock('sz300760', '迈瑞医疗', ['mryl', 'mindray'], 'stock', undefined, 'A股'),
  stock('sz300274', '阳光电源', ['ygdy', 'sungrow'], 'stock', undefined, 'A股'),
  stock(
    'sh688111',
    '金山办公',
    ['jsbg', 'kingsoft'],
    'stock',
    undefined,
    'A股',
  ),
  stock('sz000333', '美的集团', ['mdjt', 'midea'], 'stock', undefined, 'A股'),
  stock(
    'sh510300',
    '沪深300ETF',
    ['510300', 'hs300etf'],
    'etf',
    undefined,
    'ETF',
  ),
  stock('sz159915', '创业板ETF', ['159915', 'cybetf'], 'etf', undefined, 'ETF'),
  stock(
    'sh588000',
    '科创50ETF',
    ['588000', 'kc50etf'],
    'etf',
    undefined,
    'ETF',
  ),
  stock(
    'sh518880',
    '黄金ETF',
    ['518880', 'goldetf', '黄金'],
    'etf',
    undefined,
    'ETF',
  ),
  stock(
    'sh000001',
    '上证指数',
    ['上证', 'sh000001'],
    'index',
    undefined,
    '指数',
  ),
  stock(
    'sh000300',
    '沪深300',
    ['hs300', 'sh000300'],
    'index',
    undefined,
    '指数',
  ),
  stock(
    'sz399006',
    '创业板指',
    ['cyb', 'sz399006'],
    'index',
    undefined,
    '指数',
  ),
  stock('sh000688', '科创50', ['kc50', 'sh000688'], 'index', undefined, '指数'),
  stock('sh000016', '上证50', ['sz50', 'sh000016'], 'index', undefined, '指数'),
  stock(
    'sz127045',
    '牧原转债',
    ['127045', '牧原转债', '可转债'],
    'bond',
    undefined,
    '可转债',
  ),
  stock('hk00700', '腾讯控股', ['00700', 'tencent'], 'hk', '116.00700', '港股'),
  stock('hk09988', '阿里巴巴', ['09988', 'alibaba'], 'hk', '116.09988', '港股'),
  stock('hk03690', '美团', ['03690', 'meituan'], 'hk', '116.03690', '港股'),
  stock('hk01810', '小米集团', ['01810', 'xiaomi'], 'hk', '116.01810', '港股'),
  stock('hk09618', '京东集团', ['09618', 'jd'], 'hk', '116.09618', '港股'),
  stock('usAAPL', '苹果', ['aapl', 'apple'], 'us', '105.AAPL', '美股'),
  stock('usTSLA', '特斯拉', ['tsla', 'tesla'], 'us', '105.TSLA', '美股'),
  stock('usNVDA', '英伟达', ['nvda', 'nvidia'], 'us', '105.NVDA', '美股'),
  stock('usMSFT', '微软', ['msft', 'microsoft'], 'us', '105.MSFT', '美股'),
  stock('usAMZN', '亚马逊', ['amzn', 'amazon'], 'us', '105.AMZN', '美股'),
  stock('usGOOGL', '谷歌', ['googl', 'google'], 'us', '105.GOOGL', '美股'),
  stock('usMETA', 'Meta', ['meta', 'facebook'], 'us', '105.META', '美股'),
];

function score(item: PopularStock, query: string): number {
  const name = item.name.toLowerCase();
  const aliases = item.aliases.map((alias) => alias.toLowerCase());
  if (item.code.toLowerCase() === query || item.symbol.toLowerCase() === query)
    return 120;
  if (name === query) return 110;
  if (aliases.includes(query)) return 100;
  if (
    item.code.toLowerCase().startsWith(query) ||
    item.symbol.toLowerCase().startsWith(query) ||
    name.startsWith(query) ||
    aliases.some((alias) => alias.startsWith(query))
  ) {
    return 80;
  }
  if (name.includes(query) || aliases.some((alias) => alias.includes(query)))
    return 60;
  return 0;
}

/** 空查询返回全部常用品种；否则按代码/名称/拼音别名匹配前 10 个。 */
export function searchPopularStocks(query: string): PopularStock[] {
  const text = query.trim().toLowerCase();
  if (!text) return POPULAR_STOCKS;
  return POPULAR_STOCKS.map((item) => ({ item, score: score(item, text) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 10)
    .map((entry) => entry.item);
}
