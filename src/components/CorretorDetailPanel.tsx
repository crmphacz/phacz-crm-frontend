import { useEffect, useState } from 'react';
import { differenceInDays } from 'date-fns';
import {
  X, ChevronRight, ChevronLeft, Mail, Building2,
  Users, Clock, Tag, MessageSquare, FileText, Banknote,
  Plus, ExternalLink, CheckCircle2, XCircle, AlertCircle,
  Trash2, ArrowUpRight, Archive, ArchiveRestore, Merge, Trophy, Link, Phone,
  Edit3, CalendarClock, CheckCheck, Paperclip, Download, Circle,
} from 'lucide-react';
import { useStore, useSelectedCorretor } from '../store';
import { STAGES, TODAS_AS_ETAPAS, CADENCIAS, ETAPA_CLIENTES_PERDIDOS, ETAPA_FECHAMENTO, ETAPA_POS_VENDA } from '../data';
import {
  formatRelativeTime, formatCurrency, TEMPERATURA_CONFIG, labelSemVender,
  TIPO_INTERACAO_CONFIG, getInitials, nowForDatetimeLocal, datetimeLocalToISO,
  validateForStageMove, formatCurrencyBRL, maskCurrencyBRLInput, parseCurrencyBRL, maskCPF,
  camposPendentesDoErro, mensagemEtapaBloqueada, STATUS_UNIDADE_CONFIG,
  MODALIDADE_LABEL, PEDE_MODALIDADE, PEDE_EMPREENDIMENTO, PEDE_PERIODO, PERMITE_VARIOS_DIAS,
  CRITERIOS_TREINAMENTO, LIMITE_OBSERVACAO_PERFIL, PEDE_QUALIFICADO, treinamentoJaComecou, criteriosMarcados,
  CAMPO_FORA_DO_FIT, LABEL_FORA_DO_FIT, perfilDoTreinamentoRespondido,
  PODE_CANCELAR,
  diaDeDatetimeLocal, horaDeDatetimeLocal, juntarDiaEHora, somarHorasDatetimeLocal,
  formatPeriodoAtividade, nomeDoAnexo, anexoEhAudio, ACCEPT_ANEXO_ATIVIDADE,
  ehCardDeCliente, nomeExibidoNoCard,
} from '../utils';
import { PAISES, paisPorIso, maskTelefone, exemploTelefone, paraFormatoInternacional } from '../lib/paises';
import { ApiError } from '../api/client';
import { empreendimentosApi, corretoresApi } from '../api/endpoints';
import { Combobox } from './Combobox';
import { NewClienteModal } from './NewClienteModal';
import { UF_OPTIONS, useCidadesPorUf } from '../lib/ibge';
import { canWriteCorretor, canRegistrarAtividade, canDeleteLeadClienteOuCard, canWhatsappCorretor, canCreateClienteFinal, canEditClienteFinal, canDecidirProposta } from '../permissions';
import { SommarTag } from './SommarTag';
import { WhatsappSendModal } from './WhatsappSendModal';
import { CancelarTreinamentoModal } from './CancelarTreinamentoModal';
import { WhatsappIcon } from './WhatsappIcon';
import { Spinner, InlineLoader } from './Spinner';
import { ConfirmModal } from './ConfirmModal';
import { JuntarCorretorModal } from './JuntarCorretorModal';
import { MarcarGanhoModal } from './MarcarGanhoModal';
import type { TipoInteracao, TipoInteresse, CanalOrigem, Corretor, Unidade, ModalidadeAtividade, Interacao, ClienteFinal, PropostaAnexo } from '../types';

function alertError(err: unknown, fallback: string) {
  alert(err instanceof ApiError ? err.message : fallback);
}

type TabId = 'geral' | 'clientes' | 'atividades' | 'propostas' | 'cadencia';

/**
 * Teto da observação de recusa de proposta.
 *
 * Espelha `MAX_MOTIVO_RECUSA` no backend (modules/corretores/routes.ts), que é quem de fato
 * recusa o texto maior. Aqui ele serve para o contador e para o `maxLength` do campo: a pessoa
 * vê o limite enquanto escreve, em vez de perder o texto num erro depois de enviar.
 */
const MAX_MOTIVO_RECUSA = 200;

