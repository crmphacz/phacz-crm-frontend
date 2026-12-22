import type { UserCargo, UserProfile, Corretor } from './types';
import type { ViewMode } from './store';

/**
 * Camada central de RBAC do frontend — espelha exatamente as regras aplicadas no backend
 * (ver src/lib/permissions.ts na API). Toda checagem de "esse perfil pode fazer X" deve vir
 * daqui, em vez de `cargo === 'Marketing'` espalhado pelos componentes.
 *
 * IMPORTANTE: isso só controla o que a interface mostra/permite clicar. A segurança de
 * verdade está sempre no backend — essas funções nunca substituem o bloqueio da API.
 */

/**
 * Perfis com leitura irrestrita em todo o sistema. Ponto de partida: não escrevem em nada.
 * As exceções da Recepção (cadastrar corretor e cliente final, disparar WhatsApp em massa)
 * são liberadas uma a uma, nas funções abaixo — nunca tirando o perfil desta lista, que é o
 * que mantém o resto do sistema fechado para ele.
 */
export const READ_ONLY_GLOBAL_CARGOS: UserCargo[] = ['Administrativo', 'Recepcao'];

export function isGlobalReadOnly(user: UserProfile | null): boolean {
  return !!user && READ_ONLY_GLOBAL_CARGOS.includes(user.cargo);
}

/**
 * "Kanban próprio": GV (perfil "GRV") só edita os corretores em que é o responsável GV, GR
 * ("Gerente de Relacionamento") só os em que é o responsável GR. Diretoria sempre pode. Os
 * demais perfis nunca escrevem em corretores.
 *
 * O SDR é a exceção: além dos cards em que já é responsável, escreve em qualquer card SEM
 * responsável SDR, tenha GV atrelado ou não — os leads entram pela automação sem responsável,
 * e com a posse pura ele via o pipeline inteiro sem poder tocar em nada. Espelha
 * `canWriteCorretor` no backend.
 */
export function canWriteCorretor(user: UserProfile | null, corretor: Corretor): boolean {
  if (!user) return false;
  switch (user.cargo) {
    case 'Diretora':
    // Gerente de Estratégias trabalha a base inteira e não é responsável por card nenhum —
    // uma regra de posse o deixaria vendo tudo e sem poder tocar em nada. Excluir continua
    // fora (ver canDeleteLeadClienteOuCard).
    case 'GerenteEstrategias':
      return true;
    case 'SDR':
      // O mapper converte ausência para undefined; o backend guarda null. Vale dos dois jeitos.
      return !corretor.responsavelSDRId || corretor.responsavelSDRId === user.id;
    // O GV age SÓ nos cards em que é o Gerente de Vendas responsável.
    //
    // Card sem GV vinculado ele vê, mas não edita nem move. A Oportunidade GR já foi um pool
    // de onde o GV puxava trabalho, e isso foi desfeito a pedido do comercial: com a exceção
    // no lugar, qualquer GV abria um card sem dono e gravava o campo de Gerente de Vendas —
    // inclusive apontando outro GV. Quem distribui é o SDR e o GR.
    //
    // Espelha `canWriteCorretor` do backend. As duas precisam mudar juntas: só aqui, a tela
    // bloquearia o que a API aceita; só lá, a tela ofereceria o que a API recusa.
    case 'GV':
      return corretor.responsavelGVId === user.id;
    case 'GR':
      return corretor.responsavelGRId === user.id;
    default:
      return false;
  }
}

/**
 * Altera ALGUMA coisa já cadastrada no módulo de corretores — sem olhar posse de card.
 * Espelha o guard do router de corretores no backend, que barra Marketing, Administrativo e
 * Recepção em toda escrita que não seja criar, antes mesmo de `canWriteCorretor` rodar.
 *
 * Serve às telas que agem sobre um card sem ter o card em mãos — a agenda, que lista
 * compromissos e não corretores, e por isso não consegue chamar `canWriteCorretor`.
 *
 * A Recepção fica de fora de propósito: ela cadastra (ver `canCreateCorretor` e
 * `canCreateClienteFinal`), mas não mexe no que já existe.
 */
export function canWriteCorretoresModule(user: UserProfile | null): boolean {
  return !!user && !isGlobalReadOnly(user) && user.cargo !== 'Marketing';
}

