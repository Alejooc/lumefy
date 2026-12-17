import { describe, expect, it } from 'vitest';
import { appendDocumentHistory, snapshotDocument } from './theme-document-history';

describe('theme document history', () => {
  it('copies nested values and bounds the undo history', () => {
    const document = { sections: [{ title: 'Original' }] };
    const copy = snapshotDocument(document);
    document.sections[0].title = 'Cambio';
    expect(copy).toEqual({ sections: [{ title: 'Original' }] });
    const stack: Record<string, unknown>[] = [];
    appendDocumentHistory(stack, JSON.stringify(copy), 1);
    appendDocumentHistory(stack, JSON.stringify(document), 1);
    expect(stack).toEqual([document]);
  });
});
