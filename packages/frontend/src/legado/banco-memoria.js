// Banco em memória com a mesma interface do banco do Fabric (ver dados.js). Usado nos testes.
let contador = 0;

export function criarBancoMemoria({ email = null } = {}) {
  const tabelas = {};
  const tabela = nome => (tabelas[nome] ??= []);
  const copia = linha => JSON.parse(JSON.stringify(linha));
  return {
    tabelas,
    emailAtual: email,
    async listar(entidade) {
      return tabela(entidade).map(copia);
    },
    async criar(entidade, dados) {
      const id = `${entidade}-${String(++contador).padStart(6, '0')}`;
      tabela(entidade).push({ ...copia(dados), id });
      return { id };
    },
    async atualizar(entidade, id, dados) {
      const linha = tabela(entidade).find(l => l.id === id);
      if (linha) Object.assign(linha, copia(dados));
    },
    async remover(entidade, id) {
      const t = tabela(entidade);
      const i = t.findIndex(l => l.id === id);
      if (i >= 0) t.splice(i, 1);
    },
    async emailUsuario() {
      return this.emailAtual;
    },
    async sair() {
      this.emailAtual = null;
    }
  };
}
