import { create } from 'zustand';
import type {
  Corretor, ClienteFinal, ClienteFinalComContexto, Interacao, TipoInteracao, Proposta, PropostaAnexo, Temperatura, UserProfile, CanalOrigem,
  EmailTemplate, EmailCampaign, ChatMessage, DestinatarioTipo, UserCargo,
  Rodada, RodadaResumo, CreateRodadaPayload, StatusAprovacaoRodada, Notificacao, TipoNotificacao, Empreendimento, CreateEmpreendimentoPayload,
  WhatsappTemplate, WhatsappCampaign,
} from './types';
import {
  authApi, usersApi, corretoresApi, emailApi, iaApi, canaisOrigemApi, companyProfileApi, tiposInteresseApi, imobiliariasApi,
  pushApi, savedSearchesApi, rodadasApi, notificacoesApi, empreendimentosApi, whatsappBroadcastApi,
  type CreateCorretorPayload, type AppUser, type CanalOrigemItem, type CompanyProfile, type TipoInteresseItem, type ImobiliariaItem,
  type CreateImobiliariaPayload,
  type SavedSearchItem,
} from './api/endpoints.js';
import { mapCargoFromApi } from './api/mappers.js';
import { getToken, setToken, clearToken, ApiError } from './api/client.js';
import { isPushSupported, getExistingPushSubscription, subscribeToPush, unsubscribeFromPush } from './push';
import { getDefaultView } from './permissions';
import { diasSemVender } from './utils';
import { clearViewCache } from './lib/viewCache';

// Reexportado por conveniência — NewClienteModal/ClientesView importam este tipo daqui (`from
// '../store'`) desde antes dele existir em types.ts; mora lá agora só pra endpoints.ts poder
// usá-lo também sem criar um import circular (endpoints.ts é importado por este arquivo).
export type { ClienteFinalComContexto };

export type ViewMode =
  | 'pipeline'
  | 'dashboard'
  | 'corretores'
  | 'clientes'
  | 'leads'
  | 'config-usuarios'
  | 'config-empresa'
  | 'config-regras'
  | 'indicadores'
  | 'email-marketing'
  | 'whatsapp-massa'
  | 'phacz-ia'
  | 'rodadas'
  | 'agenda'
  | 'empreendimentos'
  | 'tabelas-empreendimentos'
  | 'historico-acoes'
  | 'sommar'
  | 'inteligencia';

/**
 * Telas que carregam dados de forma assíncrona ao abrir — só nelas o toast de
 * "Carregando informações…" aparece na troca de menu. Cada uma chama `useViewReady(...)`
 * (ver src/navLoading.ts) para dispensar o toast quando o conteúdo está na tela.
 */
const NAV_ASYNC_VIEWS = new Set<ViewMode>([
  'pipeline',
  'dashboard',
  'inteligencia',
  'email-marketing',
  'whatsapp-massa',
  'phacz-ia',
  'rodadas',
  'empreendimentos',
  'tabelas-empreendimentos',
  'agenda',
  'historico-acoes',
  'corretores',
  'clientes',
]);

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error';
}

export type PipelineFunnel = 'todos' | 'pre-atendimento' | 'treinamento' | 'venda' | 'pos-venda';

/**
 * Aplica no estado uma lista vinda do backend sem perder o que já foi carregado em detalhe.
 * A listagem é "leve" (sem interacoes/propostas — ver corretorListInclude no backend); se ela
 * simplesmente substituísse o array, todo corretor cujo detalhe já tinha sido aberto voltaria a
 * mostrar histórico vazio a cada revalidação em segundo plano ou ao voltar para o Pipeline/Dashboard.
 */
/**
 * Campos que SÓ a listagem paginada calcula (GET /api/corretores) — o detalhe (GET /:id) não os
 * devolve. Trocar o card pelo detalhe sem preservá-los apagava da tela o histórico de vendas e a
 * última atividade no instante em que a pessoa abria o card, que é justamente quando ela olha.
 *
 * Preserva por ausência, não por valor: `totalVendas: 0` vindo do servidor é "nunca vendeu" e
 * tem que sobrescrever; `undefined` é "esta resposta não sabe" e tem que ceder ao que já havia.
 */
function comCamposDaListagem(detalhe: Corretor, anterior: Corretor): Corretor {
  return {
    ...detalhe,
    ultimaVendaEm: detalhe.ultimaVendaEm ?? anterior.ultimaVendaEm,
    totalVendas: detalhe.totalVendas ?? anterior.totalVendas,
    ultimaAtividadeEm: detalhe.ultimaAtividadeEm ?? anterior.ultimaAtividadeEm,
    tiposInteracao: detalhe.tiposInteracao?.length ? detalhe.tiposInteracao : anterior.tiposInteracao,
  };
}

function mergeCorretoresLista(atuais: Corretor[], recebidos: Corretor[]): Corretor[] {
  const detalhados = new Map<string, Corretor>();
  for (const c of atuais) if (c.detalheCarregado) detalhados.set(c.id, c);

  return recebidos.map((novo) => {
    if (novo.detalheCarregado) return novo;
    const antigo = detalhados.get(novo.id);
    if (!antigo) return novo;
    return {
      ...novo,
      interacoes: antigo.interacoes,
      propostas: antigo.propostas,
      clienteFinalVinculado: antigo.clienteFinalVinculado,
      detalheCarregado: true,
    };
  });
}

export interface PipelineFiltros {
  searchQuery: string;
  filterTemperatura: Temperatura | 'all';
  filterEtapa: number | 'all';
  filterResponsavel: string | 'all';
  filterCanalOrigem: CanalOrigem | 'all';
  /** Filtra os cards que JÁ TIVERAM uma atividade deste tipo registrada. */
  filterTipoInteracao: TipoInteracao | 'all';
  // Opcionais porque as buscas salvas antes destes filtros não os têm gravados — ao aplicar
  // uma busca antiga eles caem no padrão em vez de virarem `undefined` e sumirem do filtro.
  filterVendas?: FiltroVendas;
  filterDiasSemVender?: number | 'all';
  filterSommar?: FiltroSommar;
}

/** Recorte por histórico de venda do corretor — ver `totalVendas` em types.ts. */
export type FiltroVendas = 'all' | 'ja_vendeu' | 'nunca_vendeu';

/**
 * Recorte por adesao ao SOMMAR. Participante e quem tem `sommarAdesaoEm` preenchido; no
 * pipeline o recorte alcanca tambem os cards de NEGOCIO do participante, que nao tem adesao
 * propria — ver `useFilteredCorretores`.
 */
export type FiltroSommar = 'all' | 'participantes' | 'nao_participantes';

