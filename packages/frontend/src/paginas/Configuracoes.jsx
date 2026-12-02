import { useState, useEffect } from 'react';
import { useRouter } from '@/componentes/navegacao';
import AppNav from '@/componentes/AppNav';
import { useDialogos } from '@/componentes/Dialogos';
import { lerSemestres, rotuloSemestre, semestresDoAno, hojeISO } from '@/legado/semestres';
import { apiFetch } from '@/legado/api';
import { erroDiretorias, lerDiretorias, TAMANHO_MAXIMO_DIRETORIA } from '@/legado/diretorias';

export default function ConfigPage() {
  const [config, setConfig] = useState({});
  const [semestres, setSemestres] = useState([]);
  const [tipos, setTipos] = useState([]);
  const [novoTipo, setNovoTipo] = useState({ codigo: '', nome: '' });
  const [usuario, setUsuario] = useState(null);
  const router = useRouter();
  const { avisar } = useDialogos();
  const hoje = hojeISO();

  useEffect(() => { checkAuth(); }, []);

  async function checkAuth() {
    const res = await apiFetch('/api/auth/check');
    const data = await res.json();
    if (!data.authenticated) { router.push('/login'); return; }
    if (data.servidor?.papel !== 'admin') { router.push('/'); return; }
    setUsuario(data.servidor);
    loadData();
  }

  async function loadData() {
    const [configRes, tiposRes] = await Promise.all([
      apiFetch('/api/config'),
      apiFetch('/api/eventos/tipos')
    ]);
    const cfg = await configRes.json();
    setConfig(cfg);
    setSemestres(lerSemestres(cfg.semestres));
    setTipos(await tiposRes.json());
  }

  // Cada semestre precisa terminar depois de começar e não pode se sobrepor ao seguinte
  function erroSemestres(lista) {
    for (let i = 0; i < lista.length; i++) {
      const s = lista[i];
      if (!s.inicio || !s.fim) return 'Preencha o início e o fim de todos os semestres.';
      if (s.fim < s.inicio) return `O ${rotuloSemestre(s, lista)} termina antes de começar.`;
      if (i > 0 && s.inicio <= lista[i - 1].fim) return `O ${rotuloSemestre(s, lista)} começa antes do fim do semestre anterior.`;
    }
    return null;
  }

  async function saveConfig(e) {
    e.preventDefault();
    const ordenados = [...semestres].sort((a, b) => a.inicio.localeCompare(b.inicio));
    const diretorias = lerDiretorias(config.diretorias);
    const erro = erroDiretorias(diretorias) || erroSemestres(ordenados);
    if (erro) { avisar(erro); return; }

    const res = await apiFetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        limite_ttt: config.limite_ttt,
        semestre_inicio: config.semestre_inicio,
        meta_ttt_prio: config.meta_ttt_prio,
        diretorias: diretorias.join(', '),
        semestres: JSON.stringify(ordenados)
      })
    });
    if (!res.ok) { avisar('Não foi possível salvar. Entre de novo como administrador e tente outra vez.'); return; }
    setSemestres(ordenados);
    avisar('Configurações salvas.', 'sucesso');
  }

  function alterarSemestre(indice, campo, valor) {
    setSemestres(semestres.map((s, i) => i === indice ? { ...s, [campo]: valor } : s));
  }

  function adicionarAno() {
    const ultimoAno = semestres.length ? Number(semestres[semestres.length - 1].inicio.slice(0, 4)) : new Date().getFullYear() - 1;
    setSemestres([...semestres, ...semestresDoAno(ultimoAno + 1)]);
  }

  async function addTipo(e) {
    e.preventDefault();
    const res = await apiFetch('/api/eventos/tipos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(novoTipo)
    });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível criar o tipo de evento.');
      return;
    }
    setNovoTipo({ codigo: '', nome: '' });
    loadData();
  }

  const proximoAno = semestres.length ? Number(semestres[semestres.length - 1].inicio.slice(0, 4)) + 1 : new Date().getFullYear();

  return (
    <div className="min-h-screen">
      <AppNav usuario={usuario} />

      <div className="px-4 py-5 max-w-5xl mx-auto">
        <h1 className="text-2xl font-semibold tracking-tight mb-4">Configurações</h1>

        <form onSubmit={saveConfig} className="grid md:grid-cols-2 gap-4 mb-4">
          {/* Config Gerais */}
          <div className="bg-white rounded-lg border border-line p-4">
            <h2 className="font-semibold text-lg mb-4">Regras da escala</h2>
            <div className="mb-3">
              <label className="block text-sm font-medium mb-1" htmlFor="cfg-diretorias">Diretorias da unidade</label>
              <input id="cfg-diretorias" type="text" value={config.diretorias || ''} onChange={(e) => setConfig({...config, diretorias: e.target.value})}
                className="campo" placeholder="Ex.: GAB, D1, D2, D3" />
              <p className="text-xs text-gray-500 mt-1">Separadas por vírgula, até {TAMANHO_MAXIMO_DIRETORIA} caracteres cada. São as opções do cadastro de servidores.</p>
            </div>
            <div className="mb-3">
              <label className="block text-sm font-medium mb-1">Limite de Vagas TTT</label>
              <input type="number" value={config.limite_ttt || ''} onChange={(e) => setConfig({...config, limite_ttt: e.target.value})}
                className="campo" min="1" />
            </div>
            <div className="mb-3">
              <label className="block text-sm font-medium mb-1">% Mínimo TTT para Prioritários</label>
              <div className="flex items-center gap-2">
                <input type="number" value={config.meta_ttt_prio || '65'} onChange={(e) => setConfig({...config, meta_ttt_prio: e.target.value})}
                  className="campo" min="50" max="100" step="1" />
                <span className="text-gray-500 text-sm whitespace-nowrap">%</span>
              </div>
              <p className="text-xs text-gray-500 mt-1">Servidores com prioridade (substitutos eventuais) terão reserva de vagas TTT até atingir este percentual</p>
            </div>
            <div className="mb-4">
              <label className="block text-sm font-medium mb-1">Contar o % de TTT a partir de</label>
              <input type="date" value={config.semestre_inicio || ''} onChange={(e) => setConfig({...config, semestre_inicio: e.target.value})}
                className="campo" />
              <p className="text-xs text-gray-500 mt-1">A proposta de escala soma o TTT de todos os semestres desde esta data, sem zerar na virada do ano.</p>
            </div>
            <button type="submit" className="btn-primario w-full">Salvar</button>
          </div>

          {/* Calendário de semestres */}
          <div className="bg-white rounded-lg border border-line p-4">
            <h2 className="font-semibold text-lg">Calendário de semestres</h2>
            <p className="text-xs text-gray-500 mt-1 mb-3">
              Cada semestre vira uma aba na escala. As semanas fora dos semestres (recesso de fim de ano) não entram no cálculo do %.
            </p>
            <div className="overflow-x-auto mb-3"><table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-1 font-medium">Semestre</th>
                  <th className="py-1 font-medium">Início</th>
                  <th className="py-1 font-medium">Fim</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {semestres.map((s, i) => (
                  <tr key={i} className="border-b">
                    <td className="py-1.5 pr-2 whitespace-nowrap">{s.inicio ? rotuloSemestre(s, semestres) : 'Novo'}</td>
                    <td className="py-1.5 pr-2">
                      <input type="date" value={s.inicio} onChange={(e) => alterarSemestre(i, 'inicio', e.target.value)}
                        className="campo py-1.5 px-2" required />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input type="date" value={s.fim} onChange={(e) => alterarSemestre(i, 'fim', e.target.value)}
                        className="campo py-1.5 px-2" required />
                    </td>
                    <td className="py-1.5 text-right">
                      {/* Semestres já iniciados ficam: o % acumulado depende deles */}
                      {s.inicio > hoje && (
                        <button type="button" onClick={() => setSemestres(semestres.filter((_, j) => j !== i))}
                          className="text-red-700 hover:bg-red-50 rounded w-7 h-7 text-lg leading-none" title="Remover semestre" aria-label="Remover semestre">
                          &times;
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <div className="flex gap-2">
              <button type="button" onClick={adicionarAno}
                className="btn-secundario flex-1 border-navy text-navy font-medium">
                Adicionar {proximoAno}
              </button>
              <button type="submit" className="btn-primario flex-1">Salvar calendário</button>
            </div>
          </div>
        </form>

        {/* Tipos de Evento */}
        <div className="bg-white rounded-lg border border-line p-4">
          <h2 className="font-semibold text-lg mb-4">Tipos de Evento</h2>
          <form onSubmit={addTipo} className="flex gap-2 mb-4">
            <input type="text" value={novoTipo.codigo} onChange={(e) => setNovoTipo({...novoTipo, codigo: e.target.value})}
              className="campo w-28" placeholder="Código" required />
            <input type="text" value={novoTipo.nome} onChange={(e) => setNovoTipo({...novoTipo, nome: e.target.value})}
              className="campo flex-1" placeholder="Nome" required />
            <button type="submit" className="btn-primario">Adicionar tipo</button>
          </form>
          <table className="w-full text-sm">
            <thead><tr className="border-b"><th className="text-left py-1">Código</th><th className="text-left py-1">Nome</th></tr></thead>
            <tbody>
              {tipos.map(t => <tr key={t.id} className="border-b"><td className="py-1"><code>{t.codigo}</code></td><td className="py-1">{t.nome}</td></tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
