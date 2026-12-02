/**
 * Contratos das tabelas, compartilhados entre o pacote de dados e o frontend.
 *
 * Mantenha cada formato igual à classe decorada em `@rayfin-app/data`.
 * Este pacote roda no navegador: não importe as classes decoradas aqui.
 *
 * Os nomes dos campos vêm da primeira versão do app (Postgres), para o código da
 * escala continuar igual. Datas ficam como texto 'AAAA-MM-DD' (sem fuso horário)
 * e os ids são UUID.
 */
export { ADMIN_EMAILS, ehAdmin } from './admins.js';

export interface ServidorRecord {
  id: string;
  nome: string;
  email?: string | null;
  diretoria: string;
  titulo?: string | null;
  ativo: boolean;
  eh_substituto_eventual: boolean;
  tem_funcao_comissionada: boolean;
  eh_mae_pai_rn: boolean;
  outra_excecao?: string | null;
  participa_rodizio: boolean;
  motivo_nao_rodizio?: string | null;
  prioridade_outros?: string | null;
  data_fim_estagio?: string | null;
  created_at?: string | null;
  id_antigo?: number | null;
  papel?: string | null;
}

export interface TipoEventoRecord {
  id: string;
  codigo: string;
  nome: string;
  libera_vaga: boolean;
  id_antigo?: number | null;
}

export interface EventoRecord {
  id: string;
  servidor_id: string;
  servidor_email?: string | null;
  tipo_evento_id: string;
  data_inicio: string;
  data_fim: string;
  observacao?: string | null;
  created_at?: string | null;
  id_antigo?: number | null;
  ordem?: number | null;
}

export interface AlocacaoRecord {
  id: string;
  servidor_id: string;
  servidor_email?: string | null;
  semana_inicio: string;
  tipo: string;
  lancado_grh: boolean;
  confirmacao?: string | null;
  motivo_negacao?: string | null;
  created_at?: string | null;
  id_antigo?: number | null;
  ordem?: number | null;
}

export interface ConfiguracaoRecord {
  id: string;
  chave: string;
  valor: string;
}

export interface PropostaEscalaRecord {
  id: string;
  data_inicio: string;
  data_fim: string;
  created_at: string;
  id_antigo?: number | null;
}

/** Uma linha do retrato da escala guardado antes de aplicar uma proposta (para desfazer). */
export interface PropostaAlocacaoRecord {
  id: string;
  proposta_id: string;
  servidor_id: string;
  semana_inicio: string;
  tipo: string;
  lancado_grh: boolean;
  confirmacao?: string | null;
  motivo_negacao?: string | null;
}

export type UniversalAppSchema = {
  Servidor: ServidorRecord;
  TipoEvento: TipoEventoRecord;
  Evento: EventoRecord;
  Alocacao: AlocacaoRecord;
  Configuracao: ConfiguracaoRecord;
  PropostaEscala: PropostaEscalaRecord;
  PropostaAlocacao: PropostaAlocacaoRecord;
};
