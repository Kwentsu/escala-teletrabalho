import {
  authenticated,
  boolean,
  entity,
  int,
  text,
  uuid,
  type PolicyExpression,
  type RoleDeclarationOptions,
} from '@microsoft/rayfin-core';
import { ADMIN_EMAILS } from '@rayfin-app/shared';

/*
 * Tabelas da escala de teletrabalho.
 *
 * Regras de acesso (valem no servidor, não só na tela). Só entra no app quem tem acesso ao
 * item no Fabric, e todos os que entram leem tudo. Para gravar, depende de ADMIN_EMAILS
 * (packages/shared/src/admins.ts):
 * - lista vazia (padrão): quem entra pode gravar; o papel de administrador (coluna `papel`)
 *   é controlado pelas telas;
 * - lista preenchida: só esses emails gravam servidores, tipos, configurações e propostas;
 *   eventos e alocações podem ser gravados por eles ou pela própria pessoa (o email da linha
 *   precisa ser o email de quem entrou).
 *
 * Toda coluna de texto tem `max`: sem ele o SQL do Fabric cria NVARCHAR(MAX), e o
 * Fabric pode falhar ao montar a API (erro só aparece depois do deploy).
 */

type ClaimsComEmail = { email: { eq(valor: string): PolicyExpression } };

function admin(claims: ClaimsComEmail): PolicyExpression {
  const [primeiro, ...resto] = ADMIN_EMAILS.map(email => claims.email.eq(email));
  return resto.reduce((acc, expr) => acc.or(expr), primeiro);
}

// Sem lista de administradores não há regra: gravar fica liberado para quem entra no app
function soAdmin<T extends object>(): RoleDeclarationOptions<T> | undefined {
  return ADMIN_EMAILS.length ? { policy: claims => admin(claims) } : undefined;
}

function adminOuDono<T extends { servidor_email?: string }>(): RoleDeclarationOptions<T> | undefined {
  return ADMIN_EMAILS.length
    ? { policy: (claims, item) => admin(claims).or(claims.email.eq(item.servidor_email)) }
    : undefined;
}

@entity()
@authenticated('read')
@authenticated(['create', 'update', 'delete'], soAdmin<Servidor>())
export class Servidor {
  @uuid() id!: string;
  @text({ max: 255 }) nome!: string;
  @text({ optional: true, max: 255 }) email?: string;
  @text({ max: 10 }) diretoria!: string;
  @text({ optional: true, max: 100 }) titulo?: string;
  @boolean({ default: true }) ativo!: boolean;
  @boolean({ default: false }) eh_substituto_eventual!: boolean;
  @boolean({ default: false }) tem_funcao_comissionada!: boolean;
  @boolean({ default: false }) eh_mae_pai_rn!: boolean;
  @text({ optional: true, max: 255 }) outra_excecao?: string;
  @boolean({ default: true }) participa_rodizio!: boolean;
  @text({ optional: true, max: 255 }) motivo_nao_rodizio?: string;
  @text({ optional: true, max: 255 }) prioridade_outros?: string;
  @text({ optional: true, max: 10 }) data_fim_estagio?: string;
  @text({ optional: true, max: 30 }) created_at?: string;
  @int({ optional: true }) id_antigo?: number;
  /** 'admin' ou 'usuario' (vazio = usuario). */
  @text({ optional: true, max: 20 }) papel?: string;
}

@entity()
@authenticated('read')
@authenticated(['create', 'update', 'delete'], soAdmin<TipoEvento>())
export class TipoEvento {
  @uuid() id!: string;
  @text({ max: 50, unique: true }) codigo!: string;
  @text({ max: 255 }) nome!: string;
  @boolean({ default: true }) libera_vaga!: boolean;
  @int({ optional: true }) id_antigo?: number;
}

@entity()
@authenticated('read')
@authenticated(['create', 'update', 'delete'], adminOuDono<Evento>())
export class Evento {
  @uuid() id!: string;
  @uuid() servidor_id!: string;
  @text({ optional: true, max: 255 }) servidor_email?: string;
  @uuid() tipo_evento_id!: string;
  @text({ max: 10 }) data_inicio!: string;
  @text({ max: 10 }) data_fim!: string;
  @text({ optional: true, max: 2000 }) observacao?: string;
  @text({ optional: true, max: 30 }) created_at?: string;
  @int({ optional: true }) id_antigo?: number;
  /** Posição da linha no banco antigo (desempata eventos sobrepostos como o app antigo). */
  @int({ optional: true }) ordem?: number;
}

@entity()
@authenticated('read')
@authenticated(['create', 'update', 'delete'], adminOuDono<Alocacao>())
export class Alocacao {
  @uuid() id!: string;
  @uuid() servidor_id!: string;
  @text({ optional: true, max: 255 }) servidor_email?: string;
  @text({ max: 10 }) semana_inicio!: string;
  @text({ max: 20 }) tipo!: string; // 'TTT' | 'PARCIAL' | 'SUBS'
  @boolean({ default: false }) lancado_grh!: boolean;
  @text({ optional: true, max: 20, default: 'confirmado' }) confirmacao?: string;
  @text({ optional: true, max: 2000 }) motivo_negacao?: string;
  @text({ optional: true, max: 30 }) created_at?: string;
  @int({ optional: true }) id_antigo?: number;
  /** Posição da linha no banco antigo (desempata eventos sobrepostos como o app antigo). */
  @int({ optional: true }) ordem?: number;
}

@entity()
@authenticated('read')
@authenticated(['create', 'update', 'delete'], soAdmin<Configuracao>())
export class Configuracao {
  @uuid() id!: string;
  @text({ max: 100, unique: true }) chave!: string;
  @text({ max: 4000 }) valor!: string;
}

@entity()
@authenticated('*', soAdmin<PropostaEscala>())
export class PropostaEscala {
  @uuid() id!: string;
  @text({ max: 10 }) data_inicio!: string;
  @text({ max: 10 }) data_fim!: string;
  @text({ max: 30 }) created_at!: string;
  @int({ optional: true }) id_antigo?: number;
}

@entity()
@authenticated('*', soAdmin<PropostaAlocacao>())
export class PropostaAlocacao {
  @uuid() id!: string;
  @uuid() proposta_id!: string;
  @uuid() servidor_id!: string;
  @text({ max: 10 }) semana_inicio!: string;
  @text({ max: 20 }) tipo!: string;
  @boolean({ default: false }) lancado_grh!: boolean;
  @text({ optional: true, max: 20 }) confirmacao?: string;
  @text({ optional: true, max: 2000 }) motivo_negacao?: string;
}
