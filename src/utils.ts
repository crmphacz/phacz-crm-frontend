import { formatDistanceToNow, differenceInHours, differenceInDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { Corretor, StageConfig, StatusUnidade, ModalidadeAtividade, TipoInteracao } from './types';
import { ApiError } from './api/client';
import { ETAPA_CLIENTES_PERDIDOS, ETAPA_NEGOCIACAO } from './data';

export function formatRelativeTime(iso: string): string {
  return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: ptBR });
}

/** Agora, no formato aceito por `<input type="datetime-local">` ("YYYY-MM-DDTHH:mm"), em horário local. */
export function nowForDatetimeLocal(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  const localMs = d.getTime() - d.getTimezoneOffset() * 60000;
  return new Date(localMs).toISOString().slice(0, 16);
}

/** Converte o valor de um `<input type="datetime-local">` (horário local, sem fuso) para ISO. */
export function datetimeLocalToISO(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

// Os três helpers abaixo partem e remontam o valor de um `datetime-local` como texto, sem
// passar por `Date`: nos compromissos com duração o formulário mostra a data e as horas em
// campos separados, e converter pra Date no meio só criaria chance de escorregar de fuso.

/** "2026-10-08T14:30" → "2026-10-08" */
export function diaDeDatetimeLocal(valor: string): string {
  return valor.split('T')[0] ?? '';
}

/** "2026-10-08T14:30" → "14:30" */
export function horaDeDatetimeLocal(valor: string): string {
  return (valor.split('T')[1] ?? '').slice(0, 5);
}

/** ("2026-10-08", "14:30") → "2026-10-08T14:30"; vazio se faltar alguma das duas partes. */
export function juntarDiaEHora(dia: string, hora: string): string {
  return dia && hora ? `${dia}T${hora}` : '';
}

/**
 * Período de um compromisso em uma linha: "08/10/2026, 14:00 – 16:00" quando começa e termina
 * no mesmo dia, e "08/10/2026, 14:00 → 10/10/2026, 18:00" quando atravessa dias (evento).
 * Devolve null quando não há término — todo o histórico antigo e os tipos instantâneos.
 */
export function formatPeriodoAtividade(data: string, dataFim?: string | null): string | null {
  if (!dataFim) return null;
  const inicio = new Date(data);
  const fim = new Date(dataFim);
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime())) return null;

  const dia = (d: Date) => d.toLocaleDateString('pt-BR');
  const hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  return dia(inicio) === dia(fim)
    ? `${dia(inicio)}, ${hora(inicio)} – ${hora(fim)}`
    : `${dia(inicio)}, ${hora(inicio)} → ${dia(fim)}, ${hora(fim)}`;
}

// ── Anexos de atividade ─────────────────────────────────────────────

/**
 * Extensões de áudio que o backend aceita (ver ALLOWED_ATIVIDADE_MIME_TYPES em
 * src/lib/uploads.ts). `opus` e `ogg` cobrem o áudio de WhatsApp; `amr`/`3gp` vêm de gravação
 * de Android antigo; `m4a` é o que o iPhone gera.
 */
const EXTENSOES_AUDIO = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'webm', 'amr', '3gp', '3gpp']);

/** Caminho do anexo sem query string — a URL local assinada carrega `?exp=…&sig=…`. */
function caminhoDoAnexo(url: string): string {
  return url.split('?')[0] ?? '';
}

/** Nome do arquivo de um anexo, para exibir na lista e no link de download. */
export function nomeDoAnexo(url: string): string {
  const ultimo = caminhoDoAnexo(url).split('/').pop() ?? '';
  try {
    return decodeURIComponent(ultimo) || 'anexo';
  } catch {
    // URL com percent-encoding inválido não pode derrubar a renderização do histórico.
    return ultimo || 'anexo';
  }
}

/** Se o anexo é um áudio — nesse caso a tela mostra um player em vez de um link. */
export function anexoEhAudio(url: string): boolean {
  const ext = caminhoDoAnexo(url).split('.').pop()?.toLowerCase() ?? '';
  return EXTENSOES_AUDIO.has(ext);
}

/** O que o seletor de arquivo da atividade aceita — espelha o filtro do backend. */
export const ACCEPT_ANEXO_ATIVIDADE = [
  'application/pdf', '.doc', '.docx', '.xls', '.xlsx', 'text/plain',
  'image/jpeg', 'image/png', 'image/webp',
  'audio/*',
].join(',');

