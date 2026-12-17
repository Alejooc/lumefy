import { describe, expect, it } from 'vitest';
import { attributeChoices } from './attribute-selection';

describe('attribute choices', () => {
  it('retains deselections across samples and leaves newly detected keys unchecked', () => {
    expect(attributeChoices(['medida', 'Color', 'Nuevo'], ['Medida']))
      .toEqual({ medida: true, Color: false, Nuevo: false });
    expect(attributeChoices(['SKU'])).toEqual({ SKU: true });
  });
});
