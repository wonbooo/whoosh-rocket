/** 行情面板的常用品种目录：中文名 + 代码 + 别名，用于下拉和中文搜索。 */
export type MarketSuggestion = {
  symbol: string;
  label: string;
  description: string;
  group: string;
  aliases: string[];
};

export const MARKET_CATALOG: MarketSuggestion[] = [
  {
    symbol: 'XAUUSD',
    label: '黄金',
    description: 'Gold / US Dollar',
    group: '贵金属',
    aliases: [
      'gold',
      'xau',
      'xauusd',
      '金',
      '金价',
      '伦敦金',
      '现货黄金',
      '贵金属',
    ],
  },
  {
    symbol: 'XAGUSD',
    label: '白银',
    description: 'Silver / US Dollar',
    group: '贵金属',
    aliases: ['silver', 'xag', 'xagusd', '银', '银价', '贵金属'],
  },
  {
    symbol: 'XPTUSD',
    label: '铂金',
    description: 'Platinum',
    group: '贵金属',
    aliases: ['platinum', 'xpt', 'xptusd', '铂', '白金'],
  },
  {
    symbol: 'XPDUSD',
    label: '钯金',
    description: 'Palladium',
    group: '贵金属',
    aliases: ['palladium', 'xpd', 'xpdusd', '钯'],
  },
  {
    symbol: 'USOIL',
    label: 'WTI原油',
    description: 'Crude Oil (WTI)',
    group: '能源商品',
    aliases: ['oil', 'wti', 'crude', '原油', '石油', '美油', '美国原油'],
  },
  {
    symbol: 'UKOIL',
    label: '布伦特原油',
    description: 'Brent Crude Oil',
    group: '能源商品',
    aliases: ['brent', 'ukoil', '布伦特', '布油', '原油', '石油'],
  },
  {
    symbol: 'NATGASUSDT',
    label: '天然气',
    description: 'Natural Gas',
    group: '能源商品',
    aliases: ['gas', 'natgas', '天然气'],
  },
  {
    symbol: 'XCUUSD',
    label: '铜',
    description: 'Copper vs US Dollar',
    group: '能源商品',
    aliases: ['copper', 'cu', '铜'],
  },
  {
    symbol: 'DXY',
    label: '美元指数',
    description: 'US Dollar Index',
    group: '指数',
    aliases: ['dxy', 'dollarindex', '美元', '美指'],
  },
  {
    symbol: 'US500',
    label: '标普500',
    description: 'US SPX 500 Index',
    group: '指数',
    aliases: ['spx', 'sp500', 's&p', '标普', '标准普尔'],
  },
  {
    symbol: 'USTEC',
    label: '纳斯达克100',
    description: 'US Tech 100 Index',
    group: '指数',
    aliases: ['nasdaq', 'ndx', '纳指', '纳斯达克', '科技股'],
  },
  {
    symbol: 'US30',
    label: '道琼斯30',
    description: 'US Wall Street 30 Index',
    group: '指数',
    aliases: ['dow', 'dji', '道指', '道琼斯'],
  },
  {
    symbol: 'HK50',
    label: '恒生指数',
    description: 'Hong Kong 50 Index',
    group: '指数',
    aliases: ['hsi', '恒指', '恒生', '港股'],
  },
  {
    symbol: 'JP225',
    label: '日经225',
    description: 'Japan 225 Index',
    group: '指数',
    aliases: ['nikkei', '日经'],
  },
  {
    symbol: 'DE30',
    label: '德国DAX',
    description: 'Germany 30 Index',
    group: '指数',
    aliases: ['dax', '德指', '德国'],
  },
  {
    symbol: 'UK100',
    label: '富时100',
    description: 'UK 100 Index',
    group: '指数',
    aliases: ['ftse', '富时'],
  },
  {
    symbol: 'EURUSD',
    label: '欧元/美元',
    description: 'Euro / US Dollar',
    group: '外汇',
    aliases: ['eur', '欧元', '欧美'],
  },
  {
    symbol: 'GBPUSD',
    label: '英镑/美元',
    description: 'British Pound / US Dollar',
    group: '外汇',
    aliases: ['gbp', '英镑', '镑美'],
  },
  {
    symbol: 'USDJPY',
    label: '美元/日元',
    description: 'US Dollar / Japanese Yen',
    group: '外汇',
    aliases: ['jpy', '日元', '美日'],
  },
  {
    symbol: 'AUDUSD',
    label: '澳元/美元',
    description: 'Australian Dollar vs US Dollar',
    group: '外汇',
    aliases: ['aud', '澳元', '澳美'],
  },
  {
    symbol: 'USDCNH',
    label: '美元/离岸人民币',
    description: 'USD vs Offshore CNY',
    group: '外汇',
    aliases: ['cny', 'rmb', '人民币', '离岸人民币', '美元人民币'],
  },
  {
    symbol: 'BTCUSD',
    label: '比特币',
    description: 'Bitcoin / US Dollar',
    group: '加密',
    aliases: ['btc', 'bitcoin', '大饼'],
  },
  {
    symbol: 'ETHUSD',
    label: '以太坊',
    description: 'Ethereum / US Dollar',
    group: '加密',
    aliases: ['eth', 'ethereum', '二饼'],
  },
  {
    symbol: 'SOLUSD',
    label: '索拉纳',
    description: 'Solana Token vs US Dollar',
    group: '加密',
    aliases: ['sol', 'solana', '索拉纳'],
  },
  {
    symbol: 'BNBUSD',
    label: '币安币',
    description: 'BNB Token vs US Dollar',
    group: '加密',
    aliases: ['bnb', '币安币', '币安'],
  },
  {
    symbol: 'AAPL',
    label: '苹果',
    description: 'Apple Inc.',
    group: '美股',
    aliases: ['apple', '苹果公司', '美股'],
  },
  {
    symbol: 'TSLA',
    label: '特斯拉',
    description: 'Tesla Inc.',
    group: '美股',
    aliases: ['tesla', '特斯拉', '美股'],
  },
  {
    symbol: 'NVDA',
    label: '英伟达',
    description: 'NVIDIA Corporation',
    group: '美股',
    aliases: ['nvidia', '英伟达', '美股'],
  },
];

function score(item: MarketSuggestion, query: string): number {
  const symbol = item.symbol.toLowerCase();
  const label = item.label.toLowerCase();
  const values = [
    symbol,
    label,
    item.description.toLowerCase(),
    ...item.aliases,
  ].map((value) => value.toLowerCase());
  if (symbol === query) return 120;
  if (label === query) return 110;
  if (values.some((value) => value === query)) return 100;
  if (values.some((value) => value.startsWith(query))) return 80;
  if (values.some((value) => value.includes(query))) return 60;
  if (item.group.toLowerCase().includes(query)) return 30;
  return 0;
}

/** 空查询返回整个常用目录；否则按代码/中文名/英文别名排序返回前 10 个。 */
export function searchCatalog(query: string): MarketSuggestion[] {
  const text = query.trim().toLowerCase();
  if (!text) return MARKET_CATALOG;
  return MARKET_CATALOG.map((item) => ({ item, score: score(item, text) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 10)
    .map((entry) => entry.item);
}
