import { useState } from 'react';
import { BarChart3, Map } from 'lucide-react';
import { useViewReady } from '../navLoading';
import { PerfilDaBaseTab } from './PerfilDaBaseTab';
import { MapaImobiliariasTab } from './MapaImobiliariasTab';

/**
 * Inteligência de base — Diretoria e Gerente de Estratégias.
 *
 * Duas perguntas, duas abas: "como é a base que já temos" e "onde estão os parceiros que ainda
 * não temos". Quem esconde o menu é `canAccessView`; quem de fato barra é o
 * `requireRole('DIRETORA', 'GE')` no servidor. As duas camadas precisam existir — só a tela
 * seria um cadeado desenhado.
 *
 * O mapa só é montado quando a aba dele abre. O Leaflet cria o próprio DOM e escuta eventos de
 * rolagem e zoom; mantê-lo vivo atrás de outra aba custa trabalho por nada.
 */

type Aba = 'base' | 'mapa';

const ABAS: { id: Aba; icone: React.ElementType; titulo: string; descricao: string }[] = [
  { id: 'base', icone: BarChart3, titulo: 'Perfil da base', descricao: 'Quem são e de onde vêm os clientes' },
  { id: 'mapa', icone: Map, titulo: 'Mapa de imobiliárias', descricao: 'Prospecção de parceiros por região' },
];

export function InteligenciaView() {
  const [aba, setAba] = useState<Aba>('base');

  // A aba de base tem o próprio carregador; o aviso de navegação some assim que a casca
  // aparece, para não haver dois indicadores de carregamento na tela ao mesmo tempo.
  useViewReady(true);

  return (
    <div className="h-full flex flex-col min-h-0" style={{ backgroundColor: '#e6e3de' }}>
      <header className="px-5 pt-5 pb-0 flex-shrink-0">
        <h1 className="text-2xl font-bold text-gray-900">Inteligência de base</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Leitura de gestão sobre a base de clientes e o mapa de parceiros.
        </p>

        <nav className="flex gap-1 mt-4 border-b border-gray-300">
          {ABAS.map(({ id, icone: Icone, titulo, descricao }) => {
            const ativa = aba === id;
            return (
              <button
                key={id}
                onClick={() => setAba(id)}
                title={descricao}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors"
                style={{
                  borderColor: ativa ? '#d55006' : 'transparent',
                  color: ativa ? '#d55006' : '#6b7280',
                }}
              >
                <Icone size={15} />
                {titulo}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="flex-1 min-h-0">
        {aba === 'base' ? <PerfilDaBaseTab /> : <MapaImobiliariasTab />}
      </div>
    </div>
  );
}
