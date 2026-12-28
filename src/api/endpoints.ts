import { apiFetch, downloadFile } from './client.js';
import { corpoJsonComprimido, conferirTamanho } from '../lib/corpoComprimido';
import {
  mapUserFromApi, mapCorretorFromApi, mapCreateCorretorToApi, mapCorretorUpdateToApi,
  mapEmailTemplateFromApi, mapEmailCampaignFromApi, mapChatMessageFromApi, mapCargoToApi,
  mapDestinatarioTipoToApi, mapRodadaFromApi, statusAprovacaoRodadaParaApi, mapRodadaListItemFromApi, mapCreateRodadaToApi, mapNotificacaoFromApi,
  mapEmpreendimentoFromApi, mapEmpreendimentoDetailFromApi, mapUnidadeFromApi, mapStatusUnidadeToApi,
  mapLogAcaoFromApi, mapTipoInteracaoFromApi, mapClienteFinalComContextoFromApi, mapAtividadeAgendaFromApi,
  type ApiUser, type ApiCorretor, type ApiEmailTemplate, type ApiEmailCampaign, type ApiChatMessage,
  type ApiRodada, type ApiRodadaResumo, type ApiNotificacao, type ApiEmpreendimento, type ApiEmpreendimentoDetail, type ApiUnidade,
  type ApiLogAcao, type ApiClienteFinalComContexto, type ApiAtividadeAgenda,
  type CreateCorretorPayload, type AppUser,
  mapWhatsappTemplateFromApi, mapWhatsappCampaignFromApi, mapWhatsappCampaignDetalheFromApi, mapWhatsappOptOutFromApi,
  type ApiWhatsappTemplate, type ApiWhatsappCampaign, type ApiWhatsappCampaignDetalhe, type ApiWhatsappOptOut,
} from './mappers.js';
import type {
  Corretor, ClienteFinal, ClienteFinalComContexto, Interacao, Proposta, PropostaAnexo, EmailTemplate, EmailCampaign,
  Placar, CatalogoPlacar, CatalogoIndicadores, ApuracaoBimestre, AjusteIndicador,
  ChatMessage, DestinatarioTipo, UserCargo, Rodada, RodadaResumo, CreateRodadaPayload, Notificacao,
  StatusAprovacaoRodada,
  Empreendimento, EmpreendimentoDetail, CreateEmpreendimentoPayload, Unidade, CreateUnidadePayload,
  LogAcao, TipoInteracao, AniversarioAgenda, SaudacaoAniversario, CreateWhatsappCampaignPayload,
  EventoAgenda, EventoAgendaDetalhe,
  TabelaEmpreendimentoResumo, TabelaEmpreendimentoDetalhe, CelulaAlterada, LembreteCompromisso,
  CorretorDuplicado,
} from '../types';

export type { CreateCorretorPayload, AppUser } from './mappers.js';

// ── Auth ───────────────────────────────────────────────────────────

export interface LoginResult {
  token: string;
  user: { id: string; nome: string; email: string; cargo: string; cor: string; deveTrocarSenha: boolean; whatsappNumeroExibicao?: string | null };
}

export interface MeResult {
  id: string;
  nome: string;
  email: string;
  cargo: string;
  cor: string;
  deveTrocarSenha: boolean;
  whatsappNumeroExibicao?: string | null;
}

