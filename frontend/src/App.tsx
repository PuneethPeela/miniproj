import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { SocketProvider } from './contexts/SocketContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { MenuPage } from './pages/MenuPage';

// Fast first paint: landing/menu and login stay in the main chunk; every other
// route is code-split so the initial bundle stays under the 500 kB budget.
const GoogleCallbackPage = lazy(() =>
  import('./pages/GoogleCallbackPage').then((m) => ({ default: m.GoogleCallbackPage }))
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const CompleteProfilePage = lazy(() =>
  import('./pages/CompleteProfilePage').then((m) => ({ default: m.CompleteProfilePage }))
);
const CheckoutPage = lazy(() =>
  import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage }))
);
const QueuePage = lazy(() =>
  import('./pages/QueuePage').then((m) => ({ default: m.QueuePage }))
);
const OrderPage = lazy(() =>
  import('./pages/OrderPage').then((m) => ({ default: m.OrderPage }))
);
const KitchenDashboard = lazy(() =>
  import('./pages/KitchenDashboard').then((m) => ({ default: m.KitchenDashboard }))
);
const MenuManagementPage = lazy(() =>
  import('./pages/MenuManagementPage').then((m) => ({ default: m.MenuManagementPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const PriceManagementPage = lazy(() =>
  import('./pages/PriceManagementPage').then((m) => ({ default: m.PriceManagementPage }))
);

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600" />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SocketProvider>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              {/* Public routes */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />

              {/* Protected routes — require auth */}
              <Route element={<ProtectedRoute />}>
                {/* Profile completion — requires auth but profile not complete */}
                <Route path="/complete-profile" element={<CompleteProfilePage />} />

                {/* Main app layout */}
                <Route element={<Layout />}>
                  <Route path="/" element={<MenuPage />} />
                  <Route path="/menu" element={<MenuPage />} />
                  <Route path="/checkout" element={<CheckoutPage />} />
                  <Route path="/orders" element={<QueuePage />} />
                  <Route path="/orders/:id" element={<OrderPage />} />
                  <Route path="/kitchen" element={<KitchenDashboard />} />
                  <Route path="/kitchen/menu" element={<MenuManagementPage />} />
                  <Route path="/kitchen/inventory" element={<InventoryPage />} />
                  <Route path="/kitchen/pricing" element={<PriceManagementPage />} />
                </Route>
              </Route>
            </Routes>
          </Suspense>
        </SocketProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