interface StoreState {
  corretores: Corretor[];
  users: AppUser[];
  canaisOrigem: CanalOrigemItem[];
  tiposInteresseOptions: TipoInteresseItem[];
  imobiliariasOptions: ImobiliariaItem[];
  companyProfile: CompanyProfile | null;
  selectedCorretorId: string | null;
  view: ViewMode;
  // Toast de "Carregando informações…" mostrado ao trocar de menu para uma tela que busca
  // dados ao montar. `navLoadSeq` identifica a navegação atual — um sinal de "pronto" de uma
  // navegação já superada é ignorado (ver finishNavLoading).
  navLoading: boolean;
  navLoadSeq: number;
  filterTemperatura: Temperatura | 'all';
  filterEtapa: number | 'all';
  filterResponsavel: string | 'all';
  filterCanalOrigem: CanalOrigem | 'all';
  /** Filtra os cards que JÁ TIVERAM uma atividade deste tipo registrada. */
  filterTipoInteracao: TipoInteracao | 'all';
  /**
   * Cargo cujas COLUNAS estão sendo pré-visualizadas no Pipeline. `null` = visão própria.
   *
   * Afeta só quais colunas aparecem. Não troca o perfil de quem está logado nem o que ela
   * pode fazer: manter os próprios poderes é o que impede a pré-visualização de virar um
   * estado estranho em que a pessoa clica e leva recusa do servidor.
   */
  pipelinePreviewCargo: UserCargo | null;
  filterVendas: FiltroVendas;
  filterSommar: FiltroSommar;
  /** Mínimo de dias sem vender. Quem nunca vendeu não entra: não há data para medir. */
  filterDiasSemVender: number | 'all';
  searchQuery: string;
  /** Aba de funil selecionada no Pipeline — fica aqui pra sobreviver a trocar de menu e voltar. */
  pipelineFunnel: PipelineFunnel;
  savedSearches: SavedSearchItem[];
  showNewCorretorModal: boolean;
  /** Etapa em que o corretor do modal "Novo Corretor" deve entrar (coluna clicada no Pipeline); 1 = padrão. */
  newCorretorEtapa: number;
  isLoggedIn: boolean;
  isBootstrapping: boolean;
  authError: string | null;
  currentUser: UserProfile | null;
  /** Primeiro acesso com senha provisória: bloqueia a tela normal até trocar a senha. */
  mustChangePassword: boolean;
  /** Acessível antes e depois do login (a tela de login também tem o link). */
  showPrivacyPolicy: boolean;

  toasts: Toast[];

  emailTemplates: EmailTemplate[];
  emailCampaigns: EmailCampaign[];
  emailMarketingLoaded: boolean;

  whatsappTemplates: WhatsappTemplate[];
  whatsappCampaigns: WhatsappCampaign[];
  whatsappBroadcastConfigurado: boolean;
  /** Motivo pelo qual a Meta recusou listar os templates. Vazio quando está tudo certo. */
  whatsappBroadcastErro: string;
  whatsappBroadcastLoaded: boolean;

  chatMessages: ChatMessage[];
  phaczIaLoaded: boolean;

  rodadas: (Rodada | RodadaResumo)[];
  rodadasLoaded: boolean;
  notificacoes: Notificacao[];
  notificacoesNaoLidas: number;
  rodadaFocoData: string | null;
  /** Qual aba abrir ao focar uma rodada vinda de notificação — "lista" pra pendente (não aparece no calendário). */
  rodadaFocoTab: 'calendario' | 'lista' | null;

  empreendimentos: Empreendimento[];
  empreendimentosLoaded: boolean;

  pushSupported: boolean;
  pushPermission: NotificationPermission | 'unsupported';
  pushSubscribed: boolean;

  // Auth
  login: (email: string, senha: string) => Promise<boolean>;
  logout: () => void;
  initFromToken: () => Promise<void>;
  changePasswordFirstAccess: (senhaAtual: string, novaSenha: string) => Promise<void>;
  setShowPrivacyPolicy: (v: boolean) => void;

  // Carregamento sob demanda (chamado no mount da view correspondente — ver App.tsx/views).
  // Cada um só busca na primeira vez; chamadas seguintes são no-op.
  ensureEmailMarketingLoaded: () => Promise<void>;
  /** Carrega templates aprovados na Meta + histórico de disparos. Sempre rebusca: o status das campanhas muda sozinho (cron). */
  loadWhatsappBroadcast: () => Promise<void>;
  ensurePhaczIaLoaded: () => Promise<void>;
  ensureRodadasLoaded: () => Promise<void>;
  ensureEmpreendimentosLoaded: () => Promise<void>;

  // Ao contrário dos `ensure*Loaded` acima, este SEMPRE busca de novo (nunca é no-op) — chamado
  // toda vez que Pipeline ou Dashboard são abertos, pra refletir leads que a automação de
  // tráfego pode ter incluído no banco enquanto a pessoa estava em outra tela.
  reloadCorretores: () => Promise<void>;

  // Setter puro, sem chamada de API — usado pelo Pipeline para sincronizar aqui o resultado já
  // buscado/cacheado pelo TanStack Query (ver src/queries/corretores.ts), já que Detalhe do
  // Corretor, Sidebar e outras telas continuam lendo a lista completa por aqui.
  setCorretores: (corretores: Corretor[]) => void;

  // Busca o corretor completo (com interacoes/propostas) e substitui a entrada leve no array —
  // usado ao abrir o painel de detalhe, já que a listagem não traz mais esses dois campos.
  hydrateCorretorDetail: (id: string) => Promise<void>;

  // Toasts
  showToast: (message: string, type?: Toast['type']) => void;
  dismissToast: (id: string) => void;

  // Setters
  setView: (v: ViewMode) => void;
  /** Chamado pela tela recém-aberta quando seus dados terminaram de carregar. */
  finishNavLoading: (seq: number) => void;
  setSelectedCorretor: (id: string | null) => void;
  setFilterTemperatura: (t: Temperatura | 'all') => void;
  setFilterEtapa: (e: number | 'all') => void;
  setFilterResponsavel: (r: string | 'all') => void;
  setFilterCanalOrigem: (c: CanalOrigem | 'all') => void;
  setSearchQuery: (q: string) => void;
  setPipelineFunnel: (f: PipelineFunnel) => void;
  setShowNewCorretorModal: (v: boolean, etapa?: number) => void;
  setFilterTipoInteracao: (t: TipoInteracao | 'all') => void;
  /** Pré-visualização de colunas por cargo — só muda o que aparece, não o que pode. */
  setPipelinePreviewCargo: (c: UserCargo | null) => void;
  setFilterVendas: (v: FiltroVendas) => void;
  setFilterSommar: (v: FiltroSommar) => void;
  setFilterDiasSemVender: (d: number | 'all') => void;
  clearAdvancedFilters: () => void;

  // Corretor CRUD
  addCorretor: (corretor: CreateCorretorPayload) => Promise<string>;
  updateCorretor: (id: string, updates: Partial<Corretor>) => Promise<void>;
  moveCorretor: (id: string, toEtapa: number) => Promise<void>;
  archiveCorretor: (id: string, motivo: string) => Promise<void>;
  /** Desfaz o arquivamento — o card volta a ATIVO, na mesma etapa, e reaparece no Pipeline. */
  unarchiveCorretor: (id: string) => Promise<void>;
  /**
   * Junta um card duplicado neste. O histórico do duplicado vem para cá e ele é arquivado —
   * por isso ele sai do Pipeline na mesma hora, sem esperar o próximo carregamento.
   */
  juntarCorretor: (id: string, duplicadoId: string) => Promise<void>;
  markAsWon: (id: string, valor: number) => Promise<void>;
  markAsLost: (id: string, motivo: string) => Promise<void>;
  deleteCorretor: (id: string) => Promise<void>;

  // ClienteFinal CRUD
  // `corretorId` nulo cadastra o lead sem vínculo (ver corretoresApi.addCliente).
  addClienteFinal: (corretorId: string | null, cf: Omit<ClienteFinal, 'id' | 'dataAdicionado' | 'negocioGerado'>) => Promise<void>;
  // `corretorId` nulo = cliente ainda sem vínculo; com `novoCorretorId` junto, é o que o
  // vincula pela primeira vez (ver corretoresApi.updateCliente).
  updateClienteFinal: (
    corretorId: string | null,
    cfId: string,
    cf: Omit<ClienteFinal, 'id' | 'dataAdicionado' | 'negocioGerado' | 'negocioCorretorId'>,
    novoCorretorId?: string
  ) => Promise<void>;
  removeClienteFinal: (corretorId: string, cfId: string) => Promise<void>;