/** ISO vindo da API → valor de `<input type="datetime-local">`, em horário local. */
export function isoParaDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const localMs = d.getTime() - d.getTimezoneOffset() * 60000;
  return new Date(localMs).toISOString().slice(0, 16);
}

/** Soma horas a um valor de `datetime-local`, devolvendo no mesmo formato. */
export function somarHorasDatetimeLocal(valor: string, horas: number): string {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  d.setHours(d.getHours() + horas);
  const localMs = d.getTime() - d.getTimezoneOffset() * 60000;
  return new Date(localMs).toISOString().slice(0, 16);
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(value);
}

export function getSlaStatus(corretor: Corretor, stage: StageConfig): 'ok' | 'warning' | 'exceeded' | 'none' {
  const enteredAt = corretor.etapaTimestamps[stage.id];
  if (!enteredAt) return 'none';
  if (stage.slaHoras === 0) return 'none';

  const now = new Date();
  const entered = new Date(enteredAt);

  if (stage.slaHoras) {
    const hrs = differenceInHours(now, entered);
    const pct = hrs / stage.slaHoras;
    if (pct >= 1) return 'exceeded';
    if (pct >= 0.7) return 'warning';
    return 'ok';
  }
  if (stage.slaDias) {
    const days = differenceInDays(now, entered);
    const pct = days / stage.slaDias;
    if (pct >= 1) return 'exceeded';
    if (pct >= 0.7) return 'warning';
    return 'ok';
  }
  return 'none';
}

/**
 * Há quanto tempo o card está parado na etapa.
 *
 * A unidade segue o TEMPO DECORRIDO, e não a unidade do SLA da etapa. Antes era o contrário:
 * uma etapa com SLA de 24h escrevia horas para sempre, e um card esquecido virava
 * "532h na etapa" — um número que obriga quem lê a dividir por 24 de cabeça para descobrir que
 * são 22 dias. Pelo mesmo motivo invertido, uma etapa com SLA em dias mostrava "0d na etapa"
 * durante as primeiras 24 horas, escondendo o que estava acontecendo agora.
 *
 * A hora só informa enquanto o card é do dia; passou disso, o dia é a unidade que se lê sem
 * conta. O status (a cor do selo) continua medido na unidade do SLA, em `getSlaStatus` — o que
 * mudou aqui é só como o tempo é escrito.
 */
export function getSlaLabel(corretor: Corretor, stage: StageConfig): string {
  const enteredAt = corretor.etapaTimestamps[stage.id];
  if (!enteredAt) return '';
  if (stage.slaHoras === 0) return 'Imediato';
  // Etapa sem SLA nenhum não mostra selo de tempo, como antes.
  if (!stage.slaHoras && !stage.slaDias) return '';

  const now = new Date();
  const entered = new Date(enteredAt);
  const horas = differenceInHours(now, entered);

  if (horas === 0) return 'agora';
  if (horas < 24) return `${horas}h na etapa`;
  return `${differenceInDays(now, entered)}d na etapa`;
}

/**
 * Há quantos dias o corretor não fecha uma venda. `null` = nunca vendeu.
 *
 * "Nunca vendeu" e "há muito tempo sem vender" são situações comerciais opostas — uma é um
 * parceiro que ainda não foi convertido, a outra é um parceiro que esfriou — e por isso não
 * podem colapsar no mesmo valor. Quem chama precisa conseguir distinguir as duas.
 */
export function diasSemVender(corretor: Corretor): number | null {
  if (!corretor.ultimaVendaEm) return null;
  return differenceInDays(new Date(), new Date(corretor.ultimaVendaEm));
}

/** Texto curto do tempo sem vender — mesmo texto no selo do card e no campo do painel. */
export function labelSemVender(corretor: Corretor): string {
  const dias = diasSemVender(corretor);
  if (dias === null) return 'Nunca vendeu';
  if (dias <= 0) return 'Vendeu hoje';
  if (dias === 1) return '1 dia sem vender';
  // Acima de um mês o número de dias para de informar: "412 dias" é o mesmo problema do
  // "532h na etapa" — obriga a dividir de cabeça.
  if (dias < 30) return `${dias} dias sem vender`;
  const meses = Math.floor(dias / 30);
  return meses === 1 ? '1 mês sem vender' : `${meses} meses sem vender`;
}