export function CorretorDetailPanel() {
  const corretorOrNull = useSelectedCorretor();
  const corretor = corretorOrNull!;

  // Aba Geral: os campos abrem TRAVADOS (só leitura). Clicando em "Editar dados" eles
  // liberam, as mudanças ficam num rascunho local (`draft`) e só vão pra API quando o
  // usuário clica em "Salvar" — antes cada tecla disparava um PATCH + re-render da base
  // inteira de corretores, o que deixava o painel lento.
  const [editingGeral, setEditingGeral] = useState(false);
  const [draft, setDraft] = useState<Partial<Corretor>>({});
  const ufAtual = ((editingGeral && 'uf' in draft ? (draft.uf as string | undefined) : corretor?.uf) ?? '');
  const cidadesOptions = useCidadesPorUf(ufAtual);

  const setSelectedCorretor = useStore((s) => s.setSelectedCorretor);
  const showToast = useStore((s) => s.showToast);
  const currentUser = useStore((s) => s.currentUser);
  // "Somente leitura" agora segue a posse do card: Diretoria sempre edita; SDR/GV/GR só no
  // próprio kanban; Marketing/Administrativo/Recepção nunca escrevem em corretores.
  const isReadOnly = !canWriteCorretor(currentUser, corretor);
  // A aba de Atividades tem porta própria, mais aberta: o GR registra atividade em qualquer
  // card, mesmo nos que não são dele (ver canRegistrarAtividade). As outras abas seguem
  // em `isReadOnly` — registrar atividade não é editar o card.
  const atividadeBloqueada = !canRegistrarAtividade(currentUser, corretor);
  // Recepção e SDR cadastram cliente final em QUALQUER corretor, mesmo sem escrever no card
  // (ver canCreateClienteFinal). Sem isto o botão "Adicionar" da aba Clientes ficaria morto
  // para eles em card de terceiro, mesmo com a API aceitando o cadastro.
  const podeAdicionarCliente = !isReadOnly || canCreateClienteFinal(currentUser);
  /** Aceitar/recusar proposta é da Diretoria — registrar continua de quem trabalha o card. */
  const podeDecidirProposta = canDecidirProposta(currentUser);
  const canDelete = canDeleteLeadClienteOuCard(currentUser);
  const canaisOrigem = useStore((s) => s.canaisOrigem);
  const imobiliariasOptions = useStore((s) => s.imobiliariasOptions);
  const tiposInteresseOptions = useStore((s) => s.tiposInteresseOptions);
  const updateCorretor = useStore((s) => s.updateCorretor);
  const moveCorretor = useStore((s) => s.moveCorretor);
  const addInteracao = useStore((s) => s.addInteracao);
  const reverterCancelamentoAtividade = useStore((s) => s.reverterCancelamentoAtividade);
  const salvarPerfilTreinamento = useStore((s) => s.salvarPerfilTreinamento);
  const removeClienteFinal = useStore((s) => s.removeClienteFinal);
  const addProposta = useStore((s) => s.addProposta);
  const updateProposta = useStore((s) => s.updateProposta);
  const downloadPropostaAnexo = useStore((s) => s.downloadPropostaAnexo);
  const addPropostaAnexos = useStore((s) => s.addPropostaAnexos);
  const removePropostaAnexo = useStore((s) => s.removePropostaAnexo);
  const gerarNegocio = useStore((s) => s.gerarNegocio);
  const archiveCorretor = useStore((s) => s.archiveCorretor);
  const unarchiveCorretor = useStore((s) => s.unarchiveCorretor);
  const juntarCorretor = useStore((s) => s.juntarCorretor);
  const corretores = useStore((s) => s.corretores);
  const users = useStore((s) => s.users);
  const hydrateCorretorDetail = useStore((s) => s.hydrateCorretorDetail);
  const empreendimentos = useStore((s) => s.empreendimentos);
  const ensureEmpreendimentosLoaded = useStore((s) => s.ensureEmpreendimentosLoaded);

  // A listagem não traz mais interacoes/propostas completos (ver corretorListInclude no
  // backend) — ao abrir o painel de um corretor, busca o registro completo e substitui a
  // entrada leve no store, igual ao que addInteracao/addProposta já fazem depois de escrever.
  // Se o detalhe já foi carregado antes (e preservado pelo store), a tela mostra o que já tem e
  // esta busca só revalida em segundo plano — o loader das abas só aparece na primeira vez.
  const [detailFailed, setDetailFailed] = useState(false);
  const [detailRetry, setDetailRetry] = useState(0);
  const corretorId = corretorOrNull?.id;
  useEffect(() => {
    if (!corretorId) return;
    let vivo = true;
    setDetailFailed(false);
    hydrateCorretorDetail(corretorId).catch(() => { if (vivo) setDetailFailed(true); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [corretorId, detailRetry]);
  const detailPending = Boolean(corretorOrNull) && !corretorOrNull!.detalheCarregado && !detailFailed;

  // Loaders das ações: cada uma só destrava quando a requisição (e o refresh do corretor) termina.
  const [savingGeral, setSavingGeral] = useState(false);
  const [movingStage, setMovingStage] = useState(false);
  const [savingActivity, setSavingActivity] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [unarchiving, setUnarchiving] = useState(false);
  const [showJuntar, setShowJuntar] = useState(false);
  const [gerandoNegocioId, setGerandoNegocioId] = useState<string | null>(null);
  const [removingClienteId, setRemovingClienteId] = useState<string | null>(null);
  const [propostaBusyId, setPropostaBusyId] = useState<string | null>(null);

  // Ao trocar de corretor, sai do modo edição e joga fora qualquer rascunho não salvo.
  useEffect(() => {
    setEditingGeral(false);
    setDraft({});
  }, [corretorOrNull?.id]);

  const sdrNames = users.filter((u) => u.cargo === 'SDR' && u.ativo).map((u) => u.nome);
  const grNames = users.filter((u) => u.cargo === 'GR' && u.ativo).map((u) => u.nome);
  const gvNames = users.filter((u) => u.cargo === 'GV' && u.ativo).map((u) => u.nome);

  /** Valor exibido de um campo da aba Geral: o do rascunho se já foi mexido, senão o salvo. */
  function shown<K extends keyof Corretor>(key: K): Corretor[K] {
    return (key in draft ? draft[key] : corretor[key]) as Corretor[K];
  }
  function patchDraft(updates: Partial<Corretor>) {
    setDraft((d) => ({ ...d, ...updates }));
  }

  /**
   * "No treinamento" e "Não deseja treinamento" são respostas opostas à mesma pergunta: ligar
   * uma desliga a outra. Sem isso dava para marcar as duas e o card ficaria contando como
   * interessado e recusado ao mesmo tempo — o backend recusa esse estado.
   */
  function alternarQualificacao(field: keyof Corretor, valor: boolean): Partial<Corretor> {
    if (field === 'treinamento' && valor) return { treinamento: true, naoDesejaTreinamento: false };
    if (field === 'naoDesejaTreinamento' && valor) return { naoDesejaTreinamento: true, treinamento: false };
    return { [field]: valor } as Partial<Corretor>;
  }

  const paisDoCorretor = paisPorIso(shown('paisTelefone'));

  /** Troca o país e reformata os dois números com a máscara nova, sem perder os dígitos. */
  function trocarPaisTelefone(iso: string) {
    patchDraft({
      paisTelefone: iso,
      telefoneCorretor: maskTelefone(shown('telefoneCorretor') ?? '', iso),
      whatsappCorretor: maskTelefone(shown('whatsappCorretor') ?? '', iso),
    });
  }

  // "HH:MM" compara direto como texto, porque as duas horas têm sempre o mesmo formato.
  const horaInicio = shown('horaInicioTreinamento') ?? '';
  const horaFim = shown('horaFimTreinamento') ?? '';
  const horarioTreinamentoInvertido = Boolean(horaInicio && horaFim && horaFim <= horaInicio);

  async function handleSaveGeral() {
    if (Object.keys(draft).length === 0) {
      setEditingGeral(false);
      return;
    }
    // O backend recusa do mesmo jeito; barrar aqui evita a ida ao servidor só para voltar erro.
    if (horarioTreinamentoInvertido) return;
    setSavingGeral(true);
    try {
      await updateCorretor(corretor.id, draft);
      setDraft({});
      setEditingGeral(false);
    } catch (err) {
      alertError(err, 'Não foi possível salvar as alterações.');
    } finally {
      setSavingGeral(false);
    }
  }
  function handleCancelGeral() {
    setDraft({});
    setEditingGeral(false);
  }

  const [tab, setTab] = useState<TabId>('geral');
  const [stageError, setStageError] = useState<string[]>([]);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [showWonConfirm, setShowWonConfirm] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');
  /** Proposta cuja recusa está sendo justificada; `null` = nenhum diálogo aberto. */
  const [recusandoPropostaId, setRecusandoPropostaId] = useState<string | null>(null);
  const [motivoRecusa, setMotivoRecusa] = useState('');

  // Atividade form — "Quem realizou" é um select dos usuários do sistema e sempre abre já
  // apontando pra quem está logado criando o registro.
  const [showActivityForm, setShowActivityForm] = useState(false);
  const [actType, setActType] = useState<TipoInteracao>('nota');
  /** Critérios de perfil marcados no treinamento — ver CRITERIOS_TREINAMENTO. */
  const [actCriterios, setActCriterios] = useState<string[]>([]);
  /** "Avaliei, e nenhum dos cinco se aplica" — exclusivo com `actCriterios`. */
  const [actForaDoFit, setActForaDoFit] = useState(false);
  /** Observação livre do perfil, opcional — o contexto que as cinco caixas não cabem. */
  const [actObservacaoPerfil, setActObservacaoPerfil] = useState('');
  /** Atendimento qualificado do SÕMMAR — gera cupom de sorteio (item 8.1). */
  const [actQualificado, setActQualificado] = useState(false);
  const [actResumo, setActResumo] = useState('');
  // Guarda o ID de quem realizou, não o nome: é o id que credita a atividade no placar de
  // metas, e nome se repete e muda.
  const [actResponsavelId, setActResponsavelId] = useState(currentUser?.id ?? '');
  const [actData, setActData] = useState(() => nowForDatetimeLocal());
  // Término, só nos tipos com duração (PEDE_PERIODO). Sugerido como 1h depois do início e
  // ajustável — quem registra uma visita ou um almoço quase nunca quer digitar as duas pontas.
  const [actDataFim, setActDataFim] = useState('');
  const [actPropostaId, setActPropostaId] = useState('');
  // Anexos da atividade: arquivos e/ou áudios, vários, em qualquer tipo de atividade. Guarda
  // as URLs já subidas — o upload acontece na hora de escolher, não ao salvar, pra quem
  // registra ver logo que o arquivo chegou (e poder remover antes de salvar).
  const [actAnexos, setActAnexos] = useState<string[]>([]);
  const [actUploading, setActUploading] = useState(false);
  const [actErroUpload, setActErroUpload] = useState('');
  // Alimentam o placar de metas. Só aparecem nos tipos em que a planilha faz a distinção —
  // pedir modalidade numa nota interna só atrapalharia quem registra.
  const [actModalidade, setActModalidade] = useState<ModalidadeAtividade | ''>('');
  const [actEmpreendimento, setActEmpreendimento] = useState('');
  // Cancelamento de treinamento: qual atividade está com o modal de motivo aberto, e qual está
  // voltando atrás (o botão fica em "Reativando…" enquanto o servidor responde).
  const [cancelandoInteracaoId, setCancelandoInteracaoId] = useState<string | null>(null);
  const [revertendoInteracaoId, setRevertendoInteracaoId] = useState<string | null>(null);
  // Perfil do parceiro preenchido DEPOIS do treinamento, direto no histórico: qual atividade
  // está com as caixas abertas, o que está marcado nelas e se está salvando.
  const [perfilInteracaoId, setPerfilInteracaoId] = useState<string | null>(null);
  const [perfilCriterios, setPerfilCriterios] = useState<string[]>([]);
  /** "Avaliei, e nenhum dos cinco se aplica" — exclusivo com `perfilCriterios`. */
  const [perfilForaDoFit, setPerfilForaDoFit] = useState(false);
  const [perfilObservacao, setPerfilObservacao] = useState('');
  const [salvandoPerfil, setSalvandoPerfil] = useState(false);
  useEffect(() => {
    if (showActivityForm) {
      setActResponsavelId(currentUser?.id ?? '');
      setActData(nowForDatetimeLocal());
    }
  }, [showActivityForm, currentUser?.id]);
  // Ao trocar o tipo pra algo diferente de "Proposta", esquece a proposta que tinha sido selecionada.
  useEffect(() => {
    if (actType !== 'proposta') setActPropostaId('');
  }, [actType]);

  // Cliente — usa o mesmo modal da tela de Clientes (NewClienteModal), já com este corretor
  // pré-selecionado como responsável.
  const [showClienteModal, setShowClienteModal] = useState(false);
  const [showWhatsappModal, setShowWhatsappModal] = useState(false);

  // Proposta form
  const [showPropostaForm, setShowPropostaForm] = useState(false);
  const [pEmp, setPEmp] = useState('');
  const [pUnidade, setPUnidade] = useState('');
  const [pValor, setPValor] = useState('');
  const [pPermuta, setPPermuta] = useState('');
  const [pCondicoes, setPCondicoes] = useState('');
  const [pClienteNome, setPClienteNome] = useState('');
  const [pClienteId, setPClienteId] = useState('');
  /**
   * Anexos da proposta em montagem — vários, porque uma proposta chega em pedaços (a planilha de
   * condições, o print do aceite, a via assinada).
   *
   * Guarda o que JÁ SUBIU, não os File: o upload acontece ao escolher, como nos anexos de
   * atividade, pra quem registra ver que o arquivo chegou e poder tirá-lo da lista antes de
   * salvar. Desistir da proposta deixa o arquivo subido sem uso — o mesmo arranjo de lá.
   */
  const [pAnexos, setPAnexos] = useState<PropostaAnexo[]>([]);
  const [pUploading, setPUploading] = useState(false);
  const [pErroUpload, setPErroUpload] = useState('');
  const [pSubmitting, setPSubmitting] = useState(false);
  /** Qual proposta JÁ REGISTRADA está recebendo anexo agora, e qual anexo está sendo removido. */
  const [anexandoPropostaId, setAnexandoPropostaId] = useState<string | null>(null);
  const [removendoAnexo, setRemovendoAnexo] = useState<string | null>(null);

  /**
   * Quanto da proposta é permuta, e se isso passa do teto de 30% do item 6.2.
   *
   * Passar do teto não impede salvar: muda o que pontua no SÕMMAR — a proposta pontua sobre a
   * parte em moeda corrente, a venda fica fora da apuração. O cálculo vive aqui, e não só na
   * hora de salvar, porque o aviso precisa aparecer enquanto a pessoa digita.
   */
  const pValorNumero = parseCurrencyBRL(pValor) ?? 0;
  const pPermutaNumero = parseCurrencyBRL(pPermuta) ?? 0;
  const percentualDaPermuta = pValorNumero > 0 ? (pPermutaNumero / pValorNumero) * 100 : 0;
  // Meio centavo de tolerância, igual ao backend: 300.000,01 em 1.000.000,00 é erro de
  // digitação, não negociação fora da regra — e um aviso disparando por um centavo ensina a
  // equipe a ignorar o aviso.
  const permutaAcimaDoTeto = pPermutaNumero - pValorNumero * 0.3 > 0.005;

  // Empreendimento (id do selecionado) + unidades/condições de pagamento carregadas sob demanda desse empreendimento.
  const [pEmpId, setPEmpId] = useState('');
  const [pUnidades, setPUnidades] = useState<Unidade[]>([]);
  const [pUnidadesLoading, setPUnidadesLoading] = useState(false);
  const [pCondicoesOptions, setPCondicoesOptions] = useState<string[]>([]);
  // Só some da lista o que já está comprometido: vendido ou em contrato. Em negociação e
  // alugado continuam propostáveis — pode haver proposta concorrente ou fim de locação.
  const pUnidadesSelecionaveis = pUnidades.filter((u) => u.status !== 'vendido' && u.status !== 'em_contrato');

  // Ao abrir o formulário de proposta, garante a lista de empreendimentos carregada.
  useEffect(() => {
    if (showPropostaForm) ensureEmpreendimentosLoaded().catch(() => undefined);
  }, [showPropostaForm, ensureEmpreendimentosLoaded]);

  // Ao escolher um empreendimento, busca as unidades e as condições de pagamento dele (os
  // dropdowns de unidade e condição só habilitam depois disso).
  useEffect(() => {
    if (!pEmpId) {
      setPUnidades([]);
      setPCondicoesOptions([]);
      return;
    }
    let cancelled = false;
    setPUnidadesLoading(true);
    empreendimentosApi
      .get(pEmpId)
      .then((detail) => { if (!cancelled) { setPUnidades(detail.unidades); setPCondicoesOptions(detail.condicoesPagamento); } })
      .catch(() => { if (!cancelled) { setPUnidades([]); setPCondicoesOptions([]); } })
      .finally(() => { if (!cancelled) setPUnidadesLoading(false); });
    return () => { cancelled = true; };
  }, [pEmpId]);

  const [ticketMedioInput, setTicketMedioInput] = useState('');
  useEffect(() => {
    // Ressincroniza também ao sair do modo edição (Cancelar), pra descartar o que foi digitado.
    setTicketMedioInput(corretorOrNull?.ticketMedio ? formatCurrencyBRL(corretorOrNull.ticketMedio) : '');
  }, [corretorOrNull?.id, corretorOrNull?.ticketMedio, editingGeral]);

  if (!corretorOrNull) return null;

  const stage = STAGES.find((s) => s.id === corretor.etapa)!;
  const prevStage = STAGES.find((s) => s.id === corretor.etapa - 1);
  const nextStage = STAGES.find((s) => s.id === corretor.etapa + 1);
  const isNegocio = ehCardDeCliente(corretor);
  /**
   * Juntar cards é da Diretoria, e só em card de PESSOA.
   *
   * O cargo não é zelo exagerado: a juntada leva o histórico inteiro de um card para outro e
   * arquiva o primeiro. Nada é apagado, mas desfazer exigiria saber quais atividades eram de
   * qual card — e depois da juntada essa informação só existe no texto de uma nota.
   *
   * O card de negócio fica de fora porque ele é uma oportunidade com um cliente, não uma
   * pessoa: fundir dois misturaria duas vendas diferentes num card só.
   */
  const podeJuntarCards = currentUser?.cargo === 'Diretora' && !isNegocio;
  const parentCorretor = corretor.parentCorretorId ? corretores.find((l) => l.id === corretor.parentCorretorId) : null;
  const tempConfig = TEMPERATURA_CONFIG[corretor.temperatura];

  /**
   * Caminho único de mudança de etapa (setas e botões de salto). Quando a etapa exige campos
   * que faltam, o toast diz exatamente quais — na checagem local e também quando é o backend
   * que recusa (400 com `details.campos`). A lista também fica fixada abaixo dos botões.
   */
  async function moverParaEtapa(targetEtapa: number, verbo: 'Avançou' | 'Movido') {
    if (movingStage || targetEtapa === corretor.etapa) return;
    // Derivado de STAGES, nunca um intervalo escrito à mão. Aqui havia `targetEtapa > 10`,
    // de quando o funil terminava na etapa 10 — depois das duas renumerações (a Distribuição
    // virou duas etapas, e Clientes Perdidos entrou no meio) o funil passou a ter 12, e este
    // guarda engoliu em SILÊNCIO todo movimento para Fechamento (11) e Pós-venda (12): os
    // botões de salto apareciam, o clique não fazia nada e nenhum erro era mostrado.
    if (!TODAS_AS_ETAPAS.includes(targetEtapa)) return;

    const nomeEtapa = STAGES.find((s) => s.id === targetEtapa)?.nome ?? `Etapa ${targetEtapa}`;
    const pendentes = validateForStageMove(corretor, targetEtapa);
    if (pendentes.length > 0) {
      setStageError(pendentes);
      showToast(mensagemEtapaBloqueada(nomeEtapa, pendentes), 'error');
      return;
    }

    setStageError([]);
    setMovingStage(true);
    try {
      await moveCorretor(corretor.id, targetEtapa);
      await addInteracao(corretor.id, {
        data: new Date().toISOString(),
        tipo: 'nota',
        resumo: `${verbo} para etapa ${targetEtapa}: ${nomeEtapa}`,
        responsavel: 'Sistema',
        etapa: corretor.etapa,
      });
    } catch (err) {
      const campos = camposPendentesDoErro(err);
      if (campos.length > 0) {
        setStageError(campos);
        showToast(mensagemEtapaBloqueada(nomeEtapa, campos), 'error');
      } else {
        alertError(err, 'Não foi possível mover o corretor de etapa.');
      }
    } finally {
      setMovingStage(false);
    }
  }

  const handleMoveStage = (direction: 'next' | 'prev') =>
    moverParaEtapa(direction === 'next' ? corretor.etapa + 1 : corretor.etapa - 1, 'Avançou');

  const handleMoveToStage = (targetEtapa: number) => moverParaEtapa(targetEtapa, 'Movido');

  // ── Data/hora do compromisso ──────────────────────────────────────
  // Nos tipos com duração o formulário mostra data e horas em campos separados, mas o estado
  // continua sendo dois `datetime-local` (início e fim) — é o que a API recebe. Comparar os
  // dois como texto funciona porque o formato tem largura fixa ("YYYY-MM-DDTHH:mm").
  const pedePeriodo = PEDE_PERIODO.has(actType);
  const variosDias = PERMITE_VARIOS_DIAS.has(actType);
  const periodoInvalido = pedePeriodo && (!actData || !actDataFim || actDataFim <= actData);

  /**
   * O perfil do parceiro só cabe no formulário quando o treinamento já começou — isto é,
   * quando ele está sendo REGISTRADO, não agendado. Ver treinamentoJaComecou em utils.ts.
   *
   * Agendar é o caso comum: o SDR marca na quarta o treinamento de sexta, e nessa hora não tem
   * como responder se o parceiro tem cliente de carteira. As caixas voltam no histórico da
   * atividade a partir do horário marcado.
   */
  const perfilNoFormulario = actType === 'treinamento' && treinamentoJaComecou(actData);

  /** Troca o dia mantendo as horas — e leva o fim para o mesmo dia, nos tipos de um só dia. */
  function trocarDiaDoCompromisso(dia: string) {
    const inicio = juntarDiaEHora(dia, horaDeDatetimeLocal(actData) || '09:00');
    setActData(inicio);
    const horaFim = horaDeDatetimeLocal(actDataFim) || horaDeDatetimeLocal(somarHorasDatetimeLocal(inicio, 1));
    setActDataFim(juntarDiaEHora(dia, horaFim));
  }

  function trocarHoraInicio(hora: string) {
    const inicio = juntarDiaEHora(diaDeDatetimeLocal(actData), hora);
    setActData(inicio);
    // Fim que ficou para trás do novo início é empurrado: evita salvar um período impossível.
    if (!actDataFim || actDataFim <= inicio) setActDataFim(somarHorasDatetimeLocal(inicio, 1));
  }

  function trocarTipoAtividade(novo: TipoInteracao) {
    setActType(novo);
    // Ao escolher um tipo com duração, já sugere 1h de compromisso a partir do início.
    if (PEDE_PERIODO.has(novo) && !actDataFim) setActDataFim(somarHorasDatetimeLocal(actData, 1));
  }

  /** Sobe os arquivos/áudios escolhidos e ACRESCENTA aos que a atividade já tem. */
  async function handleUploadAnexosAtividade(files: File[]) {
    setActErroUpload('');
    setActUploading(true);
    try {
      // Em série, e não em paralelo: cada requisição precisa caber no limite de tamanho do
      // provedor, e subir vários grandes de uma vez derrubaria todos juntos.
      const novas: string[] = [];
      for (const file of files) {
        const { url } = await corretoresApi.uploadAnexoAtividade(corretor.id, file);
        novas.push(url);
      }
      setActAnexos((atuais) => [...atuais, ...novas]);
    } catch (err) {
      setActErroUpload(
        err instanceof ApiError ? err.message : 'Não foi possível enviar o(s) arquivo(s). Tente novamente.'
      );
    } finally {
      setActUploading(false);
    }
  }

  async function handleSaveActivity() {
    if (!actResumo.trim() || savingActivity || periodoInvalido) return;
    setSavingActivity(true);
    try {
      await addInteracao(corretor.id, {
        data: actData ? datetimeLocalToISO(actData) : new Date().toISOString(),
        dataFim: pedePeriodo && actDataFim ? datetimeLocalToISO(actDataFim) : undefined,
        anexosUrls: actAnexos.length > 0 ? actAnexos : undefined,
        tipo: actType,
        resumo: actResumo.trim(),
        responsavel: users.find((u) => u.id === actResponsavelId)?.nome ?? currentUser?.nome ?? 'Não informado',
        responsavelId: actResponsavelId || undefined,
        etapa: corretor.etapa,
        propostaId: actType === 'proposta' && actPropostaId ? actPropostaId : undefined,
        modalidade: PEDE_MODALIDADE.has(actType) && actModalidade ? actModalidade : undefined,
        empreendimento: PEDE_EMPREENDIMENTO.has(actType) && actEmpreendimento ? actEmpreendimento : undefined,
        atendimentoQualificado: PEDE_QUALIFICADO.has(actType) ? actQualificado : undefined,
        // Só quando as caixas foram realmente mostradas — treinamento já começado. Mandar o
        // que não foi perguntado gravaria critério avaliado por ninguém; e sem a condição
        // aqui, quem marcasse as caixas e DEPOIS empurrasse a data para a semana que vem
        // levaria junto o que marcou, agora sem ter mais como ver nem corrigir.
        ...(perfilNoFormulario
          ? {
              ...Object.fromEntries(CRITERIOS_TREINAMENTO.map((c) => [c.campo, actCriterios.includes(c.campo)])),
              [CAMPO_FORA_DO_FIT]: actForaDoFit,
              // Mesma condição das caixas: a observação é parte do perfil, e perfil que não
              // foi perguntado não se grava.
              trnObservacao: actObservacaoPerfil.trim() || undefined,
            }
          : {}),
      });
      setActResumo(''); setActType('nota'); setActResponsavelId(currentUser?.id ?? ''); setActData(nowForDatetimeLocal()); setActPropostaId('');
      setActModalidade(''); setActEmpreendimento(''); setActDataFim(''); setActCriterios([]);
      setActForaDoFit(false);
      setActObservacaoPerfil('');
      setActQualificado(false);
      setActAnexos([]); setActErroUpload('');
      setShowActivityForm(false);
    } catch (err) {
      alertError(err, 'Não foi possível registrar a atividade.');
    } finally {
      setSavingActivity(false);
    }
  }

  /** Abre as caixas do perfil já com o que estiver gravado naquele treinamento. */
  function abrirPerfilTreinamento(inter: Interacao) {
    setPerfilInteracaoId(inter.id);
    setPerfilCriterios(criteriosMarcados(inter as unknown as Record<string, unknown>));
    setPerfilForaDoFit(inter.trnForaDoFit === true);
    setPerfilObservacao(inter.trnObservacao ?? '');
  }

  /**
   * Grava o perfil do parceiro num treinamento já registrado.
   *
   * Manda sempre os cinco critérios, marcados e desmarcados: quem marcou por engano e corrige
   * depois do encontro precisa conseguir tirar — senão o indicador do bimestre conta um
   * treinamento qualificado que não foi.
   */
  async function handleSalvarPerfilTreinamento(interacaoId: string) {
    if (salvandoPerfil) return;
    setSalvandoPerfil(true);
    try {
      await salvarPerfilTreinamento(corretor.id, interacaoId, {
        ...Object.fromEntries(CRITERIOS_TREINAMENTO.map((c) => [c.campo, perfilCriterios.includes(c.campo)])),
        // Vai sempre, marcado ou não, pelo mesmo motivo dos cinco: desmarcar o fora do fit
        // precisa chegar ao banco, senão o treinamento reavaliado continuaria fora do fit.
        [CAMPO_FORA_DO_FIT]: perfilForaDoFit,
        // Sempre presente, inclusive em branco: apagar a observação escrita antes precisa
        // valer tanto quanto escrevê-la, e o servidor trata '' como "apague".
        trnObservacao: perfilObservacao.trim(),
      });
      setPerfilInteracaoId(null);
    } catch (err) {
      alertError(err, 'Não foi possível salvar o perfil do parceiro.');
    } finally {
      setSalvandoPerfil(false);
    }
  }

  /** Desfaz o cancelamento de um treinamento — ele volta a valer e a contar no placar. */
  async function handleReverterCancelamento(interacaoId: string) {
    setRevertendoInteracaoId(interacaoId);
    try {
      await reverterCancelamentoAtividade(corretor.id, interacaoId);
    } catch (err) {
      alertError(err, 'Não foi possível reativar o treinamento.');
    } finally {
      setRevertendoInteracaoId(null);
    }
  }

  /** Sobe os arquivos escolhidos e ACRESCENTA aos que a proposta em montagem já tem. */
  async function handleUploadAnexosProposta(files: File[]) {
    setPErroUpload('');
    setPUploading(true);
    try {
      // Em série, como nos anexos de atividade: o limite de tamanho vale por requisição, e
      // mandar vários grandes de uma vez derrubaria todos juntos.
      const novos: PropostaAnexo[] = [];
      for (const file of files) {
        novos.push(await corretoresApi.uploadPropostaAnexo(corretor.id, file));
      }
      setPAnexos((atuais) => [...atuais, ...novos]);
    } catch (err) {
      setPErroUpload(
        err instanceof ApiError ? err.message : 'Não foi possível enviar o(s) arquivo(s). Tente novamente.'
      );
    } finally {
      setPUploading(false);
    }
  }

  /** Anexa arquivos a uma proposta que JÁ está registrada — sobe e grava na mesma ação. */
  async function handleAnexarEmProposta(propostaId: string, files: File[]) {
    setAnexandoPropostaId(propostaId);
    try {
      const novos: PropostaAnexo[] = [];
      for (const file of files) {
        novos.push(await corretoresApi.uploadPropostaAnexo(corretor.id, file));
      }
      await addPropostaAnexos(corretor.id, propostaId, novos);
    } catch (err) {
      alertError(err, 'Não foi possível anexar o(s) arquivo(s).');
    } finally {
      setAnexandoPropostaId(null);
    }
  }

  async function handleRemoverAnexo(propostaId: string, anexo: PropostaAnexo) {
    if (!window.confirm(`Remover o anexo "${anexo.nome}" desta proposta?`)) return;
    setRemovendoAnexo(anexo.arquivo);
    try {
      await removePropostaAnexo(corretor.id, propostaId, anexo.arquivo);
    } catch (err) {
      alertError(err, 'Não foi possível remover o anexo.');
    } finally {
      setRemovendoAnexo(null);
    }
  }

  async function handleSaveProposta() {
    if (!pEmp.trim() || !pUnidade.trim() || !pValor.trim()) return;

    // `pUnidade` guarda o ID da unidade cadastrada. O número continua indo como texto: é o que
    // aparece no extrato do SÕMMAR e nas listagens, e precisa seguir legível mesmo que a
    // unidade saia do cadastro depois.
    const unidadeSelecionada = pUnidades.find((u) => u.id === pUnidade);
    const unidadeNumero = unidadeSelecionada?.numero ?? pUnidade;

    // Permuta acima de 30% NÃO barra mais a proposta — o negócio é real e o CRM precisa
    // registrá-lo. O que muda é o que pontua, e isso o formulário já avisa em cima do campo
    // (ver `permutaAcimaDoTeto`). O que continua barrado é permuta maior que o valor total,
    // que não é negociação com muita permuta: é dado errado.
    //
    // Os números vêm de `pValorNumero`/`pPermutaNumero`, os MESMOS que decidem o aviso na
    // tela. Reconverter aqui abriria espaço para o aviso dizer uma coisa e o que é gravado
    // ser outra.
    if (pPermutaNumero > pValorNumero) {
      window.alert('A permuta não pode ser maior que o valor total da proposta.');
      return;
    }

    setPSubmitting(true);
    try {
      await addProposta(corretor.id, {
        clienteFinalId: pClienteId || undefined,
        clienteFinalNome: pClienteNome || undefined,
        data: new Date().toISOString(),
        empreendimento: pEmp.trim(),
        unidade: unidadeNumero,
        unidadeId: pUnidade || undefined,
        valor: pValorNumero,
        valorPermuta: pPermutaNumero,
        condicoes: pCondicoes.trim(),
        status: 'pendente',
        anexos: pAnexos,
      });
      await addInteracao(corretor.id, {
        data: new Date().toISOString(),
        tipo: 'proposta',
        resumo: `Proposta enviada: ${pEmp} — ${unidadeNumero} — ${pValor}`,
        responsavel: corretor.responsavelGV || 'GV',
        etapa: corretor.etapa,
      });
      setPEmp(''); setPEmpId(''); setPUnidades([]); setPUnidade(''); setPValor(''); setPPermuta(''); setPCondicoes(''); setPClienteNome(''); setPClienteId(''); setPAnexos([]); setPErroUpload('');
      setShowPropostaForm(false);
    } catch (err) {
      alertError(err, 'Não foi possível registrar a proposta.');
    } finally {
      setPSubmitting(false);
    }
  }

  async function handleGerarNegocio(cfId: string) {
    if (gerandoNegocioId) return;
    setGerandoNegocioId(cfId);
    try {
      const newId = await gerarNegocio(corretor.id, cfId);
      setSelectedCorretor(newId);
    } catch (err) {
      alertError(err, 'Não foi possível gerar o negócio.');
    } finally {
      setGerandoNegocioId(null);
    }
  }

  async function handleRemoveCliente(cfId: string) {
    if (removingClienteId) return;
    setRemovingClienteId(cfId);
    try {
      await removeClienteFinal(corretor.id, cfId);
    } catch (err) {
      alertError(err, 'Não foi possível remover o cliente.');
    } finally {
      setRemovingClienteId(null);
    }
  }

  async function handleUpdateProposta(propostaId: string, status: 'aceita' | 'recusada') {
    if (propostaBusyId) return;
    setPropostaBusyId(propostaId);
    try {
      await updateProposta(corretor.id, propostaId, { status });
    } catch (err) {
      alertError(err, 'Não foi possível atualizar a proposta.');
    } finally {
      setPropostaBusyId(null);
    }
  }

  /**
   * Recusa com a observação preenchida.
   *
   * O motivo é obrigatório porque é todo o ponto deste diálogo: quem registrou a proposta
   * ficava sabendo do "não" e não do porquê, e voltava para perguntar. O backend também exige
   * — a tela só evita a ida até lá para ouvir não.
   */
  async function handleRecusarProposta() {
    const motivo = motivoRecusa.trim();
    if (!recusandoPropostaId || !motivo || propostaBusyId) return;
    setPropostaBusyId(recusandoPropostaId);
    try {
      await updateProposta(corretor.id, recusandoPropostaId, { status: 'recusada', motivoRecusa: motivo });
      setRecusandoPropostaId(null);
      setMotivoRecusa('');
    } catch (err) {
      alertError(err, 'Não foi possível recusar a proposta.');
    } finally {
      setPropostaBusyId(null);
    }
  }

  async function handleArchive() {
    if (!archiveReason.trim() || archiving) return;
    setArchiving(true);
    try {
      await archiveCorretor(corretor.id, archiveReason.trim());
      setShowArchiveConfirm(false);
      setSelectedCorretor(null);
    } catch (err) {
      alertError(err, 'Não foi possível arquivar o corretor.');
    } finally {
      setArchiving(false);
    }
  }

  /**
   * Desfaz o arquivamento. Sem confirmação, diferente do arquivar: reativar não destrói nada —
   * o card volta para a etapa em que parou — e errar o clique se desfaz arquivando de novo.
   *
   * O painel continua aberto no fim, e de propósito: a pessoa acabou de reativar o corretor
   * justamente para fazer alguma coisa com ele.
   */
  async function handleUnarchive() {
    if (unarchiving) return;
    setUnarchiving(true);
    try {
      await unarchiveCorretor(corretor.id);
    } catch (err) {
      alertError(err, 'Não foi possível reativar o corretor.');
    } finally {
      setUnarchiving(false);
    }
  }

  function toggleInteresse(id: TipoInteresse) {
    const current = shown('tiposInteresse');
    const updated = current.includes(id) ? current.filter((i) => i !== id) : [...current, id];
    patchDraft({ tiposInteresse: updated });
  }

  const tabs: { id: TabId; label: string; icon: React.ElementType; count?: number; loading?: boolean }[] = [
    { id: 'geral', label: 'Geral', icon: Tag },
    // Num card de CLIENTE a aba "Clientes" nao faz sentido: o card ja e a pessoa. Mostra-la
    // sugeria que havia outros clientes pendurados ali dentro.
    ...(isNegocio
      ? []
      : [{ id: 'clientes' as TabId, label: 'Clientes', icon: Users, count: corretor.clientesFinais.length }]),
    { id: 'atividades', label: 'Atividades', icon: MessageSquare, count: corretor.interacoes.length, loading: detailPending },
    { id: 'propostas', label: 'Propostas', icon: FileText, count: corretor.propostas.length, loading: detailPending },
    { id: 'cadencia', label: 'Cadência', icon: CalendarClock, loading: detailPending },
  ];

  // Navegar com as setas ‹ › de um corretor (com aba Clientes aberta) para um cliente deixaria
  // a aba ativa apontando para uma aba que nao existe mais — e o painel renderizaria vazio.
  useEffect(() => {
    if (tab === 'clientes' && isNegocio) setTab('geral');
  }, [tab, isNegocio]);

  // Atividades, Propostas e Cadência dependem de `interacoes`/`propostas`, que só existem depois
  // do detalhe carregado — antes disso mostrar "Nenhuma atividade" seria errado (é só um
  // placeholder vazio da listagem leve), então a aba mostra o loader (ou o erro, com retry).
  const detailGate = detailPending ? (
    <InlineLoader label="Carregando histórico do corretor…" />
  ) : !corretor.detalheCarregado ? (
    <div className="p-5">
      <div className="rounded-xl border p-4 text-center" style={{ borderColor: '#fecaca', backgroundColor: '#fef2f2' }}>
        <p className="text-sm font-semibold text-red-700">Não foi possível carregar o histórico deste corretor.</p>
        <button
          onClick={() => setDetailRetry((n) => n + 1)}
          className="mt-3 px-4 py-2 rounded-xl text-xs font-bold text-white"
          style={{ backgroundColor: '#d55006' }}
        >
          Tentar novamente
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      {/* Overlay */}
      <div
        className="fixed inset-0 z-30 modal-backdrop"
        style={{ backgroundColor: 'rgba(0,0,0,0.25)' }}
        onClick={() => { setSelectedCorretor(null); setStageError([]); }}
      />

      {/* Panel */}
      <div
        className="fixed right-0 top-0 bottom-0 z-40 flex flex-col bg-white detail-panel w-full sm:w-[680px]"
        style={{ boxShadow: '-4px 0 32px rgba(0,0,0,0.15)' }}
      >
        {/* Panel Header */}
        <div className="flex-shrink-0 border-b" style={{ borderColor: '#e5e7eb' }}>
          {/* Top bar */}
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-white text-sm font-bold"
                style={{ backgroundColor: stage.cor, fontFamily: 'Plus Jakarta Sans, sans-serif' }}
              >
                {corretor.etapa}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {isNegocio && <Link size={12} style={{ color: stage.cor }} />}
                  <h2
                    className="font-bold text-base text-gray-900 truncate"
                    style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                  >
                    {nomeExibidoNoCard(corretor)}
                  </h2>
                  {/* Mesma tag do card. Repetir aqui é de propósito: quem abre o painel para
                      lançar proposta precisa saber, ali, que aquilo vai pontuar. */}
                  {/* Só no card do CORRETOR: o cliente final não carrega a tag do parceiro.
                      Os pontos continuam subindo para o corretor — isso é apuração, não tela. */}
                  {!isNegocio && (
                    <SommarTag aderiuEm={corretor.sommarAdesaoEm} nivel={corretor.sommarNivel} compact />
                  )}
                </div>
                {isNegocio && parentCorretor && (
                  <p className="text-xs text-gray-400 truncate">
                    via {parentCorretor.nomeCorretor} · {parentCorretor.imobiliaria}
                  </p>
                )}
                {/* Cliente que entrou sem corretor de origem: dizer isso e melhor do que
                    mostrar "Sem imobiliaria", que sugere um cadastro de corretor incompleto. */}
                {isNegocio && !parentCorretor && (
                  <p className="text-xs text-gray-400 truncate">Sem corretor vinculado</p>
                )}
                {!isNegocio && (
                  <p className="text-xs text-gray-400 truncate">{corretor.imobiliaria || 'Sem imobiliária'}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              {canWhatsappCorretor(currentUser, corretor) && (
                <button
                  onClick={() => setShowWhatsappModal(true)}
                  title="Enviar WhatsApp"
                  className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                  style={{ color: '#059669', backgroundColor: '#ecfdf5' }}
                >
                  <WhatsappIcon size={16} />
                </button>
              )}
              <span
                className="text-xs px-2.5 py-1 rounded-full font-semibold"
                style={{ backgroundColor: tempConfig.bg, color: tempConfig.text }}
              >
                {tempConfig.label}
              </span>
              <button
                onClick={() => { setSelectedCorretor(null); setStageError([]); }}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Stage navigator */}
          <fieldset disabled={isReadOnly || movingStage} className="border-0 m-0 min-w-0 pt-0 px-5 pb-3">
            <div className="flex items-center gap-2 p-2 rounded-xl" style={{ backgroundColor: '#f8f9fa' }}>
              <button
                onClick={() => handleMoveStage('prev')}
                disabled={!prevStage}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="flex-1 text-center">
                <div className="flex items-center justify-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.cor }} />
                  <span className="text-sm font-semibold" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif', color: '#1e1e1e' }}>
                    {corretor.etapa}. {stage.nome}
                  </span>
                  {movingStage && <Spinner size={13} className="text-[#d55006]" />}
                </div>
                <p className="text-xs text-gray-400 mt-0.5">{movingStage ? 'Movendo de etapa…' : `SLA: ${stage.slaLabel}`}</p>
              </div>
              <button
                onClick={() => handleMoveStage('next')}
                disabled={!nextStage || corretor.etapa === ETAPA_POS_VENDA}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Quick stage jump */}
            <div className="mt-2 flex gap-1 flex-wrap">
              {STAGES.filter((s) => s.id !== corretor.etapa).map((s) => (
                <button
                  key={s.id}
                  onClick={() => handleMoveToStage(s.id)}
                  className="text-xs px-2 py-1 rounded-lg font-medium transition-all hover:opacity-80"
                  style={{ backgroundColor: `${s.cor}15`, color: s.cor, border: `1px solid ${s.cor}30` }}
                  title={`Mover para ${s.nome}`}
                >
                  {s.id}. {s.nomeAbrev}
                </button>
              ))}
            </div>

            {stageError.length > 0 && (
              <div className="mt-2 p-2.5 rounded-xl flex gap-2" style={{ backgroundColor: '#fef2f2', border: '1px solid #fecaca' }}>
                <AlertCircle size={14} className="text-red-500 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-red-700">Campos obrigatórios antes de avançar:</p>
                  <ul className="text-xs text-red-600 mt-0.5 space-y-0.5">
                    {stageError.map((e) => <li key={e}>• {e}</li>)}
                  </ul>
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2 mt-2">
              {/* Só do Fechamento em diante. Nos Clientes Perdidos (10) o botão sumiria de
                  qualquer forma pela comparação, e é o certo: marcar como Ganho um negócio
                  que está na coluna de perdidos deixaria o card contraditório. */}
              {corretor.etapa >= ETAPA_FECHAMENTO && corretor.status !== 'ganho' && (
                <button
                  onClick={() => setShowWonConfirm(true)}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold text-white transition-colors"
                  style={{ backgroundColor: '#059669' }}
                >
                  <Trophy size={13} />
                  Marcar como Ganho
                </button>
              )}
              {/* No card arquivado o botão é o contrário: arquivar de novo o que já está
                  arquivado não faz nada, e era o único botão oferecido ali. O caminho de
                  volta existia só para quem descobrisse que clicar numa etapa reativa o
                  card — ninguém descobre isso sozinho. */}
              {corretor.status === 'arquivado' ? (
                <button
                  onClick={handleUnarchive}
                  disabled={unarchiving}
                  title="O corretor volta para a etapa em que parou e reaparece no Pipeline"
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ backgroundColor: '#0f766e' }}
                >
                  {unarchiving ? <Spinner size={13} /> : <ArchiveRestore size={13} />}
                  {unarchiving ? 'Reativando…' : 'Reativar corretor'}
                </button>
              ) : (
                <>
                  {/* Só Diretoria, e só em card de PESSOA: juntar move o histórico inteiro de
                      um card para o outro, e dois negócios fundidos seriam duas vendas
                      diferentes num card só. Fica escondido do resto da equipe em vez de
                      desabilitado — oferecer um botão que sempre dá 403 é pior que não ter. */}
                  {podeJuntarCards && (
                    <button
                      onClick={() => setShowJuntar(true)}
                      title="Procura cards que são a mesma pessoa e traz o histórico deles para cá"
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100 border transition-colors"
                      style={{ borderColor: '#e5e7eb' }}
                    >
                      <Merge size={13} />
                      Juntar
                    </button>
                  )}
                  <button
                    onClick={() => setShowArchiveConfirm(true)}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100 border transition-colors"
                    style={{ borderColor: '#e5e7eb' }}
                  >
                    <Archive size={13} />
                    Arquivar
                  </button>
                </>
              )}
            </div>
          </fieldset>

          {/* Tabs */}
          <div className="flex border-t px-4 overflow-x-auto" style={{ borderColor: '#e5e7eb' }}>
            {tabs.map(({ id, label, icon: Icon, count, loading }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-3 py-3 text-xs font-semibold transition-colors flex-shrink-0 whitespace-nowrap ${
                  tab === id
                    ? 'tab-active'
                    : 'text-gray-400 hover:text-gray-600 border-b-2 border-transparent'
                }`}
              >
                <Icon size={13} />
                {label}
                {loading && <Spinner size={11} />}
                {!loading && count !== undefined && count > 0 && (
                  <span
                    className="px-1.5 py-0.5 rounded-full text-white leading-none"
                    style={{ backgroundColor: tab === id ? '#d55006' : '#9ca3af', fontSize: '10px' }}
                  >
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Panel Body */}
        <div className="flex-1 overflow-y-auto">

          {/* ─── GERAL TAB — só edita depois de clicar em "Editar dados" ─── */}
          {tab === 'geral' && (
            <>
              {!isReadOnly && (
                <div className="flex items-center justify-end gap-2 px-5 pt-4">
                  {editingGeral ? (
                    <>
                      <button
                        onClick={handleCancelGeral}
                        disabled={savingGeral}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-gray-500 hover:bg-gray-100 transition-colors disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={handleSaveGeral}
                        disabled={savingGeral || horarioTreinamentoInvertido}
                        title={horarioTreinamentoInvertido ? 'Corrija o horário do treinamento para salvar.' : undefined}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors disabled:opacity-70"
                        style={{ backgroundColor: '#d55006' }}
                      >
                        {savingGeral ? <Spinner size={13} /> : <CheckCheck size={13} />}
                        {savingGeral ? 'Salvando…' : 'Salvar alterações'}
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setEditingGeral(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors hover:bg-gray-50"
                      style={{ borderColor: '#e5e7eb', color: '#374151' }}
                    >
                      <Edit3 size={13} />
                      Editar dados
                    </button>
                  )}
                </div>
              )}

              <fieldset disabled={isReadOnly || !editingGeral} className="border-0 m-0 min-w-0 px-5 pb-5 pt-3 space-y-5">
              {/* Corretor */}
              {/* Num card de NEGÓCIO, os campos de corretor deste card guardam uma CÓPIA
                  dos dados do corretor-pai — é assim que o card nasce. Mostrá-los sob "Dados
                  do Cliente" exibia o telefone e o CPF do corretor como se fossem do cliente.
                  Os dados de verdade vêm de `clienteFinalVinculado`, e são editados pela rota
                  do cliente, não pela do card. */}
              {isNegocio ? (
                <DadosDoClienteFinal
                  cliente={corretor.clienteFinalVinculado}
                  corretorDeOrigem={parentCorretor?.nomeCorretor ?? corretor.nomeCorretor}
                  podeEditar={!isReadOnly && canEditClienteFinal(currentUser)}
                  // `clienteFinalVinculado` só existe depois do detalhe; a listagem do pipeline
                  // é leve e não o traz. Os mesmos três estados das abas Atividades/Propostas
                  // (ver `detailGate`) — sem eles, a seção afirmava "não tem cadastro
                  // vinculado" enquanto a resposta ainda estava a caminho.
                  carregando={detailPending}
                  erro={!detailPending && !corretor.detalheCarregado}
                  onTentarNovamente={() => setDetailRetry((n) => n + 1)}
                />
              ) : (
              <Section title="Dados do Corretor" icon={<Building2 size={14} style={{ color: '#d55006' }} />}>
                <div className="space-y-3">
                  <EditField
                    label="Nome completo"
                    value={shown('nomeCorretor')}
                    onChange={(v) => patchDraft({ nomeCorretor: v })}
                    placeholder="Nome do corretor"
                    disabled={isReadOnly || !editingGeral}
                  />
                  {/* O país vale para os dois números do cadastro: define a máscara e o DDI
                      dos links. Antes era tudo fixo no Brasil, e um número estrangeiro saía
                      deformado no campo e com DDI errado no wa.me. */}
                  <div>
                    <p className="text-xs text-gray-400 mb-1">País do telefone</p>
                    <select
                      className="form-input text-sm"
                      style={{ maxWidth: 240 }}
                      value={paisDoCorretor.iso}
                      disabled={isReadOnly || !editingGeral}
                      onChange={(e) => trocarPaisTelefone(e.target.value)}
                    >
                      {PAISES.map((p) => (
                        <option key={p.iso} value={p.iso}>{p.bandeira} {p.nome} (+{p.ddi})</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <EditFieldLink
                      label="Telefone"
                      value={maskTelefone(shown('telefoneCorretor'), paisDoCorretor.iso)}
                      onChange={(v) => patchDraft({ telefoneCorretor: maskTelefone(v, paisDoCorretor.iso) })}
                      href={`tel:+${paraFormatoInternacional(corretor.telefoneCorretor, corretor.paisTelefone) ?? ''}`}
                      icon={<Phone size={11} />}
                      placeholder={exemploTelefone(paisDoCorretor.iso)}
                      disabled={isReadOnly || !editingGeral}
                    />
                    <EditFieldLink
                      label="WhatsApp"
                      value={maskTelefone(shown('whatsappCorretor'), paisDoCorretor.iso)}
                      onChange={(v) => patchDraft({ whatsappCorretor: maskTelefone(v, paisDoCorretor.iso) })}
                      href={`https://wa.me/${paraFormatoInternacional(corretor.whatsappCorretor, corretor.paisTelefone) ?? ''}`}
                      icon={<WhatsappIcon size={12} />}
                      placeholder={exemploTelefone(paisDoCorretor.iso)}
                      disabled={isReadOnly || !editingGeral}
                    />
                  </div>
                  <EditFieldLink
                    label="E-mail"
                    value={shown('emailCorretor')}
                    onChange={(v) => patchDraft({ emailCorretor: v })}
                    href={`mailto:${corretor.emailCorretor}`}
                    icon={<Mail size={11} />}
                    placeholder="email@imobiliaria.com"
                    type="email"
                    disabled={isReadOnly || !editingGeral}
                  />
                  {/* Imobiliária, ticket médio e CRECI são dados de CORRETOR — e esta
                      seção inteira só existe no card de corretor. */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Imobiliária</p>
                      <select
                        className="form-input text-sm"
                        value={shown('imobiliaria')}
                        onChange={(e) => patchDraft({ imobiliaria: e.target.value })}
                      >
                        <option value="">Selecionar...</option>
                        {imobiliariasOptions.filter((i) => i.ativo).map((i) => (
                          <option key={i.id} value={i.nome}>{i.nome}</option>
                        ))}
                        {shown('imobiliaria') && !imobiliariasOptions.some((i) => i.nome === shown('imobiliaria')) && (
                          <option value={shown('imobiliaria')}>{shown('imobiliaria')}</option>
                        )}
                      </select>
                    </div>
                    <EditField
                      label="Ticket médio"
                      value={ticketMedioInput}
                      onChange={(v) => {
                        const masked = maskCurrencyBRLInput(v);
                        setTicketMedioInput(masked);
                        patchDraft({ ticketMedio: parseCurrencyBRL(masked) });
                      }}
                      placeholder="R$ 0,00"
                      disabled={isReadOnly || !editingGeral}
                    />
                  </div>
                  {/* O CPF é do titular do card — aqui, sempre um corretor. */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <EditField
                      label="CPF"
                      value={shown('cpf') ?? ''}
                      onChange={(v) => patchDraft({ cpf: maskCPF(v) })}
                      placeholder="000.000.000-00"
                      disabled={isReadOnly || !editingGeral}
                    />
                    <EditField
                      label="CRECI"
                      value={shown('creci') ?? ''}
                      onChange={(v) => patchDraft({ creci: v })}
                      placeholder="Ex: 123456-F"
                      disabled={isReadOnly || !editingGeral}
                    />
                  </div>
                  <EditField
                    label="Data de nascimento"
                    type="date"
                    value={(shown('dataNascimento') ?? '').substring(0, 10)}
                    onChange={(v) => patchDraft({ dataNascimento: v ? new Date(v).toISOString() : undefined })}
                    disabled={isReadOnly || !editingGeral}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Estado</p>
                      <select
                        className="form-input text-sm"
                        value={shown('uf') ?? ''}
                        onChange={(e) => patchDraft({ uf: e.target.value, cidade: '' })}
                      >
                        <option value="">Selecionar...</option>
                        {UF_OPTIONS.map((u) => <option key={u.sigla} value={u.sigla}>{u.nome}</option>)}
                      </select>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 mb-1">Cidade</p>
                      <Combobox
                        value={shown('cidade') ?? ''}
                        onChange={(v) => patchDraft({ cidade: v })}
                        options={cidadesOptions.map((c) => ({ id: c, label: c }))}
                        placeholder={ufAtual ? 'Buscar cidade...' : 'Selecione o estado primeiro'}
                        disabled={isReadOnly || !editingGeral || !ufAtual}
                        className="w-full text-sm font-medium rounded-lg px-2.5 py-1.5 border transition-colors focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>
              </Section>
              )}

              {/* Qualificação — some no card de cliente: tipo de interesse, potencial de
                  investimento e treinamento sao perguntas que se faz a um CORRETOR parceiro,
                  nao a um comprador. */}
              {!isNegocio && (
              <Section title="Perfil de Qualificação" icon={<Tag size={14} style={{ color: '#d55006' }} />}>
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-gray-400 mb-2">Tipo de interesse</p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        ...tiposInteresseOptions.filter((t) => t.ativo).map((t) => t.nome),
                        ...shown('tiposInteresse').filter((nome) => !tiposInteresseOptions.some((t) => t.nome === nome)),
                      ].map((nome) => {
                        const active = shown('tiposInteresse').includes(nome);
                        return (
                          <button
                            key={nome}
                            onClick={() => toggleInteresse(nome)}
                            className="text-xs px-3 py-1.5 rounded-full font-semibold border-2 transition-all disabled:opacity-60"
                            style={
                              active
                                ? { backgroundColor: '#d55006', color: '#fff', borderColor: '#d55006' }
                                : { backgroundColor: '#fff', color: '#9ca3af', borderColor: '#e5e7eb' }
                            }
                          >
                            {nome}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { field: 'possuiInvestidores' as const, label: 'Tem investidores' },
                      { field: 'potencialParceria' as const, label: '+2.5M potencial' },
                      { field: 'treinamento' as const, label: 'No treinamento' },
                      { field: 'naoDesejaTreinamento' as const, label: 'Não deseja treinamento' },
                    ].map(({ field, label }) => {
                      const active = Boolean(shown(field));
                      return (
                        <button
                          key={field}
                          onClick={() => patchDraft(alternarQualificacao(field, !active))}
                          className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold border-2 transition-all disabled:opacity-60"
                          style={
                            active
                              ? { backgroundColor: '#ecfdf5', color: '#059669', borderColor: '#6ee7b7' }
                              : { backgroundColor: '#f9fafb', color: '#9ca3af', borderColor: '#e5e7eb' }
                          }
                        >
                          {active ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {shown('treinamento') && (
                    <div>
                      <p className="text-xs text-gray-400 mb-2">Datas do treinamento</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Agendamento</p>
                          <input
                            type="date"
                            className="form-input text-sm"
                            value={(shown('dataAgendamentoTreinamento') ?? '').substring(0, 10)}
                            onChange={(e) => patchDraft({ dataAgendamentoTreinamento: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                          />
                        </div>
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Realização</p>
                          <input
                            type="date"
                            className="form-input text-sm"
                            value={(shown('dataRealizacaoTreinamento') ?? '').substring(0, 10)}
                            onChange={(e) => patchDraft({ dataRealizacaoTreinamento: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
                          />
                        </div>
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Horário de início</p>
                          <input
                            type="time"
                            className="form-input text-sm"
                            value={shown('horaInicioTreinamento') ?? ''}
                            onChange={(e) => patchDraft({ horaInicioTreinamento: e.target.value })}
                          />
                        </div>
                        <div>
                          <p className="text-xs text-gray-400 mb-1">Horário de fim</p>
                          <input
                            type="time"
                            className="form-input text-sm"
                            value={shown('horaFimTreinamento') ?? ''}
                            onChange={(e) => patchDraft({ horaFimTreinamento: e.target.value })}
                          />
                        </div>
                      </div>
                      {horarioTreinamentoInvertido && (
                        <p className="text-xs text-red-500 mt-2">O horário de fim deve ser depois do início.</p>
                      )}
                    </div>
                  )}
                </div>
              </Section>
              )}

              {/* Pipeline */}
              <Section title="Pipeline & Origem" icon={<Clock size={14} style={{ color: '#d55006' }} />}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-400 mb-1">Canal de origem</p>
                    <select
                      className="form-input text-sm"
                      value={shown('canalOrigem')}
                      onChange={(e) => patchDraft({ canalOrigem: e.target.value as CanalOrigem })}
                    >
                      {canaisOrigem.map((c) => <option key={c.id} value={c.nome}>{c.nome}</option>)}
                      {!canaisOrigem.some((c) => c.nome === shown('canalOrigem')) && (
                        <option value={shown('canalOrigem')}>{shown('canalOrigem')}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 mb-1">Temperatura</p>
                    {/* Não se escolhe mais à mão: sai da etapa do funil (1-4 frio, 5-7 morno,
                        8-10 quente) e de qualquer atividade de especulação, que deixa quente. */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-sm px-2.5 py-1 rounded-full font-semibold"
                        style={{ backgroundColor: tempConfig.bg, color: tempConfig.text }}
                      >
                        {tempConfig.label}
                      </span>
                      <span className="text-xs text-gray-400">
                        definida pela etapa {corretor.etapa}
                        {corretor.interacoes.some((i) => i.tipo === 'especulacao') ? ' · especulação registrada' : ''}
                      </span>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 mb-0.5">Entrada no pipeline</p>
                    <p className="text-sm font-medium text-gray-800">{formatRelativeTime(corretor.dataEntrada)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 mb-0.5">Última interação</p>
                    <p className="text-sm font-medium text-gray-800">{formatRelativeTime(corretor.dataUltimaInteracao)}</p>
                  </div>
                  {/* Diferente do card do pipeline, aqui "Nunca vendeu" aparece: no painel há
                      espaço, e saber que o parceiro nunca converteu é tão informativo quanto
                      saber há quanto tempo ele não converte. */}
                  <div>
                    <p className="text-xs text-gray-400 mb-0.5">Histórico de vendas</p>
                    <p className="text-sm font-medium text-gray-800">{labelSemVender(corretor)}</p>
                    {(corretor.totalVendas ?? 0) > 0 && (
                      <p className="text-xs text-gray-400 mt-0.5">
                        {corretor.totalVendas} {corretor.totalVendas === 1 ? 'venda fechada' : 'vendas fechadas'}
                        {corretor.ultimaVendaEm ? ` · última ${formatRelativeTime(corretor.ultimaVendaEm)}` : ''}
                      </p>
                    )}
                  </div>
                </div>
              </Section>

              {/* Equipe */}
              <Section title="Equipe Responsável" icon={<Users size={14} style={{ color: '#d55006' }} />}>
                <div className="space-y-1">
                  <TeamSelect
                    role="SDR"
                    color="#64748b"
                    value={shown('responsavelSDR')}
                    options={sdrNames}
                    onUpdate={(v) => patchDraft({ responsavelSDR: v })}
                    description="Qualificação e nutrição (etapas 1–5)"
                  />
                  <TeamSelect
                    role="GR — Gerente de Relacionamento"
                    color="#0d9488"
                    value={shown('responsavelGR')}
                    options={grNames}
                    onUpdate={(v) => patchDraft({ responsavelGR: v })}
                    description="Relacionamento ativo e vínculo emocional (etapas 7, 9)"
                  />
                  <TeamSelect
                    role="GV — Gerente de Vendas"
                    color="#d55006"
                    value={shown('responsavelGV')}
                    options={gvNames}
                    onUpdate={(v) => patchDraft({ responsavelGV: v })}
                    description="Proposta, negociação e fechamento (etapas 8–11)"
                  />
                </div>
              </Section>

              {/* Observações */}
              <Section title="Observações" icon={<Edit3 size={14} style={{ color: '#d55006' }} />}>
                <textarea
                  className="w-full text-sm p-3 rounded-xl border resize-none transition-colors focus:outline-none disabled:opacity-60 disabled:bg-gray-50"
                  style={{ borderColor: '#e5e7eb', minHeight: 90 }}
                  onFocus={(e) => (e.target.style.borderColor = '#d55006')}
                  onBlur={(e) => (e.target.style.borderColor = '#e5e7eb')}
                  value={shown('observacoes')}
                  placeholder="Adicione observações, pontos de atenção, contexto do corretor..."
                  onChange={(e) => patchDraft({ observacoes: e.target.value })}
                />
              </Section>
              </fieldset>
            </>
          )}

          {/* ─── CLIENTES FINAIS TAB ─── */}
          {/* O `disabled` do fieldset vale para todos os descendentes e não pode ser desfeito
              por dentro — então, quando quem está olhando pode ao menos cadastrar cliente, a
              aba abre liberada e cada botão de ESCRITA no card traz o próprio `isReadOnly`. */}
          {tab === 'clientes' && (
            <fieldset disabled={isReadOnly && !podeAdicionarCliente} className="border-0 m-0 min-w-0 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-gray-700">
                    {isNegocio ? 'Negócio individual' : `${corretor.clientesFinais.length} cliente${corretor.clientesFinais.length !== 1 ? 's' : ''} cadastrado${corretor.clientesFinais.length !== 1 ? 's' : ''}`}
                  </p>
                  {!isNegocio && (
                    <p className="text-xs text-gray-400 mt-0.5">
                      Clique em "Gerar Negócio" (disponível a partir da etapa 5) para criar um card de negociação por cliente.
                    </p>
                  )}
                </div>
                {!isNegocio && podeAdicionarCliente && (
                  <button
                    onClick={() => setShowClienteModal(true)}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-white"
                    style={{ backgroundColor: '#d55006' }}
                  >
                    <Plus size={13} />
                    Adicionar
                  </button>
                )}
              </div>

              {!isNegocio && corretor.clientesFinais.length === 0 && (
                <EmptyState icon={<Users size={28} />} title="Nenhum cliente final" description="Adicione os compradores que esse corretor está representando no pipeline." />
              )}

              {!isNegocio && corretor.clientesFinais.map((cf) => (
                <div
                  key={cf.id}
                  className="rounded-xl p-4 border"
                  style={{
                    borderColor: cf.negocioGerado ? '#bbf7d0' : '#e5e7eb',
                    backgroundColor: cf.negocioGerado ? '#f0fdf4' : '#fafafa',
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-sm flex-shrink-0"
                      style={{ backgroundColor: cf.negocioGerado ? '#059669' : '#64748b', fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                    >
                      {cf.nome[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-gray-900" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                          {cf.nome}
                        </span>
                        {cf.negocioGerado && (
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: '#dcfce7', color: '#166534' }}>
                            ✓ Negócio gerado
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-1 text-xs text-gray-500">
                        <Phone size={10} />
                        {cf.telefone}
                      </div>
                      {cf.interesse && <p className="text-xs text-gray-600 mt-1">{cf.interesse}</p>}
                      {cf.orcamento && (
                        <p className="text-xs font-bold mt-1" style={{ color: '#d55006' }}>
                          {formatCurrency(cf.orcamento)}
                        </p>
                      )}
                      {cf.observacoes && <p className="text-xs text-gray-400 mt-1 italic">{cf.observacoes}</p>}
                    </div>
                    <div className="flex flex-col gap-1.5 flex-shrink-0">
                      {!cf.negocioGerado && corretor.etapa >= 5 && (
                        <button
                          onClick={() => handleGerarNegocio(cf.id)}
                          // Gerar negócio MOVE o card: não é cadastro, e por isso segue a
                          // posse mesmo com a aba liberada para quem só pode cadastrar.
                          disabled={gerandoNegocioId !== null || isReadOnly}
                          className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl text-white disabled:opacity-60"
                          style={{ backgroundColor: '#d55006' }}
                        >
                          {gerandoNegocioId === cf.id ? <Spinner size={12} /> : <ArrowUpRight size={12} />}
                          {gerandoNegocioId === cf.id ? 'Gerando…' : 'Gerar Negócio'}
                        </button>
                      )}
                      {corretor.etapa < 5 && !cf.negocioGerado && (
                        <span className="text-xs px-2 py-1 rounded-lg text-gray-400" style={{ backgroundColor: '#f1f5f9' }}>
                          Disponível na etapa 5+
                        </span>
                      )}
                      {cf.negocioGerado && cf.negocioCorretorId && (
                        <button
                          onClick={() => setSelectedCorretor(cf.negocioCorretorId!)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl"
                          style={{ backgroundColor: '#dcfce7', color: '#166534' }}
                        >
                          <ExternalLink size={12} />
                          Ver negócio
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleRemoveCliente(cf.id)}
                          disabled={removingClienteId !== null}
                          className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-60"
                          title="Excluir cliente"
                        >
                          {removingClienteId === cf.id ? <Spinner size={11} className="text-red-500" /> : <Trash2 size={11} />}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </fieldset>
          )}

          {/* ─── ATIVIDADES TAB ─── */}
          {tab === 'atividades' && detailGate}
          {tab === 'atividades' && !detailGate && (
            <fieldset disabled={atividadeBloqueada} className="border-0 m-0 min-w-0 p-5 space-y-4">
              <button
                onClick={() => setShowActivityForm(!showActivityForm)}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold border-2 border-dashed transition-colors"
                style={{
                  borderColor: showActivityForm ? '#d55006' : '#e5e7eb',
                  color: showActivityForm ? '#d55006' : '#9ca3af',
                }}
              >
                <Plus size={15} />
                Registrar atividade
              </button>

              {showActivityForm && (
                <div className="rounded-xl p-4 border space-y-3" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Tipo de interação</label>
                      <select
                        className="form-input text-sm"
                        value={actType}
                        onChange={(e) => trocarTipoAtividade(e.target.value as TipoInteracao)}
                      >
                        {Object.entries(TIPO_INTERACAO_CONFIG).map(([k, v]) => (
                          <option key={k} value={k}>{v.icon} {v.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">
                        {!pedePeriodo ? 'Data e hora' : variosDias ? 'Início (data e hora)' : 'Data'}
                      </label>
                      {pedePeriodo && !variosDias ? (
                        <input
                          type="date"
                          className="form-input text-sm"
                          value={diaDeDatetimeLocal(actData)}
                          onChange={(e) => trocarDiaDoCompromisso(e.target.value)}
                        />
                      ) : (
                        <input
                          type="datetime-local"
                          className="form-input text-sm"
                          value={actData}
                          onChange={(e) => {
                            setActData(e.target.value);
                            // No evento, término antes do novo início é empurrado pra frente.
                            if (variosDias && (!actDataFim || actDataFim <= e.target.value)) {
                              setActDataFim(somarHorasDatetimeLocal(e.target.value, 1));
                            }
                          }}
                        />
                      )}
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Quem realizou</label>
                      <select
                        className="form-input text-sm"
                        value={actResponsavelId}
                        onChange={(e) => setActResponsavelId(e.target.value)}
                      >
                        {users
                          .filter((u) => u.ativo)
                          .slice()
                          .sort((a, b) => a.nome.localeCompare(b.nome))
                          .map((u) => (
                            <option key={u.id} value={u.id}>{u.nome}</option>
                          ))}
                      </select>
                      <p className="text-[11px] text-gray-400 mt-1">A atividade conta no placar de metas de quem for escolhido aqui.</p>
                    </div>
                  </div>
                  {pedePeriodo && (
                    <div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {variosDias ? (
                          <div className="sm:col-span-2">
                            <label className="text-xs font-semibold text-gray-500 block mb-1">Término (data e hora)</label>
                            <input
                              type="datetime-local"
                              className="form-input text-sm"
                              min={actData || undefined}
                              value={actDataFim}
                              onChange={(e) => setActDataFim(e.target.value)}
                            />
                            <p className="text-[11px] text-gray-400 mt-1">
                              O evento pode durar vários dias — escolha o dia e a hora em que ele termina.
                            </p>
                          </div>
                        ) : (
                          <>
                            <div>
                              <label className="text-xs font-semibold text-gray-500 block mb-1">Hora de início</label>
                              <input
                                type="time"
                                className="form-input text-sm"
                                value={horaDeDatetimeLocal(actData)}
                                onChange={(e) => trocarHoraInicio(e.target.value)}
                              />
                            </div>
                            <div>
                              <label className="text-xs font-semibold text-gray-500 block mb-1">Hora de término</label>
                              <input
                                type="time"
                                className="form-input text-sm"
                                value={horaDeDatetimeLocal(actDataFim)}
                                onChange={(e) => setActDataFim(juntarDiaEHora(diaDeDatetimeLocal(actData), e.target.value))}
                              />
                            </div>
                          </>
                        )}
                      </div>
                      {periodoInvalido && (
                        <p className="text-[11px] mt-1 font-semibold" style={{ color: '#b91c1c' }}>
                          Informe um término depois do início.
                        </p>
                      )}
                    </div>
                  )}
                  {(PEDE_MODALIDADE.has(actType) || PEDE_EMPREENDIMENTO.has(actType)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {PEDE_MODALIDADE.has(actType) && (
                        <div>
                          <label className="text-xs font-semibold text-gray-500 block mb-1">
                            Como aconteceu
                          </label>
                          <select
                            className="form-input text-sm"
                            value={actModalidade}
                            onChange={(e) => setActModalidade(e.target.value as ModalidadeAtividade | '')}
                          >
                            <option value="">Não informar</option>
                            {(Object.entries(MODALIDADE_LABEL) as [ModalidadeAtividade, string][]).map(([k, v]) => (
                              <option key={k} value={k}>{v}</option>
                            ))}
                          </select>
                          <p className="text-[11px] text-gray-400 mt-1">Separa presencial de vídeo chamada no placar de metas.</p>
                        </div>
                      )}
                      {PEDE_EMPREENDIMENTO.has(actType) && (
                        <div>
                          <label className="text-xs font-semibold text-gray-500 block mb-1">Empreendimento</label>
                          <select
                            className="form-input text-sm"
                            value={actEmpreendimento}
                            onChange={(e) => setActEmpreendimento(e.target.value)}
                          >
                            <option value="">Não informar</option>
                            {empreendimentos.map((e) => (
                              <option key={e.id} value={e.nome}>{e.nome}</option>
                            ))}
                          </select>
                          <p className="text-[11px] text-gray-400 mt-1">Quebra a especulação por empreendimento no placar.</p>
                        </div>
                      )}
                    </div>
                  )}
                  {/* Atendimento qualificado do SÕMMAR. Só aparece se o corretor aderiu ao
                      programa: marcar isso num corretor que não é participante não gera cupom
                      nenhum, e oferecer a caixa sugeriria que gera. */}
                  {PEDE_QUALIFICADO.has(actType) && corretor.sommarAdesaoEm && (
                    <label
                      className="flex items-start gap-2 rounded-xl p-3 cursor-pointer"
                      style={{ backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe' }}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={actQualificado}
                        onChange={(e) => setActQualificado(e.target.checked)}
                      />
                      <span className="text-xs" style={{ color: '#5b21b6' }}>
                        <strong>Atendimento qualificado (SÕMMAR Elite)</strong>
                        <span className="block mt-0.5" style={{ color: '#6d28d9' }}>
                          Marque quando o atendimento tiver os dados mínimos do cliente e ficar
                          registrado no histórico. A partir de 2 atendimentos no período, cada
                          um vale um cupom de sorteio.
                        </span>
                      </span>
                    </label>
                  )}
                  {/* Treinamento AGENDADO: as caixas do perfil não cabem aqui, porque os dados
                      vêm do encontro. Em vez de sumir sem explicação, o aviso diz onde elas
                      vão aparecer — do contrário a pessoa acharia que o campo se perdeu. */}
                  {actType === 'treinamento' && !perfilNoFormulario && (
                    <div
                      className="rounded-xl p-3 text-xs"
                      style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af' }}
                    >
                      <strong>O perfil do parceiro você preenche depois do treinamento.</strong>
                      <span className="block mt-1" style={{ color: '#1d4ed8' }}>
                        Os cinco critérios (cliente de carteira, ticket, região…) são o que você
                        descobre no encontro. A partir do horário marcado, eles aparecem aqui no
                        histórico desta atividade, prontos para marcar — e é o que conta no
                        indicador de Treinamentos Qualificados do bimestre.
                      </span>
                    </div>
                  )}
                  {/* Perfil do parceiro treinado. Alimenta o indicador "Treinamentos
                      Qualificados" do SDR, que conta o treinamento quando os cinco critérios
                      estão marcados — por isso o contador diz quantos faltam em vez de deixar
                      a pessoa descobrir só na apuração do bimestre. */}
                  {perfilNoFormulario && (
                    <div className="rounded-xl p-3" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <label className="text-xs font-semibold" style={{ color: '#92400e' }}>
                          Perfil do parceiro
                        </label>
                        <span className="text-[11px] font-bold" style={{ color: actForaDoFit ? '#6b7280' : actCriterios.length === CRITERIOS_TREINAMENTO.length ? '#166534' : '#92400e' }}>
                          {actForaDoFit
                            ? 'Fora do fit'
                            : actCriterios.length === CRITERIOS_TREINAMENTO.length
                              ? 'Conta como qualificado'
                              : `${actCriterios.length} de ${CRITERIOS_TREINAMENTO.length}`}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {CRITERIOS_TREINAMENTO.map((c) => (
                          <label key={c.campo} className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={actCriterios.includes(c.campo)}
                              // Marcar um critério derruba o fora do fit: dizer que o parceiro
                              // vende o ticket e que nada se aplica a ele é a mesma linha
                              // afirmando duas coisas opostas — o servidor recusa o corpo.
                              onChange={(e) => {
                                if (e.target.checked) setActForaDoFit(false);
                                setActCriterios((atual) =>
                                  e.target.checked ? [...atual, c.campo] : atual.filter((x) => x !== c.campo)
                                );
                              }}
                            />
                            {c.label}
                          </label>
                        ))}
                      </div>
                      {/* A sexta caixa, que não é critério: "avaliei e não é nada disso". Fica
                          separada das cinco, com um traço no meio, porque marcá-la não soma
                          nada no indicador — ela só diz que o perfil deixou de estar em branco. */}
                      <label
                        className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer mt-2 pt-2"
                        style={{ borderTop: '1px dashed #fcd34d' }}
                      >
                        <input
                          type="checkbox"
                          checked={actForaDoFit}
                          onChange={(e) => {
                            setActForaDoFit(e.target.checked);
                            if (e.target.checked) setActCriterios([]);
                          }}
                        />
                        {LABEL_FORA_DO_FIT}
                      </label>
                      <div className="mt-3">
                        <label className="text-xs font-semibold block mb-1" style={{ color: '#92400e' }}>
                          Observação <span className="font-normal" style={{ color: '#a16207' }}>(opcional)</span>
                        </label>
                        <textarea
                          value={actObservacaoPerfil}
                          onChange={(e) => setActObservacaoPerfil(e.target.value)}
                          maxLength={LIMITE_OBSERVACAO_PERFIL}
                          rows={3}
                          placeholder="O que as caixas não contam: ressalvas, combinados, próximos passos…"
                          className="w-full rounded-lg px-2 py-1.5 text-xs text-gray-700 resize-y"
                          style={{ border: '1px solid #fcd34d', backgroundColor: '#fffdf7' }}
                        />
                        <span className="block text-right text-[10px] mt-0.5" style={{ color: '#a16207' }}>
                          {actObservacaoPerfil.length}/{LIMITE_OBSERVACAO_PERFIL}
                        </span>
                      </div>
                      <p className="text-[11px] mt-2" style={{ color: '#a16207' }}>
                        O treinamento é registrado de qualquer forma. Os cinco critérios juntos
                        é que o tornam <strong>qualificado</strong> no indicador do bimestre — a
                        observação não pesa no indicador. <strong>Fora do fit</strong> também não
                        qualifica: ele serve para o perfil parar de aparecer como pendente.
                      </p>
                    </div>
                  )}
                  {actType === 'proposta' && (
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Proposta vinculada</label>
                      {corretor.propostas.length === 0 ? (
                        <p className="text-xs text-gray-400">Nenhuma proposta registrada para este corretor ainda.</p>
                      ) : (
                        <select
                          className="form-input text-sm"
                          value={actPropostaId}
                          onChange={(e) => setActPropostaId(e.target.value)}
                        >
                          <option value="">Nenhuma / não vincular</option>
                          {corretor.propostas.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.empreendimento} — {p.unidade} — {formatCurrency(p.valor)} ({{ pendente: 'Aguardando retorno', aceita: 'Aceita', recusada: 'Recusada' }[p.status]})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                  {/* Anexos — disponíveis em TODO tipo de atividade, inclusive numa nota. */}
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Arquivos e áudios</label>
                    {actAnexos.length > 0 && (
                      <div className="space-y-1 mb-2">
                        {actAnexos.map((url) => (
                          <div
                            key={url}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs"
                            style={{ borderColor: '#e5e7eb', backgroundColor: '#fff' }}
                          >
                            <Paperclip size={12} className="flex-shrink-0 text-gray-400" />
                            <span className="truncate flex-1 text-gray-600">{nomeDoAnexo(url)}</span>
                            <button
                              type="button"
                              onClick={() => setActAnexos((atuais) => atuais.filter((u) => u !== url))}
                              className="text-xs font-semibold text-gray-400 hover:text-red-600 transition-colors flex-shrink-0"
                            >
                              Remover
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <label
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors hover:bg-gray-50"
                      style={{ borderColor: '#e5e7eb', color: actUploading ? '#9ca3af' : '#6b7280' }}
                    >
                      {actUploading ? <Spinner size={12} /> : <Paperclip size={12} />}
                      {actUploading ? 'Enviando…' : 'Anexar arquivos ou áudios'}
                      <input
                        type="file"
                        multiple
                        accept={ACCEPT_ANEXO_ATIVIDADE}
                        className="hidden"
                        disabled={actUploading}
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          if (files.length > 0) handleUploadAnexosAtividade(files);
                          // Zera pra que escolher o MESMO arquivo de novo volte a disparar o evento.
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Pode escolher vários de uma vez, e misturar documentos, imagens e áudios. Até 4 MB por arquivo.
                    </p>
                    {actErroUpload && <p className="text-[11px] mt-1 font-semibold" style={{ color: '#b91c1c' }}>{actErroUpload}</p>}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-gray-500 block mb-1">Resumo *</label>
                    <textarea
                      className="form-input resize-none"
                      style={{ minHeight: 80 }}
                      placeholder="Descreva o que aconteceu nessa interação..."
                      value={actResumo}
                      onChange={(e) => setActResumo(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={handleSaveActivity}
                      disabled={savingActivity || periodoInvalido}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white disabled:opacity-70"
                      style={{ backgroundColor: '#d55006' }}
                    >
                      {savingActivity && <Spinner size={14} />}
                      {savingActivity ? 'Salvando…' : 'Salvar'}
                    </button>
                    <button
                      onClick={() => setShowActivityForm(false)}
                      disabled={savingActivity}
                      className="px-4 py-2 rounded-xl text-sm text-gray-500 hover:bg-gray-100 transition-colors disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {corretor.interacoes.length === 0 && !showActivityForm && (
                <EmptyState icon={<MessageSquare size={28} />} title="Nenhuma atividade registrada" description="Registre ligações, visitas, mensagens e notas para manter o histórico completo." />
              )}

              <div className="space-y-3">
                {corretor.interacoes.map((inter) => {
                  const config = TIPO_INTERACAO_CONFIG[inter.tipo];
                  const stageInfo = STAGES.find((s) => s.id === inter.etapa);
                  // Treinamento que foi marcado e não aconteceu. O registro fica — riscado e
                  // com o motivo — porque é dele que sai a taxa de churn de treinamentos.
                  const cancelado = Boolean(inter.canceladoEm);
                  const podeCancelar = PODE_CANCELAR.has(inter.tipo);
                  const revertendo = revertendoInteracaoId === inter.id;
                  // Perfil do parceiro: só no treinamento que JÁ COMEÇOU e não foi cancelado.
                  // No treinamento ainda por acontecer não há o que responder, e no cancelado
                  // não houve encontro — em nenhum dos dois o perfil existe para ser observado.
                  const pedePerfil =
                    inter.tipo === 'treinamento' && !cancelado && treinamentoJaComecou(inter.data);
                  const marcados = criteriosMarcados(inter as unknown as Record<string, unknown>);
                  const perfilCompleto = marcados.length === CRITERIOS_TREINAMENTO.length;
                  // Avaliado e nenhum critério se aplica. Não é "zero de cinco": é a resposta
                  // que faltava para o treinamento já avaliado parar de cobrar preenchimento.
                  const foraDoFit = inter.trnForaDoFit === true;
                  const perfilRespondido = perfilDoTreinamentoRespondido(
                    inter as unknown as Record<string, unknown>
                  );
                  const editandoPerfil = perfilInteracaoId === inter.id;
                  return (
                    <div
                      key={inter.id}
                      className="flex gap-3 p-3 rounded-xl"
                      style={cancelado
                        ? { backgroundColor: '#fff7f7', border: '1px solid #fecaca' }
                        : { backgroundColor: '#f8f9fa' }}
                    >
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 text-base"
                        style={{ backgroundColor: '#fff', opacity: cancelado ? 0.45 : 1 }}
                      >
                        {config.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="text-xs font-bold text-gray-700"
                            style={cancelado ? { textDecoration: 'line-through', color: '#9ca3af' } : undefined}
                          >
                            {config.label}
                          </span>
                          {cancelado && (
                            <span
                              className="text-xs px-1.5 py-0.5 rounded-md font-bold"
                              style={{ backgroundColor: '#fee2e2', color: '#b91c1c' }}
                            >
                              Cancelado
                            </span>
                          )}
                          {stageInfo && (
                            <span className="text-xs px-1.5 py-0.5 rounded-md font-medium" style={{ backgroundColor: stageInfo.corBg, color: stageInfo.cor }}>
                              E{stageInfo.id}
                            </span>
                          )}
                          <span className="text-xs text-gray-400 ml-auto">{formatRelativeTime(inter.data)}</span>
                        </div>
                        {/* Compromissos com duração mostram o período explícito: "há 2 dias"
                            não diz de que hora até que hora a visita ou o evento foi. */}
                        {formatPeriodoAtividade(inter.data, inter.dataFim) && (
                          <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                            <Clock size={11} />
                            {formatPeriodoAtividade(inter.data, inter.dataFim)}
                          </p>
                        )}
                        <p className="text-sm text-gray-700 mt-0.5 leading-relaxed">{inter.resumo}</p>
                        {/* Áudio toca ali mesmo; o resto vira link de download. Abrir o
                            histórico pra ouvir a ligação não deveria exigir baixar o arquivo. */}
                        {(inter.anexosUrls ?? []).length > 0 && (
                          <div className="mt-2 space-y-1.5">
                            {(inter.anexosUrls ?? []).map((url) =>
                              anexoEhAudio(url) ? (
                                <audio key={url} controls preload="none" src={url} className="w-full max-w-sm h-9" />
                              ) : (
                                <a
                                  key={url}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-xs font-semibold hover:underline"
                                  style={{ color: '#d55006' }}
                                >
                                  <Paperclip size={11} className="flex-shrink-0" />
                                  <span className="truncate">{nomeDoAnexo(url)}</span>
                                </a>
                              )
                            )}
                          </div>
                        )}
                        {inter.propostaId && (() => {
                          const proposta = corretor.propostas.find((p) => p.id === inter.propostaId);
                          return proposta ? (
                            <button
                              onClick={() => setTab('propostas')}
                              className="flex items-center gap-1 mt-1 text-xs font-semibold hover:underline"
                              style={{ color: '#d55006' }}
                            >
                              <Link size={11} />
                              {proposta.empreendimento} — {proposta.unidade} — {formatCurrency(proposta.valor)}
                            </button>
                          ) : null;
                        })()}
                        {cancelado && (
                          <div
                            className="mt-2 px-2.5 py-2 rounded-lg text-xs"
                            style={{ backgroundColor: '#fee2e2', color: '#991b1b' }}
                          >
                            <span className="font-bold">Motivo do cancelamento: </span>
                            {inter.motivoCancelamento || 'não informado'}
                            <span className="block text-[11px] mt-0.5" style={{ color: '#b91c1c' }}>
                              Cancelado {formatRelativeTime(inter.canceladoEm!)} · não conta no placar de metas
                            </span>
                          </div>
                        )}
                        {/* Perfil do parceiro, preenchido DEPOIS do treinamento.
                            É aqui que o indicador "Treinamentos Qualificados" do bimestre se
                            completa: no agendamento as caixas não aparecem, porque os cinco
                            critérios são justamente o que a pessoa descobre no encontro. */}
                        {pedePerfil && (
                          <div
                            className="mt-2 px-2.5 py-2 rounded-lg text-xs"
                            style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a' }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold" style={{ color: '#92400e' }}>
                                Perfil do parceiro
                              </span>
                              <span
                                className="font-bold flex-shrink-0"
                                style={{ color: foraDoFit ? '#6b7280' : perfilCompleto ? '#166534' : '#92400e' }}
                              >
                                {foraDoFit
                                  ? 'Fora do fit'
                                  : perfilCompleto
                                    ? 'Conta como qualificado'
                                    : `${marcados.length} de ${CRITERIOS_TREINAMENTO.length}`}
                              </span>
                            </div>

                            {editandoPerfil ? (
                              <>
                                <div className="space-y-1.5 mt-2">
                                  {CRITERIOS_TREINAMENTO.map((c) => (
                                    <label
                                      key={c.campo}
                                      className="flex items-center gap-2 text-gray-700 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={perfilCriterios.includes(c.campo)}
                                        // Marcar um critério derruba o fora do fit — ver a
                                        // mesma regra no formulário de registro, acima.
                                        onChange={(e) => {
                                          if (e.target.checked) setPerfilForaDoFit(false);
                                          setPerfilCriterios((atual) =>
                                            e.target.checked
                                              ? [...atual, c.campo]
                                              : atual.filter((x) => x !== c.campo)
                                          );
                                        }}
                                      />
                                      {c.label}
                                    </label>
                                  ))}
                                </div>
                                <label
                                  className="flex items-center gap-2 text-gray-700 cursor-pointer mt-2 pt-2"
                                  style={{ borderTop: '1px dashed #fcd34d' }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={perfilForaDoFit}
                                    onChange={(e) => {
                                      setPerfilForaDoFit(e.target.checked);
                                      if (e.target.checked) setPerfilCriterios([]);
                                    }}
                                  />
                                  {LABEL_FORA_DO_FIT}
                                </label>
                                <div className="mt-2.5">
                                  <label className="block font-semibold mb-1" style={{ color: '#92400e' }}>
                                    Observação{' '}
                                    <span className="font-normal" style={{ color: '#a16207' }}>(opcional)</span>
                                  </label>
                                  <textarea
                                    value={perfilObservacao}
                                    onChange={(e) => setPerfilObservacao(e.target.value)}
                                    maxLength={LIMITE_OBSERVACAO_PERFIL}
                                    rows={3}
                                    placeholder="O que as caixas não contam: ressalvas, combinados, próximos passos…"
                                    className="w-full rounded-lg px-2 py-1.5 text-xs text-gray-700 resize-y"
                                    style={{ border: '1px solid #fcd34d', backgroundColor: '#fffdf7' }}
                                  />
                                  <span className="block text-right text-[10px] mt-0.5" style={{ color: '#a16207' }}>
                                    {perfilObservacao.length}/{LIMITE_OBSERVACAO_PERFIL}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 mt-2.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSalvarPerfilTreinamento(inter.id)}
                                    disabled={salvandoPerfil}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                                    style={{ backgroundColor: '#d55006' }}
                                  >
                                    {salvandoPerfil && <Spinner size={11} />}
                                    {salvandoPerfil ? 'Salvando…' : 'Salvar perfil'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPerfilInteracaoId(null)}
                                    disabled={salvandoPerfil}
                                    className="px-2 py-1.5 rounded-lg text-gray-500 hover:bg-amber-100 transition-colors disabled:opacity-50"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </>
                            ) : (
                              <>
                                {foraDoFit ? (
                                  <p className="mt-1" style={{ color: '#4b5563' }}>
                                    <strong>Fora do fit.</strong> O perfil foi avaliado e nenhum
                                    dos cinco critérios se aplica a este parceiro.
                                  </p>
                                ) : !perfilRespondido ? (
                                  <p className="mt-1" style={{ color: '#a16207' }}>
                                    Ainda não preenchido. Agora que o treinamento aconteceu, marque
                                    o que você viu do parceiro — ou <strong>fora do fit</strong>, se
                                    nenhum dos critérios se aplicar.
                                  </p>
                                ) : (
                                  <ul className="mt-1.5 space-y-0.5">
                                    {CRITERIOS_TREINAMENTO.map((c) => {
                                      const temCriterio = marcados.includes(c.campo);
                                      return (
                                        <li
                                          key={c.campo}
                                          className="flex items-center gap-1.5"
                                          style={{ color: temCriterio ? '#166534' : '#9ca3af' }}
                                        >
                                          {temCriterio ? (
                                            <CheckCircle2 size={11} className="flex-shrink-0" />
                                          ) : (
                                            <Circle size={11} className="flex-shrink-0" />
                                          )}
                                          {c.label}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )}
                                {inter.trnObservacao && (
                                  <p
                                    className="mt-2 whitespace-pre-wrap break-words"
                                    style={{ color: '#78350f' }}
                                  >
                                    <span className="font-semibold">Observação: </span>
                                    {inter.trnObservacao}
                                  </p>
                                )}
                                {!atividadeBloqueada && (
                                  <button
                                    type="button"
                                    onClick={() => abrirPerfilTreinamento(inter)}
                                    className="mt-2 font-semibold hover:underline"
                                    style={{ color: '#b45309' }}
                                  >
                                    {perfilRespondido
                                      ? 'Editar perfil do parceiro'
                                      : 'Preencher perfil do parceiro'}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                        <p className="text-xs text-gray-400 mt-0.5">por {inter.responsavel}</p>
                        {/* Treinamento marcado que não aconteceu: registrar o motivo aqui é o
                            que alimenta a taxa de churn. Sem isto só restava apagar a
                            atividade — e aí o treinamento perdido some da conta. */}
                        {podeCancelar && !atividadeBloqueada && (
                          <div className="flex items-center gap-3 mt-1.5">
                            {cancelado ? (
                              <>
                                <button
                                  onClick={() => setCancelandoInteracaoId(inter.id)}
                                  className="text-xs font-semibold text-gray-500 hover:underline"
                                >
                                  Editar motivo
                                </button>
                                <button
                                  onClick={() => handleReverterCancelamento(inter.id)}
                                  disabled={revertendo}
                                  className="flex items-center gap-1 text-xs font-semibold hover:underline disabled:opacity-60"
                                  style={{ color: '#059669' }}
                                >
                                  {revertendo && <Spinner size={11} />}
                                  {revertendo ? 'Reativando…' : 'Reativar treinamento'}
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setCancelandoInteracaoId(inter.id)}
                                className="flex items-center gap-1 text-xs font-semibold hover:underline"
                                style={{ color: '#dc2626' }}
                              >
                                <XCircle size={11} />
                                Cancelar treinamento
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}

          {/* ─── PROPOSTAS TAB ─── */}
          {tab === 'propostas' && detailGate}
          {tab === 'propostas' && !detailGate && (
            <fieldset disabled={isReadOnly} className="border-0 m-0 min-w-0 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{corretor.propostas.length} proposta{corretor.propostas.length !== 1 ? 's' : ''}</p>
                <button
                  onClick={() => setShowPropostaForm(true)}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl text-white"
                  style={{ backgroundColor: '#d55006' }}
                >
                  <Plus size={13} />
                  Nova proposta
                </button>
              </div>

              {showPropostaForm && (
                <div className="rounded-xl p-4 border space-y-3" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
                  <h4 className="text-sm font-bold text-gray-800" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Registrar proposta</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Cliente final</label>
                      {/* Num card de NEGÓCIO o cliente é o próprio card — não há o que
                          escolher, e um seletor vazio dizendo "Nenhum cliente cadastrado"
                          sugeria que faltava cadastrar alguém. O vínculo é gravado no
                          servidor (ver clienteFinalImplicitoDoCard). */}
                      {isNegocio ? (
                        <div
                          className="flex items-center gap-2 rounded-lg px-3 py-2 border text-sm"
                          style={{ borderColor: '#e5e7eb', backgroundColor: '#fff' }}
                        >
                          <Users size={13} className="text-gray-400 flex-shrink-0" />
                          <span className="font-medium text-gray-800 truncate">
                            {nomeExibidoNoCard(corretor)}
                          </span>
                          <span className="text-xs text-gray-400 ml-auto whitespace-nowrap">
                            também aparece no corretor
                          </span>
                        </div>
                      ) : (
                        <select
                          className="form-input text-sm"
                          value={pClienteId}
                          disabled={corretor.clientesFinais.length === 0}
                          onChange={(e) => {
                            const cf = corretor.clientesFinais.find((c) => c.id === e.target.value);
                            setPClienteId(cf?.id ?? '');
                            setPClienteNome(cf?.nome ?? '');
                          }}
                        >
                          <option value="">
                            {corretor.clientesFinais.length === 0
                              ? 'Nenhum cliente cadastrado na aba Clientes'
                              : 'Selecionar cliente...'}
                          </option>
                          {corretor.clientesFinais.map((cf) => (
                            <option key={cf.id} value={cf.id}>
                              {cf.nome}{cf.telefone ? ` — ${cf.telefone}` : ''}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Empreendimento *</label>
                      <select
                        className="form-input text-sm"
                        value={pEmpId}
                        onChange={(e) => {
                          const emp = empreendimentos.find((x) => x.id === e.target.value);
                          setPEmpId(emp?.id ?? '');
                          setPEmp(emp?.nome ?? '');
                          setPUnidade('');
                          setPCondicoes('');
                        }}
                      >
                        <option value="">
                          {empreendimentos.length === 0 ? 'Nenhum empreendimento cadastrado' : 'Selecionar empreendimento...'}
                        </option>
                        {empreendimentos.map((emp) => (
                          <option key={emp.id} value={emp.id}>{emp.nome}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Unidade *</label>
                      <select
                        className="form-input text-sm"
                        value={pUnidade}
                        disabled={!pEmpId || pUnidadesLoading}
                        onChange={(e) => setPUnidade(e.target.value)}
                      >
                        <option value="">
                          {!pEmpId
                            ? 'Selecione o empreendimento primeiro'
                            : pUnidadesLoading
                              ? 'Carregando unidades...'
                              : pUnidadesSelecionaveis.length === 0
                                // Separa "não tem unidade nenhuma" de "todas já saíram": sem isso
                                // o usuário não sabe se falta cadastrar ou se o estoque acabou.
                                ? pUnidades.length === 0
                                  ? 'Nenhuma unidade cadastrada'
                                  : 'Todas as unidades estão vendidas ou em contrato'
                                : 'Selecionar unidade...'}
                        </option>
                        {pUnidadesSelecionaveis.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.numero}{u.tipo ? ` — ${u.tipo}` : ''}{u.metragemPrivativa ? ` · ${u.metragemPrivativa} m²` : ''}
                            {/* Disponível é o caso normal e não precisa de rótulo; os outros sim,
                                pra ninguém propor uma unidade em negociação sem perceber. */}
                            {u.status !== 'disponivel' ? ` · ${STATUS_UNIDADE_CONFIG[u.status].label}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Valor *</label>
                      <input className="form-input text-sm" placeholder="R$ 0,00" value={pValor} onChange={(e) => setPValor(maskCurrencyBRLInput(e.target.value))} />
                    </div>
                    <div>
                      {/* Item 6.2 do SÕMMAR: permuta sai do VGV que pontua, com teto de 30%.
                          Opcional porque a proposta inteira em moeda corrente é o caso normal —
                          exigir o campo faria travar o cadastro por algo que quase nunca se
                          aplica. Em branco vale zero. */}
                      <label className="text-xs font-semibold text-gray-500 block mb-1">
                        Valor em permuta
                      </label>
                      <input
                        className="form-input text-sm"
                        placeholder="R$ 0,00"
                        value={pPermuta}
                        onChange={(e) => setPPermuta(maskCurrencyBRLInput(e.target.value))}
                      />
                      {/* Passar do teto não impede salvar — muda o que pontua. O aviso aparece
                          ANTES de salvar, e não depois, porque descobrir isso na conferência do
                          fechamento é o pior momento possível. */}
                      {permutaAcimaDoTeto ? (
                        <div
                          className="mt-1.5 p-2 rounded-lg border text-[11px] leading-snug"
                          style={{ backgroundColor: '#fffbeb', borderColor: '#fcd34d', color: '#92400e' }}
                        >
                          <p className="font-bold">
                            Permuta de {percentualDaPermuta.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% — acima do teto de 30%
                          </p>
                          <p className="mt-0.5">
                            Dá para salvar normalmente. No SÕMMAR, <strong>a proposta pontua</strong> sobre
                            a parte em moeda corrente; a <strong>venda não pontuará</strong> se este negócio
                            fechar (item 6.2).
                          </p>
                        </div>
                      ) : (
                        <p className="text-[11px] text-gray-400 mt-1">
                          A permuta não pontua no SÕMMAR. Acima de 30%, a venda também deixa de pontuar.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Condições de pagamento</label>
                      <Combobox
                        className="form-input text-sm"
                        placeholder={pEmpId ? 'Buscar ou digitar condição...' : 'Selecione o empreendimento primeiro'}
                        value={pCondicoes}
                        onChange={setPCondicoes}
                        options={pCondicoesOptions.map((c) => ({ id: c, label: c }))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-gray-500 block mb-1">Arquivos da proposta</label>
                      {pAnexos.length > 0 && (
                        <div className="space-y-1.5 mb-2">
                          {pAnexos.map((a) => (
                            <div key={a.arquivo} className="flex items-center gap-2 text-sm px-3 py-2 rounded-lg border" style={{ borderColor: '#e5e7eb' }}>
                              <Paperclip size={13} className="flex-shrink-0 text-gray-400" />
                              <span className="truncate flex-1">{a.nome}</span>
                              <button
                                type="button"
                                onClick={() => setPAnexos((atuais) => atuais.filter((x) => x.arquivo !== a.arquivo))}
                                className="text-gray-400 hover:text-red-500 flex-shrink-0"
                                title="Tirar da proposta"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <label
                        className="flex items-center gap-2 text-sm px-3 py-2 rounded-lg border cursor-pointer hover:bg-gray-100 transition-colors"
                        style={{ borderColor: '#e5e7eb', color: pUploading ? '#9ca3af' : '#6b7280' }}
                      >
                        {pUploading ? <Spinner size={13} /> : <Paperclip size={13} className="flex-shrink-0" />}
                        {pUploading
                          ? 'Enviando…'
                          : pAnexos.length > 0
                            ? 'Anexar mais arquivos'
                            : 'Anexar arquivos (PDF, Word, Excel ou imagem)'}
                        <input
                          type="file"
                          multiple
                          className="hidden"
                          disabled={pUploading}
                          accept=".pdf,.doc,.docx,.xls,.xlsx,image/jpeg,image/png"
                          onChange={(e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length > 0) handleUploadAnexosProposta(files);
                            // Zera pra que escolher o MESMO arquivo de novo volte a disparar o evento.
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <p className="text-[11px] text-gray-400 mt-1">
                        Pode escolher vários de uma vez. Até 4 MB por arquivo.
                      </p>
                      {pErroUpload && <p className="text-[11px] mt-1 font-semibold" style={{ color: '#b91c1c' }}>{pErroUpload}</p>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleSaveProposta} disabled={pSubmitting} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold text-white disabled:opacity-70" style={{ backgroundColor: '#d55006' }}>
                      {pSubmitting && <Spinner size={14} />}
                      {pSubmitting ? 'Salvando…' : 'Salvar'}
                    </button>
                    <button onClick={() => setShowPropostaForm(false)} disabled={pSubmitting} className="px-4 py-2 rounded-xl text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-50">Cancelar</button>
                  </div>
                </div>
              )}

              {corretor.propostas.length === 0 && !showPropostaForm && (
                <EmptyState icon={<Banknote size={28} />} title="Sem propostas" description="Registre as propostas formais apresentadas ao corretor e ao cliente." />
              )}

              {corretor.propostas.map((p) => {
                const statusMap = {
                  pendente: { icon: <Clock size={13} />, bg: '#fef9c3', text: '#854d0e', label: 'Aguardando retorno' },
                  aceita: { icon: <CheckCircle2 size={13} />, bg: '#dcfce7', text: '#166534', label: 'Aceita' },
                  recusada: { icon: <XCircle size={13} />, bg: '#fee2e2', text: '#b91c1c', label: 'Recusada' },
                };
                const st = statusMap[p.status];
                return (
                  <div key={p.id} className="rounded-xl p-4 border" style={{ borderColor: '#e5e7eb' }}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        {p.clienteFinalNome && (
                          <div className="flex items-center gap-1.5 mb-2">
                            <Users size={11} className="text-gray-400" />
                            <span className="text-xs text-gray-500">{p.clienteFinalNome}</span>
                          </div>
                        )}
                        {/* A MESMA proposta aparece no card do corretor e no do cliente final
                            — é uma linha só, vista dos dois lados. Sem dizer de onde ela veio,
                            quem abre o segundo card acha que a proposta foi duplicada. */}
                        {p.corretorId && p.corretorId !== corretor.id && (
                          <div className="flex items-center gap-1.5 mb-2">
                            <Link size={11} style={{ color: '#6b7280' }} />
                            <span className="text-xs text-gray-500">
                              {isNegocio ? 'Registrada no card do corretor' : 'Registrada no card do cliente'}
                            </span>
                          </div>
                        )}
                        <p className="font-bold text-sm text-gray-900" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                          {p.empreendimento} — {p.unidade}
                        </p>
                        <p className="text-xl font-bold mt-1" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif', color: '#d55006' }}>
                          {formatCurrency(p.valor)}
                        </p>
                        {p.condicoes && <p className="text-xs text-gray-500 mt-1">{p.condicoes}</p>}
                        <p className="text-xs text-gray-400 mt-1">{formatRelativeTime(p.data)}</p>
                        {/* O porquê da recusa fica junto da proposta, e não só no log: quem
                            registrou abre este card para saber o que fazer a seguir, e é aqui
                            que ele procura. `whitespace-pre-line` preserva as quebras que a
                            Diretoria digitou ao listar mais de um motivo. */}
                        {p.status === 'recusada' && p.motivoRecusa && (
                          <div className="mt-2 rounded-lg px-3 py-2" style={{ backgroundColor: '#fef2f2' }}>
                            <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#b91c1c' }}>
                              Motivo da recusa
                            </p>
                            <p className="text-xs mt-0.5 whitespace-pre-line" style={{ color: '#7f1d1d' }}>
                              {p.motivoRecusa}
                            </p>
                          </div>
                        )}
                        {/* Um anexo por linha: o nome do arquivo é longo e, lado a lado, viravam
                            um emaranhado em que não dava para saber onde um termina. */}
                        <div className="mt-1.5 space-y-1">
                          {(p.anexos ?? []).map((a, i) => (
                            <div key={a.arquivo} className="flex items-center gap-1.5">
                              <button
                                onClick={() => downloadPropostaAnexo(corretor.id, p.id, i, a.nome).catch((err) => alertError(err, 'Não foi possível baixar o anexo.'))}
                                className="flex items-center gap-1 text-xs hover:underline min-w-0"
                                style={{ color: '#d55006' }}
                              >
                                <Download size={11} className="flex-shrink-0" />
                                <span className="truncate">{a.nome}</span>
                              </button>
                              {/* Só a Diretoria remove, como nas demais exclusões do módulo:
                                  anexo de proposta é documento de negociação formal. */}
                              {canDelete && (
                                removendoAnexo === a.arquivo ? (
                                  <Spinner size={11} />
                                ) : (
                                  <button
                                    onClick={() => handleRemoverAnexo(p.id, a)}
                                    disabled={removendoAnexo !== null}
                                    className="text-gray-300 hover:text-red-500 transition-colors flex-shrink-0 disabled:opacity-40"
                                    title="Remover anexo"
                                  >
                                    <X size={11} />
                                  </button>
                                )
                              )}
                            </div>
                          ))}
                          {!isReadOnly && (
                            <label
                              className="inline-flex items-center gap-1 text-xs cursor-pointer text-gray-400 hover:text-gray-600 transition-colors"
                              title="Anexar mais arquivos a esta proposta"
                            >
                              {anexandoPropostaId === p.id ? <Spinner size={11} /> : <Paperclip size={11} />}
                              {anexandoPropostaId === p.id ? 'Enviando…' : 'Anexar arquivos'}
                              <input
                                type="file"
                                multiple
                                className="hidden"
                                disabled={anexandoPropostaId !== null}
                                accept=".pdf,.doc,.docx,.xls,.xlsx,image/jpeg,image/png"
                                onChange={(e) => {
                                  const files = Array.from(e.target.files ?? []);
                                  if (files.length > 0) handleAnexarEmProposta(p.id, files);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2 flex-shrink-0">
                        <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold" style={{ backgroundColor: st.bg, color: st.text }}>
                          {st.icon} {st.label}
                        </span>
                        {p.status === 'pendente' && podeDecidirProposta && (
                          <div className="flex gap-1">
                            <button onClick={() => handleUpdateProposta(p.id, 'aceita')} disabled={propostaBusyId !== null} className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-xs rounded-lg font-bold text-white disabled:opacity-60" style={{ backgroundColor: '#059669' }}>
                              {propostaBusyId === p.id && <Spinner size={11} />}Aceitar
                            </button>
                            {/* Abre o diálogo em vez de recusar direto: a recusa agora carrega
                                a justificativa, e ela é obrigatória. */}
                            <button onClick={() => { setMotivoRecusa(''); setRecusandoPropostaId(p.id); }} disabled={propostaBusyId !== null} className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-xs rounded-lg font-bold text-white disabled:opacity-60" style={{ backgroundColor: '#dc2626' }}>
                              Recusar
                            </button>
                          </div>
                        )}
                        {/* Quem não decide vê POR QUE não há botão. Esconder calado faria quem
                            registrou a proposta achar que a tela quebrou — e a Diretoria já
                            foi avisada no sino e por e-mail, então não há nada a cobrar aqui. */}
                        {p.status === 'pendente' && !podeDecidirProposta && (
                          <p className="text-[11px] text-gray-400 text-right max-w-[150px] leading-snug">
                            O aceite é da Diretoria, que já foi avisada.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </fieldset>
          )}

          {/* ─── CADÊNCIA TAB ─── */}
          {tab === 'cadencia' && detailGate}
          {tab === 'cadencia' && !detailGate && (
            <div className="p-5 space-y-4">
              {(() => {
                const cadenceRole =
                  // As DUAS distribuições (5 e 6) são do SDR; 7 é o Acompanhamento GR.
                  corretor.etapa <= 6 ? 'SDR' as const :
                  corretor.etapa === 7 ? 'GR' as const :
                  // Clientes Perdidos fica no meio da faixa do GV, mas não tem cadência:
                  // seria uma régua de ligações e propostas para um negócio que não existe.
                  corretor.etapa === ETAPA_CLIENTES_PERDIDOS ? null :
                  corretor.etapa <= ETAPA_FECHAMENTO ? 'GV' as const :
                  null;

                if (!cadenceRole) {
                  const nomeDaEtapa = STAGES.find((s) => s.id === corretor.etapa)?.nome ?? 'Esta etapa';
                  return (
                    <div className="py-12 text-center text-gray-400">
                      <CalendarClock size={32} className="mx-auto mb-3 opacity-30" />
                      <p className="text-sm font-medium">Sem cadência padrão</p>
                      <p className="text-xs mt-1">{nomeDaEtapa} segue acompanhamento personalizado.</p>
                    </div>
                  );
                }

                const items = CADENCIAS[cadenceRole];
                const stageEnteredAt = corretor.etapaTimestamps?.[corretor.etapa]
                  ? new Date(corretor.etapaTimestamps[corretor.etapa])
                  : new Date(corretor.dataEntrada);
                const now = new Date();
                const daysSinceEntry = differenceInDays(now, stageEnteredAt);
                const roleColors: Record<'SDR' | 'GR' | 'GV', string> = { SDR: '#8b5cf6', GR: '#0d9488', GV: '#3b82f6' };
                const roleColor = roleColors[cadenceRole];

                return (
                  <>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold text-gray-700" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                          Cadência {cadenceRole}
                        </p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Dia {daysSinceEntry} nesta etapa · Entrou {stageEnteredAt.toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                      <span className="text-xs px-2.5 py-1 rounded-full font-bold text-white" style={{ backgroundColor: roleColor }}>
                        {cadenceRole}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {items.map((item, idx) => {
                        const hasInteraction = corretor.interacoes.some(
                          (i) => i.tipo === item.tipo && new Date(i.data) >= stageEnteredAt
                        );
                        const isLate = !hasInteraction && item.dia <= daysSinceEntry;
                        const status = hasInteraction ? 'done' : isLate ? 'late' : 'upcoming';
                        const tipoConfig = TIPO_INTERACAO_CONFIG[item.tipo];
                        const dueDate = new Date(stageEnteredAt.getTime() + item.dia * 86400000);

                        return (
                          <div
                            key={idx}
                            className="flex gap-3 p-3 rounded-xl border"
                            style={{
                              borderColor: status === 'done' ? '#6ee7b7' : status === 'late' ? '#fca5a5' : '#e5e7eb',
                              backgroundColor: status === 'done' ? '#f0fdf4' : status === 'late' ? '#fff1f2' : '#fafafa',
                            }}
                          >
                            <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#fff' }}>
                              {status === 'done' ? <CheckCheck size={14} color="#059669" /> :
                               status === 'late' ? <AlertCircle size={14} color="#dc2626" /> :
                               <Clock size={14} color="#9ca3af" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold" style={{ color: status === 'done' ? '#059669' : status === 'late' ? '#dc2626' : '#374151' }}>
                                  Dia {item.dia} — {item.label}
                                </span>
                                <span className="text-xs ml-auto" style={{ color: status === 'done' ? '#059669' : status === 'late' ? '#dc2626' : '#9ca3af' }}>
                                  {status === 'done' ? 'Realizado' : status === 'late' ? 'Atrasado' : dueDate.toLocaleDateString('pt-BR')}
                                </span>
                              </div>
                              <p className="text-xs text-gray-500 mt-0.5">{item.descricao}</p>
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-xs">{tipoConfig.icon}</span>
                                <span className="text-xs text-gray-400">{tipoConfig.label}</span>
                                <span className="text-xs px-1.5 py-0.5 rounded font-medium" style={{ backgroundColor: roleColor + '20', color: roleColor }}>
                                  {item.responsavel}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Novo cliente final — mesmo modal da tela de Clientes, já com este corretor como responsável */}
      {showClienteModal && (
        <NewClienteModal
          corretorId={corretor.id}
          onClose={() => setShowClienteModal(false)}
        />
      )}

      {showWhatsappModal && (
        <WhatsappSendModal
          alvo={{ corretorId: corretor.id }}
          nomeDestinatario={corretor.nomeCorretor}
          telefone={corretor.whatsappCorretor || corretor.telefoneCorretor}
          pais={corretor.paisTelefone}
          onClose={() => setShowWhatsappModal(false)}
          onSent={() => hydrateCorretorDetail(corretor.id).catch(() => undefined)}
        />
      )}

      {/* Cancelar um treinamento marcado (ou corrigir o motivo de um já cancelado) */}
      {cancelandoInteracaoId && (() => {
        const alvo = corretor.interacoes.find((i) => i.id === cancelandoInteracaoId);
        if (!alvo) return null;
        return (
          <CancelarTreinamentoModal
            corretorId={corretor.id}
            interacaoId={alvo.id}
            corretorNome={nomeExibidoNoCard(corretor)}
            quando={formatPeriodoAtividade(alvo.data, alvo.dataFim) ?? new Date(alvo.data).toLocaleString('pt-BR')}
            motivoAtual={alvo.canceladoEm ? alvo.motivoCancelamento : undefined}
            // O store já recarregou o corretor; aqui só fecha.
            onCancelado={() => undefined}
            onClose={() => setCancelandoInteracaoId(null)}
          />
        );
      })()}

      {/* Confirm modals */}
      {/* Diz PARA ONDE o card vai, e não só que ele "pode ser reativado". A frase anterior
          deixava a impressão de que o corretor sumia: quem arquivava não sabia onde
          procurá-lo depois, e o Pipeline — onde todo mundo procura — é justamente o único
          lugar em que o arquivado nunca aparece. */}
      {/* Fecha o painel junto: o card que ficou mudou (ganhou histórico, pode ter mudado de
          data de entrada) e o duplicado sumiu da lista. Reabrir mostra o estado novo. */}
      {showJuntar && (
        <JuntarCorretorModal
          corretor={corretor}
          onClose={() => setShowJuntar(false)}
          onJuntado={async (duplicadoId) => {
            await juntarCorretor(corretor.id, duplicadoId);
            showToast('Cards juntados. O duplicado foi arquivado.', 'success');
          }}
        />
      )}

      {showArchiveConfirm && (
        <ConfirmModal
          title="Arquivar corretor?"
          description="O corretor não é excluído: ele sai do Pipeline e continua em Corretores, no filtro de status “Arquivados”, com todo o histórico. De lá dá para reativar quando quiser."
          confirmLabel="Arquivar"
          confirmColor="#dc2626"
          onConfirm={handleArchive}
          onCancel={() => setShowArchiveConfirm(false)}
          loading={archiving}
        >
          <textarea
            className="form-input resize-none mt-3"
            style={{ minHeight: 80 }}
            placeholder="Motivo do arquivamento (obrigatório)..."
            value={archiveReason}
            onChange={(e) => setArchiveReason(e.target.value)}
          />
        </ConfirmModal>
      )}

      {recusandoPropostaId && (
        <ConfirmModal
          title="Recusar proposta?"
          description="Descreva o motivo. Quem registrou a proposta vai ler esta observação no card."
          confirmLabel="Recusar proposta"
          confirmColor="#dc2626"
          onConfirm={handleRecusarProposta}
          onCancel={() => { setRecusandoPropostaId(null); setMotivoRecusa(''); }}
          loading={propostaBusyId === recusandoPropostaId}
          confirmDisabled={!motivoRecusa.trim()}
        >
          <textarea
            className="form-input resize-none mt-3"
            style={{ minHeight: 80 }}
            maxLength={MAX_MOTIVO_RECUSA}
            autoFocus
            placeholder="Ex.: valor abaixo da tabela e sem contrapartida de prazo."
            value={motivoRecusa}
            onChange={(e) => setMotivoRecusa(e.target.value)}
          />
          <div className="flex items-center justify-between mt-1">
            <span className="text-[11px] text-gray-400">
              {motivoRecusa.trim() ? '' : 'Obrigatório'}
            </span>
            <span
              className="text-[11px]"
              style={{ color: motivoRecusa.length === MAX_MOTIVO_RECUSA ? '#b91c1c' : '#9ca3af' }}
            >
              {motivoRecusa.length}/{MAX_MOTIVO_RECUSA}
            </span>
          </div>
        </ConfirmModal>
      )}

      {showWonConfirm && (
        // O mesmo diálogo que o arrasto do card para a Pós-venda abre, para os dois caminhos
        // registrarem a venda do mesmo jeito — e já sugerindo o valor da proposta aceita.
        <MarcarGanhoModal
          corretorId={corretor.id}
          nome={nomeExibidoNoCard(corretor)}
          onClose={() => setShowWonConfirm(false)}
          onDone={() => setSelectedCorretor(null)}
        />
      )}
    </>
  );
}

// ── Sub-components ──

/**
 * Os dados do CLIENTE FINAL num card de negócio.
 *
 * O card de negócio nasce copiando nome, telefone, e-mail e CPF do corretor-pai (ver
 * POST /:id/negocios no backend) — é por isso que o painel mostrava os dados da Rakel sob o
 * título "Dados do Cliente" no card da Eduarda. Os dados de verdade vêm do registro de
 * ClienteFinal vinculado ao card.
 *
 * Somente leitura aqui de propósito: o cliente já tem um formulário próprio, com checagem de
 * duplicidade por CPF e troca de corretor responsável (ver NewClienteModal). Reconstruí-lo
 * aqui criaria um segundo caminho de edição para o mesmo registro, com outra validação.
 */
function DadosDoClienteFinal({
  cliente,
  corretorDeOrigem,
  podeEditar,
  carregando,
  erro,
  onTentarNovamente,
}: {
  cliente?: ClienteFinal;
  corretorDeOrigem: string;
  podeEditar: boolean;
  /** O detalhe do card ainda está sendo buscado — ainda não se sabe se há cliente vinculado. */
  carregando: boolean;
  /** A busca do detalhe falhou: o vínculo pode existir e não ter chegado. */
  erro: boolean;
  onTentarNovamente: () => void;
}) {
  const titulo = 'Dados do Cliente';
  const icone = <Users size={14} style={{ color: '#d55006' }} />;

  // Ordem proposital: carregando e erro vêm ANTES de `!cliente`. Ausência de dado não é
  // ausência de cadastro, e as duas situações se escrevem de formas opostas na tela.
  if (carregando) {
    return (
      <Section title={titulo} icon={icone}>
        <div className="flex items-center gap-2 py-2 text-sm text-gray-500" role="status" aria-live="polite">
          <Spinner size={14} />
          Carregando os dados do cliente…
        </div>
      </Section>
    );
  }

  if (erro) {
    return (
      <Section title={titulo} icon={icone}>
        <div className="rounded-xl border px-4 py-3" style={{ borderColor: '#fecaca', backgroundColor: '#fef2f2' }}>
          <p className="text-sm font-semibold text-red-700">
            Não foi possível carregar os dados do cliente.
          </p>
          <button
            type="button"
            onClick={onTentarNovamente}
            className="mt-2 px-3 py-1.5 rounded-lg text-xs font-bold text-white"
            style={{ backgroundColor: '#d55006' }}
          >
            Tentar novamente
          </button>
        </div>
      </Section>
    );
  }

  if (!cliente) {
    return (
      <Section title={titulo} icon={icone}>
        <p className="text-sm text-gray-500">
          Este card não tem um cadastro de cliente vinculado — é o caso dos clientes importados
          antes do vínculo existir. Os dados aparecem na tela <strong>Nossos clientes</strong>.
        </p>
      </Section>
    );
  }

  const linhas: { rotulo: string; valor: string; href?: string }[] = [
    { rotulo: 'Nome completo', valor: cliente.nome },
    {
      rotulo: 'Telefone',
      valor: maskTelefone(cliente.telefone, cliente.paisTelefone ?? 'BR'),
      href: `tel:+${paraFormatoInternacional(cliente.telefone, cliente.paisTelefone) ?? ''}`,
    },
    ...(cliente.email ? [{ rotulo: 'E-mail', valor: cliente.email, href: `mailto:${cliente.email}` }] : []),
    ...(cliente.cpf ? [{ rotulo: 'CPF', valor: maskCPF(cliente.cpf) }] : []),
    ...(cliente.dataNascimento
      ? [{ rotulo: 'Data de nascimento', valor: new Date(cliente.dataNascimento).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) }]
      : []),
    ...(cliente.cidade || cliente.uf
      ? [{ rotulo: 'Cidade / Estado', valor: [cliente.cidade, cliente.uf].filter(Boolean).join(' / ') }]
      : []),
    ...(cliente.interesse ? [{ rotulo: 'Interesse', valor: cliente.interesse }] : []),
    ...(cliente.empreendimentoInteresse
      ? [{ rotulo: 'Empreendimento de interesse', valor: cliente.empreendimentoInteresse }]
      : []),
    { rotulo: 'Veio pelo corretor', valor: corretorDeOrigem },
  ];

  return (
    <Section title="Dados do Cliente" icon={<Users size={14} style={{ color: '#d55006' }} />}>
      <div className="space-y-3">
        {linhas.map((l) => (
          <div key={l.rotulo}>
            <p className="text-xs text-gray-400 mb-1">{l.rotulo}</p>
            {l.href ? (
              <a
                href={l.href}
                className="text-sm font-medium hover:underline"
                style={{ color: '#d55006' }}
              >
                {l.valor}
              </a>
            ) : (
              <p className="text-sm font-medium text-gray-900">{l.valor}</p>
            )}
          </div>
        ))}
        {cliente.observacoes && (
          <div>
            <p className="text-xs text-gray-400 mb-1">Observações</p>
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{cliente.observacoes}</p>
          </div>
        )}
        {podeEditar && (
          <p className="text-[11px] text-gray-400 pt-1">
            Para alterar estes dados, abra o cliente em <strong>Nossos clientes</strong> ou na
            aba <strong>Clientes</strong> do card do corretor — é lá que fica o formulário, com
            a checagem de cliente duplicado.
          </p>
        )}
      </div>
    </Section>
  );
}

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400">{title}</h3>
      </div>
      <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: '#e6e3de', backgroundColor: '#fafafa' }}>
        {children}
      </div>
    </div>
  );
}

function EditField({
  label, value, onChange, placeholder, type = 'text', disabled,
}: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; disabled?: boolean }) {
  return (
    <div>
      <p className="text-xs text-gray-400 mb-1">{label}</p>
      <input
        type={type}
        className="w-full text-sm font-medium rounded-lg px-2.5 py-1.5 border transition-colors focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
        style={{ borderColor: '#e5e7eb', backgroundColor: '#fff' }}
        onFocus={(e) => (e.target.style.borderColor = '#d55006')}
        onBlur={(e) => (e.target.style.borderColor = '#e5e7eb')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
      />
    </div>
  );
}

function EditFieldLink({
  label, value, onChange, href, icon, placeholder, type = 'text', disabled,
}: { label: string; value: string; onChange: (v: string) => void; href: string; icon: React.ReactNode; placeholder?: string; type?: string; disabled?: boolean }) {
  return (
    <div>
      <p className="text-xs text-gray-400 mb-1">{label}</p>
      <div className="relative">
        <input
          type={type}
          className="w-full text-sm font-medium rounded-lg px-2.5 py-1.5 border transition-colors focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ borderColor: '#e5e7eb', backgroundColor: '#fff', paddingRight: value ? 30 : undefined }}
          onFocus={(e) => (e.target.style.borderColor = '#d55006')}
          onBlur={(e) => (e.target.style.borderColor = '#e5e7eb')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
        />
        {value && (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 flex-shrink-0"
            style={{ color: '#d55006' }}
          >
            {icon}
          </a>
        )}
      </div>
    </div>
  );
}

function TeamSelect({ role, color, value, options, onUpdate, description }: {
  role: string; color: string; value: string; options: string[];
  onUpdate: (v: string) => void; description: string;
}) {
  return (
    <div className="flex items-center gap-3 py-2.5 border-b last:border-0" style={{ borderColor: '#e6e3de' }}>
      <div className="w-8 h-8 rounded-xl flex items-center justify-center text-white text-xs font-bold flex-shrink-0" style={{ backgroundColor: color, fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
        {role.split(' ')[0][0]}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-gray-700">{role}</p>
        <p className="text-xs text-gray-400">{description}</p>
        <select
          className="mt-1 text-sm text-gray-800 bg-transparent border-none p-0 cursor-pointer w-full focus:outline-none font-medium"
          value={value || ''}
          onChange={(e) => onUpdate(e.target.value)}
          style={{ color: value ? color : '#9ca3af' }}
        >
          <option value="">— Não atribuído —</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
      {value && (
        <div className="w-7 h-7 rounded-full flex items-center justify-center text-white flex-shrink-0" style={{ backgroundColor: color, fontSize: '10px', fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
          {getInitials(value)}
        </div>
      )}
    </div>
  );
}

function EmptyState({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="py-12 flex flex-col items-center text-center">
      <div style={{ color: '#d1d5db' }}>{icon}</div>
      <p className="mt-3 text-sm font-semibold text-gray-500">{title}</p>
      <p className="text-xs text-gray-400 mt-1 max-w-52 leading-relaxed">{description}</p>
    </div>
  );
}


