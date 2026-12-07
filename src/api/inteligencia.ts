import { apiFetch } from './client';

/**
 * Inteligência da base — as duas telas restritas à Diretoria e ao Gerente de Estratégias.
 *
 * Os tipos abaixo espelham o que o servidor devolve (ver modules/inteligencia no backend). A
 * conta inteira é feita lá: esta camada não soma nem arredonda nada, só transporta. É o que
 * garante que o número na tela e o número de um export futuro sejam o mesmo.
 */

export interface Fatia {
  chave: string;
  quantos: number;
  /** Percentual dentro daquele recorte — não sobre a base inteira. */
  pct: number;
}

export interface LinhaDeCidade {
  cidade: string;
  uf: string;
  total: number;
  compraram: number;
}

/**
 * O recorte da base. `clientes` e `leads` são complementares — quem comprou e quem não comprou —
 * de modo que as duas partes sempre somam a base inteira. Ver modules/inteligencia no backend.
 */
export type Segmento = 'todos' | 'clientes' | 'leads';

export interface AnaliseDaBase {
  geradoEm: string;
  segmento: Segmento;
  totais: {
    /** A base inteira, antes do recorte — é o denominador de "X% da base". */
    totalDaBase: number;
    clientes: number;
    compraram: number;
    emNegociacao: number;
    negocioPerdido: number;
    semNegocio: number;
    comCorretor: number;
    semCorretor: number;
    cidadesDistintas: number;
    ufsDistintas: number;
  };
  idade: { comData: number; media: number | null; faixas: Fatia[] };
  origemPorEndereco: Fatia[];
  origemPorDdd: Fatia[];
  semTelefoneUtil: number;
  cidades: LinhaDeCidade[];
  canais: Fatia[];
  empreendimentos: Fatia[];
  orcamento: Fatia[];
  qualidade: { campo: string; preenchidos: number; pct: number }[];
  whatsapp: { podemReceber: number; optOut: number };
}

export interface RegiaoEncontrada {
  nome: string;
  tipo: string;
  lat: number;
  lng: number;
  /** [sul, norte, oeste, leste], quando o serviço souber o enquadramento. */
  limites: [number, number, number, number] | null;
}

export interface ImobiliariaNoMapa {
  osmId: string;
  nome: string;
  lat: number;
  lng: number;
  endereco: string;
  cidade: string;
  uf: string;
  telefone: string;
  site: string;
  /** O servidor compara pelo nome normalizado — é o que separa prospecção de retrabalho. */
  jaCadastrada: boolean;
  cadastradaComoId: string | null;
}

export interface BuscaNoMapa {
  raio: number;
  centro: { lat: number; lng: number };
  imobiliarias: ImobiliariaNoMapa[];
}

export interface NossaImobiliaria {
  id: string;
  nome: string;
  cidade: string;
  uf: string;
  ativo: boolean;
}

export const inteligenciaApi = {
  base: (segmento: Segmento = 'todos') =>
    apiFetch<AnaliseDaBase>('/api/inteligencia/base', {
      query: segmento === 'todos' ? undefined : { segmento },
    }),

  regioes: (q: string) =>
    apiFetch<RegiaoEncontrada[]>('/api/inteligencia/mapa/regioes', { query: { q } }),

  imobiliariasNoMapa: (lat: number, lng: number, raio: number) =>
    apiFetch<BuscaNoMapa>('/api/inteligencia/mapa/imobiliarias', {
      query: { lat: String(lat), lng: String(lng), raio: String(raio) },
    }),

  nossasImobiliarias: (cidade?: string) =>
    apiFetch<NossaImobiliaria[]>('/api/inteligencia/mapa/nossas', {
      query: cidade ? { cidade } : undefined,
    }),

  cadastrarDoMapa: (dados: { nome: string; cidade: string; uf: string }) =>
    apiFetch<NossaImobiliaria>('/api/inteligencia/mapa/imobiliarias', {
      method: 'POST',
      body: dados,
    }),
};
