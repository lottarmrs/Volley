import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw, LogOut, Shield, Calendar, CheckCircle, AlertCircle } from 'lucide-react';
import { buildCloudHealthViewModel } from '../../application/cloudHealthViewModel';
import type { ScreenContract } from '@app/screens/screenContract';
import type { AccountSyncViewModel } from '@app/screens/accountSyncView/accountSyncViewModel';
import type { AccountSyncViewIntent } from '@app/screens/accountSyncView/accountSyncViewIntents';
import { SyncConflictSection } from './SyncConflictSection';

export function AccountSyncView({
  contract,
}: {
  contract: ScreenContract<AccountSyncViewModel, AccountSyncViewIntent>;
}) {
  const { model, dispatch } = contract;
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const handleAction = async (name: string, fn: () => Promise<void>) => {
    setError(null);
    setSuccess(null);
    setActionLoading(true);
    try {
      await fn();
      setSuccess(`Operação "${name}" concluída com sucesso!`);
    } catch (err: any) {
      console.error(err);
      setError(err.message || `Erro ao realizar a operação: ${name}`);
    } finally {
      setActionLoading(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!actionLoading && !model.refreshing && model.isOnline) {
          void handleAction('Atualizar dados da nuvem', () => dispatch({ kind: 'refresh' }));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actionLoading, model.refreshing, model.isOnline, dispatch]);

  const cloudHealth = buildCloudHealthViewModel({
    isSupabaseConfigured: model.isSupabaseConfigured,
    hasUser: !!model.user,
    isOnline: model.isOnline,
  });
  const cloudHealthTone =
    cloudHealth.level === 'operational'
      ? 'border-success/25 bg-success/10 text-success'
      : cloudHealth.level === 'attention'
        ? 'border-warning/25 bg-warning/10 text-warning'
        : 'border-error/25 bg-error/10 text-error';

  if (!model.isSupabaseConfigured) {
    return (
      <div className="card card-border border-warning/20 bg-warning/5 max-w-xl mx-auto p-6 rounded-2xl">
        <div className="card-body gap-4 text-center items-center">
          <AlertCircle className="w-12 h-12 text-warning animate-pulse" />
          <h2 className="card-title text-warning uppercase font-black tracking-wider">
            Nuvem Não Configurada
          </h2>
          <p className="text-xs text-base-content/70 max-w-md">
            As variáveis de ambiente do Supabase não foram encontradas no arquivo <code>.env</code>.
            O aplicativo está funcionando no modo <strong>100% local</strong>.
          </p>
          <p className="text-xs text-base-content/50 italic border-t border-base-300 pt-4 w-full">
            Para ativar o backup em nuvem, configure <code>VITE_SUPABASE_URL</code> e{' '}
            <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> no seu arquivo <code>.env</code>.
          </p>
        </div>
      </div>
    );
  }

  if (model.loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4">
        <span className="loading loading-spinner loading-lg text-primary"></span>
        <p className="text-xs font-bold uppercase tracking-wider text-base-content/60">
          Carregando Sessão...
        </p>
      </div>
    );
  }

  const roleLabel =
    model.profile?.role === 'master'
      ? 'Master (Dono do App)'
      : model.profile?.role === 'programmer'
        ? 'Programador / Suporte'
        : 'Usuário';

  return (
    <div className="max-w-2xl mx-auto space-y-6 pb-20 px-4 sm:px-0">
      <div className="card card-border bg-base-200 shadow-xl rounded-2xl overflow-hidden">
        <div className="card-body gap-5 p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-base-300/80 pb-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-primary font-black uppercase text-base shrink-0 shadow-inner">
                {model.profile?.name?.slice(0, 2).toUpperCase() || 'AD'}
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-black text-lg text-base-content uppercase tracking-tight">
                    {model.profile?.name || model.user.email.split('@')[0]}
                  </h3>
                  <span className="badge badge-accent badge-soft uppercase text-[10px] font-extrabold tracking-wider flex items-center gap-1 py-2 px-2.5">
                    <Shield className="w-3 h-3" />
                    {roleLabel}
                  </span>
                </div>
                <p className="text-xs text-base-content/60 font-mono break-all">
                  {model.user.email}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap pt-2 md:pt-0 border-t md:border-t-0 border-base-300/50">
              {model.googleEnabled && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm min-h-[44px] text-[11px] font-bold"
                  onClick={() =>
                    handleAction('Vincular Google', () => dispatch({ kind: 'linkGoogleIdentity' }))
                  }
                  disabled={actionLoading}
                >
                  Vincular Google
                </button>
              )}
              <Link
                to="/recuperar-senha"
                className="btn btn-outline btn-sm min-h-[44px] text-[11px] font-bold"
              >
                Alterar senha
              </Link>
              <Link
                to="/configurar-mfa"
                className="btn btn-outline btn-sm min-h-[44px] text-[11px] font-bold"
              >
                Autenticação em Duas Etapas (MFA)
              </Link>
              <button
                type="button"
                onClick={() => handleAction('Sair da Conta', () => dispatch({ kind: 'signOut' }))}
                disabled={actionLoading}
                className="btn btn-ghost btn-square btn-sm min-h-[44px] min-w-[44px] text-error"
                aria-label="Sair da Conta"
                title="Sair da Conta"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className={`border rounded-xl p-4 transition-all ${cloudHealthTone}`}>
            <div className="flex items-start gap-3">
              {cloudHealth.level === 'operational' ? (
                <CheckCircle className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 animate-pulse" />
              )}
              <div className="space-y-1">
                <p className="text-[10px] font-black uppercase tracking-widest opacity-70">
                  Status da Nuvem
                </p>
                <p className="text-sm font-black uppercase tracking-tight">{cloudHealth.title}</p>
                <p className="text-xs font-medium opacity-90">{cloudHealth.detail}</p>
                {model.lastRefreshedAt && (
                  <p className="text-[11px] font-mono opacity-80 flex items-center gap-1.5 pt-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Última atualização: {new Date(model.lastRefreshedAt).toLocaleString('pt-BR')}
                  </p>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="alert alert-error alert-soft text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="alert alert-success alert-soft text-xs flex items-start gap-2">
              <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          <div className="space-y-4 pt-2">
            <button
              type="button"
              onClick={() =>
                handleAction('Atualizar dados da nuvem', () => dispatch({ kind: 'refresh' }))
              }
              disabled={actionLoading || model.refreshing || !model.isOnline}
              className="btn btn-primary btn-block justify-center gap-3 p-4 h-auto min-h-[44px] uppercase text-xs tracking-wider font-extrabold shadow-md hover:shadow-lg transition-all"
            >
              {actionLoading || model.refreshing ? (
                <>
                  <span className="loading loading-spinner loading-xs"></span> Atualizando...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" />
                  <span>Atualizar dados da nuvem</span>
                  <kbd className="kbd kbd-xs bg-primary-content/20 text-primary-content border-none font-mono hidden sm:inline-flex ml-1">
                    Ctrl+S
                  </kbd>
                </>
              )}
            </button>

            <SyncConflictSection
              conflicts={model.syncConflicts ?? []}
              onKeepMine={(sessionId) => {
                void dispatch({ kind: 'keepMineConflict', sessionId });
              }}
              onKeepTheirs={(sessionId) => {
                void dispatch({ kind: 'keepTheirsConflict', sessionId });
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
