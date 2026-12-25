import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SuggestInput } from '@/components/shared/SuggestInput';
import { panelStyle, suggestColors } from './boardPresentation';
import { clauseAfterField, fieldOptions } from './filterOperators';
import {
  ClauseValueControl,
  ClauseOperator,
  FilterRows,
  FieldInput,
} from './FilterRows';
import type { BoardTheme } from './themes';
import type { FieldCatalog } from './catalog';
import type { Dataset, SeriesCase } from './types';
import { fieldNeeds, type Presentation } from './presentation';

export function AdvancedFields({
  draft,
  mode,
  theme,
  catalog,
  update,
  open,
  onOpenChange,
}: {
  draft: Dataset;
  mode: Presentation;
  theme: BoardTheme;
  catalog: FieldCatalog | null;
  update: (patch: Partial<Dataset>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const needs = fieldNeeds(mode, draft.chartType);
  const muted = { color: theme.textMuted };
  const updateCase = (index: number, patch: Partial<SeriesCase>) =>
    update({
      seriesCases: draft.seriesCases.map((item, current) =>
        current === index ? { ...item, ...patch } : item,
      ),
    });
  const hasLegend = needs.series && !needs.seriesRequired;
  const count =
    draft.filters.length +
    draft.seriesCases.length +
    (hasLegend && draft.series ? 1 : 0);
  return (
    <details
      className="min-w-0 rounded-xl border px-4 py-3 text-sm"
      style={panelStyle(theme)}
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">
        更多设置
        <span className="ml-2 text-xs font-normal" style={muted}>
          {hasLegend ? '图例、条件拆分和筛选' : '筛选条件'}
          {count ? ` · 已设置 ${count} 项` : ' · 可选'}
        </span>
      </summary>
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4">
        {hasLegend ? (
          <div className="grid min-w-0 items-center gap-2 md:grid-cols-2">
            <FieldInput
              label="图例（可选）"
              field={draft.series ?? { field: '', display: 'name' }}
              catalog={catalog}
              theme={theme}
              onChange={(series) =>
                update({ series: series.field.trim() ? series : null })
              }
            />
            <p className="text-xs leading-5" style={muted}>
              {draft.seriesCases.length
                ? '已按条件拆分，移除拆分条件后才按图例字段分组。'
                : '同一分类里还想分颜色对比时再选。例如按月份比较各供应商的采购金额，图例就选供应商。'}
            </p>
          </div>
        ) : null}
        {needs.seriesCases ? (
          <div className="min-w-0">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm" style={muted}>
                条件拆分（可选，按条件给行归类）
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  update({
                    seriesCases: [
                      ...draft.seriesCases,
                      { label: '', field: '', operator: 'eq', value: '' },
                    ],
                  })
                }
              >
                添加条件
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              {draft.seriesCases.map((item, index) => (
                <div key={index} className="flex flex-wrap items-center gap-2">
                  <Input
                    className="w-28 shrink-0"
                    placeholder="系列名"
                    value={item.label}
                    onChange={(event) =>
                      updateCase(index, { label: event.target.value })
                    }
                  />
                  <div className="min-w-[min(100%,10rem)] flex-1">
                    <SuggestInput
                      value={item.field}
                      placeholder="字段"
                      options={fieldOptions(catalog)}
                      colors={suggestColors(theme)}
                      onChange={(field) =>
                        updateCase(
                          index,
                          clauseAfterField(item, field, catalog),
                        )
                      }
                    />
                  </div>
                  <ClauseOperator
                    clause={item}
                    catalog={catalog}
                    theme={theme}
                    onChange={(patch) => updateCase(index, patch)}
                  />
                  <ClauseValueControl
                    clause={item}
                    catalog={catalog}
                    theme={theme}
                    onChange={(patch) => updateCase(index, patch)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      update({
                        seriesCases: draft.seriesCases.filter(
                          (_, current) => current !== index,
                        ),
                      })
                    }
                  >
                    移除
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="min-w-0">
          <FilterRows
            filters={draft.filters}
            catalog={catalog}
            theme={theme}
            onChange={(filters) => update({ filters })}
          />
        </div>
      </div>
    </details>
  );
}
