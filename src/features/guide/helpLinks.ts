import { findLesson } from './course';
// Spotlight is on the startup path. Keep the course and question bank lazy.
// A search can only open a built-in example or a fixed local help topic.
export const helpTopics: Record<string, string> = {
  download: '下载',
  connection: '连接',
  sheet: '导入失败',
  red: '预检',
  unknown: '断网',
  access: '权限',
  zero: '前导零',
  draft: '找不到上次的草稿',
  data: '查不到数据',
  money: '金额和表格对不上',
  menu: '菜单太多',
  progress: '重置进度',
  book: '账套',
  org: '组织',
  material: '物料编码',
  row: '分录',
  reply: '回执',
  available: '可用量',
  total: '含税价',
  tax: '税率',
  check: '预检',
  write: '只读保护',
  supplier: '供应商',
  push: '下推',
  stock: '在途',
  amount: '缺口',
  time: '交期',
  code: '编码',
  bill: '单号',
  batch: '批次',
  match: '对账',
  close: '核销',
  format: '表头',
  order: '下单',
  upload: 'Excel',
  summary: '透视表',
  price: '历史价格',
  arrive: '到货',
  store: '库存',
  board: '图表',
  remind: '催货',
};
const terms: [RegExp, string][] = [
  [/账套|帐套/, 'book'],
  [/组织/, 'org'],
  [/物料/, 'material'],
  [/分录/, 'row'],
  [/回执/, 'reply'],
  [/可用量/, 'available'],
  [/税率/, 'tax'],
  [/含税价|未税价/, 'total'],
  [/预检|核验/, 'check'],
  [/只读/, 'write'],
  [/供应商/, 'supplier'],
  [/下推/, 'push'],
  [/在途/, 'stock'],
  [/缺口/, 'amount'],
  [/交期/, 'time'],
  [/编码/, 'code'],
  [/单号/, 'bill'],
  [/批次/, 'batch'],
  [/对账/, 'match'],
  [/核销/, 'close'],
  [/表头/, 'format'],
  [/透视/, 'summary'],
];
const issues: [RegExp, string][] = [
  [/重置.*进度|恢复.*提示|重新练习/, 'progress'],
  [/下载.*(没|失败|哪|找|反应)|文件.*去哪|找不到.*文件|另存为/, 'download'],
  [
    /连接不上|连不上|登录不了|无法登录|登不上|登录失败|连接失败|账套怎么填/,
    'connection',
  ],
  [
    /导入.*(失败|报错|不了|不进)|上传.*(失败|报错)|缺少列|表头不对|传不上/,
    'sheet',
  ],
  [/前导零|开头的?0|0不见/, 'zero'],
  [/断网|回执不明|创建.*没反应|不确定.*(发|创)|重复下单/, 'unknown'],
  [/权限|按钮.*灰|点不了/, 'access'],
  [/待确认|预检.*(报错|失败|不通过)|红色|红字|阻止创建/, 'red'],
  [/查不到|没数据|空白/, 'data'],
  [/对不上|差一分钱/, 'money'],
  [/草稿.*(哪|找|消失)|找不到草稿/, 'draft'],
  [/菜单.*(多|不见)|找不到按钮/, 'menu'],
];
const routes: [RegExp, string][] = [
  [/导入|上传|excel|批量/, 'excel'],
  [/下单|采购单|买东西|买货|创建订单|填单/, 'order'],
  [/对账/, 'statement'],
  [/图表|画图|做图|柱状图/, 'chart'],
  [/登录|连接|账号|只读/, 'setup'],
  [/回执|查订单/, 'receipt'],
];
export const askingMeaning = (s: string) =>
  /是什么|什么是|是什么意思|啥意思|意思是|怎么理解|解释|看不懂|是啥|指什么/.test(
    s,
  );
const get = (rules: [RegExp, string][], s: string) =>
  rules.find(([pattern]) => pattern.test(s))?.[1];
export function helpSuggestion(query: string): string[] | undefined {
  const term = query.toLowerCase().replace(/\s+/g, '');
  if (!term) return;
  if (askingMeaning(term)) {
    const id = get(terms, term);
    return id
      ? [
          '名词解释 · ' + helpTopics[id],
          '/work/guide/terms?help=' + id,
          '看例子',
        ]
      : ['名词解释', '/work/guide/terms', '使用指南'];
  }
  const issue = get(issues, term);
  if (issue)
    return [
      '遇到问题 · ' + helpTopics[issue],
      '/work/guide/problems?help=' + issue,
      '查看排查步骤',
    ];
  if (
    /怎么|怎样|如何|教我|学会|想学|不会|第一次|新手|入门|练习|教程|流程|带我/.test(
      term,
    )
  ) {
    const lesson = findLesson(get(routes, term));
    if (lesson)
      return [
        '模拟练习 · ' + lesson.name,
        '/work/guide/' + lesson.id,
        '无需登录',
      ];
    const topic = get(
      [
        [/库存/, 'store'],
        [/价格|查价/, 'price'],
        [/催货|催单/, 'remind'],
        [/到货/, 'arrive'],
        [/透视/, 'summary'],
      ],
      term,
    );
    if (topic)
      return [
        '按任务找功能 · ' + helpTopics[topic],
        '/work/guide/tasks?help=' + topic,
        '使用指南',
      ];
  }
  if (
    /新手|第一次|刚入职|刚毕业|刚来|入门|怎么用|不会用|不会操作|不知道怎么|引导|练习|教程|从哪开始|帮助/.test(
      term,
    )
  )
    return ['使用指南 · 从这里开始', '/work/guide', '模拟练习和任务说明'];
}
