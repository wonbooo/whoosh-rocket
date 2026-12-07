import { lazy } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '@/components/shared/AppLayout';

const Home = lazy(() => import('@/pages/Home'));
const AnalysisHub = lazy(() => import('@/pages/AnalysisHub'));
const Analysis = lazy(() =>
  import('@/features/analysis/AnalysisPage').then((module) => ({
    default: module.AnalysisPage,
  })),
);
const SupplierEvaluation = lazy(() =>
  import('@/features/supplier/SupplierEvaluationPage').then((module) => ({
    default: module.SupplierEvaluationPage,
  })),
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Home /> },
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
]);
