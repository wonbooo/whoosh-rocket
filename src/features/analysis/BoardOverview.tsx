import { Link, useInRouterContext } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import { sceneById } from '../scenarios/registry';
import { TemplateCenter } from '../insights/TemplateCenter';
import { Precheck } from '../insights/MappingPanel';
import { editOffice, toggle, useOffice, touch } from '../office/book';
import { Star, Download, Layers, Plus, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/shared/SelectMenu';
import type { BoardTheme } from '@/features/analysis/themes';
import { MAX_BOARD_BYTES } from '@/features/analysis/normalize';
import type { Dashboard } from '@/features/analysis/types';
import { panelStyle, suggestColors, duplicateName } from './boardPresentation';

function readFileText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

const ScenarioCheck = lazy(() =>
  import('../scenarios/ScenarioPreview').then((m) => ({
    default: m.ScenarioCheck,
  })),
);
export function Overview({
  templatesFirst,
  dashboards,
  theme,
  templates,
  onHideTemplate,
  onRestoreTemplates,
  onOpenDashboard,
  onDeleteDashboard,
  onExportDashboard,
  onImportBoard,
  onCreateDashboard,
  onApplyTemplate,
}: {
  templatesFirst?: boolean;
  dashboards: Dashboard[];
  theme: BoardTheme;
  templates: { id: string; name: string; description?: string }[];
  onRestoreTemplates?: () => void;
  onHideTemplate: (id: string) => void;
  onOpenDashboard: (id: string) => void;
  onDeleteDashboard: (id: string) => void;
  onExportDashboard: (dashboard: Dashboard) => void;
  onImportBoard: (text: string) => void;
  onCreateDashboard: () => void;
  onApplyTemplate: (templateId: string, dashboardName: string) => void;
}) {
  const { favorites, recent, labTemplates } = useOffice((s) => s.book);
  const [list, filterList] = useState('全部');
  const boards =
    list === '收藏'
      ? dashboards.filter((d) => favorites.includes(d.id))
      : list === '最近'
        ? recent.flatMap((id) => dashboards.filter((d) => d.id === id))
        : dashboards;
  const builtins = templates.filter((t) => t.description);
  const muted = { color: theme.textMuted };
  const [pendingTemplate, setPendingTemplate] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'template'; id: string; name: string }
    | { kind: 'dashboard'; id: string; name: string }
    | null
  >(null);
  const hiding =
    pendingDelete?.kind === 'template' &&
    builtins.some((t) => t.id === pendingDelete.id);
  const startTemplate = (template: { id: string; name: string }) => {
    setPendingTemplate(template);
    setBoardName(template.name);
  };
  const [boardName, setBoardName] = useState('');
  const importInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState('');
  const importId = useRef(0);
  useEffect(
    () => () => {
      importId.current++;
    },
    [],
  );
  const boardNameTaken = duplicateName(
    boardName,
    dashboards.map((item) => item.name),
  );
  const boardNameMessage = !boardName.trim()
    ? '请填写看板名称'
    : boardNameTaken
      ? '看板名称已存在'
      : '';
  const inRouter = useInRouterContext();
  return (
    <div data-help-screen="board-list">
      <section
        className="flex flex-col rounded-xl border p-5"
        style={panelStyle(theme)}
      >
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">
              {templatesFirst ? '模板中心' : '自定义数据分析'}
            </h1>
            <p className="mt-1 text-sm" style={muted}>
              新建空白看板，自选销售、采购、库存等表单，制作图表或明细表。
            </p>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {inRouter && (
              <>
                {!!labTemplates?.length && (
                  <Link className="wo-btn" to="/work/charts?mode=scene">
                    个人业务图表 · {labTemplates.length}
                  </Link>
                )}
                <Link className="wo-btn" to="/work/charts">
                  试用图表库
                </Link>
              </>
            )}
            <Button type="button" size="sm" onClick={onCreateDashboard}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              新建看板
            </Button>
            <SelectMenu
              aria-label="从模板创建"
              className="w-56 max-w-full"
              value=""
              placeholder="从模板创建"
              colors={suggestColors(theme)}
              options={templates.map((template) => ({
                value: template.id,
                label: template.name,
              }))}
              onChange={(value) => {
                const template = templates.find((item) => item.id === value);
                if (!template) {
                  return;
                }
                startTemplate(template);
              }}
              removeLabel={({ value, label }) =>
                (builtins.some((t) => t.id === value) ? '隐藏 ' : '删除 ') +
                label
              }
              onRemove={(id) => {
                const template = templates.find((item) => item.id === id);
                if (!template) {
                  return;
                }
                setPendingDelete({
                  kind: 'template',
                  id: template.id,
                  name: template.name,
                });
              }}
            />
            <button
              type="button"
              aria-label="导入看板"
              title="导入看板"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border"
              style={{ borderColor: theme.border, color: theme.text }}
              onClick={() => importInput.current?.click()}
            >
              <Upload className="h-4 w-4" />
            </button>
            {fileError ? <span role="alert">{fileError}</span> : null}
            <input
              ref={importInput}
              type="file"
              accept="application/json,.json"
              aria-label="选择看板文件"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) {
                  return;
                }
                const token = ++importId.current;
                setFileError('');
                if (file.size > MAX_BOARD_BYTES) {
                  setFileError('看板文件不能超过 2 MB');
                  return;
                }
                void readFileText(file)
                  .then((text) => {
                    if (importId.current === token) onImportBoard(text);
                  })
                  .catch(() => {
                    if (importId.current === token)
                      setFileError('看板文件读取失败');
                  });
              }}
            />
          </div>
        </header>
        <section
          className={templatesFirst ? 'order-last wo-hr' : undefined}
          aria-label="我的看板"
        >
          <h2 className="mb-2 text-sm font-medium">我的看板</h2>
          {!!dashboards.length && (
            <div className="wo-row my-3">
              {['全部', '最近', '收藏'].map((v) => (
                <button
                  key={v}
                  className="wo-btn sm"
                  aria-pressed={v === list}
                  onClick={() => filterList(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {dashboards.length === 0 ? (
            <div className="space-y-2 text-sm" style={muted}>
              <p>还没有看板。点击「新建看板」开始自定义，也可以从模板创建。</p>
              <details className="text-xs leading-5">
                <summary className="w-fit cursor-pointer">
                  找不到以前的看板？
                </summary>
                <p>
                  请在原设备上使用相同的服务器、账套、组织和账号登录。离线时只显示临时配置。
                </p>
                <p>
                  如果旧版没有区分账号，请在新建看板前查看「本机诊断 →
                  迁移旧版数据」。当前账号已有看板配置时，系统会停止迁移。
                </p>
              </details>
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {boards.map((dashboard) => (
                <li
                  key={dashboard.id}
                  className="flex items-center rounded-lg border"
                  style={{ borderColor: theme.border }}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 px-3 py-2 text-left"
                    onMouseEnter={(event) => {
                      event.currentTarget.style.background = theme.panelAlt;
                    }}
                    onMouseLeave={(event) => {
                      event.currentTarget.style.background = 'transparent';
                    }}
                    onClick={() => {
                      touch(dashboard.id);
                      onOpenDashboard(dashboard.id);
                    }}
                  >
                    <div className="text-sm font-medium">{dashboard.name}</div>
                    <div className="text-xs" style={muted}>
                      {dashboard.scenario
                        ? '业务场景'
                        : dashboard.insight
                          ? '业务分析'
                          : dashboard.pivot
                            ? '数据透视表'
                            : ''}
                      {(dashboard.scenario ||
                        dashboard.insight ||
                        dashboard.pivot) &&
                      dashboard.widgets.length > 0
                        ? ' · '
                        : ''}
                      {dashboard.widgets.length ||
                      (!dashboard.scenario &&
                        !dashboard.insight &&
                        !dashboard.pivot)
                        ? dashboard.widgets.length + ' 个图表'
                        : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={'收藏 ' + dashboard.name}
                    className="wo-btn link sm"
                    aria-pressed={favorites.includes(dashboard.id)}
                    onClick={() =>
                      editOffice((b) => {
                        b.favorites = toggle(b.favorites, dashboard.id);
                      })
                    }
                  >
                    <Star
                      size={14}
                      fill={
                        favorites.includes(dashboard.id)
                          ? 'currentColor'
                          : 'none'
                      }
                    />
                  </button>
                  <button
                    type="button"
                    aria-label={`导出 ${dashboard.name}`}
                    title="导出看板配置"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                    style={{ color: theme.textMuted }}
                    onMouseEnter={(event) => {
                      event.currentTarget.style.background = theme.panelAlt;
                      event.currentTarget.style.color = theme.text;
                    }}
                    onMouseLeave={(event) => {
                      event.currentTarget.style.background = 'transparent';
                      event.currentTarget.style.color = theme.textMuted;
                    }}
                    onClick={() => onExportDashboard(dashboard)}
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`删除 ${dashboard.name}`}
                    title="删除看板"
                    className="mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                    style={{ color: theme.textMuted }}
                    onMouseEnter={(event) => {
                      event.currentTarget.style.background = theme.panelAlt;
                      event.currentTarget.style.color = theme.text;
                    }}
                    onMouseLeave={(event) => {
                      event.currentTarget.style.background = 'transparent';
                      event.currentTarget.style.color = theme.textMuted;
                    }}
                    onClick={() =>
                      setPendingDelete({
                        kind: 'dashboard',
                        id: dashboard.id,
                        name: dashboard.name,
                      })
                    }
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {builtins.length || onRestoreTemplates ? (
          <section
            className="mt-5 border-t pt-5"
            style={{ borderColor: theme.border }}
            aria-label="系统内置模板"
          >
            <div className="mb-2 flex items-center gap-2 text-sm">
              <Layers className="h-3.5 w-3.5" />
              <h2 className="font-medium">系统内置模板</h2>
              {onRestoreTemplates && (
                <button
                  type="button"
                  onClick={onRestoreTemplates}
                  className="ml-auto text-xs underline underline-offset-4"
                >
                  恢复内置模板
                </button>
              )}
            </div>
            <TemplateCenter items={builtins} start={startTemplate} />
          </section>
        ) : null}
      </section>
      <Dialog
        open={pendingTemplate !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingTemplate(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>从模板创建</DialogTitle>
            <DialogDescription>
              为「{pendingTemplate?.name ?? ''}」填写一个看板名称
            </DialogDescription>
          </DialogHeader>
          {pendingTemplate &&
            (sceneById(pendingTemplate.id) ? (
              <Suspense fallback={null}>
                <ScenarioCheck
                  key={pendingTemplate.id}
                  id={pendingTemplate.id}
                />
              </Suspense>
            ) : (
              <Precheck id={pendingTemplate.id} />
            ))}
          <label className="flex flex-col gap-1.5 text-sm">
            看板名称
            <Input
              aria-label="看板名称"
              maxLength={150}
              value={boardName}
              onChange={(event) => setBoardName(event.target.value)}
            />
            {boardNameMessage ? (
              <span className="text-xs text-red-500">{boardNameMessage}</span>
            ) : null}
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPendingTemplate(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={boardNameMessage.length > 0}
              onClick={() => {
                if (!pendingTemplate || boardNameMessage) {
                  return;
                }
                onApplyTemplate(pendingTemplate.id, boardName.trim());
                setPendingTemplate(null);
              }}
            >
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {hiding
                ? '隐藏系统模板'
                : pendingDelete?.kind === 'template'
                  ? '删除模板'
                  : '删除看板'}
            </DialogTitle>
            <DialogDescription>
              {hiding
                ? `确定隐藏「${pendingDelete.name}」？可以随时恢复，已有看板不受影响。`
                : pendingDelete?.kind === 'template'
                  ? `确定删除模板「${pendingDelete.name}」？模板里的数据集也会删除。`
                  : `确定删除看板「${pendingDelete?.name ?? ''}」？这块看板里的数据集也会删除。`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPendingDelete(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!pendingDelete) {
                  return;
                }
                if (pendingDelete.kind === 'template') {
                  onHideTemplate(pendingDelete.id);
                } else {
                  onDeleteDashboard(pendingDelete.id);
                }
                setPendingDelete(null);
              }}
            >
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
