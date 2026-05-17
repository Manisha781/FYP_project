import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Info,
  Moon,
  Palette,
  Shield,
  Smartphone,
  SunMedium,
  User,
} from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';

const STORAGE_KEYS = {
  theme: 'classpulse_theme',
};

function ThemeCard({ theme, activeTheme, onSelect }) {
  const isActive = activeTheme === theme;
  const isDark = theme === 'dark';
  const previewBg = isDark ? 'bg-[#0a1024]' : 'bg-slate-100';
  const previewBorder = isDark ? 'border-blue-800/50' : 'border-slate-300';
  const title = isDark ? 'Dark Mode' : 'Light Mode';
  const description = isDark
    ? 'Best for low-light classrooms and long monitoring sessions.'
    : 'A brighter interface for a lighter work style.';
  const Icon = isDark ? Moon : SunMedium;

  return (
    <button
      type="button"
      onClick={() => onSelect(theme)}
      className={`relative overflow-hidden rounded-2xl border p-5 text-left transition-all ${
        isActive
          ? 'border-blue-500 bg-[#13204f] shadow-[0_0_0_1px_rgba(59,130,246,0.35)]'
          : 'border-blue-800/40 bg-[#0e183f] hover:border-blue-500/50 hover:bg-[#111c45]'
      }`}
    >
      {isActive && (
        <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.25em] text-white">
          <Check size={12} />
          Active
        </span>
      )}
      <div className={`mb-4 flex h-28 items-center justify-center rounded-xl border ${previewBorder} ${previewBg}`}>
        <Icon className={isDark ? 'text-blue-400' : 'text-slate-600'} size={34} />
      </div>
      <div className="flex items-center gap-3">
        <span className={`h-3 w-3 rounded-full ${isDark ? 'bg-blue-500' : 'bg-slate-400'}`} />
        <h3 className="text-lg font-bold text-white">{title}</h3>
      </div>
      <p className="mt-2 text-sm text-blue-200/70">{description}</p>
    </button>
  );
}

