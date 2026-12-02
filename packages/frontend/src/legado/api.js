// As rotas de app/api/** do app Next.js, portadas para rodar no navegador sobre as tabelas do Fabric.
//
// As páginas continuam chamando as mesmas URLs ('/api/eventos', '/api/alocacoes/grid', ...):
// trocou-se só `fetch` por `apiFetch`, que devolve um objeto parecido com a Response do fetch
// ({ ok, status, json() }). Regras, validações e mensagens são as mesmas das rotas originais.
//
// Quem pode gravar o quê é garantido também no servidor, pelas regras de acesso das tabelas
// (packages/data/src/entidades.ts). As checagens aqui repetem as das rotas para dar as mesmas
// mensagens de erro na tela.

import { ADMIN_EMAILS, ehAdmin } from '@rayfin-app/shared';

import { calcularGridCompleto, gerarPropostaEscala } from './calculador';
import { erroDiretorias, lerDiretorias } from './diretorias';
import {
  agoraISO,
  atualizar,
  compararCriacao,
  compararTexto,
  criar,
  emailUsuario,
  emLotes,
  lerAlocacoes,
  lerConfiguracoes,
  lerServidores,
  lerTiposEvento,
  listar,
  remover,
  sair
} from './dados';
import { hojeISO, lerSemestres, semestreDaData } from './semestres';

class ErroHttp extends Error {
  constructor(status, corpo) {
    super(corpo?.error || corpo?.message || `HTTP ${status}`);
    this.status = status;
    this.corpo = corpo;
  }
}

const erro = (status, mensagem) => new ErroHttp(status, { error: mensagem });

function resposta(status, corpo) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => corpo
  };
}

// ---------------------------------------------------------------------------
// Sessão: quem entrou pelo Fabric, ligado ao cadastro de servidores pelo email
// ---------------------------------------------------------------------------

function normalizarEmail(email) {
  return email ? String(email).trim().toLowerCase() : null;
}

async function getSession() {
  const email = normalizarEmail(await emailUsuario());
  if (!email) return null;
  const servidores = await listar('Servidor');
  const servidor = servidores.find(s => s.ativo !== false && normalizarEmail(s.email) === email);
  return {
    authenticated: true,
    servidor_id: servidor?.id ?? null,
    nome: servidor?.nome ?? email,
    email,
    diretoria: servidor?.diretoria ?? '—',
    // Administrador: marcado no cadastro (coluna papel) ou listado em admins.ts
    papel: ehAdmin(email) || servidor?.papel === 'admin' ? 'admin' : 'usuario'
  };
}

async function exigirAdmin(mensagem = 'Sem permissão') {
  const session = await getSession();
  if (!session || session.papel !== 'admin') throw erro(403, mensagem);
  return session;
}

async function exigirLogin() {
  const session = await getSession();
  if (!session) throw erro(401, 'Não autenticado');
  return session;
}

// ---------------------------------------------------------------------------
// Utilidades de data (equivalentes a ::date ± INTERVAL '1 day' no Postgres)
// ---------------------------------------------------------------------------

function soData(valor) {
  if (!valor) return null;
  return String(valor).split('T')[0];
}

function somarDias(iso, dias) {
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a, m - 1, d, 12));
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

async function emailDoServidor(servidorId) {
  const servidores = await listar('Servidor');
  const servidor = servidores.find(s => s.id === servidorId);
  if (!servidor) throw erro(400, 'Servidor não encontrado');
  return normalizarEmail(servidor.email);
}

// ---------------------------------------------------------------------------
// /api/auth
// ---------------------------------------------------------------------------

async function authCheck() {
  const session = await getSession();
  if (!session) return { authenticated: false };
  return {
    authenticated: true,
    servidor: {
      id: session.servidor_id,
      nome: session.nome,
      email: session.email,
      diretoria: session.diretoria,
      papel: session.papel
    }
  };
}

async function authLogout() {
  await sair();
  return { success: true };
}

// ---------------------------------------------------------------------------
// /api/config
// ---------------------------------------------------------------------------

// Credenciais legadas que não podem sair pela API
const CHAVES_PRIVADAS = ['usuario', 'senha'];

async function configGet() {
  const config = await lerConfiguracoes();
  for (const chave of CHAVES_PRIVADAS) delete config[chave];
  return config;
}

async function gravarConfiguracoes(configs) {
  const existentes = await listar('Configuracao');
  for (const [chave, valor] of Object.entries(configs)) {
    const linha = existentes.find(c => c.chave === chave);
    if (linha) await atualizar('Configuracao', linha.id, { valor: String(valor) });
    else await criar('Configuracao', { chave, valor: String(valor) });
  }
}

async function configPut(configs) {
  await exigirAdmin();
  await gravarConfiguracoes(configs);
  return { message: 'Configurações atualizadas' };
}

// ---------------------------------------------------------------------------
// /api/setup: configuração inicial, feita por quem abre o app pela primeira vez
// ---------------------------------------------------------------------------

