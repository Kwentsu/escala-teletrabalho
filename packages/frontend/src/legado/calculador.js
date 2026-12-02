// Portado de lib/calculador.js (app Next.js). Só mudou a leitura do banco: em vez de SQL no
// Postgres, os dados vêm das tabelas do Fabric (./dados.js). O cálculo é o mesmo.
import { lerSemestres, semestreDaData, hojeISO } from './semestres';
import { lerConfiguracoes, lerServidores, lerEventosComTipo, lerAlocacoes } from './dados';

// Normaliza data para string YYYY-MM-DD (sem timezone)
export function normalizarData(data) {
  if (!data) return null;
  if (typeof data === 'string') {
    return data.split('T')[0];
  }
  if (data instanceof Date) {
    // Usar UTC para evitar problemas de timezone
    const ano = data.getUTCFullYear();
    const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
    const dia = String(data.getUTCDate()).padStart(2, '0');
    return `${ano}-${mes}-${dia}`;
  }
  return String(data).split('T')[0];
}

// Cria Date em UTC a partir de string YYYY-MM-DD
function criarDataUTC(dataStr) {
  const [ano, mes, dia] = dataStr.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia, 12, 0, 0)); // meio-dia UTC para evitar problemas
}

// Retorna a segunda-feira da semana (usando UTC)
export function getSegundaFeira(data) {
  const dataStr = normalizarData(data);
  const d = criarDataUTC(dataStr);
  const dia = d.getUTCDay(); // 0=domingo, 1=segunda, ...
  const diff = dia === 0 ? -6 : 1 - dia; // Se domingo, volta 6 dias; senão, volta até segunda
  d.setUTCDate(d.getUTCDate() + diff);
  return normalizarData(d);
}

// Gera array de semanas entre duas datas
export function gerarSemanas(dataInicio, dataFim) {
  const semanas = [];
  const inicioStr = normalizarData(dataInicio);
  const fimStr = normalizarData(dataFim);

  let atual = criarDataUTC(getSegundaFeira(inicioStr));
  const fim = criarDataUTC(fimStr);

  while (atual <= fim) {
    const semanaInicio = normalizarData(atual);
    const sexta = new Date(atual);
    sexta.setUTCDate(sexta.getUTCDate() + 4);
    const semanaFim = normalizarData(sexta);

    semanas.push({
      inicio: semanaInicio,
      fim: semanaFim,
      label: `${formatarData(semanaInicio)} a ${formatarData(semanaFim)}`
    });

    atual.setUTCDate(atual.getUTCDate() + 7);
  }

  return semanas;
}

