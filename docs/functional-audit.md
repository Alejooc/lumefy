# Auditoría funcional por módulo

Inventario estático derivado de route-inventory.csv. Las decisiones orientan la revisión y requieren evidencia de recorrido. Los nombres de pruebas son candidatos por coincidencia de nombre; no acreditan cobertura completa.

| Módulo | Rutas | Decisión | Actor o permiso observado | Tareas API | Pruebas candidatas |
|---|---:|---|---|---|---|
| accounting | 5 | Mejorar | manage_company | accounts, create_account, create_journal (+2) | test_manufacturing_accounting_schemas.py |
| admin | 11 | Completar | manage_saas | create_company, create_company_billing_record, read_admin_stats (+8) | test_admin_stats.py |
| admin_users | 4 | Mejorar | Revisar | end_impersonation, impersonate_company, impersonate_user (+1) | Revisar |
| apps | 19 | Reorganizar | manage_company | admin_create_app, admin_list_catalog, admin_update_app (+16) | test_app_scopes.py |
| audit | 1 | Mejorar | view_reports | read_audit_logs | test_audit_context.py |
| branches | 4 | Mejorar | manage_settings | create_branch, delete_branch, read_branches (+1) | Revisar |
| brands | 4 | Conservar | manage_inventory, view_products | create_brand, delete_brand, list_brands (+1) | test_storefront_branding.py |
| categories | 5 | Mejorar | manage_inventory, view_products | create_category, delete_category, read_categories (+2) | Revisar |
| clients | 13 | Mejorar | manage_clients | create_client, create_client_activity, delete_client (+10) | test_client_validations.py |
| companies | 4 | Reorganizar | manage_company | read_current_company, read_current_company_billing, read_current_company_plan_usage (+1) | Revisar |
| dashboard | 3 | Completar | manage_company, view_dashboard | get_dashboard_health, get_dashboard_stats, get_merchant_onboarding | test_dashboard_filters.py |
| integrations | 20 | Refactorizar | manage_company | confirm_mapping, create_source, disable_source (+17) | test_integration_catalog_identities.py, test_integration_catalog_product.py, test_integration_catalog_product_link.py (+31) |
| inventory | 12 | Mejorar | manage_inventory, view_inventory | cancel_inventory_transfer, create_inventory_transfer, create_movement (+9) | test_integration_embedded_inventory.py, test_integration_inventory_embedded_sync.py, test_integration_inventory_location.py (+7) |
| inventory_locations | 2 | Mejorar | manage_inventory, view_inventory | create_location, list_locations | test_integration_inventory_location.py |
| invoices | 6 | Completar | Revisar | cancel_draft_invoice, create_invoice_from_source, get_invoice (+3) | test_invoice_account_postgres.py, test_invoice_http_auth_postgres.py, test_invoice_ordering_postgres.py (+2) |
| login | 10 | Conservar | Revisar | disable_mfa, enable_mfa, login_access_token (+7) | Revisar |
| logistics | 13 | Mejorar | manage_sales, view_sales | complete_fulfillment_task, create_package, create_package_type (+10) | Revisar |
| manufacturing | 7 | Completar | manage_inventory | cancel_order, complete_order, confirm_order (+4) | test_manufacturing_accounting_schemas.py, test_manufacturing_postgres.py |
| notification_admin | 4 | Reorganizar | Revisar | create_template, read_templates, send_manual_notification (+1) | Revisar |
| notifications | 4 | Conservar | Revisar | mark_all_notifications_read, mark_notification_read, read_notifications (+1) | Revisar |
| opportunities | 3 | Mejorar | manage_clients | create_opportunity, read_opportunities, update_opportunity | Revisar |
| plans | 4 | Conservar | manage_saas | create_plan, read_all_plans, read_plans (+1) | test_plan_limits.py, test_plan_quota_postgres.py, test_plan_usage.py |
| pos | 10 | Mejorar | Revisar | close_pos_session, get_current_pos_session, get_pos_config (+7) | test_commercial_http_postgres.py, test_integration_endpoints.py, test_integration_price_import.py (+29) |
| pricelists | 14 | Mejorar | manage_inventory | add_pricelist_item, apply_global_adjustment, create_pricelist (+11) | test_pricelist_import_numbers.py |
| procurement | 5 | Mejorar | manage_inventory | accept_supplier_quote, create_purchase_request, create_supplier_quote (+2) | test_procurement_schemas.py |
| products | 19 | Mejorar | manage_inventory, manage_storefront_content, view_products | add_variant, bulk_complete_image_urls, bulk_delete_all_products (+16) | test_integration_catalog_product.py, test_integration_catalog_product_link.py, test_integration_catalog_product_values.py (+10) |
| purchases | 9 | Mejorar | manage_inventory, view_inventory | create_purchase, delete_purchase, download_pdf (+6) | test_purchase_receipts.py, test_purchase_tracking_identity.py, test_purchase_workflow.py (+1) |
| reports | 8 | Mejorar | view_reports | get_daily_close_summary, get_financial_summary, get_inventory_turnover (+5) | Revisar |
| returns | 6 | Mejorar | manage_sales, view_sales | approve_return, create_return, get_return (+3) | test_returns_integrity.py, test_returns_postgres.py |
| roles | 5 | Reorganizar | Revisar | create_role, delete_role, read_role (+2) | test_role_api_matrix.py |
| sales | 10 | Mejorar | create_sales, manage_sales, view_sales | complete_sale, confirm_delivery, create_sale (+7) | test_sale_lifecycle_policy.py |
| search | 1 | Mejorar | Revisar | global_search | Revisar |
| stock_take | 6 | Completar | manage_inventory, view_inventory | apply_stock_take, cancel_stock_take, create_stock_take (+3) | Revisar |
| storefront | 88 | Refactorizar | manage_sales, manage_storefront, manage_storefront_content, manage_storefront_payments (+1) | add_product_to_collection, apply_collection_rules, authorize_storefront_certificate (+85) | test_storefront_branding.py, test_storefront_catalog_context.py, test_storefront_catalog_facets.py (+27) |
| storefront_coupons | 4 | Mejorar | manage_storefront_promotions, view_storefront | create_coupon, disable_coupon, list_coupons (+1) | test_storefront_coupons.py |
| storefront_promotions | 5 | Mejorar | manage_storefront_promotions, view_storefront | create_promotion, disable_promotion, duplicate_promotion (+2) | test_storefront_promotions.py |
| suppliers | 7 | Mejorar | manage_inventory, view_products | create_supplier, delete_supplier, get_supplier_statement (+4) | test_supplier_account_postgres.py |
| system | 8 | Conservar | Revisar | get_broadcast_message, get_database_stats, get_landing_config (+5) | Revisar |
| units_of_measure | 4 | Conservar | manage_inventory, view_products | create_unit, delete_unit, list_units (+1) | Revisar |
| upload | 2 | Mejorar | manage_company, manage_inventory | upload_file, upload_storefront_logo | test_upload_validation.py |
| users | 7 | Reorganizar | manage_users | create_user, delete_user, read_user (+4) | Revisar |
| warehouses | 3 | Mejorar | manage_inventory, view_inventory | create_warehouse, list_warehouses, update_warehouse | test_pos_warehouse.py |

