import { useEffect, useMemo, useState } from 'react';
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  addMonths, subMonths, format, isSameMonth, isToday,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Cake, Check, Users, CalendarPlus, CalendarX, RotateCcw } from 'lucide-react';
import { agendaApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useStore } from '../store';
import { useViewReady } from '../navLoading';
import { ViewLoader } from './ViewLoader';
import { AniversarioModal } from './AniversarioModal';
import { TIPO_INTERACAO_CONFIG, formatPeriodoAtividade, PODE_CANCELAR } from '../utils';
import { canWriteCorretoresModule } from '../permissions';
import { CancelarTreinamentoModal } from './CancelarTreinamentoModal';
import { DiaAgendaModal } from './DiaAgendaModal';
import { EventoAgendaFormModal } from './EventoAgendaFormModal';
import { EventoCorretoresModal } from './EventoCorretoresModal';
import { getViewCache, setViewCache } from '../lib/viewCache';
import type { AniversarioAgenda, SaudacaoAniversario, AtividadeAgenda, TipoInteracao, EventoAgenda } from '../types';

/**
 * Únicos tipos de atividade que viram compromisso na agenda — nota, proposta, especulação,
 * e-mail e os registros automáticos do funil (que são nota) ficam de fora. Espelha
 * TIPOS_NA_AGENDA no backend, que já filtra na consulta; aqui é só para não exibir o que
 * estiver no cache de uma versão anterior da tela.
 */
const TIPOS_NA_AGENDA = new Set<TipoInteracao>([
  'ligacao', 'whatsapp', 'reuniao', 'treinamento',
  'atendimento_cliente', 'atendimento_corretor', 'atendimento_cliente_online', 'videochamada',
  'visita', 'visita_obra', 'visita_imobiliaria', 'almoco', 'evento',
]);

// Mês aberto e agenda já carregada sobrevivem a trocar de menu e voltar (ver lib/viewCache).
const CACHE_KEY = 'agenda';
interface AgendaCache {
  currentMonth: Date;
  aniversarios: AniversarioAgenda[];
  atividades: AtividadeAgenda[];
  eventos: EventoAgenda[];
  /** Filtro por pessoa da visão da Diretoria; '' = agenda de todos. */
  responsavelId: string;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/**
 * Quantas linhas uma célula do calendário mostra antes de recolher o resto em "+N mais".
 *
 * O teto vale para o dia INTEIRO — aniversários, eventos e compromissos juntos —, e não só
 * para os compromissos como antes. Com o teto só nos compromissos, um dia com cinco
 * aniversários e três compromissos desenhava oito linhas e esticava a semana toda, porque a
 * altura de uma linha do grid é a do dia mais cheio dela.
 *
 * A ordem de prioridade é a mesma de sempre: aniversário primeiro (é o que exige ação naquele
 * dia e some se ninguém olhar), evento depois, compromisso por último — que é o que mais tem e
 * o que mais sobra para o "+N mais".
 */
const MAX_ITENS_POR_DIA = 5;

/** Separa o que cabe na célula do que vai para o modal do dia. */
function recorteDaCelula(
  aniversarios: AniversarioAgenda[],
  eventos: EventoAgenda[],
  atividades: AtividadeAgenda[]
) {
  let resta = MAX_ITENS_POR_DIA;
  const niverVisiveis = aniversarios.slice(0, resta);
  resta -= niverVisiveis.length;
  const eventosVisiveis = eventos.slice(0, resta);
  resta -= eventosVisiveis.length;
  const ativVisiveis = atividades.slice(0, resta);

  const total = aniversarios.length + eventos.length + atividades.length;
  const ocultos = total - niverVisiveis.length - eventosVisiveis.length - ativVisiveis.length;
  return { niverVisiveis, eventosVisiveis, ativVisiveis, ocultos, total };
}

function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] || nome;
}

/** Como o aniversariante é chamado na tela. Um lugar só, para legenda e selo não divergirem. */
const ROTULO_ANIVERSARIO: Record<AniversarioAgenda['tipo'], string> = {
  corretor: 'Corretor',
  cliente: 'Cliente Final',
};

/**
 * Cor do selo de aniversário. Corretor é laranja, cliente final é rosa — famílias diferentes
 * das já usadas na grade (azul de compromisso, violeta de evento, cinza de cancelado), para
 * que a célula de um dia cheio continue legível.
 *
 * "Hoje" e "parabéns enviado" têm precedência sobre o tipo: num dia cheio, o que precisa
 * saltar é o que exige ação hoje, não de quem é o aniversário — e o rótulo no selo diz o tipo
 * de qualquer forma.
 */
