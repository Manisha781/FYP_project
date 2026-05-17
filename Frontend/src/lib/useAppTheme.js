import { useEffect, useState } from 'react';

const THEME_KEY = 'classpulse_theme';
const THEME_EVENT = 'classpulse-theme-changed';

function readTheme() {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem(THEME_KEY) || 'dark';
}

export function setAppTheme(theme) {
  if (typeof window === 'undefined') return;
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  window.localStorage.setItem(THEME_KEY, nextTheme);
  document.documentElement.dataset.theme = nextTheme;
  document.documentElement.style.colorScheme = nextTheme;
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: nextTheme }));
}

export function useAppTheme() {
  const [theme, setTheme] = useState(readTheme);

  useEffect(() => {
    const syncTheme = () => setTheme(readTheme());
    syncTheme();
    window.addEventListener(THEME_EVENT, syncTheme);
    window.addEventListener('storage', syncTheme);

    return () => {
      window.removeEventListener(THEME_EVENT, syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  const isLight = theme === 'light';

  return { theme, isLight };
}
