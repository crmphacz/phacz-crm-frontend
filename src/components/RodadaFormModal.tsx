import { useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import {
  X, CalendarDays, ChevronRight, ChevronDown, ChevronUp, Plus, Trash2, Upload, Loader2, Paperclip,
  AlertTriangle, Building2, User, FileText,
} from 'lucide-react';
import { useStore } from '../store';
import { ApiError, mensagemDeErro } from '../api/client';
import { rodadasApi } from '../api/endpoints';
import { maskCurrencyBRLInput, parseCurrencyBRL, formatCurrencyBRL } from '../utils';
import { canWriteRodadas } from '../permissions';
import { ImobiliariaFormModal } from './ImobiliariaFormModal';
import { NewCorretorModal } from './NewCorretorModal';
import { lerRascunhoRodada, salvarRascunhoRodada, apagarRascunhoRodada } from '../lib/rascunhoRodada';
import { TIPOS_DE_ACAO_RODADA } from '../lib/tiposDeAcaoRodada';
import type {
  Rodada, CreateRodadaPayload, TipoAcaoRodada, VinculoRodadaTipo, RodadaVinculo, PerfilImobiliaria, HistoricoParceria, IntencaoPrincipal,
  PublicoEsperado, CarteiraPublico, MaterialComercial, EstruturaOperacao, CategoriaOrcamento,
  ResponsavelEntrega, StatusEntrega, ComoConvite, ProximoPasso, InvestimentoOuMoradia, PlanoB,
  PotencialRetorno, PrioridadeTrimestre, Recomendacao,
} from '../types';

// ── Opções de cada campo de seleção ──────────────────────────────────

// Vem de lib/tiposDeAcaoRodada: os rótulos eram copiados aqui e na listagem do calendário, e
// as duas cópias já tinham divergido.
const TIPO_ACAO_OPTIONS = TIPOS_DE_ACAO_RODADA;

const PERFIL_IMOBILIARIA_OPTIONS: { value: PerfilImobiliaria; label: string }[] = [
  { value: 'alto_padrao', label: 'Alto padrão' },
  { value: 'misto', label: 'Misto' },
  { value: 'investidor', label: 'Investidor' },
  { value: 'baixo_ticket', label: 'Baixo ticket' },
];

const HISTORICO_PARCERIA_OPTIONS: { value: HistoricoParceria; label: string }[] = [
  { value: 'ja_parceira', label: 'Já é parceira' },
  { value: 'nao_parceira', label: 'Não é parceira' },
];

const INTENCAO_PRINCIPAL_OPTIONS: { value: IntencaoPrincipal; label: string }[] = [
  { value: 'abrir_relacionamento', label: 'Abrir relacionamento/ativar parceria' },
  { value: 'reativar_base', label: 'Reativar base' },
  { value: 'engajar_corretores', label: 'Engajar corretores' },
  { value: 'gerar_visitas_propostas', label: 'Gerar visitas e propostas' },
  { value: 'conversao_vendas', label: 'Conversão em vendas' },
];

const PUBLICO_ESPERADO_OPTIONS: { value: PublicoEsperado; label: string }[] = [
  { value: 'corretores', label: 'Corretores' },
  { value: 'gerentes', label: 'Gerentes' },
  { value: 'donos', label: 'Donos' },
  { value: 'clientes_finais', label: 'Clientes finais' },
];

const CARTEIRA_PUBLICO_OPTIONS: { value: CarteiraPublico; label: string }[] = [
  { value: 'investidor', label: 'Investidor' },
  { value: 'moradia', label: 'Moradia' },
];

const MATERIAL_COMERCIAL_OPTIONS: { value: MaterialComercial; label: string }[] = [
  { value: 'apresentacao_ppt', label: 'Apresentação (PPT)' },
  { value: 'book_digital_pdf', label: 'Book digital/PDF' },
  { value: 'tabela_precos', label: 'Tabela de preços (atualizada)' },
  { value: 'plantas_imagens', label: 'Plantas/imagens' },
];

const ESTRUTURA_OPERACAO_OPTIONS: { value: EstruturaOperacao; label: string }[] = [
  { value: 'tv_projetor', label: 'TV/Projetor' },
  { value: 'som_microfone', label: 'Som/microfone' },
  { value: 'brindes', label: 'Brindes' },
];

const CATEGORIA_ORCAMENTO_OPTIONS: { value: CategoriaOrcamento; label: string }[] = [
  { value: 'deslocamento', label: 'Deslocamento e logística' },
  { value: 'hospedagem', label: 'Hospedagem da equipe' },
  { value: 'evento_estrutura', label: 'Evento/estrutura' },
  { value: 'impressos_materiais', label: 'Impressos/materiais extras' },
  { value: 'custos_internos', label: 'Custos internos' },
];

const RESPONSAVEL_ENTREGA_OPTIONS: { value: ResponsavelEntrega; label: string }[] = [
  { value: 'phacz', label: 'Phacz' },
  { value: 'corretor', label: 'Corretor' },
  { value: 'imobiliaria', label: 'Imobiliária' },
];

const STATUS_ENTREGA_OPTIONS: { value: StatusEntrega; label: string }[] = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'em_andamento', label: 'Em andamento' },
  { value: 'concluido', label: 'Concluído' },
];

const COMO_CONVITE_OPTIONS: { value: ComoConvite; label: string }[] = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'ligacao', label: 'Ligação' },
  { value: 'email', label: 'E-mail' },
  { value: 'presencial', label: 'Presencial' },
];

const PROXIMO_PASSO_OPTIONS: { value: ProximoPasso; label: string }[] = [
  { value: 'visita', label: 'Visita' },
  { value: 'reuniao', label: 'Reunião' },
  { value: 'proposta', label: 'Proposta' },
  { value: 'nutricao_conteudo', label: 'Nutrição de conteúdo' },
];

const INVESTIMENTO_OU_MORADIA_OPTIONS: { value: InvestimentoOuMoradia; label: string }[] = [
  { value: 'investimento', label: 'Investimento' },
  { value: 'moradia', label: 'Moradia' },
];

const PLANO_B_OPTIONS: { value: PlanoB; label: string }[] = [
  { value: 'reagendar', label: 'Reagendar' },
  { value: 'alterar_formato', label: 'Alterar formato' },
  { value: 'trocar_local', label: 'Trocar local' },
  { value: 'reduzir_escopo', label: 'Reduzir escopo' },
];

const POTENCIAL_RETORNO_OPTIONS: { value: PotencialRetorno; label: string }[] = [
  { value: 'alto', label: 'Alto' },
  { value: 'medio', label: 'Médio' },
  { value: 'baixo', label: 'Baixo' },
];

const PRIORIDADE_TRIMESTRE_OPTIONS: { value: PrioridadeTrimestre; label: string }[] = [
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'baixa', label: 'Baixa' },
];

const RECOMENDACAO_OPTIONS: { value: Recomendacao; label: string }[] = [
  { value: 'seguir', label: 'Seguir com a ação' },
  { value: 'seguir_com_ajustes', label: 'Seguir com ajustes' },
  { value: 'nao_seguir', label: 'Não seguir' },
];

const DEFAULT_ENTREGAS_ROWS = [
  { descricao: 'Quem irá apresentar a rodada?', responsavel: 'phacz' as ResponsavelEntrega, prazo: '', status: 'pendente' as StatusEntrega },
  { descricao: 'Quem estará no plantão?', responsavel: 'phacz' as ResponsavelEntrega, prazo: '', status: 'pendente' as StatusEntrega },
];

// ── Tipos de linha do formulário (com _key local para renderização em lista) ─

interface CorretorRow { _key: string; nome: string; creci: string; cargo: string; potencial: string; contato: string; observacoes: string; }
interface OrcamentoItemRow {
  _key: string; categoria: CategoriaOrcamento; descricao: string; valor: string; fornecedor: string; contato: string;
  cnpj: string; pago: boolean; periodoInicio: string; periodoFim: string; nomeReserva: string; numeroQuartos: string;
  anexosUrls: string[]; uploading: boolean;
}
interface EntregaRow { _key: string; descricao: string; responsavel: ResponsavelEntrega; prazo: string; status: StatusEntrega; }
interface ConvidadoRow { _key: string; nome: string; perfil: string; email: string; telefone: string; jaConheceLitoral: boolean; possuiOutrosImoveis: boolean; investimentoOuMoradia: InvestimentoOuMoradia | ''; }
interface VisitaRow { _key: string; clienteOuImobiliaria: string; horario: string; local: string; }
interface AgendaBlocoRow { _key: string; texto: string; }

interface FormState {
  dataSolicitacao: string;
  dataInicio: string;
  dataFim: string;
  /** "HH:MM", opcionais. Vazio = ninguém informou o horário. */
  horaInicio: string;
  horaFim: string;
  cidade: string;
  uf: string;
  tipoAcao: TipoAcaoRodada;
  tipoAcaoOutro: string;
  temperaturaRodada: '' | 'FRIA' | 'QUENTE';
  /** Todos os parceiros da rodada. O primeiro vira o vínculo principal ao salvar. */
  vinculos: RodadaVinculo[];
  /**
   * A ação não tem parceiro: é da PHACZ, sem imobiliária nem corretor específico — um café da
   * manhã com os corretores, um evento aberto, uma ação institucional.
   *
   * Marcado, o seletor de vínculo sai do caminho e a obrigatoriedade deixa de valer. Não é o
   * mesmo que esquecer de preencher: inventar um parceiro para uma ação que não tem distorceria
   * qualquer leitura por parceiro.
   */
  semVinculo: boolean;
  /** Só controla QUAL lista o seletor mostra — não é o vínculo em si. */
  vinculoTipo: VinculoRodadaTipo;
  responsavelImobiliaria: string;
  gerenteVendasInternas: string;
  solicitanteRelacionamento: string;

  parceiroEndereco: string;
  parceiroPerfil: PerfilImobiliaria | '';
  parceiroHistorico: HistoricoParceria | '';
  parceiroParticipouAcaoAnterior: boolean | null;
  parceiroParticipouQuando: string;
  parceiroResumoRelacionamento: string;

  corretoresConvidados: CorretorRow[];
  equipeApoios: string;
  equipePresentes: string;

  intencaoPrincipal: IntencaoPrincipal | '';
  justificativaEstrategica: string;

  publicoEsperado: PublicoEsperado[];
  quantidadeEstimadaParticipantes: string;
  quantidadeEstimadaDetalhe: string;
  perfilPublicoTicketMedio: string;
  perfilPublicoCarteira: CarteiraPublico | '';
  empreendimentoIds: string[];
  perfilClientesSegmento: string;
  metaMinParticipantes: string;
  metaMinAgendamentos: string;
  metaMinVendas: string;
  vgvPotencialEstimado: string;

  eventoData: string;
  eventoLocalNome: string;
  eventoLocalEndereco: string;
  eventoHorario: string;
  eventoAgendaRoteiro: AgendaBlocoRow[];
  eventoAbordagemComercial: string;

  materiaisComerciais: MaterialComercial[];
  estruturaOperacao: EstruturaOperacao[];
  brindesDescricao: string;

  orcamentoItens: OrcamentoItemRow[];
  orcamentoReservaContingenciaPercentual: string;

  entregas: EntregaRow[];

  comoConvites: ComoConvite[];
  comoConvitesObs: string;
  rsvpDataLimite: string;
  rsvpResponsavel: string;
  posEventoPrazoMaterial: string;
  posEventoPrazoRegistroCrm: string;
  posEventoProximosPassos: ProximoPasso[];
  convidados: ConvidadoRow[];
  possuiVisitasAgendadas: boolean;
  visitasAgendadas: VisitaRow[];

