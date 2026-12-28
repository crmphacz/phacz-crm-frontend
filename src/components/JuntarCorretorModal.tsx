import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Merge, X } from 'lucide-react';
import { corretoresApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import { STAGES } from '../data';
import type { Corretor, CorretorDuplicado } from '../types';

/**
 * Juntar dois cards que são a mesma pessoa.
 *
 * A tela começa pela LISTA de candidatos, e não por uma busca. Os pares reais quase nunca têm
 * o nome igual — "Rudi Sauer" e "Alpha Negócios Imobiliários (Rudi)", "Jefferson Rangel" e
 * "Jefe Imhof Imóveis" —, então pedir para a pessoa procurar pelo nome é pedir para ela não
 * achar nenhum deles. Quem acha é o servidor, pelo telefone e pelo CPF.
 *
 * A comparação lado a lado existe porque a regra ERRA: dois DDDs diferentes podem terminar nos
 * mesmos oito dígitos, e a base tem pelo menos um caso de duas pessoas com o mesmo CPF digitado
 * (um deles está errado). Quem confirma é gente olhando, nunca o sistema sozinho.
 */

interface Props {
  corretor: Corretor;
  onClose: () => void;
  /** Chamado depois de juntar, com o id do card que foi arquivado. */
  onJuntado: (duplicadoId: string) => void;
}

function nomeDaEtapa(etapa: number): string {
  return STAGES.find((s) => s.id === etapa)?.nome ?? `Etapa ${etapa}`;
}

function dataCurta(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}

/** Uma linha da comparação. Vazio vira "—" para a diferença entre os dois cards saltar. */
function Linha({ rotulo, aqui, la }: { rotulo: string; aqui: string; la: string }) {
  const diferente = aqui !== la && aqui !== '—' && la !== '—';
  return (
    <div className="grid grid-cols-[7rem_1fr_1fr] gap-2 py-1.5 text-xs border-b" style={{ borderColor: '#f3f4f6' }}>
      <span className="text-gray-400">{rotulo}</span>
      <span className="text-gray-800 break-words">{aqui}</span>
      <span className="break-words" style={{ color: diferente ? '#b45309' : '#1f2937' }}>{la}</span>
    </div>
  );
}

export function JuntarCorretorModal({ corretor, onClose, onJuntado }: Props) {
  const [candidatos, setCandidatos] = useState<CorretorDuplicado[] | null>(null);
  const [erroBusca, setErroBusca] = useState('');
  const [escolhido, setEscolhido] = useState<CorretorDuplicado | null>(null);
  const [juntando, setJuntando] = useState(false);
  const [confirmado, setConfirmado] = useState(false);

  useEffect(() => {
    let vivo = true;
    corretoresApi
      .duplicados(corretor.id)
      .then((lista) => { if (vivo) setCandidatos(lista); })
      .catch(() => { if (vivo) setErroBusca('Não foi possível buscar os cards parecidos.'); });
    return () => { vivo = false; };
  }, [corretor.id]);

  // Trocar de candidato zera a confirmação: ela foi dada sobre o card anterior.
  useEffect(() => { setConfirmado(false); }, [escolhido?.id]);

  async function juntar() {
    if (!escolhido || juntando) return;
    setJuntando(true);
    try {
      await onJuntado(escolhido.id);
      onClose();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível juntar os cards.');
    } finally {
      setJuntando(false);
    }
  }

  const totalQueVem = escolhido
    ? escolhido.atividades + escolhido.propostas + escolhido.clientes
    : 0;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 60 }}
    >
      <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-center gap-2">
            <Merge size={16} style={{ color: '#d55006' }} />
            <h3 className="font-bold text-sm text-gray-900">Juntar card duplicado</h3>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1">
          <p className="text-xs text-gray-500 mb-4">
            O histórico do card escolhido vem para <strong>{corretor.nomeCorretor}</strong>, e ele é
            arquivado. Nada é excluído.
          </p>

          {erroBusca && <p className="text-xs" style={{ color: '#b91c1c' }}>{erroBusca}</p>}

          {candidatos === null && !erroBusca && (
            <div className="flex items-center gap-2 text-xs text-gray-400 py-6 justify-center">
              <Loader2 size={14} className="animate-spin" /> Procurando cards parecidos…
            </div>
          )}

          {candidatos?.length === 0 && (
            <div className="text-center py-8">
              <p className="text-sm font-semibold text-gray-700">Nenhum card parecido com este.</p>
              <p className="text-xs text-gray-400 mt-1">
                A busca é por telefone e CPF. Se você sabe de um duplicado que não aparece aqui, é
                porque os dois cards não têm nenhum dos dois campos em comum.
              </p>
            </div>
          )}

          {candidatos && candidatos.length > 0 && (
            <>
              <p className="text-xs font-bold text-gray-600 mb-2">
                {candidatos.length === 1 ? '1 card parecido' : `${candidatos.length} cards parecidos`}
              </p>
              <div className="space-y-2 mb-4">
                {candidatos.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setEscolhido(c)}
                    className="w-full text-left rounded-xl border p-3 transition-all hover:shadow-sm"
                    style={{
                      borderColor: escolhido?.id === c.id ? '#d55006' : '#e5e7eb',
                      borderWidth: escolhido?.id === c.id ? 2 : 1,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-sm font-bold text-gray-800 truncate">{c.nome}</span>
                      {/* A chave diz o quanto confiar: CPF praticamente não erra, telefone erra
                          (DDDs diferentes podem terminar iguais). */}
                      <span
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded flex-shrink-0"
                        style={
                          c.chave === 'CPF'
                            ? { backgroundColor: '#dcfce7', color: '#166534' }
                            : { backgroundColor: '#fef3c7', color: '#92400e' }
                        }
                      >
                        mesmo {c.chave}
                      </span>
                    </div>
                    <p className="text-xs text-gray-400">
                      {nomeDaEtapa(c.etapa)}
                      {c.imobiliaria ? ` · ${c.imobiliaria}` : ''}
                      {' · '}
                      {c.atividades} atividade{c.atividades === 1 ? '' : 's'}, {c.propostas} proposta
                      {c.propostas === 1 ? '' : 's'}, {c.clientes} cliente{c.clientes === 1 ? '' : 's'}
                      {c.temAdesaoSommar ? ' · SÕMMAR' : ''}
                    </p>
                  </button>
                ))}
              </div>
            </>
          )}

          {escolhido && (
            <div className="rounded-xl border p-3" style={{ borderColor: '#e5e7eb', backgroundColor: '#fafafa' }}>
              <div className="grid grid-cols-[7rem_1fr_1fr] gap-2 pb-2 text-[11px] font-bold border-b" style={{ borderColor: '#e5e7eb' }}>
                <span />
                <span style={{ color: '#166534' }}>FICA</span>
                <span style={{ color: '#b91c1c' }}>SERÁ ARQUIVADO</span>
              </div>
              <Linha rotulo="Nome" aqui={corretor.nomeCorretor} la={escolhido.nome} />
              <Linha rotulo="Telefone" aqui={corretor.telefoneCorretor || '—'} la={escolhido.telefone || '—'} />
              <Linha rotulo="CPF" aqui={corretor.cpf || '—'} la={escolhido.cpf || '—'} />
              <Linha rotulo="E-mail" aqui={corretor.emailCorretor || '—'} la={escolhido.email || '—'} />
              <Linha rotulo="Imobiliária" aqui={corretor.imobiliaria || '—'} la={escolhido.imobiliaria || '—'} />
              <Linha rotulo="Etapa" aqui={nomeDaEtapa(corretor.etapa)} la={nomeDaEtapa(escolhido.etapa)} />
              <Linha rotulo="Na base desde" aqui={dataCurta(corretor.dataEntrada)} la={dataCurta(escolhido.dataEntrada)} />

              <p className="text-xs text-gray-500 mt-3">
                Vêm para cá <strong>{totalQueVem}</strong> registro{totalQueVem === 1 ? '' : 's'}. Os
                campos vazios de <strong>{corretor.nomeCorretor}</strong> são preenchidos com os do
                outro card; o que já está preenchido <strong>não</strong> é sobrescrito.
              </p>

              {/* A confirmação é uma caixa, e não só um botão vermelho: a base tem um par com o
                  mesmo CPF que são DUAS PESSOAS diferentes (CPF digitado errado num dos dois).
                  Juntar esse par misturaria as carteiras de dois corretores. */}
              <label className="flex items-start gap-2 mt-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmado}
                  onChange={(e) => setConfirmado(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-xs text-gray-700">
                  Conferi os dois cards e é <strong>a mesma pessoa</strong>.
                </span>
              </label>

              {escolhido.chave === 'telefone' && (
                <div className="flex items-start gap-1.5 mt-2 text-xs" style={{ color: '#92400e' }}>
                  <AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />
                  <span>
                    Casou só pelo telefone, que é a chave mais fraca — números de DDDs diferentes
                    podem terminar nos mesmos oito dígitos. Confira o nome e o CPF antes.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex gap-2 px-5 py-3 border-t" style={{ borderColor: '#e5e7eb' }}>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 hover:bg-gray-100"
          >
            Cancelar
          </button>
          <button
            onClick={() => void juntar()}
            disabled={!escolhido || !confirmado || juntando}
            className="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: '#d55006' }}
          >
            {juntando ? <Loader2 size={13} className="animate-spin" /> : <Merge size={13} />}
            {juntando ? 'Juntando…' : 'Juntar e arquivar o duplicado'}
          </button>
        </div>
      </div>
    </div>
  );
}