// Tipos de evento da escala. FC, SUBS, PEDAGIO, MAE_PAI_RN e OUTRA_EXC têm regra própria no cálculo.
const TIPOS_PADRAO = [
  { codigo: 'FERIAS', nome: 'Férias', libera_vaga: true },
  { codigo: 'LC', nome: 'Licença Capacitação', libera_vaga: true },
  { codigo: 'LM', nome: 'Licença Maternidade', libera_vaga: true },
  { codigo: 'LP', nome: 'Licença Paternidade', libera_vaga: true },
  { codigo: 'PORTARIA', nome: 'Portaria de Execução', libera_vaga: true },
  { codigo: 'RECESSO', nome: 'Recesso', libera_vaga: true },
  { codigo: 'OUTRO', nome: 'Outro Afastamento', libera_vaga: true },
  { codigo: 'SUBS', nome: 'SUBS (Substituição)', libera_vaga: false },
  { codigo: 'FC', nome: 'Função (Especialista/Cac)', libera_vaga: false },
  { codigo: 'MAE_PAI_RN', nome: 'Mãe/Pai de RN', libera_vaga: false },
  { codigo: 'OUTRA_EXC', nome: 'Outra Exceção', libera_vaga: false },
  { codigo: 'PEDAGIO', nome: 'Pedágio (30 dias parcial)', libera_vaga: false }
];

async function setupGet() {
  const config = await lerConfiguracoes();
  return { configurado: !!config.configurado_em };
}

// Cria os tipos de evento e as configurações e cadastra quem está configurando como administrador.
// Pode ser refeita depois de uma falha no meio: nada é duplicado, e o app só conta como
// configurado no último passo.
async function setupPost(body) {
  const session = await exigirLogin();
  const config = await lerConfiguracoes();
  if (config.configurado_em) throw erro(409, 'O app já foi configurado.');
  if (ADMIN_EMAILS.length && !ehAdmin(session.email)) {
    throw erro(403, 'Só os emails listados em packages/shared/src/admins.ts podem fazer a configuração inicial.');
  }

  const nome = String(body.nome ?? '').trim();
  const diretorias = lerDiretorias(body.diretorias);
  const limite = parseInt(body.limite_ttt, 10);
  if (!nome) throw erro(400, 'Informe o seu nome.');
  const erroDir = erroDiretorias(diretorias);
  if (erroDir) throw erro(400, erroDir);
  if (!diretorias.includes(body.diretoria)) throw erro(400, 'Escolha a sua diretoria.');
  if (!(limite >= 1)) throw erro(400, 'O limite de vagas de TTT precisa ser pelo menos 1.');

  const tipos = await listar('TipoEvento');
  for (const tipo of TIPOS_PADRAO) {
    if (!tipos.some(t => t.codigo === tipo.codigo)) await criar('TipoEvento', tipo);
  }

  // O % de TTT passa a contar do início do semestre atual
  const semestreAtual = semestreDaData(lerSemestres(config.semestres), hojeISO());
  await gravarConfiguracoes({
    limite_ttt: limite,
    diretorias: diretorias.join(', '),
    semestre_inicio: semestreAtual.inicio
  });

  const servidores = await listar('Servidor');
  const jaCadastrado = servidores.find(s => normalizarEmail(s.email) === session.email);
  if (jaCadastrado) {
    await atualizar('Servidor', jaCadastrado.id, { papel: 'admin', ativo: true });
  } else {
    await criar('Servidor', {
      nome,
      email: session.email,
      diretoria: body.diretoria,
      ativo: true,
      eh_substituto_eventual: false,
      tem_funcao_comissionada: false,
      eh_mae_pai_rn: false,
      participa_rodizio: body.participa_rodizio !== false,
      papel: 'admin',
      created_at: agoraISO()
    });
  }

  await gravarConfiguracoes({ configurado_em: agoraISO() });
  return { message: 'App configurado' };
}

// ---------------------------------------------------------------------------
// /api/eventos/tipos
// ---------------------------------------------------------------------------

async function tiposGet() {
  return lerTiposEvento();
}

async function tiposPost({ codigo, nome, libera_vaga = true }) {
  await exigirAdmin();
  if (!codigo || !nome) throw erro(400, 'Código e nome são obrigatórios');
  const tipos = await listar('TipoEvento');
  if (tipos.some(t => t.codigo === codigo.toUpperCase())) throw erro(400, 'Código já existe');
  const novo = await criar('TipoEvento', { codigo: codigo.toUpperCase(), nome, libera_vaga: !!libera_vaga });
  return { id: novo.id };
}

// ---------------------------------------------------------------------------
// /api/eventos
// ---------------------------------------------------------------------------