  riscosPrincipais: string;
  mitigacaoRiscos: string;
  planoB: PlanoB | '';
  planoBDetalhes: string;

  potencialRetorno: PotencialRetorno | '';
  prioridadeTrimestre: PrioridadeTrimestre | '';
  comentarioFinalSolicitante: string;
  recomendacao: Recomendacao | '';
}

function buildInitialState(rodada?: Rodada | null, dataInicial?: string | null): FormState {
  if (!rodada) {
    return {
      dataSolicitacao: '', dataInicio: dataInicial ?? '', dataFim: dataInicial ?? '', horaInicio: '', horaFim: '', cidade: '', uf: '',
      tipoAcao: 'rodada', tipoAcaoOutro: '', temperaturaRodada: '', vinculos: [], semVinculo: false, vinculoTipo: 'imobiliaria', responsavelImobiliaria: '',
      gerenteVendasInternas: '', solicitanteRelacionamento: '',
      parceiroEndereco: '', parceiroPerfil: '', parceiroHistorico: '', parceiroParticipouAcaoAnterior: null,
      parceiroParticipouQuando: '', parceiroResumoRelacionamento: '',
      corretoresConvidados: [], equipeApoios: '', equipePresentes: '',
      intencaoPrincipal: '', justificativaEstrategica: '',
      publicoEsperado: [], quantidadeEstimadaParticipantes: '', quantidadeEstimadaDetalhe: '',
      perfilPublicoTicketMedio: '', perfilPublicoCarteira: '', empreendimentoIds: [], perfilClientesSegmento: '',
      metaMinParticipantes: '', metaMinAgendamentos: '', metaMinVendas: '', vgvPotencialEstimado: '',
      eventoData: '', eventoLocalNome: '', eventoLocalEndereco: '', eventoHorario: '', eventoAgendaRoteiro: [],
      eventoAbordagemComercial: '',
      materiaisComerciais: [], estruturaOperacao: [], brindesDescricao: '',
      orcamentoItens: [], orcamentoReservaContingenciaPercentual: '',
      entregas: DEFAULT_ENTREGAS_ROWS.map((e) => ({ ...e, _key: uuid() })),
      comoConvites: [], comoConvitesObs: '', rsvpDataLimite: '', rsvpResponsavel: '',
      posEventoPrazoMaterial: '', posEventoPrazoRegistroCrm: '', posEventoProximosPassos: [],
      convidados: [], possuiVisitasAgendadas: false, visitasAgendadas: [],
      riscosPrincipais: '', mitigacaoRiscos: '', planoB: '', planoBDetalhes: '',
      potencialRetorno: '', prioridadeTrimestre: '', comentarioFinalSolicitante: '', recomendacao: '',
    };
  }

  return {
    dataSolicitacao: rodada.dataSolicitacao ?? '',
    dataInicio: rodada.dataInicio,
    dataFim: rodada.dataFim,
    // `?? ''` e não só o valor: rodada criada antes deste campo não traz a chave.
    horaInicio: rodada.horaInicio ?? '',
    horaFim: rodada.horaFim ?? '',
    cidade: rodada.cidade,
    uf: rodada.uf,
    tipoAcao: rodada.tipoAcao,
    temperaturaRodada: rodada.temperaturaRodada ?? '',
    tipoAcaoOutro: rodada.tipoAcaoOutro,
    vinculos: rodada.vinculos,
    // Rodada gravada sem nenhum vínculo é uma ação sem parceiro — é exatamente assim que ela
    // fica no banco, e é assim que o formulário a reabre.
    semVinculo: rodada.vinculos.length === 0,
    vinculoTipo: rodada.vinculoTipo,
    responsavelImobiliaria: rodada.responsavelImobiliaria,
    gerenteVendasInternas: rodada.gerenteVendasInternas,
    solicitanteRelacionamento: rodada.solicitanteRelacionamento,
    parceiroEndereco: rodada.parceiroEndereco,
    parceiroPerfil: rodada.parceiroPerfil ?? '',
    parceiroHistorico: rodada.parceiroHistorico ?? '',
    parceiroParticipouAcaoAnterior: rodada.parceiroParticipouAcaoAnterior ?? null,
    parceiroParticipouQuando: rodada.parceiroParticipouQuando,
    parceiroResumoRelacionamento: rodada.parceiroResumoRelacionamento,
    corretoresConvidados: rodada.corretoresConvidados.map((c) => ({ ...c, _key: uuid() })),
    equipeApoios: rodada.equipeApoios,
    equipePresentes: rodada.equipePresentes,
    intencaoPrincipal: rodada.intencaoPrincipal ?? '',
    justificativaEstrategica: rodada.justificativaEstrategica,
    publicoEsperado: rodada.publicoEsperado,
    quantidadeEstimadaParticipantes: rodada.quantidadeEstimadaParticipantes != null ? String(rodada.quantidadeEstimadaParticipantes) : '',
    quantidadeEstimadaDetalhe: rodada.quantidadeEstimadaDetalhe,
    perfilPublicoTicketMedio: rodada.perfilPublicoTicketMedio != null ? formatCurrencyBRL(rodada.perfilPublicoTicketMedio) : '',
    perfilPublicoCarteira: rodada.perfilPublicoCarteira ?? '',
    empreendimentoIds: rodada.empreendimentos.map((e) => e.id),
    perfilClientesSegmento: rodada.perfilClientesSegmento,
    metaMinParticipantes: rodada.metaMinParticipantes != null ? String(rodada.metaMinParticipantes) : '',
    metaMinAgendamentos: rodada.metaMinAgendamentos != null ? String(rodada.metaMinAgendamentos) : '',
    metaMinVendas: rodada.metaMinVendas != null ? String(rodada.metaMinVendas) : '',
    vgvPotencialEstimado: rodada.vgvPotencialEstimado != null ? formatCurrencyBRL(rodada.vgvPotencialEstimado) : '',
    eventoData: rodada.eventoData ?? '',
    eventoLocalNome: rodada.eventoLocalNome,
    eventoLocalEndereco: rodada.eventoLocalEndereco,
    eventoHorario: rodada.eventoHorario,
    eventoAgendaRoteiro: rodada.eventoAgendaRoteiro.map((texto) => ({ _key: uuid(), texto })),
    eventoAbordagemComercial: rodada.eventoAbordagemComercial,
    materiaisComerciais: rodada.materiaisComerciais,
    estruturaOperacao: rodada.estruturaOperacao,
    brindesDescricao: rodada.brindesDescricao,
    orcamentoItens: rodada.orcamentoItens.map((o) => ({
      _key: uuid(),
      categoria: o.categoria,
      descricao: o.descricao,
      valor: formatCurrencyBRL(o.valor),
      fornecedor: o.fornecedor,
      contato: o.contato,
      cnpj: o.cnpj,
      pago: o.pago,
      periodoInicio: o.periodoInicio ?? '',
      periodoFim: o.periodoFim ?? '',
      nomeReserva: o.nomeReserva,
      numeroQuartos: o.numeroQuartos != null ? String(o.numeroQuartos) : '',
      anexosUrls: o.anexosUrls ?? [],
      uploading: false,
    })),
    orcamentoReservaContingenciaPercentual: rodada.orcamentoReservaContingenciaPercentual != null ? String(rodada.orcamentoReservaContingenciaPercentual) : '',
    entregas: rodada.entregas.length > 0
      ? rodada.entregas.map((e) => ({ ...e, prazo: e.prazo ?? '', _key: uuid() }))
      : DEFAULT_ENTREGAS_ROWS.map((e) => ({ ...e, _key: uuid() })),
    comoConvites: rodada.comoConvites,
    comoConvitesObs: rodada.comoConvitesObs,
    rsvpDataLimite: rodada.rsvpDataLimite ?? '',
    rsvpResponsavel: rodada.rsvpResponsavel,
    posEventoPrazoMaterial: rodada.posEventoPrazoMaterial ?? '',
    posEventoPrazoRegistroCrm: rodada.posEventoPrazoRegistroCrm ?? '',
    posEventoProximosPassos: rodada.posEventoProximosPassos,
    convidados: rodada.convidados.map((c) => ({ ...c, investimentoOuMoradia: c.investimentoOuMoradia ?? '', _key: uuid() })),
    possuiVisitasAgendadas: rodada.possuiVisitasAgendadas,
    visitasAgendadas: rodada.visitasAgendadas.map((v) => ({ ...v, _key: uuid() })),
    riscosPrincipais: rodada.riscosPrincipais,
    mitigacaoRiscos: rodada.mitigacaoRiscos,
    planoB: rodada.planoB ?? '',
    planoBDetalhes: rodada.planoBDetalhes,
    potencialRetorno: rodada.potencialRetorno ?? '',
    prioridadeTrimestre: rodada.prioridadeTrimestre ?? '',
    comentarioFinalSolicitante: rodada.comentarioFinalSolicitante,
    recomendacao: rodada.recomendacao ?? '',
  };
}

