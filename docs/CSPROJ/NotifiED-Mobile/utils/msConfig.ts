// Public native-app settings; used by LoginScreen and graph.ts.
// Do not put a Microsoft client secret in the mobile app or its EXPO_PUBLIC env.
export const CLIENT_ID = process.env.EXPO_PUBLIC_MICROSOFT_CLIENT_ID ?? '';
export const TENANT = process.env.EXPO_PUBLIC_MICROSOFT_TENANT_ID ?? '';

export const discovery = {
  authorizationEndpoint: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`,
  tokenEndpoint: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`,
};

// Calendars.Read is the new one: it lets the app read the student's Outlook calendar.
export const SCOPES = [
  'openid',
  'profile',
  'email',
  'User.Read',
  'offline_access',
  'Calendars.Read',
];
