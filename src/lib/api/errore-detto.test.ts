/**
 * errore-detto.test.ts — UN ERRORE SI MOSTRA A UNA PERSONA (19/12/2026,
 * lettura a ritroso D2)
 *
 *   ED-01  «timeout after 5000ms», «Bad Gateway», codici: parole di tutti
 *   ED-02  un messaggio già in italiano (di MARIO o dell'Hub) resta com'è
 *   ED-03  un id di device non si mostra mai
 */
import { erroreDetto } from '@/lib/api/client';

describe('erroreDetto', () => {
  it('ED-01 il tecnico diventa italiano', () => {
    for (const [m, s] of [['timeout after 5000ms', 502], ['Bad Gateway', 502], ['HUB_COMMAND_FAILED', 500], ['fetch failed', 0]] as const) {
      const d = erroreDetto(m, s);
      expect(d).not.toMatch(/timeout|Gateway|HUB_|fetch/);
      expect(d).toMatch(/non so se il comando è arrivato/);
    }
    expect(erroreDetto('Forbidden', 403)).toBe('Non hai il permesso per farlo.');
  });

  it('ED-02 le frasi di MARIO restano', () => {
    const m = "L'Hub non ha risposto in 10 s: non so se il comando è arrivato.";
    expect(erroreDetto(m, 502)).toBe(m);
  });

  it('ED-03 mai un id', () => {
    const d = erroreDetto('Il dispositivo 84ced34a-ec8f-4e6c-a90f-b40c7e02c606 non risponde', 502);
    expect(d).not.toMatch(/84ced34a/);
    expect(d).toMatch(/un dispositivo/);
  });
});