function coresDoAniversario(a: AniversarioAgenda): { backgroundColor: string; color: string } {
  if (a.saudacao) return { backgroundColor: '#f0fdf4', color: '#166534' };
  if (a.hoje) return a.tipo === 'cliente'
    ? { backgroundColor: '#be185d', color: '#fff' }
    : { backgroundColor: '#d55006', color: '#fff' };
  return a.tipo === 'cliente'
    ? { backgroundColor: '#fdf2f8', color: '#be185d' }
    : { backgroundColor: '#fff7ed', color: '#c2410c' };
}

function tituloDoAniversario(a: AniversarioAgenda): string {
  const quem = `${ROTULO_ANIVERSARIO[a.tipo]}: ${a.nome}`;
  // O envio de parabéns só existe para corretor — prometer isso num cliente seria mentira.
  if (a.tipo === 'cliente') return `${quem}${a.vinculo ? ` — via ${a.vinculo}` : ''}`;
  if (a.saudacao) return `${quem} — parabéns enviado`;
  return `${quem} — ${a.hoje ? 'aniversário hoje, enviar parabéns' : 'enviar disponível no dia'}`;
}

export function AgendaView() {
  const setSelectedCorretor = useStore((s) => s.setSelectedCorretor);
  const currentUser = useStore((s) => s.currentUser);
  const users = useStore((s) => s.users);
  const reverterCancelamentoAtividade = useStore((s) => s.reverterCancelamentoAtividade);
  const showToast = useStore((s) => s.showToast);

  /**
   * Cancelar o treinamento daqui é o caminho natural: é olhando a semana que se descobre que
   * ele caiu. O backend deixa cancelar quem é dono do compromisso ou do card — como cada um só
   * enxerga a própria agenda (e a Diretoria, todas), basta barrar os perfis que não escrevem
   * em corretor nenhum.
   */
  const podeCancelarCompromisso = canWriteCorretoresModule(currentUser);

  // A Diretoria enxerga a agenda da equipe inteira e pode filtrar por pessoa; os demais cargos
  // veem só a própria — quem decide isso de fato é o backend, aqui é só a interface.
  const ehDiretoria = currentUser?.cargo === 'Diretora';

  const [saved] = useState(() => getViewCache<AgendaCache>(CACHE_KEY));
  const [currentMonth, setCurrentMonth] = useState(() => saved?.currentMonth ?? new Date());
  const [aniversarios, setAniversarios] = useState<AniversarioAgenda[]>(saved?.aniversarios ?? []);
  const [atividades, setAtividades] = useState<AtividadeAgenda[]>(saved?.atividades ?? []);
  const [eventos, setEventos] = useState<EventoAgenda[]>(saved?.eventos ?? []);

  // Evento aberto no modal de corretores captados, e o que está sendo criado/editado.
  const [eventoAberto, setEventoAberto] = useState<string | null>(null);
  const [editandoEvento, setEditandoEvento] = useState<EventoAgenda | null>(null);
  const [criandoEvento, setCriandoEvento] = useState(false);
  /** Muda a cada salvamento para forçar a recarga do mês sem mexer no mês selecionado. */
  const [versaoEventos, setVersaoEventos] = useState(0);
  const [responsavelId, setResponsavelId] = useState(saved?.responsavelId ?? '');
  /** Compromisso com o modal de motivo aberto, e o que está voltando atrás. */
  const [cancelando, setCancelando] = useState<AtividadeAgenda | null>(null);
  const [revertendoId, setRevertendoId] = useState<string | null>(null);
  /** Dia aberto em tela cheia pelo "+N mais" (ou pelo número do dia). */
  const [diaAberto, setDiaAberto] = useState<Date | null>(null);

  const usuariosDoFiltro = useMemo(
    () => users.filter((u) => u.ativo).sort((a, b) => a.nome.localeCompare(b.nome)),
    [users]
  );

  /** Agendas de várias pessoas misturadas na mesma grade — só quando a Diretoria não filtrou ninguém. */
  const mostrandoVariasAgendas = ehDiretoria && !responsavelId;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<AniversarioAgenda | null>(null);

  // Primeira carga: dispensa o toast de navegação quando a agenda do mês chega (ou já na
  // abertura, se há cache — aí o calendário reaparece na hora e revalida em segundo plano).
  const [primeiraCargaFeita, setPrimeiraCargaFeita] = useState(Boolean(saved));
  useViewReady(primeiraCargaFeita);

  useEffect(() => {
    if (!primeiraCargaFeita) return;
    setViewCache<AgendaCache>(CACHE_KEY, { currentMonth, aniversarios, atividades, eventos, responsavelId });
  }, [primeiraCargaFeita, currentMonth, aniversarios, atividades, eventos, responsavelId]);

  const ano = currentMonth.getFullYear();
  const mes = currentMonth.getMonth() + 1;

  useEffect(() => {
    let vivo = true;
    setLoading(true);
    setError('');
    const doFiltro = ehDiretoria ? responsavelId || undefined : undefined;
    Promise.all([
      agendaApi.aniversarios(ano, mes),
      agendaApi.atividades(ano, mes, doFiltro),
      agendaApi.eventos(ano, mes, doFiltro),
    ])
      .then(([niver, ativ, evts]) => {
        if (vivo) { setAniversarios(niver); setAtividades(ativ); setEventos(evts); }
      })
      .catch((err) => { if (vivo) setError(err instanceof ApiError ? err.message : 'Não foi possível carregar a agenda.'); })
      .finally(() => { if (vivo) { setLoading(false); setPrimeiraCargaFeita(true); } });
    return () => { vivo = false; };
  }, [ano, mes, ehDiretoria, responsavelId, versaoEventos]);

  const diasNoMes = endOfMonth(currentMonth).getDate();

  const porDia = useMemo(() => {
    const map = new Map<number, AniversarioAgenda[]>();
    for (const a of aniversarios) {
      const dia = Math.min(a.dia, diasNoMes); // Fev 29 em ano não bissexto cai no dia 28
      const list = map.get(dia) ?? [];
      list.push(a);
      map.set(dia, list);
    }
    return map;
  }, [aniversarios, diasNoMes]);

  // Compromisso é só o que ainda vai acontecer: um registro feito "agora" já nasce no passado e
  // não entra; um horário mais tarde no mesmo dia entra. O backend já aplica a mesma regra — a
  // repetição aqui cobre o cache da tela e o tempo passando com a agenda aberta.
  // Quem tem duração é medido pelo TÉRMINO: um evento de três dias que começou ontem ainda
  // está acontecendo e precisa continuar no calendário. Quem não tem `dataFim` segue pelo
  // próprio início, como antes.
  // O compromisso CANCELADO continua aqui, riscado: quem olha a semana precisa ver que aquele
  // horário caiu, e é daqui que se desfaz um cancelamento feito por engano.
  // Sem corte pelo relógio: o compromisso que já aconteceu CONTINUA no calendário.
  //
  // Havia aqui um `> Date.now()`, igual ao do backend. Juntos, faziam o compromisso sumir no
  // instante em que acontecia: o mês corrente esvaziava ao longo dele e meses anteriores
  // apareciam vazios, sem como conferir o que foi feito na semana passada nem reabrir um
  // registro para corrigir. O filtro por tipo fica, para não exibir o que estiver no cache de
  // uma versão anterior da tela.
  const compromissos = useMemo(
    () => atividades.filter((a) => TIPOS_NA_AGENDA.has(a.tipo)),
    [atividades]
  );

  /** O que o cabeçalho conta: um compromisso cancelado não é mais compromisso a cumprir. */
  const compromissosAtivos = useMemo(() => compromissos.filter((a) => !a.canceladoEm), [compromissos]);

  // A API traz uma folga de ±1 dia (por fuso); aqui descartamos o que sobrar de mês adjacente
  // e agrupamos pelo dia exato, lido em horário local do navegador (mesmo horário que o usuário digitou).
  // Um compromisso que dura vários dias (evento) entra em TODOS os dias que ocupa, e não só
  // no de início: quem abre o calendário no segundo dia do evento precisa vê-lo lá.
  const porDiaAtividades = useMemo(() => {
    const map = new Map<number, AtividadeAgenda[]>();
    for (const a of compromissos) {
      const inicio = new Date(a.data);
      const fim = a.dataFim ? new Date(a.dataFim) : inicio;
      // Percorre dia a dia, zerando a hora pra não pular o último dia quando ele termina de
      // manhã (ex.: 08/10 14h → 10/10 09h tem que marcar 8, 9 e 10).
      const cursor = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
      const ultimo = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate());
      while (cursor <= ultimo) {
        if (isSameMonth(cursor, currentMonth)) {
          const dia = cursor.getDate();
          const list = map.get(dia) ?? [];
          list.push(a);
          map.set(dia, list);
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    return map;
  }, [compromissos, currentMonth]);

  /** Mesma regra dos compromissos: um evento de vários dias entra em todos os dias que ocupa. */
  const porDiaEventos = useMemo(() => {
    const map = new Map<number, EventoAgenda[]>();
    for (const e of eventos) {
      const inicio = new Date(e.dataInicio);
      const fim = new Date(e.dataFim);
      const cursor = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
      const ultimo = new Date(fim.getFullYear(), fim.getMonth(), fim.getDate());
      while (cursor <= ultimo) {
        if (isSameMonth(cursor, currentMonth)) {
          const dia = cursor.getDate();
          const list = map.get(dia) ?? [];
          list.push(e);
          map.set(dia, list);
        }
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    return map;
  }, [eventos, currentMonth]);

  const days = useMemo(() => {
    const gridStart = startOfWeek(startOfMonth(currentMonth), { weekStartsOn: 0 });
    const gridEnd = endOfWeek(endOfMonth(currentMonth), { weekStartsOn: 0 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [currentMonth]);

  /**
   * Atualiza o compromisso na grade sem recarregar o mês inteiro. A agenda guarda as
   * atividades em estado próprio (e em cache de tela), então ela não "ouve" o store — quem
   * cancelou precisa ver o risco aparecer na hora.
   */
  function marcaNaGrade(interacaoId: string, mudanca: Partial<AtividadeAgenda>) {
    setAtividades((prev) => prev.map((a) => (a.id === interacaoId ? { ...a, ...mudanca } : a)));
  }

  async function handleReverterCancelamento(at: AtividadeAgenda) {
    setRevertendoId(at.id);
    try {
      await reverterCancelamentoAtividade(at.corretorId, at.id);
      marcaNaGrade(at.id, { canceladoEm: undefined, motivoCancelamento: undefined });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Não foi possível reativar o treinamento.', 'error');
    } finally {
      setRevertendoId(null);
    }
  }

  function handleRegistered(corretorId: string, saudacao: SaudacaoAniversario) {
    // `tipo === 'corretor'` é obrigatório aqui: no cliente final, `corretorId` é o corretor que
    // o TROUXE, não o aniversariante. Sem o recorte, registrar o parabéns de um corretor
    // marcaria também os clientes dele como se tivessem recebido.
    const ehEste = (a: AniversarioAgenda) => a.tipo === 'corretor' && a.corretorId === corretorId;
    setAniversarios((prev) => prev.map((a) => (ehEste(a) ? { ...a, saudacao } : a)));
    setSelected((cur) => (cur && ehEste(cur) ? { ...cur, saudacao } : cur));
  }

  // Primeira carga: mostra só a animação até a agenda do mês chegar. Trocas de mês depois
  // disso mantêm o calendário na tela (o "Carregando…" do cabeçalho cobre esse caso).
  if (!primeiraCargaFeita) return <ViewLoader />;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="bg-white border-b px-4 md:px-6 py-4 flex-shrink-0" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="font-questrial text-xl text-gray-800">Agenda</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {loading
                ? 'Carregando…'
                : `${aniversarios.length} aniversário(s), ${compromissosAtivos.length} compromisso(s) e ${eventos.length} evento(s) em ${format(currentMonth, 'MMMM', { locale: ptBR })}`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setCriandoEvento(true)}
              className="flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-white rounded-xl transition-all hover:opacity-90 flex-shrink-0"
              style={{ backgroundColor: '#d55006' }}
            >
              <CalendarPlus size={14} />
              Novo evento
            </button>
          </div>

          {ehDiretoria && (
            <div className="flex items-center gap-2">
              <Users size={14} className="text-gray-400 flex-shrink-0" />
              <select
                className="form-input text-sm"
                style={{ minWidth: 200 }}
                value={responsavelId}
                onChange={(e) => setResponsavelId(e.target.value)}
              >
                <option value="">Todos os usuários</option>
                {usuariosDoFiltro.map((u) => (
                  <option key={u.id} value={u.id}>{u.nome} · {u.cargo}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 md:p-6">
        {/* Month navigator */}
        <div className="flex items-center justify-between mb-4">
          <button
            onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 transition-colors border"
            style={{ borderColor: '#e5e7eb' }}
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex items-center gap-3">
            <h2 className="font-questrial text-lg text-gray-800 capitalize">{format(currentMonth, 'MMMM yyyy', { locale: ptBR })}</h2>
            <button
              onClick={() => setCurrentMonth(new Date())}
              className="text-xs font-semibold px-2.5 py-1 rounded-lg hover:bg-gray-100 transition-colors"
              style={{ color: '#d55006' }}
            >
              Hoje
            </button>
          </div>
          <button
            onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 transition-colors border"
            style={{ borderColor: '#e5e7eb' }}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {error && <p className="text-sm text-red-500 mb-3">{error}</p>}

        {/* Legenda */}
        <div className="flex flex-wrap items-center gap-3 mb-3 text-xs text-gray-500">
          <span className="flex items-center gap-1.5">
            <Cake size={12} style={{ color: '#c2410c' }} /> Aniversário de corretor
          </span>
          <span className="flex items-center gap-1.5">
            <Cake size={12} style={{ color: '#be185d' }} /> Aniversário de cliente final
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: '#dbeafe' }} /> Compromisso agendado (ligação, WhatsApp, reunião, treinamento, visitas ou evento)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: '#ede9fe' }} /> Evento da agenda — clique para ver os corretores captados
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: '#f3f4f6', border: '1px solid #e5e7eb' }} />
            Cancelado — use o <CalendarX size={11} className="inline flex-shrink-0" style={{ color: '#b91c1c' }} /> para registrar um treinamento que não aconteceu
          </span>
          {mostrandoVariasAgendas && (
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: '#9ca3af' }} />
              A cor da bolinha indica de qual usuário é o compromisso
            </span>
          )}
        </div>

        {/* Grid */}
        <div className="bg-white rounded-2xl border overflow-hidden" style={{ borderColor: '#e5e7eb' }}>
          <div className="grid grid-cols-7 border-b" style={{ borderColor: '#e5e7eb' }}>
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="px-2 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-gray-400">
                {wd}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const key = format(day, 'yyyy-MM-dd');
              const inMonth = isSameMonth(day, currentMonth);
              const doDia = inMonth ? porDia.get(day.getDate()) ?? [] : [];
              const ativDia = inMonth ? porDiaAtividades.get(day.getDate()) ?? [] : [];
              const eventosDia = inMonth ? porDiaEventos.get(day.getDate()) ?? [] : [];
              const { niverVisiveis, eventosVisiveis, ativVisiveis, ocultos, total } =
                recorteDaCelula(doDia, eventosDia, ativDia);
              return (
                <div
                  key={key}
                  className="min-h-[92px] p-1.5 border-b border-r flex flex-col gap-1"
                  style={{ borderColor: '#f3f4f6', opacity: inMonth ? 1 : 0.4 }}
                >
                  {/* O número do dia abre o dia inteiro quando há algo nele. Sem isso, um dia
                      com cinco registros e nenhum escondido não teria como ser aberto — o
                      "+N mais" não aparece —, e ver o dia completo é exatamente onde o
                      horário e o resumo de cada compromisso ficam visíveis. */}
                  {total > 0 ? (
                    <button
                      onClick={() => setDiaAberto(day)}
                      title={`Ver os ${total} registros deste dia`}
                      className="text-xs font-semibold w-5 h-5 flex items-center justify-center rounded-full flex-shrink-0 hover:ring-2 hover:ring-orange-200 transition-shadow"
                      style={isToday(day) ? { backgroundColor: '#d55006', color: '#fff' } : { color: '#6b7280' }}
                    >
                      {format(day, 'd')}
                    </button>
                  ) : (
                    <span
                      className="text-xs font-semibold w-5 h-5 flex items-center justify-center rounded-full flex-shrink-0"
                      style={isToday(day) ? { backgroundColor: '#d55006', color: '#fff' } : { color: '#6b7280' }}
                    >
                      {format(day, 'd')}
                    </span>
                  )}
                  <div className="flex flex-col gap-1 min-w-0">
                    {niverVisiveis.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => setSelected(a)}
                        title={tituloDoAniversario(a)}
                        className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold text-left truncate transition-colors hover:brightness-95"
                        style={coresDoAniversario(a)}
                      >
                        {a.saudacao ? <Check size={11} className="flex-shrink-0" /> : <Cake size={11} className="flex-shrink-0" />}
                        {/* O rótulo cabe: medido na célula real, "Cliente Final · Claudete"
                            entra inteiro até em tela de 1280px (célula de ~137px). Nome longo
                            trunca no fim, e o tipo — que é o que se procura — fica visível. */}
                        <span className="truncate">
                          {ROTULO_ANIVERSARIO[a.tipo]} · {primeiroNome(a.nome)}
                        </span>
                      </button>
                    ))}
                    {/* Eventos primeiro: sao o compromisso que organiza o dia, e clicar neles
                        abre quem foi captado ali. Cor propria, para nao se confundir com as
                        atividades de card (azul) nem com os aniversarios (laranja). */}
                    {eventosVisiveis.map((ev) => (
                      <button
                        key={ev.id}
                        onClick={() => setEventoAberto(ev.id)}
                        title={`${formatPeriodoAtividade(ev.dataInicio, ev.dataFim)} · ${ev.titulo}${ev.local ? ` · ${ev.local}` : ''} — ${ev.totalCorretores} corretor(es) captados`}
                        className="flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-semibold text-left truncate transition-colors hover:brightness-95"
                        style={{ backgroundColor: '#ede9fe', color: '#6d28d9' }}
                      >
                        <CalendarPlus size={11} className="flex-shrink-0" />
                        <span className="truncate">{ev.titulo}</span>
                        {ev.totalCorretores > 0 && (
                          <span className="flex-shrink-0 font-bold">· {ev.totalCorretores}</span>
                        )}
                      </button>
                    ))}
                    {ativVisiveis.map((at) => {
                      const config = TIPO_INTERACAO_CONFIG[at.tipo];
                      const dono = at.responsavelNome ? ` · agenda de ${at.responsavelNome}` : '';
                      const quando = formatPeriodoAtividade(at.data, at.dataFim) ?? format(new Date(at.data), 'HH:mm');
                      const cancelado = Boolean(at.canceladoEm);
                      // Só o treinamento se cancela (ver PODE_CANCELAR) — é o compromisso que
                      // de fato cai com frequência e o único que vira indicador.
                      const ofereceCancelar = podeCancelarCompromisso && PODE_CANCELAR.has(at.tipo);
                      const revertendo = revertendoId === at.id;
                      return (
                        <div
                          key={at.id}
                          className="flex items-center rounded-md min-w-0 transition-colors hover:brightness-95"
                          style={cancelado
                            ? { backgroundColor: '#f3f4f6', color: '#9ca3af' }
                            : { backgroundColor: '#dbeafe', color: '#1d4ed8' }}
                        >
                          <button
                            onClick={() => setSelectedCorretor(at.corretorId)}
                            title={
                              cancelado
                                ? `CANCELADO · ${quando} · ${config.label} · ${at.corretorNome}${dono} — motivo: ${at.motivoCancelamento || 'não informado'}`
                                : `${quando} · ${config.label} · ${at.corretorNome}${dono} — ${at.resumo}`
                            }
                            className="flex items-center gap-1 px-1.5 py-1 text-[11px] font-semibold text-left truncate flex-1 min-w-0"
                          >
                            {/* Na visão "todos" um compromisso azul sozinho não diz de quem é —
                                a bolinha na cor do usuário resolve isso sem ocupar espaço. */}
                            {mostrandoVariasAgendas && at.responsavelNome && (
                              <span
                                className="w-2 h-2 rounded-full flex-shrink-0"
                                style={{ backgroundColor: cancelado ? '#9ca3af' : at.responsavelCor || '#1d4ed8' }}
                              />
                            )}
                            <span className="flex-shrink-0" style={cancelado ? { opacity: 0.5 } : undefined}>{config.icon}</span>
                            <span className="truncate" style={cancelado ? { textDecoration: 'line-through' } : undefined}>
                              {primeiroNome(at.corretorNome)}
                            </span>
                          </button>
                          {ofereceCancelar && (
                            <button
                              onClick={() => (cancelado ? handleReverterCancelamento(at) : setCancelando(at))}
                              disabled={revertendo}
                              title={cancelado ? 'Reativar este treinamento' : 'Treinamento cancelado? Registre o motivo'}
                              className="px-1 py-1 flex-shrink-0 hover:opacity-70 disabled:opacity-40"
                              style={{ color: cancelado ? '#059669' : '#b91c1c' }}
                            >
                              {cancelado ? <RotateCcw size={11} /> : <CalendarX size={11} />}
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {ocultos > 0 && (
                      <button
                        onClick={() => setDiaAberto(day)}
                        title={`Ver os ${total} registros deste dia`}
                        className="text-[11px] font-semibold text-left px-1.5 py-0.5 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700 transition-colors"
                      >
                        +{ocultos} mais
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {!loading && aniversarios.length === 0 && compromissos.length === 0 && !error && (
          <p className="text-sm text-gray-400 text-center mt-6">
            Nenhum aniversário ou compromisso em {format(currentMonth, 'MMMM', { locale: ptBR })}.
          </p>
        )}
      </div>

      {selected && (
        <AniversarioModal
          aniversario={selected}
          ano={ano}
          onClose={() => setSelected(null)}
          onRegistered={handleRegistered}
        />
      )}

      {/* Clique num evento do calendário: quem foi captado nele. */}
      {eventoAberto && (
        <EventoCorretoresModal
          eventoId={eventoAberto}
          // Editar o evento é de quem o criou, ou da Diretoria — o backend aplica a mesma regra.
          podeEditar={
            ehDiretoria ||
            eventos.find((e) => e.id === eventoAberto)?.responsavelId === currentUser?.id
          }
          onEditar={(ev) => { setEventoAberto(null); setEditandoEvento(ev); }}
          onAbrirCorretor={(corretorId) => { setEventoAberto(null); setSelectedCorretor(corretorId); }}
          onClose={() => setEventoAberto(null)}
        />
      )}

      {/* O dia inteiro, aberto pelo "+N mais". Fica ANTES do modal de cancelamento no DOM de
          propósito: cancelar um treinamento daqui abre o modal de motivo por cima deste, e ao
          fechá-lo a pessoa volta para a lista do dia, já com o compromisso riscado. */}
      {diaAberto && (
        <DiaAgendaModal
          dia={diaAberto}
          aniversarios={porDia.get(diaAberto.getDate()) ?? []}
          eventos={porDiaEventos.get(diaAberto.getDate()) ?? []}
          atividades={porDiaAtividades.get(diaAberto.getDate()) ?? []}
          mostrandoVariasAgendas={mostrandoVariasAgendas}
          podeCancelarCompromisso={podeCancelarCompromisso}
          revertendoId={revertendoId}
          // Abrir um card ou um evento fecha o dia: são destinos, e deixar a lista aberta
          // atrás empilharia dois modais que falam de coisas diferentes.
          onAbrirAniversario={(a) => { setDiaAberto(null); setSelected(a); }}
          onAbrirEvento={(id) => { setDiaAberto(null); setEventoAberto(id); }}
          onAbrirCorretor={(id) => { setDiaAberto(null); setSelectedCorretor(id); }}
          onCancelar={setCancelando}
          onReverter={(a) => void handleReverterCancelamento(a)}
          onClose={() => setDiaAberto(null)}
        />
      )}

      {/* Treinamento que caiu: o motivo é registrado aqui mesmo, sem sair da agenda. */}
      {cancelando && (
        <CancelarTreinamentoModal
          corretorId={cancelando.corretorId}
          interacaoId={cancelando.id}
          corretorNome={cancelando.corretorNome}
          quando={
            formatPeriodoAtividade(cancelando.data, cancelando.dataFim)
            ?? format(new Date(cancelando.data), "dd/MM/yyyy', às 'HH:mm")
          }
          motivoAtual={cancelando.canceladoEm ? cancelando.motivoCancelamento : undefined}
          onCancelado={(motivo) =>
            marcaNaGrade(cancelando.id, { canceladoEm: new Date().toISOString(), motivoCancelamento: motivo })}
          onClose={() => setCancelando(null)}
        />
      )}

      {(criandoEvento || editandoEvento) && (
        <EventoAgendaFormModal
          evento={editandoEvento}
          onSalvo={() => {
            setCriandoEvento(false);
            setEditandoEvento(null);
            setVersaoEventos((v) => v + 1);
          }}
          onClose={() => { setCriandoEvento(false); setEditandoEvento(null); }}
        />
      )}
    </div>
  );
}
