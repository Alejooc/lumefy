export function attributeChoices(keys: string[], saved?: string[]): Record<string, boolean> {
  const normalize = (value: string) => value.trim().toLowerCase();
  const selected = new Set((saved ?? keys).map(normalize));
  return Object.fromEntries(keys.map(key => [key, selected.has(normalize(key))]));
}
