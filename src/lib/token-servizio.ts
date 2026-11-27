/**
 * token-servizio.ts — il token tecnico dell'Hub (`HUB_TOKEN`), e DOVE vale.
 *
 * Per l'Hub `HUB_TOKEN` è admin **e** canale di esecuzione: chi lo ha comanda
 * la casa. Fino al 27/11/2026 la PWA del VPS lo teneva nel suo .env e lo
 * mandava attraverso il ponte: il VPS poteva comandare la casa senza MARIO.
 *
 * Ora vale SOLO nella PWA di casa, sul Pi, accanto all'Hub. Dal ponte
 * (`REMOTE_BRIDGE_URL`) viaggia soltanto il login della persona, e l'Hub
 * decide cosa quella persona può fare: il VPS trasporta, non comanda.
 *
 * È l'unico punto della PWA che legge `HUB_TOKEN` (lo controlla
 * `token-servizio.test.ts`).
 */
export function tokenServizio(): string {
  if (process.env.REMOTE_BRIDGE_URL) return '';
  return process.env.HUB_TOKEN || '';
}
