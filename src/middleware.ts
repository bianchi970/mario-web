/**
 * middleware.ts — Auth guard per MARIO Web, in casa (Pi) e fuori (VPS).
 *
 * Attivo per default: si spegne solo con REMOTE_AUTH_MODE=false (lib/auth-mode.ts).
 * Fino al 20/10/2026 era il contrario, e sul Pi passava tutto.
 *
 * Cookie: mario_hub_token   = JWT access token (15min) firmato dal Hub
 *         mario_hub_refresh = refresh token opaco (30d), usato per rotazione
 *
 * Flusso su JWT scaduto:
 *   1. Verifica JWT → scaduto ma firma valida → tryRefresh()
 *   2. tryRefresh chiama Hub /api/hub/auth/refresh via bridge/diretto
 *   3. Se OK → imposta nuovi cookie e continua la richiesta originale
 *   4. Se fallisce → redirect /login?expired=1 (pagine) o 401 (API)
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { authAttiva } from '@/lib/auth-mode';
import { controllaLogin } from '@/lib/firma-login';

// La chiave PUBBLICA dell'Hub: controlla un login, non sa firmarne uno (27/11/2026,
// lib/firma-login.ts). Fino a quel giorno qui c'era JWT_SECRET, e il VPS poteva firmare.
const CHIAVE_LOGIN    = process.env.HUB_JWT_PUBLIC_KEY ?? '';
const IS_PROD          = process.env.NODE_ENV === 'production';

// Route pubbliche anche in online mode
const PUBLIC_PREFIXES = [
  '/login',
  '/api/auth/',
  // `/api/hub/auth/` NON è qui (tolta il 7/11/2026): login, refresh e logout
  // parlano all'Hub dalle rotte `/api/auth/*`; dal proxy `/api/hub/auth/me`
  // senza login rispondeva «admin» col token tecnico.
  '/api/gateway/status',
  '/api/brain/status',
  '/_next/',
  '/favicon.ico',
  '/mario-ca.crt',
  '/manifest',
  '/sw.js',
  '/icons/',
  '/screenshots/',
  '/apple-touch-icon',
  '/.well-known/',
  '/logo-mario.png',
];

/**
 * La richiesta inoltrata con la persona: il JWT appena verificato (o
 * rinnovato) in `x-mario-persona`, e mai quello che un client avesse messo.
 * Le rotte che chiamano il Brain lo inoltrano; il Brain ne verifica la firma
 * (mario-brain `src/auth/persona.js`). È qui perché qui il token è già stato
 * verificato — e, se scaduto, rinnovato: il cookie della richiesta sarebbe
 * ancora quello vecchio.
 */
function conPersona(request: NextRequest, token: string | null) {
  const headers = new Headers(request.headers);
  headers.delete('x-mario-persona');
  if (token) headers.set('x-mario-persona', token);
  return NextResponse.next({ request: { headers } });
}

export async function middleware(request: NextRequest) {
  if (!authAttiva()) return conPersona(request, null);
  if (!CHIAVE_LOGIN) {
    // Senza la chiave non si verifica nessuno: si chiude, e lo si dice.
    console.error('[auth] HUB_JWT_PUBLIC_KEY assente: nessun login verificabile, accesso negato a tutti');
  }

  const { pathname } = request.nextUrl;

  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return conPersona(request, null);
  }

  const token = request.cookies.get('mario_hub_token')?.value ?? '';
  if (token && CHIAVE_LOGIN) {
    const { valid, mustChange, expired } = await controllaLogin(token, CHIAVE_LOGIN);

    if (valid) {
      if (mustChange && !pathname.startsWith('/change-password')) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json({ error: 'must_change_password' }, { status: 403 });
        }
        return NextResponse.redirect(new URL('/change-password', request.url));
      }
      return conPersona(request, token);
    }

    if (expired) {
      // JWT scaduto → prova a refreshare
      const refreshed = await tryRefresh(request);
      if (refreshed) {
        const response = conPersona(request, refreshed.newToken);
        response.cookies.set('mario_hub_token', refreshed.newToken, {
          httpOnly: true,
          sameSite: 'lax',
          secure:   IS_PROD,
          maxAge:   60 * 60,
          path:     '/',
        });
        response.cookies.set('mario_hub_refresh', refreshed.newRefresh, {
          httpOnly: true,
          sameSite: 'lax',
          secure:   IS_PROD,
          maxAge:   30 * 24 * 60 * 60,
          path:     '/',
        });
        return response;
      }
      // Refresh fallito → sessione scaduta
      if (pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'token_expired' }, { status: 401 });
      }
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('expired', '1');
      return NextResponse.redirect(loginUrl);
    }
  }

  // Token assente o firma non valida
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set('from', pathname);
  return NextResponse.redirect(loginUrl);
}

// ── Auto-refresh ──────────────────────────────────────────────────────────────

async function tryRefresh(
  request: NextRequest
): Promise<{ newToken: string; newRefresh: string } | null> {
  const refreshToken = request.cookies.get('mario_hub_refresh')?.value;
  if (!refreshToken) return null;

  const HUB_URL     = process.env.HUB_URL            || 'http://localhost:4001';
  const BRIDGE_URL  = process.env.REMOTE_BRIDGE_URL  || '';
  const BRIDGE_TOK  = process.env.BRIDGE_RELAY_TOKEN || '';

  try {
    let res: Response;
    if (BRIDGE_URL) {
      res = await fetch(`${BRIDGE_URL}/relay`, {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${BRIDGE_TOK}`,
        },
        body: JSON.stringify({
          method:  'POST',
          path:    '/api/hub/auth/refresh',
          headers: { 'content-type': 'application/json' },
          body:    JSON.stringify({ refresh_token: refreshToken }),
        }),
        signal: AbortSignal.timeout(3000),
      });
    } else {
      res = await fetch(`${HUB_URL}/api/hub/auth/refresh`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ refresh_token: refreshToken }),
        signal:  AbortSignal.timeout(3000),
      });
    }

    if (!res.ok) return null;
    const data = await res.json() as {
      success: boolean;
      data?: { access_token?: string; refresh_token?: string };
    };
    const newToken   = data.data?.access_token;
    const newRefresh = data.data?.refresh_token;
    if (!data.success || !newToken || !newRefresh) return null;
    return { newToken, newRefresh };
  } catch {
    return null;
  }
}

// ── Matcher ──────────────────────────────────────────────────────────────────

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
