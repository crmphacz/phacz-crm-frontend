import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Search, MapPin, Plus, Check, Phone, Globe, Loader2, AlertTriangle, Building2, Crosshair,
} from 'lucide-react';
import {
  inteligenciaApi,
  type ImobiliariaNoMapa, type NossaImobiliaria, type RegiaoEncontrada,
} from '../api/inteligencia';
import { ApiError } from '../api/client';

/**
 * Mapa de prospecção de imobiliárias.
 *
 * A busca é no OpenStreetMap, mundo inteiro — não só no que já está cadastrado aqui. É esse o
 * ponto da tela: descobrir com quem ainda não falamos. O que JÁ está na base aparece marcado,
 * para a pessoa não refazer o mesmo caminho a cada pesquisa.
 *
 * Duas decisões que explicam o que se vê:
 *
 *  1. As imobiliárias do sistema não viram pino. A tabela guarda cidade e UF, não coordenada;
 *     plantar todo mundo no centro da cidade desenharia um mapa que parece preciso e não é.
 *     Elas aparecem como lista ao lado, filtradas pela cidade pesquisada.
 *  2. O mapa é montado na mão, sem react-leaflet. O Leaflet já gerencia o próprio DOM; a
 *     camada extra só acrescentaria uma dependência para fazer o que três `useEffect` fazem.
 */

const LARANJA = '#d55006';
const RAIOS = [1000, 3000, 5000, 10000, 25000];

/**
 * Os ícones padrão do Leaflet vêm de arquivos de imagem resolvidos por caminho relativo, e o
 * bundler não os acompanha — o resultado é um mapa de marcadores quebrados. Desenhar o pino em
 * SVG embutido resolve isso e ainda deixa a cor dizer o estado da prospecção.
 */
function pino(cor: string, borda: string): L.DivIcon {
  return L.divIcon({
    className: '',
    html:
      `<svg width="24" height="32" viewBox="0 0 24 32" xmlns="http://www.w3.org/2000/svg">` +
      `<path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20c0-6.6-5.4-12-12-12z" fill="${cor}" stroke="${borda}" stroke-width="1.5"/>` +
      `<circle cx="12" cy="12" r="4.5" fill="#ffffff"/>` +
      `</svg>`,
    iconSize: [24, 32],
    iconAnchor: [12, 32],
    popupAnchor: [0, -30],
  });
}

const PINO_NOVO = pino('#d55006', '#7c2d12');
const PINO_CADASTRADA = pino('#0d9488', '#134e4a');
const PINO_CENTRO = pino('#1f2937', '#000000');

/**
 * Maior dimensão da região, em quilômetros, pelo enquadramento que o Nominatim devolve.
 *
 * Serve para um aviso, não para uma conta: um grau de latitude são ~111 km em qualquer lugar, e
 * a longitude encolhe conforme se afasta do equador — o cosseno dá conta disso. Precisão de
 * agrimensor não faz falta aqui; basta saber se a região é um bairro ou um estado.
 */
function tamanhoDaRegiaoKm(limites: [number, number, number, number] | null): number | null {
  if (!limites) return null;
  const [sul, norte, oeste, leste] = limites;
  const meio = ((norte + sul) / 2) * (Math.PI / 180);
  const alturaKm = Math.abs(norte - sul) * 111;
  const larguraKm = Math.abs(leste - oeste) * 111 * Math.cos(meio);
  return Math.max(alturaKm, larguraKm);
}

function escapar(valor: string): string {
  // O conteúdo vem do OpenStreetMap, que qualquer pessoa do mundo edita. Ele entra no popup
  // como HTML, então escapar aqui não é formalidade: é o que impede um nome de imobiliária
  // com `<script>` de virar script dentro do CRM.
  return valor.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c)
  );
}

