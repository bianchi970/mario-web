/**
 * api/hub/[...path]/route.ts - Catch-all proxy to mario-hub.
 *
 * Modalità locale (default):
 *   Chiama HUB_URL direttamente (LAN Pi).
 *
 * Modalità remota (REMOTE_BRIDGE_URL impostato):
 *   Invia la richiesta al mario-remote-bridge via HTTP relay,
 *   che la inoltra al Pi via WebSocket outbound.
 *
 * Auth priority (locale):
 *   1. Authorization header incoming (passthrough — es. client con token esplicito)
 *   2. JWT della persona verificato (o rinnovato) dal middleware, `x-mario-persona`
 *      — non il cookie, che dopo un rinnovo è ancora il vecchio (Hub enforces roles)
 *   3. HUB_TOKEN env (fallback tecnico: locale non autenticato, health check, etc.)
 *
 * SSE passthrough: se Accept: text/event-stream, streamma il body hub.
 */

import { NextRequest, NextResponse } from 'next/server';
import { tokenPersona } from '@/lib/persona';
import { rispostaInoltrata } from '@/lib/inoltrata';
import { scritturaConsentita } from '@/lib/scritture';
import { tokenServizio } from '@/lib/token-servizio';
import { segmentiAmbigui } from '@/lib/percorsi';

const HUB_URL            = process.env.HUB_URL            || 'http://localhost:4001';
const REMOTE_BRIDGE_URL  = process.env.REMOTE_BRIDGE_URL  || '';
const BRIDGE_RELAY_TOKEN = process.env.BRIDGE_RELAY_TOKEN || '';
const HUB_ID             = process.env.HUB_ID             || '';

// ── Helpers ─────────────────────────────────────────────────────────────────

function upstreamUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code:    'UPSTREAM_UNAVAILABLE',
        message: 'Hub non raggiungibile',
        source:  'web-proxy',
      },
    },
    { status: 502 },
  );
}

function bridgeUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code:    'BRIDGE_UNAVAILABLE',
        message: 'Pi non raggiungibile (bridge disconnesso)',
        source:  'remote-bridge',
      },
    },
    { status: 503 },
  );
}

function readOnlyResponse() {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code: 'HUB_PROXY_READ_ONLY',
        message: 'Questa operazione non passa dal proxy Hub',
        source: 'web-hub-proxy',
      },
    },
    { status: 405 },
  );
}

function buildHubUrl(path: string[], req: NextRequest): string {
  return `${HUB_URL}/api/hub/${path.join('/')}${req.nextUrl.search}`;
}

/**
 * Costruisce gli header da passare al Hub.
 * Priority: incomingAuth > userToken (persona dal middleware) > HUB_TOKEN (tecnico)
 */
function buildHubHeaders(incoming: Headers, userToken: string, method: string): HeadersInit {
  const out: Record<string, string> = {};

  const ct = incoming.get('content-type');
  if (ct) out['content-type'] = ct;

  const accept = incoming.get('accept');
  if (accept) out.accept = accept;

  const auth = authPer(method, incoming.get('authorization'), userToken);
  if (auth) out.authorization = auth;

  return out;
}

/**
 * Con quale identità la richiesta arriva all'Hub.
 *
 * Una SCRITTURA viaggia solo con la persona (il suo JWT): così è l'Hub a dire
 * cosa quella persona può fare, ruolo per ruolo. Mai con HUB_TOKEN: per l'Hub
 * quello è admin **e** canale di esecuzione (`requireExecutionChannel`), e una
 * scrittura col token tecnico potrebbe comandare un device senza passare dal
 * Brain — un secondo cervello. Il token tecnico resta solo per le letture.
 */
function authPer(method: string, incomingAuth: string | null, userToken: string): string {
  if (incomingAuth) return incomingAuth;
  if (userToken) return `Bearer ${userToken}`;
  // Il token tecnico solo in casa: dal ponte tokenServizio() è vuoto (27/11/2026).
  const tecnico = tokenServizio();
  if (isLettura(method) && tecnico) return `Bearer ${tecnico}`;
  return '';
}