export default function Settings() {
  const [activeSection, setActiveSection] = useState(null);
  const [userData, setUserData] = useState({ name: 'Admin User', email: 'admin@example.com' });
  const [loadingUser, setLoadingUser] = useState(false);
  const [userError, setUserError] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem(STORAGE_KEYS.theme) || 'dark');

  useEffect(() => {
    let cancelled = false;

    async function loadUser() {
      try {
        setLoadingUser(true);
        setUserError('');

        const data = await apiFetchJson('/auth/me');
        if (cancelled) return;

        setUserData({
          name: data.name || localStorage.getItem('userName') || 'Admin User',
          email: data.email || localStorage.getItem('userEmail') || 'admin@example.com',
        });
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401) {
          window.location.assign('/login');
          return;
        }
        setUserError(err.message || 'Unable to load account details');
        setUserData({
          name: localStorage.getItem('userName') || 'Admin User',
          email: localStorage.getItem('userEmail') || 'admin@example.com',
        });
      } finally {
        if (!cancelled) setLoadingUser(false);
      }
    }

    loadUser();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.theme, theme);
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    window.dispatchEvent(new CustomEvent('classpulse-theme-changed', { detail: theme }));
  }, [theme]);

  const settingsList = [
    { id: 'account', icon: User, label: 'Account', desc: 'Manage your profile and login details' },
    { id: 'appearance', icon: Palette, label: 'Appearance', desc: 'Choose dark or light mode' },
    { id: 'security', icon: Shield, label: 'Security', desc: 'Password and session controls' },
    { id: 'about', icon: Info, label: 'About', desc: 'System version and information' },
  ];

  const pageTheme = theme === 'light'
    ? {
        page: 'bg-slate-100 text-slate-900',
        headerMuted: 'text-slate-600',
        card: 'bg-white border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]',
        cardHover: 'hover:bg-slate-50',
        subtext: 'text-slate-500',
        accent: 'text-blue-700',
        outline: 'border-slate-200',
      }
    : {
        page: 'bg-[#0a1024] text-white',
        headerMuted: 'text-blue-400',
        card: 'bg-[#0e183f] border-blue-800/50 shadow-xl',
        cardHover: 'hover:bg-[#121c4a]',
        subtext: 'text-blue-400/60',
        accent: 'text-blue-400',
        outline: 'border-blue-800/50',
      };

  const renderDetailHeader = (title) => (
    <header className="mb-8 flex items-center">
      <button
        onClick={() => setActiveSection(null)}
        className={`mr-4 rounded-full p-2 transition-colors ${theme === 'light' ? 'hover:bg-slate-200' : 'hover:bg-blue-900/30'}`}
      >
        <ArrowLeft size={24} className={theme === 'light' ? 'text-slate-600' : 'text-blue-400'} />
      </button>
      <h1 className="text-3xl font-semibold tracking-wide">{title}</h1>
    </header>
  );

  const handleThemeChange = (nextTheme) => {
    setTheme(nextTheme);
  };

  if (activeSection === 'account') {
    return (
      <div className={`min-h-screen p-8 animate-in fade-in slide-in-from-right duration-300 ${pageTheme.page}`}>
        {renderDetailHeader('Account Details')}
        <div className="max-w-3xl space-y-6">
          <div className={`rounded-[24px] border p-8 ${pageTheme.card}`}>
            <div className="mb-10 flex items-center space-x-6">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-blue-500/30 bg-blue-600/20">
                <User size={48} className="text-blue-400" />
              </div>
              <div>
                <h3 className={`text-2xl font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>{userData.name}</h3>
                <p className={pageTheme.accent}>Personal Account</p>
              </div>
            </div>
            {userError && <div className="mb-6 text-sm text-red-300">{userError}</div>}
            <div className="space-y-6">
              <div className="space-y-2">
                <label className={`text-xs font-bold uppercase tracking-widest ${pageTheme.accent}`}>Full Name</label>
                <div className={`rounded-xl border p-4 ${theme === 'light' ? 'border-slate-200 bg-slate-50 text-slate-900' : 'border-blue-800/20 bg-blue-900/20 text-white'}`}>
                  {loadingUser ? 'Loading...' : userData.name}
                </div>
              </div>
              <div className="space-y-2">
                <label className={`text-xs font-bold uppercase tracking-widest ${pageTheme.accent}`}>Email Address</label>
                <div className={`rounded-xl border p-4 ${theme === 'light' ? 'border-slate-200 bg-slate-50 text-slate-900' : 'border-blue-800/20 bg-blue-900/20 text-white'}`}>
                  {loadingUser ? 'Loading...' : userData.email}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'appearance') {
    return (
      <div className={`min-h-screen p-8 animate-in fade-in slide-in-from-right duration-300 ${pageTheme.page}`}>
        {renderDetailHeader('Appearance')}
        <div className="max-w-4xl space-y-6">
          <div className={`rounded-[24px] border p-6 ${pageTheme.card}`}>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className={`text-xl font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>Theme Mode</h3>
                <p className={`text-sm ${pageTheme.subtext}`}>Choose how the interface should look across the app.</p>
              </div>
              <span className="rounded-full border border-blue-500/30 bg-blue-600/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.25em] text-blue-200">
                Current: {theme}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <ThemeCard theme="dark" activeTheme={theme} onSelect={handleThemeChange} />
              <ThemeCard theme="light" activeTheme={theme} onSelect={handleThemeChange} />
            </div>
          </div>
          <div className={`rounded-[24px] border p-5 ${pageTheme.card}`}>
            <div className="flex items-center justify-between">
              <div>
                <h4 className={`text-lg font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>Applied preference</h4>
                <p className={`text-sm ${pageTheme.subtext}`}>Your selection is saved automatically in this browser.</p>
              </div>
              <div className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-bold text-emerald-300">
                Saved
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'security') {
    return (
      <div className={`min-h-screen p-8 animate-in fade-in slide-in-from-right duration-300 ${pageTheme.page}`}>
        {renderDetailHeader('Security')}
        <div className="max-w-4xl space-y-4">
          <div className={`rounded-[24px] border p-6 ${pageTheme.card}`}>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className={`text-xl font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>Password</h3>
                <p className={`text-sm ${pageTheme.subtext}`}>Keep your account secure with a quick password reset.</p>
              </div>
              <button
                type="button"
                onClick={() => window.location.assign('/forgot-password')}
                className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-blue-500"
              >
                Reset Password
              </button>
            </div>
          </div>
          <div className={`rounded-[24px] border p-5 ${pageTheme.card}`}>
            <div className="flex items-center gap-4">
              <div className="rounded-2xl bg-blue-600/15 p-3">
                <Shield className="text-blue-300" size={20} />
              </div>
              <div>
                <h4 className={`text-lg font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>Session safety</h4>
                <p className={`text-sm ${pageTheme.subtext}`}>
                  Login tokens are stored in this browser. Sign out from the main app when you finish using it.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'about') {
    return (
      <div className={`min-h-screen p-8 animate-in fade-in slide-in-from-right duration-300 ${pageTheme.page}`}>
        {renderDetailHeader('About Software')}
        <div className={`max-w-3xl rounded-[24px] border p-10 text-center ${pageTheme.card}`}>
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-3xl border border-blue-500/20 bg-blue-600/10">
            <Smartphone size={40} className="text-blue-500" />
          </div>
          <h2 className="mb-2 text-2xl font-bold">Class Pulse AI</h2>
          <p className="mb-6 text-sm text-blue-400">Version 2.4.0 (Stable Build)</p>
          <div className="border-t border-blue-800/30 pt-6 text-xs text-blue-100/60">
            © 2024 AI Emotion Intelligence. All rights reserved.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen p-8 ${pageTheme.page}`}>
      <header className="mb-10">
        <h1 className="text-3xl font-semibold tracking-wide">Settings</h1>
        <p className={`mt-1 text-sm ${pageTheme.accent}`}>Manage your account and preferences</p>
      </header>

      <div className="max-w-4xl space-y-4">
        {settingsList.map((item) => (
          <div
            key={item.id}
            onClick={() => setActiveSection(item.id)}
            className={`group flex cursor-pointer items-center justify-between rounded-[24px] border p-6 transition-all hover:translate-x-2 ${pageTheme.card} ${pageTheme.cardHover}`}
          >
            <div className="flex items-center space-x-5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-blue-700/30 bg-blue-900/40 transition-all duration-300 group-hover:border-blue-400 group-hover:bg-blue-600">
                <item.icon size={24} className="text-blue-300 transition-colors group-hover:text-white" />
              </div>
              <div>
                <h3 className={`text-lg font-bold ${theme === 'light' ? 'text-slate-900' : 'text-white'}`}>{item.label}</h3>
                <p className={`text-sm ${pageTheme.subtext}`}>{item.desc}</p>
              </div>
            </div>
            <ChevronRight size={20} className="text-blue-800 transition-colors group-hover:text-blue-400" />
          </div>
        ))}
      </div>
    </div>
  );
}
