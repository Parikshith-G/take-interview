import { createTheme } from '@mui/material/styles';

// Matte Warm Charcoal Dark Theme
export const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#d97757',
      light: '#e69478',
      dark: '#b35b3d',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#b3ada2',
      light: '#d1ccc2',
      dark: '#7c766c',
    },
    background: {
      default: '#191917',
      paper: '#22211e',
    },
    text: {
      primary: '#f2efe9',
      secondary: '#9a9488',
    },
    divider: 'rgba(242, 239, 233, 0.09)',
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif',
    h1: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
    h2: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
    h3: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
  },
  shape: {
    borderRadius: 12,
  },
  components: {
    MuiAppBar: {
      styleOverrides: {
        root: {
          backgroundColor: 'rgba(25, 25, 23, 0.94)',
          color: '#f2efe9',
          borderBottom: '1px solid rgba(242, 239, 233, 0.09)',
          boxShadow: 'none',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          backgroundColor: '#22211e',
          borderColor: 'rgba(242, 239, 233, 0.09)',
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderRadius: 10,
          fontWeight: 600,
          boxShadow: 'none',
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
  },
});

// Warm Paper Light Theme (Claude / Notion editorial feel)
export const lightTheme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#c25a3a',
      light: '#d97757',
      dark: '#9d4327',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#5c5850',
      light: '#857f74',
      dark: '#3d3a34',
    },
    background: {
      default: '#faf9f5',
      paper: '#ffffff',
    },
    text: {
      primary: '#1c1b18',
      secondary: '#6b655c',
    },
    divider: 'rgba(28, 27, 24, 0.09)',
  },
  typography: {
    fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif',
    h1: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
    h2: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
    h3: { fontFamily: '"Newsreader", Georgia, serif', fontWeight: 500 },
  },
  shape: {
    borderRadius: 12,
  },
  components: {
    MuiAppBar: {
      styleOverrides: {
        root: {
          backgroundColor: 'rgba(250, 249, 245, 0.94)',
          color: '#1c1b18',
          borderBottom: '1px solid rgba(28, 27, 24, 0.09)',
          boxShadow: 'none',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
          backgroundColor: '#ffffff',
          borderColor: 'rgba(28, 27, 24, 0.09)',
          boxShadow: '0 1px 2px rgba(28, 27, 24, 0.04)',
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderRadius: 10,
          fontWeight: 600,
          boxShadow: 'none',
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 8,
        },
      },
    },
  },
});
