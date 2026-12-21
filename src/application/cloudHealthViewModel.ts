export type CloudHealthLevel = 'operational' | 'attention' | 'offline';

export interface CloudHealthInput {
  isSupabaseConfigured: boolean;
  hasUser: boolean;
  isOnline: boolean;
}

export interface CloudHealthViewModel {
  level: CloudHealthLevel;
  title: string;
  detail: string;
}

export function buildCloudHealthViewModel(input: CloudHealthInput): CloudHealthViewModel {
  if (!input.isSupabaseConfigured) {
    return {
      level: 'offline',
      title: 'Nuvem indisponível',
      detail: 'Supabase não configurado',
    };
  }

  if (!input.hasUser) {
    return {
      level: 'attention',
      title: 'Login necessário',
      detail: 'Entre na conta para acessar seus dados na nuvem',
    };
  }

  if (!input.isOnline) {
    return {
      level: 'offline',
      title: 'Sem conexão',
      detail: 'Sem conexão · alterações exigem internet',
    };
  }

  return {
    level: 'operational',
    title: 'Nuvem em Tempo Real',
    detail: 'Conectado · dados sincronizados automaticamente',
  };
}
