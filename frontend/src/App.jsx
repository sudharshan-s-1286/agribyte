/**
 * App. Router + TanStack Query + Auth + i18n wired in `main.jsx`. Role-aware
 * protected shell. Only implemented routes; upcoming modules are disabled in
 * navigation, not faked. No business dashboard.
 */
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './auth/AuthProvider.jsx';
import { ProtectedRoute } from './app/ProtectedRoute.jsx';
import { AppLayout } from './app/AppLayout.jsx';
import { LoginPage } from './features/auth/LoginPage.jsx';
import { SignupPage } from './features/auth/SignupPage.jsx';
import { UsersPage } from './features/auth/UsersPage.jsx';
import { UnauthorizedPage } from './features/auth/UnauthorizedPage.jsx';
import { RoleWelcome } from './features/auth/RoleWelcome.jsx';
import { CustomersPage } from './features/customers/CustomersPage.jsx';
import { CustomerDetailPage } from './features/customers/CustomerDetailPage.jsx';
import { ProductsPage } from './features/products/ProductsPage.jsx';
import { SuppliersPage } from './features/suppliers/SuppliersPage.jsx';
import { MaterialsPage } from './features/inventory/MaterialsPage.jsx';
import { OrdersPage } from './features/orders/OrdersPage.jsx';
import { OrderCreatePage } from './features/orders/OrderCreatePage.jsx';
import { OrderDetailPage } from './features/orders/OrderDetailPage.jsx';
// M4
import { PurchaseOrdersPage } from './features/procurement/PurchaseOrdersPage.jsx';
import { PurchaseOrderDetailPage } from './features/procurement/PurchaseOrderDetailPage.jsx';
import { InventoryOverviewPage } from './features/inventory/InventoryOverviewPage.jsx';
// M5
import { BatchesPage } from './features/production/BatchesPage.jsx';
import { BatchDetailPage } from './features/production/BatchDetailPage.jsx';
import { ArtisansPage } from './features/artisans/ArtisansPage.jsx';
import { AttendancePage } from './features/workforce/AttendancePage.jsx';
import { MyWorkPage } from './features/mywork/MyWorkPage.jsx';
// M6
import { QualityPage } from './features/quality/QualityPage.jsx';
import { WagesPage } from './features/wages/WagesPage.jsx';
import { MyWagesPage } from './features/mywork/MyWagesPage.jsx';
// M7
import { DashboardPage } from './features/dashboard/DashboardPage.jsx';
import { ReportsPage } from './features/reports/ReportsPage.jsx';
import { AssistantPage } from './features/ai/AssistantPage.jsx';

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

const CUSTOMER_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
const PRODUCT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
const SUPPLIER_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'];
const INVENTORY_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'ACCOUNTANT'];
const ORDER_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
const ORDER_CREATE_ROLES = ['ADMIN', 'MANAGER'];
const PROCUREMENT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'];
const PROCUREMENT_CREATE_ROLES = ['ADMIN', 'MANAGER'];
const BATCH_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT', 'ARTISAN'];
const BATCH_CREATE_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR'];
const ARTISAN_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
const ARTISAN_CREATE_ROLES = ['ADMIN', 'MANAGER'];
const ATTENDANCE_ROLES = ['SUPERVISOR'];
const MY_WORK_ROLES = ['ARTISAN'];
const QUALITY_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
const WAGES_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
const DASHBOARD_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT', 'ARTISAN'];
const REPORT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
const AI_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];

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
        <Route index element={<RoleWelcome />} />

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
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;