// Formata data para DD/MM
export function formatarData(data) {
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}`;
}

// Verifica se servidor tem exceção (para exibição de badge)
export function temExcecao(servidor) {
  return servidor.tem_funcao_comissionada ||
         servidor.eh_mae_pai_rn ||
         servidor.outra_excecao;
}

// Verifica se servidor NÃO consome vaga de TTT (exceções permanentes)
// FC e Mãe/Pai RN nunca consomem vaga, independente do status
// Substituto eventual SÓ não consome quando está EXERCENDO substituição (status SUBS)
export function naoConsomaVagaTTT(servidor) {
  return servidor.tem_funcao_comissionada ||
         servidor.eh_mae_pai_rn;
}

// Verifica se servidor tem prioridade de desempate TTT
// Substituto eventual ou outro motivo de prioridade
export function temPrioridadeDesempate(servidor) {
  return servidor.eh_substituto_eventual || !!servidor.prioridade_outros;
}

// Calcula grid completo
export async function calcularGridCompleto(inicioOverride, fimOverride) {
  const [config, todosServidores, todosEventos, todasAlocacoes] = await Promise.all([
    lerConfiguracoes(),
    lerServidores(),
    lerEventosComTipo(),
    lerAlocacoes()
  ]);

  // Sem período informado: semestre da semana atual
  const semestreAtual = semestreDaData(lerSemestres(config.semestres), hojeISO());
  const inicio = inicioOverride || semestreAtual.inicio;
  const fim = fimOverride || semestreAtual.fim;

  const semanas = gerarSemanas(inicio, fim);

  const limiteTTT = parseInt(config.limite_ttt || '6');

  // SELECT * FROM servidores WHERE ativo AND (participa_rodizio OR data_fim_estagio IS NOT NULL) ORDER BY nome
  const servidores = todosServidores.filter(s =>
    s.ativo === true && (s.participa_rodizio === true || (s.participa_rodizio === false && s.data_fim_estagio != null))
  );

  // Mapa de servidores em Estágio Probatório (EP)
  const servidoresEP = new Map();
  for (const s of servidores) {
    if (!s.participa_rodizio && s.data_fim_estagio) {
      servidoresEP.set(s.id, normalizarData(s.data_fim_estagio));
    }
  }

  const grid = [];

  for (const servidor of servidores) {
    const linha = {
      servidor: {
        id: servidor.id,
        nome: servidor.nome,
        diretoria: servidor.diretoria,
        temExcecao: temExcecao(servidor),
        tipoExcecao: servidor.tem_funcao_comissionada ? 'FC' :
                     servidor.eh_mae_pai_rn ? 'MÃE/PAI RN' :
                     servidor.outra_excecao || null,
        temPrioridade: temPrioridadeDesempate(servidor),
        ehSubstitutoEventual: servidor.eh_substituto_eventual || false,
        prioridadeOutros: servidor.prioridade_outros || null,
        dataFimEstagio: servidoresEP.has(servidor.id) ? servidoresEP.get(servidor.id) : null
      },
      semanas: [],
      estatisticas: {
        semanasTTT: 0,
        semanasTrabalho: 0,
        percentualTTT: 0
      }
    };

    for (const semana of semanas) {
      // Buscar evento na semana
      const evento = todosEventos.find(e =>
        e.servidor_id === servidor.id &&
        normalizarData(e.data_inicio) <= semana.fim &&
        normalizarData(e.data_fim) >= semana.inicio
      );

      // Buscar alocação na semana
      const alocacao = todasAlocacoes.find(a =>
        a.servidor_id === servidor.id &&
        normalizarData(a.semana_inicio) === semana.inicio
      );

      let status = 'PARCIAL';
      let statusDisplay = 'Parcial';
      let lancadoGRH = false;
      let confirmacao = 'confirmado';
      let motivoNegacao = null;

      // Verificar EP ativo (estágio probatório)
      const epAtivo = servidoresEP.has(servidor.id) && semana.inicio < servidoresEP.get(servidor.id);

      if (epAtivo) {
        status = 'EP';
        statusDisplay = 'EP';
      } else if (evento) {
        status = evento.tipo_codigo;
        statusDisplay = evento.tipo_nome;
      } else if (alocacao) {
        status = alocacao.tipo;
        confirmacao = alocacao.confirmacao || 'confirmado';
        motivoNegacao = alocacao.motivo_negacao || null;
        lancadoGRH = alocacao.lancado_grh;

        if (alocacao.tipo === 'TTT') {
          statusDisplay = confirmacao === 'pendente' ? 'Inten.' :
                          confirmacao === 'negado' ? 'Neg.' : 'TTT';
        } else {
          statusDisplay = alocacao.tipo === 'SUBS' ? 'SUBS' : 'Parcial';
        }
      }

      // Contabilizar estatísticas (EP e afastamentos não contam como semana de trabalho)
      // Pedágio é parcial presencial — conta como semana de trabalho normal
      const isPedagio = evento && evento.tipo_codigo === 'PEDAGIO';
      if (!epAtivo && (!evento || isPedagio)) {
        linha.estatisticas.semanasTrabalho++;
        // TTT só conta se confirmado (não pendente/negado)
        if (status === 'TTT' && confirmacao === 'confirmado') {
          linha.estatisticas.semanasTTT++;
        }
      }

      linha.semanas.push({
        semanaInicio: semana.inicio,
        semanaFim: semana.fim,
        label: semana.label,
        status,
        statusDisplay,
        confirmacao,
        motivoNegacao,
        lancadoGRH,
        evento: evento ? {
          id: evento.id,
          tipo: evento.tipo_codigo,
          nome: evento.tipo_nome,
          data_inicio: normalizarData(evento.data_inicio),
          data_fim: normalizarData(evento.data_fim)
        } : null,
        alocacaoId: alocacao?.id || null
      });
    }

    // Calcular percentual
    if (linha.estatisticas.semanasTrabalho > 0) {
      linha.estatisticas.percentualTTT = Math.round(
        (linha.estatisticas.semanasTTT / linha.estatisticas.semanasTrabalho) * 100
      );
    }

    grid.push(linha);
  }

  // Calcular resumo de vagas por semana
  const resumoSemanas = semanas.map(semana => {
    let vagasUsadas = 0;      // TTT confirmado que consome vaga (sem FC/Mãe-Pai RN)
    let pendentesTTT = 0;     // TTT com intenção pendente
    let totalEmTTT = 0;       // Total de pessoas em TTT confirmado
    let totalEmSUBS = 0;      // Total exercendo SUBS
    let totalAfastados = 0;   // Total em afastamento

    for (const servidor of servidores) {
      // Verificar se tem evento na semana
      const evento = todosEventos.find(e =>
        e.servidor_id === servidor.id &&
        normalizarData(e.data_inicio) <= semana.fim &&
        normalizarData(e.data_fim) >= semana.inicio
      );

      if (evento) {
        if (evento.libera_vaga) {
          totalAfastados++;
          continue;
        }
        if (evento.tipo_codigo === 'PEDAGIO') {
          // Pedágio é parcial presencial — não conta como TTT nem afastamento
          continue;
        }
        totalEmTTT++;
        continue;
      }

      // Buscar alocação na semana
      const alocacao = todasAlocacoes.find(a =>
        a.servidor_id === servidor.id &&
        normalizarData(a.semana_inicio) === semana.inicio
      );

      if (alocacao) {
        if (alocacao.tipo === 'TTT') {
          const conf = alocacao.confirmacao || 'confirmado';
          if (conf === 'pendente') {
            // Só conta como pendente (consumindo vaga) se NÃO for exceção (FC/Mãe-Pai RN)
            if (!naoConsomaVagaTTT(servidor)) {
              pendentesTTT++;
            }
          } else if (conf === 'confirmado') {
            totalEmTTT++;
            if (!naoConsomaVagaTTT(servidor)) {
              vagasUsadas++;
            }
          }
          // negado não conta em nada
        } else if (alocacao.tipo === 'SUBS') {
          totalEmSUBS++;
        }
      }
    }

    const conflito = (vagasUsadas + pendentesTTT) > limiteTTT;

    return {
      ...semana,
      limiteTTT,
      vagasUsadas,
      pendentesTTT,
      conflito,
      totalEmTTT,
      totalEmSUBS,
      totalAfastados,
      vagasDisponiveis: Math.max(0, limiteTTT - vagasUsadas)
    };
  });

  // Contar servidores com exceção: flags booleanas OU eventos ativos de FC/SUBS/MAE_PAI_RN/OUTRA_EXC
  const servidoresComExcecao = grid.filter(linha =>
    linha.servidor.temExcecao ||
    linha.semanas.some(s => ['FC', 'SUBS', 'MAE_PAI_RN', 'OUTRA_EXC'].includes(s.status))
  ).length;

  return {
    servidores: grid,
    semanas: resumoSemanas,
    totalServidores: servidores.length,
    servidoresComExcecao
  };
}

// ============================================================
// Gerador de proposta de escala com distribuição justa
// ============================================================
export async function gerarPropostaEscala(dataInicio, dataFim) {
  const [config, todosServidores, todosEventos, todasAlocacoes] = await Promise.all([
    lerConfiguracoes(),
    lerServidores(),
    lerEventosComTipo(),
    lerAlocacoes()
  ]);
  const limiteRes = { rows: config.limite_ttt != null ? [{ valor: config.limite_ttt }] : [] };
  const semInicioRes = { rows: config.semestre_inicio != null ? [{ valor: config.semestre_inicio }] : [] };
  const metaPrioRes = { rows: config.meta_ttt_prio != null ? [{ valor: config.meta_ttt_prio }] : [] };
  const semestresRes = { rows: config.semestres != null ? [{ valor: config.semestres }] : [] };
  // ativo AND (participa_rodizio OR (data_fim_estagio IS NOT NULL AND data_fim_estagio <= dataFim)) ORDER BY nome
  const servRes = { rows: todosServidores.filter(s =>
    s.ativo === true && (
      s.participa_rodizio === true ||
      (s.participa_rodizio === false && s.data_fim_estagio != null && normalizarData(s.data_fim_estagio) <= dataFim)
    )
  ) };
  const evtRes = { rows: todosEventos };
  const alocRes = { rows: todasAlocacoes.filter(a => normalizarData(a.semana_inicio) < dataInicio) };
  const alocPeriodoRes = { rows: todasAlocacoes.filter(a =>
    normalizarData(a.semana_inicio) >= dataInicio && normalizarData(a.semana_inicio) <= dataFim
  ) };

  // Início da contagem do % TTT (acumula entre semestres e anos, não zera)
  const semestreInicio = semInicioRes.rows[0]?.valor || '2026-01-19';
  const semestres = lerSemestres(semestresRes.rows[0]?.valor);
  // Só semanas dentro de algum semestre contam (o recesso de dez/jan fica de fora)
  const semanasLetivas = new Set(semestres.flatMap(s => gerarSemanas(s.inicio, s.fim).map(w => w.inicio)));
  // O preview mostra só as semanas passadas do semestre da proposta; o % continua acumulado
  const exibirDesde = getSegundaFeira(semestreDaData(semestres, dataInicio).inicio);

  const limiteTTT = parseInt(limiteRes.rows[0]?.valor || '6');
  const servidores = servRes.rows;

  // Identificar servidores EP (estágio probatório) com data de retorno
  const servidoresEP = new Map();
  for (const s of servidores) {
    if (s.participa_rodizio === false && s.data_fim_estagio) {
      servidoresEP.set(s.id, normalizarData(s.data_fim_estagio));
    }
  }
  const eventos = evtRes.rows;
  const alocPassadas = alocRes.rows;
  const alocPeriodo = alocPeriodoRes.rows;
  const semanas = gerarSemanas(dataInicio, dataFim);

  // Estatísticas passadas por servidor
  const pastStats = {};

  // Primeiro: calcular stats dos servidores com histórico real
  let somaPercent = 0, countComHistorico = 0;
  for (const s of servidores) {
    const mine = alocPassadas.filter(a => a.servidor_id === s.id);
    const ttt = mine.filter(a =>
      a.tipo === 'TTT' && (a.confirmacao || 'confirmado') === 'confirmado'
    ).length;
    pastStats[s.id] = { ttt, total: mine.length };
    if (mine.length > 0) {
      somaPercent += ttt / mine.length;
      countComHistorico++;
    }
  }

  // Média de TTT% dos servidores com histórico
  const mediaGrupo = countComHistorico > 0 ? somaPercent / countComHistorico : 0.5;

  // Servidores sem histórico (EP ou novos): inicializar com a média do grupo
  // Isso evita que entrem com 0% e acumulem TTT desproporcional
  for (const s of servidores) {
    if (pastStats[s.id].total === 0) {
      // Usar base sintética equivalente a ~4 semanas na média do grupo
      const baseSintetica = 4;
      pastStats[s.id] = {
        ttt: Math.round(mediaGrupo * baseSintetica),
        total: baseSintetica
      };
    }
  }

  // Gerar semanas passadas do semestre (antes da proposta) — usado pelo algoritmo E pelo preview
  const semanasPassadas = semestreInicio < dataInicio
    ? gerarSemanas(semestreInicio, dataFim).filter(s => s.inicio < dataInicio && semanasLetivas.has(s.inicio))
    : [];

  // Estatísticas do semestre atual (período antes da proposta, dentro do semestre)
  // Itera sobre TODAS as semanas passadas (não apenas as com alocação no BD),
  // para alinhar exatamente com o que o preview/dashboard exibe.
  // Semanas sem alocação contam como trabalho (PARCIAL implícito), mas não como TTT.
  const semStats = {};
  for (const s of servidores) {
    let ttt = 0, total = 0;
    for (const sem of semanasPassadas) {
      // Verificar evento
      const ev = eventos.find(e =>
        e.servidor_id === s.id &&
        normalizarData(e.data_inicio) <= sem.fim &&
        normalizarData(e.data_fim) >= sem.inicio
      );
      // Verificar EP
      const epAtivo = servidoresEP.has(s.id) && sem.inicio < servidoresEP.get(s.id);
      // Semanas com evento ou EP não contam como trabalho
      // Pedágio é parcial presencial — conta como semana de trabalho
      if (epAtivo) continue;
      if (ev && ev.tipo_codigo !== 'PEDAGIO') continue;
      total++;
      // Verificar se tem alocação TTT confirmada
      const aloc = alocPassadas.find(a =>
        a.servidor_id === s.id &&
        normalizarData(a.semana_inicio) === sem.inicio
      );
      if (aloc && aloc.tipo === 'TTT' && (aloc.confirmacao || 'confirmado') === 'confirmado') {
        ttt++;
      }
    }
    semStats[s.id] = { ttt, total };
  }

  const CICLO_TTT_SEMANAS = 26;   // ~180 dias
  const CICLO_PARCIAL_SEMANAS = 5; // ~30 dias
  const META_TTT_PRIO = parseFloat(metaPrioRes.rows[0]?.valor || '65') / 100; // % mínimo TTT para servidores com prioridade

  // Tracking durante a proposta
  const tr = {};
  for (const s of servidores) {
    tr[s.id] = { ttt: 0, disp: 0, cicloTTT: 0, cicloParcial: 0 };
  }

  // Inicializar ciclos a partir do histórico passado
  for (const s of servidores) {
    const weekMap = new Map(); // semana -> isTTT

    // Alocações passadas
    const myPast = alocPassadas.filter(a => a.servidor_id === s.id);
    for (const a of myPast) {
      const week = normalizarData(a.semana_inicio);
      const isTTT = a.tipo === 'TTT' && (a.confirmacao || 'confirmado') === 'confirmado';
      weekMap.set(week, isTTT);
    }

    // Semanas cobertas por eventos PEDAGIO no passado
    const pedagioEvts = eventos.filter(e => e.servidor_id === s.id && e.tipo_codigo === 'PEDAGIO');
    for (const ev of pedagioEvts) {
      const evInicio = normalizarData(ev.data_inicio);
      const evFim = normalizarData(ev.data_fim);
      if (evInicio >= dataInicio) continue; // Ignorar eventos futuros
      let cur = criarDataUTC(getSegundaFeira(evInicio));
      const limDate = criarDataUTC(dataInicio);
      while (cur < limDate) {
        const ws = normalizarData(cur);
        const curEnd = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate() + 4, 12));
        const wFim = normalizarData(curEnd);
        if (evInicio <= wFim && evFim >= ws && !weekMap.has(ws)) {
          weekMap.set(ws, false); // PEDAGIO conta como parcial
        }
        cur.setUTCDate(cur.getUTCDate() + 7);
      }
    }

    // Remover semanas cobertas por afastamentos que liberam vaga (férias, licenças, etc.)
    // Essas semanas não devem contar no ciclo pois o servidor estava ausente
    const afastamentosEvts = eventos.filter(e => e.servidor_id === s.id && e.libera_vaga === true);
    for (const ev of afastamentosEvts) {
      const evInicio = normalizarData(ev.data_inicio);
      const evFim = normalizarData(ev.data_fim);
      if (evInicio >= dataInicio) continue; // Ignorar eventos futuros
      let cur = criarDataUTC(getSegundaFeira(evInicio));
      const limDate = criarDataUTC(dataInicio);
      while (cur < limDate) {
        const ws = normalizarData(cur);
        const curEnd = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate() + 4, 12));
        const wFim = normalizarData(curEnd);
        if (evInicio <= wFim && evFim >= ws) {
          weekMap.delete(ws); // Remover semana do ciclo — servidor estava afastado
        }
        cur.setUTCDate(cur.getUTCDate() + 7);
      }
    }

    // Simular ciclo em ordem cronológica
    const sortedWeeks = [...weekMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let cTTT = 0, cParcial = 0;
    for (const [, isTTT] of sortedWeeks) {
      // Reset quando ambos thresholds atingidos (início do próximo ciclo)
      if (cTTT >= CICLO_TTT_SEMANAS && cParcial >= CICLO_PARCIAL_SEMANAS) {
        cTTT = 0;
        cParcial = 0;
      }
      if (isTTT) {
        cTTT++;
      } else {
        cParcial++;
      }
    }
    tr[s.id].cicloTTT = cTTT;
    tr[s.id].cicloParcial = cParcial;
  }

  const propostaRaw = [];
  const idsExcecao = new Set(servidores.filter(s => naoConsomaVagaTTT(s)).map(s => s.id));

  for (const sem of semanas) {
    const alocs = [];

    // Eventos nesta semana
    const comEvento = new Map();
    for (const s of servidores) {
      const ev = eventos.find(e =>
        e.servidor_id === s.id &&
        normalizarData(e.data_inicio) <= sem.fim &&
        normalizarData(e.data_fim) >= sem.inicio
      );
      if (ev) comEvento.set(s.id, ev);
    }

    // Filtrar servidores EP que ainda não retornaram nesta semana
    const emEP = new Set();
    for (const [sid, dataFimEP] of servidoresEP) {
      if (sem.inicio < dataFimEP) {
        emEP.add(sid);
      }
    }

    // Servidores com evento PEDAGIO: atualizar ciclo de pedágio no tracking
    for (const [sid, ev] of comEvento) {
      if (ev.tipo_codigo === 'PEDAGIO' && tr[sid]) {
        tr[sid].cicloParcial++;
        tr[sid].disp++;
      }
    }

    const disp = servidores.filter(s => !comEvento.has(s.id) && !emEP.has(s.id));
    const excecao = disp.filter(s => naoConsomaVagaTTT(s));
    const normais = disp.filter(s => !naoConsomaVagaTTT(s));

    // Servidores com exceção: sempre TTT (não consome vaga)
    for (const s of excecao) {
      alocs.push({ servidor_id: s.id, tipo: 'TTT' });
      tr[s.id].ttt++; tr[s.id].disp++; tr[s.id].cicloTTT++;
    }

    // Alocações existentes nesta semana (confirmados e intenções)
    // TTT confirmado = garantido, não entra na redistribuição.
    // Intenção (pendente) = preferência, o algoritmo tenta honrar.
    // Para redistribuir, use "Limpar Escala TTT" antes de propor.
    const alocsSemana = alocPeriodo.filter(a =>
      normalizarData(a.semana_inicio) === sem.inicio
    );
    const confirmadosSet = new Set();
    const intencoesSet = new Set();
    for (const a of alocsSemana) {
      if (a.tipo !== 'TTT') continue;
      const conf = a.confirmacao || 'confirmado';
      const isNormal = normais.some(s => s.id === a.servidor_id);
      if (!isNormal) continue;
      if (conf === 'confirmado') confirmadosSet.add(a.servidor_id);
      else if (conf === 'pendente') intencoesSet.add(a.servidor_id);
    }

    // Função de ordenação por fairness (reutilizável)
    // Usa % COMBINADO (histórico + período atual) para garantir justiça global.
    // Quem acumulou mais TTT no passado recebe menos agora.
    const sortFairness = (arr) => {
      // Embaralhar antes do sort (Fisher-Yates) para variação no desempate
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      arr.sort((a, b) => {
        // % atual + ajuste histórico leve (10%)
        const curA = tr[a.id].disp > 0 ? tr[a.id].ttt / tr[a.id].disp : 0;
        const curB = tr[b.id].disp > 0 ? tr[b.id].ttt / tr[b.id].disp : 0;
        const histA = pastStats[a.id].total > 0 ? pastStats[a.id].ttt / pastStats[a.id].total : mediaGrupo;
        const histB = pastStats[b.id].total > 0 ? pastStats[b.id].ttt / pastStats[b.id].total : mediaGrupo;
        const pctA = curA + 0.10 * (histA - mediaGrupo);
        const pctB = curB + 0.10 * (histB - mediaGrupo);
        if (Math.abs(pctA - pctB) > 0.02) return pctA - pctB;
        // Desempate: prioridade
        const prioA = temPrioridadeDesempate(a) ? 1 : 0;
        const prioB = temPrioridadeDesempate(b) ? 1 : 0;
        if (prioA !== prioB) return prioB - prioA;
        return 0; // Mantém a ordem do shuffle
      });
    };

    // Servidores normais: pedágio, confirmados, intenções, fairness
    let vagasUsadas = 0;
    const comIntencao = [];
    const semPreferencia = [];

    for (const s of normais) {
      tr[s.id].disp++;
      if (tr[s.id].cicloTTT >= CICLO_TTT_SEMANAS && tr[s.id].cicloParcial >= CICLO_PARCIAL_SEMANAS) {
        tr[s.id].cicloTTT = 0;
        tr[s.id].cicloParcial = 0;
      }
      const emPedagio = tr[s.id].cicloTTT >= CICLO_TTT_SEMANAS;

      if (confirmadosSet.has(s.id)) {
        // TTT confirmado: trava — respeita independente de pedágio
        alocs.push({ servidor_id: s.id, tipo: 'TTT', fixo: true });
        tr[s.id].ttt++; tr[s.id].cicloTTT++;
        vagasUsadas++;
      } else if (emPedagio) {
        // Em pedágio: parcial obrigatório (intenção não sobrepõe)
        alocs.push({ servidor_id: s.id, tipo: 'PARCIAL' });
        tr[s.id].cicloParcial++;
      } else if (intencoesSet.has(s.id)) {
        // Tem intenção: candidato prioritário (resolve abaixo)
        comIntencao.push(s);
      } else {
        // Sem preferência: entra no pool de fairness
        semPreferencia.push(s);
      }
    }

    // Separar prioritários abaixo de 65% TTT (reserva de vagas)
    const prioNeedTTT = [];
    const restoIntencao = [];
    const restoSemPref = [];
    const prioVeioDeIntencao = new Set(); // rastrear quais prioritários tinham intenção

    for (const s of comIntencao) {
      const totalTTT = pastStats[s.id].ttt + tr[s.id].ttt;
      const totalDisp = pastStats[s.id].total + tr[s.id].disp;
      const pct = totalDisp > 0 ? totalTTT / totalDisp : 0;
      if (temPrioridadeDesempate(s) && pct < META_TTT_PRIO) {
        prioNeedTTT.push(s);
        prioVeioDeIntencao.add(s.id);
      } else {
        restoIntencao.push(s);
      }
    }
    for (const s of semPreferencia) {
      const totalTTT = pastStats[s.id].ttt + tr[s.id].ttt;
      const totalDisp = pastStats[s.id].total + tr[s.id].disp;
      const pct = totalDisp > 0 ? totalTTT / totalDisp : 0;
      if (temPrioridadeDesempate(s) && pct < META_TTT_PRIO) {
        prioNeedTTT.push(s);
      } else {
        restoSemPref.push(s);
      }
    }

    // 1. Alocar TTT para prioritários abaixo de 65% (reserva)
    sortFairness(prioNeedTTT);
    let vagasRestantes = limiteTTT - vagasUsadas;
    for (const s of prioNeedTTT) {
      if (vagasRestantes > 0) {
        alocs.push({ servidor_id: s.id, tipo: 'TTT', intencao: prioVeioDeIntencao.has(s.id) });
        tr[s.id].ttt++; tr[s.id].cicloTTT++;
        vagasRestantes--;
      } else {
        alocs.push({ servidor_id: s.id, tipo: 'PARCIAL' });
        tr[s.id].cicloParcial++;
      }
    }

    // 2. Distribuir vagas restantes: intenções primeiro, depois fairness
    if (restoIntencao.length <= vagasRestantes) {
      // Todas as intenções restantes cabem — honrar todas
      for (const s of restoIntencao) {
        alocs.push({ servidor_id: s.id, tipo: 'TTT', intencao: true });
        tr[s.id].ttt++; tr[s.id].cicloTTT++;
      }
      // Preencher vagas que sobraram com fairness
      const vagasAinda = vagasRestantes - restoIntencao.length;
      sortFairness(restoSemPref);
      for (let i = 0; i < restoSemPref.length; i++) {
        const s = restoSemPref[i];
        if (i < vagasAinda) {
          alocs.push({ servidor_id: s.id, tipo: 'TTT' });
          tr[s.id].ttt++; tr[s.id].cicloTTT++;
        } else {
          alocs.push({ servidor_id: s.id, tipo: 'PARCIAL' });
          tr[s.id].cicloParcial++;
        }
      }
    } else {
      // Mais intenções do que vagas — fairness decide entre elas
      sortFairness(restoIntencao);
      for (let i = 0; i < restoIntencao.length; i++) {
        const s = restoIntencao[i];
        if (i < vagasRestantes) {
          alocs.push({ servidor_id: s.id, tipo: 'TTT', intencao: true });
          tr[s.id].ttt++; tr[s.id].cicloTTT++;
        } else {
          alocs.push({ servidor_id: s.id, tipo: 'PARCIAL' });
          tr[s.id].cicloParcial++;
        }
      }
      // Sem vagas para os sem preferência
      for (const s of restoSemPref) {
        alocs.push({ servidor_id: s.id, tipo: 'PARCIAL' });
        tr[s.id].cicloParcial++;
      }
    }

    // Backfill: maximizar vagas TTT preenchidas (prioriza quem tem MENOS % no período)
    let tttUsadas = 0;
    for (const a of alocs) {
      if (a.tipo === 'TTT') {
        const srv = servidores.find(sv => sv.id === a.servidor_id);
        if (srv && !naoConsomaVagaTTT(srv)) tttUsadas++;
      }
    }
    const vagasLivres = limiteTTT - tttUsadas;
    if (vagasLivres > 0) {
      // Buscar servidores em PARCIAL (qualquer motivo) para preencher vagas ociosas
      const promotiveis = alocs
        .filter(a => a.tipo === 'PARCIAL' && tr[a.servidor_id] && !idsExcecao.has(a.servidor_id))
        .map(a => ({ aloc: a, sid: a.servidor_id }))
        .sort((a, b) => {
          // Ordenar por menor % atual + ajuste histórico leve
          const curA = tr[a.sid].disp > 0 ? tr[a.sid].ttt / tr[a.sid].disp : 0;
          const curB = tr[b.sid].disp > 0 ? tr[b.sid].ttt / tr[b.sid].disp : 0;
          const histA = pastStats[a.sid].total > 0 ? pastStats[a.sid].ttt / pastStats[a.sid].total : mediaGrupo;
          const histB = pastStats[b.sid].total > 0 ? pastStats[b.sid].ttt / pastStats[b.sid].total : mediaGrupo;
          return (curA + 0.10 * (histA - mediaGrupo)) - (curB + 0.10 * (histB - mediaGrupo));
        });

      let promovidos = 0;
      for (const { aloc, sid } of promotiveis) {
        if (promovidos >= vagasLivres) break;
        aloc.tipo = 'TTT';
        tr[sid].ttt++;
        tr[sid].cicloTTT++;
        promovidos++;
      }
    }

    propostaRaw.push({ semana: sem, alocs, eventosMap: comEvento, emEP });
  }

  // ============================================================
  // PASSO 1: Redistribuição global de TTTs não-fixos
  // Coleta TODOS os TTTs gerados pelo algoritmo (não confirmados no BD)
  // e redistribui globalmente, priorizando servidores com menor %.
  // Confirmados (fixo) permanecem intocáveis.
  // ============================================================
  // % do semestre inteiro (passado + proposta) — garante que o % final exibido seja equalizado
  const calcPct = (sid) => {
    const totalTTT = semStats[sid].ttt + tr[sid].ttt;
    const totalDisp = semStats[sid].total + tr[sid].disp;
    return totalDisp > 0 ? totalTTT / totalDisp : 0;
  };

  const idsNormais = new Set(servidores.filter(s => !naoConsomaVagaTTT(s) && tr[s.id].disp > 0).map(s => s.id));

  // 1a. Coletar todos os TTTs não-fixos e sem intenção e converter para PARCIAL
  //     Isso "libera" os slots para redistribuição global
  //     Intenções (pendentes confirmadas pelo usuário) são preservadas
  const slotsLivresPorSemana = new Map(); // semData → quantidade de slots liberados
  for (const semData of propostaRaw) {
    let liberados = 0;
    for (const aloc of semData.alocs) {
      if (aloc.tipo === 'TTT' && !aloc.fixo && !aloc.intencao && idsNormais.has(aloc.servidor_id)) {
        aloc.tipo = 'PARCIAL';
        tr[aloc.servidor_id].ttt--;
        liberados++;
      }
    }
    if (liberados > 0) {
      slotsLivresPorSemana.set(semData, liberados);
    }
  }

  const totalSlotsLivres = [...slotsLivresPorSemana.values()].reduce((a, b) => a + b, 0);
  console.log(`[Equalização] ${totalSlotsLivres} slots livres para redistribuir entre ${idsNormais.size} servidores`);

  // 1b. Calcular % alvo ideal (considerando fixos como base)
  //     Estado agora: cada servidor tem só seus TTTs fixos (confirmados BD)
  //     Os slots livres serão redistribuídos para minimizar a variância global

  // 1c. Redistribuir slot a slot usando priority queue global
  //     A cada atribuição, o servidor com MENOR % atual recebe o próximo slot
  //     Prioridade adicional: servidores prioritários quando abaixo de 65%

  // Criar lista de todos os slots com seus candidatos elegíveis
  const todosSlots = [];
  for (const [semData, qtd] of slotsLivresPorSemana) {
    for (let i = 0; i < qtd; i++) {
      todosSlots.push(semData);
    }
  }

  // Embaralhar para variação entre propostas
  for (let i = todosSlots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [todosSlots[i], todosSlots[j]] = [todosSlots[j], todosSlots[i]];
  }

  // Atribuir cada slot ao servidor com menor % que tem PARCIAL naquela semana
  let atribuidos = 0;
  for (const semData of todosSlots) {
    // Encontrar candidatos: servidores normais com PARCIAL nesta semana
    const candidatos = semData.alocs
      .filter(a =>
        a.tipo === 'PARCIAL' &&
        idsNormais.has(a.servidor_id) &&
        !a.fixo &&
        !semData.eventosMap.has(a.servidor_id) &&
        !(semData.emEP && semData.emEP.has(a.servidor_id))
      )
      .map(a => {
        const sid = a.servidor_id;
        const pct = calcPct(sid);
        const srv = servidores.find(s => s.id === sid);
        const isPrio = srv && temPrioridadeDesempate(srv);
        // Prioridade especial: prioritários abaixo de 65% ganham boost
        const score = (isPrio && pct < META_TTT_PRIO) ? pct - 1.0 : pct;
        return { aloc: a, sid, pct, score };
      })
      .sort((a, b) => {
        if (Math.abs(a.score - b.score) > 0.001) return a.score - b.score;
        // Desempate aleatório para evitar viés sistemático
        return Math.random() - 0.5;
      });

    if (candidatos.length > 0) {
      const escolhido = candidatos[0];
      escolhido.aloc.tipo = 'TTT';
      tr[escolhido.sid].ttt++;
      atribuidos++;
    }
  }

  console.log(`[Equalização] ${atribuidos}/${totalSlotsLivres} slots redistribuídos`);

  // 1d. Log do resultado (mostra % do semestre inteiro)
  const statsLog = [];
  for (const sid of idsNormais) {
    const srv = servidores.find(s => s.id === sid);
    const semT = semStats[sid].ttt + tr[sid].ttt;
    const semD = semStats[sid].total + tr[sid].disp;
    const semPct = semD > 0 ? Math.round(semT / semD * 100) : 0;
    const propT = tr[sid].ttt, propD = tr[sid].disp;
    const propPct = propD > 0 ? Math.round(propT / propD * 100) : 0;
    statsLog.push({ nome: srv?.nome || '?', semPct, propPct, sem: `${semT}/${semD}`, prop: `${propT}/${propD}` });
  }
  statsLog.sort((a, b) => a.semPct - b.semPct);
  console.log('[Equalização] Distribuição (semestre | proposta):');
  for (const s of statsLog) {
    console.log(`  ${s.nome.padEnd(35)} sem:${s.sem.padStart(6)} = ${String(s.semPct).padStart(3)}%  prop:${s.prop.padStart(6)} = ${String(s.propPct).padStart(3)}%`);
  }

  // ============================================================
  // PASSO 2: Equalização fina — trocas par a par
  // Após a redistribuição global, ajusta residuais trocando
  // TTTs não-fixos entre servidores com alta e baixa %
  // ============================================================
  const podeSerEqualizado = (aloc, semData) => {
    return !aloc.fixo && !aloc.intencao &&
           idsNormais.has(aloc.servidor_id) &&
           !semData.eventosMap.has(aloc.servidor_id) &&
           !(semData.emEP && semData.emEP.has(aloc.servidor_id));
  };

  for (let round = 0; round < 500; round++) {
    const stats = [];
    for (const sid of idsNormais) {
      if (tr[sid].disp > 0) stats.push({ sid, pct: calcPct(sid) });
    }
    if (stats.length < 2) break;
    stats.sort((a, b) => a.pct - b.pct);

    let trocou = false;
    for (let h = stats.length - 1; h >= 1 && !trocou; h--) {
      for (let l = 0; l < h && !trocou; l++) {
        const high = stats[h], low = stats[l];
        const gap = high.pct - low.pct;
        if (gap < 0.02) continue;

        // Simular troca usando % do semestre inteiro
        const newHigh = (semStats[high.sid].ttt + tr[high.sid].ttt - 1) / (semStats[high.sid].total + tr[high.sid].disp);
        const newLow = (semStats[low.sid].ttt + tr[low.sid].ttt + 1) / (semStats[low.sid].total + tr[low.sid].disp);
        if (Math.abs(newHigh - newLow) >= gap) continue;

        // Proteger prioritários abaixo de 65%
        const highSrv = servidores.find(s => s.id === high.sid);
        if (highSrv && temPrioridadeDesempate(highSrv) && newHigh < META_TTT_PRIO) continue;

        for (const semData of propostaRaw) {
          const aH = semData.alocs.find(a => a.servidor_id === high.sid && a.tipo === 'TTT');
          const aL = semData.alocs.find(a => a.servidor_id === low.sid && a.tipo === 'PARCIAL');
          if (!aH || !aL) continue;
          if (!podeSerEqualizado(aH, semData) || !podeSerEqualizado(aL, semData)) continue;

          aH.tipo = 'PARCIAL';
          aL.tipo = 'TTT';
          tr[high.sid].ttt--;
          tr[low.sid].ttt++;
          trocou = true;
          break;
        }
      }
    }
    if (!trocou) break;
  }

  // Log do range de equalização final (% do semestre inteiro)
  const finalStats = [];
  for (const sid of idsNormais) {
    if (tr[sid].disp > 0) {
      const srv = servidores.find(s => s.id === sid);
      const semT = semStats[sid].ttt + tr[sid].ttt;
      const semD = semStats[sid].total + tr[sid].disp;
      finalStats.push({
        nome: srv?.nome || '?',
        pct: semD > 0 ? Math.round(semT / semD * 100) : 0,
        raw: `${semT}/${semD}`
      });
    }
  }
  if (finalStats.length > 0) {
    finalStats.sort((a, b) => a.pct - b.pct);
    const minPct = finalStats[0].pct;
    const maxPct = finalStats[finalStats.length - 1].pct;
    console.log(`[Equalização Final Semestre] Range: ${minPct}% - ${maxPct}% (spread: ${maxPct - minPct}pp)`);
    for (const s of finalStats) {
      console.log(`  ${s.nome.padEnd(35)} ${s.raw.padStart(6)} = ${String(s.pct).padStart(3)}%`);
    }
  }

  // ============================================================
  // PASSO 3: Embaralhamento aleatório — variação cosmética
  // Troca pares de servidores entre semanas (preserva totais)
  // Não mexe em fixos (confirmados BD) nem intenções honradas
  // ============================================================
  const podeSerTrocado = (aloc, semData) => {
    return !aloc.fixo && !aloc.intencao &&
           idsNormais.has(aloc.servidor_id) &&
           !semData.eventosMap.has(aloc.servidor_id) &&
           !(semData.emEP && semData.emEP.has(aloc.servidor_id));
  };

  const NUM_TENTATIVAS = propostaRaw.length * servidores.length;

  for (let t = 0; t < NUM_TENTATIVAS; t++) {
    const i1 = Math.floor(Math.random() * propostaRaw.length);
    const i2 = Math.floor(Math.random() * propostaRaw.length);
    if (i1 === i2) continue;

    const sem1 = propostaRaw[i1];
    const sem2 = propostaRaw[i2];

    const tttSem1 = sem1.alocs.filter(a => a.tipo === 'TTT' && podeSerTrocado(a, sem1));
    if (tttSem1.length === 0) continue;

    const a1 = tttSem1[Math.floor(Math.random() * tttSem1.length)];
    const a1emSem2 = sem2.alocs.find(a => a.servidor_id === a1.servidor_id);
    if (!a1emSem2 || a1emSem2.tipo !== 'PARCIAL') continue;
    if (sem2.eventosMap.has(a1.servidor_id) || (sem2.emEP && sem2.emEP.has(a1.servidor_id))) continue;

    const parcialSem1 = sem1.alocs.filter(a => a.tipo === 'PARCIAL' && podeSerTrocado(a, sem1));
    if (parcialSem1.length === 0) continue;

    const idxP = Math.floor(Math.random() * parcialSem1.length);
    for (let p = 0; p < parcialSem1.length; p++) {
      const a2 = parcialSem1[(idxP + p) % parcialSem1.length];
      const a2emSem2 = sem2.alocs.find(a => a.servidor_id === a2.servidor_id);
      if (!a2emSem2 || a2emSem2.tipo !== 'TTT' || a2emSem2.fixo || a2emSem2.intencao) continue;
      if (sem2.eventosMap.has(a2.servidor_id) || (sem2.emEP && sem2.emEP.has(a2.servidor_id))) continue;

      a1.tipo = 'PARCIAL';
      a1emSem2.tipo = 'TTT';
      a2.tipo = 'TTT';
      a2emSem2.tipo = 'PARCIAL';
      break;
    }
  }

  // semanasPassadas já foi gerada antes do semStats (usada pelo algoritmo e preview)

  // Montar grid para preview (formato compatível com o dashboard)
  const gridServidores = servidores.map(servidor => {
    const linha = {
      servidor: {
        id: servidor.id, nome: servidor.nome, diretoria: servidor.diretoria,
        temExcecao: temExcecao(servidor),
        tipoExcecao: servidor.tem_funcao_comissionada ? 'FC' :
                     servidor.eh_mae_pai_rn ? 'MÃE/PAI RN' :
                     servidor.outra_excecao || null,
        temPrioridade: temPrioridadeDesempate(servidor),
        ehSubstitutoEventual: servidor.eh_substituto_eventual || false,
        prioridadeOutros: servidor.prioridade_outros || null,
        dataFimEstagio: servidoresEP.has(servidor.id) ? servidoresEP.get(servidor.id) : null
      },
      semanas: [],
      estatisticas: { semanasTTT: 0, semanasTrabalho: 0, percentualTTT: 0 }
    };

    // 1) Semanas PASSADAS do semestre (read-only, para contexto)
    for (const sem of semanasPassadas) {
      const ev = eventos.find(e =>
        e.servidor_id === servidor.id &&
        normalizarData(e.data_inicio) <= sem.fim &&
        normalizarData(e.data_fim) >= sem.inicio
      );
      const epAtivo = servidoresEP.has(servidor.id) && sem.inicio < servidoresEP.get(servidor.id);
      const aloc = alocPassadas.find(a =>
        a.servidor_id === servidor.id &&
        normalizarData(a.semana_inicio) === sem.inicio &&
        normalizarData(a.semana_inicio) >= semestreInicio
      );

      let status, statusDisplay;
      if (epAtivo) {
        status = 'EP'; statusDisplay = 'EP';
      } else if (ev) {
        status = ev.tipo_codigo; statusDisplay = ev.tipo_nome;
      } else if (aloc) {
        status = aloc.tipo;
        const conf = aloc.confirmacao || 'confirmado';
        if (aloc.tipo === 'TTT') {
          statusDisplay = conf === 'pendente' ? 'Inten.' : conf === 'negado' ? 'Neg.' : 'TTT';
        } else {
          statusDisplay = aloc.tipo === 'SUBS' ? 'SUBS' : 'Parcial';
        }
      } else {
        status = 'PARCIAL'; statusDisplay = 'Parcial';
      }

      const isPedagioPassado = ev && ev.tipo_codigo === 'PEDAGIO';
      if (!epAtivo && (!ev || isPedagioPassado)) {
        linha.estatisticas.semanasTrabalho++;
        if (status === 'TTT' && (!aloc || (aloc.confirmacao || 'confirmado') === 'confirmado')) {
          linha.estatisticas.semanasTTT++;
        }
      }

      if (sem.inicio >= exibirDesde) {
        linha.semanas.push({
          semanaInicio: sem.inicio, semanaFim: sem.fim,
          label: sem.label, status, statusDisplay, passado: true
        });
      }
    }

    // 2) Semanas da PROPOSTA (editáveis)
    for (const { semana, alocs, eventosMap, emEP } of propostaRaw) {
      const ev = eventosMap.get(servidor.id);
      const aloc = alocs.find(a => a.servidor_id === servidor.id);

      let status, statusDisplay;
      if (emEP && emEP.has(servidor.id)) {
        status = 'EP';
        statusDisplay = 'EP';
      } else if (ev) {
        status = ev.tipo_codigo;
        statusDisplay = ev.tipo_nome;
      } else if (aloc) {
        status = aloc.tipo;
        statusDisplay = aloc.tipo === 'TTT' ? 'TTT' : 'Parcial';
      } else {
        status = 'PARCIAL';
        statusDisplay = 'Parcial';
      }

      const isPedagioProposta = ev && ev.tipo_codigo === 'PEDAGIO';
      if (status !== 'EP' && (!ev || isPedagioProposta)) {
        linha.estatisticas.semanasTrabalho++;
        if (status === 'TTT') linha.estatisticas.semanasTTT++;
      }

      linha.semanas.push({
        semanaInicio: semana.inicio, semanaFim: semana.fim,
        label: semana.label, status, statusDisplay, passado: false
      });
    }

    if (linha.estatisticas.semanasTrabalho > 0) {
      linha.estatisticas.percentualTTT = Math.round(
        (linha.estatisticas.semanasTTT / linha.estatisticas.semanasTrabalho) * 100
      );
    }
    return linha;
  });

  // Resumo por semana — passadas + proposta
  const resumoSemanasPassadas = semanasPassadas.filter(sem => sem.inicio >= exibirDesde).map(sem => {
    let vagasUsadas = 0, totalTTT = 0;
    for (const srv of servidores) {
      const ev = eventos.find(e =>
        e.servidor_id === srv.id &&
        normalizarData(e.data_inicio) <= sem.fim &&
        normalizarData(e.data_fim) >= sem.inicio
      );
      if (ev) {
        if (!ev.libera_vaga && ev.tipo_codigo !== 'PEDAGIO') totalTTT++;
        continue;
      }
      const aloc = alocPassadas.find(a =>
        a.servidor_id === srv.id &&
        normalizarData(a.semana_inicio) === sem.inicio &&
        normalizarData(a.semana_inicio) >= semestreInicio
      );
      if (aloc && aloc.tipo === 'TTT' && (aloc.confirmacao || 'confirmado') === 'confirmado') {
        totalTTT++;
        if (!naoConsomaVagaTTT(srv)) vagasUsadas++;
      }
    }
    return { ...sem, limiteTTT, vagasUsadas, totalEmTTT: totalTTT, passado: true };
  });

  const resumoSemanasProposta = propostaRaw.map(({ semana, alocs }) => {
    let vagasUsadas = 0, totalTTT = 0;
    for (const a of alocs) {
      if (a.tipo === 'TTT') {
        totalTTT++;
        const srv = servidores.find(s => s.id === a.servidor_id);
        if (srv && !naoConsomaVagaTTT(srv)) vagasUsadas++;
      }
    }
    return { ...semana, limiteTTT, vagasUsadas, totalEmTTT: totalTTT, passado: false };
  });

  const resumoSemanas = [...resumoSemanasPassadas, ...resumoSemanasProposta];

  // Lista plana para "Aplicar"
  const alocacoesPropostas = [];
  for (const { semana, alocs } of propostaRaw) {
    for (const a of alocs) {
      alocacoesPropostas.push({
        servidor_id: a.servidor_id, semana_inicio: semana.inicio, tipo: a.tipo
      });
    }
  }

  return {
    servidores: gridServidores,
    semanas: resumoSemanas,
    totalServidores: servidores.length,
    alocacoesPropostas,
    dataInicio,
    dataFim,
    semestreInicio: exibirDesde,
    contagemDesde: semestreInicio
  };
}
