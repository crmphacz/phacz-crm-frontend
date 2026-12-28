import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Download, FileText, Pencil, Check, X, Copy, Info, Target, Loader2,
  Building2,
} from 'lucide-react';
import { placarApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { useStore } from '../store';
import { podeDefinirMetas } from '../permissions';
import { formatCurrencyBRL, maskCurrencyBRLInput, parseCurrencyBRL } from '../utils';
import { ViewLoader } from './ViewLoader';
import { IndicadoresDesempenho } from './IndicadoresDesempenho';
import type {
  Placar, PlacarPessoa, DefinicaoMetrica, GrupoDeMeta, SemanaPlacar, ValorMetrica, ValorGrupoMeta,
} from '../types';

/**
 * Placar de metas — a tela que substitui a planilha "ACOMPANHAMENTO".
 *
 * O desenho copia o Excel de propósito: uma coluna por semana, Total, Meta, Faltam e
 * % atingido, com vermelho quando falta e verde quando bate. A Diretoria já lê esse formato
 * todo mês; mudar o layout só criaria trabalho de tradução.
 */

const HOJE = new Date();
const PERIODO_ATUAL = `${HOJE.getFullYear()}-${String(HOJE.getMonth() + 1).padStart(2, '0')}`;

function deslocaPeriodo(periodo: string, meses: number): string {
  const [ano, mes] = periodo.split('-').map(Number);
  const d = new Date(ano, mes - 1 + meses, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function nomeDoPeriodo(periodo: string): string {
  const [ano, mes] = periodo.split('-').map(Number);
  return new Date(ano, mes - 1, 1)
    .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    .replace(/^./, (c) => c.toUpperCase());
}

/** Soma o que a pessoa fez numa linha (métrica ou linha de soma de grupo) dentro de uma semana. */
function totalDaSemana(valor: Pick<ValorMetrica, 'porDia'>, semana: SemanaPlacar): number {
  return semana.dias.reduce((soma, dia) => soma + (valor.porDia[dia] ?? 0), 0);
}

/**
 * Como escrever o número de uma métrica. A linha de vendas é em reais (a meta que a Diretoria
 * define é em dinheiro); as demais são contagem de ocorrências.
 */
function formatarValor(valor: number, def?: DefinicaoMetrica): string {
  return def?.formato === 'moeda' ? formatCurrencyBRL(valor) : String(valor);
}

function corDoAtingimento(total: number, meta: number): string {
  if (meta <= 0) return '#9ca3af';
  return total >= meta ? '#16a34a' : '#dc2626';
}

export function PlacarMetasView() {
  const currentUser = useStore((s) => s.currentUser);
  /**
   * Quem pode DEFINIR meta — e não quem pode vê-la.
   *
   * Era a comparação crua com o cargo, sob o nome `ehDiretoria`. Virou pergunta própria
   * quando o Gerente de Estratégias passou a enxergar o placar inteiro: ele vê tudo o que a
   * Diretoria vê nesta tela e não pode salvar nada, e com o nome antigo a distinção se perdia
   * no primeiro `cargo === 'Diretora' || cargo === 'GerenteEstrategias'` bem-intencionado.
   */
  const podeEditarMetas = podeDefinirMetas(currentUser);

  const [periodo, setPeriodo] = useState(PERIODO_ATUAL);
  const [aba, setAba] = useState<'placar' | 'indicadores'>('placar');
  const [placar, setPlacar] = useState<Placar | null>(null);
  const [catalogo, setCatalogo] = useState<DefinicaoMetrica[]>([]);
  const [gruposMeta, setGruposMeta] = useState<GrupoDeMeta[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [pessoaId, setPessoaId] = useState<string | null>(null);

  // Edição de metas: um rascunho local, gravado só no "Salvar" — evita uma requisição por
  // tecla digitada e deixa a Diretoria revisar tudo antes de confirmar.
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  // Meta geral de vendas: a Diretoria digita um número para o mês e o servidor rateia entre
  // os GVs ativos. Rascunho próprio porque grava num endpoint separado das metas de atividade.
  const [metaVendasDraft, setMetaVendasDraft] = useState('');
  const [salvandoMetaVendas, setSalvandoMetaVendas] = useState(false);

  // Métrica cuja quebra por empreendimento está aberta no modal (null = fechado).
  const [metricaDetalhada, setMetricaDetalhada] = useState<ValorMetrica | null>(null);

  async function salvarMetaVendas() {
    if (!placar) return;
    // O campo é mascarado em reais (R$ 5.000.000,00); aqui volta a ser número puro.
    const valor = parseCurrencyBRL(metaVendasDraft);
    if (valor === undefined || valor < 0) {
      setErro('Informe um valor em reais válido para a meta de vendas do mês.');
      return;
    }
    setSalvandoMetaVendas(true);
    setErro('');
    try {
      setPlacar(await placarApi.salvarMetaVendas(periodo, valor));
      setMetaVendasDraft('');
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível salvar a meta de vendas.');
    } finally {
      setSalvandoMetaVendas(false);
    }
  }

  useEffect(() => {
    placarApi.catalogo()
      .then((c) => { setCatalogo(c.metricas); setGruposMeta(c.gruposMeta); })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro('');
    placarApi.get(periodo)
      .then((p) => { if (vivo) { setPlacar(p); setEditando(false); } })
      .catch((err) => { if (vivo) setErro(err instanceof ApiError ? err.message : 'Não foi possível carregar o placar.'); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [periodo]);

  const pessoas = placar?.pessoas ?? [];
  const pessoa = useMemo(
    () => pessoas.find((p) => p.userId === pessoaId) ?? pessoas[0] ?? null,
    [pessoas, pessoaId]
  );

  const porChave = useMemo(() => new Map(catalogo.map((m) => [m.chave, m])), [catalogo]);
  const grupoPorId = useMemo(() => new Map(gruposMeta.map((g) => [g.id, g])), [gruposMeta]);

  function iniciarEdicao() {
    if (!placar) return;
    const inicial: Record<string, string> = {};
    for (const p of placar.pessoas) {
      // Só o que a Diretoria de fato digita. As linhas de grupo, a de meta automática e a de
      // vendas ficam de fora: mandá-las no PUT seria gravar um número que o placar ignora —
      // e o servidor recusa o envio, justamente para o campo não mentir.
      for (const m of p.metricas) {
        if (porChave.get(m.chave)?.metaDigitada === false) continue;
        inicial[`${p.userId}:${m.chave}`] = String(m.meta || '');
      }
      // A meta do grupo é digitada na linha de soma, sob o id do grupo.
      for (const g of p.gruposMeta) inicial[`${p.userId}:${g.id}`] = String(g.meta || '');
    }
    setRascunho(inicial);
    setEditando(true);
  }

  async function salvarMetas() {
    if (!placar) return;
    setSalvando(true);
    setErro('');
    try {
      const metas = Object.entries(rascunho).map(([id, valor]) => {
        const [userId, metrica] = id.split(':');
        return { userId, metrica, valorMeta: Number(valor) || 0 };
      });
      setPlacar(await placarApi.salvarMetas(periodo, metas));
      setEditando(false);
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível salvar as metas.');
    } finally {
      setSalvando(false);
    }
  }

  async function copiarDoMesAnterior() {
    const anterior = deslocaPeriodo(periodo, -1);
    setSalvando(true);
    setErro('');
    try {
      setPlacar(await placarApi.copiarMetas(anterior, periodo));
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Não foi possível copiar as metas.');
    } finally {
      setSalvando(false);
    }
  }

  if (carregando && !placar && aba === 'placar') return <ViewLoader label="Carregando placar…" />;

  // Os Indicadores de Desempenho são a outra metade desta tela, e não outra tela: quem abre o
  // placar está perguntando "como estamos indo", e a resposta tem as duas partes — o volume de
  // trabalho na semana e o resultado do bimestre. Em abas para não empilhar duas tabelas
  // grandes uma sobre a outra.
  if (aba === 'indicadores') {
    return (
      <div className="flex flex-col h-full overflow-hidden">
        <AbasDoPlacar aba={aba} onTrocar={setAba} />
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4">
          <IndicadoresDesempenho />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <AbasDoPlacar aba={aba} onTrocar={setAba} />
      {/* Cabeçalho: mês, exportação e edição */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3 border-b bg-white flex-shrink-0" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPeriodo((p) => deslocaPeriodo(p, -1))}
            disabled={carregando}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 border disabled:opacity-40"
            style={{ borderColor: '#e5e7eb' }}
            title="Mês anterior"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="font-questrial text-base text-gray-800 min-w-[150px] text-center flex items-center justify-center gap-2">
            {nomeDoPeriodo(periodo)}
            {/* Enquanto carrega, o mês novo já aparece no cabeçalho — o spinner aqui diz que
                os números abaixo ainda são do mês anterior. */}
            {carregando && <Loader2 size={14} className="animate-spin" style={{ color: '#d55006' }} />}
          </span>
          <button
            onClick={() => setPeriodo((p) => deslocaPeriodo(p, 1))}
            disabled={carregando}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 border disabled:opacity-40"
            style={{ borderColor: '#e5e7eb' }}
            title="Próximo mês"
          >
            <ChevronRight size={15} />
          </button>
          {periodo !== PERIODO_ATUAL && (
            <button onClick={() => setPeriodo(PERIODO_ATUAL)} className="text-xs font-semibold px-2 py-1 rounded-lg hover:bg-gray-100" style={{ color: '#d55006' }}>
              Mês atual
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => placarApi.exportarXlsx(periodo)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border text-gray-600 hover:bg-gray-50"
            style={{ borderColor: '#e5e7eb' }}
          >
            <Download size={13} /> Excel
          </button>
          <button
            onClick={() => placarApi.exportarPdf(periodo)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border text-gray-600 hover:bg-gray-50"
            style={{ borderColor: '#e5e7eb' }}
          >
            <FileText size={13} /> PDF
          </button>

          {podeEditarMetas && !editando && (
            <>
              <button
                onClick={copiarDoMesAnterior}
                disabled={salvando}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border text-gray-600 hover:bg-gray-50 disabled:opacity-60"
                style={{ borderColor: '#e5e7eb' }}
                title={`Repetir as metas de ${nomeDoPeriodo(deslocaPeriodo(periodo, -1))}`}
              >
                <Copy size={13} /> Copiar mês anterior
              </button>
              <button
                onClick={iniciarEdicao}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white hover:opacity-90"
                style={{ backgroundColor: '#d55006' }}
              >
                <Pencil size={13} /> Editar metas
              </button>
            </>
          )}
          {podeEditarMetas && editando && (
            <>
              <button
                onClick={() => setEditando(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border text-gray-600 hover:bg-gray-50"
                style={{ borderColor: '#e5e7eb' }}
              >
                <X size={13} /> Cancelar
              </button>
              <button
                onClick={salvarMetas}
                disabled={salvando}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: '#16a34a' }}
              >
                <Check size={13} /> {salvando ? 'Salvando…' : 'Salvar metas'}
              </button>
            </>
          )}
        </div>
      </div>

      {erro && <p className="text-sm text-red-500 px-4 md:px-6 py-2">{erro}</p>}

      {/* Meta de vendas do mês — um número só, rateado entre os GVs ativos. */}
      {placar && (podeEditarMetas || placar.metaVendas.total > 0) && (
        <div
          className="flex flex-wrap items-center gap-3 px-4 md:px-6 py-3 border-b"
          style={{ borderColor: '#e5e7eb', backgroundColor: '#fff7ed' }}
        >
          <Target size={15} style={{ color: '#d55006' }} className="flex-shrink-0" />
          <span className="text-sm font-semibold text-gray-700">Meta de vendas do mês</span>

          {podeEditarMetas ? (
            <>
              <input
                type="text"
                inputMode="numeric"
                className="form-input text-sm"
                style={{ width: 160 }}
                placeholder={formatCurrencyBRL(placar.metaVendas.total || 0)}
                value={metaVendasDraft}
                onChange={(e) => setMetaVendasDraft(maskCurrencyBRLInput(e.target.value))}
                onKeyDown={(e) => { if (e.key === 'Enter') salvarMetaVendas(); }}
              />
              <button
                onClick={salvarMetaVendas}
                disabled={salvandoMetaVendas || metaVendasDraft === ''}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: '#d55006' }}
              >
                {salvandoMetaVendas ? 'Salvando…' : 'Salvar'}
              </button>
            </>
          ) : (
            <span className="text-sm font-bold text-gray-800">{formatCurrencyBRL(placar.metaVendas.total)}</span>
          )}

          {/* "deste mês", e não "ativos": o divisor são os GVs que estavam na equipe no mês
              consultado, inclusive quem saiu depois. É o mesmo recorte dos cartões acima — se
              fosse "ativos hoje", a soma das linhas não fecharia com a meta do mês. */}
          <span className="text-xs text-gray-500">
            {placar.metaVendas.gvsAtivos > 0 ? (
              <>
                dividida entre <strong>{placar.metaVendas.gvsAtivos}</strong>{' '}
                {placar.metaVendas.gvsAtivos === 1 ? 'GV deste mês' : 'GVs deste mês'} ={' '}
                <strong style={{ color: '#d55006' }}>{formatCurrencyBRL(placar.metaVendas.porGv)}</strong> para cada
              </>
            ) : (
              'nenhum GV neste mês para dividir a meta'
            )}
          </span>
        </div>
      )}

      {/* `relative` ancora o véu de carregamento abaixo. */}
      <div className="flex-1 overflow-auto p-4 md:p-6 space-y-5 relative" style={{ backgroundColor: '#f6f5f3' }}>
        {carregando && placar && (
          // Véu sobre os dados do mês ANTERIOR enquanto o novo não chega: sem ele a tela
          // mostrava números velhos, sem aviso, como se já fossem do mês escolhido.
          <div
            className="absolute inset-0 z-10 flex items-start justify-center pt-16"
            style={{ backgroundColor: 'rgba(246,245,243,0.72)' }}
          >
            <div
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border shadow-sm"
              style={{ borderColor: '#e5e7eb' }}
            >
              <Loader2 size={15} className="animate-spin" style={{ color: '#d55006' }} />
              <span className="text-sm font-semibold text-gray-600">
                Carregando {nomeDoPeriodo(periodo).toLowerCase()}…
              </span>
            </div>
          </div>
        )}
        {pessoas.length === 0 ? (
          <div className="bg-white rounded-2xl border py-16 text-center" style={{ borderColor: '#e5e7eb' }}>
            <p className="text-sm font-semibold text-gray-700">Nenhum placar para {nomeDoPeriodo(periodo)}</p>
            <p className="text-xs text-gray-400 mt-1">
              O placar acompanha SDR, Gerência de Relacionamento e Gerência de Vendas.
            </p>
          </div>
        ) : (
          <>
            {/* Resumo: um cartão por pessoa, para bater o olho e ver quem está longe da meta */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {pessoas.map((p) => (
                <CartaoPessoa
                  key={p.userId}
                  pessoa={p}
                  selecionado={pessoa?.userId === p.userId}
                  onClick={() => setPessoaId(p.userId)}
                />
              ))}
            </div>

            {pessoa && placar && (
              <TabelaPlacar
                pessoa={pessoa}
                semanas={placar.semanas}
                catalogo={porChave}
                gruposMeta={grupoPorId}
                editando={editando}
                rascunho={rascunho}
                onRascunho={(chave, valor) => setRascunho((r) => ({ ...r, [chave]: valor }))}
                onVerEmpreendimentos={setMetricaDetalhada}
              />
            )}
          </>
        )}
      </div>

      {metricaDetalhada && (
        <ModalEmpreendimentos
          metrica={metricaDetalhada}
          definicao={porChave.get(metricaDetalhada.chave)}
          pessoaNome={pessoa?.nome ?? ''}
          periodo={nomeDoPeriodo(periodo)}
          onFechar={() => setMetricaDetalhada(null)}
        />
      )}
    </div>
  );
}

/**
 * Detalhamento de uma métrica por empreendimento. Substitui as sublinhas que ficavam dentro
 * da tabela: com cinco métricas quebradas, elas deixavam o placar alto demais para ser lido
 * de uma vez — que é justamente o que a planilha original fazia bem.
 */
function ModalEmpreendimentos({ metrica, definicao, pessoaNome, periodo, onFechar }: {
  metrica: ValorMetrica;
  definicao?: DefinicaoMetrica;
  pessoaNome: string;
  periodo: string;
  onFechar: () => void;
}) {
  const linhas = useMemo(
    () => Object.entries(metrica.porEmpreendimento ?? {}).sort(([, a], [, b]) => b - a),
    [metrica]
  );

  // Esc fecha, como nos demais modais da aplicação.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(17,24,39,0.5)' }}
      onClick={onFechar}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b" style={{ borderColor: '#f3f4f6' }}>
          <div className="min-w-0">
            <h3 className="font-questrial font-bold text-gray-800 truncate">
              {definicao?.label ?? metrica.chave}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Por empreendimento{pessoaNome ? ` · ${pessoaNome}` : ''} · {periodo}
            </p>
          </div>
          <button onClick={onFechar} className="text-gray-400 hover:text-gray-600 flex-shrink-0" aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto">
          {linhas.length === 0 ? (
            <p className="px-5 py-8 text-sm text-gray-400 text-center">
              Nenhum registro neste mês — por isso não há empreendimento para mostrar.
            </p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {linhas.map(([empreendimento, quantidade]) => (
                  <tr key={empreendimento} className="border-b" style={{ borderColor: '#f9fafb' }}>
                    <td className="px-5 py-2.5 text-gray-700">{empreendimento}</td>
                    <td className="px-5 py-2.5 text-right font-bold text-gray-800 whitespace-nowrap">
                      {formatarValor(quantidade, definicao)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t" style={{ borderColor: '#f3f4f6', backgroundColor: '#fafafa' }}>
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500">Total</span>
          <span className="font-bold text-gray-800">{formatarValor(metrica.total, definicao)}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Cartão de resumo: quantas metas a pessoa já bateu no mês.
 *
 * `selecionado` é o cartão aberto na tela. Não confundir com `pessoa.ativo`, que é outra coisa:
 * se o perfil existe hoje. Quem sai da empresa continua no placar dos meses em que trabalhou,
 * e é por isso que as duas ideias convivem aqui.
 */
function CartaoPessoa({ pessoa, selecionado, onClick }: { pessoa: PlacarPessoa; selecionado: boolean; onClick: () => void }) {
  // As linhas que dividem uma meta entram pelo grupo, e não uma a uma: quem é cobrado é o
  // conjunto. Elas próprias já vêm com meta 0, então não se contam duas vezes aqui.
  const comMeta = [...pessoa.metricas, ...pessoa.gruposMeta].filter((m) => m.meta > 0);
  const batidas = comMeta.filter((m) => m.total >= m.meta).length;
  const percentual = comMeta.length > 0 ? Math.round((batidas / comMeta.length) * 100) : 0;

  return (
    <button
      onClick={onClick}
      className="bg-white rounded-2xl border p-4 text-left transition-all hover:shadow-md"
      style={{ borderColor: selecionado ? '#d55006' : '#e5e7eb', borderWidth: selecionado ? 2 : 1 }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: pessoa.cor || '#d55006' }} />
        <p className="text-sm font-bold text-gray-800 truncate">{pessoa.nome}</p>
      </div>
      <div className="flex items-center gap-1.5 mb-2">
        <p className="text-xs text-gray-400">{pessoa.cargo}</p>
        {/* Quem saiu continua no mês em que trabalhou. Sem esta marca, quem abre um mês antigo
            acha que a equipe de hoje é outra — ou que o perfil voltou. */}
        {!pessoa.ativo && (
          <span
            className="text-[10px] font-bold px-1.5 py-0.5 rounded"
            style={{ backgroundColor: '#f3f4f6', color: '#6b7280' }}
            title="Perfil desativado. Os números deste mês continuam valendo."
          >
            Já saiu
          </span>
        )}
      </div>
      {comMeta.length === 0 ? (
        <p className="text-xs text-gray-400">Sem metas definidas</p>
      ) : (
        <>
          <p className="text-2xl font-bold" style={{ color: percentual >= 100 ? '#16a34a' : percentual >= 50 ? '#d55006' : '#dc2626' }}>
            {batidas}<span className="text-sm text-gray-400">/{comMeta.length}</span>
          </p>
          <p className="text-xs text-gray-500">metas batidas</p>
          <div className="h-1.5 rounded-full mt-2 overflow-hidden" style={{ backgroundColor: '#f3f4f6' }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${Math.min(100, percentual)}%`, backgroundColor: percentual >= 100 ? '#16a34a' : '#d55006' }}
            />
          </div>
        </>
      )}
    </button>
  );
}

interface TabelaProps {
  pessoa: PlacarPessoa;
  semanas: SemanaPlacar[];
  catalogo: Map<string, DefinicaoMetrica>;
  gruposMeta: Map<string, GrupoDeMeta>;
  editando: boolean;
  rascunho: Record<string, string>;
  onRascunho: (chave: string, valor: string) => void;
  onVerEmpreendimentos: (metrica: ValorMetrica) => void;
}

function TabelaPlacar({ pessoa, semanas, catalogo, gruposMeta, editando, rascunho, onRascunho, onVerEmpreendimentos }: TabelaProps) {
  // Agrupa as métricas em blocos, na ordem do catálogo — é a ordem da planilha.
  const blocos = useMemo(() => {
    const mapa = new Map<string, ValorMetrica[]>();
    for (const m of pessoa.metricas) {
      const def = catalogo.get(m.chave);
      if (!def) continue;
      const lista = mapa.get(def.grupo) ?? [];
      lista.push(m);
      mapa.set(def.grupo, lista);
    }
    return [...mapa.entries()];
  }, [pessoa, catalogo]);

  /**
   * Linha de soma indexada pela ÚLTIMA métrica que ela junta: é logo depois dela que a soma
   * entra na tabela, encostada nas linhas que explica.
   */
  const somaDepoisDe = useMemo(
    () => new Map(
      pessoa.gruposMeta
        .filter((g) => g.chaves.length > 0)
        .map((g) => [g.chaves[g.chaves.length - 1], g] as const)
    ),
    [pessoa]
  );

  return (
    <div className="bg-white rounded-2xl border overflow-hidden" style={{ borderColor: '#e5e7eb' }}>
      <div className="px-4 py-3 flex items-center gap-2" style={{ backgroundColor: '#d55006' }}>
        <h2 className="font-questrial text-base text-white">
          Placar de {pessoa.nome} — {pessoa.cargo}
        </h2>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ backgroundColor: '#f9fafb' }}>
              <th className="px-4 py-2.5 text-left text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[220px]">Métrica</th>
              {semanas.map((s) => (
                <th key={s.numero} className="px-3 py-2.5 text-center text-xs font-bold text-gray-500 uppercase whitespace-nowrap">
                  Sem. {s.numero}
                </th>
              ))}
              <th className="px-3 py-2.5 text-center text-xs font-bold text-gray-700 uppercase">Total</th>
              <th className="px-3 py-2.5 text-center text-xs font-bold text-gray-500 uppercase">Meta</th>
              <th className="px-3 py-2.5 text-center text-xs font-bold text-gray-500 uppercase">Faltam</th>
              <th className="px-3 py-2.5 text-center text-xs font-bold text-gray-500 uppercase">%</th>
            </tr>
          </thead>
          <tbody>
            {blocos.map(([grupo, metricas]) => (
              <BlocoMetricas
                key={grupo}
                grupo={grupo}
                metricas={metricas}
                semanas={semanas}
                catalogo={catalogo}
                gruposMeta={gruposMeta}
                somaDepoisDe={somaDepoisDe}
                pessoaId={pessoa.userId}
                editando={editando}
                rascunho={rascunho}
                onRascunho={onRascunho}
                onVerEmpreendimentos={onVerEmpreendimentos}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BlocoMetricas({ grupo, metricas, semanas, catalogo, gruposMeta, somaDepoisDe, pessoaId, editando, rascunho, onRascunho, onVerEmpreendimentos }: {
  grupo: string; metricas: ValorMetrica[]; semanas: SemanaPlacar[]; catalogo: Map<string, DefinicaoMetrica>;
  gruposMeta: Map<string, GrupoDeMeta>; somaDepoisDe: Map<string, ValorGrupoMeta>;
  pessoaId: string; editando: boolean; rascunho: Record<string, string>; onRascunho: (c: string, v: string) => void;
  onVerEmpreendimentos: (metrica: ValorMetrica) => void;
}) {
  const colunas = semanas.length + 5;

  return (
    <>
      <tr>
        <td colSpan={colunas} className="px-4 py-1.5 text-xs font-bold uppercase tracking-wider" style={{ backgroundColor: '#fff7ed', color: '#9a3412' }}>
          {grupo}
        </td>
      </tr>
      {metricas.map((m) => {
        const def = catalogo.get(m.chave);
        const faltam = Math.max(0, m.meta - m.total);
        const cor = corDoAtingimento(m.total, m.meta);
        const idRascunho = `${pessoaId}:${m.chave}`;
        // A Diretoria não digita a meta de toda linha: as que dividem uma meta recebem o campo
        // na linha de soma, a de "Leads atendidos" é calculada e a de vendas vem do rateio.
        const metaDigitada = def?.metaDigitada !== false;
        const soma = somaDepoisDe.get(m.chave);

        return (
          <Fragment key={m.chave}>
            <tr className="border-b hover:bg-gray-50" style={{ borderColor: '#f3f4f6' }}>
              <td className="px-4 py-2 text-gray-700">
                <span className="inline-flex items-center gap-1.5">
                  {/* Nas métricas quebradas por empreendimento o rótulo abre o detalhamento.
                      Antes a quebra vinha como sublinhas fixas na tabela: com cinco métricas
                      quebradas em vez de duas, isso triplicaria a altura do placar. */}
                  {def?.porEmpreendimento ? (
                    <button
                      type="button"
                      onClick={() => onVerEmpreendimentos(m)}
                      className="inline-flex items-center gap-1 font-semibold hover:underline text-left"
                      style={{ color: '#d55006' }}
                      title="Ver os empreendimentos que geraram este número"
                    >
                      {def.label}
                      <Building2 size={12} className="flex-shrink-0 opacity-60" />
                    </button>
                  ) : (
                    def?.label ?? m.chave
                  )}
                  {def?.explicacao && (
                    <span title={def.explicacao} className="text-gray-300 cursor-help">
                      <Info size={12} />
                    </span>
                  )}
                </span>
              </td>
              {semanas.map((s) => {
                const v = totalDaSemana(m, s);
                return (
                  <td key={s.numero} className="px-3 py-2 text-center text-gray-600 whitespace-nowrap">
                    {v ? formatarValor(v, def) : <span className="text-gray-300">—</span>}
                  </td>
                );
              })}
              <td className="px-3 py-2 text-center font-bold text-gray-800 whitespace-nowrap">
                {formatarValor(m.total, def)}
              </td>
              <td className="px-3 py-2 text-center whitespace-nowrap">
                {editando && metaDigitada ? (
                  <input
                    type="number"
                    min={0}
                    className="form-input text-sm text-center"
                    style={{ width: 72, padding: '2px 6px' }}
                    value={rascunho[idRascunho] ?? ''}
                    onChange={(e) => onRascunho(idRascunho, e.target.value)}
                  />
                ) : def?.acompanhamentoApenas ? (
                  // Sem meta por decisão, não por falta de preenchimento. Dizer "acompanha"
                  // em vez de um traço evita a leitura de que alguém esqueceu de definir.
                  <span
                    className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                    style={{ backgroundColor: '#f1f5f9', color: '#475569' }}
                    title="Esta linha é só acompanhamento: tem total, não tem meta. A cobrança está nos Indicadores de Desempenho."
                  >
                    acompanha
                  </span>
                ) : def?.metaGrupo ? (
                  // A meta desta linha é do conjunto: o campo está na linha de soma, logo
                  // abaixo. Um traço aqui, e não um campo desabilitado, porque não há nada a
                  // preencher — o número não é "zero", é de outro lugar.
                  <span className="text-gray-300" title="Meta única para as duas linhas — definida na linha de total, abaixo.">—</span>
                ) : def?.metaDerivadaDe ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="text-gray-500">{formatarValor(m.meta, def)}</span>
                    <span
                      className="text-[10px] font-bold px-1 py-0.5 rounded"
                      style={{ backgroundColor: '#eef2ff', color: '#4338ca' }}
                      title="Meta automática: acompanha os leads recebidos no mês."
                    >
                      auto
                    </span>
                  </span>
                ) : (
                  // A meta de vendas não é editada aqui (vem do rateio da meta geral do mês),
                  // então não há caso de digitar reais nesta coluna.
                  <span className="text-gray-500">{m.meta ? formatarValor(m.meta, def) : '—'}</span>
                )}
              </td>
              <td className="px-3 py-2 text-center font-semibold whitespace-nowrap" style={{ color: cor }}>
                {m.meta > 0 ? formatarValor(faltam, def) : '—'}
              </td>
              <td className="px-3 py-2 text-center font-bold" style={{ color: cor }}>
                {m.meta > 0 ? `${Math.round((m.total / m.meta) * 100)}%` : '—'}
              </td>
            </tr>

            {/* Última linha do grupo: a soma vem encostada nela, e é a soma que persegue a meta. */}
            {soma && (
              <LinhaSomaDoGrupo
                soma={soma}
                definicao={gruposMeta.get(soma.id)}
                semanas={semanas}
                idRascunho={`${pessoaId}:${soma.id}`}
                editando={editando}
                rascunho={rascunho}
                onRascunho={onRascunho}
              />
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * Linha de total de um grupo de meta. Fica logo abaixo das linhas que soma, com fundo próprio
 * para não ser lida como "mais uma métrica": é ela que carrega a meta única, o quanto falta e
 * o percentual do conjunto.
 */
function LinhaSomaDoGrupo({ soma, definicao, semanas, idRascunho, editando, rascunho, onRascunho }: {
  soma: ValorGrupoMeta; definicao?: GrupoDeMeta; semanas: SemanaPlacar[]; idRascunho: string;
  editando: boolean; rascunho: Record<string, string>; onRascunho: (c: string, v: string) => void;
}) {
  const faltam = Math.max(0, soma.meta - soma.total);
  const cor = corDoAtingimento(soma.total, soma.meta);

  return (
    <tr className="border-b" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
      <td className="px-4 py-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
          {definicao?.label ?? 'Total'}
          {definicao?.explicacao && (
            <span title={definicao.explicacao} className="text-gray-300 cursor-help">
              <Info size={12} />
            </span>
          )}
        </span>
      </td>
      {semanas.map((s) => {
        const v = totalDaSemana(soma, s);
        return (
          <td key={s.numero} className="px-3 py-2 text-center font-semibold text-gray-600 whitespace-nowrap">
            {v || <span className="text-gray-300">—</span>}
          </td>
        );
      })}
      <td className="px-3 py-2 text-center font-bold text-gray-800 whitespace-nowrap">{soma.total}</td>
      <td className="px-3 py-2 text-center whitespace-nowrap">
        {editando ? (
          <input
            type="number"
            min={0}
            className="form-input text-sm text-center"
            style={{ width: 72, padding: '2px 6px' }}
            value={rascunho[idRascunho] ?? ''}
            onChange={(e) => onRascunho(idRascunho, e.target.value)}
          />
        ) : (
          <span className="font-semibold text-gray-600">{soma.meta || '—'}</span>
        )}
      </td>
      <td className="px-3 py-2 text-center font-semibold whitespace-nowrap" style={{ color: cor }}>
        {soma.meta > 0 ? faltam : '—'}
      </td>
      <td className="px-3 py-2 text-center font-bold" style={{ color: cor }}>
        {soma.meta > 0 ? `${Math.round((soma.total / soma.meta) * 100)}%` : '—'}
      </td>
    </tr>
  );
}

/**
 * As duas metades do acompanhamento: o placar mensal (volume de trabalho na semana) e os
 * Indicadores de Desempenho (resultado do bimestre, com peso e nota).
 */
function AbasDoPlacar({ aba, onTrocar }: { aba: 'placar' | 'indicadores'; onTrocar: (a: 'placar' | 'indicadores') => void }) {
  const ABAS = [
    { id: 'placar' as const, label: 'Placar de metas', sub: 'por mês' },
    { id: 'indicadores' as const, label: 'Indicadores de Desempenho', sub: 'por bimestre' },
  ];
  return (
    <div className="flex items-end gap-1 px-4 md:px-6 pt-3 border-b bg-white flex-shrink-0" style={{ borderColor: '#e5e7eb' }}>
      {ABAS.map((a) => {
        const ativa = aba === a.id;
        return (
          <button
            key={a.id}
            onClick={() => onTrocar(a.id)}
            className="px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px"
            style={ativa
              ? { borderColor: '#d55006', color: '#d55006' }
              : { borderColor: 'transparent', color: '#9ca3af' }}
          >
            {a.label}
            <span className="ml-1.5 text-[11px] font-medium opacity-70">{a.sub}</span>
          </button>
        );
      })}
    </div>
  );
}
