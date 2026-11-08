// Shared Microsoft sign-in settings, used by LoginScreen (sign in) and graph.ts (token refresh).
export const CLIENT_ID = 'c1f5d99a-7fa1-41f7-9a5a-a754dc23410f';
export const TENANT = 'common';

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