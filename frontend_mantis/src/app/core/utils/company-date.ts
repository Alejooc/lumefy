/** Format an API instant using the tenant's configured IANA time zone. */
export function formatCompanyDate(value: string | Date | null | undefined, timeZone = 'America/Bogota'): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit'
  };
  try {
    return new Intl.DateTimeFormat('es-CO', { ...options, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('es-CO', { ...options, timeZone: 'UTC' }).format(date);
  }
}
