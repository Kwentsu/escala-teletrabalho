import { beforeEach, describe, expect, it } from 'vitest';

import { apiFetch } from './api';
import { criarBancoMemoria } from './banco-memoria';
import { usarBanco } from './dados';

type Banco = ReturnType<typeof criarBancoMemoria>;

const ADMIN = 'ana.admin@exemplo.gov.br';
const USUARIO = 'fulano@exemplo.gov.br';

async function chamar(url: string, method = 'GET', body?: unknown) {
  const res = await apiFetch(url, body === undefined ? { method } : { method, body: JSON.stringify(body) });
  return { status: res.status, ok: res.ok, data: await res.json() };
}

const semExcecoes = { ativo: true, participa_rodizio: true, eh_substituto_eventual: false, tem_funcao_comissionada: false, eh_mae_pai_rn: false };

// Uma escala já configurada: Ana (administradora, D1) e Fulano (D2), com férias e uma semana de TTT do Fulano
async function semear(banco: Banco) {
  const ferias = await banco.criar('TipoEvento', { codigo: 'FERIAS', nome: 'Férias', libera_vaga: true });
  const fc = await banco.criar('TipoEvento', { codigo: 'FC', nome: 'Função (Especialista/Cac)', libera_vaga: false });
  const ana = await banco.criar('Servidor', { nome: 'Ana', email: ADMIN, diretoria: 'D1', papel: 'admin', ...semExcecoes });
  const fulano = await banco.criar('Servidor', { nome: 'Fulano', email: USUARIO, diretoria: 'D2', papel: 'usuario', ...semExcecoes });
  await banco.criar('Evento', {
    servidor_id: fulano.id, servidor_email: USUARIO, tipo_evento_id: ferias.id,
    data_inicio: '2026-03-02', data_fim: '2026-03-27', observacao: null, ordem: 0,
  });
  await banco.criar('Alocacao', {
    servidor_id: fulano.id, servidor_email: USUARIO, semana_inicio: '2026-02-02',
    tipo: 'TTT', lancado_grh: false, confirmacao: 'confirmado', ordem: 0,
  });
  await banco.criar('Configuracao', { chave: 'limite_ttt', valor: '6' });
  await banco.criar('Configuracao', { chave: 'configurado_em', valor: '2026-01-05T12:00:00.000Z' });
  return { ana: ana.id, fulano: fulano.id, ferias: ferias.id, fc: fc.id };
}

let banco: Banco;
let ids: Awaited<ReturnType<typeof semear>>;

beforeEach(async () => {
  banco = criarBancoMemoria({ email: ADMIN });
  usarBanco(banco);
  ids = await semear(banco);
});

