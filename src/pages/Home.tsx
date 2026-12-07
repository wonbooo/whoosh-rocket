import { useState } from 'react';
import { Briefcase, Download, FileText, Plus } from 'lucide-react';
import { AFTERSALE_COLUMNS } from '@/features/aftersale/parseExcel';
import { AftersaleOrderDialog } from '@/features/aftersale/AftersaleOrderDialog';
import { PackagingOrderDialog } from '@/features/packaging/PackagingOrderDialog';
import { SubcontractOrderDialog } from '@/features/subcontract/SubcontractOrderDialog';
import { SUBCONTRACT_COLUMNS } from '@/features/subcontract/parseExcel';
import { useToast } from '@/hooks/use-toast';
import { downloadWorkbook } from '@/lib/downloadWorkbook';
import { useKingdeeStore } from '@/store/useKingdeeStore';
import { cn } from '@/lib/utils';

const PACKAGING_TEMPLATE = {
  rows: [
    ['基础信息', '', '', '明细信息', '', '', '', '', ''],
    [
      '供应商',
      '采购员',
      '货主',
      '物料编码',
      '收货仓库',
      '申请数量',
      '货主',
      '预计入库时间',
      '保管者',
    ],
  ],
  merges: [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 2 } },
    { s: { r: 0, c: 3 }, e: { r: 0, c: 8 } },
  ],
};

const orderTypes = [
  {
    id: 'subcontract',
    title: '委外下单',
    icon: FileText,
    iconClass: 'bg-[#ECF5F4] text-[#087F79] dark:bg-blue-50 dark:text-blue-600',
    template: '委外订单模板.xlsx',
    sheet: () => ({ rows: [Object.values(SUBCONTRACT_COLUMNS)] }),
  },
  {
    id: 'packaging',
    title: '包材下单',
    icon: Briefcase,
    iconClass:
      'bg-[#E5F2F0] text-[#0A5C58] dark:bg-emerald-50 dark:text-emerald-600',
    template: '入库申请单模板.xlsx',
    sheet: () => PACKAGING_TEMPLATE,
  },
  {
    id: 'aftersale',
    title: '售后包材下单',
    icon: Plus,
    iconClass:
      'bg-[#F6F1E8] text-[#8C6B45] dark:bg-orange-50 dark:text-orange-500',
    template: '采购申请单模板.xlsx',
    sheet: () => ({ rows: [Object.values(AFTERSALE_COLUMNS)] }),
  },
] as const;

export default function Home() {
  const sessionId = useKingdeeStore((state) => state.sessionId);
  const { toast } = useToast();
  const [aftersaleOpen, setAftersaleOpen] = useState(false);
  const [packagingOpen, setPackagingOpen] = useState(false);
  const [subcontractOpen, setSubcontractOpen] = useState(false);

  const handleSelect = (item: (typeof orderTypes)[number]) => {
    if (!sessionId) {
      toast({
        title: '请先连接金蝶',
        description: '点击右上角「连接金蝶」完成登录后再下单',
      });
      return;
    }
    if (item.id === 'aftersale') {
      setAftersaleOpen(true);
      return;
    }
    if (item.id === 'subcontract') {
      setSubcontractOpen(true);
      return;
    }
    if (item.id === 'packaging') {
      setPackagingOpen(true);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <div className="grid gap-4 md:grid-cols-3">
        {orderTypes.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              className="buzz-glass relative rounded-xl transition-transform duration-300 hover:scale-[1.03]"
            >
              <button
                type="button"
                aria-label={`下载${item.title}模板`}
                title="下载 Excel 模板"
                className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                onClick={() => downloadWorkbook(item.template, item.sheet())}
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleSelect(item)}
                className="w-full p-5 text-left"
              >
                <div
                  className={cn(
                    'mb-4 flex h-10 w-10 items-center justify-center rounded-lg',
                    item.iconClass,
                  )}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="text-base font-semibold">{item.title}</div>
              </button>
            </div>
          );
        })}
      </div>
      <AftersaleOrderDialog
        open={aftersaleOpen}
        onOpenChange={setAftersaleOpen}
      />
      <PackagingOrderDialog
        open={packagingOpen}
        onOpenChange={setPackagingOpen}
      />
      <SubcontractOrderDialog
        open={subcontractOpen}
        onOpenChange={setSubcontractOpen}
      />
    </div>
  );
}
