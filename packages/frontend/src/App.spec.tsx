import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { criarBancoMemoria } from '@/legado/banco-memoria';

const ADMIN = 'ana.admin@exemplo.gov.br';

const { banco } = vi.hoisted(() => ({ banco: { atual: null as ReturnType<typeof criarBancoMemoria> | null } }));
vi.mock('@/lib/banco-rayfin', async () => {
  const { criarBancoMemoria: criar } = await import('@/legado/banco-memoria');
  banco.atual = criar();
  return { bancoRayfin: banco.atual };
});

import App from '@/App';

// Escala já configurada, com a Ana como administradora
async function configurar() {
  const b = banco.atual!;
  await b.criar('Servidor', {
    nome: 'Ana', email: ADMIN, diretoria: 'D1', ativo: true, papel: 'admin',
    participa_rodizio: true, eh_substituto_eventual: false, tem_funcao_comissionada: false, eh_mae_pai_rn: false,
  });
  await b.criar('Configuracao', { chave: 'configurado_em', valor: '2026-01-05T12:00:00.000Z' });
}

describe('App', () => {
  beforeEach(() => {
    window.location.hash = '';
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    const b = banco.atual!;
    for (const tabela of Object.keys(b.tabelas)) delete b.tabelas[tabela];
    b.emailAtual = ADMIN;
  });

  it('abre a escala com o menu de administrador para quem é administrador', async () => {
    await configurar();
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Escala TTT' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Configurações' })).toBeVisible();
    expect((await screen.findAllByText('Ana')).length).toBeGreaterThan(0);
  });

  it('abre a tela pedida no endereço', async () => {
    await configurar();
    window.location.hash = '#/perfil';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Ana' })).toBeVisible();
    expect(screen.getByText(/Administrador da escala/)).toBeVisible();
  });

  it('no primeiro acesso pede a configuração inicial e depois abre o cadastro de servidores', async () => {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Configuração inicial da escala' })).toBeVisible();

    fireEvent.change(screen.getByLabelText('Seu nome *'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Diretorias da unidade *'), { target: { value: 'GAB, D1, D2' } });
    fireEvent.change(screen.getByLabelText('Sua diretoria *'), { target: { value: 'D1' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Concluir e virar administrador' })));

    expect(await screen.findByRole('heading', { name: 'Servidores' })).toBeVisible();
    expect(await screen.findByText('Admin')).toBeVisible();
    expect(window.location.hash).toBe('#/servidores');
  });

  it('avisa quem entrou mas ainda não foi cadastrado', async () => {
    await configurar();
    banco.atual!.emailAtual = 'outra.pessoa@exemplo.gov.br';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Você ainda não está na escala' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Escala TTT' })).toBeNull();
  });
});