describe('configuração inicial', () => {
  const dados = { nome: 'Nova Pessoa', diretorias: 'GAB, D1 ,D1,', diretoria: 'D1', limite_ttt: '5', participa_rodizio: true };

  beforeEach(() => {
    banco = criarBancoMemoria({ email: 'Nova.Pessoa@exemplo.gov.br' });
    usarBanco(banco);
  });

  it('num banco vazio, quem conclui a configuração vira administrador', async () => {
    expect((await chamar('/api/setup')).data).toEqual({ configurado: false });

    const r = await chamar('/api/setup', 'POST', dados);
    expect(r.status).toBe(200);
    expect((await chamar('/api/setup')).data).toEqual({ configurado: true });

    const sessao = await chamar('/api/auth/check');
    expect(sessao.data.servidor).toMatchObject({ nome: 'Nova Pessoa', email: 'nova.pessoa@exemplo.gov.br', diretoria: 'D1', papel: 'admin' });
    const tipos = (await banco.listar('TipoEvento')).map(t => t.codigo);
    expect(tipos).toHaveLength(12);
    expect(tipos).toEqual(expect.arrayContaining(['FERIAS', 'SUBS', 'FC', 'PEDAGIO', 'MAE_PAI_RN', 'OUTRA_EXC']));
    const config = (await chamar('/api/config')).data;
    expect(config).toMatchObject({ diretorias: 'GAB, D1', limite_ttt: '5' });
    expect(config.semestre_inicio).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('confere os dados e não deixa configurar duas vezes', async () => {
    expect((await chamar('/api/setup', 'POST', { ...dados, diretorias: 'DIRETORIA-GRANDE' })).status).toBe(400);
    expect((await chamar('/api/setup', 'POST', { ...dados, diretoria: 'D9' })).status).toBe(400);
    expect((await chamar('/api/setup', 'POST', { ...dados, nome: ' ' })).status).toBe(400);
    expect(await banco.listar('Servidor')).toHaveLength(0);

    expect((await chamar('/api/setup', 'POST', dados)).status).toBe(200);
    expect((await chamar('/api/setup', 'POST', dados)).status).toBe(409);
    expect(await banco.listar('TipoEvento')).toHaveLength(12);
  });
});

describe('administradores', () => {
  it('não deixa a escala ficar sem administrador ativo', async () => {
    expect((await chamar(`/api/servidores/${ids.ana}`, 'PUT', { papel: 'usuario' })).status).toBe(400);
    expect((await chamar(`/api/servidores/${ids.ana}`, 'PUT', { ativo: false })).status).toBe(400);
    expect((await chamar(`/api/servidores/${ids.ana}`, 'DELETE')).status).toBe(400);

    expect((await chamar(`/api/servidores/${ids.fulano}`, 'PUT', { papel: 'admin' })).status).toBe(200);
    expect((await chamar(`/api/servidores/${ids.ana}`, 'PUT', { papel: 'usuario' })).status).toBe(200);
    expect((await chamar('/api/auth/check')).data.servidor.papel).toBe('usuario');
    banco.emailAtual = USUARIO;
    expect((await chamar('/api/auth/check')).data.servidor.papel).toBe('admin');
  });

  it('administrador precisa ter email', async () => {
    const r = await chamar('/api/servidores', 'POST', { nome: 'Sem Email', diretoria: 'D1', papel: 'admin' });
    expect(r.status).toBe(400);
    expect(r.data.error).toBe('Para ser administrador, o servidor precisa ter email.');
  });
});

describe('sessão', () => {
  it('identifica o servidor pelo email do Fabric e o papel pelo cadastro', async () => {
    const admin = await chamar('/api/auth/check');
    expect(admin.data.servidor).toMatchObject({ id: ids.ana, nome: 'Ana', papel: 'admin' });
    banco.emailAtual = 'FULANO@exemplo.gov.br';
    const usuario = await chamar('/api/auth/check');
    expect(usuario.data.servidor).toMatchObject({ id: ids.fulano, papel: 'usuario' });
  });
});

describe('/api/eventos', () => {
  it('divide o evento existente quando um novo cai no meio dele', async () => {
    const r = await chamar('/api/eventos', 'POST', {
      servidor_id: ids.fulano, tipo_evento_id: ids.fc, data_inicio: '2026-03-09', data_fim: '2026-03-13',
    });
    expect(r.status).toBe(200);
    const eventos = (await chamar(`/api/eventos?servidor_id=${ids.fulano}`)).data;
    expect(eventos.map((e: { data_inicio: string; data_fim: string; tipo_codigo: string }) => [e.data_inicio, e.data_fim, e.tipo_codigo])).toEqual([
      ['2026-03-14', '2026-03-27', 'FERIAS'],
      ['2026-03-09', '2026-03-13', 'FC'],
      ['2026-03-02', '2026-03-08', 'FERIAS'],
    ]);
    expect(eventos.every((e: { servidor_email: string }) => e.servidor_email === USUARIO)).toBe(true);
  });

  it('remove só uma semana de um evento longo', async () => {
    const [evento] = await banco.listar('Evento');
    await chamar(`/api/eventos/${evento.id}?semana_inicio=2026-03-09&semana_fim=2026-03-13`, 'DELETE');
    const eventos = (await chamar('/api/eventos')).data;
    expect(eventos.map((e: { data_inicio: string; data_fim: string }) => [e.data_inicio, e.data_fim])).toEqual([
      ['2026-03-14', '2026-03-27'],
      ['2026-03-02', '2026-03-08'],
    ]);
  });

  it('não deixa um usuário criar evento para outra pessoa', async () => {
    banco.emailAtual = USUARIO;
    const r = await chamar('/api/eventos', 'POST', {
      servidor_id: ids.ana, tipo_evento_id: ids.ferias, data_inicio: '2026-04-06', data_fim: '2026-04-10',
    });
    expect(r.status).toBe(403);
    expect(r.data.error).toBe('Sem permissão para criar evento para outro servidor');
  });
});

describe('/api/alocacoes', () => {
  it('registra TTT como intenção pendente e regrava a mesma semana sem duplicar', async () => {
    banco.emailAtual = USUARIO;
    const r = await chamar('/api/alocacoes', 'POST', { servidor_id: ids.fulano, semana_inicio: '2026-02-02', tipo: 'TTT' });
    expect(r.status).toBe(201);
    expect(r.data).toEqual({ message: 'Intenção TTT registrada como pendente', pendente: true });
    const alocacoes = (await banco.listar('Alocacao')).filter(a => a.semana_inicio === '2026-02-02');
    expect(alocacoes).toHaveLength(1);
    expect(alocacoes[0]).toMatchObject({ confirmacao: 'pendente', motivo_negacao: null });
  });

  it('só o admin confirma ou nega intenções, e negar exige motivo', async () => {
    await chamar('/api/alocacoes', 'POST', { servidor_id: ids.fulano, semana_inicio: '2026-02-09', tipo: 'TTT' });
    expect((await chamar('/api/alocacoes/confirmar', 'POST', { servidor_id: ids.fulano, acao: 'negar' })).status).toBe(400);
    const r = await chamar('/api/alocacoes/confirmar', 'POST', { servidor_id: ids.fulano, acao: 'negar', motivo_negacao: ' sem vaga ' });
    expect(r.data.message).toBe('1 intenção(ões) negada(s)');
    const negada = (await banco.listar('Alocacao')).find(a => a.semana_inicio === '2026-02-09');
    expect(negada).toMatchObject({ confirmacao: 'negado', motivo_negacao: 'sem vaga' });

    banco.emailAtual = USUARIO;
    const negado = await chamar('/api/alocacoes/confirmar', 'POST', { alocacao_id: negada!.id, acao: 'confirmar' });
    expect(negado.status).toBe(403);
  });

  it('aplica uma proposta guardando o retrato e desfaz voltando ao que era', async () => {
    const antes = await banco.listar('Alocacao');
    await chamar('/api/alocacoes/proposta/aplicar', 'POST', {
      data_inicio: '2026-02-02',
      data_fim: '2026-02-13',
      alocacoes: [
        { servidor_id: ids.ana, semana_inicio: '2026-02-02', tipo: 'TTT' },
        { servidor_id: ids.fulano, semana_inicio: '2026-02-09', tipo: 'PARCIAL' },
      ],
    });
    const aplicadas = await banco.listar('Alocacao');
    expect(aplicadas.map(a => [a.servidor_id, a.semana_inicio, a.tipo]).sort()).toEqual(
      [[ids.ana, '2026-02-02', 'TTT'], [ids.fulano, '2026-02-09', 'PARCIAL']].sort()
    );
    expect((await chamar('/api/alocacoes/proposta')).data.temSnapshot).toBe(true);

    await chamar('/api/alocacoes/proposta/reverter', 'POST', {});
    const depois = await banco.listar('Alocacao');
    expect(depois.map(a => [a.servidor_id, a.semana_inicio, a.tipo, a.confirmacao])).toEqual(
      antes.map(a => [a.servidor_id, a.semana_inicio, a.tipo, a.confirmacao])
    );
    expect((await chamar('/api/alocacoes/proposta')).data.temSnapshot).toBe(false);
  });
});

describe('/api/servidores', () => {
  it('ao trocar o email, os eventos e alocações passam a ser do novo email', async () => {
    await chamar(`/api/servidores/${ids.fulano}`, 'PUT', { email: 'Novo@exemplo.gov.br' });
    const eventos = await banco.listar('Evento');
    const alocacoes = await banco.listar('Alocacao');
    expect([...eventos, ...alocacoes].every(l => l.servidor_email === 'novo@exemplo.gov.br')).toBe(true);
  });

  it('remover um servidor remove também os eventos e alocações dele', async () => {
    await chamar(`/api/servidores/${ids.fulano}`, 'DELETE');
    expect(await banco.listar('Evento')).toHaveLength(0);
    expect(await banco.listar('Alocacao')).toHaveLength(0);
  });
});