async function eventosGet(params) {
  const servidorId = params.get('servidor_id');
  const [eventos, servidores, tipos] = await Promise.all([
    listar('Evento'), listar('Servidor'), listar('TipoEvento')
  ]);
  const servidorPorId = new Map(servidores.map(s => [s.id, s]));
  const tipoPorId = new Map(tipos.map(t => [t.id, t]));
  return eventos
    .filter(e => servidorPorId.has(e.servidor_id) && tipoPorId.has(e.tipo_evento_id))
    .filter(e => !servidorId || e.servidor_id === servidorId)
    .map(e => {
      const s = servidorPorId.get(e.servidor_id);
      const t = tipoPorId.get(e.tipo_evento_id);
      return { ...e, servidor_nome: s.nome, diretoria: s.diretoria, tipo_codigo: t.codigo, tipo_nome: t.nome };
    })
    // ORDER BY e.data_inicio DESC
    .sort((a, b) => compararTexto(b.data_inicio, a.data_inicio) || compararCriacao(a, b));
}

async function eventosPost(body) {
  const payload = await exigirLogin();
  const { servidor_id, tipo_evento_id, data_inicio, data_fim, observacao } = body;

  if (!servidor_id || !tipo_evento_id || !data_inicio || !data_fim) {
    throw erro(400, 'Campos obrigatórios faltando');
  }

  // Se não é admin, só pode criar evento para si mesmo
  if (payload.papel !== 'admin' && String(servidor_id) !== String(payload.servidor_id)) {
    throw erro(403, 'Sem permissão para criar evento para outro servidor');
  }

  const inicio = soData(data_inicio);
  const fim = soData(data_fim);
  const servidor_email = await emailDoServidor(servidor_id);

  // Tratar sobreposição com eventos existentes do mesmo servidor
  const eventos = await listar('Evento');
  const overlapping = eventos
    .filter(ev => ev.servidor_id === servidor_id && ev.data_inicio <= fim && ev.data_fim >= inicio)
    .sort(compararCriacao);

  for (const ev of overlapping) {
    const evInicio = ev.data_inicio;
    const evFim = ev.data_fim;

    if (evInicio >= inicio && evFim <= fim) {
      // Evento existente completamente contido no novo → deletar
      await remover('Evento', ev.id);
    } else if (evInicio < inicio && evFim > fim) {
      // Novo evento divide o existente em dois pedaços
      await atualizar('Evento', ev.id, { data_fim: somarDias(inicio, -1) });
      await criar('Evento', {
        servidor_id,
        servidor_email,
        tipo_evento_id: ev.tipo_evento_id,
        data_inicio: somarDias(fim, 1),
        data_fim: evFim,
        observacao: 'Continuação automática',
        created_at: agoraISO()
      });
    } else if (evInicio < inicio) {
      // Novo evento sobrepõe o final do existente → encurtar existente
      await atualizar('Evento', ev.id, { data_fim: somarDias(inicio, -1) });
    } else if (evFim > fim) {
      // Novo evento sobrepõe o início do existente → mover início
      await atualizar('Evento', ev.id, { data_inicio: somarDias(fim, 1) });
    }
  }

  const novo = await criar('Evento', {
    servidor_id,
    servidor_email,
    tipo_evento_id,
    data_inicio: inicio,
    data_fim: fim,
    observacao: observacao ?? null,
    created_at: agoraISO()
  });

  return { id: novo.id, message: 'Evento criado' };
}

async function buscarEventoDoUsuario(id, payload, verbo) {
  const eventos = await listar('Evento');
  const evento = eventos.find(e => e.id === id);
  // Se não é admin, verificar se o evento pertence ao usuário
  if (payload.papel !== 'admin') {
    if (!evento) throw erro(404, 'Evento não encontrado');
    if (String(evento.servidor_id) !== String(payload.servidor_id)) {
      throw erro(403, `Sem permissão para ${verbo} evento de outro servidor`);
    }
  }
  return evento;
}

async function eventoDelete(id, params) {
  const payload = await exigirLogin();
  const evento = await buscarEventoDoUsuario(id, payload, 'remover');

  // Suporte a remoção parcial: se receber semana_inicio e semana_fim, faz split
  const semanaInicio = params.get('semana_inicio');
  const semanaFim = params.get('semana_fim');

  if (semanaInicio && semanaFim) {
    if (!evento) throw erro(404, 'Evento não encontrado');
    const evInicio = evento.data_inicio;
    const evFim = evento.data_fim;

    if (evInicio >= semanaInicio && evFim <= semanaFim) {
      // Evento completamente contido → deletar tudo
      await remover('Evento', id);
    } else if (evInicio < semanaInicio && evFim > semanaFim) {
      // Split em dois: atualizar existente para "antes", criar "depois"
      await atualizar('Evento', id, { data_fim: somarDias(semanaInicio, -1) });
      await criar('Evento', {
        servidor_id: evento.servidor_id,
        servidor_email: evento.servidor_email ?? null,
        tipo_evento_id: evento.tipo_evento_id,
        data_inicio: somarDias(semanaFim, 1),
        data_fim: evFim,
        observacao: evento.observacao || 'Continuação automática',
        created_at: agoraISO()
      });
    } else if (evInicio < semanaInicio) {
      // Encurtar final
      await atualizar('Evento', id, { data_fim: somarDias(semanaInicio, -1) });
    } else if (evFim > semanaFim) {
      // Mover início
      await atualizar('Evento', id, { data_inicio: somarDias(semanaFim, 1) });
    }
  } else if (evento) {
    await remover('Evento', id);
  }

  return { message: 'Evento removido' };
}

