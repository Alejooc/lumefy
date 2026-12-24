import { integrationPreflightLabel } from './preflight-labels';

describe('integrationPreflightLabel', () => {
  it('presents catalog readiness codes in Spanish', () => {
    expect(integrationPreflightLabel('catalog_fetch_config')).toBe('Descarga del catálogo');
  });

  it('presents inventory dependency warnings in Spanish', () => {
    expect(integrationPreflightLabel('inventory_catalog_dependency')).toBe('Catálogo requerido para el inventario');
  });

  it('identifies possible product identity conflicts across connections', () => {
    expect(integrationPreflightLabel('catalog_identity_conflicts')).toBe('Posibles conflictos de SKU');
  });

  it('uses a safe fallback for unknown codes', () => {
    expect(integrationPreflightLabel('future_internal_code')).toBe('Comprobación de integración');
  });
});
