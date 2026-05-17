import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import Class from './components/Class';
import LiveDetection from './components/LiveDetection';
import Analytics from './components/Analytics';
import Alerts from './components/Alerts';
import Reports from './components/Reports';
import Settings from './components/Settings';
import Login from './components/Login';
import SignUp from './components/SignUp';
import ForgotPassword from './components/ForgotPassword';

function hasAuthToken() {
  return Boolean(localStorage.getItem('authToken'));
}

function AuthGate({ children }) {
  if (!hasAuthToken()) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function Layout({ children }) {
  const location = useLocation();
  const isAuthPage = ['/login', '/signup', '/forgot-password'].includes(location.pathname);
  const [theme, setTheme] = useState(() => localStorage.getItem('classpulse_theme') || 'dark');

  useEffect(() => {
    const syncTheme = () => setTheme(localStorage.getItem('classpulse_theme') || 'dark');
    syncTheme();
    window.addEventListener('classpulse-theme-changed', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('classpulse-theme-changed', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  const isLight = theme === 'light';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  return (
    <div className={`flex overflow-hidden min-h-screen ${isLight ? 'bg-slate-100 text-slate-900' : 'bg-[#070b19] text-white'}`}>
      {!isAuthPage && <Sidebar />}
      <div
        className={`flex-1 overflow-y-auto w-full h-screen ${
          isAuthPage ? 'flex items-center justify-center' : ''
        } ${isLight ? 'bg-slate-100' : 'bg-transparent'}`}
      >
        {children}
      </div>
    </div>
  );
}

function App() {
  const isAuthenticated = hasAuthToken();

  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route
            path="/"
            element={<Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />}
          />
          <Route
            path="/dashboard"
            element={
              <AuthGate>
                <Dashboard />
              </AuthGate>
            }
          />
          <Route
            path="/class"
            element={
              <AuthGate>
                <Class />
              </AuthGate>
            }
          />
          <Route
            path="/live-detection"
            element={
              <AuthGate>
                <LiveDetection />
              </AuthGate>
            }
          />
          <Route
            path="/analytics"
            element={
              <AuthGate>
                <Analytics />
              </AuthGate>
            }
          />
          <Route
            path="/alerts"
            element={
              <AuthGate>
                <Alerts />
              </AuthGate>
            }
          />
          <Route
            path="/reports"
            element={
              <AuthGate>
                <Reports />
              </AuthGate>
            }
          />
          <Route
            path="/settings"
            element={
              <AuthGate>
                <Settings />
              </AuthGate>
            }
          />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

export default App;