function isLettura(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

// ── Modalità locale ──────────────────────────────────────────────────────────

async function proxyLocal(req: NextRequest, path: string[]): Promise<Response> {
  const isSSE      = req.headers.get('accept') === 'text/event-stream';
  const userToken  = tokenPersona(req);
  const body       = ['GET', 'HEAD'].includes(req.method)
    ? undefined
    : Buffer.from(await req.arrayBuffer());

  const upstreamRes = await fetch(buildHubUrl(path, req), {
    method:  req.method,
    headers: buildHubHeaders(req.headers, userToken, req.method),
    body,
    // @ts-expect-error duplex è necessario per streaming body
    duplex: 'half',
  });

  if (isSSE && upstreamRes.body) {
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: {
        'Content-Type':    'text/event-stream',
        'Cache-Control':   'no-cache',
        'Connection':      'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  const responseBody = await upstreamRes.text();
  return rispostaInoltrata(upstreamRes.status, responseBody, upstreamRes.headers.get('content-type'));
}

// ── Modalità remota (bridge) ─────────────────────────────────────────────────

async function proxyBridge(req: NextRequest, path: string[]): Promise<Response> {
  const hubPath    = `/api/hub/${path.join('/')}${req.nextUrl.search}`;
  const bodyText   = ['GET', 'HEAD'].includes(req.method) ? null : await req.text();
  const userToken  = tokenPersona(req);
  const incomingAuth = req.headers.get('authorization');

  const relayPayload: Record<string, unknown> = {
    method:  req.method,
    path:    hubPath,
    headers: {
      'content-type':  req.headers.get('content-type') || 'application/json',
      'authorization': authPer(req.method, incomingAuth, userToken),
    },
    body: bodyText,
  };
  if (HUB_ID) relayPayload.hub_id = HUB_ID;

  const relayRes = await fetch(`${REMOTE_BRIDGE_URL}/relay`, {
    method:  'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${BRIDGE_RELAY_TOKEN}`,
    },
    body:   JSON.stringify(relayPayload),
    signal: AbortSignal.timeout(12_000),
  });

  if (relayRes.status === 503) return bridgeUnavailableResponse();

  const responseBody = await relayRes.text();
  return rispostaInoltrata(relayRes.status, responseBody, relayRes.headers.get('content-type'));
}

// ── Dispatcher ───────────────────────────────────────────────────────────────

async function proxyRequest(req: NextRequest, path: string[]): Promise<Response> {
  // Una barra dentro un segmento aggirerebbe anche `scritturaConsentita` (6/12/2026).
  if (segmentiAmbigui(path)) {
    return NextResponse.json({ error: 'percorso_non_valido' }, { status: 400 });
  }
  if (REMOTE_BRIDGE_URL) {
    // SSE non supportato in modalità bridge (WebSocket relay non streamma)
    // → risponde 503 immediatamente → il client fa fallback a polling
    if (req.headers.get('accept') === 'text/event-stream') {
      return new Response('SSE not available in bridge mode', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    }
    return proxyBridge(req, path);
  }
  return proxyLocal(req, path);
}

// ── Le scritture che passano: `src/lib/scritture.ts` ─────────────────────────

// ── Route handlers ───────────────────────────────────────────────────────────

async function inoltra(req: NextRequest, path: string[]): Promise<Response> {
  try { return await proxyRequest(req, path); }
  catch { return REMOTE_BRIDGE_URL ? bridgeUnavailableResponse() : upstreamUnavailableResponse(); }
}

async function scrivi(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!scritturaConsentita(req.method, path)) return readOnlyResponse();
  return inoltra(req, path);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return inoltra(req, (await params).path);
}

export async function HEAD(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return inoltra(req, (await params).path);
}

export const POST   = scrivi;
export const PATCH  = scrivi;
export const PUT    = scrivi;
export const DELETE = scrivi;
