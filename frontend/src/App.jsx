/**
 * App. Router + TanStack Query + Auth + i18n wired in `main.jsx`. Role-aware
 * protected shell. Only implemented routes; upcoming modules are disabled in
 * navigation, not faked. Pages are lazy-loaded inside the glass canvas.
 */
import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './auth/AuthProvider.jsx';
import { ProtectedRoute } from './app/ProtectedRoute.jsx';
import { AppLayout } from './app/AppLayout.jsx';
import { Backdrop } from './app/Backdrop.jsx';
import { LoginTransition } from './app/LoginTransition.jsx';
import { PreferencesProvider } from './theme/PreferencesProvider.jsx';
import { LoginPage } from './features/auth/LoginPage.jsx';
import { SignupPage } from './features/auth/SignupPage.jsx';
import { UnauthorizedPage } from './features/auth/UnauthorizedPage.jsx';
import {
  ACTIVITY_ROLES, AI_ROLES, ARTISAN_CREATE_ROLES, ARTISAN_ROLES, ATTENDANCE_ROLES, BATCH_CREATE_ROLES, BATCH_ROLES,
  CUSTOMER_ROLES, DASHBOARD_ROLES, INVENTORY_ROLES, MY_WORK_ROLES, ORDER_CREATE_ROLES, ORDER_ROLES, PROCUREMENT_CREATE_ROLES,
  PROCUREMENT_ROLES, PRODUCT_ROLES, QUALITY_ROLES, REPORT_ROLES, SUPPLIER_ROLES, WAGES_ROLES,
} from './app/access.js';