async function eventoPut(id, body) {
  const payload = await exigirLogin();
  const evento = await buscarEventoDoUsuario(id, payload, 'alterar');
  if (!evento) return { message: 'Evento atualizado' };

  const { tipo_evento_id, data_inicio, data_fim, observacao } = body;
  await atualizar('Evento', id, {
    tipo_evento_id: tipo_evento_id ?? evento.tipo_evento_id,
    data_inicio: soData(data_inicio) ?? evento.data_inicio,
    data_fim: soData(data_fim) ?? evento.data_fim,
    observacao: observacao ?? null
  });
  return { message: 'Evento atualizado' };
}

// ---------------------------------------------------------------------------
// /api/servidores
// ---------------------------------------------------------------------------

async function servidoresGet() {
  await exigirLogin();
  return lerServidores();
}

const papelValido = papel => (papel === 'admin' ? 'admin' : 'usuario');
const ehAdminAtivo = s => s.papel === 'admin' && s.ativo !== false;

// Sem administrador ativo ninguém mais consegue cadastrar servidores nem confirmar intenções
async function exigirOutroAdmin(id) {
  const servidores = await listar('Servidor');
  if (!servidores.some(s => s.id !== id && ehAdminAtivo(s))) {
    throw erro(400, 'A escala precisa de pelo menos um administrador ativo. Marque outra pessoa como administradora antes.');
  }
}

async function servidoresPost(body) {
  await exigirAdmin();
  const {
    nome,
    email = null,
    diretoria,
    eh_substituto_eventual = false,
    tem_funcao_comissionada = false,
    eh_mae_pai_rn = false,
    outra_excecao = null,
    participa_rodizio = true,
    motivo_nao_rodizio = null,
    prioridade_outros = null,
    data_fim_estagio: rawDataFimEstagio = null,
    papel = 'usuario'
  } = body;
  const data_fim_estagio = rawDataFimEstagio || null;

  if (!nome || !diretoria) throw erro(400, 'Nome e diretoria são obrigatórios');
  if (papelValido(papel) === 'admin' && !normalizarEmail(email)) {
    throw erro(400, 'Para ser administrador, o servidor precisa ter email.');
  }

  const novo = await criar('Servidor', {
    nome,
    email: normalizarEmail(email),
    diretoria,
    ativo: true,
    eh_substituto_eventual: !!eh_substituto_eventual,
    tem_funcao_comissionada: !!tem_funcao_comissionada,
    eh_mae_pai_rn: !!eh_mae_pai_rn,
    outra_excecao,
    participa_rodizio: !!participa_rodizio,
    motivo_nao_rodizio,
    prioridade_outros,
    data_fim_estagio,
    papel: papelValido(papel),
    created_at: agoraISO()
  });

  return { id: novo.id, message: 'Servidor criado' };
}

async function servidorGet(id) {
  await exigirLogin();
  const servidores = await listar('Servidor');
  const servidor = servidores.find(s => s.id === id);
  if (!servidor) throw erro(404, 'Servidor não encontrado');
  return servidor;
}

async function servidorPut(id, body) {
  await exigirAdmin();
  const { nome, email, diretoria, titulo, ativo, eh_substituto_eventual, tem_funcao_comissionada, eh_mae_pai_rn, outra_excecao, participa_rodizio, motivo_nao_rodizio, prioridade_outros, data_fim_estagio: rawDataFimEstagio, papel } = body;
  const data_fim_estagio = rawDataFimEstagio || null;

  const servidores = await listar('Servidor');
  const existe = servidores.find(s => s.id === id);
  if (!existe) throw erro(404, 'Servidor não encontrado');

  // COALESCE(novo, atual) nos campos que a rota antiga preservava quando vinham vazios
  const novoEmail = email != null ? normalizarEmail(email) : existe.email;
  const novoPapel = papel != null ? papelValido(papel) : papelValido(existe.papel);
  const novoAtivo = ativo ?? existe.ativo;
  if (novoPapel === 'admin' && !novoEmail) throw erro(400, 'Para ser administrador, o servidor precisa ter email.');
  if (ehAdminAtivo(existe) && (novoPapel !== 'admin' || novoAtivo === false)) await exigirOutroAdmin(id);

  await atualizar('Servidor', id, {
    nome: nome ?? existe.nome,
    email: novoEmail,
    diretoria: diretoria ?? existe.diretoria,
    titulo: titulo ?? existe.titulo ?? null,
    ativo: novoAtivo,
    papel: novoPapel,
    eh_substituto_eventual: eh_substituto_eventual ?? existe.eh_substituto_eventual,
    tem_funcao_comissionada: tem_funcao_comissionada ?? existe.tem_funcao_comissionada,
    eh_mae_pai_rn: eh_mae_pai_rn ?? existe.eh_mae_pai_rn,
    outra_excecao: outra_excecao ?? null,
    participa_rodizio: participa_rodizio ?? existe.participa_rodizio,
    motivo_nao_rodizio: motivo_nao_rodizio ?? null,
    prioridade_outros: prioridade_outros ?? null,
    data_fim_estagio
  });

  // O email também identifica o dono dos eventos e alocações (regras de acesso)
  if (normalizarEmail(novoEmail) !== normalizarEmail(existe.email)) {
    const [eventos, alocacoes] = await Promise.all([listar('Evento'), listar('Alocacao')]);
    await emLotes(eventos.filter(e => e.servidor_id === id),
      e => atualizar('Evento', e.id, { servidor_email: normalizarEmail(novoEmail) }));
    await emLotes(alocacoes.filter(a => a.servidor_id === id),
      a => atualizar('Alocacao', a.id, { servidor_email: normalizarEmail(novoEmail) }));
  }

  return { message: 'Servidor atualizado' };
}