function toPayload(form: FormState): CreateRodadaPayload {
  return {
    dataSolicitacao: form.dataSolicitacao || undefined,
    dataInicio: form.dataInicio,
    dataFim: form.dataFim,
    horaInicio: form.horaInicio,
    horaFim: form.horaFim,
    cidade: form.cidade.trim(),
    uf: form.uf.trim().toUpperCase(),
    tipoAcao: form.tipoAcao,
    temperaturaRodada: form.temperaturaRodada || null,
    tipoAcaoOutro: form.tipoAcaoOutro.trim(),
    // O par antigo espelha o PRIMEIRO vínculo — o backend reescreve do mesmo jeito, mas mandar
    // já coerente evita um corpo que se contradiz.
    imobiliaria: form.semVinculo ? '' : (form.vinculos[0]?.nome ?? ''),
    vinculoTipo: form.vinculos[0]?.tipo ?? 'imobiliaria',
    vinculos: form.semVinculo ? [] : form.vinculos,
    semVinculo: form.semVinculo,
    responsavelImobiliaria: form.responsavelImobiliaria.trim(),
    gerenteVendasInternas: form.gerenteVendasInternas.trim(),
    solicitanteRelacionamento: form.solicitanteRelacionamento.trim(),

    parceiroEndereco: form.parceiroEndereco.trim(),
    parceiroPerfil: form.parceiroPerfil || undefined,
    parceiroHistorico: form.parceiroHistorico || undefined,
    parceiroParticipouAcaoAnterior: form.parceiroParticipouAcaoAnterior ?? undefined,
    parceiroParticipouQuando: form.parceiroParticipouQuando.trim(),
    parceiroResumoRelacionamento: form.parceiroResumoRelacionamento.trim(),

    corretoresConvidados: form.corretoresConvidados.map(({ _key, ...c }) => c),
    equipeApoios: form.equipeApoios.trim(),
    equipePresentes: form.equipePresentes.trim(),

    intencaoPrincipal: form.intencaoPrincipal || undefined,
    justificativaEstrategica: form.justificativaEstrategica.trim(),

    publicoEsperado: form.publicoEsperado,
    quantidadeEstimadaParticipantes: form.quantidadeEstimadaParticipantes ? Number(form.quantidadeEstimadaParticipantes) : undefined,
    quantidadeEstimadaDetalhe: form.quantidadeEstimadaDetalhe.trim(),
    perfilPublicoTicketMedio: parseCurrencyBRL(form.perfilPublicoTicketMedio),
    perfilPublicoCarteira: form.perfilPublicoCarteira || undefined,
    empreendimentoIds: form.empreendimentoIds,
    perfilClientesSegmento: form.perfilClientesSegmento.trim(),
    metaMinParticipantes: form.metaMinParticipantes ? Number(form.metaMinParticipantes) : undefined,
    metaMinAgendamentos: form.metaMinAgendamentos ? Number(form.metaMinAgendamentos) : undefined,
    metaMinVendas: form.metaMinVendas ? Number(form.metaMinVendas) : undefined,
    vgvPotencialEstimado: parseCurrencyBRL(form.vgvPotencialEstimado),

    eventoData: form.eventoData || undefined,
    eventoLocalNome: form.eventoLocalNome.trim(),
    eventoLocalEndereco: form.eventoLocalEndereco.trim(),
    eventoHorario: form.eventoHorario.trim(),
    eventoAgendaRoteiro: form.eventoAgendaRoteiro.map((b) => b.texto.trim()).filter(Boolean),
    eventoAbordagemComercial: form.eventoAbordagemComercial.trim(),

    materiaisComerciais: form.materiaisComerciais,
    estruturaOperacao: form.estruturaOperacao,
    brindesDescricao: form.brindesDescricao.trim(),

    orcamentoItens: form.orcamentoItens.map(({ _key, valor, numeroQuartos, uploading, periodoInicio, periodoFim, ...o }) => ({
      ...o,
      valor: parseCurrencyBRL(valor) ?? 0,
      numeroQuartos: numeroQuartos ? Number(numeroQuartos) : undefined,
      periodoInicio: periodoInicio || undefined,
      periodoFim: periodoFim || undefined,
    })),
    orcamentoReservaContingenciaPercentual: form.orcamentoReservaContingenciaPercentual ? Number(form.orcamentoReservaContingenciaPercentual) : undefined,

    entregas: form.entregas.map(({ _key, prazo, ...e }) => ({ ...e, prazo: prazo || undefined })),

    comoConvites: form.comoConvites,
    comoConvitesObs: form.comoConvitesObs.trim(),
    rsvpDataLimite: form.rsvpDataLimite || undefined,
    rsvpResponsavel: form.rsvpResponsavel.trim(),
    posEventoPrazoMaterial: form.posEventoPrazoMaterial || undefined,
    posEventoPrazoRegistroCrm: form.posEventoPrazoRegistroCrm || undefined,
    posEventoProximosPassos: form.posEventoProximosPassos,
    convidados: form.convidados.map(({ _key, investimentoOuMoradia, ...c }) => ({
      ...c,
      investimentoOuMoradia: investimentoOuMoradia || undefined,
    })),
    possuiVisitasAgendadas: form.possuiVisitasAgendadas,
    visitasAgendadas: form.possuiVisitasAgendadas ? form.visitasAgendadas.map(({ _key, ...v }) => v) : [],

    riscosPrincipais: form.riscosPrincipais.trim(),
    mitigacaoRiscos: form.mitigacaoRiscos.trim(),
    planoB: form.planoB || undefined,
    planoBDetalhes: form.planoBDetalhes.trim(),

    potencialRetorno: form.potencialRetorno || undefined,
    prioridadeTrimestre: form.prioridadeTrimestre || undefined,
    comentarioFinalSolicitante: form.comentarioFinalSolicitante.trim(),
    recomendacao: form.recomendacao || undefined,
  };
}

// ── Componente principal ──────────────────────────────────────────────

interface RodadaFormModalProps {
  rodada?: Rodada | null;
  dataInicial?: string | null;
  onClose: () => void;
  onSaved?: (rodada: Rodada) => void;
}

