/** Tipos de banco-memoria.js (banco em memória usado nos testes). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Linha = Record<string, any>;

export interface BancoMemoria {
  tabelas: Record<string, Linha[]>;
  emailAtual: string | null;
  listar(entidade: string): Promise<Linha[]>;
  criar(entidade: string, dados: Linha): Promise<{ id: string }>;
  atualizar(entidade: string, id: string, dados: Linha): Promise<void>;
  remover(entidade: string, id: string): Promise<void>;
  emailUsuario(): Promise<string | null>;
  sair(): Promise<void>;
}

export function criarBancoMemoria(opcoes?: { email?: string | null }): BancoMemoria;
