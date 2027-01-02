import { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { WebsiteLockedScreen } from './components/WebsiteLockedScreen';
import { IntroSplashOverlay } from './components/IntroSplashOverlay';
import { MorphingInfinity } from '@/components/loading-ui/morphing-infinity';
import { ErpLayout } from './layouts/ErpLayout';
import { getLockoutState, LOCKOUT_EVENT } from './utils/authLockout';

const lazyPage = (importer, exportName) =>
  lazy(() => importer().then((m) => ({ default: m[exportName] })));

const StorefrontShell = lazyPage(() => import('./modules/storefront/StorefrontShell'), 'StorefrontShell');
const StorefrontPage = lazyPage(() => import('./modules/storefront/StorefrontPage'), 'StorefrontPage');
const StorefrontProductPage = lazyPage(() => import('./modules/storefront/StorefrontProductPage'), 'StorefrontProductPage');
const TerminalKioskPage = lazyPage(() => import('./modules/storefront/TerminalKioskPage'), 'TerminalKioskPage');
const DashboardPage = lazyPage(() => import('./modules/dashboard/DashboardPage'), 'DashboardPage');
const AnalyticsPage = lazyPage(() => import('./modules/dashboard/AnalyticsPage'), 'AnalyticsPage');
const PosPage = lazyPage(() => import('./modules/billing/PosPage'), 'PosPage');
const BillingPage = lazyPage(() => import('./modules/billing/BillingPage'), 'BillingPage');
const RetailSalesEntry = lazyPage(() => import('./modules/billing/RetailSalesEntry'), 'RetailSalesEntry');
const QuotationsPage = lazyPage(() => import('./modules/billing/QuotationsPage'), 'QuotationsPage');
const OnlineOrdersPage = lazyPage(() => import('./modules/billing/OnlineOrdersPage'), 'OnlineOrdersPage');
const SalesPage = lazyPage(() => import('./modules/billing/SalesPage'), 'SalesPage');
const StockInventoryPage = lazyPage(() => import('./modules/inventory/StockInventoryPage'), 'StockInventoryPage');
const ProductDetailPage = lazyPage(() => import('./modules/inventory/ProductDetailPage'), 'ProductDetailPage');
const SuppliersPage = lazyPage(() => import('./modules/suppliers/SuppliersPage'), 'SuppliersPage');
const PurchasesPage = lazyPage(() => import('./modules/suppliers/PurchasesPage'), 'PurchasesPage');
const CustomersPage = lazyPage(() => import('./modules/customers/CustomersPage'), 'CustomersPage');
const LoyaltyPage = lazyPage(() => import('./modules/customers/LoyaltyPage'), 'LoyaltyPage');
const CreditPage = lazyPage(() => import('./modules/customers/CreditPage'), 'CreditPage');
const EmployeesPage = lazyPage(() => import('./modules/admin/EmployeesPage'), 'EmployeesPage');
const ExpensesPage = lazyPage(() => import('./modules/expenses/ExpensesPage'), 'ExpensesPage');
const SettingsPage = lazyPage(() => import('./modules/admin/SettingsPage'), 'SettingsPage');
const NotificationsPage = lazyPage(() => import('./modules/notifications/NotificationsPage'), 'NotificationsPage');
const NotesPage = lazyPage(() => import('./modules/notes/NotesPage'), 'NotesPage');

function RouteLoader() {
  return <MorphingInfinity fullScreen className="size-24" />;
}

export default function App() {
  const [lockoutState, setLockoutState] = useState(getLockoutState);
  const [showIntro, setShowIntro] = useState(() => {
    const p = window.location.pathname;
    const isStoreHome = p === '/' || p === '/shop';
    const isAuthRedirect = window.location.search.includes('auth=');
    return isStoreHome && !isAuthRedirect;
  });

  useEffect(() => {
    const sync = () => setLockoutState(getLockoutState());
    window.addEventListener(LOCKOUT_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(LOCKOUT_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <LanguageProvider>
      <ToastProvider>
        <AuthProvider>
          {lockoutState.locked ? (
            <WebsiteLockedScreen lockoutState={lockoutState} />
          ) : (
            <>
              {showIntro && <IntroSplashOverlay onComplete={() => setShowIntro(false)} />}
              <BrowserRouter>
              <Suspense fallback={<RouteLoader />}>
                <Routes>
                  <Route path="/login" element={<Navigate to="/" replace />} />
                  <Route path="/terminal" element={<TerminalKioskPage />} />
                  <Route path="/" element={<StorefrontShell />}>
                    <Route index element={<StorefrontPage />} />
                    <Route path="product/:id" element={<StorefrontProductPage />} />
                  </Route>
                  <Route path="/shop" element={<StorefrontShell />}>
                    <Route index element={<StorefrontPage />} />
                    <Route path="product/:id" element={<StorefrontProductPage />} />
                  </Route>

                  <Route
                    element={
                      <ProtectedRoute>
                        <ErpLayout />
                      </ProtectedRoute>
                    }
                  >
                    <Route path="dashboard" element={<ProtectedRoute permission="dashboard.view"><DashboardPage /></ProtectedRoute>} />
                    <Route path="billing" element={<ProtectedRoute permission="pos.access"><BillingPage /></ProtectedRoute>} />
                    <Route path="retail-sales" element={<ProtectedRoute permission="pos.access"><RetailSalesEntry /></ProtectedRoute>} />
                    <Route path="quotations" element={<ProtectedRoute permission="pos.access"><QuotationsPage /></ProtectedRoute>} />
                    <Route path="pos" element={<ProtectedRoute permission="pos.access"><PosPage /></ProtectedRoute>} />
                    <Route path="products" element={<ProtectedRoute permission="products.view"><StockInventoryPage defaultTab="products" /></ProtectedRoute>} />
                    <Route path="products/:id" element={<ProtectedRoute permission="products.view"><ProductDetailPage /></ProtectedRoute>} />
                    <Route path="inventory" element={<ProtectedRoute permission="inventory.view"><StockInventoryPage defaultTab="products" /></ProtectedRoute>} />
                    <Route path="racks" element={<ProtectedRoute permission="inventory.view"><StockInventoryPage defaultTab="racks" /></ProtectedRoute>} />
                    <Route path="categories" element={<ProtectedRoute permission="products.view"><StockInventoryPage defaultTab="categories" /></ProtectedRoute>} />
                    <Route path="expiry" element={<ProtectedRoute permission="inventory.view"><StockInventoryPage defaultTab="expiry" /></ProtectedRoute>} />
                    <Route path="suppliers" element={<ProtectedRoute permission="suppliers.view"><SuppliersPage /></ProtectedRoute>} />
                    <Route path="purchases" element={<ProtectedRoute permission="purchases.view"><PurchasesPage /></ProtectedRoute>} />
                    <Route path="customers" element={<ProtectedRoute permission="customers.view"><CustomersPage /></ProtectedRoute>} />
                    <Route path="loyalty" element={<ProtectedRoute permission="customers.view"><LoyaltyPage /></ProtectedRoute>} />
                    <Route path="credit" element={<ProtectedRoute permission="customers.view"><CreditPage /></ProtectedRoute>} />
                    <Route path="online-orders" element={<ProtectedRoute permission="orders.view"><OnlineOrdersPage /></ProtectedRoute>} />
                    <Route path="sales" element={<ProtectedRoute permission="sales.view"><SalesPage /></ProtectedRoute>} />
                    <Route path="analytics" element={<ProtectedRoute permission="reports.view"><AnalyticsPage /></ProtectedRoute>} />
                    <Route path="employees" element={<ProtectedRoute permission="employees.view"><EmployeesPage /></ProtectedRoute>} />
                    <Route path="expenses" element={<ProtectedRoute permission="expenses.manage"><ExpensesPage /></ProtectedRoute>} />
                    <Route path="settings" element={<ProtectedRoute permission="settings.manage"><SettingsPage /></ProtectedRoute>} />
                    <Route path="notifications" element={<ProtectedRoute permission="dashboard.view"><NotificationsPage /></ProtectedRoute>} />
                    <Route path="notes" element={<ProtectedRoute permission="dashboard.view"><NotesPage /></ProtectedRoute>} />
                  </Route>

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
            </>
          )}
        </AuthProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}
