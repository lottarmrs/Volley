import { useEffect } from 'react';
import { rememberReturnTo, withReturnTo } from '@app/authReturnTo';
import { Link } from 'react-router';
import { Cloud, Lock } from 'lucide-react';
import { describeAccountOnlyArea } from '@app/guestAccess';

interface AccountRequiredViewProps {
  pathname: string;
}

export function AccountRequiredView({ pathname }: AccountRequiredViewProps) {
  const area = describeAccountOnlyArea(pathname);

  // O `state` do react-router nao sobrevive ao recarregamento, e a confirmacao
  // por e-mail sempre recarrega. Entao o destino vai na URL e no armazenamento.
  useEffect(() => {
    rememberReturnTo(pathname);
  }, [pathname]);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-8 py-10">
      <div className="space-y-4">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
          <Lock className="h-5 w-5" />
        </span>
        <h2 className="text-2xl font-black uppercase tracking-tight text-white sm:text-3xl">
          {area.title}
        </h2>
        <p className="text-sm leading-relaxed text-base-content/70">{area.reason}</p>
      </div>

      <div className="flex gap-3 rounded-2xl border border-base-300 bg-base-200 p-4 shadow-card">
        <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-success" />
        <p className="text-xs leading-relaxed text-base-content/70">
          Todos os dados do grupo — elenco, peladas e histórico — ficam salvos na sua conta e
          sincronizados entre aparelhos.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to={withReturnTo('/cadastro', pathname)}
          className="btn btn-primary min-h-[48px] flex-1 gap-2 px-6 font-black uppercase tracking-wider"
        >
          Criar conta grátis
        </Link>
        <Link
          to={withReturnTo('/entrar', pathname)}
          className="btn btn-outline min-h-[48px] flex-1 px-6 font-bold uppercase tracking-wider"
        >
          Já tenho conta
        </Link>
      </div>
    </div>
  );
}
