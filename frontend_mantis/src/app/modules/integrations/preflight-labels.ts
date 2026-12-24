const PREFLIGHT_LABELS: Record<string, string> = {
  base_url: 'URL del proveedor',
  credentials: 'Credenciales',
  catalog_endpoint: 'Endpoint del catálogo',
  catalog_fetch_config: 'Descarga del catálogo',
  inventory_fetch_config: 'Descarga del inventario',
  webhook_config: 'Webhook',
  catalog_response: 'Respuesta del catálogo',
  catalog_mapping: 'Mapeo del catálogo',
  catalog_links: 'Vínculos del catálogo',
  catalog_identity_conflicts: 'Posibles conflictos de SKU',
  inventory_location: 'Ubicación del inventario',
  inventory_catalog_dependency: 'Catálogo requerido para el inventario',
  inventory_batch: 'Consulta de inventario por lotes',
  inventory_mapping: 'Mapeo del inventario',
  inventory_response: 'Respuesta del inventario',
  inventory_endpoint: 'Endpoint del inventario'
};

export function integrationPreflightLabel(code: string): string {
  return PREFLIGHT_LABELS[code] ?? 'Comprobación de integración';
}