/**
 * Criar leads: Diretoria, SDR, GR, GV e Recepção. Marketing e Administrativo não criam.
 *
 * A Recepção é a única aqui que não trabalha o card depois: ela cadastra quem ligou ou
 * apareceu e o lead segue o caminho normal do funil. Criar é tudo o que ela faz em corretores
 * — editar, mover de etapa e registrar atividade continuam fora (ver `canWriteCorretor`).
 */
export function canCreateCorretor(user: UserProfile | null): boolean {
  if (!user) return false;
  return user.cargo === 'Diretora' || user.cargo === 'SDR' || user.cargo === 'GR'
    || user.cargo === 'GV' || user.cargo === 'Recepcao' || user.cargo === 'GerenteEstrategias';
}

/**
 * Mostra o botão de cadastrar cliente final nas telas de Leads e Nossos clientes.
 *
 * O alcance de cada perfil NÃO está aqui, e sim no seletor de corretor do formulário, que é
 * alimentado pela listagem de quem está logado. Diretoria, Recepção, SDR e GE enxergam a base
 * inteira e por isso cadastram em qualquer card (espelhado em
 * CADASTRAM_CLIENTE_EM_QUALQUER_CARD no backend); o GV enxerga só o próprio kanban, então só
 * consegue escolher os cards dele — e para esses `canWriteCorretor` já basta, dos dois lados.
 *
 * O GV entrou junto com o acesso dele a estas telas: ele já cadastrava cliente pelo painel do
 * card, mas não alcançava a tela onde o cadastro é feito escolhendo o corretor.
 *
 * Quem EDITA cliente já cadastrado é outra regra, mais ampla — ver canEditClienteFinal.
 */
export function canCreateClienteFinal(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'Recepcao' || user?.cargo === 'SDR'
    || user?.cargo === 'GV' || user?.cargo === 'GerenteEstrategias';
}

/**
 * Empreendimentos e unidades — criar e editar: Diretoria e Marketing, que é quem cuida do
 * cadastro. Espelha os guards do backend (empreendimentos/routes.ts e unidades/routes.ts):
 * SDR, GV e GR apenas consultam; Administrativo e Recepção são somente-leitura no sistema todo.
 *
 * EXCLUIR não está aqui: continua só com a Diretoria (ver `canDelete` nas telas), porque apagar
 * um empreendimento leva as unidades junto e não tem volta.
 *
 * Lista de quem PODE, e não de quem não pode: com a regra invertida, todo perfil novo nascia
 * com permissão de editar e só perdia se alguém lembrasse de adicioná-lo à exceção.
 */
export function canEditEmpreendimento(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'Marketing';
}

/** Criar empreendimento/unidade: os mesmos que editam. */
export function canCreateEmpreendimento(user: UserProfile | null): boolean {
  return canEditEmpreendimento(user);
}