export const authApi = {
  login: (email: string, senha: string) =>
    apiFetch<LoginResult>('/api/auth/login', { method: 'POST', body: { email, senha } }),
  me: () => apiFetch<MeResult>('/api/auth/me'),
  forgotPassword: (email: string) =>
    apiFetch<{ message: string }>('/api/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token: string, novaSenha: string) =>
    apiFetch<{ message: string }>('/api/auth/reset-password', { method: 'POST', body: { token, novaSenha } }),
  // Troca de senha revoga a sessão atual no servidor (tokenVersion), então a API já devolve
  // um token novo — sem isso, a próxima chamada autenticada falharia com o token antigo.
  changePassword: (senhaAtual: string, novaSenha: string) =>
    apiFetch<{ message: string; token: string }>('/api/auth/change-password', { method: 'POST', body: { senhaAtual, novaSenha } }),
  // Revoga a sessão no servidor (tokenVersion) — "sair" deixa de ser só limpar o localStorage.
  logout: () => apiFetch<{ message: string }>('/api/auth/logout', { method: 'POST' }),
};

// ── Users ──────────────────────────────────────────────────────────

export const usersApi = {
  list: async (): Promise<AppUser[]> => {
    const users = await apiFetch<ApiUser[]>('/api/users');
    return users.map(mapUserFromApi);
  },
  // Sem campo de senha: o backend gera uma senha provisória e manda por e-mail (ver POST /api/users).
  create: (data: { nome: string; email: string; cargo: UserCargo; cor?: string; whatsappPhoneNumberId?: string; whatsappNumeroExibicao?: string }) =>
    apiFetch<ApiUser>('/api/users', { method: 'POST', body: { ...data, cargo: mapCargoToApi(data.cargo) } }).then(mapUserFromApi),
  // `confirmarTroca` libera a renomeação de uma conta que já tem histórico: o backend recusa
  // com 409 sem ele, porque renomear transfere atividades e metas para o novo nome.
  update: (id: string, data: Partial<{ nome: string; cargo: UserCargo; cor: string; ativo: boolean; whatsappPhoneNumberId: string; whatsappNumeroExibicao: string; confirmarTroca: boolean }>) => {
    const payload: Record<string, unknown> = { ...data };
    if (data.cargo) payload.cargo = mapCargoToApi(data.cargo);
    return apiFetch<ApiUser>(`/api/users/${id}`, { method: 'PATCH', body: payload }).then(mapUserFromApi);
  },
  remove: (id: string) => apiFetch<void>(`/api/users/${id}`, { method: 'DELETE' }),
  // Dispara o e-mail com o link de redefinição de senha para o próprio usuário (só Diretora).
  sendPasswordReset: (id: string) =>
    apiFetch<{ message: string }>(`/api/users/${id}/send-password-reset`, { method: 'POST' }),
};

// ── Corretores ──────────────────────────────────────────────────────

export interface ImobiliariaMatch {
  id: string;
  nomeCorretor: string;
  imobiliaria: string;
  responsavelSDR: { nome: string } | null;
  responsavelGV: { nome: string } | null;
  responsavelGR: { nome: string } | null;
}

export interface CorretoresPagedParams {
  page?: number;
  pageSize?: number;
  /** Minúsculo, como no app (`ativo`, `nutricao`...) — convertido pra o enum do backend aqui dentro. */
  status?: string;
  search?: string;
  sort?: 'nomeCorretor' | 'etapa' | 'temperatura' | 'dataUltimaInteracao' | 'dataEntrada';
  dir?: 'asc' | 'desc';
  /**
   * `'participantes'` deixa só quem aderiu ao SÕMMAR. Vai ao SERVIDOR porque esta tela pagina
   * de verdade: filtrar na página já carregada devolveria "300 de 1568" com três participantes
   * à vista, e a contagem mentiria.
   */
  sommar?: 'participantes';
  /**
   * `'corretor'` tira da lista os cards de CLIENTE FINAL. O Pipeline NÃO manda isto — lá os
   * cards de negócio são a coluna Leads.
   */
  tipo?: 'corretor';
}

export interface CorretoresPagedResult {
  corretores: Corretor[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ClientesPagedParams {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: 'nome' | 'dataAdicionado' | 'orcamento';
  dir?: 'asc' | 'desc';
  /** 'nao' = tela de Leads, 'sim' = Nossos clientes. Omitido traz os dois. */
  comprou?: 'todos' | 'sim' | 'nao';
}

export interface ClientesPagedResult {
  clientes: (ClienteFinalComContexto & { comprou: boolean })[];
  total: number;
  page: number;
  pageSize: number;
}

export const corretoresApi = {
  list: async (): Promise<Corretor[]> => {
    // 2000: teto seguro pra sempre trazer a base inteira — usado só pelo Pipeline (kanban),
    // que ainda filtra/ordena no client (é um quadro, não dá pra paginar de verdade sem
    // redesenhar a tela). Corretores e Clientes NÃO usam mais isto: cada uma pagina de
    // verdade (listPaged / listClientesPaged logo abaixo), com o total real do banco.
    const res = await apiFetch<{ corretores: ApiCorretor[]; total: number }>('/api/corretores', { query: { pageSize: 2000 } });
    return res.corretores.map(mapCorretorFromApi);
  },
  // Sonda leve pra detectar corretores novos (ex.: inseridos direto no banco pelo Make): só o
  // total do banco e o cadastro mais recente (pageSize=1) — barata o bastante pra rodar a cada
  // poucos segundos, ao contrário de rebuscar a listagem inteira (list acima).
  sonda: async (): Promise<{ total: number; maisRecenteId: string | null }> => {
    const res = await apiFetch<{ corretores: { id: string }[]; total: number }>('/api/corretores', {
      query: { pageSize: 1, sort: 'dataEntrada', dir: 'desc' },
    });
    return { total: res.total, maisRecenteId: res.corretores[0]?.id ?? null };
  },
  // Paginação real (usada pela tela de Corretores): `total` é sempre a contagem do banco pro
  // filtro aplicado, nunca o tamanho da página carregada — é o que corrige o número "travado"
  // que antes vinha de `filtered.length` sobre um recorte client-side.
  listPaged: async (params: CorretoresPagedParams): Promise<CorretoresPagedResult> => {
    const { status, ...rest } = params;
    const res = await apiFetch<{ corretores: ApiCorretor[]; total: number; page: number; pageSize: number }>(
      '/api/corretores',
      { query: { ...rest, status: status && status !== 'all' ? status.toUpperCase() : undefined } }
    );
    return { ...res, corretores: res.corretores.map(mapCorretorFromApi) };
  },
  // Idem, mas pra tela de Clientes — GET /api/corretores/clientes (ver corretoresRouter no
  // backend). Cada linha já vem achatada com o contexto do corretor responsável e `comprou`
  // calculado no servidor.
  listClientesPaged: async (params: ClientesPagedParams): Promise<ClientesPagedResult> => {
    const res = await apiFetch<{ clientes: ApiClienteFinalComContexto[]; total: number; page: number; pageSize: number }>(
      '/api/corretores/clientes',
      { query: { ...params } }
    );
    return { ...res, clientes: res.clientes.map(mapClienteFinalComContextoFromApi) };
  },
  get: (id: string): Promise<Corretor> => apiFetch<ApiCorretor>(`/api/corretores/${id}`).then(mapCorretorFromApi),
  create: (payload: CreateCorretorPayload): Promise<Corretor> =>
    apiFetch<ApiCorretor>('/api/corretores', { method: 'POST', body: mapCreateCorretorToApi(payload) }).then(mapCorretorFromApi),
  update: (
    id: string,
    updates: Partial<Corretor>,
    responsavelIds?: { responsavelSDRId?: string | null; responsavelGVId?: string | null; responsavelGRId?: string | null }
  ): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}`, {
      method: 'PATCH',
      body: { ...mapCorretorUpdateToApi(updates), ...responsavelIds },
    }).then(mapCorretorFromApi),
  move: (id: string, etapa: number): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/move`, { method: 'POST', body: { etapa } }).then(mapCorretorFromApi),
  archive: (id: string, motivo: string): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/archive`, { method: 'POST', body: { motivo } }).then(mapCorretorFromApi),
  /**
   * Desfaz o arquivamento: o card volta a ATIVO na mesma etapa e reaparece no Pipeline.
   *
   * Rota própria, e não um `move` para a etapa atual: mover dispara a automação de etapa, e um
   * card parado na 5 ou na 6 mandaria aviso de "novo corretor distribuído" para o GR ou o GV
   * por uma distribuição que não aconteceu.
   */
  unarchive: (id: string): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/unarchive`, { method: 'POST' }).then(mapCorretorFromApi),
  /**
   * Cards que são provavelmente a mesma pessoa deste — pela MESMA regra do cadastro (telefone
   * e CPF), e não por nome: os pares reais quase nunca têm o nome igual ("Rudi Sauer" e "Alpha
   * Negócios Imobiliários (Rudi)"), então procurar por nome é o que não acha nenhum deles.
   */
  duplicados: (id: string): Promise<CorretorDuplicado[]> =>
    apiFetch<CorretorDuplicado[]>(`/api/corretores/${id}/duplicados`),
  /**
   * Junta o duplicado NESTE card: o histórico dele vem para cá e ele é arquivado. Só Diretoria.
   */
  juntar: (id: string, duplicadoId: string): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/juntar`, { method: 'POST', body: { duplicadoId } })
      .then(mapCorretorFromApi),
  markAsWon: (id: string, valor: number): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/mark-won`, { method: 'POST', body: { valor } }).then(mapCorretorFromApi),
  markAsLost: (id: string, motivo: string): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/mark-lost`, { method: 'POST', body: { motivo } }).then(mapCorretorFromApi),
  remove: (id: string): Promise<void> => apiFetch<void>(`/api/corretores/${id}`, { method: 'DELETE' }),
  gerarNegocio: (id: string, clienteFinalId: string): Promise<Corretor> =>
    apiFetch<ApiCorretor>(`/api/corretores/${id}/gerar-negocio`, { method: 'POST', body: { clienteFinalId } }).then(mapCorretorFromApi),

  // `id` nulo cadastra o lead SEM corretor vinculado — o que chega direto na PHACZ. A rota é
  // outra, sem o corretor no caminho: lá é o corretor da URL que autoriza a operação, e aqui
  // não existe corretor nenhum de quem herdar permissão.
  addCliente: (
    id: string | null,
    data: Omit<ClienteFinal, 'id' | 'dataAdicionado' | 'negocioGerado' | 'negocioCorretorId'>
  ) =>
    apiFetch(id ? `/api/corretores/${id}/clientes` : '/api/corretores/clientes', {
      method: 'POST',
      body: data,
    }),

  // `novoCorretorId` reatribui o cliente a outro corretor; omitido mantém o atual.
  // `id` nulo é o cliente que ainda não tem corretor; passar `novoCorretorId` junto é o que
  // o VINCULA pela primeira vez. É a mesma linha que continua — nada é recriado, então data
  // de cadastro, rodada e observações seguem como estavam.
  updateCliente: (
    id: string | null,
    cfId: string,
    data: Omit<ClienteFinal, 'id' | 'dataAdicionado' | 'negocioGerado' | 'negocioCorretorId'>,
    novoCorretorId?: string
  ) =>
    apiFetch(id ? `/api/corretores/${id}/clientes/${cfId}` : `/api/corretores/clientes/${cfId}`, {
      method: 'PATCH',
      body: { ...data, ...(novoCorretorId ? { corretorId: novoCorretorId } : {}) },
    }),

  checkImobiliaria: (nome: string) =>
    apiFetch<{ existentes: ImobiliariaMatch[] }>('/api/corretores/imobiliaria-existente', { query: { nome } }),
  removeCliente: (id: string, cfId: string) =>
    apiFetch<void>(`/api/corretores/${id}/clientes/${cfId}`, { method: 'DELETE' }),

  /**
   * Sobe UM anexo (arquivo ou áudio) de atividade. Vários anexos são enviados chamando isto
   * em série, um por arquivo — cada requisição fica abaixo do limite de tamanho do provedor.
   * Vai sob o corretor porque só quem pode escrever no card pode anexar nele.
   */
  uploadAnexoAtividade: (id: string, file: File): Promise<{ url: string; nome: string; tipoMime: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string; nome: string; tipoMime: string }>(
      `/api/corretores/${id}/interacoes/assets`,
      { method: 'POST', body: form }
    );
  },

  addInteracao: (id: string, data: Omit<Interacao, 'id'>) =>
    apiFetch(`/api/corretores/${id}/interacoes`, {
      method: 'POST',
      body: {
        tipo: data.tipo.toUpperCase(),
        resumo: data.resumo,
        etapa: data.etapa,
        data: data.data,
        // Fim do compromisso, nos tipos com duração (visitas na obra/imobiliária, almoço e
        // evento). O backend exige este campo nesses tipos e recusa fim antes do início.
        dataFim: data.dataFim,
        // URLs dos anexos já subidos por uploadAnexoAtividade — arquivos e/ou áudios.
        anexosUrls: data.anexosUrls,
        propostaId: data.propostaId,
        // Sem estes três o placar de metas não recebe nada: modalidade e empreendimento
        // alimentam as linhas da planilha, e responsavelId credita a atividade a quem de
        // fato a realizou (o backend cai no usuário logado se vier vazio).
        modalidade: data.modalidade,
        empreendimento: data.empreendimento,
        responsavelId: data.responsavelId,
        // Atendimento qualificado do SÕMMAR — gera cupom de sorteio.
        atendimentoQualificado: data.atendimentoQualificado,
        // Critérios do treinamento qualificado — só vêm preenchidos no treinamento, e é deles
        // que sai o indicador do SDR.
        trnAcimaDeTresMilhoes: data.trnAcimaDeTresMilhoes,
        trnClienteDeCarteira: data.trnClienteDeCarteira,
        trnVendeOTicket: data.trnVendeOTicket,
        trnConheceARegiao: data.trnConheceARegiao,
        trnTemFeatDaEmpresa: data.trnTemFeatDaEmpresa,
        // Avaliado, e nenhum dos cinco se aplica — não é um sexto critério, é o que separa o
        // perfil respondido do nunca preenchido.
        trnForaDoFit: data.trnForaDoFit,
        // Observação do perfil — opcional, e só vem quando as caixas foram mostradas.
        trnObservacao: data.trnObservacao,
      },
    }),

  /**
   * Marca um compromisso como cancelado, com o motivo (hoje só o treinamento — ver
   * PODE_CANCELAR em utils.ts). A atividade NÃO é apagada: o treinamento que foi marcado e não
   * aconteceu é exatamente o dado que alimenta a taxa de churn no Dashboard.
   */
  cancelarAtividade: (id: string, interacaoId: string, motivo: string) =>
    apiFetch<void>(`/api/corretores/${id}/interacoes/${interacaoId}/cancelamento`, {
      method: 'PATCH',
      body: { motivo },
    }),

  /** Desfaz o cancelamento — cancelar por engano é fácil demais pra não ter volta. */
  reverterCancelamentoAtividade: (id: string, interacaoId: string) =>
    apiFetch<void>(`/api/corretores/${id}/interacoes/${interacaoId}/cancelamento`, { method: 'DELETE' }),

  /**
   * Preenche o perfil do parceiro num treinamento JÁ REGISTRADO.
   *
   * Os cinco critérios só são observáveis durante o encontro: quem agenda na quarta para a
   * sexta não sabe se o parceiro tem cliente de carteira. Por isso o treinamento é marcado
   * sem eles e volta a aceitá-los depois — é aqui que o indicador do bimestre se completa.
   *
   * Manda sempre os cinco: desmarcar precisa valer tanto quanto marcar, e omitir um campo
   * seria indistinguível de desmarcá-lo.
   *
   * Vai junto a observação (`trnObservacao`), que é texto e opcional. A tela sempre a manda —
   * em branco quando o campo está vazio, que é como se apaga uma observação escrita antes.
   */
  salvarPerfilTreinamento: (
    id: string,
    interacaoId: string,
    perfil: Record<string, boolean | string>
  ) =>
    apiFetch<void>(`/api/corretores/${id}/interacoes/${interacaoId}/perfil-treinamento`, {
      method: 'PATCH',
      body: perfil,
    }),

  /**
   * Sobe UM anexo de proposta e devolve o identificador para mandar junto com a proposta.
   *
   * Um arquivo por requisição, como nos anexos de atividade: o limite de tamanho do provedor é
   * por requisição, então vários juntos derrubariam todos de uma vez. Quem chama sobe em série.
   */
  uploadPropostaAnexo: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<PropostaAnexo>(`/api/corretores/${id}/propostas/anexos`, { method: 'POST', body: form });
  },

  /** A proposta vai como JSON, com a lista de anexos JÁ subidos (ver uploadPropostaAnexo). */
  addProposta: (id: string, data: Omit<Proposta, 'id'>) =>
    apiFetch(`/api/corretores/${id}/propostas`, { method: 'POST', body: data }),

  /** Acrescenta anexos a uma proposta já registrada — o documento costuma chegar depois. */
  addPropostaAnexos: (id: string, propostaId: string, anexos: PropostaAnexo[]) =>
    apiFetch(`/api/corretores/${id}/propostas/${propostaId}/anexos`, { method: 'POST', body: { anexos } }),

  /** Remove um anexo pelo identificador — índice mudaria de lugar se outra pessoa removesse antes. */
  removePropostaAnexo: (id: string, propostaId: string, arquivo: string) =>
    apiFetch(`/api/corretores/${id}/propostas/${propostaId}/anexos`, { method: 'DELETE', body: { arquivo } }),
  updateProposta: (id: string, propostaId: string, data: Partial<Proposta>) => {
    const payload: Record<string, unknown> = { ...data };
    if (data.status) payload.status = data.status.toUpperCase();
    return apiFetch(`/api/corretores/${id}/propostas/${propostaId}`, { method: 'PATCH', body: payload });
  },
  /** Pelo ÍNDICE do anexo na lista da proposta — ver PropostaAnexo em types.ts. */
  downloadPropostaAnexo: (id: string, propostaId: string, indice: number, filename: string) =>
    downloadFile(`/api/corretores/${id}/propostas/${propostaId}/anexos/${indice}`, filename),
};

// ── Dashboard ──────────────────────────────────────────────────────

export interface AtividadeRecente {
  id: string;
  tipo: TipoInteracao;
  data: string;
  resumo: string;
  corretorId: string;
  corretorNome: string;
  corretorEtapa: number;
}

/** Um treinamento que foi marcado e não aconteceu, com o motivo que quem cancelou escreveu. */
export interface TreinamentoCancelado {
  id: string;
  corretorId: string;
  corretorNome: string;
  /** Quando o treinamento estava marcado. */
  data: string;
  canceladoEm: string;
  motivo: string;
  responsavelNome: string | null;
}

export interface ChurnTreinamentos {
  agendados: number;
  cancelados: number;
  realizados: number;
  /** Percentual inteiro de treinamentos marcados que foram cancelados. */
  taxaChurn: number;
  recentes: TreinamentoCancelado[];
}

export const dashboardApi = {
  overview: () => apiFetch('/api/dashboard/overview'),

  /**
   * Churn de treinamentos da Visão Geral. Vem do backend porque conta ATIVIDADES de
   * treinamento da base inteira, e a listagem leve de corretores não traz interações.
   */
  treinamentos: () => apiFetch<ChurnTreinamentos>('/api/dashboard/treinamentos'),
  metas: (periodo: string) => apiFetch<unknown[]>('/api/dashboard/metas', { query: { periodo } }),
  upsertMeta: (data: { userId: string; periodo: string; tipo: 'VOLUME' | 'VALOR' | 'CONVERSAO'; valorMeta: number }) =>
    apiFetch('/api/dashboard/metas', { method: 'POST', body: data }),
  ranking: (periodo: string) => apiFetch<unknown[]>('/api/dashboard/ranking', { query: { periodo } }),

  // Movidos pro backend porque dependiam de `corretor.interacoes`/`.propostas` completos, que
  // a listagem leve de corretores não traz mais — ver DashGR/DashGV em Dashboard.tsx.
  atividadesGr: async (): Promise<{ visitasRealizadas: number; whatsappEnviados: number; recentActivities: AtividadeRecente[] }> => {
    const res = await apiFetch<{
      visitasRealizadas: number;
      whatsappEnviados: number;
      recentActivities: (Omit<AtividadeRecente, 'tipo'> & { tipo: string })[];
    }>('/api/dashboard/atividades-gr');
    return { ...res, recentActivities: res.recentActivities.map((a) => ({ ...a, tipo: mapTipoInteracaoFromApi(a.tipo) })) };
  },
  atividadesGv: () =>
    apiFetch<{
      propostasPendentes: number;
      propostasAceitas: number;
      primeiraPropostaPorCorretor: Record<string, { valor: number }>;
    }>('/api/dashboard/atividades-gv'),
  tempoPrimeiroContatoGrGv: () => apiFetch<{ avgHoras: number }>('/api/dashboard/tempo-primeiro-contato-gr-gv'),
};

// ── PHACZ IA ─────────────────────────────────────────────────────────

export const iaApi = {
  chat: async (message: string): Promise<ChatMessage & { simulated: boolean }> => {
    const res = await apiFetch<ApiChatMessage & { simulated: boolean }>('/api/ia/chat', { method: 'POST', body: { message } });
    return { ...mapChatMessageFromApi(res), simulated: res.simulated };
  },
  history: async (): Promise<ChatMessage[]> => {
    const res = await apiFetch<ApiChatMessage[]>('/api/ia/history');
    return res.map(mapChatMessageFromApi);
  },
  clearHistory: () => apiFetch<void>('/api/ia/history', { method: 'DELETE' }),
};

// ── Email Marketing ──────────────────────────────────────────────────

export const emailApi = {
  uploadAsset: (file: File): Promise<{ url: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string }>('/api/email/assets', { method: 'POST', body: form });
  },
  templates: {
    list: async (): Promise<EmailTemplate[]> => {
      const res = await apiFetch<ApiEmailTemplate[]>('/api/email/templates');
      return res.map(mapEmailTemplateFromApi);
    },
    create: (data: Omit<EmailTemplate, 'id' | 'criadoEm' | 'atualizadoEm'>): Promise<EmailTemplate> =>
      apiFetch<ApiEmailTemplate>('/api/email/templates', { method: 'POST', body: data }).then(mapEmailTemplateFromApi),
    update: (id: string, data: Partial<Omit<EmailTemplate, 'id' | 'criadoEm' | 'atualizadoEm'>>): Promise<EmailTemplate> =>
      apiFetch<ApiEmailTemplate>(`/api/email/templates/${id}`, { method: 'PATCH', body: data }).then(mapEmailTemplateFromApi),
    remove: (id: string): Promise<void> => apiFetch<void>(`/api/email/templates/${id}`, { method: 'DELETE' }),
    duplicate: (id: string): Promise<EmailTemplate> =>
      apiFetch<ApiEmailTemplate>(`/api/email/templates/${id}/duplicate`, { method: 'POST' }).then(mapEmailTemplateFromApi),
  },
  campaigns: {
    list: async (): Promise<EmailCampaign[]> => {
      const res = await apiFetch<ApiEmailCampaign[]>('/api/email/campaigns');
      return res.map(mapEmailCampaignFromApi);
    },
    remove: (id: string): Promise<void> => apiFetch<void>(`/api/email/campaigns/${id}`, { method: 'DELETE' }),
    send: async (data: {
      templateId: string;
      destinatarioTipo: DestinatarioTipo;
      etapaAlvo?: number;
      tipoInteresseAlvo?: string;
      corretorIds?: string[];
    }): Promise<{ campaign: EmailCampaign; resultadoEnvio: { simulated: boolean; enviados: number; falhas: number } }> => {
      const res = await apiFetch<{ campaign: ApiEmailCampaign; resultadoEnvio: { simulated: boolean; enviados: number; falhas: number } }>(
        '/api/email/campaigns/send',
        { method: 'POST', body: { ...data, destinatarioTipo: mapDestinatarioTipoToApi(data.destinatarioTipo) } }
      );
      return { campaign: mapEmailCampaignFromApi(res.campaign), resultadoEnvio: res.resultadoEnvio };
    },
  },
};

// ── Tabela de Empreendimentos ─────────────────────────────────────

export const tabelasEmpreendimentosApi = {
  list: () => apiFetch<TabelaEmpreendimentoResumo[]>('/api/tabelas-empreendimentos'),
  get: (id: string) => apiFetch<TabelaEmpreendimentoDetalhe>(`/api/tabelas-empreendimentos/${id}`),

  /**
   * O cabeçalho da tabela SEM a planilha, com a contagem de abas no lugar.
   *
   * A planilha vem depois, uma aba por vez (ver lerAba). Trazê-la inteira obrigava o servidor a
   * montá-la em objetos e a serializá-la de novo para a resposta — as mesmas cópias simultâneas
   * que matavam o salvamento, agora na leitura.
   */
  cabecalho: (id: string) =>
    apiFetch<TabelaEmpreendimentoDetalhe & { totalAbas: number }>(
      `/api/tabelas-empreendimentos/${id}`,
      { query: { semDados: '1' } }
    ),

  /** Uma aba da planilha, pelo índice. */
  lerAba: (id: string, indice: number) =>
    apiFetch<unknown>(`/api/tabelas-empreendimentos/${id}/abas/${indice}`),
  create: (nome: string) =>
    apiFetch<{ id: string; nome: string }>('/api/tabelas-empreendimentos', { method: 'POST', body: { nome } }),
  /**
   * Grava um LOTE DE ABAS da planilha. Chamado em sequência; o Postgres é quem junta.
   *
   * Nem a pasta inteira num corpo só cabia: o backend roda numa instância de 512 MB, e o
   * caminho até o texto — corpo comprimido, Buffer descomprimido, string (dois bytes por
   * caractere acentuado em V8) e o parse — mantém quatro cópias do mesmo conteúdo vivas ao
   * mesmo tempo. Em lotes, nenhuma passa de um ou dois MB.
   *
   * `abasJson` é TEXTO, e não objeto: assim a aba não é montada no servidor em momento nenhum.
   */
  salvarAbas: async (
    id: string,
    lote: { pagina: number; total: number; nome?: string; abasJson: string }
  ) => {
    const corpo = await corpoJsonComprimido(lote);
    conferirTamanho(corpo, 'Essa aba é grande demais sozinha — divida a planilha em mais de uma tabela.');
    return apiFetch<{ ok: boolean; atualizadoEm?: string; atualizadoPorNome?: string | null }>(
      `/api/tabelas-empreendimentos/${id}/planilha`,
      { method: 'POST', body: corpo.body, headers: corpo.headers }
    );
  },

  /**
   * Grava UM lote de células. Chamado em sequência, uma vez por página.
   *
   * A página 0 limpa o que havia: o conjunto enviado substitui o anterior.
   */
  salvarCelulas: (
    id: string,
    lote: { pagina: number; total: number; celulas: CelulaAlterada[] }
  ) =>
    apiFetch<{ ok: boolean; gravadas: number }>(
      `/api/tabelas-empreendimentos/${id}/celulas`,
      { method: 'POST', body: lote }
    ),
  remove: (id: string) => apiFetch<void>(`/api/tabelas-empreendimentos/${id}`, { method: 'DELETE' }),
};

// ── Agenda / Aniversários ──────────────────────────────────────────

export const agendaApi = {
  aniversarios: (ano: number, mes: number) =>
    apiFetch<AniversarioAgenda[]>('/api/agenda/aniversarios', { query: { ano, mes } }),
  sugestao: (corretorId: string) =>
    apiFetch<{ mensagem: string; gerado: boolean }>(`/api/agenda/aniversarios/${corretorId}/sugestao`, { method: 'POST' }),
  registrar: (corretorId: string, ano: number, mensagem: string) =>
    apiFetch<{ saudacao: SaudacaoAniversario }>(`/api/agenda/aniversarios/${corretorId}/registrar`, {
      method: 'POST',
      body: { ano, mensagem },
    }),
  /**
   * Compromissos/atividades no mês (ligações, visitas, reuniões etc.). Para a Diretoria vêm os
   * de toda a equipe — `responsavelId` restringe a uma pessoa; os demais cargos recebem sempre
   * só os próprios, independente do que for mandado aqui (o servidor decide).
   */
  atividades: (ano: number, mes: number, responsavelId?: string) =>
    apiFetch<ApiAtividadeAgenda[]>('/api/agenda/atividades', {
      query: { ano, mes, ...(responsavelId ? { responsavelId } : {}) },
    }).then((rows) => rows.map(mapAtividadeAgendaFromApi)),

  /**
   * Eventos criados na agenda. Mesma regra de visibilidade das atividades: a Diretoria vê os
   * de todo mundo, os demais só os seus — quem decide é o servidor.
   */
  eventos: (ano: number, mes: number, responsavelId?: string) =>
    apiFetch<EventoAgenda[]>('/api/agenda/eventos', {
      query: { ano, mes, ...(responsavelId ? { responsavelId } : {}) },
    }),

  /** Todos os eventos, para escolher a origem de um corretor — sem recorte por pessoa. */
  todosEventos: () => apiFetch<EventoAgenda[]>('/api/agenda/eventos/todos'),

  /** Evento com os corretores captados nele. */
  evento: (id: string) => apiFetch<EventoAgendaDetalhe>(`/api/agenda/eventos/${id}`),

  criarEvento: (dados: EventoAgendaPayload) =>
    apiFetch<EventoAgenda>('/api/agenda/eventos', { method: 'POST', body: dados }),

  atualizarEvento: (id: string, dados: EventoAgendaPayload) =>
    apiFetch<EventoAgenda>(`/api/agenda/eventos/${id}`, { method: 'PATCH', body: dados }),

  excluirEvento: (id: string) =>
    apiFetch<void>(`/api/agenda/eventos/${id}`, { method: 'DELETE' }),
};

export interface EventoAgendaPayload {
  titulo: string;
  descricao?: string;
  local?: string;
  dataInicio: string;
  dataFim: string;
}

// ── WhatsApp ───────────────────────────────────────────────────────

export const whatsappApi = {
  /**
   * Passe `corretorId` OU `clienteFinalId` (apenas um). Hoje é sempre `logOnly: true`: só
   * valida a permissão e registra a interação no card — o envio de fato é feito pela pessoa
   * no WhatsApp Web/app dela (link "click to chat"). Sem `logOnly`, tentaria enviar pela Meta.
   */
  send: (
    alvo: { corretorId: string } | { clienteFinalId: string },
    message: string,
    opts?: { logOnly?: boolean }
  ) =>
    apiFetch<{ simulated: boolean; logOnly?: boolean }>('/api/whatsapp/send', {
      method: 'POST',
      body: { ...alvo, message, ...(opts?.logOnly ? { logOnly: true } : {}) },
    }),
};

// ── WhatsApp em massa ──────────────────────────────────────────────
// Disparo iniciado pela empresa exige template aprovado na Meta (texto livre fora da janela
// de 24h é recusado), então a campanha sempre aponta para um template já aprovado.

export const whatsappBroadcastApi = {
  /**
   * `configurado` responde "as credenciais da Meta existem no servidor?"; `erro` responde "a
   * Meta aceitou a consulta?". São coisas diferentes, e misturá-las fazia a tela acusar falta
   * de configuração quando o que havia era token sem permissão ou vencido.
   */
  templates: () =>
    apiFetch<{ configurado: boolean; templates: ApiWhatsappTemplate[]; erro?: string }>(
      '/api/whatsapp/broadcast/templates'
    ).then((r) => ({
      configurado: r.configurado,
      templates: r.templates.map(mapWhatsappTemplateFromApi),
      erro: r.erro ?? '',
    })),

  campaigns: () =>
    apiFetch<ApiWhatsappCampaign[]>('/api/whatsapp/broadcast/campaigns')
      .then((rows) => rows.map(mapWhatsappCampaignFromApi)),

  campaign: (id: string) =>
    apiFetch<ApiWhatsappCampaignDetalhe>(`/api/whatsapp/broadcast/campaigns/${id}`)
      .then(mapWhatsappCampaignDetalheFromApi),

  criar: (payload: CreateWhatsappCampaignPayload) =>
    apiFetch<ApiWhatsappCampaign>('/api/whatsapp/broadcast/campaigns', {
      method: 'POST',
      body: { ...payload, destinatarioTipo: mapDestinatarioTipoToApi(payload.destinatarioTipo) },
    }).then(mapWhatsappCampaignFromApi),

  cancelar: (id: string) =>
    apiFetch<ApiWhatsappCampaign>(`/api/whatsapp/broadcast/campaigns/${id}/cancelar`, { method: 'POST' })
      .then(mapWhatsappCampaignFromApi),

  remover: (id: string) => apiFetch<void>(`/api/whatsapp/broadcast/campaigns/${id}`, { method: 'DELETE' }),

  /**
   * Quantos clientes receberiam este disparo.
   *
   * Vem do servidor porque a tela não tem a lista de clientes carregada — ela é paginada, ao
   * contrário da de corretores. `permitido: false` significa que o perfil não alcança aquele
   * público, e não que ele está vazio: a tela precisa dizer coisas diferentes nos dois casos.
   */
  publicoCliente: (tipo: 'LEADS' | 'NOSSOS_CLIENTES') =>
    apiFetch<{ total: number; permitido: boolean }>('/api/whatsapp/broadcast/publico-cliente', {
      query: { tipo },
    }),

  optOuts: () => apiFetch<ApiWhatsappOptOut[]>('/api/whatsapp/broadcast/opt-outs').then((rows) => rows.map(mapWhatsappOptOutFromApi)),

  /** Sobe a imagem/vídeo do cabeçalho e devolve a URL pública que a Meta vai baixar. */
  uploadMidia: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string }>('/api/whatsapp/broadcast/assets', { method: 'POST', body: form });
  },
};

// ── Push ───────────────────────────────────────────────────────────

export const pushApi = {
  vapidPublicKey: () => apiFetch<{ publicKey: string; configurado: boolean }>('/api/push/vapid-public-key'),
  subscribe: (subscription: PushSubscriptionJSON) =>
    apiFetch('/api/push/subscribe', { method: 'POST', body: subscription }),
  unsubscribe: (endpoint: string) => apiFetch<void>('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }),
};

// ── Exportações ────────────────────────────────────────────────────

export const exportsApi = {
  corretoresCsv: () => downloadFile('/api/exports/corretores.csv', 'corretores-phacz-crm.csv'),
  corretoresXlsx: () => downloadFile('/api/exports/corretores.xlsx', 'corretores-phacz-crm.xlsx'),
  kpisPdf: (periodo: string) => downloadFile('/api/exports/kpis.pdf', `kpis-phacz-crm-${periodo}.pdf`, { periodo }),
};

// ── Buscas salvas ──────────────────────────────────────────────────

export interface SavedSearchItem {
  id: string;
  nome: string;
  filtros: Record<string, unknown>;
  createdAt: string;
}

export const savedSearchesApi = {
  list: () => apiFetch<SavedSearchItem[]>('/api/saved-searches'),
  create: (nome: string, filtros: Record<string, unknown>) =>
    apiFetch<SavedSearchItem>('/api/saved-searches', { method: 'POST', body: { nome, filtros } }),
  remove: (id: string) => apiFetch<void>(`/api/saved-searches/${id}`, { method: 'DELETE' }),
};

// ── Canais de Origem ───────────────────────────────────────────────

export interface CanalOrigemItem {
  id: string;
  nome: string;
  ativo: boolean;
}

export const canaisOrigemApi = {
  list: () => apiFetch<CanalOrigemItem[]>('/api/canais-origem'),
  create: (nome: string) => apiFetch<CanalOrigemItem>('/api/canais-origem', { method: 'POST', body: { nome } }),
  update: (id: string, data: Partial<{ nome: string; ativo: boolean }>) =>
    apiFetch<CanalOrigemItem>(`/api/canais-origem/${id}`, { method: 'PATCH', body: data }),
  remove: (id: string) => apiFetch<void>(`/api/canais-origem/${id}`, { method: 'DELETE' }),
};

// ── Tipos de Interesse ──────────────────────────────────────────────

export interface TipoInteresseItem {
  id: string;
  nome: string;
  ativo: boolean;
}

export const tiposInteresseApi = {
  list: () => apiFetch<TipoInteresseItem[]>('/api/tipos-interesse'),
  create: (nome: string) => apiFetch<TipoInteresseItem>('/api/tipos-interesse', { method: 'POST', body: { nome } }),
  update: (id: string, data: Partial<{ nome: string; ativo: boolean }>) =>
    apiFetch<TipoInteresseItem>(`/api/tipos-interesse/${id}`, { method: 'PATCH', body: data }),
  remove: (id: string) => apiFetch<void>(`/api/tipos-interesse/${id}`, { method: 'DELETE' }),
};

// ── Imobiliárias ────────────────────────────────────────────────────

export interface ImobiliariaItem {
  id: string;
  nome: string;
  cnpj: string;
  cidade: string;
  uf: string;
  ativo: boolean;
}

export interface CreateImobiliariaPayload {
  nome: string;
  cnpj: string;
  cidade: string;
  uf: string;
}

export const imobiliariasApi = {
  list: () => apiFetch<ImobiliariaItem[]>('/api/imobiliarias'),
  create: (data: CreateImobiliariaPayload) => apiFetch<ImobiliariaItem>('/api/imobiliarias', { method: 'POST', body: data }),
  update: (id: string, data: Partial<CreateImobiliariaPayload & { ativo: boolean }>) =>
    apiFetch<ImobiliariaItem>(`/api/imobiliarias/${id}`, { method: 'PATCH', body: data }),
  remove: (id: string) => apiFetch<void>(`/api/imobiliarias/${id}`, { method: 'DELETE' }),
};

// ── Perfil da Empresa ──────────────────────────────────────────────

export interface CompanyProfile {
  id: string;
  nome: string;
  cnpj: string;
  cidade: string;
  /** Encarregado de Proteção de Dados (LGPD, art. 41) — exibido na política de privacidade. */
  dpoNome: string;
  dpoEmail: string;
  updatedAt: string;
}

export const companyProfileApi = {
  get: () => apiFetch<CompanyProfile>('/api/company-profile'),
  update: (data: Partial<{ nome: string; cnpj: string; cidade: string; dpoNome: string; dpoEmail: string }>) =>
    apiFetch<CompanyProfile>('/api/company-profile', { method: 'PATCH', body: data }),
};

// ── Calendário de Rodadas ────────────────────────────────────────────

export const rodadasApi = {
  // Perfis sem acesso ao formulário completo (todos exceto Diretoria) recebem cada item já
  // resumido pela própria API — ver `RODADA_SUMMARY_SELECT` no backend.
  list: async (): Promise<(Rodada | RodadaResumo)[]> => {
    const res = await apiFetch<(ApiRodada | ApiRodadaResumo)[]>('/api/rodadas');
    return res.map(mapRodadaListItemFromApi);
  },
  create: (data: CreateRodadaPayload): Promise<Rodada> =>
    apiFetch<ApiRodada>('/api/rodadas', { method: 'POST', body: mapCreateRodadaToApi(data) }).then(mapRodadaFromApi),
  update: (id: string, data: CreateRodadaPayload): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}`, { method: 'PATCH', body: mapCreateRodadaToApi(data) }).then(mapRodadaFromApi),
  remove: (id: string): Promise<void> => apiFetch<void>(`/api/rodadas/${id}`, { method: 'DELETE' }),
  aprovar: (id: string): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}/aprovar`, { method: 'PATCH' }).then(mapRodadaFromApi),
  recusar: (id: string, motivo: string): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}/recusar`, { method: 'PATCH', body: { motivo } }).then(mapRodadaFromApi),
  /**
   * Muda a situação para qualquer uma, sem trava de transição — só a Diretoria. É o caminho de
   * correção (desfazer uma aprovação, por exemplo), separado dos botões do dia a dia.
   */
  mudarStatus: (id: string, status: StatusAprovacaoRodada, motivo: string): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}/status`, {
      method: 'PATCH',
      body: { status: statusAprovacaoRodadaParaApi(status), motivo },
    }).then(mapRodadaFromApi),
  /** Retira uma rodada que ainda está em aprovação. Diferente de recusar: a GR também pode. */
  cancelar: (id: string, motivo: string): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}/cancelar`, { method: 'PATCH', body: { motivo } }).then(mapRodadaFromApi),
  /** Devolve a rodada para quem cadastrou ajustar (sem recusar) — o backend avisa por e-mail. */
  solicitarCorrecao: (id: string, motivo: string): Promise<Rodada> =>
    apiFetch<ApiRodada>(`/api/rodadas/${id}/solicitar-correcao`, { method: 'PATCH', body: { motivo } }).then(mapRodadaFromApi),
  uploadAsset: (file: File): Promise<{ url: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string }>('/api/rodadas/assets', { method: 'POST', body: form });
  },
};

