/**
 * scritture.ts — le scritture che il proxy della PWA (`app/api/hub/[...path]`)
 * lascia passare verso l'Hub. Sta qui e non nella rotta perché si possa
 * provare (`scritture.test.ts`): una rotta di Next non esporta altro.
 */

/**
 * Le sole scritture che la PWA fa verso l'Hub (metodo + percorso). Tutto il
 * resto risponde 405. Ognuna viaggia con il JWT della persona (`authPer`), e
 * l'Hub controlla il ruolo: questo elenco dice *cosa* la PWA può chiedere,
 * l'Hub *chi* può farlo.
 *
 * L'elenco sta in `scritture.json` dal 27/11/2026, perché lo legge anche il
 * ponte sul Pi (mario-remote-bridge/client.js): se il VPS fosse preso, la
 * regola la fa rispettare il Pi, non chi l'ha violata. Un elenco, due lettori.
 *
 * Cosa c'è: login, refresh e logout · il telefono che si iscrive alle notifiche
 * e la prova · notifiche lette · nome e stanza di un device · ritirare un
 * device («non c'è più») · aggiungere un device e annullare l'aggiunta ·
 * SmartStart e togliere dalla rete Z-Wave · stanze (nuova, rinominare,
 * eliminare — 13/11/2026: mancava —, device dentro e fuori) · utenti (solo
 * admin, lo dice l'Hub) · posizione del meteo · contatto SOS della casa
 * (7/11/2026) · accesso da fuori (solo admin) · IL modo della casa,
 * l'allarme · i preferiti di chi è entrato (14/11/2026).
 *
 * NON ci sono, e non per svista:
 *   - `devices/:id/command`, `command`: un device lo comanda solo il Brain
 *     (`/api/brain/*`), e l'Hub li chiude comunque col canale di esecuzione;
 *   - `projects/:id/mode`: il modo della casa è UNO, lo stato dell'allarme
 *     (`security/state`). Il modo del progetto è tolto dall'Hub
 *     (21/10/2026, «fuori casa = allarme inserito», decisione di Romeo);
 *   - il resto di `zwave/`: `zwave/reset` CANCELLA la rete Z-Wave, e i
 *     parametri dei nodi non li tocca nessuna pagina. Passano solo i tre
 *     percorsi che la PWA usa (24/10/2026: fino ad allora `zwave/.+`).
 *
 * `devices/:id` è la risorsa device e basta (nome e stanza): fino al 29/09
 * bastava `path[0] === 'devices'`, e passava anche `devices/:id/command`.
 */
import elenco from './scritture.json';

// Più quelle SOLO DI CASA (`solo_in_casa`): le ammette questo proxy, non il ponte
// del VPS, che legge soltanto `scritture` (19/12/2026, la chiave WireGuard).
const _coppie = (x: unknown) => (Array.isArray(x) ? x : []) as Array<[string, string]>;
export const SCRITTURE: Array<[string, RegExp]> = [
  ..._coppie(elenco.scritture),
  ..._coppie((elenco as { solo_in_casa?: unknown }).solo_in_casa),
].map(([m, re]) => [m, new RegExp(re)]);

export function scritturaConsentita(method: string, path: string[]): boolean {
  const p = path.join('/');
  return SCRITTURE.some(([m, re]) => m === method && re.test(p));
}