  // Interação
  addInteracao: (corretorId: string, interacao: Omit<Interacao, 'id'>) => Promise<void>;
  /**
   * Marca um compromisso como cancelado, com o motivo (hoje só o treinamento). A atividade
   * continua no histórico, riscada — é dela que sai a taxa de churn de treinamentos.
   */
  cancelarAtividade: (corretorId: string, interacaoId: string, motivo: string) => Promise<void>;
  reverterCancelamentoAtividade: (corretorId: string, interacaoId: string) => Promise<void>;
  /**
   * Preenche o perfil do parceiro num treinamento já registrado. Os cinco critérios só são
   * observáveis durante o encontro, então não são pedidos no agendamento — o treinamento nasce
   * sem eles e os recebe depois, pelo histórico.
   */
  salvarPerfilTreinamento: (
    corretorId: string,
    interacaoId: string,
    /** Os cinco critérios (booleanos) mais a observação (texto, opcional). */
    perfil: Record<string, boolean | string>
  ) => Promise<void>;

  // Proposta
  addProposta: (corretorId: string, proposta: Omit<Proposta, 'id'>) => Promise<void>;
  updateProposta: (corretorId: string, propostaId: string, updates: Partial<Proposta>) => Promise<void>;
  downloadPropostaAnexo: (corretorId: string, propostaId: string, indice: number, filename: string) => Promise<void>;
  /** Anexa arquivos JÁ subidos a uma proposta registrada e recarrega o card. */
  addPropostaAnexos: (corretorId: string, propostaId: string, anexos: PropostaAnexo[]) => Promise<void>;
  /** Remove um anexo de uma proposta registrada (só a Diretoria) e recarrega o card. */
  removePropostaAnexo: (corretorId: string, propostaId: string, arquivo: string) => Promise<void>;
  /** Recarrega o card e invalida o detalhe dos cards da mesma família — ver a implementação. */
  recarregarCardEParentes: (corretorId: string) => Promise<void>;

  // Gerar negócio (split)
  gerarNegocio: (parentCorretorId: string, clienteFinalId: string) => Promise<string>;

  // Email Marketing
  saveEmailTemplate: (template: EmailTemplate) => Promise<EmailTemplate>;
  deleteEmailTemplate: (id: string) => Promise<void>;
  duplicateEmailTemplate: (id: string) => Promise<string>;
  sendEmailCampaign: (data: {
    templateId: string;
    destinatarioTipo: DestinatarioTipo;
    etapaAlvo?: number;
    tipoInteresseAlvo?: string;
    corretorIds?: string[];
  }) => Promise<{ enviados: number; falhas: number; simulated: boolean }>;
  deleteEmailCampaign: (id: string) => Promise<void>;

  // PHACZ IA
  sendChatMessage: (message: string) => Promise<void>;
  clearChat: () => Promise<void>;

  // Usuários da plataforma (Diretora)
  createUser: (data: { nome: string; email: string; cargo: UserCargo; cor?: string; whatsappPhoneNumberId?: string; whatsappNumeroExibicao?: string }) => Promise<AppUser>;
  updateUser: (id: string, data: Partial<{ nome: string; cargo: UserCargo; cor: string; ativo: boolean; whatsappPhoneNumberId: string; whatsappNumeroExibicao: string; confirmarTroca: boolean }>) => Promise<AppUser>;
  deactivateUser: (id: string) => Promise<void>;
  sendUserPasswordReset: (id: string) => Promise<string>;

  // Canais de Origem
  createCanalOrigem: (nome: string) => Promise<CanalOrigemItem>;
  updateCanalOrigem: (id: string, data: Partial<{ nome: string; ativo: boolean }>) => Promise<CanalOrigemItem>;
  removeCanalOrigem: (id: string) => Promise<void>;

  // Tipos de Interesse
  createTipoInteresse: (nome: string) => Promise<TipoInteresseItem>;
  updateTipoInteresse: (id: string, data: Partial<{ nome: string; ativo: boolean }>) => Promise<TipoInteresseItem>;
  removeTipoInteresse: (id: string) => Promise<void>;

  // Imobiliárias
  createImobiliaria: (data: CreateImobiliariaPayload) => Promise<ImobiliariaItem>;
  updateImobiliaria: (id: string, data: Partial<CreateImobiliariaPayload & { ativo: boolean }>) => Promise<ImobiliariaItem>;
  removeImobiliaria: (id: string) => Promise<void>;

  // Perfil da Empresa
  updateCompanyProfile: (data: Partial<{ nome: string; cnpj: string; cidade: string; dpoNome: string; dpoEmail: string }>) => Promise<CompanyProfile>;

  // Notificações push
  refreshPushStatus: () => Promise<void>;
  enablePush: () => Promise<void>;
  disablePush: () => Promise<void>;

  // Buscas salvas
  createSavedSearch: (nome: string) => Promise<SavedSearchItem>;
  removeSavedSearch: (id: string) => Promise<void>;
  applySavedSearch: (search: SavedSearchItem) => void;

  // Calendário de Rodadas
  createRodada: (data: CreateRodadaPayload) => Promise<Rodada>;
  updateRodada: (id: string, data: CreateRodadaPayload) => Promise<Rodada>;
  removeRodada: (id: string) => Promise<void>;
  approveRodada: (id: string) => Promise<Rodada>;
  rejectRodada: (id: string, motivo: string) => Promise<Rodada>;
  /** Retira uma rodada ainda em aprovação — a GR também pode, diferente de recusar. */
  cancelRodada: (id: string, motivo: string) => Promise<Rodada>;
  /** Muda a situação para qualquer uma, sem trava de transição — só a Diretoria. */
  changeRodadaStatus: (id: string, status: StatusAprovacaoRodada, motivo: string) => Promise<Rodada>;
  requestRodadaCorrection: (id: string, motivo: string) => Promise<Rodada>;

  // Notificações in-app
  loadNotificacoes: () => Promise<void>;
  markNotificacaoLida: (id: string) => Promise<void>;
  markAllNotificacoesLidas: () => Promise<void>;
  /** Apaga da própria lista. Cada notificação tem dono, então some só para quem apagou. */
  removeNotificacao: (id: string) => Promise<void>;
  abrirNotificacaoRodada: (n: Notificacao) => void;
  clearRodadaFoco: () => void;

  // Empreendimentos & Unidades
  createEmpreendimento: (data: CreateEmpreendimentoPayload) => Promise<Empreendimento>;
  updateEmpreendimento: (id: string, data: CreateEmpreendimentoPayload) => Promise<Empreendimento>;
  removeEmpreendimento: (id: string) => Promise<void>;
  refreshEmpreendimentoSummary: (id: string) => Promise<void>;
}

function findUserIdByName(users: AppUser[], nome: string): string | undefined {
  return users.find((u) => u.nome === nome)?.id;
}

