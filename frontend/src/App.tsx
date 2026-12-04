import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { toast } from 'sonner';
import { NotificationModal } from './components/ui/NotificationModal';
import { AppLayout } from './components/layout/AppLayout';
import { SalesPage } from './pages/sales/SalesPage';
import { InvoicesPage } from './pages/invoices/InvoicesPage';
import { InvoiceCreatePage } from './pages/invoices/InvoiceCreatePage';
import { PaymentsPage } from './pages/payments/PaymentsPage';
import { CustomersPage } from './pages/customers/CustomersPage';
import { CustomerDetailPage } from './pages/customers/CustomerDetailPage';
import { CustomerListPage } from './pages/customers/CustomerListPage';
import { ProductsPage } from './pages/products/ProductsPage';
import { InventoryPage } from './pages/inventory/InventoryPage';
import { CategoriesPage } from './pages/categories/CategoriesPage';
import { SettingsPage } from './pages/settings/SettingsPage';
import { AdminPage } from './pages/admin/AdminPage';
import { BackupPage } from './pages/backup/BackupPage';
import { DataTransferPage } from './pages/data-transfer/DataTransferPage';
import { SubscriptionPage } from './pages/subscription/SubscriptionPage';
import { ReportsLayout } from './pages/reports/ReportsLayout';
import { SalesReport } from './pages/reports/SalesReport';
import { ProfitReport } from './pages/reports/ProfitReport';
import { ProductsReport } from './pages/reports/ProductsReport';
import { CategoriesReport } from './pages/reports/CategoriesReport';
import { CustomerReport } from './pages/reports/CustomerReport';
import { ReceivablesReport } from './pages/reports/ReceivablesReport';
import { PaymentReport } from './pages/reports/PaymentReport';
import { InventoryReport } from './pages/reports/InventoryReport';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { useAuthStore } from './store/auth.store';
import { useThemeStore } from './store/theme.store';
import { isDesktop } from './utils/platform';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const ProtectedRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
};

/**
 * AdminOnlyRoute — blocks access to admin routes in the desktop app.
 * Admin panel is a web-only feature; desktop users are redirected to /sales.
 */
const AdminOnlyRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const isAdmin = useAuthStore((s) => s.isAdmin);
  if (!isAdmin()) return <Navigate to="/sales" replace />;
  if (isDesktop()) {
    toast.warning('Admin Panel is only available via the web application.');
    return <Navigate to="/sales" replace />;
  }
  return children;
};

export const App: React.FC = () => {
  const theme = useThemeStore((s) => s.theme);

  return (
    <QueryClientProvider client={queryClient}>
      <NotificationModal />
      <Toaster
        richColors
        position="top-center"
        theme={theme}
        closeButton
        offset={16}
        gap={8}
        toastOptions={{
          duration: 3500,
          style: {
            borderRadius: '12px',
            border: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 16px 32px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.04)',
            fontSize: '0.84rem',
            fontWeight: 600,
            padding: '0.75rem 1rem',
            backdropFilter: 'blur(12px)',
          },
        }}
      />
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/login"           element={<LoginPage />} />
          <Route path="/register"        element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />

          {/* Protected */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            {/* Default → Sales (invoice list) */}
            <Route index element={<Navigate to="/sales" replace />} />

            <Route path="sales"           element={<SalesPage />} />
            <Route path="invoices"        element={<InvoicesPage />} />
            <Route path="invoices/new"    element={<InvoiceCreatePage />} />
            <Route path="payments"        element={<PaymentsPage />} />
            <Route path="customers"       element={<CustomersPage />} />
            <Route path="customers/list"  element={<CustomerListPage />} />
            <Route path="customers/:id"   element={<CustomerDetailPage />} />
            <Route path="products"        element={<ProductsPage />} />
            <Route path="categories"      element={<CategoriesPage />} />
            <Route path="inventory"       element={<InventoryPage />} />
            <Route path="dashboard"       element={<Navigate to="/sales" replace />} />

            {/* Reports */}
            <Route path="reports" element={<ReportsLayout />}>
              <Route index                element={<Navigate to="sales" replace />} />
              <Route path="sales"         element={<SalesReport />} />
              <Route path="profit"        element={<ProfitReport />} />
              <Route path="products"      element={<ProductsReport />} />
              <Route path="categories"    element={<CategoriesReport />} />
              <Route path="customers"     element={<CustomerReport />} />
              <Route path="receivables"   element={<ReceivablesReport />} />
              <Route path="payments"      element={<PaymentReport />} />
              <Route path="inventory"     element={<InventoryReport />} />
            </Route>

            <Route path="settings" element={<SettingsPage />} />
            <Route path="data-transfer" element={<DataTransferPage />} />
            <Route path="subscription" element={<SubscriptionPage />} />
            <Route
              path="admin"
              element={
                <AdminOnlyRoute>
                  <AdminPage />
                </AdminOnlyRoute>
              }
            />
            <Route path="backup"   element={<BackupPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/sales" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
