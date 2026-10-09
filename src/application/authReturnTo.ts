export const RETURN_TO_PARAM = 'proxima';
const CHAVE = 'volley:auth:proxima';
const PADRAO = '/painel';

export interface ReturnToStorage {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

function storagePadrao(): ReturnToStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function isSafeReturnTo(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return false;
  try {
    const decoded = decodeURIComponent(value);
    if (
      Array.from(value + decoded).some(
        (char) => char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      ) ||
      decoded.startsWith('//')
    )
      return false;
    return new URL(value, 'https://panelinha.test').origin === 'https://panelinha.test';
  } catch {
    return false;
  }
}

export function locationReturnPath(location: {
  pathname: string;
  search?: string;
  hash?: string;
}): string {
  const path = `${location.pathname}${location.search ?? ''}${location.hash ?? ''}`;
  return isSafeReturnTo(path) ? path : PADRAO;
}

export function withReturnTo(route: string, destination: string | null | undefined): string {
  if (!isSafeReturnTo(destination) || destination === PADRAO) return route;
  const url = new URL(route, 'https://panelinha.test');
  url.searchParams.set(RETURN_TO_PARAM, destination);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function rememberReturnTo(
  destination: string | null | undefined,
  storage: ReturnToStorage | null = storagePadrao(),
): void {
  if (!storage || !isSafeReturnTo(destination) || destination === PADRAO) return;
  try {
    storage.setItem(CHAVE, destination);
  } catch {
    return;
  }
}

export function peekReturnTo(storage: ReturnToStorage | null = storagePadrao()): string | null {
  try {
    const saved = storage?.getItem(CHAVE);
    return isSafeReturnTo(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function clearReturnTo(storage: ReturnToStorage | null = storagePadrao()): void {
  try {
    storage?.removeItem(CHAVE);
  } catch {
    return;
  }
}

export function readReturnTo(storage: ReturnToStorage | null = storagePadrao()): string | null {
  const destination = peekReturnTo(storage);
  clearReturnTo(storage);
  return destination;
}

export function resolveReturnTo(input: {
  search: string;
  locationState: unknown;
  storage?: ReturnToStorage | null;
  consume?: boolean;
  fallback?: string;
}): string {
  const storage = input.storage === undefined ? storagePadrao() : input.storage;
  const fromUrl = new URLSearchParams(input.search).get(RETURN_TO_PARAM);
  const from = (
    input.locationState as { from?: { pathname?: string; search?: string; hash?: string } } | null
  )?.from;
  const fromState = from?.pathname
    ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
    : null;
  const destination = isSafeReturnTo(fromUrl)
    ? fromUrl
    : isSafeReturnTo(fromState)
      ? fromState
      : peekReturnTo(storage);
  if (input.consume !== false) clearReturnTo(storage);
  return destination ?? input.fallback ?? PADRAO;
}
