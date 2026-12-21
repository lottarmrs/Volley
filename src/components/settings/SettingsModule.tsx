import { UserCheck } from 'lucide-react';

interface SettingsModuleProps {
  onRestoreDemoPlayers: () => void;
}

export function SettingsModule({ onRestoreDemoPlayers }: SettingsModuleProps) {
  return (
    <div className="space-y-6">
      <div className="card card-border border-border bg-surface-strong/40 p-6 rounded-2xl">
        <h3 className="text-base font-bold uppercase text-base-content tracking-wider mb-4">
          Dados de Exemplo
        </h3>
        <p className="text-xs text-text-muted leading-relaxed mb-6">
          Carregue o elenco original de atletas de exemplo. Esta ação é aditiva e preserva seus
          dados atuais. (A redefinição completa do banco foi removida do aplicativo — use o painel
          do Supabase, se necessário.)
        </p>

        <div className="flex flex-col sm:flex-row gap-4">
          <button
            onClick={() => {
              if (
                window.confirm(
                  'Deseja carregar a lista de atletas de exemplo? Isto preservará seus dados atuais, mas adicionará novos atletas se não existirem.',
                )
              ) {
                onRestoreDemoPlayers();
                window.alert('Atletas de exemplo restaurados!');
              }
            }}
            className="btn btn-secondary rounded-full uppercase tracking-wider text-xs"
          >
            <UserCheck className="w-4 h-4" /> Restaurar Atletas de Exemplo
          </button>
        </div>
      </div>
    </div>
  );
}