// ── Notificações ──────────────────────────────────────────────────────

export const notificacoesApi = {
  list: async (): Promise<{ notificacoes: Notificacao[]; naoLidas: number }> => {
    const res = await apiFetch<{ notificacoes: ApiNotificacao[]; naoLidas: number }>('/api/notificacoes');
    return { notificacoes: res.notificacoes.map(mapNotificacaoFromApi), naoLidas: res.naoLidas };
  },
  markRead: (id: string): Promise<void> =>
    apiFetch<void>(`/api/notificacoes/${id}`, { method: 'PATCH', body: { lida: true } }),
  markAllRead: (): Promise<void> => apiFetch<void>('/api/notificacoes/marcar-todas-lidas', { method: 'POST' }),
  /** Some da lista de quem apagou — cada notificação pertence a uma pessoa só. */
  remove: (id: string): Promise<void> => apiFetch<void>(`/api/notificacoes/${id}`, { method: 'DELETE' }),

  /**
   * Lembretes de compromisso que a pessoa ainda não reconheceu — alimentam o modal.
   *
   * Separado de `list` de propósito: a lista do sininho traz 50 itens de todos os tipos e é
   * marcada como lida inteira ao abrir. O modal precisa só do que ainda não teve "Ciente".
   */
  lembretes: (): Promise<LembreteCompromisso[]> =>
    apiFetch<LembreteCompromisso[]>('/api/notificacoes/lembretes'),

  /** Encerra os lembretes informados. Manda os ids vistos, não "todos". */
  darCiente: (ids: string[]): Promise<{ reconhecidos: number }> =>
    apiFetch<{ reconhecidos: number }>('/api/notificacoes/lembretes/ciente', {
      method: 'POST',
      body: { ids },
    }),
};

