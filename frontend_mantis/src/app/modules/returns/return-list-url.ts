/** Only allow navigation back to the local returns list. */
export function returnListUrl(value: string | null | undefined): string {
  if (!value) return '/returns';
  try {
    const url = new URL(value, 'http://local');
    if (url.origin !== 'http://local' || url.pathname !== '/returns') return '/returns';
    return url.pathname + url.search;
  } catch {
    return '/returns';
  }
}
