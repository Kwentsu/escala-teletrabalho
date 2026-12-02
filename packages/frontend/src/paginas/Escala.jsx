import { useState, useEffect, useRef } from 'react';
import { useRouter } from '@/componentes/navegacao';
import Link from '@/componentes/navegacao';
import AppNav from '@/componentes/AppNav';
import { useDialogos } from '@/componentes/Dialogos';
import { lerSemestres, semestreDaData, rotuloSemestre, periodoSemestre, segundaFeira, hojeISO } from '@/legado/semestres';
import { apiFetch } from '@/legado/api';

function fmtData(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

export default function Dashboard() {
  const [grid, setGrid] = useState(null);
  const [config, setConfig] = useState({});
  const [tipos, setTipos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalData, setModalData] = useState(null);
  const [modalTab, setModalTab] = useState('alocacao'); // 'alocacao' ou 'evento'
  const [eventoForm, setEventoForm] = useState({ tipo_evento_id: '', data_fim: '' });
  const [usuario, setUsuario] = useState(null);
  const [semestres, setSemestres] = useState([]); // calendário cadastrado em Configurações
  const [semestre, setSemestre] = useState(null); // semestre exibido: { inicio, fim }
  const [carregandoGrid, setCarregandoGrid] = useState(false);
  const [rolarHoje, setRolarHoje] = useState(null); // 'auto' | 'smooth' | null
  const gridRef = useRef(null);
  const requisicaoRef = useRef(0);
  const [motivoNegacao, setMotivoNegacao] = useState('');
  const [alocacaoDataFim, setAlocacaoDataFim] = useState('');
  const [sugestaoModal, setSugestaoModal] = useState(null); // { semana, sugestoes, ... }
  const [sugestaoLoading, setSugestaoLoading] = useState(false);
  const [propostaGrid, setPropostaGrid] = useState(null);
  const [propostaAlocacoes, setPropostaAlocacoes] = useState(null);
  const [propostaDataInicio, setPropostaDataInicio] = useState('');
  const [propostaLoading, setPropostaLoading] = useState(false);
  const [temSnapshot, setTemSnapshot] = useState(false);
  const [limparModal, setLimparModal] = useState(false);
  const [limparDataInicio, setLimparDataInicio] = useState('');
  const [limparModo, setLimparModo] = useState('ttt');
  const router = useRouter();
  const { confirmar, avisar } = useDialogos();
  const semanaAtual = segundaFeira(hojeISO());

  useEffect(() => {
    checkAuth();
  }, []);

  // Depois que a grade renderiza, rola até a coluna da semana atual
  useEffect(() => {
    const container = gridRef.current;
    if (!rolarHoje || !container) return;
    const alvo = container.querySelector('th[data-semana-atual]');
    const fixa = container.querySelector('th[data-coluna-fixa]');
    if (alvo) {
      const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      container.scrollTo({
        left: alvo.offsetLeft - (fixa?.offsetWidth || 0) - 2 * alvo.offsetWidth,
        behavior: reduzirMovimento ? 'auto' : rolarHoje
      });
    }
    setRolarHoje(null);
  }, [grid, rolarHoje]);

  async function checkAuth() {
    const res = await apiFetch('/api/auth/check');
    const data = await res.json();
    if (!data.authenticated) {
      router.push('/login');
    } else {
      setUsuario(data.servidor);
      iniciar();
      if (data.servidor.papel === 'admin') checkSnapshot();
    }
  }

  // Abre no semestre da semana atual, já rolado até ela
  async function iniciar() {
    try {
      const cfg = await (await apiFetch('/api/config')).json();
      const lista = lerSemestres(cfg.semestres);
      setSemestres(lista);
      selecionarSemestre(semestreDaData(lista, hojeISO()), 'auto');
    } catch (error) {
      console.error('Erro ao carregar configurações:', error);
      setLoading(false);
    }
  }

  // Proposta começa na próxima segunda se o semestre está em andamento; senão, no início do semestre
  function inicioPadraoProposta(sem) {
    const d = new Date(semanaAtual + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 7);
    const proximaSegunda = d.toISOString().slice(0, 10);
    return proximaSegunda > sem.inicio && proximaSegunda <= sem.fim ? proximaSegunda : sem.inicio;
  }

  function selecionarSemestre(sem, rolar = null) {
    setSemestre(sem);
    setPropostaDataInicio(inicioPadraoProposta(sem));
    setPropostaGrid(null);
    setPropostaAlocacoes(null);
    loadData(sem.inicio, sem.fim, rolar);
  }

  function irParaHoje() {
    const alvo = semestreDaData(semestres, hojeISO());
    if (semestre && alvo.inicio === semestre.inicio) setRolarHoje('smooth');
    else selecionarSemestre(alvo, 'smooth');
  }

  async function checkSnapshot() {
    try {
      const res = await apiFetch('/api/alocacoes/proposta');
      const data = await res.json();
      setTemSnapshot(data.temSnapshot);
    } catch { setTemSnapshot(false); }
  }

  async function loadData(inicio, fim, rolar = null) {
    // Ignora respostas atrasadas quando o usuário troca de semestre rápido
    const requisicao = ++requisicaoRef.current;
    setCarregandoGrid(true);
    try {
      const [gridRes, configRes, tiposRes] = await Promise.all([
        apiFetch(`/api/alocacoes/grid?inicio=${inicio}&fim=${fim}`),
        apiFetch('/api/config'),
        apiFetch('/api/eventos/tipos')
      ]);
      const [novoGrid, cfg, novosTipos] = await Promise.all([gridRes.json(), configRes.json(), tiposRes.json()]);
      if (requisicao !== requisicaoRef.current) return;
      setGrid(novoGrid);
      setConfig(cfg);
      setTipos(novosTipos);
      if (rolar) setRolarHoje(rolar);
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      if (requisicao === requisicaoRef.current) {
        setCarregandoGrid(false);
        setLoading(false);
      }
    }
  }

  function isAdmin() {
    return usuario?.papel === 'admin';
  }

  function podeEditar(servidorId) {
    return isAdmin() || String(servidorId) === String(usuario?.id);
  }

  function getStatusClass(status, confirmacao) {
    // TTT com confirmacao pendente ou negado tem classe especial
    if (status === 'TTT' && confirmacao === 'pendente') return 'status-intencao';
    if (status === 'TTT' && confirmacao === 'negado') return 'status-negado';

    const classes = {
      'TTT': 'status-ttt',
      'PARCIAL': 'status-parcial',
      'SUBS': 'status-subs',
      'FC': 'status-fc',
      'FERIAS': 'status-ferias',
      'LC': 'status-lc',
      'LM': 'status-lm',
      'LP': 'status-lp',
      'PORTARIA': 'status-portaria',
      'RECESSO': 'status-recesso',
      'OUTRO': 'status-recesso',
      'EP': 'status-ep',
      'PEDAGIO': 'status-pedagio'
    };
    return classes[status] || 'status-parcial';
  }

  function openModal(servidor, semana) {
    setModalData({ servidor, semana });
    setModalTab('alocacao');
    setMotivoNegacao('');
    setAlocacaoDataFim('');
    setEventoForm({ tipo_evento_id: '', data_fim: semana.semanaFim });
  }

  function isEventoMultiSemanas(evento) {
    if (!evento?.data_inicio || !evento?.data_fim) return false;
    const inicio = new Date(evento.data_inicio);
    const fim = new Date(evento.data_fim);
    const diffDias = (fim - inicio) / (1000 * 60 * 60 * 24);
    return diffDias > 6;
  }

  async function saveStatus(tipo) {
    if (!modalData) return;

    try {
      // Calcular todas as semanas (segundas-feiras) a preencher
      const semanaInicio = modalData.semana.semanaInicio;
      const weekStarts = [semanaInicio];

      if (alocacaoDataFim) {
        let current = new Date(semanaInicio + 'T12:00:00');
        current.setDate(current.getDate() + 7);
        const end = new Date(alocacaoDataFim + 'T12:00:00');
        while (current <= end) {
          weekStarts.push(current.toISOString().split('T')[0]);
          current.setDate(current.getDate() + 7);
        }
      }

      // Para a primeira semana, verificar evento existente
      if (modalData.semana.evento) {
        const nomeEvt = modalData.semana.evento.nome;
        const ok = await confirmar({
          titulo: 'Alterar o regime desta semana?',
          mensagem: isEventoMultiSemanas(modalData.semana.evento)
            ? `O evento "${nomeEvt}" abrange várias semanas e será ajustado para liberar só esta.`
            : `O evento "${nomeEvt}" será removido desta semana.`,
          acao: 'Alterar regime'
        });
        if (!ok) return;
        // Deletar com split parcial (API trata automaticamente)
        const delUrl = isEventoMultiSemanas(modalData.semana.evento)
          ? `/api/eventos/${modalData.semana.evento.id}?semana_inicio=${modalData.semana.semanaInicio}&semana_fim=${modalData.semana.semanaFim}`
          : `/api/eventos/${modalData.semana.evento.id}`;
        const delRes = await apiFetch(delUrl, { method: 'DELETE' });
        if (!delRes.ok) {
          const delErr = await delRes.json().catch(() => ({}));
          avisar(delErr.error || 'Erro ao remover evento. Tente novamente.');
          return;
        }
      }

      // Criar alocações para todas as semanas
      let hasPendente = false;
      for (const semana of weekStarts) {
        const res = await apiFetch('/api/alocacoes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            servidor_id: modalData.servidor.id,
            semana_inicio: semana,
            tipo
          })
        });
        const data = await res.json();
        if (data.pendente) hasPendente = true;
      }

      setModalData(null);
      setAlocacaoDataFim('');
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao salvar');
    }
  }

  async function saveEvento() {
    if (!modalData || !eventoForm.tipo_evento_id) return;

    try {
      // Se tem evento existente, confirmar substituição (API trata sobreposição automaticamente)
      if (modalData.semana.evento) {
        const nomeEvt = modalData.semana.evento.nome;
        const ok = await confirmar({
          titulo: `Substituir "${nomeEvt}"?`,
          mensagem: isEventoMultiSemanas(modalData.semana.evento)
            ? `O evento "${nomeEvt}" abrange várias semanas e será ajustado para abrir espaço ao novo.`
            : `O evento "${nomeEvt}" será trocado pelo novo evento.`,
          acao: 'Substituir'
        });
        if (!ok) return;
        // Para eventos de semana única, deletar direto; multi-semana: a API de POST faz o split
        if (!isEventoMultiSemanas(modalData.semana.evento)) {
          await apiFetch(`/api/eventos/${modalData.semana.evento.id}`, { method: 'DELETE' });
        }
      }

      await apiFetch('/api/eventos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          servidor_id: modalData.servidor.id,
          tipo_evento_id: eventoForm.tipo_evento_id,
          data_inicio: modalData.semana.semanaInicio,
          data_fim: eventoForm.data_fim || modalData.semana.semanaFim,
          observacao: ''
        })
      });
      setModalData(null);
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao salvar evento');
    }
  }

  // modo: 'semana' (só a semana clicada, em evento de várias semanas) ou 'tudo'
  async function removeEvento(modo) {
    if (!modalData?.semana?.evento) return;

    const evento = modalData.semana.evento;
    let delUrl;
    if (modo === 'semana') {
      delUrl = `/api/eventos/${evento.id}?semana_inicio=${modalData.semana.semanaInicio}&semana_fim=${modalData.semana.semanaFim}`;
    } else {
      const ok = await confirmar({
        titulo: `Remover "${evento.nome}"?`,
        mensagem: isEventoMultiSemanas(evento)
          ? `O evento inteiro, de ${fmtData(evento.data_inicio)} a ${fmtData(evento.data_fim)}, será removido.`
          : 'O evento será removido desta semana.',
        acao: 'Remover',
        perigo: true
      });
      if (!ok) return;
      delUrl = `/api/eventos/${evento.id}`;
    }

    try {
      const delRes = await apiFetch(delUrl, { method: 'DELETE' });
      if (!delRes.ok) {
        const delErr = await delRes.json().catch(() => ({}));
        avisar(delErr.error || 'Erro ao remover evento. Tente novamente.');
        return;
      }
      setModalData(null);
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao remover evento');
    }
  }

  async function handleConfirmar(alocacaoId) {
    try {
      await apiFetch('/api/alocacoes/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alocacao_id: alocacaoId, acao: 'confirmar' })
      });
      setModalData(null);
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao confirmar TTT');
    }
  }

  async function handleConfirmarTodas(servidorId) {
    try {
      const res = await apiFetch('/api/alocacoes/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ servidor_id: servidorId, acao: 'confirmar' })
      });
      const data = await res.json();
      setModalData(null);
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao confirmar intenções');
    }
  }

  async function handleNegar(alocacaoId) {
    if (!motivoNegacao.trim()) {
      avisar('Motivo obrigatório para negação');
      return;
    }
    try {
      await apiFetch('/api/alocacoes/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alocacao_id: alocacaoId, acao: 'negar', motivo_negacao: motivoNegacao.trim() })
      });
      setModalData(null);
      setMotivoNegacao('');
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao negar TTT');
    }
  }

  async function openSugestaoModal(semanaInicio) {
    if (!isAdmin()) return;
    setSugestaoLoading(true);
    try {
      const res = await apiFetch(`/api/alocacoes/sugestao?semana_inicio=${semanaInicio}`);
      const data = await res.json();
      if (data.error) {
        avisar(data.error);
        return;
      }
      setSugestaoModal(data);
    } catch (error) {
      avisar('Erro ao carregar sugestões');
    } finally {
      setSugestaoLoading(false);
    }
  }

  async function aceitarSugestoes() {
    if (!sugestaoModal) return;
    try {
      for (const s of sugestaoModal.sugestoes) {
        await apiFetch('/api/alocacoes/confirmar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            alocacao_id: s.alocacaoId,
            acao: s.sugestao,
            motivo_negacao: s.sugestao === 'negar' ? 'Distribuição automática por fairness — vagas insuficientes' : undefined
          })
        });
      }
      setSugestaoModal(null);
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao aplicar sugestões');
    }
  }

  async function handleSugestaoIndividual(alocacaoId, acao, motivo) {
    try {
      await apiFetch('/api/alocacoes/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alocacao_id: alocacaoId,
          acao,
          motivo_negacao: acao === 'negar' ? (motivo || 'Negado pelo admin via sugestão') : undefined
        })
      });
      // Recarregar sugestões
      if (sugestaoModal) {
        openSugestaoModal(sugestaoModal.semana);
      }
      loadData(semestre?.inicio, semestre?.fim);
    } catch (error) {
      avisar('Erro ao processar');
    }
  }

  async function gerarProposta() {
    if (!propostaDataInicio) { avisar('Selecione uma data de início'); return; }
    if (semestre && propostaDataInicio > semestre.fim) {
      avisar(`A data de início está depois do fim do ${rotuloSemestre(semestre, semestres)} (${fmtData(semestre.fim)}). Escolha outro semestre nas abas ou ajuste a data.`);
      return;
    }
    setPropostaLoading(true);
    try {
      const res = await apiFetch('/api/alocacoes/proposta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // data_fim = fim do semestre selecionado no dashboard (não a config fixa)
        body: JSON.stringify({ data_inicio: propostaDataInicio, data_fim: semestre?.fim })
      });
      const data = await res.json();
      if (data.error) { avisar(data.error); return; }
      setPropostaGrid(data);
      setPropostaAlocacoes(data.alocacoesPropostas);
    } catch { avisar('Erro ao gerar proposta'); }
    finally { setPropostaLoading(false); }
  }

  async function aplicarProposta() {
    if (!propostaGrid || !propostaAlocacoes) return;
    const ok = await confirmar({
      titulo: 'Aplicar esta escala?',
      mensagem: `As alocações de ${fmtData(propostaGrid.dataInicio)} a ${fmtData(propostaGrid.dataFim)} serão substituídas pela proposta. A escala atual fica guardada e pode ser restaurada com "Desfazer última proposta".`,
      acao: 'Aplicar escala'
    });
    if (!ok) return;
    try {
      const res = await apiFetch('/api/alocacoes/proposta/aplicar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data_inicio: propostaGrid.dataInicio,
          data_fim: propostaGrid.dataFim,
          alocacoes: propostaAlocacoes
        })
      });
      const data = await res.json();
      if (data.error) { avisar(data.error); return; }
      setPropostaGrid(null);
      setPropostaAlocacoes(null);
      setTemSnapshot(true);
      loadData(semestre?.inicio, semestre?.fim);
      avisar('Escala aplicada.', 'sucesso');
    } catch { avisar('Erro ao aplicar proposta'); }
  }

  async function reverterProposta() {
    const ok = await confirmar({
      titulo: 'Desfazer a última proposta?',
      mensagem: 'A escala volta a ser a de antes da última proposta aplicada.',
      acao: 'Desfazer proposta',
      perigo: true
    });
    if (!ok) return;
    try {
      const res = await apiFetch('/api/alocacoes/proposta/reverter', { method: 'POST' });
      const data = await res.json();
      if (data.error) { avisar(data.error); return; }
      setTemSnapshot(false);
      loadData(semestre?.inicio, semestre?.fim);
      avisar('Escala anterior restaurada.', 'sucesso');
    } catch { avisar('Erro ao reverter'); }
  }

  async function limparEscala(modo) {
    if (!limparDataInicio) return;
    const ok = await confirmar(modo === 'ttt'
      ? {
          titulo: `Limpar o TTT a partir de ${fmtData(limparDataInicio)}?`,
          mensagem: 'Só as alocações TTT serão removidas. Eventos (férias, licenças etc.) e lançamentos Parcial/SUBS ficam.',
          acao: 'Limpar TTT',
          perigo: true
        }
      : {
          titulo: `Limpar toda a escala a partir de ${fmtData(limparDataInicio)}?`,
          mensagem: 'Todas as alocações (TTT, Parcial e SUBS) serão removidas. Eventos (férias, licenças) não são afetados.',
          acao: 'Continuar',
          perigo: true
        });
    if (!ok) return;
    if (modo === 'total' && !(await confirmar({
      titulo: 'Confirma a limpeza total?',
      mensagem: 'Esta ação não pode ser desfeita.',
      acao: 'Limpar tudo',
      perigo: true
    }))) return;
    try {
      const res = await apiFetch('/api/alocacoes/limpar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data_inicio: limparDataInicio, modo })
      });
      const data = await res.json();
      if (data.error) { avisar(data.error); return; }
      avisar(`${data.message}: ${data.deletadas} alocações removidas.`, 'sucesso');
      setLimparModal(false);
      setLimparDataInicio('');
      setLimparModo('ttt');
      loadData(semestre?.inicio, semestre?.fim);
    } catch { avisar('Erro ao limpar escala'); }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-line border-t-navy"></div>
      </div>
    );
  }

  const idxHoje = grid?.semanas?.findIndex(s => s.inicio === semanaAtual) ?? -1;
  const resumoHoje = idxHoje >= 0 ? grid.semanas[idxHoje] : null;
  const minhaSemana = idxHoje >= 0
    ? grid.servidores?.find(l => String(l.servidor.id) === String(usuario?.id))?.semanas[idxHoje]
    : null;
  const semestreDeHoje = semestres.length ? semestreDaData(semestres, hojeISO()) : null;
  const bordaTopo = 'shadow-[inset_0_1px_0_#c9d2dc]';
  const bordaBase = 'shadow-[inset_0_-1px_0_#dde3ea]';

  const legenda = [
    ['status-ttt', 'TTT'],
    ['status-intencao', 'Intenção TTT'],
    ['status-negado', 'TTT negado'],
    ['status-parcial', 'Parcial'],
    ['status-subs', 'SUBS'],
    ['status-fc', 'FC'],
    ['status-pedagio', 'Pedágio'],
    ['status-ferias', 'Afastamento'],
  ];

  return (
    <div className="min-h-screen">
      <AppNav usuario={usuario} />

      <main className="px-4 py-5 space-y-4">
        {/* Cabeçalho: semestre exibido e situação da semana atual */}
        <section className="space-y-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Escala de teletrabalho total</h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {grid?.totalServidores || 0} servidores na escala, {config.limite_ttt || 6} vagas de TTT por semana, {grid?.servidoresComExcecao || 0} com exceção
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Semestres" className="flex gap-1 overflow-x-auto max-w-full rounded-lg bg-white border border-line p-1">
              {semestres.map(s => {
                const ativo = semestre?.inicio === s.inicio;
                const atual = semestreDeHoje?.inicio === s.inicio;
                return (
                  <button
                    key={s.inicio}
                    role="tab"
                    aria-selected={ativo}
                    title={periodoSemestre(s)}
                    onClick={() => !ativo && selecionarSemestre(s, 'auto')}
                    className={`px-3 py-1.5 rounded-md text-sm whitespace-nowrap flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy ${
                      ativo ? 'bg-navy text-white font-medium' : 'text-ink hover:bg-paper'
                    }`}
                  >
                    {rotuloSemestre(s, semestres)}
                    {atual && <span className={`h-1.5 w-1.5 rounded-full ${ativo ? 'bg-white' : 'bg-navy'}`} aria-label="semestre atual" />}
                  </button>
                );
              })}
            </div>
            <button
              onClick={irParaHoje}
              className="px-4 py-2 rounded-lg text-sm font-medium border border-navy text-navy bg-white hover:bg-navy-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy"
            >
              Hoje
            </button>
            {semestre && <span className="text-sm text-ink-muted">{periodoSemestre(semestre)}</span>}
            {carregandoGrid && <span className="text-sm text-ink-muted" role="status">Carregando…</span>}
          </div>

          {resumoHoje && (
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg border border-line border-l-4 border-l-navy bg-white px-4 py-2.5 text-sm">
              <span className="font-semibold">Esta semana, {resumoHoje.inicio.slice(8)}/{resumoHoje.inicio.slice(5, 7)} a {resumoHoje.fim.slice(8)}/{resumoHoje.fim.slice(5, 7)}</span>
              <span className={resumoHoje.conflito || resumoHoje.vagasUsadas > resumoHoje.limiteTTT ? 'text-red-700' : ''}>
                <strong className="tabular">{resumoHoje.vagasUsadas}</strong> de {resumoHoje.limiteTTT} vagas TTT ocupadas
              </span>
              {resumoHoje.pendentesTTT > 0 && (
                <span className="text-orange-700">
                  <strong className="tabular">{resumoHoje.pendentesTTT}</strong> {resumoHoje.pendentesTTT === 1 ? 'intenção pendente' : 'intenções pendentes'}
                </span>
              )}
              <span><strong className="tabular">{resumoHoje.totalEmTTT}</strong> em TTT ao todo</span>
              <span><strong className="tabular">{resumoHoje.totalAfastados}</strong> afastados</span>
              {minhaSemana && <span className="text-ink-muted">Você: <strong className="text-ink">{minhaSemana.statusDisplay}</strong></span>}
            </div>
          )}
        </section>

        {/* Grade */}
        <section className={`bg-white rounded-lg border border-line overflow-hidden transition-opacity ${carregandoGrid ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-line">
            {legenda.map(([classe, texto]) => (
              <span key={classe} className={`${classe} rounded px-1.5 py-0.5 text-xs`}>{texto}</span>
            ))}
          </div>
          <div ref={gridRef} className="overflow-auto max-h-[72vh]">
          {grid?.servidores?.length > 0 ? (
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 z-20">
                {/* Linha de meses */}
                <tr>
                  <th className="sticky left-0 bg-white z-30" colSpan="3"></th>
                  {(() => {
                    const meses = [];
                    const nomesMeses = ['', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
                    let mesAtual = null;
                    let count = 0;

                    grid.semanas.forEach((s, i) => {
                      const mes = parseInt(s.inicio.split('-')[1]);
                      if (mes !== mesAtual) {
                        if (mesAtual !== null) {
                          meses.push({ nome: nomesMeses[mesAtual], count });
                        }
                        mesAtual = mes;
                        count = 1;
                      } else {
                        count++;
                      }
                      if (i === grid.semanas.length - 1) {
                        meses.push({ nome: nomesMeses[mesAtual], count });
                      }
                    });

                    return meses.map((m, i) => (
                      <th key={i} colSpan={m.count} className="bg-white px-2 pt-2 pb-1 text-left text-xs font-semibold border-l border-line">
                        {m.nome}
                      </th>
                    ));
                  })()}
                </tr>
                {/* Linha de semanas */}
                <tr>
                  <th data-coluna-fixa className={`px-3 py-2 text-left sticky left-0 bg-white z-30 font-semibold ${bordaBase}`}>Servidor</th>
                  <th className={`px-2 py-2 bg-white font-semibold ${bordaBase}`} title="Semanas em TTT / semanas de trabalho no semestre exibido">TTT</th>
                  <th className={`px-2 py-2 bg-white font-semibold ${bordaBase}`} title="% de TTT no semestre exibido">%</th>
                  {grid.semanas.map((s, i) => (
                    <th
                      key={i}
                      data-semana-atual={i === idxHoje ? '' : undefined}
                      title={i === idxHoje ? 'Semana atual' : undefined}
                      className={`px-1 py-2 text-[11px] font-medium tabular whitespace-nowrap ${bordaBase} ${i === idxHoje ? 'coluna-hoje rounded-t-md' : 'bg-white text-ink-muted'}`}
                    >
                      {s.inicio.split('-')[2]}–{s.fim.split('-')[2]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.servidores.map((linha) => {
                  const ehVoce = String(linha.servidor.id) === String(usuario?.id);
                  return (
                  <tr key={linha.servidor.id} className="group border-b border-line/70">
                    <td className="px-3 py-1.5 sticky left-0 z-10 bg-white group-hover:bg-paper shadow-[inset_-1px_0_0_#dde3ea]">
                      <div className="font-medium whitespace-nowrap">
                        {linha.servidor.nome}
                        {ehVoce && <span className="ml-1.5 text-[11px] font-semibold text-navy">você</span>}
                        {linha.servidor.temPrioridade && (
                          <span className="ml-1 bg-orange-100 text-orange-700 px-1 py-0.5 rounded text-xs" title={linha.servidor.ehSubstitutoEventual ? 'Substituto Eventual' : linha.servidor.prioridadeOutros}>Prio</span>
                        )}
                      </div>
                      <div className="text-xs text-ink-muted">
                        {linha.servidor.diretoria}
                        {linha.servidor.tipoExcecao && (
                          <span className="ml-1 bg-paper border border-line px-1 rounded">{linha.servidor.tipoExcecao}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-center tabular group-hover:bg-paper">
                      {linha.estatisticas.semanasTTT}/{linha.estatisticas.semanasTrabalho}
                    </td>
                    <td className={`px-2 py-1.5 text-center font-semibold tabular group-hover:bg-paper ${
                      linha.estatisticas.percentualTTT >= 80 ? 'text-green-700' :
                      linha.estatisticas.percentualTTT >= 50 ? 'text-yellow-700' : 'text-red-700'
                    }`}>
                      {linha.estatisticas.percentualTTT}%
                    </td>
                    {linha.semanas.map((semana, i) => {
                      const resumoSemana = grid.semanas[i];
                      const temConflito = semana.status === 'TTT' && (
                        (semana.confirmacao === 'confirmado' && resumoSemana?.conflito) ||
                        (semana.confirmacao === 'pendente' && (resumoSemana?.pendentesTTT || 0) > (resumoSemana?.limiteTTT - resumoSemana?.vagasUsadas))
                      );
                      const tooltipText = semana.confirmacao === 'negado' && semana.motivoNegacao
                        ? `${semana.statusDisplay} — Motivo: ${semana.motivoNegacao}`
                        : semana.statusDisplay;
                      return (
                        <td key={i} className={`px-1 py-1 ${i === idxHoje ? 'coluna-hoje' : 'group-hover:bg-paper'}`}>
                          <button
                            type="button"
                            className={`grid-cell ${getStatusClass(semana.status, semana.confirmacao)} ${temConflito ? 'conflito-semana' : ''}`}
                            onClick={() => openModal(linha.servidor, semana)}
                            title={`${linha.servidor.nome}, ${semana.label}: ${tooltipText}`}
                          >
                            {semana.statusDisplay.substring(0, 5)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
              </tbody>
              <tfoot className="sticky bottom-0 z-20 text-xs">
                {/* Linha de total em TTT */}
                <tr>
                  <td className={`px-3 py-1 sticky left-0 z-30 bg-white text-ink-muted ${bordaTopo}`}>Total em TTT</td>
                  <td className={`bg-white ${bordaTopo}`}></td>
                  <td className={`bg-white ${bordaTopo}`}></td>
                  {grid.semanas.map((s, i) => (
                    <td key={i} className={`px-1 py-1 text-center tabular ${bordaTopo} ${i === idxHoje ? 'coluna-hoje font-semibold' : 'bg-white text-ink-muted'}`}>
                      {s.totalEmTTT || 0}
                    </td>
                  ))}
                </tr>
                {/* Linha de intenções pendentes */}
                <tr>
                  <td className="px-3 py-1 sticky left-0 z-30 bg-white text-orange-700">Intenções pendentes</td>
                  <td className="bg-white"></td>
                  <td className="bg-white"></td>
                  {grid.semanas.map((s, i) => (
                    <td key={i} className={`px-1 py-1 text-center tabular ${i === idxHoje ? 'coluna-hoje' : 'bg-white'} ${s.pendentesTTT > 0 ? 'text-orange-700 font-bold' : 'text-ink-muted/60'}`}>
                      {s.pendentesTTT || 0}
                    </td>
                  ))}
                </tr>
                {/* Linha de vagas usadas */}
                <tr className="font-semibold">
                  <td className="px-3 py-2 sticky left-0 z-30 bg-white" title="Vagas consumidas por servidores SEM exceção">
                    Vagas TTT
                  </td>
                  <td className="bg-white"></td>
                  <td className="bg-white"></td>
                  {grid.semanas.map((s, i) => (
                    <td key={i}
                      className={`px-1 py-2 text-center tabular ${i === idxHoje ? 'ring-2 ring-inset ring-navy' : ''} ${
                        s.conflito ? 'bg-red-100 text-red-700 cursor-pointer' :
                        s.vagasDisponiveis > 0 ? 'bg-green-100 text-green-700' :
                        s.vagasUsadas > s.limiteTTT ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                      }`}
                      title={`${s.vagasUsadas} confirmadas + ${s.pendentesTTT || 0} pendentes de ${s.limiteTTT} vagas${s.conflito ? ' — CONFLITO! Clique para sugestões' : ''}`}
                      onClick={() => s.conflito && isAdmin() && openSugestaoModal(s.inicio)}
                    >
                      {s.vagasUsadas}/{s.limiteTTT}
                      {s.pendentesTTT > 0 && (
                        <span className={`ml-0.5 ${s.conflito ? 'text-red-600' : 'text-orange-600'}`}>+{s.pendentesTTT}</span>
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          ) : (
            <div className="p-8 text-center text-ink-muted">
              Nenhum servidor cadastrado.
              <Link href="/servidores" className="text-navy font-medium underline ml-2">Cadastrar servidor</Link>
            </div>
          )}
          </div>
        </section>

      {/* Proposta de Escala - Admin */}
      {isAdmin() && semestre && (
        <>
          <section className="bg-white rounded-lg border border-line p-4">
            <h2 className="text-lg font-semibold">Proposta de escala</h2>
            <p className="text-sm text-ink-muted mt-0.5 max-w-3xl">
              Distribui o TTT do {rotuloSemestre(semestre, semestres)} de forma justa, considerando o histórico acumulado,
              eventos, exceções e a regra de 180 dias TTT / 30 dias parcial. Para outro semestre, troque nas abas acima.
            </p>
            <div className="flex flex-wrap items-end gap-3 mt-3">
              <label className="text-sm">
                <span className="block text-ink-muted mb-1">Começar em</span>
                <input
                  type="date"
                  value={propostaDataInicio}
                  min={semestre.inicio}
                  max={semestre.fim}
                  onChange={(e) => setPropostaDataInicio(e.target.value)}
                  className="border border-line rounded-md px-3 py-1.5 text-sm"
                />
              </label>
              <span className="text-sm text-ink-muted pb-2">até {fmtData(semestre.fim)}</span>
              <button
                onClick={gerarProposta}
                disabled={propostaLoading || !propostaDataInicio}
                className="bg-navy text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-navy-700 disabled:opacity-50"
              >
                {propostaLoading ? 'Calculando…' : 'Propor escala'}
              </button>
              <div className="flex gap-2 ml-auto">
                {temSnapshot && (
                  <button
                    onClick={reverterProposta}
                    className="bg-white text-red-700 px-4 py-2 rounded-md text-sm hover:bg-red-50 border border-red-300"
                  >
                    Desfazer última proposta
                  </button>
                )}
                <button
                  onClick={() => setLimparModal(true)}
                  className="bg-white text-amber-800 px-4 py-2 rounded-md text-sm hover:bg-amber-50 border border-amber-300"
                >
                  Limpar escala
                </button>
              </div>
            </div>
          </section>

          {/* Preview Grid da Proposta */}
          {propostaGrid && (
            <section className="bg-white rounded-lg border-2 border-navy p-4">
              <div className="flex flex-wrap justify-between items-start gap-3 mb-4">
                <div>
                  <h3 className="font-semibold text-lg text-navy">Prévia da proposta</h3>
                  <p className="text-sm text-ink-muted">
                    De {fmtData(propostaGrid.dataInicio)} a {fmtData(propostaGrid.dataFim)}, {propostaGrid.servidores.length} servidores.
                    O % considera todo o TTT desde {fmtData(propostaGrid.contagemDesde)}.
                  </p>
                  <p className="text-xs text-ink-muted mt-1">
                    Semanas passadas aparecem esmaecidas e não são alteradas ao aplicar.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={aplicarProposta}
                    className="bg-green-700 text-white px-5 py-2 rounded-md hover:bg-green-800 font-medium"
                  >
                    Aplicar escala
                  </button>
                  <button
                    onClick={() => { setPropostaGrid(null); setPropostaAlocacoes(null); }}
                    className="bg-white text-ink px-5 py-2 rounded-md border border-line hover:bg-paper"
                  >
                    Descartar
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="bg-navy text-white">
                      <th className="px-3 py-2 text-left sticky left-0 bg-navy z-10">Servidor</th>
                      <th className="px-2 py-2">TTT</th>
                      <th className="px-2 py-2" title="% acumulado desde o início da contagem">%</th>
                      {propostaGrid.semanas.map((s, i) => (
                        <th key={i} className={`px-1 py-2 text-[11px] font-medium tabular whitespace-nowrap ${s.passado ? 'bg-ink-muted/60' : 'bg-navy-700'}`}
                            title={s.passado ? 'Passado' : 'Proposta'}>
                          {s.inicio.split('-')[2]}–{s.fim.split('-')[2]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {propostaGrid.servidores.map((linha) => (
                      <tr key={linha.servidor.id} className="border-b border-line/70 hover:bg-paper">
                        <td className="px-3 py-1.5 sticky left-0 bg-white">
                          <div className="font-medium whitespace-nowrap">
                            {linha.servidor.nome}
                            {linha.servidor.temPrioridade && (
                              <span className="ml-1 bg-orange-100 text-orange-700 px-1 py-0.5 rounded text-xs" title={linha.servidor.ehSubstitutoEventual ? 'Substituto Eventual' : linha.servidor.prioridadeOutros}>Prio</span>
                            )}
                          </div>
                          <div className="text-xs text-ink-muted">
                            {linha.servidor.diretoria}
                            {linha.servidor.tipoExcecao && (
                              <span className="ml-1 bg-paper border border-line px-1 rounded">{linha.servidor.tipoExcecao}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-center tabular">
                          {linha.estatisticas.semanasTTT}/{linha.estatisticas.semanasTrabalho}
                        </td>
                        <td className={`px-2 py-1.5 text-center font-semibold tabular ${
                          linha.estatisticas.percentualTTT >= 80 ? 'text-green-700' :
                          linha.estatisticas.percentualTTT >= 50 ? 'text-yellow-700' : 'text-red-700'
                        }`}>
                          {linha.estatisticas.percentualTTT}%
                        </td>
                        {linha.semanas.map((semana, i) => (
                          <td key={i} className={`px-1 py-1 ${semana.passado ? 'opacity-40' : ''}`}>
                            <div
                              className={`grid-cell cursor-default hover:ring-0 ${getStatusClass(semana.status, 'confirmado')}`}
                              title={`${semana.passado ? '[Passado] ' : ''}${semana.statusDisplay}`}
                            >
                              {semana.statusDisplay.substring(0, 5)}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                    {/* Vagas TTT */}
                    <tr className="font-semibold border-t-2 border-navy">
                      <td className="px-3 py-2 sticky left-0 bg-white text-xs">Vagas TTT</td>
                      <td></td>
                      <td></td>
                      {propostaGrid.semanas.map((s, i) => (
                        <td key={i} className={`px-1 py-2 text-center text-xs tabular ${
                          s.passado ? 'bg-paper text-ink-muted' :
                          s.vagasUsadas > s.limiteTTT ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                        }`}>
                          {s.vagasUsadas}/{s.limiteTTT}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
      </main>

      {/* Modal de Alocação */}
      {modalData && (
        <div className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">
                {isAdmin() && modalData.semana.status === 'TTT' && modalData.semana.confirmacao === 'pendente'
                  ? 'Intenção TTT — Pendente' : 'Alterar Status'}
              </h3>
              <button onClick={() => setModalData(null)} className="text-gray-500 hover:text-gray-700 text-xl">&times;</button>
            </div>

            <div className="mb-4 p-3 bg-gray-50 rounded">
              <p className="font-medium">{modalData.servidor.nome}</p>
              <p className="text-sm text-gray-600">{modalData.servidor.diretoria} - Semana: {modalData.semana.label}</p>
              {modalData.semana.evento && (
                <div className="text-sm mt-1 text-orange-600">
                  <p>Evento atual: {modalData.semana.evento.nome}</p>
                  {modalData.semana.evento.data_inicio && (
                    <p className="text-xs">Período: {modalData.semana.evento.data_inicio} a {modalData.semana.evento.data_fim}</p>
                  )}
                </div>
              )}
              {modalData.semana.confirmacao === 'negado' && modalData.semana.motivoNegacao && (
                <div className="text-sm mt-1 p-2 bg-red-50 rounded text-red-700">
                  TTT negado — Motivo: {modalData.semana.motivoNegacao}
                </div>
              )}
              {modalData.semana.confirmacao === 'pendente' && (
                <div className="text-sm mt-1 p-2 bg-orange-50 rounded text-orange-700 border border-orange-200">
                  Intenção TTT pendente de aprovação
                </div>
              )}
              {!podeEditar(modalData.servidor.id) && (
                <p className="text-sm mt-2 text-red-600 font-medium">Você só pode alterar sua própria linha.</p>
              )}
            </div>

            {/* Seção de Confirmação Admin — aparece para qualquer célula TTT com alocação */}
            {isAdmin() && modalData.semana.status === 'TTT' && modalData.semana.alocacaoId && (
              <div className={`mb-4 p-4 rounded border ${
                modalData.semana.confirmacao === 'pendente' ? 'bg-orange-50 border-orange-300' :
                modalData.semana.confirmacao === 'negado' ? 'bg-red-50 border-red-300' :
                'bg-green-50 border-green-300'
              }`}>
                <p className="text-sm font-bold mb-3">
                  {modalData.semana.confirmacao === 'pendente' && 'Aprovar ou negar esta intenção:'}
                  {modalData.semana.confirmacao === 'confirmado' && 'TTT confirmado — Revogar se necessário:'}
                  {modalData.semana.confirmacao === 'negado' && 'TTT negado — Pode re-confirmar:'}
                </p>

                {/* Botão Confirmar — visível se pendente ou negado */}
                {modalData.semana.confirmacao !== 'confirmado' && (
                  <button
                    onClick={() => handleConfirmar(modalData.semana.alocacaoId)}
                    className="w-full bg-green-500 text-white py-2.5 rounded hover:bg-green-600 font-medium mb-3"
                  >
                    {modalData.semana.confirmacao === 'pendente' ? 'Confirmar TTT' : 'Re-confirmar TTT'}
                  </button>
                )}

                {/* Botão Confirmar Todas — visível se há mais de 1 pendente do servidor */}
                {modalData.semana.confirmacao === 'pendente' && (() => {
                  const linhaServidor = grid?.servidores?.find(l => l.servidor.id === modalData.servidor.id);
                  const totalPendentes = linhaServidor?.semanas?.filter(s =>
                    s.status === 'TTT' && s.confirmacao === 'pendente'
                  ).length || 0;
                  return totalPendentes > 1 ? (
                    <button
                      onClick={() => handleConfirmarTodas(modalData.servidor.id)}
                      className="w-full bg-green-700 text-white py-2.5 rounded hover:bg-green-800 font-medium mb-3 text-sm"
                    >
                      Confirmar todas as {totalPendentes} intenções de {modalData.servidor.nome.split(' ')[0]}
                    </button>
                  ) : null;
                })()}

                {/* Botão Negar — visível se pendente ou confirmado */}
                {modalData.semana.confirmacao !== 'negado' && (
                  <div>
                    <label className="block text-sm font-medium mb-1 text-red-700">
                      {modalData.semana.confirmacao === 'pendente' ? 'Motivo da negação (obrigatório):' : 'Motivo da revogação (obrigatório):'}
                    </label>
                    <textarea
                      value={motivoNegacao}
                      onChange={(e) => setMotivoNegacao(e.target.value)}
                      placeholder="Informe o motivo..."
                      className="w-full border border-red-200 rounded px-3 py-2 text-sm"
                      rows={2}
                    />
                    <button
                      onClick={() => handleNegar(modalData.semana.alocacaoId)}
                      disabled={!motivoNegacao.trim()}
                      className="w-full mt-2 bg-red-500 text-white py-2.5 rounded hover:bg-red-600 font-medium disabled:bg-gray-300"
                    >
                      {modalData.semana.confirmacao === 'pendente' ? 'Negar TTT' : 'Revogar TTT'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {podeEditar(modalData.servidor.id) ? (
              <>
                {/* Tabs */}
                <div className="flex border-b mb-4">
                  <button
                    onClick={() => setModalTab('alocacao')}
                    className={`px-4 py-2 text-sm font-medium ${modalTab === 'alocacao' ? 'border-b-2 border-navy text-navy' : 'text-gray-500'}`}
                  >
                    Regime de Trabalho
                  </button>
                  <button
                    onClick={() => setModalTab('evento')}
                    className={`px-4 py-2 text-sm font-medium ${modalTab === 'evento' ? 'border-b-2 border-navy text-navy' : 'text-gray-500'}`}
                  >
                    Evento/Afastamento
                  </button>
                </div>

                {modalTab === 'alocacao' ? (
                  <div>
                    <p className="text-sm text-gray-600 mb-1">Selecione o regime de trabalho:</p>
                    <div className="text-xs bg-orange-50 border border-orange-200 rounded p-2 mb-3 text-orange-700">
                      <strong>TTT (Intenção)</strong> registra apenas uma intenção de teletrabalho total, que ficará pendente até ser confirmada ou negada por um administrador.
                    </div>
                    <div className="mb-3">
                      <label className="block text-sm font-medium mb-1">Data Fim (opcional)</label>
                      <input
                        type="date"
                        value={alocacaoDataFim}
                        onChange={(e) => setAlocacaoDataFim(e.target.value)}
                        min={modalData.semana.semanaInicio}
                        className="w-full border rounded px-3 py-2"
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        Início: {modalData.semana.semanaInicio}
                        {alocacaoDataFim && ` — Preencherá todas as semanas até ${alocacaoDataFim}`}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => saveStatus('TTT')} className="bg-green-500 text-white py-3 rounded hover:bg-green-600 font-medium">
                        TTT (Intenção)
                      </button>
                      <button onClick={() => saveStatus('PARCIAL')} className="bg-yellow-500 text-white py-3 rounded hover:bg-yellow-600 font-medium">
                        Parcial
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm text-gray-600 mb-3">Registrar afastamento:</p>
                    <div className="space-y-3">
                      <div>
                        <label className="block text-sm font-medium mb-1">Tipo de Evento</label>
                        <select
                          value={eventoForm.tipo_evento_id}
                          onChange={(e) => setEventoForm({...eventoForm, tipo_evento_id: e.target.value})}
                          className="w-full border rounded px-3 py-2"
                        >
                          <option value="">Selecione...</option>
                          {tipos.filter(t => !['MAE_PAI_RN', 'OUTRA_EXC'].includes(t.codigo)).map(t => (
                            <option key={t.id} value={t.id}>{t.nome}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium mb-1">Data Fim</label>
                        <input
                          type="date"
                          value={eventoForm.data_fim}
                          onChange={(e) => setEventoForm({...eventoForm, data_fim: e.target.value})}
                          className="w-full border rounded px-3 py-2"
                        />
                        <p className="text-xs text-gray-500 mt-1">Data início: {modalData.semana.semanaInicio}</p>
                      </div>
                      <button
                        onClick={saveEvento}
                        disabled={!eventoForm.tipo_evento_id}
                        className="w-full bg-navy text-white py-2 rounded hover:bg-navy-700 disabled:bg-gray-300"
                      >
                        Salvar Evento
                      </button>
                    </div>

                    {modalData.semana.evento && (
                      <div className="mt-4 pt-4 border-t space-y-2">
                        {isEventoMultiSemanas(modalData.semana.evento) && (
                          <button
                            onClick={() => removeEvento('semana')}
                            className="w-full bg-white text-red-700 py-2 rounded border border-red-300 hover:bg-red-50"
                          >
                            Remover só esta semana
                          </button>
                        )}
                        <button
                          onClick={() => removeEvento('tudo')}
                          className="w-full bg-red-100 text-red-700 py-2 rounded hover:bg-red-200"
                        >
                          {isEventoMultiSemanas(modalData.semana.evento)
                            ? `Remover o evento inteiro (${fmtData(modalData.semana.evento.data_inicio)} a ${fmtData(modalData.semana.evento.data_fim)})`
                            : 'Remover evento'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-gray-500 text-center py-4">Somente visualização.</p>
            )}
          </div>
        </div>
      )}

      {/* Modal de Sugestão (Admin) */}
      {sugestaoModal && (
        <div className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold">Sugestão de Distribuição TTT</h3>
              <button onClick={() => setSugestaoModal(null)} className="text-gray-500 hover:text-gray-700 text-xl">&times;</button>
            </div>

            <div className="mb-4 p-3 bg-red-50 rounded border border-red-200">
              <p className="text-sm text-red-700">
                Semana: <strong>{sugestaoModal.semana}</strong> —
                {sugestaoModal.vagasUsadas} confirmadas + {sugestaoModal.totalPendentes} pendentes para {sugestaoModal.limiteTTT} vagas.
                Restam <strong>{sugestaoModal.vagasParaPendentes}</strong> vagas para pendentes.
              </p>
            </div>

            {sugestaoModal.sugestoes.length === 0 ? (
              <p className="text-center text-gray-500 py-4">Nenhuma intenção pendente nesta semana.</p>
            ) : (
              <>
                {sugestaoModal.sugestoes.some(s => s.temPrioridade) && (
                  <div className="mb-3 p-2 bg-orange-50 rounded border border-orange-200 text-xs text-orange-700">
                    Servidores com badge <span className="bg-orange-100 text-orange-700 px-1 py-0.5 rounded font-bold">Prio</span> possuem prioridade de desempate (substituto eventual ou outro motivo). Quando dois servidores têm o mesmo %TTT, o servidor com prioridade é sugerido para confirmação primeiro.
                  </div>
                )}
                <table className="w-full text-sm mb-4">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="px-3 py-2 text-left">#</th>
                      <th className="px-3 py-2 text-left">Servidor</th>
                      <th className="px-3 py-2 text-left">Diretoria</th>
                      <th className="px-3 py-2 text-center">%TTT</th>
                      <th className="px-3 py-2 text-center">Prio</th>
                      <th className="px-3 py-2 text-center">Sugestão</th>
                      <th className="px-3 py-2 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sugestaoModal.sugestoes.map((s) => (
                      <tr key={s.alocacaoId} className={`border-b ${s.sugestao === 'confirmar' ? 'bg-green-50' : 'bg-red-50'}`}>
                        <td className="px-3 py-2">{s.prioridade}</td>
                        <td className="px-3 py-2 font-medium">{s.nome}</td>
                        <td className="px-3 py-2">{s.diretoria}</td>
                        <td className="px-3 py-2 text-center">{s.percentualTTT}%</td>
                        <td className="px-3 py-2 text-center">
                          {s.temPrioridade && (
                            <span className="bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded text-xs font-bold" title={s.ehSubstitutoEventual ? 'Substituto Eventual' : s.prioridadeOutros}>Prio</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={`px-2 py-1 rounded text-xs font-bold ${
                            s.sugestao === 'confirmar' ? 'bg-green-200 text-green-800' : 'bg-red-200 text-red-800'
                          }`}>
                            {s.sugestao === 'confirmar' ? 'CONFIRMAR' : 'NEGAR'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <div className="flex gap-1 justify-center">
                            <button
                              onClick={() => handleSugestaoIndividual(s.alocacaoId, 'confirmar')}
                              className="px-2 py-1 bg-green-500 text-white text-xs rounded hover:bg-green-600"
                            >
                              Confirmar
                            </button>
                            <button
                              onClick={() => handleSugestaoIndividual(s.alocacaoId, 'negar')}
                              className="px-2 py-1 bg-red-500 text-white text-xs rounded hover:bg-red-600"
                            >
                              Negar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <button
                  onClick={aceitarSugestoes}
                  className="w-full bg-blue-600 text-white py-3 rounded hover:bg-blue-700 font-medium"
                >
                  Aceitar Todas as Sugestões
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {/* Modal Limpar Escala */}
      {limparModal && (
        <div className="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl p-6 max-w-md w-full mx-4">
            <h3 className="font-bold text-lg mb-3">Limpar Escala</h3>

            <label className="block text-sm font-medium text-gray-700 mb-1">Data início</label>
            <input
              type="date"
              value={limparDataInicio}
              onChange={(e) => setLimparDataInicio(e.target.value)}
              className="border rounded px-3 py-2 w-full mb-4"
            />

            <div className="space-y-2 mb-4">
              <label
                className={`flex items-start gap-3 p-3 rounded border cursor-pointer ${limparModo === 'ttt' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'}`}
                onClick={() => setLimparModo('ttt')}
              >
                <input type="radio" name="limparModo" checked={limparModo === 'ttt'} onChange={() => setLimparModo('ttt')} className="mt-0.5" />
                <div>
                  <span className="font-medium text-sm">Limpar apenas TTT</span>
                  <p className="text-xs text-gray-500 mt-0.5">Remove somente alocações TTT. Mantém PARCIAL, SUBS e todos os eventos (férias, licenças, portarias, etc.).</p>
                </div>
              </label>
              <label
                className={`flex items-start gap-3 p-3 rounded border cursor-pointer ${limparModo === 'total' ? 'border-red-500 bg-red-50' : 'border-gray-200 hover:bg-gray-50'}`}
                onClick={() => setLimparModo('total')}
              >
                <input type="radio" name="limparModo" checked={limparModo === 'total'} onChange={() => setLimparModo('total')} className="mt-0.5" />
                <div>
                  <span className="font-medium text-sm text-red-700">Limpar Escala Total</span>
                  <p className="text-xs text-gray-500 mt-0.5">Remove TODAS as alocações (TTT, PARCIAL e SUBS). Eventos (férias, licenças) não são afetados. Requer confirmação dupla.</p>
                </div>
              </label>
            </div>

            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setLimparModal(false); setLimparDataInicio(''); setLimparModo('ttt'); }}
                className="px-4 py-2 rounded text-gray-700 bg-gray-200 hover:bg-gray-300"
              >
                Cancelar
              </button>
              <button
                onClick={() => limparEscala(limparModo)}
                disabled={!limparDataInicio}
                className={`px-4 py-2 rounded text-white disabled:bg-gray-400 ${limparModo === 'total' ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'}`}
              >
                {limparModo === 'total' ? 'Limpar Tudo' : 'Limpar TTT'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
