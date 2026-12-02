/**
 * OPCIONAL: administradores garantidos pelo servidor do Fabric.
 *
 * Vazia (o padrão): quem conclui a configuração inicial vira administrador, e outros
 * administradores são marcados na tela Servidores. Nesse modo as regras das tabelas deixam
 * gravar qualquer pessoa com acesso ao app no Fabric; quem é administrador é controlado pelas telas.
 *
 * Preenchida: só estes emails gravam servidores, tipos, configurações e propostas, e eventos e
 * alocações de outras pessoas. Isso vale no servidor (regras de acesso em packages/data), mesmo
 * para quem chamar a API direto. Quem está aqui também é administrador nas telas.
 * Depois de editar, publique de novo (bunx rayfin up). Emails em minúsculas, por exemplo:
 *
 *   export const ADMIN_EMAILS: readonly string[] = ['nome.sobrenome@orgao.gov.br'];
 */
export const ADMIN_EMAILS: readonly string[] = [];

export function ehAdmin(email: string | null | undefined): boolean {
  return !!email && ADMIN_EMAILS.includes(email.trim().toLowerCase());
}