export const useStore = create<StoreState>()((set, get) => ({
  corretores: [],
  users: [],
  canaisOrigem: [],
  tiposInteresseOptions: [],
  imobiliariasOptions: [],
  companyProfile: null,
  selectedCorretorId: null,
  view: 'pipeline',
  navLoading: false,
  navLoadSeq: 0,
  filterTemperatura: 'all',
  filterEtapa: 'all',
  filterResponsavel: 'all',
  filterCanalOrigem: 'all',
  filterTipoInteracao: 'all',
  pipelinePreviewCargo: null,
  filterVendas: 'all',
  filterDiasSemVender: 'all',
  filterSommar: 'all',
  searchQuery: '',
  pipelineFunnel: 'todos',
  savedSearches: [],
  showNewCorretorModal: false,
  newCorretorEtapa: 1,
  isLoggedIn: false,
  isBootstrapping: false,
  authError: null,
  currentUser: null,
  mustChangePassword: false,
  showPrivacyPolicy: false,

  toasts: [],

  emailTemplates: [],
  emailCampaigns: [],
  emailMarketingLoaded: false,

  whatsappTemplates: [],
  whatsappCampaigns: [],
  whatsappBroadcastConfigurado: false,
  whatsappBroadcastErro: '',
  whatsappBroadcastLoaded: false,

  chatMessages: [],
  phaczIaLoaded: false,

  rodadas: [],
  rodadasLoaded: false,
  notificacoes: [],
  notificacoesNaoLidas: 0,
  rodadaFocoData: null,
  rodadaFocoTab: null,

  empreendimentos: [],
  empreendimentosLoaded: false,

  pushSupported: isPushSupported(),
  pushPermission: isPushSupported() ? Notification.permission : 'unsupported',
  pushSubscribed: false,

  login: async (email, senha) => {
    set({ authError: null });
    try {
      const result = await authApi.login(email, senha);
      setToken(result.token);
      const currentUser = {
        id: result.user.id,
        nome: result.user.nome,
        email: result.user.email,
        cargo: mapCargoFromApi(result.user.cargo),
        cor: result.user.cor,
        whatsappNumeroExibicao: result.user.whatsappNumeroExibicao ?? '',
      };

      if (result.user.deveTrocarSenha) {
        // Primeiro acesso com senha provisória: não carrega o resto do app ainda —
        // só o suficiente pra mostrar a tela de troca de senha.
        set({ isLoggedIn: true, currentUser, mustChangePassword: true });
        return true;
      }

      set({ isLoggedIn: true, currentUser, mustChangePassword: false });
      await get().initFromToken();
      return true;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Não foi possível conectar ao servidor';
      set({ authError: message });
      return false;
    }
  },

  logout: () => {
    // Melhor esforço: revoga a sessão no servidor (tokenVersion++). Se a chamada falhar (rede
    // fora do ar etc.), o logout local acontece do mesmo jeito — a expiração de 24h do token
    // ainda cobre esse caso, só não é imediata.
    authApi.logout().catch(() => undefined);
    clearToken();
    clearViewCache();
    set({
      pipelineFunnel: 'todos',
      isLoggedIn: false,
      currentUser: null,
      mustChangePassword: false,
      selectedCorretorId: null,
      view: 'pipeline',
      navLoading: false,
      navLoadSeq: 0,
      corretores: [],
      users: [],
      canaisOrigem: [],
      tiposInteresseOptions: [],
      imobiliariasOptions: [],
      companyProfile: null,
      emailTemplates: [],
      emailCampaigns: [],
      emailMarketingLoaded: false,
      whatsappTemplates: [],
      whatsappCampaigns: [],
      whatsappBroadcastConfigurado: false,
      whatsappBroadcastLoaded: false,
      chatMessages: [],
      phaczIaLoaded: false,
      savedSearches: [],
      rodadas: [],
      rodadasLoaded: false,
      notificacoes: [],
      notificacoesNaoLidas: 0,
      rodadaFocoData: null,
      rodadaFocoTab: null,
      empreendimentos: [],
      empreendimentosLoaded: false,
    });
  },

  initFromToken: async () => {
    const token = getToken();
    if (!token) return;

    set({ isBootstrapping: true });

    // Fase 1 — valida o token. Só desloga se o servidor de fato rejeitou o token (401/403);
    // qualquer outra falha (rede instável, erro de parsing, etc.) não é prova de que a sessão
    // é inválida, então preserva o estado de login já setado por quem chamou initFromToken.
    let me;
    try {
      me = await authApi.me();
    } catch (err) {
      const isAuthFailure = err instanceof ApiError && (err.status === 401 || err.status === 403);
      if (isAuthFailure) {
        clearToken();
        set({ isLoggedIn: false, currentUser: null, mustChangePassword: false, isBootstrapping: false });
      } else {
        set({ isBootstrapping: false });
      }
      return;
    }

    const currentUser = { id: me.id, nome: me.nome, email: me.email, cargo: mapCargoFromApi(me.cargo), cor: me.cor, whatsappNumeroExibicao: me.whatsappNumeroExibicao ?? '' };

    if (me.deveTrocarSenha) {
      set({ isLoggedIn: true, currentUser, mustChangePassword: true, isBootstrapping: false });
      return;
    }

    set({
      isLoggedIn: true,
      currentUser,
      mustChangePassword: false,
      view: getDefaultView(currentUser),
    });

    // Fase 2 — carrega os dados essenciais (corretores + usuários; o resto do boot, abaixo,
    // roda em paralelo sem travar o spinner). Falhar aqui NÃO é um problema de autenticação —
    // o token já foi validado na fase 1 — então não desloga: isso só jogaria a pessoa de volta
    // pro login, que faria login de novo, bateria na mesma falha de novo, sem saída até o
    // problema real (backend/banco) ser corrigido. Em vez disso, mantém a sessão e avisa.
    try {
      const [corretores, users] = await Promise.all([corretoresApi.list(), usersApi.list()]);
      set({ corretores, users });
    } catch (err) {
      get().showToast(
        err instanceof ApiError ? err.message : 'Não foi possível carregar corretores e usuários. Tente recarregar a página.',
        'error'
      );
    } finally {
      set({ isBootstrapping: false });
    }

    // Pequeno e usado assim que o Pipeline (view padrão) monta — filtros avançados, modal de
    // novo corretor, sino de notificação. Falha aqui não derruba o login. `allSettled` (não
    // `all`) é de propósito: nenhum destes é restrito por cargo hoje, mas se um deles um dia
    // passar a ser (ou falhar por qualquer outro motivo), só ELE fica vazio — os outros seis
    // continuam populando normalmente, em vez de tudo cair junto por causa de um só.
    Promise.allSettled([
      canaisOrigemApi.list(),
      tiposInteresseApi.list(),
      imobiliariasApi.list(),
      companyProfileApi.get(),
      savedSearchesApi.list(),
      notificacoesApi.list(),
    ]).then(([canaisOrigem, tiposInteresseOptions, imobiliariasOptions, companyProfile, savedSearches, notificacoesResult]) => {
      set({
        ...(canaisOrigem.status === 'fulfilled' && { canaisOrigem: canaisOrigem.value }),
        ...(tiposInteresseOptions.status === 'fulfilled' && { tiposInteresseOptions: tiposInteresseOptions.value }),
        ...(imobiliariasOptions.status === 'fulfilled' && { imobiliariasOptions: imobiliariasOptions.value }),
        ...(companyProfile.status === 'fulfilled' && { companyProfile: companyProfile.value }),
        ...(savedSearches.status === 'fulfilled' && { savedSearches: savedSearches.value }),
        ...(notificacoesResult.status === 'fulfilled' && {
          notificacoes: notificacoesResult.value.notificacoes,
          notificacoesNaoLidas: notificacoesResult.value.naoLidas,
        }),
      });
    });

    get().refreshPushStatus().catch(() => undefined);
  },

  ensureEmailMarketingLoaded: async () => {
    if (get().emailMarketingLoaded) return;
    const [emailTemplates, emailCampaigns] = await Promise.all([emailApi.templates.list(), emailApi.campaigns.list()]);
    set({ emailTemplates, emailCampaigns, emailMarketingLoaded: true });
  },

  loadWhatsappBroadcast: async () => {
    const [templates, campaigns] = await Promise.all([
      whatsappBroadcastApi.templates(),
      whatsappBroadcastApi.campaigns(),
    ]);
    set({
      whatsappTemplates: templates.templates,
      whatsappBroadcastConfigurado: templates.configurado,
      whatsappBroadcastErro: templates.erro,
      whatsappCampaigns: campaigns,
      whatsappBroadcastLoaded: true,
    });
  },

  ensurePhaczIaLoaded: async () => {
    if (get().phaczIaLoaded) return;
    const chatMessages = await iaApi.history();
    set({ chatMessages, phaczIaLoaded: true });
  },

  ensureRodadasLoaded: async () => {
    if (get().rodadasLoaded) return;
    const rodadas = await rodadasApi.list();
    set({ rodadas, rodadasLoaded: true });
  },

  ensureEmpreendimentosLoaded: async () => {
    if (get().empreendimentosLoaded) return;
    const empreendimentos = await empreendimentosApi.list();
    set({ empreendimentos, empreendimentosLoaded: true });
  },

  reloadCorretores: async () => {
    const recebidos = await corretoresApi.list();
    get().setCorretores(recebidos);
  },

  setCorretores: (recebidos) =>
    set((state) => {
      if (recebidos === state.corretores) return state;
      const corretores = mergeCorretoresLista(state.corretores, recebidos);
      const igual = corretores.length === state.corretores.length && corretores.every((c, i) => c === state.corretores[i]);
      return igual ? state : { corretores };
    }),

  hydrateCorretorDetail: async (id) => {
    const full = await corretoresApi.get(id);
    set((state) => ({
      corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(full, l) : l)),
    }));
  },

  changePasswordFirstAccess: async (senhaAtual, novaSenha) => {
    // Trocar a senha revoga o token atual no servidor — sem gravar o token novo devolvido
    // aqui, o initFromToken() logo abaixo (que já dispara várias chamadas autenticadas em
    // paralelo) falharia tudo com 401 usando o token antigo.
    const { token } = await authApi.changePassword(senhaAtual, novaSenha);
    setToken(token);
    set({ mustChangePassword: false });
    await get().initFromToken();
  },

  setShowPrivacyPolicy: (v) => set({ showPrivacyPolicy: v }),

  showToast: (message, type = 'success') => {
    const id = crypto.randomUUID();
    set((state) => ({ toasts: [...state.toasts, { id, message, type }] }));
    setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },

  setView: (v) => {
    // Clicar no menu já ativo não dispara toast/navegação — só fecha o painel de detalhe se
    // estiver aberto (comportamento antigo do setView).
    if (get().view === v) {
      if (get().selectedCorretorId) set({ selectedCorretorId: null });
      return;
    }
    // Só as telas que buscam dados ao montar mostram o toast — as demais renderizam na hora
    // a partir do estado já carregado no bootstrap, não há o que esperar.
    const mostraToast = NAV_ASYNC_VIEWS.has(v);
    const navLoadSeq = get().navLoadSeq + 1;
    set({ view: v, selectedCorretorId: null, navLoadSeq, navLoading: mostraToast });
    if (mostraToast) {
      // Rede de segurança: se a tela nunca sinalizar "pronto" (erro de rede, tela sem gate),
      // o toast some sozinho em 15s em vez de ficar preso.
      setTimeout(() => get().finishNavLoading(navLoadSeq), 15_000);
    }
  },

  finishNavLoading: (seq) => {
    // Ignora sinais de navegações antigas — a pessoa pode ter trocado de menu de novo antes
    // desta terminar de carregar.
    if (get().navLoadSeq === seq) set({ navLoading: false });
  },
  setSelectedCorretor: (id) => set({ selectedCorretorId: id }),
  setFilterTemperatura: (t) => set({ filterTemperatura: t }),
  setFilterEtapa: (e) => set({ filterEtapa: e }),
  setFilterResponsavel: (r) => set({ filterResponsavel: r }),
  setFilterCanalOrigem: (c) => set({ filterCanalOrigem: c }),
  setFilterTipoInteracao: (t) => set({ filterTipoInteracao: t }),
  setPipelinePreviewCargo: (c) => set({ pipelinePreviewCargo: c }),
  setFilterVendas: (v) => set({ filterVendas: v }),
  setFilterSommar: (v) => set({ filterSommar: v }),
  setFilterDiasSemVender: (d) => set({ filterDiasSemVender: d }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setPipelineFunnel: (f) => set({ pipelineFunnel: f }),
  setShowNewCorretorModal: (v, etapa) => set({ showNewCorretorModal: v, newCorretorEtapa: v ? etapa ?? 1 : 1 }),
  clearAdvancedFilters: () =>
    set({
      filterEtapa: 'all', filterResponsavel: 'all', filterCanalOrigem: 'all', filterTipoInteracao: 'all',
      filterVendas: 'all', filterDiasSemVender: 'all', filterSommar: 'all',
    }),

  addCorretor: async (corretorData) => {
    const corretor = await corretoresApi.create(corretorData);
    set((state) => ({ corretores: [...state.corretores, corretor] }));
    return corretor.id;
  },

  updateCorretor: async (id, updates) => {
    const { users } = get();
    const responsavelIds: {
      responsavelSDRId?: string | null; responsavelGVId?: string | null; responsavelGRId?: string | null;
    } = {};

    /**
     * `null` para desvincular, nunca `undefined`: o JSON.stringify do corpo APAGA chaves com
     * undefined, então escolher "— Não atribuído —" não mandava nada e o servidor mantinha o
     * responsável antigo. Era por isso que o GV voltava depois de salvar.
     */
    const paraId = (nome: string) => (nome ? findUserIdByName(users, nome) ?? null : null);

    if (updates.responsavelSDR !== undefined) responsavelIds.responsavelSDRId = paraId(updates.responsavelSDR);
    if (updates.responsavelGV !== undefined) responsavelIds.responsavelGVId = paraId(updates.responsavelGV);
    if (updates.responsavelGR !== undefined) responsavelIds.responsavelGRId = paraId(updates.responsavelGR);

    const updated = await corretoresApi.update(id, updates, responsavelIds);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  moveCorretor: async (id, toEtapa) => {
    const updated = await corretoresApi.move(id, toEtapa);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  archiveCorretor: async (id, motivo) => {
    const updated = await corretoresApi.archive(id, motivo);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  unarchiveCorretor: async (id) => {
    const updated = await corretoresApi.unarchive(id);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  juntarCorretor: async (id, duplicadoId) => {
    const updated = await corretoresApi.juntar(id, duplicadoId);
    set((state) => ({
      corretores: state.corretores
        // O duplicado foi arquivado no servidor. Tirá-lo da lista aqui, e não esperar o
        // recarregamento, evita a cena de os dois cards conviverem na tela logo depois de a
        // pessoa ter acabado de juntá-los.
        .filter((l) => l.id !== duplicadoId)
        .map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)),
    }));
  },

  markAsWon: async (id, valor) => {
    const updated = await corretoresApi.markAsWon(id, valor);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  markAsLost: async (id, motivo) => {
    const updated = await corretoresApi.markAsLost(id, motivo);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === id ? comCamposDaListagem(updated, l) : l)) }));
  },

  deleteCorretor: async (id) => {
    await corretoresApi.remove(id);
    set((state) => ({
      corretores: state.corretores.filter((l) => l.id !== id),
      selectedCorretorId: state.selectedCorretorId === id ? null : state.selectedCorretorId,
    }));
  },

  addClienteFinal: async (corretorId, cfData) => {
    await corretoresApi.addCliente(corretorId, cfData);
    // Sem corretor não há card para recarregar: o cliente não entrou na lista de ninguém. A
    // tela de Clientes busca a própria página do servidor, então ele aparece lá sozinho.
    if (!corretorId) return;
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === corretorId ? comCamposDaListagem(refreshed, l) : l)) }));
  },

  updateClienteFinal: async (corretorId, cfId, cfData, novoCorretorId) => {
    await corretoresApi.updateCliente(corretorId, cfId, cfData, novoCorretorId);
    // Se o cliente mudou de corretor, os dois lados do vínculo mudaram (o antigo perdeu o
    // cliente, o novo ganhou) — atualiza ambos. Se não mudou, só o próprio corretor.
    // Só recarrega card que existe: o cliente sem vínculo não estava em nenhum. Quando ele
    // acaba de ganhar um corretor, é o card do DESTINO que mudou, e é só ele que entra aqui.
    const idsParaAtualizar = (
      novoCorretorId && novoCorretorId !== corretorId ? [corretorId, novoCorretorId] : [corretorId]
    ).filter((id): id is string => id !== null);
    const atualizados = await Promise.all(idsParaAtualizar.map((id) => corretoresApi.get(id)));
    set((state) => ({
      corretores: state.corretores.map((l) => (() => { const a = atualizados.find((x) => x.id === l.id); return a ? comCamposDaListagem(a, l) : l; })()),
    }));
  },

  removeClienteFinal: async (corretorId, cfId) => {
    await corretoresApi.removeCliente(corretorId, cfId);
    set((state) => ({
      corretores: state.corretores.map((l) =>
        l.id === corretorId ? { ...l, clientesFinais: l.clientesFinais.filter((cf) => cf.id !== cfId) } : l
      ),
    }));
  },

  addInteracao: async (corretorId, interacaoData) => {
    await corretoresApi.addInteracao(corretorId, interacaoData);
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === corretorId ? comCamposDaListagem(refreshed, l) : l)) }));
  },

  cancelarAtividade: async (corretorId, interacaoId, motivo) => {
    await corretoresApi.cancelarAtividade(corretorId, interacaoId, motivo);
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === corretorId ? comCamposDaListagem(refreshed, l) : l)) }));
  },

  reverterCancelamentoAtividade: async (corretorId, interacaoId) => {
    await corretoresApi.reverterCancelamentoAtividade(corretorId, interacaoId);
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === corretorId ? comCamposDaListagem(refreshed, l) : l)) }));
  },

  salvarPerfilTreinamento: async (corretorId, interacaoId, perfil) => {
    await corretoresApi.salvarPerfilTreinamento(corretorId, interacaoId, perfil);
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => ({ corretores: state.corretores.map((l) => (l.id === corretorId ? comCamposDaListagem(refreshed, l) : l)) }));
  },

  addProposta: async (corretorId, propostaData) => {
    await corretoresApi.addProposta(corretorId, propostaData);
    await get().recarregarCardEParentes(corretorId);
  },

  addPropostaAnexos: async (corretorId, propostaId, anexos) => {
    await corretoresApi.addPropostaAnexos(corretorId, propostaId, anexos);
    await get().recarregarCardEParentes(corretorId);
  },

  removePropostaAnexo: async (corretorId, propostaId, arquivo) => {
    await corretoresApi.removePropostaAnexo(corretorId, propostaId, arquivo);
    await get().recarregarCardEParentes(corretorId);
  },

  updateProposta: async (corretorId, propostaId, updates) => {
    await corretoresApi.updateProposta(corretorId, propostaId, updates);
    await get().recarregarCardEParentes(corretorId);
  },

  /**
   * Recarrega o card alterado e INVALIDA o detalhe dos cards do outro lado da família.
   *
   * A mesma proposta aparece no card do corretor e no do cliente final (ver propostasDoCard.ts
   * no backend). Recarregar só o card aberto deixaria o outro mostrando a lista antiga até a
   * página ser recarregada — aceitar uma proposta pelo card do cliente e abrir o do corretor
   * ainda mostraria "Aguardando retorno".
   *
   * Invalida em vez de rebuscar: são até dezenas de negócios num corretor, e buscar todos
   * agora para talvez nenhum ser aberto é trabalho jogado fora. Marcar `detalheCarregado`
   * como falso faz o painel rebuscar sozinho quando (e se) o card for aberto.
   */
  recarregarCardEParentes: async (corretorId) => {
    const refreshed = await corretoresApi.get(corretorId);
    set((state) => {
      const alterado = state.corretores.find((l) => l.id === corretorId);
      const raiz = alterado?.parentCorretorId ?? corretorId;
      const daFamilia = (l: Corretor) =>
        l.id !== corretorId && (l.id === raiz || l.parentCorretorId === raiz);

      return {
        corretores: state.corretores.map((l) => {
          if (l.id === corretorId) return comCamposDaListagem(refreshed, l);
          return daFamilia(l) ? { ...l, detalheCarregado: false } : l;
        }),
      };
    });
  },

  downloadPropostaAnexo: (corretorId, propostaId, indice, filename) =>
    corretoresApi.downloadPropostaAnexo(corretorId, propostaId, indice, filename),

  gerarNegocio: async (parentCorretorId, clienteFinalId) => {
    const novoNegocio = await corretoresApi.gerarNegocio(parentCorretorId, clienteFinalId);
    const parentAtualizado = await corretoresApi.get(parentCorretorId);
    set((state) => ({
      corretores: [...state.corretores.map((l) => (l.id === parentCorretorId ? parentAtualizado : l)), novoNegocio],
    }));
    return novoNegocio.id;
  },

  saveEmailTemplate: async (template) => {
    const exists = get().emailTemplates.some((t) => t.id === template.id);
    const saved = exists
      ? await emailApi.templates.update(template.id, template)
      : await emailApi.templates.create(template);

    set((state) => ({
      emailTemplates: exists
        ? state.emailTemplates.map((t) => (t.id === saved.id ? saved : t))
        : [...state.emailTemplates, saved],
    }));
    return saved;
  },

  deleteEmailTemplate: async (id) => {
    await emailApi.templates.remove(id);
    set((state) => ({ emailTemplates: state.emailTemplates.filter((t) => t.id !== id) }));
  },

  duplicateEmailTemplate: async (id) => {
    const copy = await emailApi.templates.duplicate(id);
    set((state) => ({ emailTemplates: [...state.emailTemplates, copy] }));
    return copy.id;
  },

  sendEmailCampaign: async (data) => {
    const { campaign, resultadoEnvio } = await emailApi.campaigns.send(data);
    set((state) => ({ emailCampaigns: [campaign, ...state.emailCampaigns] }));
    return resultadoEnvio;
  },

  deleteEmailCampaign: async (id) => {
    await emailApi.campaigns.remove(id);
    set((state) => ({ emailCampaigns: state.emailCampaigns.filter((c) => c.id !== id) }));
  },

  sendChatMessage: async (message) => {
    const userMessage: ChatMessage = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: message,
      criadoEm: new Date().toISOString(),
    };
    set((state) => ({ chatMessages: [...state.chatMessages, userMessage] }));

    const assistantMessage = await iaApi.chat(message);
    set((state) => ({ chatMessages: [...state.chatMessages, assistantMessage] }));
  },

  clearChat: async () => {
    await iaApi.clearHistory();
    set({ chatMessages: [] });
  },

  createUser: async (data) => {
    const user = await usersApi.create(data);
    set((state) => ({ users: [...state.users, user] }));
    return user;
  },

  updateUser: async (id, data) => {
    const updated = await usersApi.update(id, data);
    set((state) => ({ users: state.users.map((u) => (u.id === id ? updated : u)) }));
    return updated;
  },

  deactivateUser: async (id) => {
    await usersApi.remove(id);
    set((state) => ({ users: state.users.map((u) => (u.id === id ? { ...u, ativo: false } : u)) }));
  },

  sendUserPasswordReset: async (id) => {
    const { message } = await usersApi.sendPasswordReset(id);
    return message;
  },

  createCanalOrigem: async (nome) => {
    const canal = await canaisOrigemApi.create(nome);
    set((state) => ({ canaisOrigem: [...state.canaisOrigem, canal] }));
    return canal;
  },

  updateCanalOrigem: async (id, data) => {
    const updated = await canaisOrigemApi.update(id, data);
    set((state) => ({ canaisOrigem: state.canaisOrigem.map((c) => (c.id === id ? updated : c)) }));
    return updated;
  },

  removeCanalOrigem: async (id) => {
    await canaisOrigemApi.remove(id);
    set((state) => ({ canaisOrigem: state.canaisOrigem.filter((c) => c.id !== id) }));
  },

  createTipoInteresse: async (nome) => {
    const tipo = await tiposInteresseApi.create(nome);
    set((state) => ({ tiposInteresseOptions: [...state.tiposInteresseOptions, tipo] }));
    return tipo;
  },

  updateTipoInteresse: async (id, data) => {
    const updated = await tiposInteresseApi.update(id, data);
    set((state) => ({ tiposInteresseOptions: state.tiposInteresseOptions.map((t) => (t.id === id ? updated : t)) }));
    return updated;
  },

  removeTipoInteresse: async (id) => {
    await tiposInteresseApi.remove(id);
    set((state) => ({ tiposInteresseOptions: state.tiposInteresseOptions.filter((t) => t.id !== id) }));
  },

  createImobiliaria: async (data) => {
    const imobiliaria = await imobiliariasApi.create(data);
    set((state) => ({ imobiliariasOptions: [...state.imobiliariasOptions, imobiliaria] }));
    return imobiliaria;
  },

  updateImobiliaria: async (id, data) => {
    const updated = await imobiliariasApi.update(id, data);
    set((state) => ({ imobiliariasOptions: state.imobiliariasOptions.map((i) => (i.id === id ? updated : i)) }));
    return updated;
  },

  removeImobiliaria: async (id) => {
    await imobiliariasApi.remove(id);
    set((state) => ({ imobiliariasOptions: state.imobiliariasOptions.filter((i) => i.id !== id) }));
  },

  updateCompanyProfile: async (data) => {
    const updated = await companyProfileApi.update(data);
    set({ companyProfile: updated });
    return updated;
  },

  refreshPushStatus: async () => {
    if (!isPushSupported()) {
      set({ pushSupported: false, pushPermission: 'unsupported', pushSubscribed: false });
      return;
    }
    const subscription = await getExistingPushSubscription().catch(() => null);
    set({
      pushSupported: true,
      pushPermission: Notification.permission,
      pushSubscribed: Boolean(subscription),
    });
  },

  enablePush: async () => {
    const { publicKey, configurado } = await pushApi.vapidPublicKey();
    if (!configurado || !publicKey) {
      throw new Error('Notificações push ainda não foram configuradas no servidor.');
    }
    const subscription = await subscribeToPush(publicKey);
    await pushApi.subscribe(subscription.toJSON());
    set({ pushSubscribed: true, pushPermission: Notification.permission });
  },

  disablePush: async () => {
    const endpoint = await unsubscribeFromPush();
    if (endpoint) await pushApi.unsubscribe(endpoint).catch(() => undefined);
    set({ pushSubscribed: false });
  },

  createSavedSearch: async (nome) => {
    const {
      searchQuery, filterTemperatura, filterEtapa, filterResponsavel, filterCanalOrigem, filterTipoInteracao,
      filterVendas, filterDiasSemVender, filterSommar,
    } = get();
    const filtros: PipelineFiltros = {
      searchQuery, filterTemperatura, filterEtapa, filterResponsavel, filterCanalOrigem, filterTipoInteracao,
      filterVendas, filterDiasSemVender, filterSommar,
    };
    const saved = await savedSearchesApi.create(nome, filtros as unknown as Record<string, unknown>);
    set((state) => ({ savedSearches: [saved, ...state.savedSearches] }));
    return saved;
  },

  removeSavedSearch: async (id) => {
    await savedSearchesApi.remove(id);
    set((state) => ({ savedSearches: state.savedSearches.filter((s) => s.id !== id) }));
  },

  applySavedSearch: (search) => {
    const filtros = search.filtros as Partial<PipelineFiltros>;
    set({
      searchQuery: filtros.searchQuery ?? '',
      filterTemperatura: filtros.filterTemperatura ?? 'all',
      filterEtapa: filtros.filterEtapa ?? 'all',
      filterResponsavel: filtros.filterResponsavel ?? 'all',
      filterCanalOrigem: filtros.filterCanalOrigem ?? 'all',
      // Busca salva antes deste filtro existir não traz o campo — cai em 'all'.
      filterTipoInteracao: filtros.filterTipoInteracao ?? 'all',
      filterVendas: filtros.filterVendas ?? 'all',
      filterDiasSemVender: filtros.filterDiasSemVender ?? 'all',
      filterSommar: filtros.filterSommar ?? 'all',
    });
  },

  createRodada: async (data) => {
    const rodada = await rodadasApi.create(data);
    set((state) => ({ rodadas: [...state.rodadas, rodada] }));
    get().loadNotificacoes().catch(() => undefined);
    return rodada;
  },

  updateRodada: async (id, data) => {
    const updated = await rodadasApi.update(id, data);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  removeRodada: async (id) => {
    await rodadasApi.remove(id);
    set((state) => ({ rodadas: state.rodadas.filter((r) => r.id !== id) }));
  },

  approveRodada: async (id) => {
    const updated = await rodadasApi.aprovar(id);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  rejectRodada: async (id, motivo) => {
    const updated = await rodadasApi.recusar(id, motivo);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  changeRodadaStatus: async (id, status, motivo) => {
    const updated = await rodadasApi.mudarStatus(id, status, motivo);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  cancelRodada: async (id, motivo) => {
    const updated = await rodadasApi.cancelar(id, motivo);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  requestRodadaCorrection: async (id, motivo) => {
    const updated = await rodadasApi.solicitarCorrecao(id, motivo);
    set((state) => ({ rodadas: state.rodadas.map((r) => (r.id === id ? updated : r)) }));
    return updated;
  },

  loadNotificacoes: async () => {
    const { notificacoes, naoLidas } = await notificacoesApi.list();
    set({ notificacoes, notificacoesNaoLidas: naoLidas });
  },

  markNotificacaoLida: async (id) => {
    set((state) => ({
      notificacoes: state.notificacoes.map((n) => (n.id === id ? { ...n, lida: true } : n)),
      notificacoesNaoLidas: Math.max(0, state.notificacoesNaoLidas - (state.notificacoes.find((n) => n.id === id)?.lida ? 0 : 1)),
    }));
    await notificacoesApi.markRead(id).catch(() => undefined);
  },

  markAllNotificacoesLidas: async () => {
    set((state) => ({
      notificacoes: state.notificacoes.map((n) => ({ ...n, lida: true })),
      notificacoesNaoLidas: 0,
    }));
    await notificacoesApi.markAllRead().catch(() => undefined);
  },

  removeNotificacao: async (id) => {
    // Tira da lista antes da resposta: é a própria lista de quem clicou, e esperar o servidor
    // deixaria o item piscando no lugar. Se a chamada falhar, o próximo carregamento o traz
    // de volta — nada se perde.
    set((state) => {
      const alvo = state.notificacoes.find((n) => n.id === id);
      return {
        notificacoes: state.notificacoes.filter((n) => n.id !== id),
        notificacoesNaoLidas: Math.max(0, state.notificacoesNaoLidas - (alvo && !alvo.lida ? 1 : 0)),
      };
    });
    await notificacoesApi.remove(id).catch(() => undefined);
  },

  abrirNotificacaoRodada: (n) => {
    if (n.tipo === 'aniversario_hoje' || n.tipo === 'aniversario_enviado') {
      set({ view: 'agenda', selectedCorretorId: null });
    } else if (n.tipo === 'proposta_pendente_aceite' && n.corretorId) {
      // Abre o card do corretor, onde fica a aba Propostas com os botões de aceitar/recusar.
      // Sem `corretorId` cairia no `else` e levaria para Rodadas, que não tem nada a ver —
      // por isso a condição exige os dois.
      set({ view: 'pipeline', selectedCorretorId: n.corretorId });
    } else {
      // O calendário só mostra rodada APROVADA. Pendente, recusada e devolvida para correção
      // abrem direto na Lista — no calendário elas simplesmente não estariam lá.
      const soNaLista: TipoNotificacao[] = ['rodada_pendente_aprovacao', 'rodada_recusada', 'rodada_correcao_solicitada'];
      const rodadaFocoTab = soNaLista.includes(n.tipo) ? 'lista' : 'calendario';
      set({ view: 'rodadas', selectedCorretorId: null, rodadaFocoData: n.rodadaDataInicio ?? null, rodadaFocoTab });
    }
    if (!n.lida) get().markNotificacaoLida(n.id);
  },

  clearRodadaFoco: () => set({ rodadaFocoData: null, rodadaFocoTab: null }),

  createEmpreendimento: async (data) => {
    const empreendimento = await empreendimentosApi.create(data);
    set((state) => ({ empreendimentos: [empreendimento, ...state.empreendimentos] }));
    return empreendimento;
  },

  updateEmpreendimento: async (id, data) => {
    const updated = await empreendimentosApi.update(id, data);
    set((state) => ({ empreendimentos: state.empreendimentos.map((e) => (e.id === id ? updated : e)) }));
    return updated;
  },

  removeEmpreendimento: async (id) => {
    await empreendimentosApi.remove(id);
    set((state) => ({ empreendimentos: state.empreendimentos.filter((e) => e.id !== id) }));
  },

  refreshEmpreendimentoSummary: async (id) => {
    const detail = await empreendimentosApi.get(id);
    const totalUnidades = detail.unidades.length;
    const unidadesDisponiveis = detail.unidades.filter((u) => u.status === 'disponivel').length;
    set((state) => ({
      empreendimentos: state.empreendimentos.map((e) =>
        e.id === id ? { ...e, totalUnidades, unidadesDisponiveis, updatedAt: detail.updatedAt } : e
      ),
    }));
  },
}));

export const useSelectedCorretor = () => {
  const corretores = useStore((s) => s.corretores);
  const selectedCorretorId = useStore((s) => s.selectedCorretorId);
  return corretores.find((l) => l.id === selectedCorretorId) ?? null;
};

export const useFilteredCorretores = () => {
  const corretores = useStore((s) => s.corretores);
  const filterTemperatura = useStore((s) => s.filterTemperatura);
  const filterEtapa = useStore((s) => s.filterEtapa);
  const filterResponsavel = useStore((s) => s.filterResponsavel);
  const filterCanalOrigem = useStore((s) => s.filterCanalOrigem);
  const filterTipoInteracao = useStore((s) => s.filterTipoInteracao);
  const filterVendas = useStore((s) => s.filterVendas);
  const filterSommar = useStore((s) => s.filterSommar);
  const filterDiasSemVender = useStore((s) => s.filterDiasSemVender);
  const searchQuery = useStore((s) => s.searchQuery);

  /**
   * Quem é participante do SÕMMAR, para o filtro alcançar também os cards de NEGÓCIO.
   *
   * O card filho não tem `sommarAdesaoEm` — o participante é a pessoa, não o negócio —, então
   * filtrar só pelo campo esconderia justamente as negociações de quem participa. O Set é
   * montado uma vez por render, e não dentro do `.filter`, que faria uma varredura da lista
   * inteira por card.
   */
  const participantesSommar = new Set(
    corretores.filter((c) => c.sommarAdesaoEm).map((c) => c.id)
  );
  const participaDoSommar = (l: Corretor) =>
    Boolean(l.sommarAdesaoEm) || (l.parentCorretorId ? participantesSommar.has(l.parentCorretorId) : false);

  return corretores.filter((l) => {
    // Perdido CONTINUA na lista: ele alimenta a coluna "Perdidos" do pipeline. Quem tira o
    // card das colunas de etapa é o próprio Pipeline, pelo status. Arquivado some mesmo.
    if (l.status === 'arquivado') return false;
    if (filterTemperatura !== 'all' && l.temperatura !== filterTemperatura) return false;
    if (filterEtapa !== 'all' && l.etapa !== filterEtapa) return false;
    if (filterCanalOrigem !== 'all' && l.canalOrigem !== filterCanalOrigem) return false;
    // Basta ter UMA atividade do tipo — não procura no texto do que foi escrito.
    if (filterTipoInteracao !== 'all' && !(l.tiposInteracao ?? []).includes(filterTipoInteracao)) return false;
    // Histórico de venda do CORRETOR (card raiz + negócios gerados), não deste card.
    if (filterVendas === 'ja_vendeu' && (l.totalVendas ?? 0) === 0) return false;
    if (filterVendas === 'nunca_vendeu' && (l.totalVendas ?? 0) > 0) return false;
    if (filterSommar === 'participantes' && !participaDoSommar(l)) return false;
    if (filterSommar === 'nao_participantes' && participaDoSommar(l)) return false;
    if (filterDiasSemVender !== 'all') {
      const dias = diasSemVender(l);
      // Quem nunca vendeu fica de fora deste corte: não há data a partir da qual contar. Para
      // achar esses, o filtro é o "Nunca vendeu" ao lado — são perguntas comerciais diferentes.
      if (dias === null || dias < filterDiasSemVender) return false;
    }
    if (filterResponsavel !== 'all') {
      const match =
        l.responsavelSDR === filterResponsavel ||
        l.responsavelGV === filterResponsavel ||
        l.responsavelGR === filterResponsavel;
      if (!match) return false;
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        l.nomeCorretor.toLowerCase().includes(q) ||
        l.imobiliaria.toLowerCase().includes(q) ||
        (l.clienteFinalNome?.toLowerCase().includes(q) ?? false) ||
        l.clientesFinais.some((cf) => cf.nome.toLowerCase().includes(q))
      );
    }
    return true;
  });
};

export const useUsersByCargo = (cargo: UserProfile['cargo']) => {
  const users = useStore((s) => s.users);
  return users.filter((u) => u.cargo === cargo && u.ativo).map((u) => u.nome);
};
