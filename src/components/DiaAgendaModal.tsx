import { useEffect } from 'react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { X, Cake, Check, CalendarPlus, CalendarX, RotateCcw } from 'lucide-react';
import { TIPO_INTERACAO_CONFIG, formatPeriodoAtividade, PODE_CANCELAR } from '../utils';
import type { AniversarioAgenda, AtividadeAgenda, EventoAgenda } from '../types';

/**
 * O dia inteiro da agenda, aberto a partir do "+N mais" da célula.
 *
 * A célula do calendário tem espaço para umas poucas linhas: num dia com trinta compromissos,
 * o que sobra é um "+27 mais" que não dizia nada e não ia a lugar nenhum. Este modal é o
 * destino dele.
 *
 * Aqui NÃO se trunca nada. É o oposto da célula de propósito: na grade o nome vem só com o
 * primeiro nome e o horário mora no `title`, porque cabe isso; aqui cabe o nome inteiro, o
 * horário, o tipo do compromisso e o resumo — que é justamente o que a pessoa veio procurar
 * quando clicou em "mais".
 *
 * As ações são as mesmas da grade, e de propósito: abrir o card, abrir o evento, cancelar um
 * treinamento e desfazer o cancelamento. Um dia cheio é exatamente onde cancelar é mais
 * provável, e mandar a pessoa fechar o modal para clicar na célula minúscula atrás dele seria
 * devolver o problema que o modal veio resolver.
 */
interface DiaAgendaModalProps {
  dia: Date;
  aniversarios: AniversarioAgenda[];
  eventos: EventoAgenda[];
  atividades: AtividadeAgenda[];
  /** Visão da Diretoria sem filtro de pessoa: aí a bolinha de cor identifica de quem é. */
  mostrandoVariasAgendas: boolean;
  podeCancelarCompromisso: boolean;
  /** Id do compromisso cujo cancelamento está sendo desfeito agora. */
  revertendoId: string | null;
  onAbrirAniversario: (a: AniversarioAgenda) => void;
  onAbrirEvento: (eventoId: string) => void;
  onAbrirCorretor: (corretorId: string) => void;
  onCancelar: (a: AtividadeAgenda) => void;
  onReverter: (a: AtividadeAgenda) => void;
  onClose: () => void;
}

const ROTULO_ANIVERSARIO: Record<AniversarioAgenda['tipo'], string> = {
  corretor: 'Corretor',
  cliente: 'Cliente Final',
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">{titulo}</h4>
      <ul className="space-y-1.5">{children}</ul>
    </section>
  );
}