export const TEMPERATURA_CONFIG = {
  quente: { label: 'Quente', bg: '#fee2e2', text: '#b91c1c', dot: '#ef4444' },
  morno: { label: 'Morno', bg: '#fef9c3', text: '#854d0e', dot: '#eab308' },
  frio: { label: 'Frio', bg: '#dbeafe', text: '#1e40af', dot: '#3b82f6' },
} as const;

export const TIPO_INTERACAO_CONFIG = {
  ligacao: { label: 'Ligação', icon: '📞' },
  whatsapp: { label: 'WhatsApp', icon: '💬' },
  email: { label: 'E-mail', icon: '📧' },
  visita: { label: 'Visita em clientes', icon: '🏢' },
  visita_obra: { label: 'Visita na obra', icon: '🏗️' },
  visita_imobiliaria: { label: 'Visita nas imobiliárias', icon: '🏬' },
  almoco: { label: 'Almoço', icon: '🍽️' },
  evento: { label: 'Evento', icon: '🎉' },
  reuniao: { label: 'Reunião', icon: '🤝' },
  atendimento_cliente: { label: 'Atendimento cliente (Phacz)', icon: '🙋' },
  atendimento_corretor: { label: 'Atendimento corretor (Phacz)', icon: '🧑‍💼' },
  atendimento_cliente_online: { label: 'Atendimento cliente (online)', icon: '💻' },
  videochamada: { label: 'Videochamada / call', icon: '📹' },
  nota: { label: 'Nota', icon: '📝' },
  proposta: { label: 'Proposta', icon: '📄' },
  especulacao: { label: 'Especulação', icon: '💭' },
  treinamento: { label: 'Treinamento', icon: '🎓' },
} as const;

/** Cor de badge própria e consistente para cada um dos 5 status de unidade em toda a tela. */
export const STATUS_UNIDADE_CONFIG: Record<StatusUnidade, { label: string; bg: string; text: string }> = {
  disponivel: { label: 'Disponível', bg: '#dcfce7', text: '#15803d' },
  vendido: { label: 'Vendido', bg: '#374151', text: '#ffffff' },
  em_negociacao: { label: 'Em negociação', bg: '#fef9c3', text: '#854d0e' },
  em_contrato: { label: 'Em contrato', bg: '#dbeafe', text: '#1e40af' },
  alugado: { label: 'Alugado', bg: '#f3e8ff', text: '#7e22ce' },
};

export const TIPO_INTERESSE_LABELS: Record<string, string> = {
  prontos: 'Prontos',
  planta: 'Na planta',
  investidor: 'Investidor',
  parceria: 'Parceria',
};

export function getMandatoryFieldsForStage(etapa: number): string[] {
  const fields: Record<number, string[]> = {
    1: ['nomeCorretor', 'telefoneCorretor', 'canalOrigem'],
    2: [],
    // `treinamento` saiu daqui: muitos corretores não querem treinamento, e exigir o campo
    // travava o card na qualificação. Quem recusa é marcado em `naoDesejaTreinamento`.
    3: ['tiposInteresse'],
    4: [],
    // O GR saiu daqui: nem todo corretor tem Gerente de Relacionamento atribuído, e exigir o
    // vínculo travava o card na Distribuição. Só o GV continua obrigatório. Espelha
    // validation.ts no backend, que é quem de fato barra.
    // A distribuição virou duas etapas: o GR segue opcional na 5, e o GV passou a ser
    // obrigatório na 6 — a etapa que É a entrega ao Gerente de Vendas.
    5: [],
    6: ['responsavelGV'],
    7: [],
    8: [],
    9: [],
    10: [],
    11: [],
    12: [],
  };
  return fields[etapa] ?? [];
}

/**
 * Da etapa 8 (Monitoramento Geral) em diante o cadastro tem que estar completo — são os campos
 * que o cadastro simplificado deixa em branco na entrada. Espelha ETAPA_EXIGE_CADASTRO_COMPLETO
 * no backend (modules/corretores/validation.ts), que é quem de fato barra.
 *
 * Vale da 8 em DIANTE, e não só na 8: arrastar de 7 direto para 9 pularia a cobrança. A única
 * exceção é a 10 (Clientes Perdidos) — ver validateForStageMove.
 */
export const ETAPA_EXIGE_CADASTRO_COMPLETO = 8;
export const CAMPOS_DO_CADASTRO_COMPLETO = ['imobiliaria', 'cpf', 'creci', 'dataNascimento'];

