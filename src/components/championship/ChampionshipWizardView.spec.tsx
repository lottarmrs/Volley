import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserRouter } from 'react-router';
import { ChampionshipWizardView } from './ChampionshipWizardView';

const { spies, navigateSpy } = vi.hoisted(() => ({
  spies: {
    createOnline: vi.fn(),
  },
  navigateSpy: vi.fn(),
}));

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

const { administradas } = vi.hoisted(() => ({ administradas: { ids: ['comm-1'] as string[] } }));

vi.mock('../../hooks/useCommunitiesWithCapability', () => ({
  useCommunitiesWithCapability: () => ({
    allowedIds: new Set(administradas.ids),
    pending: false,
  }),
}));

vi.mock('../../app/shellContext', () => ({
  useShell: () => ({
    comm: { communities: [{ id: 'comm-1', name: 'Vôlei de Terça' }] },
    play: {
      players: [
        { id: 'p1', nome: 'Ana Silva', apelido: 'Ana' },
        { id: 'p2', nome: 'Bruno Costa', apelido: 'Bruno' },
      ],
    },
    championships: spies,
  }),
}));

function renderWizard() {
  return render(
    <BrowserRouter>
      <ChampionshipWizardView />
    </BrowserRouter>,
  );
}

/** Passo 1 -> 4 pelo caminho feliz, com a liga nomeada. */
async function irAteRevisao(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByPlaceholderText('Ex: Liga da Primavera 2026'), 'Liga da Primavera');
  await user.click(screen.getByRole('button', { name: /próximo: pontuação/i }));
  await user.click(screen.getByRole('button', { name: /próximo: times & capitães/i }));
  await user.click(screen.getByRole('button', { name: /próximo: revisão & calendário/i }));
}

describe('ChampionshipWizardView', () => {
  beforeEach(() => {
    spies.createOnline.mockReset();
    spies.createOnline.mockResolvedValue({
      ok: true,
      value: {
        championship: { id: 'champ-cloud-1', name: 'Liga da Primavera' },
        teams: [],
        rounds: [],
      },
    });
    navigateSpy.mockClear();
  });

  it('renders step 1 form fields for basic info', () => {
    renderWizard();
    expect(screen.getByText('Criar Nova Liga')).toBeTruthy();
    expect(screen.getByPlaceholderText('Ex: Liga da Primavera 2026')).toBeTruthy();
  });

  it('trava o avanço enquanto a liga não tem nome', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard();

    const proximo = screen.getByRole('button', { name: /próximo: pontuação/i });
    expect(proximo).toHaveProperty('disabled', true);

    await user.type(screen.getByPlaceholderText('Ex: Liga da Primavera 2026'), 'Liga de Ouro');
    expect(proximo).toHaveProperty('disabled', false);
  });

  it('percorre os quatro passos até a revisão', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard();

    await irAteRevisao(user);

    expect(screen.getByText(/Passo 4: Revisão Geral e Calendário/i)).toBeTruthy();
    expect(screen.getByText(/Prévia das Rodadas Geradas/i)).toBeTruthy();
  });

  it('o capitão é escolhido por teclado depois que o atleta entra na equipe', async () => {
    const user = userEvent.setup({ delay: null });
    renderWizard();

    await user.type(screen.getByPlaceholderText('Ex: Liga da Primavera 2026'), 'Liga de Ouro');
    await user.click(screen.getByRole('button', { name: /próximo: pontuação/i }));
    await user.click(screen.getByRole('button', { name: /próximo: times & capitães/i }));

    // Sem seleção não existe botão de capitão: ele só aparece para atleta escalado.
    expect(screen.queryByRole('button', { name: /capitão da/i })).toBeNull();

    const [anaNaEquipeA] = screen.getAllByRole('button', { name: 'Ana' });
    await user.click(anaNaEquipeA);
    expect(anaNaEquipeA.getAttribute('aria-pressed')).toBe('true');

    const capitao = screen.getAllByRole('button', { name: /capitão da/i })[0];
    expect(capitao.getAttribute('aria-pressed')).toBe('false');

    capitao.focus();
    await user.keyboard('{Enter}');
    expect(capitao.getAttribute('aria-pressed')).toBe('true');
  });

  it('mostra o motivo quando createOnline recusa e não navega', async () => {
    const user = userEvent.setup({ delay: null });
    spies.createOnline.mockResolvedValueOnce({
      ok: false,
      error: {
        kind: 'product',
        code: 'invalid_input',
        message: 'A recorrência informada não cobre todas as rodadas da liga.',
      },
    });
    renderWizard();

    await irAteRevisao(user);
    await user.click(screen.getByRole('button', { name: /lançar liga e gerar rodadas/i }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/não cobre todas as rodadas/i);
    expect(spies.createOnline).toHaveBeenCalledTimes(1);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('desabilita o botão enquanto salva via createOnline e navega após confirmar', async () => {
    const user = userEvent.setup({ delay: null });
    let resolveSave!: (value: unknown) => void;
    spies.createOnline.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    renderWizard();

    await user.type(screen.getByPlaceholderText('Ex: Liga da Primavera 2026'), 'Liga da Primavera');
    await user.click(screen.getByRole('button', { name: /próximo: pontuação/i }));
    await user.click(screen.getByRole('button', { name: /próximo: times & capitães/i }));
    const [anaNaEquipeA] = screen.getAllByRole('button', { name: 'Ana' });
    await user.click(anaNaEquipeA);
    await user.click(screen.getAllByRole('button', { name: /capitão da/i })[0]);
    await user.click(screen.getByRole('button', { name: /próximo: revisão & calendário/i }));

    await user.click(screen.getByRole('button', { name: /lançar liga e gerar rodadas/i }));

    const botaoSalvando = screen.getByRole('button', { name: /salvando liga/i });
    expect(botaoSalvando).toHaveProperty('disabled', true);
    expect(navigateSpy).not.toHaveBeenCalled();

    expect(spies.createOnline).toHaveBeenCalledTimes(1);
    const [input, teamCaptains] = spies.createOnline.mock.calls[0] as [
      {
        communityId: string;
        name: string;
        teams: { id: string; name: string; playerIds: string[] }[];
      },
      Record<string, string | undefined>,
    ];
    expect(input.communityId).toBe('comm-1');
    expect(input.name).toBe('Liga da Primavera');
    expect(input.teams).toHaveLength(2);
    expect(teamCaptains[input.teams[0].id]).toBe('p1');

    resolveSave({
      ok: true,
      value: {
        championship: { id: 'champ-cloud-99', name: 'Liga da Primavera' },
        teams: [],
        rounds: [],
      },
    });

    await waitFor(() => {
      expect(navigateSpy).toHaveBeenCalledWith('/ligas/champ-cloud-99');
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem comunidade administrada, diz que nao da para criar liga', () => {
    administradas.ids = [];
    renderWizard();
    expect(
      screen.getByText('Você não administra nenhuma comunidade para criar uma liga.'),
    ).toBeTruthy();
    administradas.ids = ['comm-1'];
  });
});