async function servidorDelete(id) {
  await exigirAdmin();
  const servidor = (await listar('Servidor')).find(s => s.id === id);
  if (servidor && ehAdminAtivo(servidor)) await exigirOutroAdmin(id);
  // ON DELETE CASCADE do banco antigo
  const [eventos, alocacoes] = await Promise.all([listar('Evento'), listar('Alocacao')]);
  await emLotes(eventos.filter(e => e.servidor_id === id), e => remover('Evento', e.id));
  await emLotes(alocacoes.filter(a => a.servidor_id === id), a => remover('Alocacao', a.id));
  await remover('Servidor', id);
  return { message: 'Servidor removido' };
}

// ---------------------------------------------------------------------------
// /api/alocacoes
// ---------------------------------------------------------------------------

async function alocacoesGet(params) {
  const servidorId = params.get('servidor_id');
  const semanaInicio = params.get('semana_inicio');
  const [alocacoes, servidores] = await Promise.all([lerAlocacoes(), listar('Servidor')]);
  const servidorPorId = new Map(servidores.map(s => [s.id, s]));
  let linhas = alocacoes.filter(a => servidorPorId.has(a.servidor_id));
  if (servidorId && semanaInicio) {
    linhas = linhas.filter(a => a.servidor_id === servidorId && a.semana_inicio === semanaInicio);
  } else {
    linhas = [...linhas].sort((a, b) => compararTexto(a.semana_inicio, b.semana_inicio));
  }
  return linhas.map(a => ({ ...a, servidor_nome: servidorPorId.get(a.servidor_id).nome }));
}

// INSERT ... ON CONFLICT (servidor_id, semana_inicio) DO UPDATE
async function gravarAlocacao(existentes, dados) {
  const atual = existentes.find(a => a.servidor_id === dados.servidor_id && a.semana_inicio === dados.semana_inicio);
  if (atual) {
    const { servidor_id: _s, semana_inicio: _w, created_at: _c, ...mudancas } = dados;
    await atualizar('Alocacao', atual.id, mudancas);
    return atual.id;
  }
  const nova = await criar('Alocacao', dados);
  existentes.push({ ...dados, id: nova.id });
  return nova.id;
}

async function alocacoesPost(body) {
  const payload = await exigirLogin();
  const { servidor_id, semana_inicio, tipo, lancado_grh = false } = body;

  if (!servidor_id || !semana_inicio || !tipo) throw erro(400, 'Campos obrigatórios faltando');

  // Se não é admin, só pode salvar alocação para si mesmo
  if (payload.papel !== 'admin' && String(servidor_id) !== String(payload.servidor_id)) {
    throw erro(403, 'Sem permissão para alterar alocação de outro servidor');
  }

  // TTT sempre entra como pendente (qualquer papel); demais tipos → confirmado
  const confirmacao = (tipo === 'TTT') ? 'pendente' : 'confirmado';

  const existentes = await listar('Alocacao');
  await gravarAlocacao(existentes, {
    servidor_id,
    servidor_email: await emailDoServidor(servidor_id),
    semana_inicio: soData(semana_inicio),
    tipo,
    lancado_grh: !!lancado_grh,
    confirmacao,
    motivo_negacao: null,
    created_at: agoraISO()
  });

  const pendente = confirmacao === 'pendente';
  return resposta(201, {
    message: pendente ? 'Intenção TTT registrada como pendente' : 'Alocação salva',
    pendente
  });
}

async function alocacaoDelete(id) {
  await exigirAdmin();
  await remover('Alocacao', id);
  return { message: 'Alocação removida' };
}