/**
 * O card é de um CLIENTE FINAL, e não de um corretor.
 *
 * A marca é `clienteFinalNome` — e não `parentCorretorId`, como era antes. Um negócio
 * gerado a partir de um corretor tem os dois; um cliente que entrou sem corretor nenhum
 * (base de pós-venda importada, por exemplo) tem só o nome. Antes, esse segundo caso
 * aparecia como se fosse um corretor chamado "Fulano", com imobiliária vazia.
 */
export function ehCardDeCliente(corretor: Pick<Corretor, 'clienteFinalNome'>): boolean {
  return Boolean(corretor.clienteFinalNome);
}

/** O nome que o card mostra: do cliente quando é card de cliente, do corretor quando não. */
export function nomeExibidoNoCard(
  corretor: Pick<Corretor, 'clienteFinalNome' | 'nomeCorretor'>
): string {
  return corretor.clienteFinalNome || corretor.nomeCorretor;
}

/**
 * A linha de baixo do card. Num card de cliente ela diz por qual corretor ele veio; quando
 * não veio por nenhum, diz isso com todas as letras em vez de mostrar um traço, que parecia
 * imobiliária faltando.
 */
export function subtituloDoCard(
  corretor: Pick<Corretor, 'clienteFinalNome' | 'nomeCorretor' | 'imobiliaria' | 'parentCorretorId'>
): string {
  if (!ehCardDeCliente(corretor)) return corretor.imobiliaria || '—';
  if (!corretor.parentCorretorId) return 'Sem corretor vinculado';
  return [corretor.nomeCorretor, corretor.imobiliaria].filter(Boolean).join(' · ');
}

/**
 * Campos do cadastro completo que ainda estão em branco neste corretor.
 *
 * Vazio para card de CLIENTE FINAL: os quatro campos descrevem um corretor, e a validação de
 * etapa também não os cobra ali (ver `validateForStageMove`). Sem esta saída, o card de um
 * cliente exibiria "Faltam 4 dados" no quadro — um aviso sobre uma exigência que nunca vai
 * valer para ele.
 */
export function camposFaltandoNoCadastro(corretor: Corretor): string[] {
  if (ehCardDeCliente(corretor)) return [];

  const labels: Record<string, string> = {
    imobiliaria: 'Imobiliária', cpf: 'CPF', creci: 'CRECI', dataNascimento: 'Data de nascimento',
  };
  return CAMPOS_DO_CADASTRO_COMPLETO
    .filter((campo) => !corretor[campo as keyof Corretor])
    .map((campo) => labels[campo] ?? campo);
}

export function validateForStageMove(corretor: Corretor, toEtapa: number): string[] {
  const errors: string[] = [];
  // Registrar uma perda nunca é barrado por campo em branco. Exigir CPF ou CRECI para admitir
  // que o negócio não fechou deixaria o card preso na Negociação, inflando o funil com algo
  // que já morreu — e é justamente o cadastro incompleto que costuma explicar a perda.
  // Espelha validation.ts no backend, que é quem de fato barra.
  //
  // E nunca é cobrado de um card de CLIENTE FINAL. Os quatro campos — imobiliária, CPF, CRECI
  // e data de nascimento — descrevem um CORRETOR. Num card de cliente final nenhum deles é
  // sobre a pessoa do card: a imobiliária, quando existe, é a do corretor que trouxe o
  // negócio, e CRECI o cliente não tem. Cobrá-los ali travava o card na Pós-venda pedindo um
  // registro profissional de quem está comprando um apartamento.
  const exigeCadastroCompleto =
    toEtapa >= ETAPA_EXIGE_CADASTRO_COMPLETO &&
    toEtapa !== ETAPA_CLIENTES_PERDIDOS &&
    !ehCardDeCliente(corretor);
  const required = [
    ...getMandatoryFieldsForStage(toEtapa),
    ...(exigeCadastroCompleto ? CAMPOS_DO_CADASTRO_COMPLETO : []),
  ];

  for (const field of required) {
    const val = corretor[field as keyof Corretor];
    // `false` é um valor PREENCHIDO, não um campo em branco. Com `!val` puro, qualquer campo
    // booleano obrigatório travava a etapa justamente quando a resposta era "não".
    const vazio = val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0);
    if (vazio) {
      const labels: Record<string, string> = {
        nomeCorretor: 'Nome do corretor',
        telefoneCorretor: 'Telefone',
        canalOrigem: 'Canal de origem',
        tiposInteresse: 'Tipo de interesse',
        treinamento: 'Status de treinamento',
        responsavelGR: 'Responsável GR',
        responsavelGV: 'Responsável GV',
        imobiliaria: 'Imobiliária',
        cpf: 'CPF',
        creci: 'CRECI',
        dataNascimento: 'Data de nascimento',
      };
      errors.push(labels[field] ?? field);
    }
  }

  if (toEtapa === ETAPA_NEGOCIACAO && corretor.clientesFinais.length === 0 && !corretor.parentCorretorId) {
    errors.push('Ao menos um cliente final é necessário para negociação');
  }

  return errors;
}

