import {
  Rocket,
  Compass,
  ClipboardList,
  Files,
  Handshake,
  CalendarClock,
  CircleDollarSign,
  ChartNoAxesCombined,
  PackageSearch,
  CalendarDays,
  BarChart3,
  GalleryVerticalEnd,
  ChartPie,
  MonitorPlay,
  BookOpen,
  MessagesSquare,
  Bell,
  CalendarCheck,
  CheckSquare,
  Columns3,
  Sheet,
  NotepadText,
  Workflow,
  Palette,
  Settings,
  LifeBuoy,
  Calculator,
  ListChecks,
  CalendarRange,
  FileSearch,
  HeartHandshake,
  ScanSearch,
  Boxes,
  History,
  Warehouse,
  Route,
  ShieldAlert,
  ChartCandlestick,
  Network,
  type LucideIcon,
} from 'lucide-react';
import { operations } from '../operations/catalog';
export type RouteItem = { to: string; label: string; icon: LucideIcon };
function item(to: string, label: string, icon: LucideIcon) {
  return { to, label, icon };
}
export const groups: { name: string; links: RouteItem[] }[] = [
  { name: '', links: [item('/', '工作台', Rocket)] },
  {
    name: '采购管理',
    links: [
      item('/orders', '下单', ClipboardList),
      item('/batches', '批次记录', Files),
      item('/work/follow', '采购跟单', CalendarClock),
      item('/work/quotes', '询价比价', Handshake),
      item('/work/price', '历史价格', CircleDollarSign),
    ],
  },
  {
    name: '供应商管理',
    links: [
      item('/analysis/supplier', '供应商评价', ChartNoAxesCombined),
      item('/work/supplier', '供应商画像', HeartHandshake),
      item('/work/material', '物料画像', PackageSearch),
      item('/aftersale', '售后月表', CalendarDays),
    ],
  },
  {
    name: '库存与计划',
    links: [
      item('/work/availability', operations.availability[0], ScanSearch),
      item('/work/replenishment', operations.replenishment[0], Boxes),
      item('/work/aging', operations.aging[0], History),
      item('/work/warehouse', operations.warehouse[0], Warehouse),
    ],
  },
  {
    name: '采购分析',
    links: [
      item('/work/procurement', operations.procurement[0], Route),
      item('/work/supplierRisk', operations.supplierRisk[0], ShieldAlert),
      item('/work/deviations', operations.deviations[0], ChartCandlestick),
      item('/work/network', operations.network[0], Network),
    ],
  },
  {
    name: '数据与报表',
    links: [
      item('/analysis/board', '数据分析', BarChart3),
      item('/work/charts', '图表实验室', ChartPie),
      item('/work/templates', '模板中心', GalleryVerticalEnd),
      item('/work/pivot', '数据透视表', Calculator),
      item('/work/screen', '数据大屏', MonitorPlay),
      item('/work/reports', '报表中心', BookOpen),
      item('/work/maturities', '收付对照', CalendarRange),
      item('/work/review', '账套核对', ListChecks),
    ],
  },
  {
    name: '智能办公',
    links: [
      item('/work/ask', 'AI 智能问数', MessagesSquare),
      item('/work/alerts', '预警中心', Bell),
      item('/work/calendar', '工作日历', CalendarCheck),
      item('/work/todos', '待办事项', CheckSquare),
    ],
  },
  {
    name: '实用工具',
    links: [
      item('/work/reconcile', 'Excel 对账', Columns3),
      item('/work/excel', '合并与拆分', Sheet),
      item('/work/text', '文本处理', NotepadText),
      item('/work/trace', '单据追踪', Workflow),
      item('/work/find', '金蝶检索', FileSearch),
    ],
  },
  {
    name: '偏好设置',
    links: [
      item('/work/appearance', '外观与主题', Palette),
      item('/work/settings', '系统设置', Settings),
      item('/work/guide', '使用指南', Compass),
      item('/diagnostics', '本机诊断', LifeBuoy),
    ],
  },
];
export const navigation = groups.flatMap((g) => g.links);
