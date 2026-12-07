import { useEffect, useState } from 'react';
import {
  Users, ShoppingBag, Handshake, UserPlus, MapPin, Cake, RefreshCw, AlertTriangle,
  MessageCircleOff, MessageCircle, UserCheck,
} from 'lucide-react';
import { inteligenciaApi, type AnaliseDaBase, type Fatia, type Segmento } from '../api/inteligencia';
import { ApiError } from '../api/client';
import { ViewLoader } from './ViewLoader';

/**
 * Perfil da base de clientes finais.
 *
 * A tela não calcula nada: tudo vem pronto de `/api/inteligencia/base`. É proposital — a mesma
 * conta precisa valer para a tela, para um export futuro e para qualquer pergunta que a
 * Diretoria faça depois. Conta repetida no navegador é conta que diverge.
 *
 * O que ela responde: como é a nossa base, de onde vem, o que falta na ficha. Valor fechado,
 * VGV e meta não moram aqui — isso é Dashboard e Indicadores.
 */

const LARANJA = '#d55006';
const CORES_DA_BARRA = ['#d55006', '#b45309', '#0d9488', '#4f46e5', '#be123c', '#64748b'];

/**
 * Os recortes da base.
 *
 * "Clientes" e "Leads" são complementares — comprou e não comprou —, então as duas partes
 * sempre somam o total. Quem está em negociação é lead: ainda não comprou. Dentro do recorte
 * de leads os cartões continuam separando quem já está conversando de quem nem começou, que é
 * a pergunta de prospecção.
 */
const RECORTES: { id: Segmento; rotulo: string; dica: string }[] = [
  { id: 'todos', rotulo: 'Todos', dica: 'A base inteira.' },
  { id: 'clientes', rotulo: 'Clientes', dica: 'Quem já fechou negócio.' },
  { id: 'leads', rotulo: 'Leads', dica: 'Quem ainda não comprou — inclui quem está em negociação.' },
];

function Numero({ valor }: { valor: number }) {
  return <>{valor.toLocaleString('pt-BR')}</>;
}

function Cartao({
  icone: Icone, rotulo, valor, detalhe, cor = LARANJA,
}: {
  icone: React.ElementType;
  rotulo: string;
  valor: string;
  detalhe?: string;
  cor?: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-1 min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: cor }}>
        <Icone size={13} className="flex-shrink-0" />
        <span className="truncate">{rotulo}</span>
      </div>
      <p className="text-3xl font-bold text-gray-900 leading-tight">{valor}</p>
      {detalhe && <p className="text-xs text-gray-500 leading-snug">{detalhe}</p>}
    </div>
  );
}

/**
 * Barras horizontais com o número ao lado.
 *
 * A barra é proporcional ao MAIOR valor da lista, não ao total: com fatias pequenas, uma barra
 * proporcional ao total vira um traço invisível e a comparação entre as linhas — que é o
 * ponto do gráfico — se perde.
 */