/** "A" · "A e B" · "A, B e C" */
function listarCampos(campos: string[]): string {
  if (campos.length <= 1) return campos[0] ?? '';
  return `${campos.slice(0, -1).join(', ')} e ${campos[campos.length - 1]}`;
}

/**
 * Campos obrigatórios que o backend devolve quando recusa a mudança de etapa
 * (400 com `details.campos` — ver validateForStageMove em corretores/routes.ts). Array vazio
 * quando a recusa foi por outro motivo (permissão, rede), aí a mensagem original é que vale.
 */
export function camposPendentesDoErro(err: unknown): string[] {
  if (!(err instanceof ApiError)) return [];
  const campos = (err.details as { campos?: unknown } | undefined)?.campos;
  return Array.isArray(campos) ? campos.filter((c): c is string => typeof c === 'string') : [];
}

/** Mensagem única de etapa bloqueada, dizendo exatamente o que falta preencher. */
export function mensagemEtapaBloqueada(nomeEtapa: string, campos: string[]): string {
  if (campos.length === 0) return `Não foi possível mover para "${nomeEtapa}".`;
  const preencher = campos.length === 1 ? 'preencha' : 'preencha os campos';
  return `Para mover para "${nomeEtapa}", ${preencher}: ${listarCampos(campos)}.`;
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
}

/** Só o primeiro nome — usado onde o espaço é curto (ex.: rodapé da sidebar). */
export function getFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function formatPhone(phone: string): string {
  return phone.replace(/\D/g, '').replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
}

