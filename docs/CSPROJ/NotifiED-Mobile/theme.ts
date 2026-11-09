// Campus Blue: clean, classic, and trusted.
// Every screen should take its colors from here so the look stays consistent.
export const colors = {
  // from the design
  background: '#F5F8FC',
  primary: '#0B3A6E',
  accent: '#F2C94C',
  text: '#172033',

  // supporting shades
  surface: '#FFFFFF',      // cards, inputs, tab bar
  primaryTint: '#E6EEF8',  // selected chips, subtle highlights
  textMuted: '#5B6B82',    // secondary text (5.1:1 on the background)
  border: '#DCE5F0',       // card and input outlines
  onPrimary: '#FFFFFF',    // text/icons on the navy
  onAccent: '#172033',     // text on gold buttons (10:1)
  danger: '#C0392B',
  success: '#2E7D32',
};

// Gold is for fills, badges, and icons only. As text on white it is unreadable (1.6:1).

export const radius = { card: 14, button: 12, chip: 20, pill: 999 };

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export const shadow = {
  card: {
    shadowColor: '#0B3A6E',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
};