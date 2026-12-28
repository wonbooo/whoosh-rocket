import { lazy } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import { Page } from '@/features/office/Common';
import { useOffice } from '@/features/office/book';
import {
  catalog,
  defaultSettings,
  insightId,
  insightTitle,
} from '@/features/insights/registry';
import { family, operationId } from '@/features/operations/catalog';
const CompatibilityPage = lazy(
  () => import('@/features/office/CompatibilityPage'),
);
const RecoveryPage = lazy(() => import('@/features/orders/RecoveryPage'));
const Downloads = lazy(() => import('@/features/office/Downloads'));
const Supply = lazy(() => import('@/features/supply/SupplyPage'));
const AccuracyPage = lazy(() => import('@/features/management/AccuracyPage'));
const MatchingPage = lazy(() => import('@/features/management/MatchingPage'));
const CasesPage = lazy(() => import('@/features/management/CasesPage'));
const VendorsPage = lazy(() => import('@/features/management/VendorsPage'));
const CostPage = lazy(() => import('@/features/management/CostPage'));
const TeamPage = lazy(() => import('@/features/management/TeamPage'));
const Business = lazy(() => import('@/features/scenarios/BusinessPage'));
const ScenarioCatalog = lazy(
  () => import('@/features/scenarios/ScenarioCatalog'),
);
const Operations = lazy(() => import('@/features/operations/OperationsPage'));
const Guide = lazy(() => import('@/features/guide/GuidePage'));
const Studio = lazy(() => import('@/features/analysis/ChartStudio'));
const Settings = lazy(() => import('@/features/office/SettingsPage'));
const Maturities = lazy(() => import('@/features/insights/MaturitiesPage'));
const Review = lazy(() => import('@/features/insights/ReviewPage'));
const Reports = lazy(() => import('@/features/office/ReportPage'));
const Ask = lazy(() => import('@/features/office/AskPage'));
const Appearance = lazy(() => import('@/theme/AppearancePage'));
const Screen = lazy(() => import('@/features/office/ScreenPage'));
const Pivot = lazy(() => import('@/features/office/PivotPage'));
const Find = lazy(() =>
  import('@/features/office/TracePage').then((m) => ({ default: m.FindPage })),
);
const Trace = lazy(() => import('@/features/office/TracePage'));
const Portrait = lazy(() => import('@/features/office/PortraitPage'));
const Quotes = lazy(() => import('@/features/office/QuotePage'));
const ExcelTools = lazy(() => import('@/features/office/ExcelTools'));
const Alerts = lazy(() => import('@/features/office/Alerts'));
const Calendar = lazy(() =>
  import('@/features/office/Alerts').then((m) => ({ default: m.CalendarPage })),
);
const Follow = lazy(() => import('@/features/office/FollowPage'));
const Insight = lazy(() =>
  import('@/features/insights/InsightBoard').then((m) => ({
    default: m.InsightBoard,
  })),
);
const Templates = lazy(() =>
  import('@/features/analysis/AnalysisPage').then((m) => ({
    default: m.AnalysisPage,
  })),
);
export default function Office() {
  const { tool, id } = useParams(),
    loc = useLocation();
  const scope = useKingdeeStore(connectionKey);
  const op = operationId(tool ?? '');
  // Only contiguous views of the same dataset share a snapshot. Changing the
  // account, organization, generation or module unmounts the whole session.
  if (op)
    return (
      <Operations
        key={scope + (op === 'procurement' ? loc.key : family(op))}
        op={op}
      />
    );
  return (
    <div key={scope + tool + id + loc.key}>
      <Module tool={tool ?? ''} id={id} />
    </div>
  );
}
function Module({ tool, id }: { tool: string; id?: string }) {
  const sub = insightId(id ?? '');
  const ready = useOffice((s) => s.ready),
    prefs = useOffice((s) => s.book.prefs);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (tool === 'insight' && sub) {
    const options = defaultSettings(sub);
    if (params.get('overdue') === '1' && catalog[sub].cadence === 'future')
      options.basis = 'overdue';
    const due = params.get('due');
    if (
      due &&
      /^\d{4}-\d\d-\d\d$/.test(due) &&
      catalog[sub].cadence === 'future'
    )
      Object.assign(options, { period: 'custom', start: due, end: due });
    if (params.has('alerts')) {
      if (sub === 'prices') options.threshold = prefs.price;
      if (sub === 'quality') options.threshold = prefs.quality;
      if (sub === 'returns') options.threshold = prefs.repeats;
      if (sub === 'spend') options.threshold = prefs.concentration;
    }
    return (
      <Page
        title={insightTitle(options)}
        sub={catalog[sub].source}
        action={
          <div className="wo-row">
            {(sub === 'receivable' || sub === 'payable') && (
              <Link to="/work/maturities" className="wo-btn">
                收付对照
              </Link>
            )}
            {sub === 'stock' && (
              <Link className="wo-btn" to="/work/availability">
                可用量分析
              </Link>
            )}
            {sub === 'prices' && (
              <Link className="wo-btn" to="/work/deviations">
                价格异常
              </Link>
            )}
            {['quality', 'returns', 'arrivals'].includes(sub) && (
              <Link className="wo-btn" to="/work/supplierRisk">
                供应商异常
              </Link>
            )}
            <Link to="/work/templates" className="wo-btn">
              模板中心
            </Link>
          </div>
        }
      >
        {ready && <Insight initial={options} />}
      </Page>
    );
  }
  if (tool === 'accuracy') return <AccuracyPage />;
  if (tool === 'matching') return <MatchingPage />;
  if (tool === 'cases') return <CasesPage />;
  if (tool === 'vendors') return <VendorsPage />;
  if (tool === 'compatibility') return <CompatibilityPage />;
  if (tool === 'recovery') return <RecoveryPage />;
  if (tool === 'downloads') return <Downloads />;
  if (tool === 'supply') return <Supply id={id} />;
  if (tool === 'cost') return <CostPage />;
  if (tool === 'team') return <TeamPage />;
  if (tool === 'business') return <Business id={id} />;
  if (tool === 'scenes') return <ScenarioCatalog />;
  if (tool === 'guide') return <Guide />;
  if (tool === 'charts') return <Studio />;
  if (tool === 'templates') return <Templates templatesFirst />;
  if (tool === 'follow' || tool === 'todos')
    return <Follow todo={tool === 'todos'} />;
  if (tool === 'trace') return <Trace id={id} />;
  if (tool === 'settings') return <Settings />;
  if (tool === 'maturities') return <Maturities />;
  if (tool === 'review') return <Review />;
  if (tool === 'reports') return <Reports />;
  if (tool === 'ask') return <Ask />;
  if (tool === 'appearance') return <Appearance />;
  if (tool === 'screen') return <Screen />;
  if (tool === 'pivot')
    return (
      <Pivot scene={params.get('scene')} requested={location.state?.scenario} />
    );
  if (tool === 'find') return <Find />;
  if (['price', 'supplier', 'material'].includes(tool))
    return <Portrait tool={tool} />;
  if (tool === 'quotes') return <Quotes />;
  if (tool === 'calendar') return <Calendar />;
  if (tool === 'alerts') return <Alerts />;
  if (['excel', 'reconcile', 'text'].includes(tool))
    return <ExcelTools tool={tool} />;
  return (
    <Page title="没有找到这个功能">
      <Link className="wo-btn" to="/">
        返回工作台
      </Link>
    </Page>
  );
}