export function MapaImobiliariasTab() {
  const divDoMapa = useRef<HTMLDivElement | null>(null);
  const mapa = useRef<L.Map | null>(null);
  const camadaDePinos = useRef<L.LayerGroup | null>(null);

  const [termo, setTermo] = useState('');
  const [regioes, setRegioes] = useState<RegiaoEncontrada[]>([]);
  const [regiaoAtual, setRegiaoAtual] = useState<RegiaoEncontrada | null>(null);
  const [raio, setRaio] = useState(3000);

  const [achadas, setAchadas] = useState<ImobiliariaNoMapa[]>([]);
  const [nossas, setNossas] = useState<NossaImobiliaria[]>([]);
  const [selecionada, setSelecionada] = useState<string | null>(null);

  const [buscandoRegiao, setBuscandoRegiao] = useState(false);
  const [buscandoImoveis, setBuscandoImoveis] = useState(false);
  const [cadastrando, setCadastrando] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  // ── O mapa, criado uma vez ─────────────────────────────────────────
  useEffect(() => {
    if (!divDoMapa.current || mapa.current) return;

    // Centro inicial no Brasil, com zoom de país: a tela abre antes de qualquer busca, e um
    // mapa do oceano não diz à pessoa o que fazer em seguida.
    const m = L.map(divDoMapa.current, { zoomControl: true, attributionControl: true })
      .setView([-15.78, -47.93], 4);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      // A atribuição é exigida pela licença dos mapas — não é enfeite e não sai daqui.
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);

    camadaDePinos.current = L.layerGroup().addTo(m);
    mapa.current = m;

    return () => {
      m.remove();
      mapa.current = null;
      camadaDePinos.current = null;
    };
  }, []);

  // ── Os pinos, redesenhados a cada busca ────────────────────────────
  useEffect(() => {
    const camada = camadaDePinos.current;
    const m = mapa.current;
    if (!camada || !m) return;

    camada.clearLayers();

    if (regiaoAtual) {
      L.marker([regiaoAtual.lat, regiaoAtual.lng], { icon: PINO_CENTRO, zIndexOffset: -100 })
        .bindPopup(`<strong>${escapar(regiaoAtual.nome)}</strong><br/>centro da busca`)
        .addTo(camada);
      L.circle([regiaoAtual.lat, regiaoAtual.lng], {
        radius: raio,
        color: LARANJA,
        weight: 1,
        opacity: 0.6,
        fillColor: LARANJA,
        fillOpacity: 0.05,
      }).addTo(camada);
    }

    for (const i of achadas) {
      const linhas = [
        `<strong>${escapar(i.nome)}</strong>`,
        i.endereco && escapar(i.endereco),
        [i.cidade, i.uf].filter(Boolean).map(escapar).join(' · '),
        i.telefone && `📞 ${escapar(i.telefone)}`,
        i.jaCadastrada ? '<span style="color:#0d9488">✓ já cadastrada no CRM</span>' : '',
      ].filter(Boolean);

      L.marker([i.lat, i.lng], { icon: i.jaCadastrada ? PINO_CADASTRADA : PINO_NOVO })
        .bindPopup(linhas.join('<br/>'))
        .on('click', () => setSelecionada(i.osmId))
        .addTo(camada);
    }
  }, [achadas, regiaoAtual, raio]);

  // ── Busca da região ────────────────────────────────────────────────
  async function buscarRegiao(e: React.FormEvent) {
    e.preventDefault();
    if (termo.trim().length < 2 || buscandoRegiao) return;

    setBuscandoRegiao(true);
    setErro('');
    setRegioes([]);
    try {
      const encontradas = await inteligenciaApi.regioes(termo.trim());
      if (encontradas.length === 0) {
        setErro('Nenhum lugar com esse nome. Tente incluir o estado ou o país — "Itapema SC", por exemplo.');
        return;
      }
      // Um só resultado não merece uma lista para escolher: vai direto.
      if (encontradas.length === 1) {
        await irPara(encontradas[0]);
      } else {
        setRegioes(encontradas);
      }
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível buscar a região.');
    } finally {
      setBuscandoRegiao(false);
    }
  }

  async function irPara(regiao: RegiaoEncontrada, raioDesejado = raio) {
    setRegioes([]);
    setRegiaoAtual(regiao);
    setSelecionada(null);

    const m = mapa.current;
    if (m) {
      // Enquadra pelos limites quando o serviço os conhece: uma cidade inteira não cabe num
      // zoom fixo, e um bairro perdido num zoom de estado não mostra rua nenhuma.
      if (regiao.limites) {
        const [sul, norte, oeste, leste] = regiao.limites;
        m.fitBounds([[sul, oeste], [norte, leste]], { maxZoom: 15 });
      } else {
        m.setView([regiao.lat, regiao.lng], 14);
      }
    }

    await buscarImobiliarias(regiao, raioDesejado);
  }

  async function buscarImobiliarias(regiao: RegiaoEncontrada, raioDesejado: number) {
    setBuscandoImoveis(true);
    setErro('');
    setAviso('');
    try {
      const [resultado, daCasa] = await Promise.all([
        inteligenciaApi.imobiliariasNoMapa(regiao.lat, regiao.lng, raioDesejado),
        // A cidade sai do nome do lugar: o primeiro pedaço antes da vírgula é a cidade na
        // esmagadora maioria dos resultados.
        inteligenciaApi.nossasImobiliarias(regiao.nome.split(',')[0]?.trim()).catch(() => []),
      ]);
      setAchadas(resultado.imobiliarias);
      setNossas(daCasa);

      const avisos: string[] = [];

      // O caso que mais confunde: pesquisar um estado ou um país. O serviço devolve um ponto
      // no meio da área, e a busca de 3 km cobre um pedaço de fazenda no centro geográfico —
      // o mapa fica certo e o resultado, vazio. Sem dizer isso, a tela parece quebrada.
      const tamanho = tamanhoDaRegiaoKm(regiao.limites);
      const diametroKm = (raioDesejado * 2) / 1000;
      if (tamanho !== null && tamanho > diametroKm * 3) {
        avisos.push(
          `${regiao.nome.split(',')[0]} tem cerca de ${Math.round(tamanho)} km de ponta a ponta, e a busca cobre ${diametroKm} km ao redor do ponto central. Para prospectar, pesquise uma cidade ou um bairro — o raio não dá conta de uma área desse tamanho.`
        );
      }

      if (resultado.imobiliarias.length === 0) {
        avisos.push(
          'Nenhuma imobiliária mapeada neste raio. O OpenStreetMap é colaborativo e a cobertura varia muito de cidade para cidade — aumente o raio antes de concluir que não há nada aqui.'
        );
      }

      setAviso(avisos.join(' '));
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível buscar as imobiliárias.');
      setAchadas([]);
    } finally {
      setBuscandoImoveis(false);
    }
  }

  async function trocarRaio(novo: number) {
    setRaio(novo);
    if (regiaoAtual) await buscarImobiliarias(regiaoAtual, novo);
  }

  async function cadastrar(i: ImobiliariaNoMapa) {
    if (cadastrando) return;
    setCadastrando(i.osmId);
    setErro('');
    try {
      const nova = await inteligenciaApi.cadastrarDoMapa({
        nome: i.nome,
        cidade: i.cidade || regiaoAtual?.nome.split(',')[0]?.trim() || '',
        uf: i.uf,
      });
      // Marca o pino na hora, sem refazer a busca: o Overpass é um serviço público e
      // gratuito, e repetir a consulta inteira para mudar a cor de um pino é desperdício.
      setAchadas((atuais) =>
        atuais.map((a) =>
          a.osmId === i.osmId ? { ...a, jaCadastrada: true, cadastradaComoId: nova.id } : a
        )
      );
      setNossas((atuais) => [...atuais, nova].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível cadastrar a imobiliária.');
    } finally {
      setCadastrando(null);
    }
  }

  const novas = useMemo(() => achadas.filter((a) => !a.jaCadastrada).length, [achadas]);

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0" style={{ backgroundColor: '#e6e3de' }}>
      {/* ── Painel lateral ──────────────────────────────────────────── */}
      <aside className="w-full lg:w-[380px] flex-shrink-0 flex flex-col min-h-0 border-r border-gray-200 bg-white">
        <div className="p-4 border-b border-gray-200 space-y-3">
          <form onSubmit={buscarRegiao} className="flex gap-2">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              {/* Utilitários soltos, e não a classe `form-input`: ela define `padding` na forma
                  curta, em CSS puro depois das camadas do Tailwind, e por isso vence o `pl-9` —
                  o texto digitado passava por baixo da lupa. É o mesmo arranjo das outras buscas
                  do sistema (ClientesView, CompanyProfileView). */}
              <input
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                placeholder="Cidade, bairro, estado ou país…"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-gray-200 bg-white text-gray-800 placeholder:text-gray-400 focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
              />
            </div>
            <button
              type="submit"
              disabled={buscandoRegiao || termo.trim().length < 2}
              className="px-4 rounded-lg text-sm font-semibold text-white disabled:opacity-50 flex items-center gap-1.5"
              style={{ backgroundColor: LARANJA }}
            >
              {buscandoRegiao ? <Loader2 size={14} className="animate-spin" /> : 'Buscar'}
            </button>
          </form>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Raio</span>
            {RAIOS.map((r) => (
              <button
                key={r}
                onClick={() => void trocarRaio(r)}
                disabled={buscandoImoveis}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors disabled:opacity-50"
                style={
                  raio === r
                    ? { backgroundColor: LARANJA, borderColor: LARANJA, color: '#fff' }
                    : { borderColor: '#d1d5db', color: '#4b5563' }
                }
              >
                {r >= 1000 ? `${r / 1000} km` : `${r} m`}
              </button>
            ))}
          </div>

          {regiaoAtual && (
            <p className="text-[11px] text-gray-500 flex items-start gap-1.5 leading-snug">
              <Crosshair size={12} className="mt-0.5 flex-shrink-0" />
              <span className="truncate" title={regiaoAtual.nome}>{regiaoAtual.nome}</span>
            </p>
          )}
        </div>

        {/* Mais de um lugar com o mesmo nome: a escolha é de quem pesquisou. "Itapema" existe
            em mais de um estado, e decidir sozinho mandaria a pessoa para o mapa errado. */}
        {regioes.length > 0 && (
          <div className="p-3 border-b border-gray-200" style={{ backgroundColor: '#fffbeb' }}>
            <p className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: '#92400e' }}>
              Qual destes?
            </p>
            <ul className="space-y-1">
              {regioes.map((r) => (
                <li key={`${r.lat},${r.lng}`}>
                  <button
                    onClick={() => void irPara(r)}
                    className="w-full text-left text-xs px-2.5 py-2 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    <span className="font-semibold text-gray-800 block truncate">{r.nome.split(',')[0]}</span>
                    <span className="text-gray-500 block truncate">{r.nome}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {erro && (
          <div className="m-3 rounded-lg p-3 text-xs flex items-start gap-2" style={{ backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c' }}>
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span className="leading-snug">{erro}</span>
          </div>
        )}
        {aviso && !erro && (
          <div className="m-3 rounded-lg p-3 text-xs flex items-start gap-2" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
            <span className="leading-snug">{aviso}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto min-h-0">
          {buscandoImoveis && (
            <p className="p-4 text-xs text-gray-500 flex items-center gap-2">
              <Loader2 size={14} className="animate-spin" />
              Procurando imobiliárias na região…
            </p>
          )}

          {!buscandoImoveis && achadas.length > 0 && (
            <>
              <div className="px-4 py-2.5 sticky top-0 bg-white border-b border-gray-100 z-10">
                <p className="text-xs font-bold text-gray-800">
                  {achadas.length} encontradas
                  <span className="font-normal text-gray-500"> · {novas} ainda fora do CRM</span>
                </p>
              </div>
              <ul className="divide-y divide-gray-100">
                {achadas.map((i) => (
                  <li
                    key={i.osmId}
                    className="px-4 py-3 cursor-pointer transition-colors"
                    style={{ backgroundColor: selecionada === i.osmId ? '#fff7ed' : undefined }}
                    onClick={() => {
                      setSelecionada(i.osmId);
                      mapa.current?.setView([i.lat, i.lng], 17);
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900 truncate">{i.nome}</p>
                        {i.endereco && <p className="text-xs text-gray-500 truncate">{i.endereco}</p>}
                        <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400">
                          {i.telefone && (
                            <span className="flex items-center gap-1 truncate"><Phone size={10} />{i.telefone}</span>
                          )}
                          {i.site && (
                            <a
                              href={i.site}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1 hover:underline truncate"
                            >
                              <Globe size={10} />site
                            </a>
                          )}
                        </div>
                      </div>

                      {i.jaCadastrada ? (
                        <span
                          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold flex-shrink-0"
                          style={{ backgroundColor: '#ccfbf1', color: '#0f766e' }}
                        >
                          <Check size={11} />no CRM
                        </span>
                      ) : (
                        <button
                          onClick={(e) => { e.stopPropagation(); void cadastrar(i); }}
                          disabled={cadastrando === i.osmId}
                          className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-white flex-shrink-0 disabled:opacity-60"
                          style={{ backgroundColor: LARANJA }}
                        >
                          {cadastrando === i.osmId ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
                          cadastrar
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {!buscandoImoveis && achadas.length === 0 && !regiaoAtual && (
            <div className="p-6 text-center">
              <MapPin size={28} className="mx-auto mb-3 text-gray-300" />
              <p className="text-sm font-semibold text-gray-600">Comece pela região</p>
              <p className="text-xs text-gray-400 mt-1 leading-snug">
                Busque uma cidade, um bairro ou um país. As imobiliárias mapeadas naquele raio
                aparecem no mapa, e você cadastra as que interessarem.
              </p>
            </div>
          )}

          {/* As do CRM ficam em lista, e não no mapa: a tabela não guarda coordenada, e
              plantar todo mundo no centro da cidade seria desenhar precisão que não existe. */}
          {nossas.length > 0 && (
            <div className="border-t-4 border-gray-100 mt-2">
              <div className="px-4 py-2.5">
                <p className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                  <Building2 size={13} style={{ color: '#0d9488' }} />
                  {nossas.length} já no CRM nesta cidade
                </p>
                <p className="text-[11px] text-gray-400 leading-snug mt-0.5">
                  Sem pino no mapa: o cadastro guarda cidade e estado, não a coordenada da porta.
                </p>
              </div>
              <ul className="divide-y divide-gray-100">
                {nossas.map((n) => (
                  <li key={n.id} className="px-4 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-gray-700 truncate">{n.nome}</span>
                    <span className="text-[11px] text-gray-400 flex-shrink-0">
                      {n.cidade}{n.uf ? `/${n.uf}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>

      {/* ── O mapa ──────────────────────────────────────────────────── */}
      <div className="flex-1 relative min-h-[360px]">
        <div ref={divDoMapa} className="absolute inset-0" />

        {achadas.length > 0 && (
          <div className="absolute bottom-4 left-4 z-[500] bg-white rounded-xl border border-gray-200 px-3 py-2 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">Legenda</p>
            <p className="text-[11px] text-gray-600 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: LARANJA }} />
              Fora do CRM — pode prospectar
            </p>
            <p className="text-[11px] text-gray-600 flex items-center gap-1.5 mt-0.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: '#0d9488' }} />
              Já cadastrada
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