// Lazy-loaded pages (default exports). Auth pages stay eager for first paint.
const UsersPage = lazy(() => import('./features/auth/UsersPage.jsx'));
const CustomersPage = lazy(() => import('./features/customers/CustomersPage.jsx'));
const CustomerDetailPage = lazy(() => import('./features/customers/CustomerDetailPage.jsx'));
const ProductsPage = lazy(() => import('./features/products/ProductsPage.jsx'));
const SuppliersPage = lazy(() => import('./features/suppliers/SuppliersPage.jsx'));
const MaterialsPage = lazy(() => import('./features/inventory/MaterialsPage.jsx'));
const OrdersPage = lazy(() => import('./features/orders/OrdersPage.jsx'));
const OrderCreatePage = lazy(() => import('./features/orders/OrderCreatePage.jsx'));
const OrderDetailPage = lazy(() => import('./features/orders/OrderDetailPage.jsx'));
// M4
const PurchaseOrdersPage = lazy(() => import('./features/procurement/PurchaseOrdersPage.jsx'));
const PurchaseOrderDetailPage = lazy(() => import('./features/procurement/PurchaseOrderDetailPage.jsx'));
const InventoryOverviewPage = lazy(() => import('./features/inventory/InventoryOverviewPage.jsx'));
// M5
const BatchesPage = lazy(() => import('./features/production/BatchesPage.jsx'));
const BatchDetailPage = lazy(() => import('./features/production/BatchDetailPage.jsx'));
const ArtisansPage = lazy(() => import('./features/artisans/ArtisansPage.jsx'));
const AttendancePage = lazy(() => import('./features/workforce/AttendancePage.jsx'));
const MyWorkPage = lazy(() => import('./features/mywork/MyWorkPage.jsx'));
// M6
const QualityPage = lazy(() => import('./features/quality/QualityPage.jsx'));
const WagesPage = lazy(() => import('./features/wages/WagesPage.jsx'));
const MyWagesPage = lazy(() => import('./features/mywork/MyWagesPage.jsx'));
// M7
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage.jsx'));
const ReportsPage = lazy(() => import('./features/reports/ReportsPage.jsx'));
const AssistantPage = lazy(() => import('./features/ai/AssistantPage.jsx'));
// Glass workspace
const ActivityPage = lazy(() => import('./features/activity/ActivityPage.jsx'));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage.jsx'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status === 401 || status === 403 || status === 422) return false;
        return failureCount < 2;
      },
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: false },
  },
});

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        {/* No launcher page: / and /home land on the Dashboard (route guards unchanged). */}
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="home" element={<Navigate to="/dashboard" replace />} />

        <Route path="customers" element={<ProtectedRoute roles={CUSTOMER_ROLES}><CustomersPage /></ProtectedRoute>} />
        <Route path="customers/:id" element={<ProtectedRoute roles={CUSTOMER_ROLES}><CustomerDetailPage /></ProtectedRoute>} />
        <Route path="products" element={<ProtectedRoute roles={PRODUCT_ROLES}><ProductsPage /></ProtectedRoute>} />
        <Route path="suppliers" element={<ProtectedRoute roles={SUPPLIER_ROLES}><SuppliersPage /></ProtectedRoute>} />
        <Route path="materials" element={<ProtectedRoute roles={INVENTORY_ROLES}><MaterialsPage /></ProtectedRoute>} />

        <Route path="orders" element={<ProtectedRoute roles={ORDER_ROLES}><OrdersPage /></ProtectedRoute>} />
        <Route path="orders/new" element={<ProtectedRoute roles={ORDER_CREATE_ROLES}><OrderCreatePage /></ProtectedRoute>} />
        <Route path="orders/:id" element={<ProtectedRoute roles={ORDER_ROLES}><OrderDetailPage /></ProtectedRoute>} />

        {/* M4: Procurement (Purchase Orders) + Inventory Overview + Ledger */}
        <Route path="purchase-orders" element={<ProtectedRoute roles={PROCUREMENT_ROLES}><PurchaseOrdersPage /></ProtectedRoute>} />
        <Route path="purchase-orders/new" element={<ProtectedRoute roles={PROCUREMENT_CREATE_ROLES}><PurchaseOrdersPage /></ProtectedRoute>} />
        <Route path="purchase-orders/:id" element={<ProtectedRoute roles={PROCUREMENT_ROLES}><PurchaseOrderDetailPage /></ProtectedRoute>} />
        <Route path="inventory" element={<ProtectedRoute roles={INVENTORY_ROLES}><InventoryOverviewPage /></ProtectedRoute>} />

        {/* M5: Production + Workforce */}
        <Route path="batches" element={<ProtectedRoute roles={BATCH_ROLES}><BatchesPage /></ProtectedRoute>} />
        <Route path="batches/new" element={<ProtectedRoute roles={BATCH_CREATE_ROLES}><BatchesPage /></ProtectedRoute>} />
        <Route path="batches/:id" element={<ProtectedRoute roles={BATCH_ROLES}><BatchDetailPage /></ProtectedRoute>} />
        <Route path="artisans" element={<ProtectedRoute roles={ARTISAN_ROLES}><ArtisansPage /></ProtectedRoute>} />
        <Route path="artisans/new" element={<ProtectedRoute roles={ARTISAN_CREATE_ROLES}><ArtisansPage /></ProtectedRoute>} />
        <Route path="attendance" element={<ProtectedRoute roles={ATTENDANCE_ROLES}><AttendancePage /></ProtectedRoute>} />
        <Route path="my-work" element={<ProtectedRoute roles={MY_WORK_ROLES}><MyWorkPage /></ProtectedRoute>} />
        <Route path="my-attendance" element={<ProtectedRoute roles={MY_WORK_ROLES}><MyWorkPage initialTab="attendance" /></ProtectedRoute>} />
        <Route path="my-wages" element={<ProtectedRoute roles={MY_WORK_ROLES}><MyWagesPage /></ProtectedRoute>} />

        {/* M6: Quality, Wages, Payments */}
        <Route path="quality" element={<ProtectedRoute roles={QUALITY_ROLES}><QualityPage /></ProtectedRoute>} />
        <Route path="wages" element={<ProtectedRoute roles={WAGES_ROLES}><WagesPage /></ProtectedRoute>} />

        {/* M7: Dashboard, Reports, Assistant */}
        <Route path="dashboard" element={<ProtectedRoute roles={DASHBOARD_ROLES}><DashboardPage /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute roles={REPORT_ROLES}><ReportsPage /></ProtectedRoute>} />
        <Route path="ai" element={<ProtectedRoute roles={AI_ROLES}><AssistantPage /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute roles={['ADMIN']}><UsersPage /></ProtectedRoute>} />

        {/* Glass workspace: audit activity feed + client-side preferences */}
        <Route path="activity" element={<ProtectedRoute roles={ACTIVITY_ROLES}><ActivityPage /></ProtectedRoute>} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PreferencesProvider>
        <Backdrop />
        <div className="relative z-[1]">
          <BrowserRouter>
            <AuthProvider>
              <AppRoutes />
              <LoginTransition />
            </AuthProvider>
          </BrowserRouter>
        </div>
      </PreferencesProvider>
    </QueryClientProvider>
  );
}

export default App;