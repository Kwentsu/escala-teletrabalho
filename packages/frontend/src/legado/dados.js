// Acesso às tabelas do app.
//
// O "banco" é trocável: no app ele fala com as tabelas do Fabric (lib/banco-rayfin.ts);
// nos testes, com uma cópia em memória. Todas as funções abaixo devolvem linhas no mesmo
// formato que o Postgres devolvia (mesmos nomes de coluna, datas 'AAAA-MM-DD', booleanos de verdade),
// para o resto do código da escala continuar igual.
//
// Interface do banco:
//   listar(entidade)            -> Promise<linha[]>   (todas as linhas)
//   criar(entidade, dados)      -> Promise<{ id }>
//   atualizar(entidade, id, d)  -> Promise<void>
//   remover(entidade, id)       -> Promise<void>
//   emailUsuario()              -> Promise<string|null>  (email de quem entrou)
//   sair()                      -> Promise<void>

let banco = null;

export function usarBanco(novo) {
  banco = novo;
}

function atual() {
  if (!banco) throw new Error('Banco de dados não configurado');
  return banco;
}

export const listar = entidade => atual().listar(entidade);
export const criar = (entidade, dados) => atual().criar(entidade, dados);
export const atualizar = (entidade, id, dados) => atual().atualizar(entidade, id, dados);
export const remover = (entidade, id) => atual().remover(entidade, id);
export const emailUsuario = () => atual().emailUsuario();
export const sair = () => atual().sair();

// Executa fn em cada item, poucos de cada vez (o Fabric grava uma linha por chamada)
export async function emLotes(itens, fn, tamanho = 8) {
  const resultados = [];
  for (let i = 0; i < itens.length; i += tamanho) {
    resultados.push(...await Promise.all(itens.slice(i, i + tamanho).map(fn)));
  }
  return resultados;
}

// ORDER BY no Postgres antigo usava a collation "C" (ordem dos códigos dos caracteres),
// não a ordem alfabética do português. Mantida igual: ela decide empates na proposta.
export function compararTexto(a, b) {
  const x = a ?? '';
  const y = b ?? '';
  return x < y ? -1 : x > y ? 1 : 0;
}

// Linhas sem ORDER BY saíam do Postgres na ordem física da tabela (e isso decide, por exemplo,
// qual de dois eventos sobrepostos aparece na semana). Aqui: primeiro as migradas, na ordem
// física que tinham no banco antigo (campo `ordem`), depois as novas, pela data de criação.
export function compararCriacao(a, b) {
  const ordemA = a.ordem ?? Number.MAX_SAFE_INTEGER;
  const ordemB = b.ordem ?? Number.MAX_SAFE_INTEGER;
  if (ordemA !== ordemB) return ordemA - ordemB;
  return compararTexto(a.created_at, b.created_at) || compararTexto(a.id, b.id);
}

export async function lerConfiguracoes() {
  const linhas = await listar('Configuracao');
  const config = {};
  for (const linha of linhas) config[linha.chave] = linha.valor;
  return config;
}

export async function lerServidores() {
  const linhas = await listar('Servidor');
  return [...linhas].sort((a, b) => compararTexto(a.nome, b.nome) || compararCriacao(a, b));
}

export async function lerTiposEvento() {
  const linhas = await listar('TipoEvento');
  return [...linhas].sort((a, b) => compararTexto(a.nome, b.nome) || compararCriacao(a, b));
}

// SELECT e.*, t.codigo AS tipo_codigo, t.nome AS tipo_nome, t.libera_vaga
// FROM eventos e JOIN tipos_evento t ON e.tipo_evento_id = t.id
export async function lerEventosComTipo() {
  const [eventos, tipos] = await Promise.all([listar('Evento'), listar('TipoEvento')]);
  const tipoPorId = new Map(tipos.map(t => [t.id, t]));
  return [...eventos]
    .sort(compararCriacao)
    .filter(e => tipoPorId.has(e.tipo_evento_id))
    .map(e => {
      const t = tipoPorId.get(e.tipo_evento_id);
      return { ...e, tipo_codigo: t.codigo, tipo_nome: t.nome, libera_vaga: t.libera_vaga };
    });
}

export async function lerAlocacoes() {
  const linhas = await listar('Alocacao');
  return [...linhas].sort(compararCriacao);
}

export function agoraISO() {
  return new Date().toISOString();
}
