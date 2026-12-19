/**
 * NLCommandBar.esito-a-voce.test.tsx — «SPENGO X» SI DICE DOPO L'ESITO
 * (19/12/2026, lettura a ritroso B5)
 *
 * La barra pronunciava la frase di MARIO («Spengo Presa Studio.») appena
 * arrivata, PRIMA di mandare il comando: se poi l'Hub falliva, a voce restava
 * «Spengo…» e l'errore stava solo sullo schermo, che chi parla non guarda.
 *
 *   EV-01  comando fallito → a voce si sente che non è andato, mai «Spengo…»
 *   EV-02  comando confermato dal device → a voce «Spengo Presa Studio.»
 *   EV-03  una domanda (niente da eseguire) si dice subito, come prima
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NLCommandBar from '@/components/brain/NLCommandBar';
import { brainInterpret } from '@/lib/api/brain';
import { executeUiCommand } from '@/lib/api/ui-command';
import { parla } from '@/lib/voce';

jest.mock('@/lib/api/brain', () => ({ brainInterpret: jest.fn(), brainDiagnose: jest.fn() }));
jest.mock('@/lib/api/ui-command', () => {
  const vero = jest.requireActual('@/lib/api/ui-command');
  return { ...vero, executeUiCommand: jest.fn(), executeCompoundPlan: jest.fn(), getExecution: jest.fn(), pollExecution: jest.fn() };
});
jest.mock('@/lib/voce', () => ({ parla: jest.fn(), taci: jest.fn() }));
jest.mock('@/components/brain/ExecutionProgressCard', () => ({ __esModule: true, default: () => null }));

const spegni = {
  dispatchable: true,
  requires_confirmation: false,
  risk: 'low',
  action: 'turn_off',
  target: { device_id: 'ps' },
  parameters: {},
  commands: [],
  _v2: { explanation: 'Spengo Presa Studio.' },
};

async function manda(frase: string) {
  render(<NLCommandBar projectId="test" />);
  const campo = screen.getByPlaceholderText('es. accendi la luce del soggiorno');
  fireEvent.change(campo, { target: { value: frase } });
  fireEvent.keyDown(campo, { key: 'Enter' });
}

describe('NLCommandBar — l\'esito si dice a voce', () => {
  afterEach(() => jest.clearAllMocks());

  it('EV-01 comando fallito: a voce non «Spengo…», ma che non è andato', async () => {
    (brainInterpret as jest.Mock).mockResolvedValue(spegni);
    (executeUiCommand as jest.Mock).mockRejectedValue(new Error('502 Bad Gateway'));
    await manda('spegni la presa');
    await waitFor(() => expect(parla).toHaveBeenCalled());
    const detto = (parla as jest.Mock).mock.calls.map((c) => c[0]);
    expect(detto.some((f) => /Spengo/.test(String(f)))).toBe(false);
    expect(detto.some((f) => /non so se il comando è arrivato/.test(String(f)))).toBe(true);
  });

  it('EV-02 confermato dal device: «Spengo Presa Studio.»', async () => {
    (brainInterpret as jest.Mock).mockResolvedValue(spegni);
    (executeUiCommand as jest.Mock).mockResolvedValue({ status: 'executed', conferma: 'device' });
    await manda('spegni la presa');
    await waitFor(() => expect(parla).toHaveBeenCalledWith('Spengo Presa Studio.'));
  });

  it('EV-03 una domanda si dice subito', async () => {
    (brainInterpret as jest.Mock).mockResolvedValue({ dispatchable: false, commands: [], _v2: { question: 'Cosa vuoi spegnere?' } });
    await manda('spegni');
    await waitFor(() => expect(parla).toHaveBeenCalledWith('Cosa vuoi spegnere?'));
    expect(executeUiCommand).not.toHaveBeenCalled();
  });
});
