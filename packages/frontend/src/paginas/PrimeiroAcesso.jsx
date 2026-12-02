import { useState } from 'react';

import { apiFetch } from '@/legado/api';
import { erroDiretorias, lerDiretorias, TAMANHO_MAXIMO_DIRETORIA } from '@/legado/diretorias';

// Aparece enquanto o app não foi configurado. Quem conclui vira administrador da escala.
export default function PrimeiroAcesso({ email, aoConcluir }) {
  const [form, setForm] = useState({ nome: '', diretorias: '', diretoria: '', limite_ttt: '6', participa_rodizio: true });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const diretorias = lerDiretorias(form.diretorias);

  async function concluir(e) {
    e.preventDefault();
    const erroDir = erroDiretorias(diretorias);
    if (erroDir) { setErro(erroDir); return; }
    setErro('');
    setSalvando(true);
    try {
      const res = await apiFetch('/api/setup', { method: 'POST', body: JSON.stringify(form) });
      const data = await res.json();
      if (!res.ok) { setErro(data.error || 'Não foi possível concluir a configuração.'); return; }
      aoConcluir();
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <form onSubmit={concluir} className="cartao p-6 w-full max-w-lg space-y-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Configuração inicial da escala</h1>
          <p className="text-sm text-ink-muted mt-1">
            O app ainda não foi configurado. Ao concluir, você ({email}) vira administrador da escala
            e pode cadastrar os servidores da unidade. Tudo isso pode ser mudado depois em Configurações e Servidores.
          </p>
        </div>

        <div>
          <label className="rotulo" htmlFor="pa-nome">Seu nome *</label>
          <input id="pa-nome" type="text" value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })}
            className="campo" required autoFocus />
        </div>

        <div>
          <label className="rotulo" htmlFor="pa-diretorias">Diretorias da unidade *</label>
          <input id="pa-diretorias" type="text" value={form.diretorias}
            onChange={e => setForm({ ...form, diretorias: e.target.value })}
            className="campo" placeholder="Ex.: GAB, D1, D2, D3" required />
          <p className="text-xs text-ink-muted mt-1">
            Separadas por vírgula, até {TAMANHO_MAXIMO_DIRETORIA} caracteres cada (use siglas).
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="rotulo" htmlFor="pa-diretoria">Sua diretoria *</label>
            <select id="pa-diretoria" value={form.diretoria} onChange={e => setForm({ ...form, diretoria: e.target.value })}
              className="campo" required>
              <option value="">{diretorias.length ? 'Selecione...' : 'Preencha as diretorias'}</option>
              {diretorias.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="rotulo" htmlFor="pa-limite">Vagas de TTT por semana *</label>
            <input id="pa-limite" type="number" min="1" value={form.limite_ttt}
              onChange={e => setForm({ ...form, limite_ttt: e.target.value })} className="campo" required />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.participa_rodizio}
            onChange={e => setForm({ ...form, participa_rodizio: e.target.checked })} />
          Eu também participo do rodízio de TTT
        </label>

        {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}

        <button type="submit" className="btn-primario w-full" disabled={salvando}>
          {salvando ? 'Configurando…' : 'Concluir e virar administrador'}
        </button>
      </form>
    </main>
  );
}
