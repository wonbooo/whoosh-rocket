import { lazy } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { LoadFailure } from '@/components/shared/LoadFailure';
import { AppLayout } from '@/components/shared/AppLayout';

const Office = lazy(() => import('@/pages/Office'));
const Diagnostics = lazy(() => import('@/pages/Diagnostics'));
const Home = lazy(() => import('@/pages/Home'));
const AfterSales = lazy(() => import('@/pages/AfterSales'));
const Orders = lazy(() => import('@/pages/Orders'));
const Batches = lazy(() => import('@/pages/Batches'));
const AnalysisHub = lazy(() => import('@/pages/AnalysisHub'));
const Analysis = lazy(() =>
  import('@/features/analysis/AnalysisPage').then((module) => ({
    default: module.BoardRoute,
  })),
);
const SupplierEvaluation = lazy(() =>
  import('@/features/supplier/SupplierEvaluationPage').then((module) => ({
    default: module.SupplierRoute,
  })),
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <LoadFailure />,
    children: [
      {
        errorElement: <LoadFailure />,
        children: [
          { index: true, element: <Home /> },
          { path: 'work/:tool/:id?', element: <Office /> },
          { path: 'aftersale', element: <AfterSales /> },
          { path: 'diagnostics', element: <Diagnostics /> },
          { path: 'orders', element: <Orders /> },
          { path: 'batches/:id?', element: <Batches /> },
          { path: 'analysis', element: <AnalysisHub /> },
          { path: 'analysis/board', element: <Analysis /> },
          { path: 'analysis/supplier', element: <SupplierEvaluation /> },
          {
            path: 'supplier',
            element: <Navigate to="/analysis/supplier" replace />,
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);
