export function snapshotDocument(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

export function appendDocumentHistory(stack: Record<string, unknown>[], serialized: string, limit: number): void {
  stack.push(JSON.parse(serialized) as Record<string, unknown>);
  if (stack.length > limit) stack.shift();
}
