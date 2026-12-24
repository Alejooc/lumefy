# ODD-13 — aceptación integrada en staging

**Estado al 23 de diciembre de 2026.** Referencia de código `94cd10c`. GitHub Environments solo muestra `production`. No se identificó URL de staging en la configuración local revisada. Confirmar el entorno aislado antes de ejecutar acciones con proveedores.

| Control | Evidencia disponible | Pendiente en staging |
|---|---|---|
| Panel, roles y operaciones | [17/17 en pruebas locales](auditoria-14-modulos-b8e3751.md) | Repetir con las dos empresas del entorno de ensayo y registrar la revisión desplegada |
| Última unidad entre tienda y POS | Prueba en `backend/tests/test_storefront_reservation_postgres.py` con PostgreSQL | Confirmar una sola compra desde dos sesiones simultáneas y conciliar reserva, cobro y saldo |
| Copia y recuperación | PASS local el 23 de diciembre con `pwsh -NoProfile -File scripts/verify_postgres_restore.ps1`. PostgreSQL 15 restauró los dos valores de control y Alembic volvió a `wx4y5z6a7b8c` | Probar reversión de aplicación y preservación del histórico de negocio en una copia aislada |
| Integraciones y entrega | La comprobación de disponibilidad HTTP tiene alcance limitado | Validar pasarela sandbox, correo de prueba, DNS/TLS, tareas en cola y sincronización de catálogo |

Este recorrido valida el comportamiento desplegado antes de publicar cambios de ODD. Debe ejecutarse en un ambiente aislado con datos sintéticos, nunca con compradores, pagos o inventario productivo.

## Prerrequisitos

- URL de staging del panel, API y storefront; commit y versión desplegados identificables.
- Dos empresas aisladas (A y B), con sucursal, bodega, tienda online y dominios de prueba distintos.
- Usuarios por rol: superusuario SaaS, administrador de empresa, gerente, ventas/POS, logística, inventario/compras y reportes.
- Acceso al proveedor de pago en sandbox, bandeja de correo de prueba, DNS de staging y logs/colas del despliegue.
- Catálogo pequeño con SKU/variantes conocidos, cantidades iniciales comprobadas y clientes ficticios.
- Snapshot de base de datos/configuración y procedimiento de rollback aprobados antes del ensayo.

Registrar cada paso como `PASS`, `FAIL` o `BLOCKED`, junto con hora, empresa/rol, versión, evidencia y referencia de correlación. No guardar secretos, números completos de tarjeta ni tokens de acceso en la evidencia.

## Matriz de acceso y aislamiento

| Actor y recorrido | Resultado esperado |
|---|---|
| VENTAS/POS abre ventas y crea una venta autorizada | Ve únicamente acciones permitidas; URL y API de alta de producto/configuración de tienda responden con denegación coherente |
| REPORTES abre dashboards e informes | Lectura permitida; mutaciones de venta, inventario y configuración son denegadas tanto en interfaz como API |
| INVENTARIO/COMPRAS recibe compra y consulta stock | Operaciones de inventario permitidas; no puede completar ventas/POS ni administrar pagos de tienda |
| LOGÍSTICA prepara y despacha pedido | Puede ejecutar las acciones de fulfillment previstas; no obtiene permisos generales de empresa ni de catálogo |
| Administrador de A solicita recurso de B por ID/URL/API | Respuesta sin revelar ni modificar datos de B; listas, contadores, exportaciones y filtros siguen aislados |
| Usuario de empresa intenta ruta SaaS/superusuario | Denegación; la plantilla ADMINISTRADOR no equivale a `manage_saas` |
| App Ecommerce está deshabilitada o fuera del plan | Menú, URL directa y API deniegan de forma consistente; no se filtran datos previos del canal |

Probar también URL directa, recarga de página, llamada API y navegación desde menú. Verificar permisos parciales en navegación y formularios.

## Recorrido comercial integrado

