import * as AuthSession from 'expo-auth-session';
import { getGraphToken, saveGraphToken, GraphToken } from './auth';
import { CLIENT_ID, discovery, SCOPES } from './msConfig';
import { CalEvent, GraphEvent, monthRange, normalizeEvent } from './calendar';

// Manila is a fixed UTC+8 (no daylight saving). 'Singapore Standard Time' is the
// Windows time zone name Graph expects for UTC+8, which includes Manila.
const TZ_OFFSET = '+08:00';
const TZ_NAME = 'Singapore Standard Time';

function graphError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

// Returns a usable Graph access token, refreshing it first if it is about to expire.
// Returns null when nothing is saved or the refresh failed (the student must sign in again).
export async function getValidGraphToken(): Promise<GraphToken | null> {
  const token = await getGraphToken();
  if (!token) return null;
  if (token.expiresAt - Date.now() > 60_000) return token;
  if (!token.refreshToken) return null;

  try {
    const refreshed = await AuthSession.refreshAsync(
      { clientId: CLIENT_ID, refreshToken: token.refreshToken, scopes: SCOPES },
      discovery
    );
    const next: GraphToken = {
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken ?? token.refreshToken,
      expiresAt: Date.now() + (refreshed.expiresIn ?? 3600) * 1000,
    };
    await saveGraphToken(next);
    return next;
  } catch {
    return null;
  }
}

async function getPage(url: string, accessToken: string) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Prefer: `outlook.timezone="${TZ_NAME}"`,
    },
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.json())?.error?.message ?? '';
    } catch {
      // body wasn't JSON; fall through to the generic message
    }
    throw graphError(detail || `Microsoft Graph returned ${res.status}.`, res.status);
  }
  return res.json();
}

// All events that overlap the given month. calendarView expands recurring events
// into individual occurrences, which is what a month grid needs.
export async function fetchMonthEvents(year: number, month: number): Promise<CalEvent[]> {
  const token = await getValidGraphToken();
  if (!token) {
    throw graphError('No valid Microsoft token is saved. Please sign in again.', 401);
  }

  const { start, end } = monthRange(year, month);
  let url =
    'https://graph.microsoft.com/v1.0/me/calendarView' +
    `?startDateTime=${encodeURIComponent(start + TZ_OFFSET)}` +
    `&endDateTime=${encodeURIComponent(end + TZ_OFFSET)}` +
    '&$select=id,subject,start,end,isAllDay,isCancelled,showAs,location' +
    '&$top=100';

  const raw: GraphEvent[] = [];
  while (url && raw.length < 500) {
    const page = await getPage(url, token.accessToken);
    raw.push(...(page.value ?? []));
    url = page['@odata.nextLink'] ?? '';
  }
  return raw.map(normalizeEvent);
}