export function DiaAgendaModal({
  dia, aniversarios, eventos, atividades, mostrandoVariasAgendas, podeCancelarCompromisso,
  revertendoId, onAbrirAniversario, onAbrirEvento, onAbrirCorretor, onCancelar, onReverter, onClose,
}: DiaAgendaModalProps) {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onClose]);

  /**
   * Ordenado por horário, o que a grade não faz.
   *
   * Na célula a ordem vem de como o mês foi lido e não incomoda, porque são três linhas. Numa
   * lista de trinta, a pergunta é "o que eu tenho de manhã" — e uma lista fora de ordem obriga
   * a ler as trinta para responder. Quem está cancelado desce para o fim: já não é compromisso
   * a cumprir, e no meio da lista só atrapalha a leitura do que ainda vale.
   */
  const emOrdem = [...atividades].sort((a, b) => {
    const cancA = a.canceladoEm ? 1 : 0;
    const cancB = b.canceladoEm ? 1 : 0;
    if (cancA !== cancB) return cancA - cancB;
    return new Date(a.data).getTime() - new Date(b.data).getTime();
  });

  const total = aniversarios.length + eventos.length + atividades.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(17,24,39,0.5)' }}
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl w-full max-w-xl shadow-xl overflow-hidden flex flex-col"
        style={{ maxHeight: '85vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b" style={{ borderColor: '#f3f4f6' }}>
          <div className="min-w-0">
            <h3 className="font-questrial font-bold text-gray-800 capitalize">
              {format(dia, "EEEE, d 'de' MMMM", { locale: ptBR })}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {total} {total === 1 ? 'registro no dia' : 'registros no dia'}
            </p>
          </div>
          <button
            onClick={onClose}
            title="Fechar"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors flex-shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {aniversarios.length > 0 && (
            <Secao titulo={`Aniversários (${aniversarios.length})`}>
              {aniversarios.map((a) => (
                <li key={`${a.tipo}-${a.id}`}>
                  <button
                    onClick={() => onAbrirAniversario(a)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-colors hover:brightness-95"
                    style={a.saudacao
                      ? { backgroundColor: '#f0fdf4', color: '#166534' }
                      : a.tipo === 'cliente'
                        ? { backgroundColor: '#fdf2f8', color: '#be185d' }
                        : { backgroundColor: '#fff7ed', color: '#c2410c' }}
                  >
                    {a.saudacao ? <Check size={14} className="flex-shrink-0" /> : <Cake size={14} className="flex-shrink-0" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{a.nome}</span>
                      <span className="block text-[11px] opacity-80">
                        {ROTULO_ANIVERSARIO[a.tipo]} · {a.idade} anos
                        {a.vinculo ? ` · ${a.vinculo}` : ''}
                        {a.saudacao ? ' · parabéns enviado' : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </Secao>
          )}

          {eventos.length > 0 && (
            <Secao titulo={`Eventos (${eventos.length})`}>
              {eventos.map((ev) => (
                <li key={ev.id}>
                  <button
                    onClick={() => onAbrirEvento(ev.id)}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-colors hover:brightness-95"
                    style={{ backgroundColor: '#ede9fe', color: '#6d28d9' }}
                  >
                    <CalendarPlus size={14} className="flex-shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{ev.titulo}</span>
                      <span className="block text-[11px] opacity-80">
                        {formatPeriodoAtividade(ev.dataInicio, ev.dataFim)}
                        {ev.local ? ` · ${ev.local}` : ''}
                        {ev.totalCorretores > 0 ? ` · ${ev.totalCorretores} corretor(es) captados` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </Secao>
          )}

          {emOrdem.length > 0 && (
            <Secao titulo={`Compromissos (${emOrdem.length})`}>
              {emOrdem.map((at) => {
                const config = TIPO_INTERACAO_CONFIG[at.tipo];
                const cancelado = Boolean(at.canceladoEm);
                const quando = formatPeriodoAtividade(at.data, at.dataFim) ?? format(new Date(at.data), 'HH:mm');
                const ofereceCancelar = podeCancelarCompromisso && PODE_CANCELAR.has(at.tipo);
                const revertendo = revertendoId === at.id;
                return (
                  <li
                    key={at.id}
                    className="flex items-center rounded-lg transition-colors hover:brightness-95"
                    style={cancelado
                      ? { backgroundColor: '#f3f4f6', color: '#9ca3af' }
                      : { backgroundColor: '#dbeafe', color: '#1d4ed8' }}
                  >
                    <button
                      onClick={() => onAbrirCorretor(at.corretorId)}
                      className="flex items-center gap-2 px-3 py-2 text-left flex-1 min-w-0"
                    >
                      {mostrandoVariasAgendas && at.responsavelNome && (
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: cancelado ? '#9ca3af' : at.responsavelCor || '#1d4ed8' }}
                        />
                      )}
                      <span className="flex-shrink-0" style={cancelado ? { opacity: 0.5 } : undefined}>{config.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span
                          className="block text-sm font-semibold"
                          style={cancelado ? { textDecoration: 'line-through' } : undefined}
                        >
                          {at.corretorNome}
                        </span>
                        <span className="block text-[11px] opacity-80">
                          {quando} · {config.label}
                          {at.responsavelNome ? ` · agenda de ${at.responsavelNome}` : ''}
                        </span>
                        {/* O resumo só aparece aqui. Na célula não cabe, e é ele que diz o que
                            o compromisso era de fato — sem ele a lista vira trinta nomes. */}
                        {!cancelado && at.resumo && (
                          <span className="block text-[11px] mt-0.5 opacity-70 break-words">{at.resumo}</span>
                        )}
                        {cancelado && (
                          <span className="block text-[11px] mt-0.5 opacity-80">
                            Cancelado — motivo: {at.motivoCancelamento || 'não informado'}
                          </span>
                        )}
                      </span>
                    </button>
                    {ofereceCancelar && (
                      <button
                        onClick={() => (cancelado ? onReverter(at) : onCancelar(at))}
                        disabled={revertendo}
                        title={cancelado ? 'Reativar este treinamento' : 'Treinamento cancelado? Registre o motivo'}
                        className="px-3 py-2 flex-shrink-0 hover:opacity-70 disabled:opacity-40"
                        style={{ color: cancelado ? '#059669' : '#b91c1c' }}
                      >
                        {cancelado ? <RotateCcw size={14} /> : <CalendarX size={14} />}
                      </button>
                    )}
                  </li>
                );
              })}
            </Secao>
          )}

          {total === 0 && (
            <p className="text-sm text-gray-400 text-center py-6">Nada marcado neste dia.</p>
          )}
        </div>
      </div>
    </div>
  );
}