// ── Empreendimentos & Unidades ────────────────────────────────────────

function unidadePayloadToApi(data: CreateUnidadePayload) {
  return { ...data, status: mapStatusUnidadeToApi(data.status) };
}

export const empreendimentosApi = {
  list: async (): Promise<Empreendimento[]> => {
    const res = await apiFetch<ApiEmpreendimento[]>('/api/empreendimentos');
    return res.map(mapEmpreendimentoFromApi);
  },
  get: async (id: string): Promise<EmpreendimentoDetail> => {
    const res = await apiFetch<ApiEmpreendimentoDetail>(`/api/empreendimentos/${id}`);
    return mapEmpreendimentoDetailFromApi(res);
  },
  create: (data: CreateEmpreendimentoPayload): Promise<Empreendimento> =>
    apiFetch<ApiEmpreendimento>('/api/empreendimentos', { method: 'POST', body: data }).then(mapEmpreendimentoFromApi),
  update: (id: string, data: CreateEmpreendimentoPayload): Promise<Empreendimento> =>
    apiFetch<ApiEmpreendimento>(`/api/empreendimentos/${id}`, { method: 'PATCH', body: data }).then(mapEmpreendimentoFromApi),
  remove: (id: string): Promise<void> => apiFetch<void>(`/api/empreendimentos/${id}`, { method: 'DELETE' }),
  uploadAsset: (file: File): Promise<{ url: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string }>('/api/empreendimentos/assets', { method: 'POST', body: form });
  },
  /**
   * Catálogo como arquivo (PDF ou imagem). Rota separada da de imagens porque o filtro de
   * tipos é outro — a de capa/logo não aceita PDF.
   */
  uploadCatalogo: (file: File): Promise<{ url: string; nome: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ url: string; nome: string }>('/api/empreendimentos/catalogo', { method: 'POST', body: form });
  },
  unidades: {
    create: (empreendimentoId: string, data: CreateUnidadePayload): Promise<Unidade> =>
      apiFetch<ApiUnidade>(`/api/empreendimentos/${empreendimentoId}/unidades`, {
        method: 'POST',
        body: unidadePayloadToApi(data),
      }).then(mapUnidadeFromApi),
  },
};

