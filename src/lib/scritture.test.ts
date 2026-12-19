/**
 * scritture.test.ts — ciò che la PWA chiede all'Hub, il proxy lo lascia passare
 *
 * 13/11/2026, Romeo: «non posso eliminare le stanze». Il pulsante c'era
 * (RoomCard, RC-04), l'Hub lo permetteva all'admin, ma il proxy non aveva
 * `DELETE rooms/:p/:r` nell'elenco: 405, e la PWA diceva «l'Hub ha detto di no».
 * Il test della card simulava la risposta e non passava di qui.
 *
 *   SC-01  eliminare una stanza passa
 *   SC-02  togliere un device da una stanza passa
 *   SC-03  ciò che non c'è di proposito resta chiuso
 */
import { scritturaConsentita } from '@/lib/scritture';

const p = (s: string) => s.split('/');

describe('le scritture che passano', () => {
  test('SC-01 eliminare una stanza', () => {
    expect(scritturaConsentita('DELETE', p('rooms/default/5a0ad57e'))).toBe(true);
    expect(scritturaConsentita('PATCH', p('rooms/default/5a0ad57e'))).toBe(true);
  });

  test('SC-02 mettere e togliere un device da una stanza', () => {
    expect(scritturaConsentita('POST', p('rooms/default/r1/devices/0xf044'))).toBe(true);
    expect(scritturaConsentita('DELETE', p('rooms/default/r1/devices/0xf044'))).toBe(true);
  });

  // 27/11/2026: l'elenco lo legge anche il ponte sul Pi. Il Brain passa per la
  // sua rotta (`api/brain/[...path]`), coi metodi che quella esporta: se ne
  // esporta uno nuovo e il JSON non lo sa, dal VPS il ponte lo chiude.
  test('SC-04 i metodi del Brain nel JSON sono quelli della sua rotta', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const elenco = require('@/lib/scritture.json');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rotta = fs.readFileSync(require('node:path').join(__dirname, '../app/api/brain/[...path]/route.ts'), 'utf8');
    const esportati = [...rotta.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE|HEAD)\b/g)].map((m: RegExpMatchArray) => m[1]).sort();
    expect([...elenco.brain].sort()).toEqual(esportati);
  });

  test('SC-03 comandi, modo del progetto e reset Z-Wave restano chiusi', () => {
    expect(scritturaConsentita('POST', p('devices/matter-1/command'))).toBe(false);
    expect(scritturaConsentita('PATCH', p('projects/default/mode'))).toBe(false);
    expect(scritturaConsentita('POST', p('zwave/reset'))).toBe(false);
    expect(scritturaConsentita('DELETE', p('rooms/default'))).toBe(false);
  });

  // 19/12/2026, R-A3: la chiave privata WireGuard si rigenera solo da casa.
  test('SC-05 il QR WireGuard: sì da casa (questo proxy), mai fra le scritture del ponte', () => {
    expect(scritturaConsentita('POST', p('wireguard/regenerate-qr'))).toBe(true);
    const elenco = require('@/lib/scritture.json');
    expect(elenco.scritture.some(([, re]: [string, string]) => /wireguard/.test(re))).toBe(false);
  });
});
