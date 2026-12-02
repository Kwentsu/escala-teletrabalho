// Diretorias da unidade: lista editada em Configurações (config 'diretorias', separada por vírgula).
// Cada uma precisa caber na coluna `diretoria` do cadastro de servidores (10 caracteres).

export const TAMANHO_MAXIMO_DIRETORIA = 10;

// "GAB, D1 , D2,,D1" -> ['GAB', 'D1', 'D2']
export function lerDiretorias(valor) {
  const lista = [];
  for (const parte of String(valor ?? '').split(',')) {
    const diretoria = parte.trim();
    if (diretoria && !lista.includes(diretoria)) lista.push(diretoria);
  }
  return lista;
}

export function erroDiretorias(lista) {
  if (lista.length === 0) return 'Informe pelo menos uma diretoria.';
  const longa = lista.find(d => d.length > TAMANHO_MAXIMO_DIRETORIA);
  if (longa) return `"${longa}" é longa demais: use até ${TAMANHO_MAXIMO_DIRETORIA} caracteres (uma sigla).`;
  return null;
}