/** Regra global sem exceções: só a Diretoria exclui leads, clientes ou cards de kanban. */
export function canDeleteLeadClienteOuCard(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/** Agenda de aniversários: todos os perfis visualizam; só a Diretoria envia a mensagem de parabéns. */
export function canSendAniversario(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/** Calendário de Rodadas: Diretoria e GR criam/editam. Exclusão continua só com a Diretoria. */
export function canWriteRodadas(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'GR';
}

/**
 * Quem enxerga o calendário (mesmo que só em modo leitura) — hoje, todo perfil autenticado.
 *
 * O Marketing era a única exceção e deixou de ser: é quem organiza os materiais e a estrutura
 * do evento. O que ele recebe de cada rodada continua recortado pelo servidor (resumo mais a
 * seção 6, nunca orçamento nem valores — ver rodadaSelectParaCargo).
 */
export function canViewRodadas(user: UserProfile | null): boolean {
  return !!user;
}

/**
 * Diretoria e GR veem o formulário completo da rodada (as 11 seções) — GR também cria/edita
 * rodadas (ver `canWriteRodadas`), então precisa do formulário inteiro. Os demais perfis com
 * acesso ao calendário (Administrativo, Recepção, SDR, GV, GE e Marketing) só veem o resumo —
 * dia, corretor parceiro, imobiliária e cidade/UF, mais a seção de materiais no caso do
 * Marketing. Espelha `canViewFullRodada` no backend; a API já retorna só os campos permitidos
 * (ver `RodadaResumo`), isto só decide qual modal abrir.
 */
export function canViewFullRodada(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'GR';
}

/** Só a Diretoria aprova/recusa rodadas pendentes de aprovação. */
export function canApproveRodada(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/**
 * Cancelar é diferente de recusar: recusar é a Diretoria dizendo "não"; cancelar é a Gerência
 * de Relacionamento retirando o pedido porque o combinado caiu. Quem cadastra a rodada é quem
 * fica sabendo que ela deixou de existir — por isso a GR também pode.
 */
export function canCancelRodada(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'GR';
}

/** E-mail marketing: só Diretoria e Marketing usam a ferramenta (Administrativo/Recepção só leem). */
export function canWriteEmailMarketing(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'Marketing';
}

/**
 * Quem dispara WhatsApp em massa. Espelha o `requireModule` de whatsapp/broadcast.ts: todos os
 * perfis com acesso à tela enviam, menos o Administrativo, que só consulta. Recepção escreve
 * neste módulo e só nele — é a exceção ao "somente-leitura" global do perfil.
 */
export function canWriteWhatsappBroadcast(user: UserProfile | null): boolean {
  return !!user && user.cargo !== 'Administrativo';
}

/**
 * Recorte do público do disparo em massa. Espelha `getCorretorDisparoScope` no backend: SDR,
 * GV e GR só alcançam os parceiros do próprio funil; Diretoria, Marketing e Recepção alcançam
 * a base inteira. O backend aplica a mesma regra na hora de montar a fila — aqui é para a
 * contagem na tela bater com o que vai sair de fato.
 */
export function corretoresDoDisparo(user: UserProfile | null, corretores: Corretor[]): Corretor[] {
  if (!user) return [];
  switch (user.cargo) {
    case 'SDR':
      return corretores.filter((c) => c.responsavelSDRId === user.id);
    case 'GV':
      return corretores.filter((c) => c.responsavelGVId === user.id);
    case 'GR':
      return corretores.filter((c) => c.responsavelGRId === user.id);
    default:
      return corretores;
  }
}

/**
 * Registrar ATIVIDADE num card (ligação, visita, treinamento, especulação…) — e cancelar um
 * compromisso já marcado, que é a outra ponta do mesmo trabalho. Espelha
 * `canRegistrarAtividade` no backend.
 *
 * É mais aberto que `canWriteCorretor` por causa do GR: o relacionamento dele corre a base
 * inteira — visita de obra, evento, almoço com a imobiliária — e quase nada disso acontece em
 * card de que ele seja o responsável. Com a posse valendo, a atividade acontecia no mundo real
 * e não entrava no sistema.
 *
 * Registrar atividade NÃO é editar o card: o GR segue sem mover de etapa e sem mexer em dado
 * cadastral fora do próprio kanban — isso continua em `canWriteCorretor`.
 */
export function canRegistrarAtividade(user: UserProfile | null, corretor: Corretor): boolean {
  if (!user) return false;
  if (user.cargo === 'GR') return true;
  return canWriteCorretor(user, corretor);
}

/**
 * Disparo de WhatsApp para um CORRETOR (parceiro do funil). Espelha `canWhatsappCorretor` no
 * backend: Diretoria, Marketing e SDR mandam para qualquer corretor; GV e GR só para os do
 * próprio kanban; Administrativo/Recepção nunca.
 *
 * O SDR precisa estar aqui, e não em `canWriteCorretor`: a posse do card não vale para falar
 * com o lead, e as duas regras já divergiam — a tela mostrava o botão em card sem responsável
 * SDR e o servidor recusava, então a conversa nunca abria.
 */
export function canWhatsappCorretor(user: UserProfile | null, corretor: Corretor): boolean {
  if (!user) return false;
  if (user.cargo === 'Diretora' || user.cargo === 'Marketing' || user.cargo === 'SDR'
    || user.cargo === 'GerenteEstrategias') return true;
  return canWriteCorretor(user, corretor);
}

/**
 * Disparo de WhatsApp para um CLIENTE FINAL. Espelha `canWhatsappCliente` no backend:
 * Diretoria manda para qualquer cliente; Marketing e Recepção só para clientes que JÁ
 * COMPRARAM; os demais perfis não mandam para cliente.
 */
export function canWhatsappCliente(user: UserProfile | null, comprou: boolean): boolean {
  if (!user) return false;
  if (user.cargo === 'Diretora') return true;
  if (user.cargo === 'Marketing' || user.cargo === 'Recepcao') return comprou;
  return false;
}

/**
 * Quem acompanha o desempenho da operação INTEIRA — todas as abas do Dashboard, o placar de
 * todo mundo e a apuração de todo mundo.
 *
 * Espelha `veOPlacarCompleto` no servidor, que é quem de fato recorta os dados: sem a
 * correspondência, a aba apareceria aqui e viria vazia de lá.
 *
 * O Gerente de Estratégias entra porque a função dele é olhar o conjunto — SDR, GR e GV — para
 * decidir onde agir. Pelo recorte anterior ele não via aba nenhuma no Dashboard: não é medido
 * por placar, então não tinha placar próprio, e a visão geral era exclusiva da Diretoria.
 */
export function veDesempenhoCompleto(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'GerenteEstrategias';
}

/**
 * Quem DEFINE meta: só a Diretoria.
 *
 * Existe com nome próprio, em vez de um `cargo === 'Diretora'` solto em cada tela, porque
 * ver e definir deixaram de andar juntos quando o Gerente de Estratégias passou a enxergar o
 * placar inteiro. Com a comparação espalhada, incluí-lo "no lugar certo" uma vez só já lhe
 * daria o botão de salvar meta — aqui fica explícito que são duas perguntas diferentes.
 *
 * O servidor recusa de qualquer forma (`requireRole('DIRETORA')` em cada rota de escrita);
 * isto é para a tela não oferecer o que vai ser negado.
 */
export function podeDefinirMetas(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/** Quem opera o SÕMMAR: fechar período, sortear e liberar resgate. Acompanhar é outra coisa. */
export function podeOperarSommar(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/**
 * Visibilidade de cada aba do menu, por perfil. Só os módulos explicitamente listados no
 * RBAC (clientes, corretores, kanban, calendário de rodadas, e-mail marketing) são
 * restringidos aqui; os demais (dashboard, empreendimentos, indicadores, config, IA) ficam
 * fora do escopo desse RBAC e continuam abertos como já eram.
 */
/**
 * Telas de LISTA FECHADA: entra quem está na lista, e só.
 *
 * Existe porque `canAccessView` libera tudo no topo para quem tem leitura irrestrita
 * (Administrativo e Recepção) e termina em `default: true`. Uma tela nova nasceria, portanto,
 * visível para quase todo mundo — o contrário do que se quer de um módulo de estratégia. Por
 * isso a conferência vem ANTES das duas liberações.
 */
const VIEWS_DE_LISTA_FECHADA: Partial<Record<ViewMode, UserCargo[]>> = {
  // Inteligência da base: o perfil da base inteira e o mapa de prospecção de parceiros. É
  // material de decisão estratégica — Administrativo e Recepção ficam de fora apesar da
  // leitura irrestrita, porque a leitura deles existe para conferir cadastro e atender, não
  // para planejar campanha. O backend repete o corte em `requireRole('DIRETORA', 'GE')`, que
  // é quem de fato decide; aqui só se esconde o menu.
  inteligencia: ['Diretora', 'GerenteEstrategias'],
};

export function canAccessView(user: UserProfile | null, view: ViewMode): boolean {
  if (!user) return false;

  const listaFechada = VIEWS_DE_LISTA_FECHADA[view];
  if (listaFechada) return listaFechada.includes(user.cargo);

  if (user.cargo === 'Diretora' || READ_ONLY_GLOBAL_CARGOS.includes(user.cargo)) return true;

  switch (view) {
    case 'pipeline':
      // Marketing não tem acesso a kanban; SDR/GV/GR têm (com posse por card).
      return user.cargo !== 'Marketing';
    case 'corretores':
      // O SDR entrou depois, e era uma permissão sem tela: ele já pode CRIAR corretor (ver
      // `canCreateCorretor`, e o `requireRole` da rota de criação no backend) e já enxerga a
      // base inteira na listagem — só não alcançava a tela onde as duas coisas acontecem.
      //
      // É também o único lugar do sistema que mostra corretor ARQUIVADO: o Pipeline esconde
      // sempre. Sem esta tela, o SDR não tinha como rever quem ele mesmo tinha arquivado.
      //
      // O GV entrou junto, com uma diferença que não é deste arquivo: a listagem dele vem
      // recortada ao próprio kanban mais o pool da Oportunidade GR (getCorretorScreenScope no
      // backend). Ele vê a MESMA tela, com MENOS linhas — e é o recorte certo, o mesmo que
      // ele já tem no Pipeline.
      return user.cargo === 'Marketing' || user.cargo === 'SDR' || user.cargo === 'GV';
    case 'clientes':
      // O SDR entra porque é aqui que se cadastra cliente final escolhendo o corretor — sem a
      // tela, a permissão de cadastrar não teria onde ser usada.
      //
      // O GV entrou depois, e era uma lacuna: ele já podia EDITAR qualquer cliente final (ver
      // canEditClienteFinal) e criar cliente nos cards dele, mas não alcançava nenhuma das
      // duas telas onde isso se faz. Permissão sem tela é permissão que não existe.
    // Leads são os mesmos clientes finais, só que antes do primeiro fechamento — quem vê uma
    // tela vê a outra.
    case 'leads':
      return user.cargo === 'Marketing' || user.cargo === 'SDR' || user.cargo === 'GV'
        || user.cargo === 'GerenteEstrategias';
    case 'rodadas':
      // Marketing entra só para consultar: é quem organiza os materiais e a estrutura do
      // evento. O que ele recebe de cada rodada é o resumo mais a seção 6 — nunca orçamento
      // nem valores (ver rodadaSelectParaCargo no backend, que é quem de fato recorta).
      return user.cargo === 'SDR' || user.cargo === 'GV' || user.cargo === 'GR'
        || user.cargo === 'GerenteEstrategias' || user.cargo === 'Marketing';
    case 'email-marketing':
      // GE entra só para acompanhar os envios — disparar e editar segue com
      // Diretoria e Marketing (ver canWriteEmailMarketing).
      return user.cargo === 'Marketing' || user.cargo === 'GerenteEstrategias';
    case 'whatsapp-massa':
      // Diferente do e-mail: SDR, GV e GR também disparam, só que apenas para os corretores
      // do próprio funil (ver `corretoresDoDisparo`). Recepção entra pelo topo da função.
      return user.cargo === 'Marketing' || user.cargo === 'SDR' || user.cargo === 'GV' || user.cargo === 'GR'
        || user.cargo === 'GerenteEstrategias';
    case 'tabelas-empreendimentos':
      // Dados financeiros: só Diretoria (+ Administrativo/Recepção, já liberados no topo).
      return false;
    case 'sommar':
      // Diretoria/Administrativo/Recepção já entram pela liberação do topo. Quem opera o
      // programa no dia a dia é quem atende corretor; Marketing fica de fora.
      //
      // O Gerente de Estratégias entra para ACOMPANHAR: o SÕMMAR é um dos instrumentos de
      // relacionamento com o parceiro, e ele precisa ver como está rendendo. Fechar período,
      // sortear e liberar resgate continuam só com a Diretoria (ver `podeOperarSommar`).
      return user.cargo === 'SDR' || user.cargo === 'GV' || user.cargo === 'GR'
        || user.cargo === 'GerenteEstrategias';
    default:
      return true;
  }
}

/**
 * Colunas que somem do pipeline conforme o perfil — cada um vê a parte do funil que trabalha.
 *
 * - GR e GV: sem as etapas 1 a 4 (pré-atendimento), que são trabalho do SDR. O card só chega
 *   a eles na Distribuição (etapa 5) — antes disso, as colunas só poluíam o quadro com mais de
 *   mil cards que eles não atuam.
 * - SDR: funil inteiro. A Pós-venda ficava oculta por não ser responsabilidade
 *   dele, mas o SDR acompanha o card até o fim — é ele quem distribui, e ver onde cada um foi
 *   parar é parte do trabalho.
 *
 * Diretoria, Administrativo e Recepção também veem o funil inteiro: é leitura de gestão.
 *
 * Isto é recorte de TELA, não de permissão — quem decide o que cada um pode escrever é
 * `canWriteCorretor`, no servidor.
 */
/**
 * Quem enxerga a etapa 7 (Acompanhamento GR). Lista de quem PODE, e não
 * de quem não pode: com a regra invertida, todo perfil novo nasceria vendo a coluna e só
 * deixaria de ver se alguém lembrasse de incluí-lo na exceção.
 */
const VEEM_ACOMPANHAMENTO_GR: UserCargo[] = ['Diretora', 'SDR', 'GerenteEstrategias', 'GR'];

export function getHiddenPipelineStages(user: UserProfile | null): number[] {
  const ocultas: number[] = [];

  // GR e GV: sem o pré-atendimento (1 a 4), que é trabalho do SDR.
  if (user?.cargo === 'GR' || user?.cargo === 'GV') ocultas.push(1, 2, 3, 4);

  // A Oportunidade GR (5) ficava oculta para o GV, porque o card ainda não era dele. Agora a
  // coluna é um POOL: o GV enxerga os cards sem Gerente de Vendas e pode puxá-los para si, de
  // modo que esconder a coluna passou a atrapalhar em vez de limpar o quadro. O recorte real
  // é do servidor (getCorretorScreenScope), que só entrega os cards sem GV — aqui não há mais
  // nada a esconder.

  // Acompanhamento GR (era 6 antes de a distribuição virar duas etapas).
  if (!user || !VEEM_ACOMPANHAMENTO_GR.includes(user.cargo)) ocultas.push(7);

  return ocultas;
}

/** Primeira tela segura para o perfil logado, usada no login/bootstrap. */
export function getDefaultView(user: UserProfile | null): ViewMode {
  if (canAccessView(user, 'pipeline')) return 'pipeline';
  if (user?.cargo === 'Marketing') return 'corretores';
  return 'pipeline';
}

/**
 * Editar um cliente final: Diretoria, SDR, GV e GR — em QUALQUER card.
 *
 * Diferente do kanban, aqui a posse do card não vale. O cliente final é um fato sobre o
 * corretor ("este parceiro trouxe este comprador"), e corrigir um telefone errado não deveria
 * depender de o card estar no kanban de quem percebeu o erro. A maior parte da base entra pela
 * automação sem responsável, então a posse travava justamente quem trabalha esses leads.
 *
 * Espelha EDITAM_CLIENTE_EM_QUALQUER_CARD no backend, que é quem de fato decide. Marketing,
 * Administrativo e Recepção ficam de fora: são leitura pura, e o servidor já os barra antes.
 */
const EDITAM_CLIENTE_FINAL: UserCargo[] = ['Diretora', 'SDR', 'GV', 'GR'];

export function canEditClienteFinal(user: UserProfile | null): boolean {
  return !!user && EDITAM_CLIENTE_FINAL.includes(user.cargo);
}

/**
 * Quem ACEITA ou RECUSA uma proposta: só a Diretoria.
 *
 * REGISTRAR a proposta continua sendo de quem trabalha o card — o que saiu das mãos dele é a
 * decisão sobre ela. Aceitar e recusar andam juntos: são o mesmo campo e a mesma decisão vista
 * dos dois lados, e deixar a recusa aberta daria o mesmo poder pelo caminho mais curto.
 *
 * Espelha `podeDecidirProposta` no backend (lib/permissions.ts), que é quem de fato barra —
 * aqui é só para a tela não oferecer um botão que a API vai recusar.
 */
export function canDecidirProposta(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora';
}

/**
 * Quem pode pré-visualizar o Pipeline com os olhos de outro cargo: Diretoria e SDR.
 *
 * É um recurso de CONFERÊNCIA, não de acesso: serve para a Diretoria e o SDR responderem
 * "o GV está vendo essa coluna?" sem pedir o computador de ninguém. Por isso ele mexe só em
 * quais colunas aparecem — nunca no que a pessoa logada pode fazer.
 */
export function canPreverPipelineComoOutroCargo(user: UserProfile | null): boolean {
  return user?.cargo === 'Diretora' || user?.cargo === 'SDR';
}

/** Cargos oferecidos na pré-visualização, na ordem em que aparecem. */
export const CARGOS_PREVISUALIZAVEIS: { cargo: UserCargo; label: string }[] = [
  { cargo: 'SDR', label: 'SDR' },
  { cargo: 'GR', label: 'GR — Relacionamento' },
  { cargo: 'GV', label: 'GV — Vendas' },
  { cargo: 'GerenteEstrategias', label: 'Gerente de Estratégias' },
];
