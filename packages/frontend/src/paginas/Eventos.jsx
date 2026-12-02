import { useState, useEffect } from 'react';
import { useRouter } from '@/componentes/navegacao';
import AppNav from '@/componentes/AppNav';
import { useDialogos } from '@/componentes/Dialogos';
import { hojeISO } from '@/legado/semestres';
import { apiFetch } from '@/legado/api';

const formVazio = { servidor_id: '', tipo_evento_id: '', data_inicio: '', data_fim: '', observacao: '' };

// Mesmas cores da grade da escala
const COR_TIPO = {
  FERIAS: 'status-ferias', LC: 'status-lc', LM: 'status-lm', LP: 'status-lp',
  PORTARIA: 'status-portaria', RECESSO: 'status-recesso', OUTRO: 'status-recesso',
  PEDAGIO: 'status-pedagio', FC: 'status-fc', SUBS: 'status-subs'
};

export default function EventosPage() {
  const [eventos, setEventos] = useState([]);
  const [servidores, setServidores] = useState([]);
  const [tipos, setTipos] = useState([]);
  const [form, setForm] = useState({ ...formVazio });
  const [usuario, setUsuario] = useState(null);
  const router = useRouter();
  const { confirmar, avisar } = useDialogos();
  const hoje = hojeISO();

  useEffect(() => { checkAuth(); }, []);

  async function checkAuth() {
    const res = await apiFetch('/api/auth/check');
    const data = await res.json();
    if (!data.authenticated) router.push('/login');
    else { setUsuario(data.servidor); loadData(data.servidor); }
  }

  async function loadData(usr) {
    const u = usr || usuario;
    const [eventosRes, servidoresRes, tiposRes] = await Promise.all([
      apiFetch('/api/eventos'),
      apiFetch('/api/servidores'),
      apiFetch('/api/eventos/tipos')
    ]);
    let eventosData = await eventosRes.json();
    let servidoresData = (await servidoresRes.json()).filter(s => s.ativo);

    // Se não é admin, filtrar apenas dados do próprio servidor
    if (u && u.papel !== 'admin') {
      servidoresData = servidoresData.filter(s => String(s.id) === String(u.id));
      eventosData = eventosData.filter(e => String(e.servidor_id) === String(u.id));
    }

    // Filtrar eventos e tipos internos (gerenciados pela tela de Servidores)
    const tiposInternos = ['MAE_PAI_RN', 'OUTRA_EXC'];
    eventosData = eventosData.filter(e => !tiposInternos.includes(e.tipo_codigo));
    const tiposData = (await tiposRes.json()).filter(t => !tiposInternos.includes(t.codigo));

    setEventos(eventosData);
    setServidores(servidoresData);
    setTipos(tiposData);
    // Quem só pode lançar para si já vem com o próprio nome escolhido
    if (servidoresData.length === 1) setForm(f => ({ ...f, servidor_id: String(servidoresData[0].id) }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const res = await apiFetch('/api/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form)
    });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível salvar o evento.');
      return;
    }
    avisar('Evento salvo.', 'sucesso');
    setForm({ ...formVazio, servidor_id: servidores.length === 1 ? form.servidor_id : '' });
    loadData();
  }

  async function deleteEvento(ev) {
    const ok = await confirmar({
      titulo: `Excluir "${ev.tipo_nome}"?`,
      mensagem: `${ev.servidor_nome}, de ${formatDate(ev.data_inicio)} a ${formatDate(ev.data_fim)}.`,
      acao: 'Excluir',
      perigo: true
    });
    if (!ok) return;
    const res = await apiFetch(`/api/eventos/${ev.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível excluir o evento.');
      return;
    }
    loadData();
  }

  function formatDate(d) {
    if (!d) return '';
    // Normalizar para YYYY-MM-DD sem problemas de timezone
    const str = String(d).split('T')[0];
    const [ano, mes, dia] = str.split('-');
    return `${dia}/${mes}/${ano}`;
  }

  return (
    <div className="min-h-screen">
      <AppNav usuario={usuario} />

      <main className="px-4 py-5 max-w-6xl mx-auto space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Eventos e afastamentos</h1>
          <p className="text-sm text-ink-muted mt-0.5">Férias, licenças, portarias e outros períodos que mudam a escala.</p>
        </div>

        <div className="grid md:grid-cols-3 gap-4 items-start">
          {/* Formulário */}
          <section className="cartao p-4">
            <h2 className="font-semibold mb-3">Registrar evento</h2>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="rotulo" htmlFor="ev-servidor">Servidor *</label>
                <select id="ev-servidor" value={form.servidor_id} onChange={(e) => setForm({...form, servidor_id: e.target.value})}
                  className="campo" required disabled={servidores.length === 1}>
                  <option value="">Selecione...</option>
                  {servidores.map(s => <option key={s.id} value={s.id}>{s.nome} ({s.diretoria})</option>)}
                </select>
              </div>
              <div>
                <label className="rotulo" htmlFor="ev-tipo">Tipo *</label>
                <select id="ev-tipo" value={form.tipo_evento_id} onChange={(e) => setForm({...form, tipo_evento_id: e.target.value})}
                  className="campo" required>
                  <option value="">Selecione...</option>
                  {tipos.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="rotulo" htmlFor="ev-inicio">Início *</label>
                  <input id="ev-inicio" type="date" value={form.data_inicio} onChange={(e) => setForm({...form, data_inicio: e.target.value})}
                    className="campo" required />
                </div>
                <div>
                  <label className="rotulo" htmlFor="ev-fim">Fim *</label>
                  <input id="ev-fim" type="date" value={form.data_fim} min={form.data_inicio || undefined}
                    onChange={(e) => setForm({...form, data_fim: e.target.value})}
                    className="campo" required />
                </div>
              </div>
              <div>
                <label className="rotulo" htmlFor="ev-obs">Observação</label>
                <textarea id="ev-obs" value={form.observacao} onChange={(e) => setForm({...form, observacao: e.target.value})}
                  className="campo" rows="2"></textarea>
              </div>
              <button type="submit" className="btn-primario w-full">Salvar evento</button>
            </form>
          </section>

          {/* Lista */}
          <section className="md:col-span-2 cartao overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">Eventos registrados</h2>
              <span className="text-xs text-ink-muted">{eventos.length} no total; os já encerrados aparecem esmaecidos</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-paper text-left text-xs text-ink-muted border-b border-line">
                    <th className="py-2.5 px-4 font-medium">Servidor</th>
                    <th className="py-2.5 px-3 font-medium">Tipo</th>
                    <th className="py-2.5 px-3 font-medium">Período</th>
                    <th className="py-2.5 px-3 font-medium">Observação</th>
                    <th className="py-2.5 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {eventos.map((e) => {
                    const encerrado = String(e.data_fim).split('T')[0] < hoje;
                    return (
                      <tr key={e.id} className={`border-b border-line/70 last:border-0 hover:bg-paper ${encerrado ? 'opacity-55' : ''}`}>
                        <td className="py-2.5 px-4">
                          <div className="font-medium whitespace-nowrap">{e.servidor_nome}</div>
                          <div className="text-xs text-ink-muted">{e.diretoria}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`${COR_TIPO[e.tipo_codigo] || 'status-ferias'} px-2 py-0.5 rounded text-xs whitespace-nowrap`}>{e.tipo_nome}</span>
                        </td>
                        <td className="py-2.5 px-3 text-xs tabular whitespace-nowrap">{formatDate(e.data_inicio)} a {formatDate(e.data_fim)}</td>
                        <td className="py-2.5 px-3 text-xs text-ink-muted">{e.observacao || '—'}</td>
                        <td className="py-2.5 px-4 text-right">
                          <button onClick={() => deleteEvento(e)} className="text-sm font-medium text-red-700 hover:underline">Excluir</button>
                        </td>
                      </tr>
                    );
                  })}
                  {eventos.length === 0 && (
                    <tr><td colSpan="5" className="py-8 text-center text-ink-muted">Nenhum evento registrado. Use o formulário ao lado para registrar o primeiro.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
