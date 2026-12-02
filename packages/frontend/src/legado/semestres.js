// Calendário de semestres da escala TTT.
// A lista ({ inicio, fim } em YYYY-MM-DD) fica na config 'semestres' (JSON) e é editada em Configurações.
// Funções puras: usadas tanto nas rotas da API quanto nas páginas.

// Padrão: 1º semestre começa na 3ª segunda-feira de janeiro e dura 24 semanas; o 2º vem logo em seguida
// com mais 24 semanas. O fim do 2º/2026 em 16/12 é intencional (as últimas semanas de dezembro ficam de fora).
export const SEMESTRES_PADRAO = [
  { inicio: '2026-01-19', fim: '2026-07-03' },
  { inicio: '2026-07-06', fim: '2026-12-16' },
  { inicio: '2027-01-18', fim: '2027-07-02' },
  { inicio: '2027-07-05', fim: '2027-12-17' }
];

export function lerSemestres(valorConfig) {
  try {
    const lista = JSON.parse(valorConfig);
    if (Array.isArray(lista) && lista.length > 0) {
      return [...lista].sort((a, b) => a.inicio.localeCompare(b.inicio));
    }
  } catch {}
  return SEMESTRES_PADRAO;
}

function dataUTC(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12));
}

function paraISO(data) {
  return data.toISOString().slice(0, 10);
}

function somarDias(iso, dias) {
  const d = dataUTC(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraISO(d);
}

// Segunda-feira da semana de uma data
export function segundaFeira(iso) {
  const dia = dataUTC(iso).getUTCDay();
  return somarDias(iso, dia === 0 ? -6 : 1 - dia);
}

// Data de hoje no fuso local (YYYY-MM-DD)
export function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Semestre cuja grade contém a semana da data. No recesso entre semestres, devolve o próximo;
// depois do último cadastrado, devolve o último.
export function semestreDaData(lista, iso) {
  const semana = segundaFeira(iso);
  return lista.find(s => segundaFeira(s.inicio) <= semana && semana <= s.fim)
    || lista.find(s => s.inicio > iso)
    || lista[lista.length - 1];
}

// "1º sem. 2026": a ordem é a posição do semestre entre os que começam no mesmo ano
export function rotuloSemestre(sem, lista) {
  const ano = sem.inicio.slice(0, 4);
  const ordem = lista.filter(s => s.inicio.slice(0, 4) === ano && s.inicio <= sem.inicio).length;
  return `${ordem}º sem. ${ano}`;
}

// "06/07 a 16/12/2026"
export function periodoSemestre(sem) {
  const [aI, mI, dI] = sem.inicio.split('-');
  const [aF, mF, dF] = sem.fim.split('-');
  return `${dI}/${mI}${aI !== aF ? '/' + aI : ''} a ${dF}/${mF}/${aF}`;
}

// Os dois semestres de um ano pelo padrão acima
export function semestresDoAno(ano) {
  const jan1 = dataUTC(`${ano}-01-01`);
  const primeiraSegunda = somarDias(paraISO(jan1), (8 - jan1.getUTCDay()) % 7);
  const s1 = somarDias(primeiraSegunda, 14);
  const s2 = somarDias(s1, 7 * 24);
  return [
    { inicio: s1, fim: somarDias(s1, 7 * 23 + 4) },
    { inicio: s2, fim: somarDias(s2, 7 * 23 + 4) }
  ];
}