1. **Activación:** crear empresa de prueba, sucursal y bodega; cargar 10 productos y existencias; completar impuestos, URL temporal, políticas y pasarela sandbox. Debe poder retomarse tras cerrar sesión y mostrar bloqueos reales si falta un requisito.
2. **Tienda:** publicar producto disponible, abrir URL de la tienda, agregar al carrito y enviar checkout. Comprobar total, moneda, impuestos, destino de envío y canal de origen.
3. **Stock concurrente:** fijar una última unidad y disparar POS y checkout online en paralelo. Solo una venta consume la unidad; no debe haber existencia negativa ni dos cobros aceptados.
4. **Pago:** completar un pago sandbox; repetir webhook y solicitud de callback. El pedido/pago/reserva deben ser idempotentes. Rechazar/cancelar y dejar expirar un segundo pedido; verificar liberación de reserva y que evento tardío no se procese automáticamente como pago nuevo.
5. **Cotización de envío:** crear pedido de envío cotizado, ingresar flete con nota, verificar nuevo total/impuesto y correo en buzón de prueba. Abrir enlace firmado, iniciar el pago una vez y comprobar rechazo de token expirado, reutilizado con otro total o perteneciente a otra tienda/pedido. Confirmar que cotización abandonada expira y libera stock.
6. **POS y caja:** abrir sesión con saldo inicial, completar venta y ticket, registrar movimientos, intentar doble envío, procesar devolución bajo política aprobada y cerrar con diferencia conocida. Caja, pagos, ventas y movimientos deben cuadrar.
7. **Fulfillment:** tomar un pedido pagado, preparar líneas, empaquetar y despachar; cada transición queda en historial, reserva/stock se actualizan una sola vez y ventas sin permiso de logística no muestran mutaciones.
8. **Devolución y compra:** ejecutar devolución de prueba según política actual; validar recepción física separada de reembolso. Recibir parcialmente una compra y un traslado; comparar cantidades físicas, reservadas, disponibles y movimientos.
9. **Excepciones y SaaS:** provocar una sincronización fallida y posterior exitosa; debe dejar de alertar como pendiente sin borrar historial. Resolver una alerta tardía con nota; no alterar pago/stock. Aprobar y rechazar renovación manual; solo aprobación extiende vigencia una vez. Verificar consumo de límites y moneda.

## Responsive, teclado y errores

- Repetir las tareas críticas en viewport 360, 390, tablet y escritorio. No debe existir scroll horizontal involuntario ni acciones principales inaccesibles.
- Completar filtros, formularios, diálogos, checkout y acciones principales con teclado; validar foco visible, orden lógico, etiquetas y Escape donde aplique.
- Probar carga lenta, timeout, respuesta vacía, error API, pérdida de red y reintento. Debe quedar claro qué se guardó; reintentar no duplica pago, pedido, movimiento, devolución ni renovación.
- Revisar texto de permisos, validaciones, formato de moneda/fechas y estados para cada rol; identificar errores de consola y solicitudes sin manejo.

## Evidencia, publicación y rollback

- Adjuntar matriz marcada, capturas sin datos personales, IDs sintéticos, request IDs y logs redactados; anotar defectos con severidad y resultado afectado.
- No publicar si falla un control P0, hay fuga cross-tenant, cobro duplicado, inventario negativo, permiso incorrecto, migración sin reversa viable o no hay rollback probado.
- Ensayar rollback de aplicación y migración en una copia de staging; verificar salud, login, tienda, ventas existentes y conservación de histórico. No ejecutar downgrade sobre producción como mecanismo de emergencia sin revisar efectos de datos.
- Después de publicar, comprobar una transacción de bajo riesgo aprobada, workers/colas, correo, DNS/TLS, métricas y errores; mantener ventana de observación y responsable de rollback.

## Bloqueos a completar antes de agendar

- URL/versión de staging y quién puede desplegar/observar logs.
- Cuentas ficticias por rol y dos tenants; no incluir credenciales en este documento.
- Credenciales sandbox/allowlist de dominios del proveedor y buzón de prueba.
- Políticas comerciales confirmadas para devolución parcial, reembolso, pago tardío y apps deshabilitadas que cuentan para el plan.
- Confirmación del dueño del dominio/correo `jaofy.com` y del destino de SMTP antes de cambiar esos defaults operativos.
- Responsable, ventana de ensayo, aprobador de publicación y procedimiento de rollback.