async function alocacoesConfirmar(body) {
  await exigirAdmin('Apenas admin pode confirmar/negar intenções');
  const { alocacao_id, servidor_id, acao, motivo_negacao } = body;

  if ((!alocacao_id && !servidor_id) || !acao) {
    throw erro(400, 'Campos obrigatórios: alocacao_id (ou servidor_id), acao');
  }
  if (!['confirmar', 'negar'].includes(acao)) {
    throw erro(400, 'Ação inválida. Use "confirmar" ou "negar"');
  }
  if (acao === 'negar' && !motivo_negacao?.trim()) {
    throw erro(400, 'Motivo obrigatório para negação');
  }

  const mudanca = acao === 'confirmar'
    ? { confirmacao: 'confirmado', motivo_negacao: null }
    : { confirmacao: 'negado', motivo_negacao: motivo_negacao.trim() };

  // Modo bulk: confirmar/negar todas as pendentes de um servidor
  if (servidor_id && !alocacao_id) {
    const alocacoes = await listar('Alocacao');
    const alvo = alocacoes.filter(a => a.servidor_id === servidor_id && a.tipo === 'TTT' && a.confirmacao === 'pendente');
    await emLotes(alvo, a => atualizar('Alocacao', a.id, mudanca));
    return { message: `${alvo.length} intenção(ões) ${acao === 'confirmar' ? 'confirmada(s)' : 'negada(s)'}` };
  }

  // Modo individual: uma alocação específica
  await atualizar('Alocacao', alocacao_id, mudanca);
  return { message: acao === 'confirmar' ? 'TTT confirmado' : 'TTT negado' };
}

async function alocacoesGrid(params) {
  return calcularGridCompleto(params.get('inicio') || undefined, params.get('fim') || undefined);
}

async function alocacoesLimpar(body) {
  await exigirAdmin();
  const { data_inicio, modo } = body;
  if (!data_inicio) throw erro(400, 'data_inicio é obrigatório');

  const alocacoes = await listar('Alocacao');
  const alvo = alocacoes.filter(a =>
    a.semana_inicio >= data_inicio && (modo !== 'ttt' || a.tipo === 'TTT')
  );
  await emLotes(alvo, a => remover('Alocacao', a.id));

  return {
    message: modo === 'ttt' ? 'Alocações TTT removidas com sucesso' : 'Escala limpa com sucesso',
    deletadas: alvo.length
  };
}

async function ultimaProposta() {
  const propostas = await listar('PropostaEscala');
  // ORDER BY created_at DESC LIMIT 1
  return [...propostas].sort((a, b) => compararTexto(b.created_at, a.created_at))[0] || null;
}

async function propostaPost(body) {
  await exigirAdmin();
  const { data_inicio, data_fim: dataFimBody } = body;
  if (!data_inicio) throw erro(400, 'Data de início obrigatória');

  // data_fim vem do semestre selecionado no dashboard; se ausente, fim do semestre da data de início
  let data_fim = dataFimBody;
  if (!data_fim) {
    const config = await lerConfiguracoes();
    data_fim = semestreDaData(lerSemestres(config.semestres), data_inicio).fim;
  }

  if (data_fim < data_inicio) {
    throw erro(400, 'O fim do período é anterior à data de início. Verifique o semestre selecionado no dashboard.');
  }

  return gerarPropostaEscala(data_inicio, data_fim);
}

async function propostaGet() {
  const session = await getSession();
  if (!session || session.papel !== 'admin') return { temSnapshot: false };
  const snapshot = await ultimaProposta();
  return {
    temSnapshot: !!snapshot,
    snapshot: snapshot
      ? { id: snapshot.id, data_inicio: snapshot.data_inicio, data_fim: snapshot.data_fim, created_at: snapshot.created_at }
      : null
  };
}

async function propostaAplicar(body) {
  await exigirAdmin();
  const { data_inicio, data_fim, alocacoes } = body;

  const [atuais, servidores] = await Promise.all([listar('Alocacao'), listar('Servidor')]);
  const noPeriodo = atuais.filter(a => a.semana_inicio >= data_inicio && a.semana_inicio <= data_fim);

  // Salvar retrato das alocações atuais no período (para "Desfazer")
  const proposta = await criar('PropostaEscala', { data_inicio, data_fim, created_at: agoraISO() });
  await emLotes(noPeriodo, a => criar('PropostaAlocacao', {
    proposta_id: proposta.id,
    servidor_id: a.servidor_id,
    semana_inicio: a.semana_inicio,
    tipo: a.tipo,
    lancado_grh: !!a.lancado_grh,
    confirmacao: a.confirmacao ?? null,
    motivo_negacao: a.motivo_negacao ?? null
  }));

  // Deletar alocações atuais no período
  await emLotes(noPeriodo, a => remover('Alocacao', a.id));

  // Inserir alocações propostas (com confirmacao = 'confirmado' pois é ação admin).
  // Repetições na lista seguem o ON CONFLICT antigo: a última vence.
  const emailPorId = new Map(servidores.map(s => [s.id, normalizarEmail(s.email)]));
  const porChave = new Map();
  for (const a of alocacoes) {
    const semana = soData(a.semana_inicio);
    porChave.set(`${a.servidor_id}|${semana}`, { ...a, semana_inicio: semana });
  }
  const agora = agoraISO();
  const restantes = atuais.filter(a => !noPeriodo.includes(a));
  const [comConflito, semConflito] = [[], []];
  for (const a of porChave.values()) {
    (restantes.some(r => r.servidor_id === a.servidor_id && r.semana_inicio === a.semana_inicio) ? comConflito : semConflito).push(a);
  }
  await emLotes(semConflito, a => criar('Alocacao', {
    servidor_id: a.servidor_id,
    servidor_email: emailPorId.get(a.servidor_id) ?? null,
    semana_inicio: a.semana_inicio,
    tipo: a.tipo,
    lancado_grh: false,
    confirmacao: 'confirmado',
    motivo_negacao: null,
    created_at: agora
  }));
  for (const a of comConflito) {
    await gravarAlocacao(restantes, {
      servidor_id: a.servidor_id,
      semana_inicio: a.semana_inicio,
      tipo: a.tipo,
      confirmacao: 'confirmado',
      motivo_negacao: null
    });
  }

  return { message: 'Proposta aplicada com sucesso' };
}