function Barras({ dados, vazio = 'Nada registrado ainda.' }: { dados: Fatia[]; vazio?: string }) {
  if (dados.length === 0) return <p className="text-xs text-gray-400 py-3">{vazio}</p>;
  const maior = Math.max(...dados.map((d) => d.quantos), 1);

  return (
    <ul className="space-y-2">
      {dados.map((d, i) => (
        <li key={d.chave} className="flex items-center gap-3 text-xs">
          <span className="w-28 flex-shrink-0 truncate text-gray-600" title={d.chave}>{d.chave}</span>
          <span className="flex-1 h-4 rounded-full overflow-hidden" style={{ backgroundColor: '#f1f0ed' }}>
            <span
              className="block h-full rounded-full transition-all"
              style={{
                width: `${Math.max((d.quantos / maior) * 100, 2)}%`,
                backgroundColor: d.chave === 'Outros' || d.chave.startsWith('Sem') ? '#cbd5e1' : CORES_DA_BARRA[i % CORES_DA_BARRA.length],
              }}
            />
          </span>
          <span className="w-24 flex-shrink-0 text-right font-semibold text-gray-700 tabular-nums">
            <Numero valor={d.quantos} /> <span className="font-normal text-gray-400">· {d.pct}%</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Painel({ titulo, nota, children }: { titulo: string; nota?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-5 min-w-0">
      <h3 className="text-sm font-bold text-gray-900 mb-0.5">{titulo}</h3>
      {nota && <p className="text-[11px] text-gray-500 mb-3 leading-snug">{nota}</p>}
      <div className={nota ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

export function PerfilDaBaseTab() {
  const [dados, setDados] = useState<AnaliseDaBase | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [segmento, setSegmento] = useState<Segmento>('todos');

  async function carregar(recorte: Segmento) {
    setCarregando(true);
    setErro('');
    try {
      setDados(await inteligenciaApi.base(recorte));
    } catch (e) {
      setErro(e instanceof ApiError ? e.message : 'Não foi possível carregar o perfil da base.');
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar(segmento);
    // Recarrega a cada troca de recorte. O recorte é refeito no servidor de propósito: cidade,
    // faixa etária e qualidade do cadastro são contas sobre quem sobrou, e não dá para derivar
    // o top 12 de cidades dos leads a partir do top 12 da base inteira.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segmento]);

  if (carregando && !dados) return <ViewLoader label="Lendo a base de clientes…" />;

  if (erro && !dados) {
    return (
      <div className="p-6">
        <div className="rounded-xl border p-4 text-center" style={{ borderColor: '#fecaca', backgroundColor: '#fef2f2' }}>
          <p className="text-sm font-semibold text-red-700">{erro}</p>
          <button
            onClick={() => void carregar(segmento)}
            className="mt-3 px-4 py-2 rounded-lg text-sm font-semibold text-white"
            style={{ backgroundColor: LARANJA }}
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!dados) return null;

  const { totais, idade, qualidade } = dados;
  const pctComprou = totais.clientes > 0 ? Math.round((totais.compraram / totais.clientes) * 1000) / 10 : 0;
  const nascimento = qualidade.find((q) => q.campo === 'Data de nascimento');

  // O recorte que os DADOS trazem, não o que o botão está marcando: enquanto a troca não
  // volta do servidor, os números na tela ainda são os do recorte anterior, e as legendas
  // precisam descrever o que está desenhado.
  const recorte = dados.segmento;
  const comRecorte = recorte !== 'todos';
  const esteConjunto = comRecorte ? 'deste recorte' : 'da base';
  const pctDaBase = totais.totalDaBase > 0
    ? Math.round((totais.clientes / totais.totalDaBase) * 1000) / 10
    : 0;
  const naBase = `${pctDaBase}% da base · ${totais.totalDaBase.toLocaleString('pt-BR')} no total`;
  const comCorretor = `${totais.comCorretor.toLocaleString('pt-BR')} com corretor vinculado`;

  /**
   * Os cartões mudam com o recorte porque alguns deles ficariam presos num valor só: dentro de
   * "Clientes", "já compraram" é 100% e "ainda leads" é zero por definição. Cartão que não pode
   * variar não informa nada e ainda ocupa o lugar de um que informaria.
   */
  const cartoes: React.ComponentProps<typeof Cartao>[] =
    recorte === 'clientes'
      ? [
          { icone: ShoppingBag, rotulo: 'Já compraram', valor: totais.clientes.toLocaleString('pt-BR'), detalhe: naBase, cor: '#166534' },
          { icone: UserCheck, rotulo: 'Com corretor', valor: totais.comCorretor.toLocaleString('pt-BR'), detalhe: `${totais.semCorretor.toLocaleString('pt-BR')} sem vínculo` },
          { icone: MapPin, rotulo: 'Alcance', valor: totais.cidadesDistintas.toLocaleString('pt-BR'), detalhe: `cidades · ${totais.ufsDistintas} estados`, cor: '#0d9488' },
          { icone: Cake, rotulo: 'Idade média', valor: idade.media === null ? '—' : `${idade.media} anos`, detalhe: `${idade.comData.toLocaleString('pt-BR')} de ${totais.clientes.toLocaleString('pt-BR')} com data`, cor: '#be123c' },
          { icone: MessageCircle, rotulo: 'Podem receber', valor: dados.whatsapp.podemReceber.toLocaleString('pt-BR'), detalhe: `${dados.whatsapp.optOut.toLocaleString('pt-BR')} pediram para sair`, cor: '#4f46e5' },
        ]
      : recorte === 'leads'
        ? [
            { icone: UserPlus, rotulo: 'Leads na base', valor: totais.clientes.toLocaleString('pt-BR'), detalhe: naBase, cor: '#4f46e5' },
            { icone: Handshake, rotulo: 'Em negociação', valor: totais.emNegociacao.toLocaleString('pt-BR'), detalhe: 'já têm negócio aberto', cor: '#b45309' },
            { icone: Users, rotulo: 'Sem negócio', valor: totais.semNegocio.toLocaleString('pt-BR'), detalhe: `${totais.negocioPerdido.toLocaleString('pt-BR')} negócios perdidos` },
            { icone: UserCheck, rotulo: 'Com corretor', valor: totais.comCorretor.toLocaleString('pt-BR'), detalhe: `${totais.semCorretor.toLocaleString('pt-BR')} sem vínculo`, cor: '#0d9488' },
            { icone: MapPin, rotulo: 'Alcance', valor: totais.cidadesDistintas.toLocaleString('pt-BR'), detalhe: `cidades · ${totais.ufsDistintas} estados`, cor: '#0d9488' },
            { icone: Cake, rotulo: 'Idade média', valor: idade.media === null ? '—' : `${idade.media} anos`, detalhe: `${idade.comData.toLocaleString('pt-BR')} de ${totais.clientes.toLocaleString('pt-BR')} com data`, cor: '#be123c' },
          ]
        : [
            { icone: Users, rotulo: 'Clientes na base', valor: totais.clientes.toLocaleString('pt-BR'), detalhe: comCorretor },
            { icone: ShoppingBag, rotulo: 'Já compraram', valor: totais.compraram.toLocaleString('pt-BR'), detalhe: `${pctComprou}% da base`, cor: '#166534' },
            { icone: Handshake, rotulo: 'Em negociação', valor: totais.emNegociacao.toLocaleString('pt-BR'), detalhe: `${totais.negocioPerdido.toLocaleString('pt-BR')} negócios perdidos`, cor: '#b45309' },
            { icone: UserPlus, rotulo: 'Ainda leads', valor: totais.semNegocio.toLocaleString('pt-BR'), detalhe: 'sem negócio aberto', cor: '#4f46e5' },
            { icone: MapPin, rotulo: 'Alcance', valor: totais.cidadesDistintas.toLocaleString('pt-BR'), detalhe: `cidades · ${totais.ufsDistintas} estados`, cor: '#0d9488' },
            { icone: Cake, rotulo: 'Idade média', valor: idade.media === null ? '—' : `${idade.media} anos`, detalhe: `${idade.comData.toLocaleString('pt-BR')} de ${totais.clientes.toLocaleString('pt-BR')} com data`, cor: '#be123c' },
          ];

  return (
    <div className="p-5 space-y-4 overflow-y-auto h-full" style={{ backgroundColor: '#e6e3de' }}>
      {/* Cabeçalho com a hora da leitura: sem ela, não dá para saber se o número é de agora
          ou de uma aba aberta desde ontem de manhã. */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          {/* O recorte fica junto da hora da leitura, e não perdido no meio da tela: os dois
              dizem a mesma coisa — de que exatamente são os números abaixo. */}
          <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5">
            {RECORTES.map((r) => {
              const ativo = segmento === r.id;
              return (
                <button
                  key={r.id}
                  onClick={() => setSegmento(r.id)}
                  disabled={carregando}
                  title={r.dica}
                  aria-pressed={ativo}
                  className="px-3 py-1 rounded-md text-xs font-semibold transition-colors disabled:cursor-not-allowed"
                  style={
                    ativo
                      ? { backgroundColor: LARANJA, color: '#fff' }
                      : { color: '#4b5563' }
                  }
                >
                  {r.rotulo}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-gray-500">
            {carregando ? 'Lendo a base…' : `Base lida em ${new Date(dados.geradoEm).toLocaleString('pt-BR')}`}
          </p>
        </div>
        <button
          onClick={() => void carregar(segmento)}
          disabled={carregando}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          <RefreshCw size={13} className={carregando ? 'animate-spin' : ''} />
          Atualizar
        </button>
      </div>

      {/* Recorte onde não sobrou ninguém: sem este aviso, a tela vira uma sequência de zeros e
          gráficos vazios, que lê como defeito do sistema e não como resposta. */}
      {totais.clientes === 0 ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-gray-700">Nenhum cliente neste recorte.</p>
          <p className="text-xs text-gray-500 mt-1">
            {totais.totalDaBase === 0
              ? 'A base de clientes ainda está vazia.'
              : recorte === 'clientes'
                ? 'Ninguém na base tem negócio fechado ainda.'
                : 'Todo mundo na base já comprou.'}
          </p>
        </div>
      ) : (
      <>
      <div
        className={`grid grid-cols-2 md:grid-cols-3 ${cartoes.length === 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-6'} gap-3 transition-opacity ${carregando ? 'opacity-50' : ''}`}
      >
        {cartoes.map((c) => <Cartao key={c.rotulo} {...c} />)}
      </div>

      {/* O aviso que evita a leitura errada: idade e cidade saem de campos opcionais, e um
          gráfico bonito sobre 3% da base parece um retrato quando é uma amostra. */}
      {nascimento && nascimento.pct < 60 && (
        <div className="flex items-start gap-2 rounded-xl p-3 text-xs" style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', color: '#92400e' }}>
          <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" />
          <p className="leading-snug">
            <strong>Só {nascimento.pct}% {comRecorte ? 'deste recorte' : 'da base'} tem data de nascimento.</strong>{' '}
            A idade média e as faixas etárias abaixo descrevem esses {nascimento.preenchidos.toLocaleString('pt-BR')} clientes,
            não {comRecorte ? 'o recorte inteiro' : 'a base inteira'}. O campo nasceu em novembro de 2026 — quem foi cadastrado antes está sem ele.
          </p>
        </div>
      )}

      <div className={`grid grid-cols-1 xl:grid-cols-2 gap-4 transition-opacity ${carregando ? 'opacity-50' : ''}`}>
        <Painel
          titulo="De onde vêm os clientes"
          nota="Duas leituras do mesmo cliente: o estado que ele cadastrou e o estado do DDD do telefone. A diferença entre elas é informação — quem se muda costuma manter o número de origem."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Pelo endereço cadastrado</p>
              <Barras dados={dados.origemPorEndereco} />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">Pelo DDD do telefone</p>
              <Barras dados={dados.origemPorDdd} />
              {dados.semTelefoneUtil > 0 && (
                <p className="text-[11px] text-gray-400 mt-2">
                  {dados.semTelefoneUtil.toLocaleString('pt-BR')} clientes com telefone sem DDD legível ficam fora desta leitura.
                </p>
              )}
            </div>
          </div>
        </Painel>

        <Painel
          titulo="Cidades que mais aparecem"
          nota={`Top 12 das ${totais.cidadesDistintas.toLocaleString('pt-BR')} cidades ${esteConjunto}.${recorte === 'clientes' ? '' : ' "Compraram" conta quem chegou a fechar negócio.'}`}
        >
          {dados.cidades.length === 0 ? (
            <p className="text-xs text-gray-400 py-3">Nenhum cliente com cidade preenchida ainda.</p>
          ) : (
            <ul className="space-y-1.5">
              {dados.cidades.map((c) => {
                const maior = dados.cidades[0].total || 1;
                return (
                  <li key={`${c.cidade}-${c.uf}`} className="flex items-center gap-3 text-xs">
                    <span className="w-36 flex-shrink-0 truncate text-gray-700" title={`${c.cidade}${c.uf ? `/${c.uf}` : ''}`}>
                      {c.cidade}{c.uf ? <span className="text-gray-400">/{c.uf}</span> : null}
                    </span>
                    <span className="flex-1 h-4 rounded-full overflow-hidden" style={{ backgroundColor: '#f1f0ed' }}>
                      <span className="block h-full rounded-full" style={{ width: `${Math.max((c.total / maior) * 100, 2)}%`, backgroundColor: LARANJA }} />
                    </span>
                    <span className="w-24 flex-shrink-0 text-right font-semibold text-gray-700 tabular-nums">
                      {c.total.toLocaleString('pt-BR')}
                      {/* Dentro do recorte de clientes, "compraram" é igual ao total em toda
                          linha: repetir o número ao lado dele mesmo só polui. */}
                      {recorte !== 'clientes' && c.compraram > 0 && <span className="font-normal" style={{ color: '#166534' }}> · {c.compraram} ✓</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Painel>

        <Painel titulo="Faixa etária" nota={`Sobre os ${idade.comData.toLocaleString('pt-BR')} clientes com data de nascimento.`}>
          <Barras dados={idade.faixas} vazio="Ninguém com data de nascimento preenchida." />
        </Painel>

        <Painel titulo="Canal de origem" nota="Por onde o cliente entrou na base.">
          <Barras dados={dados.canais} />
        </Painel>

        <Painel titulo="Empreendimento de interesse" nota="O que o cliente declarou procurar.">
          <Barras dados={dados.empreendimentos} />
        </Painel>

        <Painel titulo="Orçamento declarado" nota="Só os clientes com orçamento informado entram nas faixas.">
          <Barras dados={dados.orcamento} />
        </Painel>

        <Painel
          titulo="Qualidade do cadastro"
          nota={`Quanto de cada campo está preenchido ${comRecorte ? 'neste recorte' : 'na base inteira'}. É a régua do trabalho de higienização — e o teto de qualquer campanha que dependa daquele campo.`}
        >
          <ul className="space-y-2">
            {qualidade.map((q) => (
              <li key={q.campo} className="flex items-center gap-3 text-xs">
                <span className="w-44 flex-shrink-0 truncate text-gray-600">{q.campo}</span>
                <span className="flex-1 h-4 rounded-full overflow-hidden" style={{ backgroundColor: '#f1f0ed' }}>
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.max(q.pct, 1)}%`,
                      // Verde, âmbar e vermelho dizem onde dói sem a pessoa ter que ler cada
                      // número: abaixo de 40% o campo não sustenta campanha nenhuma.
                      backgroundColor: q.pct >= 80 ? '#16a34a' : q.pct >= 40 ? '#d97706' : '#dc2626',
                    }}
                  />
                </span>
                <span className="w-24 flex-shrink-0 text-right font-semibold text-gray-700 tabular-nums">
                  {q.pct}% <span className="font-normal text-gray-400">· {q.preenchidos.toLocaleString('pt-BR')}</span>
                </span>
              </li>
            ))}
          </ul>
        </Painel>

        <Painel
          titulo="Alcance por WhatsApp"
          nota="Quem pediu para sair não entra em disparo nenhum — é o número que limita a campanha de verdade."
        >
          <div className="flex items-center gap-6 py-2">
            <div>
              <p className="text-3xl font-bold" style={{ color: '#166534' }}>
                <Numero valor={dados.whatsapp.podemReceber} />
              </p>
              <p className="text-xs text-gray-500">podem receber</p>
            </div>
            <div className="flex items-start gap-1.5">
              <MessageCircleOff size={15} className="mt-1 flex-shrink-0" style={{ color: '#b91c1c' }} />
              <div>
                <p className="text-3xl font-bold" style={{ color: '#b91c1c' }}>
                  <Numero valor={dados.whatsapp.optOut} />
                </p>
                <p className="text-xs text-gray-500">pediram para sair</p>
              </div>
            </div>
          </div>
        </Painel>
      </div>
      </>
      )}
    </div>
  );
}