export const unidadesApi = {
  update: (id: string, data: CreateUnidadePayload): Promise<Unidade> =>
    apiFetch<ApiUnidade>(`/api/unidades/${id}`, { method: 'PATCH', body: unidadePayloadToApi(data) }).then(mapUnidadeFromApi),
  remove: (id: string): Promise<void> => apiFetch<void>(`/api/unidades/${id}`, { method: 'DELETE' }),
};

// ── Histórico de Ações ──────────────────────────────────────────────
// Só existe list() — não há create/update/delete pra esse recurso, nem no backend.

export interface LogAcaoListParams {
  q?: string;
  entidade?: string;
  de?: string;
  ate?: string;
  page?: number;
  pageSize?: number;
}

export interface LogAcaoListResult {
  logs: LogAcao[];
  total: number;
  page: number;
  pageSize: number;
  entidadesDisponiveis: string[];
}

export const logAcaoApi = {
  list: async (params?: LogAcaoListParams): Promise<LogAcaoListResult> => {
    const res = await apiFetch<{
      logs: ApiLogAcao[];
      total: number;
      page: number;
      pageSize: number;
      entidadesDisponiveis: string[];
    }>('/api/logs-acao', { query: { ...params } });
    return { ...res, logs: res.logs.map(mapLogAcaoFromApi) };
  },

  /**
   * Baixa o recorte ATUAL da tela em PDF — os mesmos filtros, sem paginação.
   *
   * Manda `page`/`pageSize` de fora de propósito: o PDF cobre tudo o que o filtro encontrou,
   * não a página que está à vista. Exportar só as 30 linhas visíveis seria a armadilha óbvia.
   */
  pdf: (params?: Omit<LogAcaoListParams, 'page' | 'pageSize'>) =>
    downloadFile(
      '/api/logs-acao/pdf',
      `historico-de-acoes-${new Date().toISOString().slice(0, 10)}.pdf`,
      { ...params }
    ),
};

