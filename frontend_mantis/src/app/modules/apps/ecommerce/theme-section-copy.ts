/** Theme documents contain JSON data. Copy nested settings and blocks independently. */
export function duplicateThemeSection<T extends { id: string }>(section: T, id: string): T {
  return { ...JSON.parse(JSON.stringify(section)) as T, id };
}

export function moveThemeItem<T>(items: T[], index: number, direction: -1 | 1): T[] | null {
  const targetIndex = index + direction;
  if (index < 0 || index >= items.length || targetIndex < 0 || targetIndex >= items.length) return null;
  const moved = [...items];
  const [item] = moved.splice(index, 1);
  moved.splice(targetIndex, 0, item);
  return moved;
}
