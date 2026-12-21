import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { ThemeProvider as MuiThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { darkTheme, lightTheme } from '../theme';

const ThemeModeContext = createContext({
  mode: 'light',
  toggleTheme: () => {},
  isDark: false,
});

export const useThemeMode = () => useContext(ThemeModeContext);

const THEME_STORAGE_KEY = 'interview_pal_theme_v2';

export const ThemeProvider = ({ children }) => {
  const [mode, setMode] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
      return 'light'; // Warm editorial paper default
    } catch {
      return 'light';
    }
  });

  const toggleTheme = () => {
    setMode((prevMode) => {
      const nextMode = prevMode === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, nextMode);
      } catch (e) {
        console.warn('Failed to save theme preference', e);
      }
      return nextMode;
    });
  };

  const theme = useMemo(() => (mode === 'dark' ? darkTheme : lightTheme), [mode]);
  const isDark = mode === 'dark';

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', mode);
    root.style.colorScheme = mode;

    if (mode === 'dark') {
      root.style.setProperty('--bg-dark', '#191917');
      root.style.setProperty('--bg-darker', '#141412');
      root.style.setProperty('--bg-card', '#22211e');
      root.style.setProperty('--text-main', '#f2efe9');
      root.style.setProperty('--text-muted', '#9a9488');
      root.style.setProperty('--border-subtle', 'rgba(242, 239, 233, 0.09)');
      document.body.style.backgroundColor = '#191917';
      document.body.style.color = '#f2efe9';
    } else {
      root.style.setProperty('--bg-dark', '#faf9f5');
      root.style.setProperty('--bg-darker', '#f3f1ea');
      root.style.setProperty('--bg-card', '#ffffff');
      root.style.setProperty('--text-main', '#1c1b18');
      root.style.setProperty('--text-muted', '#767066');
      root.style.setProperty('--border-subtle', 'rgba(28, 27, 24, 0.09)');
      document.body.style.backgroundColor = '#faf9f5';
      document.body.style.color = '#1c1b18';
    }
  }, [mode]);

  return (
    <ThemeModeContext.Provider value={{ mode, toggleTheme, isDark }}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeModeContext.Provider>
  );
};

export default ThemeModeContext;
