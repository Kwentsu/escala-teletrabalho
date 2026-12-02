/**
 * Registro das tabelas do app no Rayfin.
 *
 * `UniversalAppSchema` (em `@rayfin-app/shared`) é o que dá tipos a
 * `(await getRayfinClient()).data.<Entidade>`; mantenha-o igual a `schema`.
 */
import type { UniversalAppSchema } from '@rayfin-app/shared';

import {
  Alocacao,
  Configuracao,
  Evento,
  PropostaAlocacao,
  PropostaEscala,
  Servidor,
  TipoEvento,
} from './entidades.js';

export type { UniversalAppSchema };
export {
  Alocacao,
  Configuracao,
  Evento,
  PropostaAlocacao,
  PropostaEscala,
  Servidor,
  TipoEvento,
};

export const schema = [
  Servidor,
  TipoEvento,
  Evento,
  Alocacao,
  Configuracao,
  PropostaEscala,
  PropostaAlocacao,
];