## Evidencia de recorridos locales

Cada fila identifica un caso probado. Las pruebas PostgreSQL usan bases desechables. Los pendientes delimitan el alcance de la evidencia.

| Módulo | Caso comprobado | Prueba | Pendiente |
|---|---|---|---|
| accounting | Asientos balanceados y aislamiento de cuentas | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Conciliación contable completa |
| admin | Alta de empresa y renovación concurrente | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Soporte y aceptación en staging |
| admin_users | Sesión delegada y revocación | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Revisión operativa en staging |
| apps | Instalación de tienda y publicación por empresa | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Resto de aplicaciones y proveedores en staging |
| audit | Filtro de auditoría aislado por empresa | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Revisión completa de eventos |
| branches | Consulta de sucursales tras registro | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Edición y eliminación en staging |
| brands | Alta y aislamiento del catálogo | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Resto de operaciones en staging |
| categories | Alta y aislamiento del catálogo | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Resto de operaciones en staging |
| clients | Alta y rechazo de lista de precios ajena | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Resto de acciones y exportación |
| companies | Consulta de empresa autenticada | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Cambios de perfil en staging |
| dashboard | Progreso de activación desde datos | [Prueba](../backend/tests/test_merchant_onboarding_postgres.py) | Activación en staging |
| integrations | Firma, reintentos y transacción de webhook | [Prueba](../backend/tests/test_integration_webhook_postgres.py) | Proveedor real en sandbox |
| inventory | Traslados y aislamiento en PostgreSQL | [Prueba](../backend/tests/test_inventory_transfer_postgres.py) | Recorrido logístico en staging |
| inventory_locations | Alta concurrente y aislamiento de ubicaciones | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Recorrido físico en staging |
| invoices | Visibilidad por empresa y permiso | [Prueba](../backend/tests/test_invoice_visibility_postgres.py) | Recorrido contable completo |
| login | Sesiones y acceso entre empresas | [Prueba](../backend/tests/test_invoice_http_auth_postgres.py) | MFA y correo en staging |
| logistics | Picking, empaque, despacho y entrega | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Validación con roles operativos |
| manufacturing | Orden y consumo de componentes | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Múltiples ubicaciones y variantes |
| notification_admin | Plantillas restringidas a plataforma | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Envío con correo de prueba |
| notifications | Lectura y marcado por propietario | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Entrega externa en staging |
| opportunities | Alta, cierre y rechazo de cliente ajeno | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Recorrido completo con usuarios por rol |
| plans | Consulta pública y rechazo de administración de empresa | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Gestión de planes en staging |
| pos | Cobro concurrente y cierre de caja | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Caja y dispositivos en staging |
| pricelists | Alta y aislamiento de listas de precios | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Reglas de origen en staging |
| procurement | Aceptación concurrente y cotización vencida | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Recorrido con proveedores en staging |
| products | Alta desde registro hasta primera venta | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Catálogo y publicación en staging |
| purchases | Recepción parcial idempotente por variante | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Proveedor y operación en staging |
| reports | Resumen sin cotizaciones ni ventas ajenas | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Validación de todos los informes en staging |
| returns | Creación y aprobación concurrentes | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Reembolso con proveedor sandbox |
| roles | Permisos y aislamiento de roles | [Prueba](../backend/tests/test_invoice_http_auth_postgres.py) | Matriz completa de acciones por rol |
| sales | Cotización, venta y cierre | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Circuito comercial en staging |
| search | Búsqueda por permiso y empresa | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Validación de enlaces en todos los roles |
| stock_take | Conteo por bodega y aplicación concurrente | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Conteos históricos sin bodega |
| storefront | Reserva de inventario en PostgreSQL | [Prueba](../backend/tests/test_storefront_reservation_postgres.py) | Dominio, proveedor y compra en staging |
| storefront_coupons | Alta de cupón y rechazo entre empresas | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Aplicación con catálogo representativo |
| storefront_promotions | Alta y consulta de promoción | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Aplicación con catálogo representativo |
| suppliers | Alta y rechazo de proveedor ajeno en compras | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Pagos y estado de cuenta en staging |
| system | Acceso de empresa a salud global denegado | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Operación de plataforma en staging |
| units_of_measure | Alta y aislamiento del catálogo | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Resto de operaciones en staging |
| upload | Validación unitaria de contenido y tamaño de imagen | [Prueba](../backend/tests/test_upload_validation.py) | Carga integrada en staging |
| users | Acceso autenticado y aislamiento | [Prueba](../backend/tests/test_invoice_http_auth_postgres.py) | Alta y gestión completa por rol |
| warehouses | Bodega principal concurrente y aislamiento | [Prueba](../backend/tests/test_commercial_http_postgres.py) | Operación en staging |

Sin evidencia asignada
Todos los módulos tienen evidencia parcial asignada.

Los permisos personalizados, rutas heredadas, acciones de interfaz y dependencias dinámicas requieren revisión manual. No se autoriza retirar módulos a partir de este inventario.