export const placarApi = {
  /** Catálogo: as linhas do placar e os grupos que dividem uma meta entre várias delas. */
  catalogo: () => apiFetch<CatalogoPlacar>('/api/placar/metricas'),
  get: (periodo: string) => apiFetch<Placar>('/api/placar', { query: { periodo } }),
  salvarMetas: (periodo: string, metas: { userId: string; metrica: string; valorMeta: number }[]) =>
    apiFetch<Placar>('/api/placar/metas', { method: 'PUT', body: { periodo, metas } }),
  copiarMetas: (de: string, para: string) =>
    apiFetch<Placar>('/api/placar/metas/copiar', { method: 'POST', body: { de, para } }),
  /** Meta geral de vendas do mês — o backend rateia entre os GVs ativos. */
  salvarMetaVendas: (periodo: string, valorMeta: number) =>
    apiFetch<Placar>('/api/placar/meta-vendas', { method: 'PUT', body: { periodo, valorMeta } }),
  exportarXlsx: (periodo: string) =>
    downloadFile('/api/placar/export.xlsx', `placar-metas-${periodo}.xlsx`, { periodo }),
  exportarPdf: (periodo: string) =>
    downloadFile('/api/placar/export.pdf', `placar-metas-${periodo}.pdf`, { periodo }),

  // ── Indicadores de Desempenho (bimestral) ───────────────────────
  /** Catálogo: as linhas, os pesos e os critérios do treinamento qualificado. */
  catalogoIndicadores: () => apiFetch<CatalogoIndicadores>('/api/placar/indicadores/catalogo'),
  // O mesmo recorte da tela: a Diretoria exporta todo mundo, os demais só a própria folha.
  exportarIndicadoresXlsx: (bimestre: string) =>
    downloadFile('/api/placar/indicadores/export.xlsx', `indicadores-${bimestre}.xlsx`, { bimestre }),
  exportarIndicadoresPdf: (bimestre: string) =>
    downloadFile('/api/placar/indicadores/export.pdf', `indicadores-${bimestre}.pdf`, { bimestre }),
  indicadores: (bimestre: string) =>
    apiFetch<ApuracaoBimestre>('/api/placar/indicadores', { query: { bimestre } }),
  /** Ajuste da apuração pela Diretoria. Devolve o bimestre inteiro recalculado. */
  salvarIndicadores: (bimestre: string, ajustes: AjusteIndicador[]) =>
    apiFetch<ApuracaoBimestre>('/api/placar/indicadores', { method: 'PUT', body: { bimestre, ajustes } }),
};