async function propostaReverter() {
  await exigirAdmin();

  // Buscar último snapshot
  const snapshot = await ultimaProposta();
  if (!snapshot) throw erro(404, 'Nenhum snapshot encontrado');

  const [linhasSnapshot, atuais, servidores] = await Promise.all([
    listar('PropostaAlocacao'), listar('Alocacao'), listar('Servidor')
  ]);
  const doSnapshot = linhasSnapshot.filter(l => l.proposta_id === snapshot.id);

  // Deletar alocações atuais no período
  const noPeriodo = atuais.filter(a => a.semana_inicio >= snapshot.data_inicio && a.semana_inicio <= snapshot.data_fim);
  await emLotes(noPeriodo, a => remover('Alocacao', a.id));

  // Restaurar do snapshot
  const restantes = atuais.filter(a => !noPeriodo.includes(a));
  const emailPorId = new Map(servidores.map(s => [s.id, normalizarEmail(s.email)]));
  const agora = agoraISO();
  for (const a of doSnapshot) {
    await gravarAlocacao(restantes, {
      servidor_id: a.servidor_id,
      servidor_email: emailPorId.get(a.servidor_id) ?? null,
      semana_inicio: soData(a.semana_inicio),
      tipo: a.tipo,
      lancado_grh: a.lancado_grh || false,
      confirmacao: a.confirmacao || 'confirmado',
      motivo_negacao: a.motivo_negacao || null,
      created_at: agora
    });
  }

  // Deletar o snapshot
  await emLotes(doSnapshot, l => remover('PropostaAlocacao', l.id));
  await remover('PropostaEscala', snapshot.id);

  return { message: 'Escala revertida com sucesso' };
}

async function alocacoesSugestao(params) {
  await exigirAdmin('Apenas admin pode acessar sugestões');

  const semanaInicio = params.get('semana_inicio');
  if (!semanaInicio) throw erro(400, 'Parâmetro semana_inicio obrigatório');

  const grid = await calcularGridCompleto();

  // Encontrar resumo da semana
  const resumoSemana = grid.semanas.find(s => s.inicio === semanaInicio);
  if (!resumoSemana) throw erro(404, 'Semana não encontrada');

  // Filtrar servidores com TTT pendente nessa semana
  const candidatos = [];
  for (const linha of grid.servidores) {
    const semana = linha.semanas.find(s => s.semanaInicio === semanaInicio);
    if (semana && semana.status === 'TTT' && semana.confirmacao === 'pendente') {
      candidatos.push({
        servidorId: linha.servidor.id,
        nome: linha.servidor.nome,
        diretoria: linha.servidor.diretoria,
        percentualTTT: linha.estatisticas.percentualTTT,
        semanasTTT: linha.estatisticas.semanasTTT,
        semanasTrabalho: linha.estatisticas.semanasTrabalho,
        alocacaoId: semana.alocacaoId,
        temPrioridade: linha.servidor.temPrioridade || false,
        ehSubstitutoEventual: linha.servidor.ehSubstitutoEventual || false,
        prioridadeOutros: linha.servidor.prioridadeOutros || null
      });
    }
  }

  // Ordenar por percentualTTT crescente (quem teve menos TTT = maior prioridade)
  // Tiebreaker: quando %TTT for igual, quem tem prioridade vem primeiro
  candidatos.sort((a, b) => {
    if (a.percentualTTT !== b.percentualTTT) return a.percentualTTT - b.percentualTTT;
    const prioA = a.temPrioridade ? 1 : 0;
    const prioB = b.temPrioridade ? 1 : 0;
    return prioB - prioA;
  });

  // Calcular vagas disponíveis para pendentes
  const vagasParaPendentes = Math.max(0, resumoSemana.limiteTTT - resumoSemana.vagasUsadas);

  // Atribuir sugestão
  const sugestoes = candidatos.map((c, i) => ({
    ...c,
    prioridade: i + 1,
    sugestao: i < vagasParaPendentes ? 'confirmar' : 'negar'
  }));

  return {
    semana: semanaInicio,
    limiteTTT: resumoSemana.limiteTTT,
    vagasUsadas: resumoSemana.vagasUsadas,
    vagasParaPendentes,
    totalPendentes: candidatos.length,
    sugestoes
  };
}

