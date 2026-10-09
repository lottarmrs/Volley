import { createRoot } from 'react-dom/client';
import { ShareActions } from '../src/components/share/ShareActions';
import { ShareFallbackSheet } from '../src/ui/common/ShareFallbackSheet';
import '../src/index.css';

Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });

createRoot(document.getElementById('bancada')!).render(
  <main className="mx-auto max-w-md space-y-6 p-6">
    <h1 className="text-2xl font-bold">Compartilhar pelada</h1>
    <p>Abra o menu para conferir a mensagem completa e as alternativas.</p>
    <ShareActions
      title="Pelada da terça"
      text={
        'Bora jogar na Terça Forte!\nTerça, 20h • Arena Pro\nhttps://panelinha.test/comunidades/terca/sessoes/pelada/inscricao'
      }
    />
    <ShareFallbackSheet />
  </main>,
);
