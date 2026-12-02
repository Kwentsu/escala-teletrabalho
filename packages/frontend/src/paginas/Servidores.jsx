import { useState, useEffect } from 'react';
import { useRouter } from '@/componentes/navegacao';
import AppNav from '@/componentes/AppNav';
import { useDialogos } from '@/componentes/Dialogos';
import { apiFetch } from '@/legado/api';
import { lerDiretorias } from '@/legado/diretorias';

const DATA_INDETERMINADO = '2099-12-31';
const emptyForm = { nome: '', email: '', diretoria: '', titulo: '', participa_rodizio: true, motivo_nao_rodizio: '', tem_funcao_comissionada: false, eh_mae_pai_rn: false, outra_excecao: '', eh_substituto_eventual: false, prioridade_outros: '', data_fim_estagio: '', papel: 'usuario' };
const emptyPeriodoForm = { data_inicio: '', data_fim: '', indeterminado: false };

export default function ServidoresPage() {
  const [servidores, setServidores] = useState([]);
  const [form, setForm] = useState({ ...emptyForm });
  const [editModal, setEditModal] = useState(null);
  const [editForm, setEditForm] = useState({ ...emptyForm });
  const [usuario, setUsuario] = useState(null);
  const [diretorias, setDiretorias] = useState([]);
  const router = useRouter();
  const { confirmar, avisar } = useDialogos();

  // IDs dos tipos de evento para exceções
  const [tipoIds, setTipoIds] = useState({ FC: null, MAE_PAI_RN: null, OUTRA_EXC: null });

  // Eventos de exceção do servidor sendo editado
  const [excEventos, setExcEventos] = useState({ FC: [], MAE_PAI_RN: [], OUTRA_EXC: [] });

  // Formulários de período para cada tipo
  const [excForms, setExcForms] = useState({
    FC: { ...emptyPeriodoForm },
    MAE_PAI_RN: { ...emptyPeriodoForm },
    OUTRA_EXC: { ...emptyPeriodoForm }
  });

  const isAdmin = usuario?.papel === 'admin';

  useEffect(() => { checkAuth(); }, []);

  async function checkAuth() {
    const res = await apiFetch('/api/auth/check');
    const data = await res.json();
    if (!data.authenticated) {
      router.push('/login');
    } else {
      setUsuario(data.servidor);
      loadServidores();
      if (data.servidor.papel === 'admin') {
        loadTiposExcecao();
        loadDiretorias();
      }
    }
  }

  async function loadTiposExcecao() {
    const res = await apiFetch('/api/eventos/tipos');
    const tipos = await res.json();

    const ids = { FC: null, MAE_PAI_RN: null, OUTRA_EXC: null };

    // FC já deve existir
    const fc = tipos.find(t => t.codigo === 'FC');
    if (fc) ids.FC = fc.id;

    // MAE_PAI_RN — criar se não existir
    const maePai = tipos.find(t => t.codigo === 'MAE_PAI_RN');
    if (maePai) {
      ids.MAE_PAI_RN = maePai.id;
    } else {
      const r = await apiFetch('/api/eventos/tipos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo: 'MAE_PAI_RN', nome: 'Mãe/Pai de RN', libera_vaga: false })
      });
      const d = await r.json();
      if (d.id) ids.MAE_PAI_RN = d.id;
    }

    // OUTRA_EXC — criar se não existir
    const outra = tipos.find(t => t.codigo === 'OUTRA_EXC');
    if (outra) {
      ids.OUTRA_EXC = outra.id;
    } else {
      const r = await apiFetch('/api/eventos/tipos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo: 'OUTRA_EXC', nome: 'Outra Exceção', libera_vaga: false })
      });
      const d = await r.json();
      if (d.id) ids.OUTRA_EXC = d.id;
    }

    setTipoIds(ids);
  }

  async function loadExcEventos(servidorId) {
    const res = await apiFetch(`/api/eventos?servidor_id=${servidorId}`);
    const todos = await res.json();
    setExcEventos({
      FC: todos.filter(ev => ev.tipo_codigo === 'FC'),
      MAE_PAI_RN: todos.filter(ev => ev.tipo_codigo === 'MAE_PAI_RN'),
      OUTRA_EXC: todos.filter(ev => ev.tipo_codigo === 'OUTRA_EXC')
    });
  }

  async function addPeriodo(tipoCodigo) {
    const tipoId = tipoIds[tipoCodigo];
    const periodoForm = excForms[tipoCodigo];
    if (!periodoForm.data_inicio || !tipoId || !editModal) return;
    if (!periodoForm.indeterminado && !periodoForm.data_fim) return;

    const res = await apiFetch('/api/eventos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        servidor_id: editModal.id,
        tipo_evento_id: tipoId,
        data_inicio: periodoForm.data_inicio,
        data_fim: periodoForm.indeterminado ? DATA_INDETERMINADO : periodoForm.data_fim
      })
    });
    if (!res.ok) { avisar('Não foi possível adicionar o período.'); return; }
    setExcForms(prev => ({ ...prev, [tipoCodigo]: { ...emptyPeriodoForm } }));
    loadExcEventos(editModal.id);
  }

  async function removePeriodo(ev) {
    const ok = await confirmar({
      titulo: 'Excluir este período?',
      mensagem: `${formatarDataEvento(ev.data_inicio)} a ${formatarDataEvento(ev.data_fim)}`,
      acao: 'Excluir',
      perigo: true
    });
    if (!ok) return;
    const res = await apiFetch(`/api/eventos/${ev.id}`, { method: 'DELETE' });
    if (!res.ok) { avisar('Não foi possível excluir o período.'); return; }
    if (editModal) loadExcEventos(editModal.id);
  }

  function updateExcForm(tipoCodigo, field, value) {
    setExcForms(prev => ({
      ...prev,
      [tipoCodigo]: {
        ...prev[tipoCodigo],
        [field]: value,
        // Se marcou indeterminado, limpar data_fim
        ...(field === 'indeterminado' && value ? { data_fim: '' } : {})
      }
    }));
  }

  function formatarDataEvento(dataStr) {
    if (!dataStr) return '';
    const normalized = dataStr.split('T')[0];
    if (normalized === DATA_INDETERMINADO) return 'Indeterminado';
    return new Date(normalized + 'T00:00:00').toLocaleDateString('pt-BR');
  }

  async function loadDiretorias() {
    const config = await (await apiFetch('/api/config')).json();
    setDiretorias(lerDiretorias(config.diretorias));
  }

  async function loadServidores() {
    const res = await apiFetch('/api/servidores');
    setServidores(await res.json());
  }

  async function handleCreate(e) {
    e.preventDefault();
    const res = await apiFetch('/api/servidores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form)
    });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível cadastrar o servidor.');
      return;
    }
    avisar(`${form.nome} cadastrado.`, 'sucesso');
    setForm({ ...emptyForm });
    loadServidores();
  }

  function openEdit(s) {
    setEditModal(s);
    setEditForm({
      nome: s.nome || '',
      email: s.email || '',
      diretoria: s.diretoria || '',
      titulo: s.titulo || '',
      participa_rodizio: s.participa_rodizio !== false,
      motivo_nao_rodizio: s.motivo_nao_rodizio || '',
      tem_funcao_comissionada: s.tem_funcao_comissionada || false,
      eh_mae_pai_rn: s.eh_mae_pai_rn || false,
      outra_excecao: s.outra_excecao || '',
      eh_substituto_eventual: s.eh_substituto_eventual || false,
      prioridade_outros: s.prioridade_outros || '',
      data_fim_estagio: s.data_fim_estagio ? s.data_fim_estagio.split('T')[0] : '',
      papel: s.papel === 'admin' ? 'admin' : 'usuario'
    });
    setExcEventos({ FC: [], MAE_PAI_RN: [], OUTRA_EXC: [] });
    setExcForms({
      FC: { ...emptyPeriodoForm },
      MAE_PAI_RN: { ...emptyPeriodoForm },
      OUTRA_EXC: { ...emptyPeriodoForm }
    });
    loadExcEventos(s.id);
  }

  async function handleEdit(e) {
    e.preventDefault();
    const res = await apiFetch(`/api/servidores/${editModal.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editForm)
    });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível salvar as alterações.');
      return;
    }
    avisar('Alterações salvas.', 'sucesso');
    setEditModal(null);
    loadServidores();
  }

  async function toggleAtivo(s) {
    if (s.ativo) {
      const ok = await confirmar({
        titulo: `Desativar ${s.nome}?`,
        mensagem: 'O servidor sai da escala e não consegue mais entrar no sistema. Dá para reativar depois.',
        acao: 'Desativar',
        perigo: true
      });
      if (!ok) return;
    }
    const res = await apiFetch(`/api/servidores/${s.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ativo: !s.ativo })
    });
    if (!res.ok) {
      const erro = await res.json().catch(() => ({}));
      avisar(erro.error || 'Não foi possível alterar a situação do servidor.');
      return;
    }
    loadServidores();
  }

  // Componente reutilizável de períodos
  function renderPeriodos(tipoCodigo, titulo) {
    const eventos = excEventos[tipoCodigo];
    const periodoForm = excForms[tipoCodigo];
    const canAdd = periodoForm.data_inicio && (periodoForm.indeterminado || periodoForm.data_fim);

    return (
      <div className="rounded-lg border border-line bg-paper p-4">
        <h4 className="text-sm font-semibold mb-3">{titulo}</h4>
        {eventos.length > 0 ? (
          <ul className="space-y-2 mb-3">
            {eventos.map(ev => (
              <li key={ev.id} className="flex items-center justify-between bg-white rounded-md px-3 py-2 text-sm border border-line">
                <span className="tabular">
                  {formatarDataEvento(ev.data_inicio)} a {formatarDataEvento(ev.data_fim)}
                </span>
                <button type="button" onClick={() => removePeriodo(ev)}
                  className="text-red-700 hover:underline text-xs font-medium">Excluir</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-ink-muted mb-3">Nenhum período cadastrado.</p>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[130px]">
            <label className="block text-xs text-ink-muted mb-1">Início</label>
            <input type="date" value={periodoForm.data_inicio}
              onChange={(e) => updateExcForm(tipoCodigo, 'data_inicio', e.target.value)}
              className="campo py-1.5" />
          </div>
          <div className="flex-1 min-w-[130px]">
            <label className="block text-xs text-ink-muted mb-1">Fim</label>
            <input type="date" value={periodoForm.data_fim} min={periodoForm.data_inicio || undefined}
              onChange={(e) => updateExcForm(tipoCodigo, 'data_fim', e.target.value)}
              disabled={periodoForm.indeterminado}
              className="campo py-1.5" />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-ink-muted whitespace-nowrap pb-2">
            <input type="checkbox" checked={periodoForm.indeterminado}
              onChange={(e) => updateExcForm(tipoCodigo, 'indeterminado', e.target.checked)} />
            Indeterminado
          </label>
          <button type="button" onClick={() => addPeriodo(tipoCodigo)} disabled={!canAdd} className="btn-primario py-1.5">
            Adicionar período
          </button>
        </div>
      </div>
    );
  }

  // Diretorias cadastradas em Configurações; a atual do servidor continua na lista mesmo se saiu de lá
  function dirOptions(atual) {
    const opcoes = atual && !diretorias.includes(atual) ? [...diretorias, atual] : diretorias;
    return (
      <>
        <option value="">{diretorias.length ? 'Selecione...' : 'Cadastre as diretorias em Configurações'}</option>
        {opcoes.map(d => <option key={d} value={d}>{d}</option>)}
      </>
    );
  }

  const ativos = servidores.filter(s => s.ativo).length;

  return (
    <div className="min-h-screen">
      <AppNav usuario={usuario} />

      <main className="px-4 py-5 max-w-7xl mx-auto space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Servidores</h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {ativos} ativos de {servidores.length} cadastrados
          </p>
        </div>

        {/* Formulário de cadastro - apenas admin */}
        {isAdmin && (
          <section className="cartao p-4">
            <h2 className="font-semibold mb-3">Cadastrar servidor</h2>
            <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-[2fr_2fr_1fr_auto] items-end">
              <div>
                <label className="rotulo" htmlFor="novo-nome">Nome *</label>
                <input id="novo-nome" type="text" value={form.nome} onChange={(e) => setForm({...form, nome: e.target.value})}
                  className="campo" required />
              </div>
              <div>
                <label className="rotulo" htmlFor="novo-email">Email</label>
                <input id="novo-email" type="email" value={form.email} onChange={(e) => setForm({...form, email: e.target.value})}
                  className="campo" placeholder="email@tcu.gov.br" />
              </div>
              <div>
                <label className="rotulo" htmlFor="novo-dir">Diretoria *</label>
                <select id="novo-dir" value={form.diretoria} onChange={(e) => setForm({...form, diretoria: e.target.value})}
                  className="campo" required>
                  {dirOptions(form.diretoria)}
                </select>
              </div>
              <button type="submit" className="btn-primario">Cadastrar</button>
            </form>
          </section>
        )}

        {/* Lista */}
        <section className="cartao overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-paper text-left text-xs text-ink-muted border-b border-line">
                  <th className="py-2.5 px-4 font-medium">Servidor</th>
                  <th className="py-2.5 px-3 font-medium">Diretoria</th>
                  <th className="py-2.5 px-3 font-medium">Título</th>
                  <th className="py-2.5 px-3 font-medium">Situação</th>
                  <th className="py-2.5 px-3 font-medium">Exceções e prioridades</th>
                  {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Ações</th>}
                </tr>
              </thead>
              <tbody>
                {servidores.map((s) => (
                  <tr key={s.id} className={`border-b border-line/70 last:border-0 hover:bg-paper ${s.ativo ? '' : 'text-ink-muted'}`}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium whitespace-nowrap">
                        {s.nome}
                        {String(s.id) === String(usuario?.id) && <span className="ml-1.5 text-[11px] font-semibold text-navy">você</span>}
                      </div>
                      <div className="text-xs text-ink-muted">{s.email}</div>
                    </td>
                    <td className="py-2.5 px-3">{s.diretoria}</td>
                    <td className="py-2.5 px-3 text-xs text-ink-muted">{s.titulo}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${s.ativo ? 'bg-green-100 text-green-800' : 'bg-paper border border-line text-ink-muted'}`}>
                          {s.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                        {s.papel === 'admin' && <span className="px-2 py-0.5 rounded text-xs font-medium bg-navy text-white">Admin</span>}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <div className="flex flex-wrap gap-1">
                        {s.participa_rodizio === false && (
                          s.motivo_nao_rodizio === 'Estágio Probatório' && s.data_fim_estagio ? (
                            <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded" title="Estágio Probatório">
                              EP até {new Date(s.data_fim_estagio.split('T')[0] + 'T00:00:00').toLocaleDateString('pt-BR')}
                            </span>
                          ) : (
                            <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded" title={s.motivo_nao_rodizio || 'Sem motivo'}>
                              Fora do rodízio{s.motivo_nao_rodizio ? `: ${s.motivo_nao_rodizio}` : ''}
                            </span>
                          )
                        )}
                        {s.tem_funcao_comissionada && <span className="status-fc px-1.5 py-0.5 rounded">FC</span>}
                        {s.eh_mae_pai_rn && <span className="bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">Mãe/Pai RN</span>}
                        {s.outra_excecao && <span className="bg-paper border border-line px-1.5 py-0.5 rounded">{s.outra_excecao}</span>}
                        {s.eh_substituto_eventual && <span className="bg-orange-100 text-orange-800 px-1.5 py-0.5 rounded">Substituto eventual</span>}
                        {s.prioridade_outros && <span className="bg-orange-100 text-orange-800 px-1.5 py-0.5 rounded" title={s.prioridade_outros}>Prio</span>}
                      </div>
                    </td>
                    {isAdmin && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button onClick={() => openEdit(s)} className="link-acao mr-4">Editar</button>
                        <button onClick={() => toggleAtivo(s)} className={`text-sm font-medium hover:underline ${s.ativo ? 'text-red-700' : 'text-green-700'}`}>
                          {s.ativo ? 'Desativar' : 'Reativar'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Modal de Edição */}
      {editModal && (
        <div className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="editar-titulo" className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white flex justify-between items-center px-6 py-4 border-b border-line">
              <h3 id="editar-titulo" className="text-lg font-semibold">Editar {editModal.nome}</h3>
              <button onClick={() => setEditModal(null)} className="text-ink-muted hover:text-ink text-2xl leading-none" aria-label="Fechar">&times;</button>
            </div>

            <form onSubmit={handleEdit} className="p-6 space-y-5">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="rotulo" htmlFor="ed-nome">Nome *</label>
                  <input id="ed-nome" type="text" value={editForm.nome} onChange={(e) => setEditForm({...editForm, nome: e.target.value})}
                    className="campo" required />
                </div>
                <div>
                  <label className="rotulo" htmlFor="ed-email">Email</label>
                  <input id="ed-email" type="email" value={editForm.email} onChange={(e) => setEditForm({...editForm, email: e.target.value})}
                    className="campo" placeholder="email@tcu.gov.br" />
                </div>
                <div>
                  <label className="rotulo" htmlFor="ed-dir">Diretoria *</label>
                  <select id="ed-dir" value={editForm.diretoria} onChange={(e) => setEditForm({...editForm, diretoria: e.target.value})}
                    className="campo" required>
                    {dirOptions(editModal.diretoria)}
                  </select>
                </div>
                <div>
                  <label className="rotulo" htmlFor="ed-titulo">Título</label>
                  <input id="ed-titulo" type="text" value={editForm.titulo} onChange={(e) => setEditForm({...editForm, titulo: e.target.value})}
                    className="campo" placeholder="Ex: Auditor, Diretor, Assessor..." />
                </div>
              </div>

              <fieldset className="rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-semibold">Acesso</legend>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={editForm.papel === 'admin'}
                    onChange={(e) => setEditForm({...editForm, papel: e.target.checked ? 'admin' : 'usuario'})} />
                  Administrador da escala
                </label>
                <p className="text-xs text-ink-muted mt-1">
                  Cadastra servidores, confirma intenções de TTT, gera propostas e muda as configurações. Precisa ter email.
                </p>
              </fieldset>

              <fieldset className="rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-semibold">Participação no rodízio</legend>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={editForm.participa_rodizio}
                    onChange={(e) => setEditForm({...editForm, participa_rodizio: e.target.checked, motivo_nao_rodizio: e.target.checked ? '' : editForm.motivo_nao_rodizio, data_fim_estagio: e.target.checked ? '' : editForm.data_fim_estagio})} />
                  Participa do rodízio TTT
                </label>
                {!editForm.participa_rodizio && (
                  <div className="mt-3 ml-6 space-y-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox"
                        checked={editForm.motivo_nao_rodizio === 'Estágio Probatório'}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setEditForm({...editForm, motivo_nao_rodizio: 'Estágio Probatório'});
                          } else {
                            setEditForm({...editForm, motivo_nao_rodizio: '', data_fim_estagio: ''});
                          }
                        }} />
                      Estágio Probatório
                    </label>
                    {editForm.motivo_nao_rodizio === 'Estágio Probatório' ? (
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">Data fim do estágio</label>
                        <input type="date" value={editForm.data_fim_estagio}
                          onChange={(e) => setEditForm({...editForm, data_fim_estagio: e.target.value})}
                          className="campo" />
                        <p className="text-xs text-ink-muted mt-1">O servidor entra automaticamente no rodízio depois desta data.</p>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">Motivo (ex: Função Gerencial, Em treinamento...)</label>
                        <input type="text" value={editForm.motivo_nao_rodizio}
                          onChange={(e) => setEditForm({...editForm, motivo_nao_rodizio: e.target.value})}
                          className="campo" placeholder="Motivo pelo qual não participa..." />
                      </div>
                    )}
                    <p className="text-xs text-ink-muted">O servidor fica fora da grade da escala.</p>
                  </div>
                )}
              </fieldset>

              <fieldset className="rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-semibold">Prioridades (desempate TTT)</legend>
                <p className="text-xs text-ink-muted mb-3">Servidores com prioridade vencem desempates quando dois ou mais têm o mesmo %TTT.</p>
                <label className="flex items-center gap-2 text-sm mb-3">
                  <input type="checkbox" checked={editForm.eh_substituto_eventual}
                    onChange={(e) => setEditForm({...editForm, eh_substituto_eventual: e.target.checked})} />
                  Substituto Eventual
                </label>
                <label className="block text-xs text-ink-muted mb-1" htmlFor="ed-prio">Outros motivos de prioridade</label>
                <input id="ed-prio" type="text" value={editForm.prioridade_outros}
                  onChange={(e) => setEditForm({...editForm, prioridade_outros: e.target.value})}
                  className="campo" placeholder="Ex: Servidor em readaptação..." />
              </fieldset>

              <fieldset className="rounded-lg border border-line p-4 space-y-3">
                <legend className="px-1 text-sm font-semibold">Exceções (não consomem vaga TTT)</legend>
                <div className="grid md:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={editForm.tem_funcao_comissionada}
                      onChange={(e) => setEditForm({...editForm, tem_funcao_comissionada: e.target.checked})} />
                    Função (Especialista/Cac)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={editForm.eh_mae_pai_rn}
                      onChange={(e) => setEditForm({...editForm, eh_mae_pai_rn: e.target.checked})} />
                    Mãe/Pai de RN
                  </label>
                </div>
                <input type="text" value={editForm.outra_excecao} onChange={(e) => setEditForm({...editForm, outra_excecao: e.target.value})}
                  className="campo" placeholder="Outra exceção (ex: PCD)..." aria-label="Outra exceção" />

                {editForm.tem_funcao_comissionada && renderPeriodos('FC', 'Períodos FC (Especialista/Cac)')}
                {editForm.eh_mae_pai_rn && renderPeriodos('MAE_PAI_RN', 'Períodos Mãe/Pai de RN')}
                {editForm.outra_excecao && renderPeriodos('OUTRA_EXC', `Períodos ${editForm.outra_excecao}`)}
              </fieldset>

              <div className="flex justify-end gap-3 pt-4 border-t border-line">
                <button type="button" onClick={() => setEditModal(null)} className="btn-secundario">Cancelar</button>
                <button type="submit" className="btn-primario">Salvar alterações</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