// ---------------------------------------------------------------------------
// Roteamento
// ---------------------------------------------------------------------------

const ROTAS = [
  ['GET', /^\/api\/auth\/check$/, () => authCheck()],
  ['POST', /^\/api\/auth\/logout$/, () => authLogout()],
  ['GET', /^\/api\/config$/, () => configGet()],
  ['PUT', /^\/api\/config$/, (_m, _p, body) => configPut(body)],
  ['GET', /^\/api\/setup$/, () => setupGet()],
  ['POST', /^\/api\/setup$/, (_m, _p, body) => setupPost(body)],
  ['GET', /^\/api\/eventos\/tipos$/, () => tiposGet()],
  ['POST', /^\/api\/eventos\/tipos$/, (_m, _p, body) => tiposPost(body)],
  ['GET', /^\/api\/eventos$/, (_m, params) => eventosGet(params)],
  ['POST', /^\/api\/eventos$/, (_m, _p, body) => eventosPost(body)],
  ['PUT', /^\/api\/eventos\/([^/]+)$/, (m, _p, body) => eventoPut(m[1], body)],
  ['DELETE', /^\/api\/eventos\/([^/]+)$/, (m, params) => eventoDelete(m[1], params)],
  ['GET', /^\/api\/servidores$/, () => servidoresGet()],
  ['POST', /^\/api\/servidores$/, (_m, _p, body) => servidoresPost(body)],
  ['GET', /^\/api\/servidores\/([^/]+)$/, m => servidorGet(m[1])],
  ['PUT', /^\/api\/servidores\/([^/]+)$/, (m, _p, body) => servidorPut(m[1], body)],
  ['DELETE', /^\/api\/servidores\/([^/]+)$/, m => servidorDelete(m[1])],
  ['GET', /^\/api\/alocacoes$/, (_m, params) => alocacoesGet(params)],
  ['POST', /^\/api\/alocacoes$/, (_m, _p, body) => alocacoesPost(body)],
  ['POST', /^\/api\/alocacoes\/confirmar$/, (_m, _p, body) => alocacoesConfirmar(body)],
  ['GET', /^\/api\/alocacoes\/grid$/, (_m, params) => alocacoesGrid(params)],
  ['POST', /^\/api\/alocacoes\/limpar$/, (_m, _p, body) => alocacoesLimpar(body)],
  ['GET', /^\/api\/alocacoes\/sugestao$/, (_m, params) => alocacoesSugestao(params)],
  ['GET', /^\/api\/alocacoes\/proposta$/, () => propostaGet()],
  ['POST', /^\/api\/alocacoes\/proposta$/, (_m, _p, body) => propostaPost(body)],
  ['POST', /^\/api\/alocacoes\/proposta\/aplicar$/, (_m, _p, body) => propostaAplicar(body)],
  ['POST', /^\/api\/alocacoes\/proposta\/reverter$/, () => propostaReverter()],
  ['DELETE', /^\/api\/alocacoes\/([^/]+)$/, m => alocacaoDelete(m[1])]
];

// Mensagem genérica por rota, como nos `catch` das rotas antigas
const MENSAGENS_500 = [
  [/^\/api\/alocacoes\/grid/, 'Erro ao calcular grid'],
  [/^\/api\/alocacoes\/sugestao/, 'Erro ao gerar sugestões'],
  [/^\/api\/alocacoes\/confirmar/, 'Erro ao processar confirmação'],
  [/^\/api\/alocacoes/, 'Erro ao gravar alocação'],
  [/^\/api\/eventos/, 'Erro ao gravar evento'],
  [/^\/api\/servidores/, 'Erro ao gravar servidor'],
  [/^\/api\/config/, 'Erro ao atualizar configurações'],
  [/^\/api\/setup/, 'Erro na configuração inicial']
];

export async function apiFetch(url, opcoes = {}) {
  const metodo = (opcoes.method || 'GET').toUpperCase();
  const endereco = new URL(url, 'http://app.local');
  const body = opcoes.body ? JSON.parse(opcoes.body) : {};

  for (const [m, padrao, tratar] of ROTAS) {
    if (m !== metodo) continue;
    const casou = endereco.pathname.match(padrao);
    if (!casou) continue;
    try {
      const resultado = await tratar(casou, endereco.searchParams, body);
      if (resultado && typeof resultado.json === 'function' && 'status' in resultado) return resultado;
      return resposta(200, resultado);
    } catch (e) {
      if (e instanceof ErroHttp) return resposta(e.status, e.corpo);
      console.error(`Erro em ${metodo} ${endereco.pathname}:`, e);
      const generica = MENSAGENS_500.find(([p]) => p.test(endereco.pathname))?.[1] || 'Erro interno';
      return resposta(500, { error: `${generica}: ${e?.message || e}` });
    }
  }
  return resposta(404, { error: `Rota não encontrada: ${metodo} ${endereco.pathname}` });
}
