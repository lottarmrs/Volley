export const queryKeys = {
  comunidades: (userId: string) => ['comunidades', userId] as const,
  atletas: (userId: string) => ['atletas', userId] as const,
  regras: (userId: string) => ['regras', userId] as const,
  peladas: (userId: string) => ['peladas', userId] as const,
  ligas: (userId: string) => ['ligas', userId] as const,
  presenca: (userId: string) => ['presenca', userId] as const,
  whatsapp: (userId: string) => ['whatsapp', userId] as const,
  membros: (communityCloudId: string) => ['comunidade', communityCloudId, 'membros'] as const,
  conviteAtleta: (token: string, userId: string | null) =>
    ['convite-atleta', token, userId] as const,
  entrada: (targetKey: string, userId: string | null) => ['entrada', targetKey, userId] as const,
  numerosDaCarta: (communityCloudId: string) =>
    ['comunidade', communityCloudId, 'numeros-da-carta'] as const,
  noite: (userId: string) => ['noite', userId] as const,
};
