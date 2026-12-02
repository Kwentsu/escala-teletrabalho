import type { UniversalAppSchema } from '@rayfin-app/shared';

import { getRayfinClient } from '@/lib/rayfin-client';

/**
 * Liga a camada de dados da escala (src/legado/dados.js) às tabelas do Fabric.
 *
 * - Lê sempre a tabela inteira, página por página: o Fabric devolve no máximo
 *   uma página por consulta (100 linhas se não pedir mais), e a escala é pequena.
 * - Converte booleanos que chegam como 'true'/'false' e datas que chegam como Date.
 */

type Entidade = keyof UniversalAppSchema;
type Linha = Record<string, unknown>;

export const CAMPOS: { [E in Entidade]: readonly (keyof UniversalAppSchema[E] & string)[] } = {
  Servidor: [
    'id', 'nome', 'email', 'diretoria', 'titulo', 'ativo', 'eh_substituto_eventual',
    'tem_funcao_comissionada', 'eh_mae_pai_rn', 'outra_excecao', 'participa_rodizio',
    'motivo_nao_rodizio', 'prioridade_outros', 'data_fim_estagio', 'created_at', 'id_antigo', 'papel',
  ],
  TipoEvento: ['id', 'codigo', 'nome', 'libera_vaga', 'id_antigo'],
  Evento: [
    'id', 'servidor_id', 'servidor_email', 'tipo_evento_id', 'data_inicio', 'data_fim',
    'observacao', 'created_at', 'id_antigo', 'ordem',
  ],
  Alocacao: [
    'id', 'servidor_id', 'servidor_email', 'semana_inicio', 'tipo', 'lancado_grh',
    'confirmacao', 'motivo_negacao', 'created_at', 'id_antigo', 'ordem',
  ],
  Configuracao: ['id', 'chave', 'valor'],
  PropostaEscala: ['id', 'data_inicio', 'data_fim', 'created_at', 'id_antigo'],
  PropostaAlocacao: [
    'id', 'proposta_id', 'servidor_id', 'semana_inicio', 'tipo', 'lancado_grh',
    'confirmacao', 'motivo_negacao',
  ],
};

const BOOLEANOS = new Set([
  'ativo', 'eh_substituto_eventual', 'tem_funcao_comissionada', 'eh_mae_pai_rn',
  'participa_rodizio', 'libera_vaga', 'lancado_grh',
]);

const TAMANHO_PAGINA = 1000;

function normalizar(linha: Linha): Linha {
  const saida: Linha = {};
  for (const [campo, valor] of Object.entries(linha)) {
    if (BOOLEANOS.has(campo)) {
      saida[campo] = valor === null || valor === undefined ? valor : valor === true || valor === 'true';
    } else if (valor instanceof Date) {
      saida[campo] = valor.toISOString();
    } else {
      saida[campo] = valor;
    }
  }
  return saida;
}

// O cliente tipado não aceita um nome de tabela variável; o formato é garantido por CAMPOS.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TabelaSemTipo = any;

async function tabela(entidade: Entidade): Promise<TabelaSemTipo> {
  const client = await getRayfinClient();
  return (client.data as Record<string, TabelaSemTipo>)[entidade];
}

export const bancoRayfin = {
  async listar(entidade: Entidade): Promise<Linha[]> {
    const t = await tabela(entidade);
    const linhas: Linha[] = [];
    let cursor: string | undefined;
    for (;;) {
      let consulta = t.select([...CAMPOS[entidade]]).orderBy({ id: 'asc' }).first(TAMANHO_PAGINA);
      if (cursor) consulta = consulta.after(cursor);
      const pagina = await consulta.executePaginated();
      linhas.push(...(pagina.items as Linha[]).map(normalizar));
      if (!pagina.hasNextPage || !pagina.endCursor) break;
      cursor = pagina.endCursor;
    }
    return linhas;
  },

  async criar(entidade: Entidade, dados: Linha): Promise<{ id: string }> {
    const t = await tabela(entidade);
    const criado = await t.create(dados);
    return { id: String(criado.id) };
  },

  async atualizar(entidade: Entidade, id: string, dados: Linha): Promise<void> {
    const t = await tabela(entidade);
    await t.update({ id }, dados);
  },

  async remover(entidade: Entidade, id: string): Promise<void> {
    const t = await tabela(entidade);
    await t.delete({ id });
  },

  async emailUsuario(): Promise<string | null> {
    const client = await getRayfinClient();
    const claims = await client.auth.getClaims();
    return claims.email || null;
  },

  async sair(): Promise<void> {
    const client = await getRayfinClient();
    await client.auth.signOut();
  },
};
