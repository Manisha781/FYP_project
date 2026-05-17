import React, { useEffect, useState } from 'react';
import { LayoutDashboard, Users, Video, BarChart2, AlertTriangle, FileText, Settings } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export default function Sidebar() {
  const location = useLocation();
  const [theme, setTheme] = useState(() => localStorage.getItem('classpulse_theme') || 'dark');

  useEffect(() => {
    const syncTheme = () => setTheme(localStorage.getItem('classpulse_theme') || 'dark');
    window.addEventListener('classpulse-theme-changed', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('classpulse-theme-changed', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  const isLight = theme === 'light';

  const navItems = [
    { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
    { icon: Users, label: 'Class', path: '/class' },
    { icon: Video, label: 'Live Detection', path: '/live-detection' },
    { icon: BarChart2, label: 'Analytics', path: '/analytics' },
    { icon: AlertTriangle, label: 'Alerts', path: '/alerts' },
    { icon: FileText, label: 'Reports', path: '/reports' },
    { icon: Settings, label: 'Settings', path: '/settings' },
  ];

  return (
    <aside
      className={`w-[260px] flex-shrink-0 flex flex-col items-center py-6 border-r ${
        isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#091024] border-blue-900/30 text-white'
      }`}
    >
      <Link
        to="/dashboard"
        className={`group relative mb-8 flex w-[85%] items-center justify-center overflow-hidden rounded-[40px] rounded-bl-[10px] rounded-tr-[10px] px-6 py-4 transition-transform hover:scale-[1.02] ${
          isLight
            ? 'bg-gradient-to-r from-slate-200 to-slate-100 shadow-[0_0_15px_rgba(15,23,42,0.08)]'
            : 'bg-gradient-to-r from-[#17245b] to-[#2542af] shadow-[0_0_15px_rgba(37,66,175,0.4)]'
        }`}
      >
        <div className="absolute -bottom-2 -left-2 h-[12px] w-[110%] rounded-[50%] bg-white opacity-20 transform -rotate-2"></div>
        <div className="absolute -bottom-1 -left-2 h-[8px] w-[110%] rounded-[50%] bg-white opacity-40 transform -rotate-1"></div>
        <span
          className={`relative z-10 text-lg font-bold tracking-widest italic drop-shadow-md transition-colors group-hover:text-blue-200 ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}
          style={{ fontFamily: 'Georgia, serif' }}
        >
          CLASS PULSE
        </span>
        <div className={`absolute left-3 top-2 text-[8px] opacity-70 ${isLight ? 'text-slate-900' : 'text-white'}`}>★</div>
      </Link>

      <nav className="flex-1 w-full space-y-1 px-3">
        {navItems.map((item, index) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.path;
          return (
            <Link
              key={index}
              to={item.path}
              className={cn(
                'flex w-full cursor-pointer items-center space-x-3 rounded-lg px-6 py-3 transition-colors',
                isActive
                  ? 'bg-blue-600 font-medium text-white shadow-[0_0_15px_rgba(37,99,235,0.5)]'
                  : isLight
                    ? 'border border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                    : 'border border-transparent text-blue-200 hover:border-blue-800 hover:bg-blue-900/40 hover:text-white'
              )}
            >
              <Icon size={20} className={isActive ? 'text-white' : isLight ? 'text-slate-500' : 'text-blue-400'} />
              <span className="text-lg">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
