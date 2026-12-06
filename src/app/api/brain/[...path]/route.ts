/**
 * api/brain/[...path]/route.ts — Proxy to mario-brain.
 *
 * Local mode  (BRAIN_URL set, no REMOTE_BRIDGE_URL):
 *   Calls Brain directly via BRAIN_URL.
 *
 * Remote mode (REMOTE_BRIDGE_URL set):
 *   Routes through the Hub relay bridge → Hub → Hub brain proxy → Brain.
 *   Uses /api/hub/brain/* path so Hub forwards to Brain locally on the Pi.
 */

import { NextRequest, NextResponse } from 'next/server';
import { rispostaInoltrata } from '@/lib/inoltrata';
import { personaDa, tokenPersona } from '@/lib/persona';
import { tokenServizio } from '@/lib/token-servizio';
import { segmentiAmbigui } from '@/lib/percorsi';

const BRAIN_URL          = process.env.BRAIN_URL          || 'http://localhost:4000';
const REMOTE_BRIDGE_URL  = process.env.REMOTE_BRIDGE_URL  || '';
const BRIDGE_RELAY_TOKEN = process.env.BRIDGE_RELAY_TOKEN || '';
const HUB_ID             = process.env.HUB_ID             || '';

function unavailable() {
  return NextResponse.json({ error: 'Brain non raggiungibile' }, { status: 502 });
}

// Route AI: pipeline Ollama/Gemma può richiedere ~90 s.
const AI_BRAIN_PATHS = ['interpret', 'diagnose'];

/**
 * Chi arriva da qui è una PERSONA, e lo dichiara.
 *
 * Dall'11/10/2026 il Brain non lo deduce più: `mario_memory.fonte` ha
 * `DEFAULT 'non_dichiarata'` (migrazione 038), e il ripiego di `fonteCorrente()`
 * non è più `'user'`. La ragione è misurata: finché il default era `user`, le
 * righe scritte da un test che colpiva il Pi vivo si travestivano da parlato
 * reale, e `fonte='user'` — la colonna su cui si decide se MARIO abbia mai
 * parlato con qualcuno — contava nove frasi che nessuno aveva detto.
 *
 * Perciò la dichiarazione sta **qui**: questo proxy è l'unico punto da cui la
 * PWA raggiunge il Brain, per entrambe le vie (LAN e relay). Senza questa riga
 * `fonte='user'` resterebbe a zero per sempre — il difetto spostato, non tolto.
 */
const FONTE_PERSONA = { 'x-mario-fonte': 'user' } as const;

async function proxyLocal(req: NextRequest, path: string[]): Promise<Response> {
  const body      = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.from(await req.arrayBuffer());
  // La persona l'ha già verificata il middleware; il suo cookie è firmato
  // dall'Hub e il Brain non lo sa leggere (401). Verso il Brain parla il
  // servizio col suo segreto, `HUB_TOKEN`, come il proxy Brain dell'Hub (fino
  // all'1/11/2026 era `BRAIN_TOKEN`, un JWT che scadeva il 28/9/2027).
  const userToken = tokenServizio();
  const isAi      = AI_BRAIN_PATHS.some(p => path.includes(p));

  const upstreamRes = await fetch(`${BRAIN_URL}/api/brain/${path.join('/')}${req.nextUrl.search}`, {
    method:  req.method,
    headers: {
      'content-type':  req.headers.get('content-type') || 'application/json',
      'authorization': `Bearer ${userToken}`,
      ...FONTE_PERSONA,
      ...personaDa(req),
    },
    body,
    // @ts-expect-error duplex required for streaming body
    duplex: 'half',
    signal: AbortSignal.timeout(isAi ? 130_000 : 15_000),
  });

  const responseBody = await upstreamRes.text();
  return rispostaInoltrata(upstreamRes.status, responseBody, upstreamRes.headers.get('content-type'));
}

async function proxyBridge(req: NextRequest, path: string[]): Promise<Response> {
  // Route through bridge relay → Hub → Hub brain proxy (/brain/*) → Brain
  const hubPath  = `/api/hub/brain/${path.join('/')}${req.nextUrl.search}`;
  const bodyText = ['GET', 'HEAD'].includes(req.method) ? null : await req.text();
  const userToken = tokenPersona(req);
  const isAi      = AI_BRAIN_PATHS.some(p => path.includes(p));

  const relayPayload: Record<string, unknown> = {
    method:  req.method,
    path:    hubPath,
    headers: {
      'content-type':  req.headers.get('content-type') || 'application/json',
      // Dal ponte solo la persona, mai il token tecnico (27/11/2026).
      'authorization': userToken ? `Bearer ${userToken}` : '',
      ...FONTE_PERSONA,
      ...personaDa(req),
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
    signal: AbortSignal.timeout(isAi ? 135_000 : 18_000),
  });

  const responseBody = await relayRes.text();
  return rispostaInoltrata(relayRes.status, responseBody, relayRes.headers.get('content-type'));
}

async function proxy(req: NextRequest, path: string[]): Promise<Response> {
  // Anche se il middleware l'ha già fermato: qui si ricompone e si risale (6/12/2026).
  if (segmentiAmbigui(path)) return NextResponse.json({ error: 'percorso_non_valido' }, { status: 400 });
  if (REMOTE_BRIDGE_URL) return proxyBridge(req, path);
  return proxyLocal(req, path);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  try { return await proxy(req, (await params).path); }
  catch { return unavailable(); }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const p = (await params).path;
  const t0 = Date.now();
  console.log(`[brain-proxy] POST /${p.join('/')} start bridge=${!!REMOTE_BRIDGE_URL}`);
  try {
    const res = await proxy(req, p);
    console.log(`[brain-proxy] POST /${p.join('/')} done status=${res.status} ms=${Date.now()-t0}`);
    return res;
  } catch (err) {
    console.error(`[brain-proxy] POST /${p.join('/')} error ms=${Date.now()-t0}`, err);
    return unavailable();
  }
}