/** Formata um telefone progressivamente enquanto o usuário digita: (11) 91234-5678. */
export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/** Formata um CPF progressivamente enquanto o usuário digita: 123.456.789-01. */
export function maskCPF(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/** Formata um CNPJ progressivamente enquanto o usuário digita: 12.345.678/0001-90. */
export function maskCNPJ(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

/** Formata um número como moeda brasileira completa: 245000 -> "R$ 245.000,00". */
export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

/**
 * Formata um valor monetário progressivamente enquanto o usuário digita, estilo caixa/POS:
 * os dígitos são preenchidos da direita para a esquerda como centavos (ex: "245000" -> "R$ 2.450,00").
 * Isso evita ambiguidade ao reformatar a cada tecla, já que o valor exibido nunca introduz
 * dígitos que não foram digitados (apenas pontuação), tornando a extração sempre reversível.
 */
export function maskCurrencyBRLInput(value: string): string {
  const digits = value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return '';
  return formatCurrencyBRL(Number(digits) / 100);
}

/** Extrai o valor numérico em reais de uma string formatada por maskCurrencyBRLInput. */
export function parseCurrencyBRL(value: string): number | undefined {
  const digits = value.replace(/\D/g, '');
  if (!digits) return undefined;
  return Number(digits) / 100;
}

/** Formata metragem com 2 casas decimais: 192.7 -> "192,70 m²". */
export function formatMetragem(value: number): string {
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;
}

/**
 * Constrói uma Date local (sem deslocamento de fuso) a partir de uma chave "YYYY-MM-DD".
 * Datas "sem hora" vindas da API (ex: início de obra, data de entrega) são strings assim —
 * usar `new Date(str)` direto as interpretaria como UTC e poderia exibir o dia errado
 * dependendo do fuso do navegador.
 */
export function parseDateKeyLocal(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Formata "2026-08-13" como "13/08/2026", só com manipulação de string (sem risco de fuso). */
export function formatDateKeyBR(key: string): string {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Rótulos da modalidade da atividade. A planilha de metas separa as linhas por aqui
 * ("presencial com parceiros" × "vídeo chamada" × "wpp"), então o rótulo tem que ser o
 * vocabulário que a equipe já usa, não o nome do enum.
 */
export const MODALIDADE_LABEL: Record<ModalidadeAtividade, string> = {
  PRESENCIAL: 'Presencial',
  VIDEO_CHAMADA: 'Vídeo chamada',
  TELEFONE: 'Telefone',
  MENSAGEM: 'Mensagem / WhatsApp',
};

/**
 * Tipos de atividade que podem ser um ATENDIMENTO QUALIFICADO do programa SÕMMAR (item 3.i):
 * "atendimento a cliente, presencial ou online". É a partir dele que nasce o cupom de sorteio.
 *
 * Lista de quem PODE, e não de quem não pode: com a regra invertida, todo tipo novo de
 * atividade nasceria podendo gerar cupom, e cupom é prêmio.
 */
export const PEDE_QUALIFICADO = new Set<TipoInteracao>([
  'reuniao', 'atendimento_cliente', 'visita', 'visita_obra', 'visita_imobiliaria',
  // O item 3.i diz "atendimento a cliente, presencial OU ONLINE" — o atendimento online é
  // atendimento a cliente com todas as letras do texto da política, então gera cupom igual.
  'atendimento_cliente_online',
  // `videochamada` fica de fora: é uma call com o PARCEIRO, não atendimento a cliente. Quem
  // atende um cliente à distância registra `atendimento_cliente_online`, que está logo acima.
]);

/**
 * Critérios que caracterizam um treinamento QUALIFICADO, como a cliente os descreveu. O
 * indicador do SDR conta o treinamento quando os cinco estão marcados — a regra de "todos"
 * mora no backend (treinamentoEhQualificado), aqui fica só o formulário.
 *
 * `campo` é o nome que vai no payload e no banco; a ordem é a da lista original.
 */
export const CRITERIOS_TREINAMENTO = [
  { campo: 'trnAcimaDeTresMilhoes', label: 'Trabalha acima de 3 milhões' },
  { campo: 'trnClienteDeCarteira', label: 'Tem cliente de carteira' },
  { campo: 'trnVendeOTicket', label: 'Já vende o ticket' },
  { campo: 'trnConheceARegiao', label: 'Já conhece ou vende a região' },
  { campo: 'trnTemFeatDaEmpresa', label: 'Tem o feat da empresa' },
] as const;

/**
 * A sexta caixa, que não é um critério: "avaliei o parceiro e ele não se encaixa em nenhum dos
 * cinco acima".
 *
 * Nasceu de um pedido do SDR. Sem ela, o treinamento avaliado em que nada se aplicava era
 * idêntico ao treinamento que ninguém abriu — cinco caixas vazias nos dois casos —, e a tela
 * cobrava "Ainda não preenchido" de quem já tinha preenchido. O parceiro fora do perfil é uma
 * resposta, e das úteis: é ele que explica por que o indicador do bimestre não subiu.
 *
 * EXCLUSIVA com os cinco, aqui e no servidor: marcá-la limpa os critérios, e marcar um critério
 * a derruba. As duas coisas juntas afirmariam o contrário uma da outra na mesma linha.
 */
export const CAMPO_FORA_DO_FIT = 'trnForaDoFit';
export const LABEL_FORA_DO_FIT = 'Fora do fit — nenhum dos itens acima';

/**
 * O perfil daquele treinamento já foi respondido por alguém?
 *
 * Respondido é ter marcado QUALQUER COISA: um critério ou o fora do fit. O que não conta é a
 * observação — ela é opcional e pode ter sido escrita sobre outro assunto ("remarcar com o
 * sócio"), então texto escrito não equivale a perfil avaliado.
 */
export function perfilDoTreinamentoRespondido(inter: Record<string, unknown>): boolean {
  return inter[CAMPO_FORA_DO_FIT] === true || criteriosMarcados(inter).length > 0;
}

/**
 * Teto da observação do perfil do parceiro — o mesmo número do servidor
 * (LIMITE_OBSERVACAO_PERFIL em modules/corretores/routes.ts). Aqui ele serve ao contador e ao
 * `maxLength` do campo: é melhor o texto parar de crescer na frente de quem escreve do que
 * voltar recusado depois do parágrafo pronto.
 */
export const LIMITE_OBSERVACAO_PERFIL = 1000;

/**
 * O perfil do parceiro só é perguntado depois que o treinamento começou.
 *
 * Quem marca o treinamento na quarta para a sexta não tem como saber se o parceiro tem cliente
 * de carteira ou se já vende a região — essa conversa é o treinamento. Pedir no agendamento
 * dava uma de duas coisas ruins: o treinamento nascia com as cinco caixas vazias e ninguém
 * voltava nele (e aí nunca contava no indicador do bimestre), ou a pessoa chutava para não
 * deixar em branco. Então o formulário de agendamento não mostra as caixas, e elas aparecem no
 * histórico da atividade a partir do horário marcado.
 *
 * O corte é o INÍCIO do compromisso, não o fim: quem sai do treinamento às 11h não deveria
 * esperar o relógio bater o término agendado para registrar o que acabou de ouvir.
 */
export function treinamentoJaComecou(data: string, agora: Date = new Date()): boolean {
  const inicio = new Date(data);
  if (Number.isNaN(inicio.getTime())) return true;
  return inicio.getTime() <= agora.getTime();
}

/** Quantos dos cinco critérios estão marcados numa atividade de treinamento. */
export function criteriosMarcados(inter: Record<string, unknown>): string[] {
  return CRITERIOS_TREINAMENTO.filter((c) => inter[c.campo] === true).map((c) => c.campo);
}

/**
 * Tipos de atividade em que perguntar "como aconteceu" muda alguma conta — e só esses
 * perguntam.
 *
 * A pergunta saiu dos outros quatro (reunião, visita à obra e os dois atendimentos) a pedido
 * da Diretoria: aparecia em sete tipos, vinha "Não informar" por padrão e atrapalhava quem
 * registra, sem alimentar nada em nenhum deles.
 *
 * Os três que ficaram são os que de fato alimentam conta:
 *  - visita e visita_imobiliaria — as "Visitas Qualificadas" do GR (indicador do bimestre,
 *    peso 10) e a linha "Visitas à imobiliária / café / almoço" do placar contam só as
 *    PRESENCIAIS;
 *  - treinamento — o placar do SDR separa online de presencial em duas linhas que dividem a
 *    mesma meta.
 *
 * Videochamada e atendimento online nunca entraram: o tipo já diz como aconteceu, e perguntar
 * de novo abriria espaço para as duas respostas se contradizerem no mesmo registro.
 *
 * ATENÇÃO ao mexer: tirar daqui um tipo que alimenta conta não é inócuo. A atividade passa a
 * ser gravada sem modalidade e some daquela linha em silêncio — o número cai aos poucos, sem
 * erro nenhum na tela. Ver lib/placarMetricas.ts e services/indicadoresDesempenho.ts no
 * backend antes de alterar esta lista.
 */
export const PEDE_MODALIDADE = new Set<TipoInteracao>([
  'visita', 'visita_imobiliaria', 'treinamento',
]);

/**
 * Compromissos com duração: o formulário pede data, hora de início e hora de fim em vez de um
 * instante só. Espelha TIPOS_COM_PERIODO no backend (src/lib/tiposAtividade.ts), que é quem
 * valida de verdade.
 */
export const PEDE_PERIODO = new Set<TipoInteracao>(['visita_obra', 'visita_imobiliaria', 'almoco', 'evento']);

/**
 * Pode atravessar dias — só o evento, que o formulário mostra com data de início e data de
 * término separadas. Nos outros o fim é no mesmo dia do início.
 */
export const PERMITE_VARIOS_DIAS = new Set<TipoInteracao>(['evento']);

/**
 * Compromissos que podem ser marcados como CANCELADOS, com o motivo. Só o treinamento: é o que
 * de fato se perde com frequência (o corretor não aparece, ou aparece outro compromisso em
 * cima) e o único cuja desistência vira indicador — a taxa de churn de treinamentos na Visão
 * Geral do Dashboard. Espelha TIPOS_CANCELAVEIS no backend, que é quem valida de verdade.
 */
export const PODE_CANCELAR = new Set<TipoInteracao>(['treinamento']);

/**
 * Tipos de atividade que o placar quebra por empreendimento. `reuniao` entrou junto com o
 * modal de empreendimentos nas linhas de Atendimentos: sem perguntar aqui, aquelas linhas
 * nasceriam todas em "Não informado".
 */
export const PEDE_EMPREENDIMENTO = new Set<TipoInteracao>(['especulacao', 'proposta', 'reuniao']);