export function RodadaFormModal({ rodada, dataInicial, onClose, onSaved }: RodadaFormModalProps) {
  const currentUser = useStore((s) => s.currentUser);
  // Só a Diretoria cria/edita rodadas; os demais perfis com acesso ao módulo só visualizam.
  const isReadOnly = !canWriteRodadas(currentUser);
  const imobiliariasOptions = useStore((s) => s.imobiliariasOptions).filter((i) => i.ativo);
  const corretoresOptions = useStore((s) => s.corretores).filter((c) => c.status !== 'arquivado' && c.status !== 'perdido');
  const empreendimentosOptions = useStore((s) => s.empreendimentos);
  const ensureEmpreendimentosLoaded = useStore((s) => s.ensureEmpreendimentosLoaded);
  const createRodada = useStore((s) => s.createRodada);
  const updateRodada = useStore((s) => s.updateRodada);
  const showToast = useStore((s) => s.showToast);

  // O seletor de empreendimento usa essa lista, mas o modal pode abrir sem que a tela de
  // Empreendimentos já tenha sido visitada nesta sessão (ela é carregada sob demanda).
  useEffect(() => {
    ensureEmpreendimentosLoaded().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rascunho só vale para rodada NOVA. Editar uma que já existe tem o registro salvo como
  // fonte da verdade — um esboço paralelo ao lado dele só geraria dúvida sobre qual vale.
  const rascunhoInicial = useMemo(
    () => (rodada || !currentUser ? null : lerRascunhoRodada<FormState>(currentUser.id)),
    // Só na montagem: reler depois substituiria o que a pessoa está digitando.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [form, setForm] = useState<FormState>(
    () => rascunhoInicial?.form ?? buildInitialState(rodada, dataInicial)
  );
  /** Fica visível até a pessoa descartar — ela precisa saber que não começou do zero. */
  const [rascunhoRestaurado, setRascunhoRestaurado] = useState(Boolean(rascunhoInicial));
  const [confirmandoRascunho, setConfirmandoRascunho] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Texto da busca de parceiro e qual modal de cadastro está aberto por cima deste. */
  const [buscaVinculo, setBuscaVinculo] = useState('');
  const [modalCadastro, setModalCadastro] = useState<VinculoRodadaTipo | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function clearError(key: string) {
    setErrors((er) => ({ ...er, [key]: '' }));
  }

  /**
   * Resultados da busca de parceiro. Teto de 50 porque a base passa de mil corretores: montar
   * todos a cada tecla engasga o modal, e ninguém escolhe olhando mil nomes — refina a busca.
   */
  const resultadosVinculo = useMemo(() => {
    const termo = buscaVinculo.trim().toLowerCase();
    if (!termo) return { visiveis: [] as string[], total: 0 };

    const todos = form.vinculoTipo === 'imobiliaria'
      ? imobiliariasOptions.map((i) => i.nome)
      : corretoresOptions.map((c) => c.nomeCorretor);

    const jaVinculados = new Set(
      form.vinculos.filter((v) => v.tipo === form.vinculoTipo).map((v) => v.nome.trim().toLowerCase())
    );
    const achados = todos.filter(
      (nome) => nome.toLowerCase().includes(termo) && !jaVinculados.has(nome.trim().toLowerCase())
    );

    return { visiveis: achados.slice(0, 50), total: achados.length };
  }, [buscaVinculo, form.vinculoTipo, form.vinculos, imobiliariasOptions, corretoresOptions]);

  /**
   * Índices dos convidados sem nenhum contato. Guardado como lista de posições para a linha
   * exata ficar marcada em vermelho — e não só uma mensagem genérica no rodapé.
   */
  const convidadosSemContato = useMemo(
    () =>
      form.convidados
        .map((c, i) => (c.email.trim() || c.telefone.trim() ? -1 : i))
        .filter((i) => i >= 0),
    [form.convidados]
  );

  /**
   * Convidados cujo e-mail foi digitado mas não é um e-mail.
   *
   * Separado de `convidadosSemContato` porque são defeitos diferentes: ali falta contato,
   * aqui o contato existe e está torto. O backend tem as duas checagens
   * (ver `convidadoSchema`); a tela só tinha a primeira, então um "fulano@gmail" passava
   * daqui e voltava como "Dados inválidos".
   */
  const convidadosComEmailInvalido = useMemo(
    () =>
      form.convidados
        .map((c, i) => {
          const email = c.email.trim();
          // Vazio é a opção "usei o telefone" e quem cobra isso é a checagem de contato.
          return email.length === 0 || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? -1 : i;
        })
        .filter((i) => i >= 0),
    [form.convidados]
  );

  /**
   * Linhas em branco nas listas repetíveis.
   *
   * Todo botão "Adicionar …" insere a linha já vazia, e o servidor exige o campo principal de
   * cada uma (`entregaSchema`, `corretorConvidadoSchema`, `visitaAgendadaSchema`). Enquanto a
   * tela não olhava para isso, clicar em "Adicionar entrega" e não preencher travava o
   * cadastro inteiro com um "Dados inválidos" que não apontava para lugar nenhum — e a linha
   * culpada ainda por cima costuma estar numa seção recolhida, fora da vista.
   */
  const linhasEmBranco = useMemo(() => {
    const contar = <T,>(linhas: T[], vazia: (linha: T) => boolean) => linhas.filter(vazia).length;
    return {
      entregas: contar(form.entregas, (e) => !e.descricao.trim()),
      corretores: contar(form.corretoresConvidados, (c) => !c.nome.trim()),
      convidados: contar(form.convidados, (c) => !c.nome.trim()),
      visitas: form.possuiVisitasAgendadas
        ? contar(form.visitasAgendadas, (v) => !v.clienteOuImobiliaria.trim())
        : 0,
    };
  }, [form.entregas, form.corretoresConvidados, form.convidados, form.visitasAgendadas, form.possuiVisitasAgendadas]);

  /** Mesma comparação do backend: tipo + nome, ignorando caixa e espaços. */
  function temVinculo(tipo: VinculoRodadaTipo, nome: string) {
    return form.vinculos.some((v) => v.tipo === tipo && v.nome.trim().toLowerCase() === nome.trim().toLowerCase());
  }

  function adicionarVinculo(novo: RodadaVinculo) {
    if (temVinculo(novo.tipo, novo.nome)) return;
    setForm((f) => ({ ...f, vinculos: [...f.vinculos, novo] }));
    clearError('vinculos');
  }

  function removerVinculo(indice: number) {
    setForm((f) => ({ ...f, vinculos: f.vinculos.filter((_, i) => i !== indice) }));
  }

  // Guarda a div de cada campo obrigatório, para rolar até o primeiro pendente — pelo botão
  // de salvar ou pelos atalhos do rodapé. TODA chave usada em `camposFaltando` precisa ter
  // uma `ref={fieldRef(...)}` correspondente no JSX: sem ela a rolagem vira um no-op
  // silencioso, que foi como o campo de meta mínima deixou o formulário mudo.
  // `camposFaltando` é montado na ordem visual, então o primeiro da lista é o mais acima.
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  function fieldRef(key: string) {
    return (el: HTMLDivElement | null) => { fieldRefs.current[key] = el; };
  }

  // Total do orçamento — somado automaticamente a partir dos itens, nunca digitado.
  const orcamentoTotal = form.orcamentoItens.reduce((sum, item) => sum + (parseCurrencyBRL(item.valor) ?? 0), 0);

  /**
   * Campos obrigatórios que ainda faltam, na ordem em que aparecem no formulário.
   *
   * Cada item traz a `chave` (que casa com `fieldRefs`, para rolar até ele), o `rotulo` que a
   * pessoa lê na tela e a `mensagem` que fica sob o campo. Espelha `rodadaSchema` no backend —
   * se as duas listas divergirem, o formulário deixa salvar e a API recusa.
   */
  const camposFaltando = useMemo(() => {
    const faltando: { chave: string; rotulo: string; mensagem: string }[] = [];
    const falta = (chave: string, rotulo: string, mensagem: string) => faltando.push({ chave, rotulo, mensagem });

    if (!form.dataInicio) falta('dataInicio', 'Data de início', 'Informe a data de início prevista');
    if (!form.dataFim) falta('dataFim', 'Data de fim', 'Informe a data de fim prevista');
    // Espelha o refine do rodadaSchema no backend: a comparação só vale quando a ação começa
    // e termina no MESMO dia. De 01/09 14:00 a 03/09 12:00 a hora de fim é menor, e está certa.
    if (
      form.horaInicio && form.horaFim &&
      form.dataInicio && form.dataFim === form.dataInicio &&
      form.horaFim <= form.horaInicio
    ) {
      falta('horaFim', 'Hora de fim', 'Num mesmo dia, a hora de fim tem que ser depois da hora de início');
    }
    if (form.dataInicio && form.dataFim && form.dataFim < form.dataInicio) {
      falta('dataFim', 'Data de fim', 'A data fim não pode ser anterior à data início');
    }
    if (!form.cidade.trim()) falta('cidade', 'Cidade', 'Informe a cidade');
    if (!form.uf.trim()) falta('uf', 'UF', 'Informe a UF');
    if (form.tipoAcao === 'outro' && !form.tipoAcaoOutro.trim()) {
      falta('tipoAcaoOutro', 'Tipo de ação', 'Descreva o tipo de ação');
    }
    // Continua obrigatório ter ao menos um — a não ser que a ação seja declaradamente sem
    // parceiro (ver `semVinculo`). O que mudou antes foi caber mais de um.
    if (!form.semVinculo && form.vinculos.length === 0) {
      falta('vinculos', 'Imobiliária ou corretor', 'Vincule ao menos uma imobiliária ou um corretor');
    }
    // Convidado sem e-mail nem telefone não serve para o follow-up, que é o motivo de a lista
    // existir. O rótulo cita o nome porque numa lista de dez "falta contato" não diz de quem.
    if (convidadosSemContato.length > 0) {
      const nomes = convidadosSemContato
        .map((i) => form.convidados[i].nome.trim() || `convidado ${i + 1}`)
        .join(', ');
      falta('convidados', 'Contato dos convidados', `Informe e-mail ou telefone de: ${nomes}`);
    }
    if (convidadosComEmailInvalido.length > 0) {
      const nomes = convidadosComEmailInvalido
        .map((i) => form.convidados[i].nome.trim() || `convidado ${i + 1}`)
        .join(', ');
      falta('convidados', 'E-mail dos convidados', `E-mail inválido em: ${nomes}`);
    }
    // Uma linha vazia numa lista repetível recusa o cadastro inteiro no servidor. A mensagem
    // diz para preencher OU remover, porque remover costuma ser o que a pessoa quer: a linha
    // nasceu de um clique a mais em "Adicionar".
    if (linhasEmBranco.corretores > 0) {
      falta('corretoresConvidados', 'Corretores convidados (seção 2)', 'Preencha o nome ou remova as linhas de corretor em branco');
    }
    if (linhasEmBranco.convidados > 0) {
      falta('convidados', 'Convidados (seção 9)', 'Preencha o nome ou remova os convidados em branco');
    }
    if (linhasEmBranco.entregas > 0) {
      falta('entregas', 'Responsabilidades (seção 8)', 'Preencha a descrição ou remova as entregas em branco');
    }
    if (linhasEmBranco.visitas > 0) {
      falta('visitasAgendadas', 'Visitas agendadas (seção 9)', 'Preencha o cliente/imobiliária ou remova as visitas em branco');
    }
    // Mora na seção 4, longe do botão. É o campo que fazia o "Cadastrar" não responder: ele
    // não tinha ref, então a rolagem até o erro não acontecia e nada aparecia na tela.
    if (!form.metaMinParticipantes && !form.metaMinAgendamentos && !form.metaMinVendas) {
      falta('metaMinima', 'Meta mínima (seção 4)', 'Informe ao menos uma meta mínima: participantes, agendamentos ou vendas');
    }
    return faltando;
  }, [form]);

  const podeSalvar = camposFaltando.length === 0;

  /** Leva até o primeiro campo pendente, marca todos em vermelho e diz quais são. */
  function apontarCamposFaltando() {
    setErrors(Object.fromEntries(camposFaltando.map((c) => [c.chave, c.mensagem])));

    const rotulos = camposFaltando.map((c) => c.rotulo).join(', ');
    showToast(
      camposFaltando.length === 1
        ? `Falta preencher: ${rotulos}.`
        : `Faltam preencher: ${rotulos}.`,
      'error'
    );

    fieldRefs.current[camposFaltando[0].chave]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /**
   * Há algo preenchido que valha guardar? Compara com o formulário zerado do mesmo contexto —
   * só a data que veio do calendário não conta como "preenchido".
   */
  const temAlgoPreenchido = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(buildInitialState(null, dataInicial)),
    [form, dataInicial]
  );

  const podeGuardarRascunho = !rodada && !isReadOnly && temAlgoPreenchido;

  /** Toda saída passa por aqui: o X, o Cancelar e o clique fora. */
  function tentarFechar() {
    if (podeGuardarRascunho) setConfirmandoRascunho(true);
    else onClose();
  }

  function guardarRascunhoESair() {
    if (currentUser) salvarRascunhoRodada(currentUser.id, form);
    showToast('Rascunho guardado. Ele volta na próxima vez que você abrir uma rodada nova.', 'success');
    setConfirmandoRascunho(false);
    onClose();
  }

  function descartarESair() {
    apagarRascunhoRodada();
    setConfirmandoRascunho(false);
    onClose();
  }

  function descartarRascunhoRestaurado() {
    apagarRascunhoRodada();
    setForm(buildInitialState(null, dataInicial));
    setRascunhoRestaurado(false);
  }

  async function handleSubmit() {
    if (!podeSalvar) {
      apontarCamposFaltando();
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    try {
      const payload = toPayload(form);
      const saved = rodada ? await updateRodada(rodada.id, payload) : await createRodada(payload);
      // Virou rodada de verdade: o esboço não serve mais e não pode reaparecer na próxima.
      if (!rodada) apagarRascunhoRodada();
      onSaved?.(saved);
      onClose();
    } catch (err) {
      // `mensagemDeErro` acrescenta QUAIS campos o servidor recusou. Antes daqui saía só
      // `err.message` — ou seja, "Dados inválidos" seco, com o `details` do Zod chegando do
      // backend e sendo jogado fora bem na hora em que ele era a única pista.
      const msg = mensagemDeErro(err, 'Não foi possível salvar a rodada. Tente novamente.');
      setSubmitError(msg);
      // Também no toast: o aviso embaixo do formulário fica fora da vista de quem clicou no
      // botão depois de rolar onze seções.
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center modal-backdrop"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
      onClick={(ev) => { if (ev.target === ev.currentTarget) tentarFechar(); }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl mx-2 sm:mx-4 flex flex-col" style={{ maxHeight: '94vh' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b flex-shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#fff7ed' }}>
              <CalendarDays size={18} style={{ color: '#d55006' }} />
            </div>
            <div className="min-w-0">
              <h2 className="font-questrial font-bold text-lg text-gray-900 truncate">
                {isReadOnly ? 'Visualizar Rodada' : rodada ? 'Editar Rodada' : 'Nova Rodada'}
              </h2>
              <p className="text-xs text-gray-400">Formulário completo: cabeçalho, orçamento, convidados e mais</p>
            </div>
          </div>
          <button onClick={tentarFechar} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 transition-colors flex-shrink-0">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {isReadOnly && (
            <div className="px-3 py-2.5 rounded-lg text-xs font-semibold" style={{ backgroundColor: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }}>
              Seu perfil tem acesso apenas de visualização nesta área — as alterações não podem ser salvas.
            </div>
          )}
          {/* A pessoa precisa saber que não começou do zero — senão estranha os campos
              preenchidos e fica em dúvida se já cadastrou essa rodada antes. */}
          {rascunhoRestaurado && rascunhoInicial && (
            <div
              className="flex items-start gap-2 px-3 py-2.5 rounded-lg text-xs"
              style={{ backgroundColor: '#eff6ff', color: '#1e40af', border: '1px solid #bfdbfe' }}
            >
              <FileText size={14} className="flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold">Rascunho restaurado</p>
                <p className="opacity-80">
                  Retomamos o que você preencheu em{' '}
                  {rascunhoInicial.salvoEm.toLocaleString('pt-BR', {
                    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                  })}
                  . Ele some sozinho quando a rodada for cadastrada.
                </p>
              </div>
              <button
                type="button"
                onClick={descartarRascunhoRestaurado}
                className="flex-shrink-0 font-semibold underline hover:no-underline"
              >
                Começar do zero
              </button>
            </div>
          )}

          {/* Cabeçalho da rodada */}
          <FormSection title="Cabeçalho da rodada">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Data da solicitação</FormLabel>
                <input type="date" className="form-input" value={form.dataSolicitacao} onChange={(ev) => set('dataSolicitacao', ev.target.value)} />
              </div>
              <div />
              <div ref={fieldRef('dataInicio')}>
                <FormLabel required>Data prevista — início</FormLabel>
                <input
                  type="date"
                  className={`form-input ${errors.dataInicio ? 'border-red-400' : ''}`}
                  value={form.dataInicio}
                  onChange={(ev) => { set('dataInicio', ev.target.value); clearError('dataInicio'); clearError('dataFim'); }}
                />
                {errors.dataInicio && <p className="text-xs text-red-500 mt-1">{errors.dataInicio}</p>}
              </div>
              <div ref={fieldRef('dataFim')}>
                <FormLabel required>Data prevista — fim</FormLabel>
                <input
                  type="date"
                  min={form.dataInicio || undefined}
                  className={`form-input ${errors.dataFim ? 'border-red-400' : ''}`}
                  value={form.dataFim}
                  onChange={(ev) => { set('dataFim', ev.target.value); clearError('dataFim'); }}
                />
                {errors.dataFim && <p className="text-xs text-red-500 mt-1">{errors.dataFim}</p>}
              </div>
              {/* Horário é OPCIONAL: muita ação é marcada só com a data e o horário vem depois. */}
              <div>
                <FormLabel>Hora prevista — início</FormLabel>
                <input
                  type="time"
                  className="form-input"
                  value={form.horaInicio}
                  onChange={(ev) => { set('horaInicio', ev.target.value); clearError('horaFim'); }}
                />
              </div>
              <div ref={fieldRef('horaFim')}>
                <FormLabel>Hora prevista — fim</FormLabel>
                <input
                  type="time"
                  className={`form-input ${errors.horaFim ? 'border-red-400' : ''}`}
                  value={form.horaFim}
                  onChange={(ev) => { set('horaFim', ev.target.value); clearError('horaFim'); }}
                />
                {errors.horaFim && <p className="text-xs text-red-500 mt-1">{errors.horaFim}</p>}
              </div>
              <div ref={fieldRef('cidade')}>
                <FormLabel required>Cidade</FormLabel>
                <input
                  className={`form-input ${errors.cidade ? 'border-red-400' : ''}`}
                  value={form.cidade}
                  onChange={(ev) => { set('cidade', ev.target.value); clearError('cidade'); }}
                />
                {errors.cidade && <p className="text-xs text-red-500 mt-1">{errors.cidade}</p>}
              </div>
              <div ref={fieldRef('uf')}>
                <FormLabel required>UF</FormLabel>
                <input
                  maxLength={2}
                  className={`form-input ${errors.uf ? 'border-red-400' : ''}`}
                  value={form.uf}
                  onChange={(ev) => { set('uf', ev.target.value.toUpperCase()); clearError('uf'); }}
                />
                {errors.uf && <p className="text-xs text-red-500 mt-1">{errors.uf}</p>}
              </div>
              <div>
                <FormLabel required>Tipo de ação</FormLabel>
                <select className="form-input" value={form.tipoAcao} onChange={(ev) => set('tipoAcao', ev.target.value as TipoAcaoRodada)}>
                  {TIPO_ACAO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <FormLabel>Temperatura da rodada</FormLabel>
                <select
                  className="form-input"
                  value={form.temperaturaRodada}
                  onChange={(ev) => set('temperaturaRodada', ev.target.value as '' | 'FRIA' | 'QUENTE')}
                >
                  <option value="">Não informar</option>
                  <option value="FRIA">Fria — imobiliária nova</option>
                  <option value="QUENTE">Quente — parceira já ativa</option>
                </select>
                <p className="text-[11px] text-gray-400 mt-1">Conta separado no placar de metas da Gerência de Relacionamento.</p>
              </div>
              {form.tipoAcao === 'outro' && (
                <div ref={fieldRef('tipoAcaoOutro')}>
                  <FormLabel required>Qual ação?</FormLabel>
                  <input
                    className={`form-input ${errors.tipoAcaoOutro ? 'border-red-400' : ''}`}
                    value={form.tipoAcaoOutro}
                    onChange={(ev) => { set('tipoAcaoOutro', ev.target.value); clearError('tipoAcaoOutro'); }}
                  />
                  {errors.tipoAcaoOutro && <p className="text-xs text-red-500 mt-1">{errors.tipoAcaoOutro}</p>}
                </div>
              )}
              {/* Uma rodada costuma reunir mais de um parceiro. O seletor abaixo ACRESCENTA à
                  lista em vez de substituir, e o primeiro item vira o vínculo principal — é ele
                  que aparece nas listagens, no log e nas notificações. */}
              <div ref={fieldRef('vinculos')} className="sm:col-span-2">
                <FormLabel required={!form.semVinculo}>Vincular a</FormLabel>

                {/* Vem ANTES do seletor de propósito: é a decisão que desliga tudo o que está
                    abaixo, e embaixo ela pareceria uma observação sobre o que já foi escolhido. */}
                <label className="flex items-start gap-2 mb-3 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 w-4 h-4 flex-shrink-0 accent-[#d55006]"
                    checked={form.semVinculo}
                    onChange={(ev) => {
                      const marcado = ev.target.checked;
                      // Marcar LIMPA os vínculos já escolhidos: deixá-los guardados sem aparecer
                      // na tela faria a ação ser salva com um parceiro que ninguém vê.
                      setForm((f) => ({ ...f, semVinculo: marcado, vinculos: marcado ? [] : f.vinculos }));
                      clearError('vinculos');
                      setBuscaVinculo('');
                    }}
                  />
                  <span className="text-sm text-gray-700 leading-snug">
                    Ação da PHACZ, sem parceiro específico
                    <span className="block text-xs text-gray-400">
                      Café da manhã, evento aberto, ação institucional — não há imobiliária nem corretor de quem a ação seja.
                    </span>
                  </span>
                </label>

                {!form.semVinculo && (
                <>
                <div className="flex items-center gap-2 mb-2">
                  {([
                    { v: 'imobiliaria' as const, label: 'Imobiliária' },
                    { v: 'corretor' as const, label: 'Corretor' },
                  ]).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => set('vinculoTipo', opt.v)}
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
                      style={
                        form.vinculoTipo === opt.v
                          ? { backgroundColor: '#fff7ed', borderColor: '#d55006', color: '#d55006' }
                          : { borderColor: '#e5e7eb', color: '#6b7280', backgroundColor: '#fff' }
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {/* Busca em vez de dropdown: a base tem mais de mil corretores, e rolar uma
                    lista desse tamanho dentro de um modal não é usável. */}
                <input
                  type="text"
                  className={`form-input ${errors.vinculos ? 'border-red-400' : ''}`}
                  placeholder={
                    form.vinculoTipo === 'imobiliaria'
                      ? 'Buscar imobiliária pelo nome...'
                      : 'Buscar corretor pelo nome...'
                  }
                  value={buscaVinculo}
                  onChange={(ev) => setBuscaVinculo(ev.target.value)}
                />

                {buscaVinculo.trim() && (
                  <div
                    className="mt-1 border rounded-lg overflow-y-auto bg-white"
                    style={{ borderColor: '#e5e7eb', maxHeight: 200 }}
                  >
                    {resultadosVinculo.visiveis.map((nome) => (
                      <button
                        key={nome}
                        type="button"
                        onClick={() => { adicionarVinculo({ tipo: form.vinculoTipo, nome }); setBuscaVinculo(''); }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-orange-50 transition-colors"
                      >
                        {nome}
                      </button>
                    ))}

                    {resultadosVinculo.visiveis.length === 0 && (
                      <p className="px-3 py-2 text-sm text-gray-400">
                        Nenhum{form.vinculoTipo === 'imobiliaria' ? 'a imobiliária' : ' corretor'} com esse nome.
                      </p>
                    )}

                    {resultadosVinculo.total > resultadosVinculo.visiveis.length && (
                      <p className="px-3 py-1.5 text-[11px] text-gray-400 border-t" style={{ borderColor: '#f1f5f9' }}>
                        e mais {resultadosVinculo.total - resultadosVinculo.visiveis.length} — refine a busca.
                      </p>
                    )}
                  </div>
                )}

                {/* Não achou? Cadastra aqui mesmo. O modal abre POR CIMA deste formulário e,
                    ao salvar, o registro novo já entra como vínculo — nada do que foi
                    preenchido na rodada se perde. */}
                <button
                  type="button"
                  onClick={() => setModalCadastro(form.vinculoTipo)}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                  style={{ color: '#d55006' }}
                >
                  <Plus size={12} />
                  {form.vinculoTipo === 'imobiliaria'
                    ? 'Não encontrou? Cadastrar nova imobiliária'
                    : 'Não encontrou? Cadastrar novo corretor'}
                </button>

                {form.vinculos.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {form.vinculos.map((v, i) => (
                      <span
                        key={`${v.tipo}:${v.nome}`}
                        className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg text-xs font-semibold border"
                        style={{ backgroundColor: '#fff7ed', borderColor: '#f3d5bd', color: '#9a3412' }}
                        title={v.tipo === 'imobiliaria' ? 'Imobiliária' : 'Corretor'}
                      >
                        {v.tipo === 'imobiliaria' ? <Building2 size={12} /> : <User size={12} />}
                        {v.nome}
                        {i === 0 && form.vinculos.length > 1 && (
                          <span className="text-[10px] font-bold uppercase opacity-60">principal</span>
                        )}
                        <button
                          type="button"
                          onClick={() => removerVinculo(i)}
                          className="w-5 h-5 rounded flex items-center justify-center hover:bg-orange-200/60"
                          title={`Remover ${v.nome}`}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {errors.vinculos && <p className="text-xs text-red-500 mt-1">{errors.vinculos}</p>}
                {form.vinculos.length > 1 && (
                  <p className="text-[11px] text-gray-400 mt-1">
                    {form.vinculos.length} parceiros vinculados. O primeiro é o principal — é ele que
                    aparece nas listagens e nos avisos.
                  </p>
                )}
                </>
                )}
              </div>
              <div>
                <FormLabel>Responsável (imobiliária)</FormLabel>
                <input className="form-input" value={form.responsavelImobiliaria} onChange={(ev) => set('responsavelImobiliaria', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Gerente de Vendas Internas</FormLabel>
                <input className="form-input" value={form.gerenteVendasInternas} onChange={(ev) => set('gerenteVendasInternas', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Solicitante (Relacionamento)</FormLabel>
                <input className="form-input" value={form.solicitanteRelacionamento} onChange={(ev) => set('solicitanteRelacionamento', ev.target.value)} />
              </div>
            </div>
          </FormSection>

          {/* 1. Dados do parceiro */}
          <CollapsibleSection title="1. Dados do parceiro (Imobiliária)" defaultOpen={Boolean(rodada)}>
            <div>
              <FormLabel>Endereço</FormLabel>
              <input className="form-input" value={form.parceiroEndereco} onChange={(ev) => set('parceiroEndereco', ev.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Perfil da imobiliária</FormLabel>
                <select className="form-input" value={form.parceiroPerfil} onChange={(ev) => set('parceiroPerfil', ev.target.value as PerfilImobiliaria | '')}>
                  <option value="">Selecionar...</option>
                  {PERFIL_IMOBILIARIA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <FormLabel>Histórico com a Phacz</FormLabel>
                <select className="form-input" value={form.parceiroHistorico} onChange={(ev) => set('parceiroHistorico', ev.target.value as HistoricoParceria | '')}>
                  <option value="">Selecionar...</option>
                  {HISTORICO_PARCERIA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>
            <div>
              <FormLabel>Já participou de ação anterior?</FormLabel>
              <SimNaoPills value={form.parceiroParticipouAcaoAnterior} onChange={(v) => set('parceiroParticipouAcaoAnterior', v)} />
            </div>
            {form.parceiroParticipouAcaoAnterior && (
              <div>
                <FormLabel>Quando</FormLabel>
                <input className="form-input" placeholder="Data ou descrição" value={form.parceiroParticipouQuando} onChange={(ev) => set('parceiroParticipouQuando', ev.target.value)} />
              </div>
            )}
            <div>
              <FormLabel>Resumo do relacionamento (últimos 90 dias)</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 72 }} value={form.parceiroResumoRelacionamento} onChange={(ev) => set('parceiroResumoRelacionamento', ev.target.value)} />
            </div>
          </CollapsibleSection>

          {/* 2. Corretores envolvidos e time Phacz */}
          <CollapsibleSection title="2. Corretores envolvidos e time Phacz" defaultOpen={Boolean(rodada)}>
            <p className="text-xs font-bold uppercase tracking-widest text-gray-400">2.1 Corretores/convidados da imobiliária</p>
            <div ref={fieldRef('corretoresConvidados')} className="space-y-2">
              {form.corretoresConvidados.map((row, index) => (
                <div key={row._key} className="p-3 rounded-lg border space-y-2" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input className="form-input" placeholder="Nome" value={row.nome} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { nome: ev.target.value })} />
                    <input className="form-input" placeholder="CRECI" value={row.creci} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { creci: ev.target.value })} />
                    <input className="form-input" placeholder="Cargo/Perfil" value={row.cargo} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { cargo: ev.target.value })} />
                    <select className="form-input" value={row.potencial} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { potencial: ev.target.value })}>
                      <option value="">Potencial...</option>
                      <option value="A">A</option>
                      <option value="B">B</option>
                      <option value="C">C</option>
                    </select>
                    <input className="form-input" placeholder="Contato" value={row.contato} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { contato: ev.target.value })} />
                    <input className="form-input" placeholder="Observações" value={row.observacoes} onChange={(ev) => updateRow(setForm, 'corretoresConvidados', index, { observacoes: ev.target.value })} />
                  </div>
                  <RemoveRowButton onClick={() => removeRow(setForm, 'corretoresConvidados', index)} label="Remover corretor" />
                </div>
              ))}
            </div>
            <AddRowButton label="Adicionar corretor" onClick={() => setForm((f) => ({ ...f, corretoresConvidados: [...f.corretoresConvidados, { _key: uuid(), nome: '', creci: '', cargo: '', potencial: '', contato: '', observacoes: '' }] }))} />

            <p className="text-xs font-bold uppercase tracking-widest text-gray-400 pt-2">2.2 Equipe Phacz envolvida</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Apoios (Marketing / Operações / Diretoria)</FormLabel>
                <input className="form-input" value={form.equipeApoios} onChange={(ev) => set('equipeApoios', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Quem estará presente (nomes)</FormLabel>
                <input className="form-input" value={form.equipePresentes} onChange={(ev) => set('equipePresentes', ev.target.value)} />
              </div>
            </div>
          </CollapsibleSection>

          {/* 3. Objetivo */}
          <CollapsibleSection title="3. Objetivo, intenção e justificativa" defaultOpen={Boolean(rodada)}>
            <div>
              <FormLabel>Intenção principal</FormLabel>
              <select className="form-input" value={form.intencaoPrincipal} onChange={(ev) => set('intencaoPrincipal', ev.target.value as IntencaoPrincipal | '')}>
                <option value="">Selecionar...</option>
                {INTENCAO_PRINCIPAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <FormLabel>Justificativa estratégica (por quê)</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 72 }} value={form.justificativaEstrategica} onChange={(ev) => set('justificativaEstrategica', ev.target.value)} />
            </div>
          </CollapsibleSection>

          {/* 4. Público-alvo, expectativa e metas */}
          <CollapsibleSection title="4. Público-alvo, expectativa e metas (KPIs)" defaultOpen>
            <div>
              <FormLabel>Público esperado</FormLabel>
              <MultiSelectPills options={PUBLICO_ESPERADO_OPTIONS} value={form.publicoEsperado} onChange={(v) => set('publicoEsperado', v)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Quantidade estimada de participantes</FormLabel>
                <input type="number" min={0} className="form-input" value={form.quantidadeEstimadaParticipantes} onChange={(ev) => set('quantidadeEstimadaParticipantes', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Detalhamento (opcional)</FormLabel>
                <input className="form-input" placeholder='Ex: "10 clientes (5 casais)"' value={form.quantidadeEstimadaDetalhe} onChange={(ev) => set('quantidadeEstimadaDetalhe', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Ticket médio do público (R$)</FormLabel>
                <input className="form-input" placeholder="R$ 0,00" value={form.perfilPublicoTicketMedio} onChange={(ev) => set('perfilPublicoTicketMedio', maskCurrencyBRLInput(ev.target.value))} />
              </div>
              <div>
                <FormLabel>Carteira</FormLabel>
                <select className="form-input" value={form.perfilPublicoCarteira} onChange={(ev) => set('perfilPublicoCarteira', ev.target.value as CarteiraPublico | '')}>
                  <option value="">Selecionar...</option>
                  {CARTEIRA_PUBLICO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>
            <div>
              <FormLabel>Empreendimento(s) em foco</FormLabel>
              {empreendimentosOptions.length === 0 ? (
                <p className="text-xs text-gray-400">Nenhum empreendimento cadastrado ainda.</p>
              ) : (
                <MultiSelectPills
                  options={empreendimentosOptions.map((e) => ({ value: e.id, label: e.nome }))}
                  value={form.empreendimentoIds}
                  onChange={(v) => set('empreendimentoIds', v)}
                />
              )}
            </div>
            <div>
              <FormLabel>Perfil dos clientes (profissão/segmento)</FormLabel>
              <input className="form-input" value={form.perfilClientesSegmento} onChange={(ev) => set('perfilClientesSegmento', ev.target.value)} />
            </div>
            {/* A ref é o que faz o botão "Cadastrar" rolar até aqui. Sem ela, quem só tinha
                esta pendência clicava no botão e não via nada acontecer — o erro aparecia
                nesta seção, fora da vista de quem já tinha rolado o formulário todo. */}
            <div ref={fieldRef('metaMinima')}>
              <FormLabel required>Meta mínima obrigatória</FormLabel>
              <p className="text-xs text-gray-400 mb-1.5">Basta preencher um dos três.</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input type="number" min={0} className={`form-input ${errors.metaMinima ? 'border-red-400' : ''}`} placeholder="Nº participantes" value={form.metaMinParticipantes} onChange={(ev) => { set('metaMinParticipantes', ev.target.value); clearError('metaMinima'); }} />
                <input type="number" min={0} className={`form-input ${errors.metaMinima ? 'border-red-400' : ''}`} placeholder="Nº agendamentos" value={form.metaMinAgendamentos} onChange={(ev) => { set('metaMinAgendamentos', ev.target.value); clearError('metaMinima'); }} />
                <input type="number" min={0} className={`form-input ${errors.metaMinima ? 'border-red-400' : ''}`} placeholder="Nº vendas" value={form.metaMinVendas} onChange={(ev) => { set('metaMinVendas', ev.target.value); clearError('metaMinima'); }} />
              </div>
              {errors.metaMinima && <p className="text-xs text-red-500 mt-1">{errors.metaMinima}</p>}
            </div>
            <div>
              <FormLabel>VGV potencial estimado para a ação</FormLabel>
              <input className="form-input" placeholder="R$ 0,00" value={form.vgvPotencialEstimado} onChange={(ev) => set('vgvPotencialEstimado', maskCurrencyBRLInput(ev.target.value))} />
            </div>
          </CollapsibleSection>

          {/* 5. Detalhamento do evento/atividade */}
          <CollapsibleSection title="5. Detalhamento do evento/atividade" defaultOpen={Boolean(rodada)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Data</FormLabel>
                <input type="date" className="form-input" value={form.eventoData} onChange={(ev) => set('eventoData', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Horário</FormLabel>
                <input className="form-input" placeholder="Ex: 14h às 18h" value={form.eventoHorario} onChange={(ev) => set('eventoHorario', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Local (nome)</FormLabel>
                <input className="form-input" value={form.eventoLocalNome} onChange={(ev) => set('eventoLocalNome', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Local (endereço)</FormLabel>
                <input className="form-input" value={form.eventoLocalEndereco} onChange={(ev) => set('eventoLocalEndereco', ev.target.value)} />
              </div>
            </div>
            <div>
              <FormLabel>Agenda/roteiro</FormLabel>
              <div className="space-y-2">
                {form.eventoAgendaRoteiro.map((row, index) => (
                  <div key={row._key} className="flex items-center gap-2">
                    <input
                      className="form-input"
                      placeholder={`Bloco ${index + 1}`}
                      value={row.texto}
                      onChange={(ev) => updateRow(setForm, 'eventoAgendaRoteiro', index, { texto: ev.target.value })}
                    />
                    <button type="button" onClick={() => removeRow(setForm, 'eventoAgendaRoteiro', index)} className="w-9 h-9 flex-shrink-0 rounded-lg flex items-center justify-center text-gray-400 hover:text-red-500">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <AddRowButton label="Adicionar bloco" onClick={() => setForm((f) => ({ ...f, eventoAgendaRoteiro: [...f.eventoAgendaRoteiro, { _key: uuid(), texto: '' }] }))} />
            </div>
            <div>
              <FormLabel>Abordagem comercial</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 72 }} value={form.eventoAbordagemComercial} onChange={(ev) => set('eventoAbordagemComercial', ev.target.value)} />
            </div>
          </CollapsibleSection>

          {/* 6. Materiais e estrutura */}
          <CollapsibleSection title="6. Materiais e estrutura" defaultOpen={Boolean(rodada)}>
            <div>
              <FormLabel>Materiais comerciais</FormLabel>
              <MultiSelectPills options={MATERIAL_COMERCIAL_OPTIONS} value={form.materiaisComerciais} onChange={(v) => set('materiaisComerciais', v)} />
            </div>
            <div>
              <FormLabel>Estrutura e operação</FormLabel>
              <MultiSelectPills options={ESTRUTURA_OPERACAO_OPTIONS} value={form.estruturaOperacao} onChange={(v) => set('estruturaOperacao', v)} />
            </div>
            {form.estruturaOperacao.includes('brindes') && (
              <div>
                <FormLabel>Quais brindes?</FormLabel>
                <input className="form-input" placeholder="Ex: Canetas, blocos, copos, bonés" value={form.brindesDescricao} onChange={(ev) => set('brindesDescricao', ev.target.value)} />
              </div>
            )}
          </CollapsibleSection>

          {/* 7. Orçamento previsto */}
          <CollapsibleSection title="7. Orçamento previsto" defaultOpen={Boolean(rodada)}>
            <div className="space-y-3">
              {form.orcamentoItens.map((row, index) => (
                <OrcamentoItemEditor key={row._key} row={row} onUpdate={(patch) => updateRow(setForm, 'orcamentoItens', index, patch)} onRemove={() => removeRow(setForm, 'orcamentoItens', index)} />
              ))}
            </div>
            <AddRowButton
              label="Adicionar item de orçamento"
              onClick={() => setForm((f) => ({
                ...f,
                orcamentoItens: [...f.orcamentoItens, {
                  _key: uuid(), categoria: 'deslocamento', descricao: '', valor: '', fornecedor: '', contato: '', cnpj: '',
                  pago: false, periodoInicio: '', periodoFim: '', nomeReserva: '', numeroQuartos: '', anexosUrls: [], uploading: false,
                }],
              }))}
            />
            <div>
              <FormLabel>Reserva/contingência para imprevistos (%)</FormLabel>
              <input type="number" min={0} max={100} className="form-input" value={form.orcamentoReservaContingenciaPercentual} onChange={(ev) => set('orcamentoReservaContingenciaPercentual', ev.target.value)} />
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: '#fff7ed' }}>
              <span className="text-sm font-bold text-gray-700">Total do orçamento (somado automaticamente)</span>
              <span className="text-base font-bold" style={{ color: '#d55006' }}>{formatCurrencyBRL(orcamentoTotal)}</span>
            </div>
          </CollapsibleSection>

          {/* 8. Responsabilidades e prazos */}
          <CollapsibleSection title="8. Responsabilidades e prazos" defaultOpen={Boolean(rodada)}>
            <div ref={fieldRef('entregas')} className="space-y-2">
              {form.entregas.map((row, index) => (
                <div key={row._key} className="p-3 rounded-lg border grid grid-cols-1 sm:grid-cols-4 gap-2 items-start" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
                  <input className="form-input sm:col-span-2" placeholder="Descrição da entrega" value={row.descricao} onChange={(ev) => updateRow(setForm, 'entregas', index, { descricao: ev.target.value })} />
                  <select className="form-input" value={row.responsavel} onChange={(ev) => updateRow(setForm, 'entregas', index, { responsavel: ev.target.value as ResponsavelEntrega })}>
                    {RESPONSAVEL_ENTREGA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <select className="form-input" value={row.status} onChange={(ev) => updateRow(setForm, 'entregas', index, { status: ev.target.value as StatusEntrega })}>
                    {STATUS_ENTREGA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <input type="date" className="form-input" value={row.prazo} onChange={(ev) => updateRow(setForm, 'entregas', index, { prazo: ev.target.value })} />
                  <div className="sm:col-span-3 flex justify-end">
                    <RemoveRowButton onClick={() => removeRow(setForm, 'entregas', index)} label="Remover entrega" />
                  </div>
                </div>
              ))}
            </div>
            <AddRowButton label="Adicionar entrega" onClick={() => setForm((f) => ({ ...f, entregas: [...f.entregas, { _key: uuid(), descricao: '', responsavel: 'phacz', prazo: '', status: 'pendente' }] }))} />
          </CollapsibleSection>

          {/* 9. Convites, confirmações e follow-up */}
          <CollapsibleSection title="9. Convites, confirmações e follow-up" defaultOpen={Boolean(rodada)}>
            <div>
              <FormLabel>Como serão feitos os convites</FormLabel>
              <MultiSelectPills options={COMO_CONVITE_OPTIONS} value={form.comoConvites} onChange={(v) => set('comoConvites', v)} />
              <input className="form-input mt-2" placeholder="Observações" value={form.comoConvitesObs} onChange={(ev) => set('comoConvitesObs', ev.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Data limite para confirmação (RSVP)</FormLabel>
                <input type="date" className="form-input" value={form.rsvpDataLimite} onChange={(ev) => set('rsvpDataLimite', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Responsável por confirmações</FormLabel>
                <input className="form-input" value={form.rsvpResponsavel} onChange={(ev) => set('rsvpResponsavel', ev.target.value)} />
              </div>
            </div>

            <p className="text-xs font-bold uppercase tracking-widest text-gray-400 pt-2">Pós-evento (obrigatório)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Prazo p/ enviar material/agradecimento</FormLabel>
                <input type="date" className="form-input" value={form.posEventoPrazoMaterial} onChange={(ev) => set('posEventoPrazoMaterial', ev.target.value)} />
              </div>
              <div>
                <FormLabel>Prazo p/ registrar no CRM (participantes + notas)</FormLabel>
                <input type="date" className="form-input" value={form.posEventoPrazoRegistroCrm} onChange={(ev) => set('posEventoPrazoRegistroCrm', ev.target.value)} />
              </div>
            </div>
            <div>
              <FormLabel>Próximos passos</FormLabel>
              <MultiSelectPills options={PROXIMO_PASSO_OPTIONS} value={form.posEventoProximosPassos} onChange={(v) => set('posEventoProximosPassos', v)} />
            </div>

            <p className="text-xs font-bold uppercase tracking-widest text-gray-400 pt-2">Lista de convidados</p>
            {/* O ref é obrigatório: a chave 'convidados' é usada em camposFaltando, e sem ele a
                rolagem até o erro vira um no-op silencioso — foi assim que o campo de meta
                mínima deixou este formulário mudo. */}
            <div ref={fieldRef('convidados')} className="space-y-2">
              {form.convidados.map((row, index) => (
                <div key={row._key} className="p-3 rounded-lg border space-y-2" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input className="form-input" placeholder="Nome" value={row.nome} onChange={(ev) => updateRow(setForm, 'convidados', index, { nome: ev.target.value })} />
                    <input className="form-input" placeholder="Perfil" value={row.perfil} onChange={(ev) => updateRow(setForm, 'convidados', index, { perfil: ev.target.value })} />
                  </div>
                  {/* Contato: um dos dois basta. A borda vermelha marca a linha exata quando
                      nenhum foi preenchido — numa lista de dez, dizer "falta contato" sem
                      apontar qual obrigaria a conferir um por um. */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      className={`form-input ${convidadosSemContato.includes(index) ? 'border-red-400' : ''}`}
                      placeholder="E-mail"
                      value={row.email}
                      onChange={(ev) => updateRow(setForm, 'convidados', index, { email: ev.target.value })}
                    />
                    <input
                      className={`form-input ${convidadosSemContato.includes(index) ? 'border-red-400' : ''}`}
                      placeholder="Telefone"
                      value={row.telefone}
                      onChange={(ev) => updateRow(setForm, 'convidados', index, { telefone: ev.target.value })}
                    />
                  </div>
                  {convidadosSemContato.includes(index) && (
                    <p className="text-xs text-red-500">Informe e-mail ou telefone deste convidado.</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                    <label className="flex items-center gap-2 text-xs text-gray-600">
                      <input type="checkbox" checked={row.jaConheceLitoral} onChange={(ev) => updateRow(setForm, 'convidados', index, { jaConheceLitoral: ev.target.checked })} />
                      Já conhece o litoral
                    </label>
                    <label className="flex items-center gap-2 text-xs text-gray-600">
                      <input type="checkbox" checked={row.possuiOutrosImoveis} onChange={(ev) => updateRow(setForm, 'convidados', index, { possuiOutrosImoveis: ev.target.checked })} />
                      Possui outros imóveis
                    </label>
                    <select className="form-input" value={row.investimentoOuMoradia} onChange={(ev) => updateRow(setForm, 'convidados', index, { investimentoOuMoradia: ev.target.value as InvestimentoOuMoradia | '' })}>
                      <option value="">Investimento ou moradia?</option>
                      {INVESTIMENTO_OU_MORADIA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <RemoveRowButton onClick={() => removeRow(setForm, 'convidados', index)} label="Remover convidado" />
                </div>
              ))}
            </div>
            <AddRowButton label="Adicionar convidado" onClick={() => setForm((f) => ({ ...f, convidados: [...f.convidados, { _key: uuid(), nome: '', perfil: '', email: '', telefone: '', jaConheceLitoral: false, possuiOutrosImoveis: false, investimentoOuMoradia: '' }] }))} />

            <p className="text-xs font-bold uppercase tracking-widest text-gray-400 pt-2">Agenda de visitas</p>
            <FormLabel>Já há visitas agendadas?</FormLabel>
            <SimNaoPills value={form.possuiVisitasAgendadas} onChange={(v) => set('possuiVisitasAgendadas', v ?? false)} />
            {form.possuiVisitasAgendadas && (
              <div ref={fieldRef('visitasAgendadas')} className="space-y-2 pt-1">
                {form.visitasAgendadas.map((row, index) => (
                  <div key={row._key} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input className="form-input" placeholder="Cliente/Imobiliária" value={row.clienteOuImobiliaria} onChange={(ev) => updateRow(setForm, 'visitasAgendadas', index, { clienteOuImobiliaria: ev.target.value })} />
                    <input className="form-input" placeholder="Horário" value={row.horario} onChange={(ev) => updateRow(setForm, 'visitasAgendadas', index, { horario: ev.target.value })} />
                    <input className="form-input" placeholder="Local" value={row.local} onChange={(ev) => updateRow(setForm, 'visitasAgendadas', index, { local: ev.target.value })} />
                    <button type="button" onClick={() => removeRow(setForm, 'visitasAgendadas', index)} className="w-9 h-9 flex-shrink-0 rounded-lg flex items-center justify-center text-gray-400 hover:text-red-500 self-center">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                <AddRowButton label="Adicionar visita" onClick={() => setForm((f) => ({ ...f, visitasAgendadas: [...f.visitasAgendadas, { _key: uuid(), clienteOuImobiliaria: '', horario: '', local: '' }] }))} />
              </div>
            )}
          </CollapsibleSection>

          {/* 10. Riscos, dependências e plano B */}
          <CollapsibleSection title="10. Riscos, dependências e plano B" defaultOpen={Boolean(rodada)}>
            <div>
              <FormLabel>Riscos principais</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 64 }} value={form.riscosPrincipais} onChange={(ev) => set('riscosPrincipais', ev.target.value)} />
            </div>
            <div>
              <FormLabel>Mitigação (como reduzir riscos)</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 64 }} value={form.mitigacaoRiscos} onChange={(ev) => set('mitigacaoRiscos', ev.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Plano B</FormLabel>
                <select className="form-input" value={form.planoB} onChange={(ev) => set('planoB', ev.target.value as PlanoB | '')}>
                  <option value="">Selecionar...</option>
                  {PLANO_B_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <FormLabel>Detalhes</FormLabel>
                <input className="form-input" value={form.planoBDetalhes} onChange={(ev) => set('planoBDetalhes', ev.target.value)} />
              </div>
            </div>
          </CollapsibleSection>

          {/* 11. Parecer de viabilidade */}
          <CollapsibleSection title="11. Parecer de viabilidade (decisão da gestora)" defaultOpen={Boolean(rodada)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FormLabel>Potencial de retorno</FormLabel>
                <select className="form-input" value={form.potencialRetorno} onChange={(ev) => set('potencialRetorno', ev.target.value as PotencialRetorno | '')}>
                  <option value="">Selecionar...</option>
                  {POTENCIAL_RETORNO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <FormLabel>Prioridade no trimestre</FormLabel>
                <select className="form-input" value={form.prioridadeTrimestre} onChange={(ev) => set('prioridadeTrimestre', ev.target.value as PrioridadeTrimestre | '')}>
                  <option value="">Selecionar...</option>
                  {PRIORIDADE_TRIMESTRE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>
            <div>
              <FormLabel>Comentário final do solicitante</FormLabel>
              <textarea className="form-input resize-none" style={{ minHeight: 64 }} value={form.comentarioFinalSolicitante} onChange={(ev) => set('comentarioFinalSolicitante', ev.target.value)} />
            </div>
            <div>
              <FormLabel>Recomendação</FormLabel>
              <select className="form-input" value={form.recomendacao} onChange={(ev) => set('recomendacao', ev.target.value as Recomendacao | '')}>
                <option value="">Selecionar...</option>
                {RECOMENDACAO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </CollapsibleSection>

          {submitError && <p className="text-xs text-red-500">{submitError}</p>}
        </div>

        {/* Footer */}
        <div className="border-t bg-gray-50 rounded-b-2xl flex-shrink-0" style={{ borderColor: '#e5e7eb' }}>
          {/* O que falta fica à vista ANTES de clicar, e não só depois. O formulário tem onze
              seções: descobrir a pendência só no clique custa uma rolagem inteira. */}
          {!isReadOnly && !podeSalvar && (
            <div
              className="px-4 sm:px-6 pt-3 pb-1 text-xs flex items-start gap-2"
              style={{ color: '#92400e' }}
            >
              <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
              <p>
                Para cadastrar, {camposFaltando.length === 1 ? 'falta' : 'faltam'}:{' '}
                {camposFaltando.map((c, i) => (
                  <span key={c.chave}>
                    {i > 0 && ', '}
                    <button
                      type="button"
                      onClick={() => fieldRefs.current[c.chave]?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                      className="font-bold underline hover:opacity-80"
                    >
                      {c.rotulo}
                    </button>
                  </span>
                ))}
              </p>
            </div>
          )}

          <div className="flex items-center gap-3 px-4 sm:px-6 py-4">
            <button onClick={tentarFechar} className="px-5 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-200 transition-colors">
              {isReadOnly ? 'Fechar' : 'Cancelar'}
            </button>
            {!isReadOnly && (
              <button
                onClick={handleSubmit}
                // `aria-disabled` em vez de `disabled`: o botão continua clicável de propósito.
                // Botão desabilitado de verdade não dispara evento nenhum, e aí o clique de
                // quem não entendeu por que não salva cairia no vazio — que é exatamente o que
                // aconteceu aqui. Clicando, o toast diz o que falta e a tela rola até o campo.
                aria-disabled={!podeSalvar}
                disabled={submitting}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold text-white transition-colors disabled:opacity-60"
                style={{
                  backgroundColor: '#d55006',
                  opacity: podeSalvar ? 1 : 0.5,
                  cursor: podeSalvar ? 'pointer' : 'not-allowed',
                }}
              >
                {submitting ? 'Salvando...' : rodada ? 'Salvar alterações' : 'Cadastrar Rodada'}
                {!submitting && <ChevronRight size={16} />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Cadastro de parceiro sem sair daqui. São os MESMOS modais usados nas telas de
          Imobiliárias e do Pipeline — não há uma segunda versão para manter. Vêm por cima
          (z-70 contra o z-60 deste) e, ao salvar, o registro novo já entra como vínculo.
          O formulário da rodada continua montado atrás, com tudo preenchido. */}
      {modalCadastro === 'imobiliaria' && (
        <ImobiliariaFormModal
          onClose={() => setModalCadastro(null)}
          onCreated={(nome) => { adicionarVinculo({ tipo: 'imobiliaria', nome }); setBuscaVinculo(''); }}
          zIndex={70}
        />
      )}
      {modalCadastro === 'corretor' && (
        <NewCorretorModal
          onClose={() => setModalCadastro(null)}
          onCreated={(nome) => { adicionarVinculo({ tipo: 'corretor', nome }); setBuscaVinculo(''); }}
          zIndex={70}
        />
      )}

      {/* Fechar com coisa preenchida não descarta em silêncio. As três saídas são explícitas —
          não há como perder o trabalho sem ter dito que queria. */}
      {confirmandoRascunho && (
        <div
          className="fixed inset-0 flex items-center justify-center modal-backdrop"
          style={{ backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 75 }}
          onClick={(ev) => { if (ev.target === ev.currentTarget) setConfirmandoRascunho(false); }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-2 sm:mx-4 flex flex-col">
            <div className="flex items-center gap-3 px-4 sm:px-6 py-4 sm:py-5 border-b" style={{ borderColor: '#e5e7eb' }}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#eff6ff' }}>
                <FileText size={18} style={{ color: '#1d4ed8' }} />
              </div>
              <h2 className="font-questrial font-bold text-lg text-gray-900">Guardar como rascunho?</h2>
            </div>

            <div className="px-4 sm:px-6 py-4 sm:py-5">
              <p className="text-sm text-gray-600">
                Você preencheu dados que ainda não foram cadastrados. Guardando o rascunho, eles
                voltam na próxima vez que você abrir uma rodada nova — não precisa digitar de novo.
              </p>
              <p className="text-xs text-gray-400 mt-2">
                O rascunho fica guardado neste navegador e some quando a rodada for cadastrada.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 px-4 sm:px-6 py-4 border-t bg-gray-50 rounded-b-2xl" style={{ borderColor: '#e5e7eb' }}>
              <button
                type="button"
                onClick={() => setConfirmandoRascunho(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-200 transition-colors"
              >
                Continuar editando
              </button>
              <button
                type="button"
                onClick={descartarESair}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50 transition-colors"
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={guardarRascunhoESair}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white transition-colors hover:opacity-90"
                style={{ backgroundColor: '#d55006' }}
              >
                Guardar rascunho
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Helpers genéricos para as listas repetíveis ──────────────────────

type ArrayFields = 'corretoresConvidados' | 'orcamentoItens' | 'entregas' | 'convidados' | 'visitasAgendadas' | 'eventoAgendaRoteiro';

function updateRow<K extends ArrayFields>(
  setForm: React.Dispatch<React.SetStateAction<FormState>>,
  key: K,
  index: number,
  patch: Partial<FormState[K][number]>
) {
  setForm((f) => ({
    ...f,
    [key]: (f[key] as FormState[K]).map((item, i) => (i === index ? { ...item, ...patch } : item)),
  }));
}

function removeRow<K extends ArrayFields>(setForm: React.Dispatch<React.SetStateAction<FormState>>, key: K, index: number) {
  setForm((f) => ({ ...f, [key]: (f[key] as FormState[K]).filter((_, i) => i !== index) }));
}

// ── Subcomponentes de UI ──────────────────────────────────────────────

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-3">{title}</h3>
      <div className="p-4 rounded-xl border space-y-3" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
        {children}
      </div>
    </div>
  );
}

function CollapsibleSection({ title, defaultOpen, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  return (
    <div className="rounded-xl border overflow-hidden" style={{ borderColor: '#e5e7eb' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50 transition-colors"
      >
        <p className="text-sm font-bold text-gray-800">{title}</p>
        {open ? <ChevronUp size={16} className="text-gray-400 flex-shrink-0" /> : <ChevronDown size={16} className="text-gray-400 flex-shrink-0" />}
      </button>
      {open && <div className="px-4 pb-4 pt-3 space-y-3 border-t" style={{ borderColor: '#f3f4f6', backgroundColor: '#fafafa' }}>{children}</div>}
    </div>
  );
}

function FormLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="text-xs font-semibold text-gray-600 mb-1 block">
      {children}
      {required && <span className="text-red-400 ml-0.5">*</span>}
    </label>
  );
}

function MultiSelectPills<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[];
  value: T[];
  onChange: (v: T[]) => void;
}) {
  function toggle(v: T) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = value.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => toggle(opt.value)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
            style={active ? { backgroundColor: '#fff7ed', borderColor: '#d55006', color: '#d55006' } : { borderColor: '#e5e7eb', color: '#6b7280', backgroundColor: '#fff' }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function SimNaoPills({ value, onChange }: { value: boolean | null; onChange: (v: boolean | null) => void }) {
  return (
    <div className="flex items-center gap-2">
      {[{ v: true, label: 'Sim' }, { v: false, label: 'Não' }].map((opt) => (
        <button
          key={String(opt.v)}
          type="button"
          onClick={() => onChange(value === opt.v ? null : opt.v)}
          className="px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors"
          style={value === opt.v ? { backgroundColor: '#fff7ed', borderColor: '#d55006', color: '#d55006' } : { borderColor: '#e5e7eb', color: '#6b7280', backgroundColor: '#fff' }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function AddRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-dashed hover:border-orange-300 hover:text-orange-600 transition-colors"
      style={{ borderColor: '#d1d5db', color: '#6b7280' }}
    >
      <Plus size={13} /> {label}
    </button>
  );
}

function RemoveRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1 text-xs font-semibold text-gray-400 hover:text-red-500 transition-colors">
      <Trash2 size={12} /> {label}
    </button>
  );
}

/** Último pedaço da URL do anexo, só para dar ao link um rótulo melhor que a URL inteira. */
function nomeDoArquivo(url: string): string {
  try {
    const caminho = new URL(url, window.location.origin).pathname;
    return decodeURIComponent(caminho.split('/').pop() || 'Anexo enviado');
  } catch {
    return 'Anexo enviado';
  }
}

function OrcamentoItemEditor({ row, onUpdate, onRemove }: {
  row: OrcamentoItemRow;
  onUpdate: (patch: Partial<OrcamentoItemRow>) => void;
  onRemove: () => void;
}) {
  const [erroUpload, setErroUpload] = useState('');

  /** Sobe os arquivos escolhidos e ACRESCENTA ao que o item já tem, em vez de substituir. */
  async function handleUploadAnexos(files: File[]) {
    setErroUpload('');
    onUpdate({ uploading: true });
    try {
      // Em série, e não em paralelo: o upload concorrente de vários arquivos grandes é o tipo
      // de coisa que derruba a requisição inteira e faz a pessoa perder todos de uma vez.
      const novas: string[] = [];
      for (const file of files) {
        const { url } = await rodadasApi.uploadAsset(file);
        novas.push(url);
      }
      onUpdate({ anexosUrls: [...row.anexosUrls, ...novas], uploading: false });
    } catch (err) {
      // Antes a falha era engolida: o "Enviando..." sumia e nada aparecia, então dava pra
      // salvar a rodada achando que o arquivo tinha subido.
      onUpdate({ uploading: false });
      setErroUpload(err instanceof ApiError ? err.message : 'Não foi possível enviar o(s) arquivo(s). Tente novamente.');
    }
  }

  return (
    <div className="p-3 rounded-lg border space-y-2" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select className="form-input" value={row.categoria} onChange={(ev) => onUpdate({ categoria: ev.target.value as CategoriaOrcamento })}>
          {CATEGORIA_ORCAMENTO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <input className="form-input sm:col-span-2" placeholder="Descrição (ex: Passagens, Hotel, Buffet...)" value={row.descricao} onChange={(ev) => onUpdate({ descricao: ev.target.value })} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <input className="form-input" placeholder="R$ 0,00" value={row.valor} onChange={(ev) => onUpdate({ valor: maskCurrencyBRLInput(ev.target.value) })} />
        <input className="form-input" placeholder="Fornecedor" value={row.fornecedor} onChange={(ev) => onUpdate({ fornecedor: ev.target.value })} />
        <input className="form-input" placeholder="Contato" value={row.contato} onChange={(ev) => onUpdate({ contato: ev.target.value })} />
        <input className="form-input" placeholder="CNPJ" value={row.cnpj} onChange={(ev) => onUpdate({ cnpj: ev.target.value })} />
      </div>

      {row.categoria === 'hospedagem' && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input type="date" className="form-input" title="Período início" value={row.periodoInicio} onChange={(ev) => onUpdate({ periodoInicio: ev.target.value })} />
          <input type="date" className="form-input" title="Período fim" value={row.periodoFim} onChange={(ev) => onUpdate({ periodoFim: ev.target.value })} />
          <input className="form-input" placeholder="Nome da reserva" value={row.nomeReserva} onChange={(ev) => onUpdate({ nomeReserva: ev.target.value })} />
          <input type="number" min={0} className="form-input" placeholder="Nº de quartos" value={row.numeroQuartos} onChange={(ev) => onUpdate({ numeroQuartos: ev.target.value })} />
        </div>
      )}

      {/* Anexo vale para QUALQUER item do orçamento — nota fiscal, orçamento do fornecedor,
          comprovante. Antes só aparecia em "Evento e estrutura", então os outros itens não
          tinham onde anexar nada. */}
      <div>
        <FormLabel>
          {row.categoria === 'evento_estrutura' ? 'Anexos do cardápio selecionado' : 'Anexos (orçamento, nota, comprovante)'}
        </FormLabel>

        {/* Um arquivo por linha, cada um com seu próprio "remover" — o botão "Remover item"
            continua existindo para apagar a linha inteira do orçamento. */}
        {row.anexosUrls.length > 0 && (
          <div className="space-y-1.5 mb-2">
            {row.anexosUrls.map((url, i) => (
              <div
                key={`${url}-${i}`}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border"
                style={{ borderColor: '#e5e7eb', backgroundColor: '#fff' }}
              >
                <Paperclip size={13} style={{ color: '#d55006' }} className="flex-shrink-0" />
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs underline flex-1 min-w-0 truncate"
                  style={{ color: '#d55006' }}
                >
                  {nomeDoArquivo(url)}
                </a>
                <button
                  type="button"
                  onClick={() => onUpdate({ anexosUrls: row.anexosUrls.filter((_, j) => j !== i) })}
                  className="flex items-center gap-1 text-xs font-semibold text-gray-400 hover:text-red-500 transition-colors flex-shrink-0"
                  title="Remover este anexo"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <label
          htmlFor={`orcamento-anexo-${row._key}`}
          className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-dashed text-xs font-semibold cursor-pointer transition-colors hover:border-orange-300 hover:text-orange-600"
          style={{ borderColor: '#d1d5db', color: '#6b7280' }}
        >
          {row.uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          {row.uploading
            ? 'Enviando...'
            : row.anexosUrls.length > 0
              ? 'Anexar mais arquivos'
              : 'Anexar arquivos (PDF/imagem)'}
        </label>

        {erroUpload && <p className="text-xs text-red-500 mt-1">{erroUpload}</p>}

        <input
          id={`orcamento-anexo-${row._key}`}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={row.uploading}
          onChange={(ev) => {
            const files = Array.from(ev.target.files ?? []);
            if (files.length > 0) handleUploadAnexos(files);
            ev.target.value = '';
          }}
        />
      </div>

      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={row.pago} onChange={(ev) => onUpdate({ pago: ev.target.checked })} />
          Pago
        </label>
        <RemoveRowButton onClick={onRemove} label="Remover item" />
      </div>
    </div>
  );
}
