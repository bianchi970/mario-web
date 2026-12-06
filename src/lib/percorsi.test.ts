/**
 * @jest-environment node
 *
 * percorsi.test.ts — UN INDIRIZZO PUBBLICO È QUELLO, NON CIÒ CHE COMINCIA COSÌ (6/12/2026)
 *
 * Provato sul Pi, in sola lettura: `/api/brain/projects` → 401, ma
 * `/api/brain/status/..%2Fprojects` → 200 coi dati della casa. Il middleware
 * guardava il prefisso; Next decodificava `..%2F`, il proxy ricomponeva e
 * risaliva, e al Brain si arrivava col segreto di servizio (admin). Dalla LAN,
 * senza login, si potevano comandare i device. E `/login?from=//altro.it`
 * portava fuori dal sito dopo il login.
 */

import { NextRequest } from 'next/server';
import { ePubblico, percorsoAmbiguo, rientroSicuro, segmentiAmbigui } from '@/lib/percorsi';

const mockFetch = jest.fn();

function carica(modulo: string) {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(modulo);
}

describe('percorsi — pubblici, ambigui, rientro', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch as typeof global.fetch;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it('PC-01 — la barra scritta in codice e i segmenti `..` sono ambigui', () => {
    expect(percorsoAmbiguo('/api/brain/status/..%2Fprojects')).toBe(true);
    expect(percorsoAmbiguo('/api/brain/status%2F..%2Fthink')).toBe(true);
    expect(percorsoAmbiguo('/api/brain/status/..%5Cthink')).toBe(true);
    expect(percorsoAmbiguo('/api/brain/status/%2e%2e/think')).toBe(true);
    expect(percorsoAmbiguo('/api/auth/../brain/projects')).toBe(true);
    expect(percorsoAmbiguo('/api/brain/%E0%A4%A')).toBe(true); // non decodificabile
  });

  it('PC-02 — i percorsi veri della PWA non sono ambigui', () => {
    for (const p of ['/', '/rooms', '/devices/2-ep1', '/api/brain/status', '/api/hub/projects/default/devices',
      '/api/brain/projects/default/actions/ui-command', '/_next/static/chunks/a.js', '/icons/icon-192.png']) {
      expect(percorsoAmbiguo(p)).toBe(false);
    }
  });

  it('PC-03 — pubblico è l\'indirizzo esatto, non ciò che comincia così', () => {
    expect(ePubblico('/api/brain/status')).toBe(true);
    expect(ePubblico('/api/brain/statusX')).toBe(false);
    expect(ePubblico('/api/brain/status/..%2Fprojects')).toBe(false);
    expect(ePubblico('/api/brain/status/qualcosa')).toBe(false);
    expect(ePubblico('/api/gateway/status')).toBe(true);
    expect(ePubblico('/api/gateway/statusX')).toBe(false);
    expect(ePubblico('/loginX')).toBe(false);
    expect(ePubblico('/api/authX')).toBe(false);
  });

  it('PC-04 — restano pubblici login, file e cartelle che servono senza login', () => {
    for (const p of ['/login', '/api/auth/login', '/api/auth/refresh', '/api/auth/logout', '/api/auth/me',
      '/manifest.json', '/manifest.webmanifest', '/sw.js', '/favicon.ico', '/apple-touch-icon.png',
      '/logo-mario.png', '/mario-ca.crt', '/icons/icon-192.png', '/screenshots/casa.png',
      '/_next/static/chunks/a.js', '/.well-known/assetlinks.json']) {
      expect(ePubblico(p)).toBe(true);
    }
  });

  it('PC-05 — il middleware: `..%2F` dopo un percorso pubblico → 400, e non arriva a nessuno', async () => {
    const { middleware } = carica('@/middleware');
    const r = await middleware(new NextRequest('http://pi/api/brain/status/..%2Fprojects'));
    expect(r.status).toBe(400);
    const r2 = await middleware(new NextRequest('http://pi/api/brain/status/..%2Fprojects%2Fdefault%2Factions%2Fui-command', { method: 'POST' }));
    expect(r2.status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('PC-06 — il middleware: senza login una rotta protetta resta 401, quella pubblica passa', async () => {
    const { middleware } = carica('@/middleware');
    expect((await middleware(new NextRequest('http://pi/api/brain/projects'))).status).toBe(401);
    expect((await middleware(new NextRequest('http://pi/api/brain/statusX'))).status).toBe(401);
    expect((await middleware(new NextRequest('http://pi/api/brain/status'))).status).toBe(200);
  });

  it('PC-07 — i proxy rifiutano un segmento con la barra o `..`, prima di chiamare chiunque', async () => {
    expect(segmentiAmbigui(['status', '../projects'])).toBe(true);
    expect(segmentiAmbigui(['devices', '..'])).toBe(true);
    expect(segmentiAmbigui(['projects', 'default', 'devices'])).toBe(false);

    const brain = carica('@/app/api/brain/[...path]/route');
    const rb = await brain.GET(new NextRequest('http://pi/api/brain/x'), { params: Promise.resolve({ path: ['status', '../projects'] }) });
    expect(rb.status).toBe(400);

    const hub = carica('@/app/api/hub/[...path]/route');
    const rh = await hub.GET(new NextRequest('http://pi/api/hub/x'),
      { params: Promise.resolve({ path: ['devices', '..\\..\\security', 'state'] }) });
    expect(rh.status).toBe(400);
    // Una scrittura così non passa: o la ferma l'elenco delle scritture, o questo controllo.
    const rs = await hub.POST(new NextRequest('http://pi/api/hub/x', { method: 'POST' }),
      { params: Promise.resolve({ path: ['devices', '..\\..\\zwave', 'reset'] }) });
    expect([400, 405]).toContain(rs.status);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('PC-08 — dopo il login si torna solo dentro il sito', () => {
    expect(rientroSicuro('/rooms')).toBe('/rooms');
    expect(rientroSicuro('/devices/2-ep1?x=1')).toBe('/devices/2-ep1?x=1');
    expect(rientroSicuro(null)).toBe('/');
    expect(rientroSicuro('')).toBe('/');
    expect(rientroSicuro('https://evil.com')).toBe('/');
    expect(rientroSicuro('//evil.com')).toBe('/');
    expect(rientroSicuro('/\\evil.com')).toBe('/');
    expect(rientroSicuro('javascript:alert(1)')).toBe('/');
    expect(rientroSicuro('/\tevil')).toBe('/');
  });
});
