# Evolución de Lumefy

La meta es que una empresa pueda configurar su operación, vender y resolver incidencias sin ayuda del equipo de desarrollo. Cada cambio debe conservar los permisos, el aislamiento entre empresas y el historial comercial.

## Recorridos que definen el producto

| Persona | Resultado observable | Comprobación pendiente |
|---|---|---|
| Administrador de plataforma | Identifica una empresa vencida, revisa el plan y registra una renovación una sola vez | Repetir el cobro manual con el mismo identificador y verificar saldo e historial |
| Dueño del comercio | Configura sucursal y bodega, crea un producto y lo publica | Verificar que el catálogo y la publicación compartan SKU y precio, y que se explique qué falta para vender |
| Vendedor | Crea una cotización y la convierte en pedido | Probar con permisos parciales, sin accesos a configuración |
| Operario | Recibe, prepara y despacha cantidades correctas | Intentar un despacho duplicado y comprobar existencias por bodega |
| Comprador | Encuentra una variante disponible, paga y consulta su pedido | Simular aprobación, rechazo y reintento en móvil sin duplicar pedido ni stock |

Medir por recorrido la finalización sin ayuda, tiempo, errores y puntos de abandono. Todavía no hay una medición observada con usuarios. Registrar versión, rol y empresa ficticia en cada prueba.

## Primera revisión local del 15 de diciembre de 2026

Se evaluó el árbol de trabajo basado en 64abd41. Al iniciar había 268 modificaciones, 26 eliminaciones y 113 entradas sin seguimiento. Las pruebas incluyen trabajo pendiente, entre él cinco migraciones y pruebas nuevas. Un clon de ese commit por sí solo no reproduce estos resultados.

| Área | Decisión y siguiente comprobación |
|---|---|
| Inicio y permisos | Mostrar accesos rápidos según permisos de cada ruta y disponibilidad de la tienda. Reservar los indicadores de progreso para estados verificados en la API. |
| Plataforma y cobros | Conservar la cartera y la separación del superusuario. Revisar el recorrido de renovación entre empresas de prueba. |
| Catálogo e integraciones | Separar editar producto de publicarlo. Detectar atributos generados por el catálogo plano. Validar cambios de muestra y exclusiones con datos sintéticos antes de sincronizar un catálogo real. |
| Inventario, compras y fabricación | Acordar qué bodega atiende cada canal. Revisar recepción parcial, traslado y visibilidad por rol. |
| Ventas, POS, devoluciones y logística | Verificar que caja, pedido y devolución cuadren tras reintentos. Definir política de reembolso parcial antes de automatizarlo. |
| Clientes, CRM e informes | Revisar qué datos necesita cada rol y unificar nombres, estados vacíos y filtros. |
| Tienda, marketing y pagos | Probar búsqueda, publicación, envío cotizado y pago en entorno de prueba. Medir rendimiento móvil antes y después. |
| Mantenimiento | Separar los cambios locales por funcionalidad. Revisar los 635 archivos pyc versionados en un cambio independiente. Extraer responsabilidades de storefront e integraciones con pruebas previas. |

## Navegación y proveedores · 15 de diciembre

El menú distingue clientes de configuración. Consultar inventario permite encontrar bodegas, traslados y conteos. Las acciones de modificación mantienen sus permisos. Al cambiar de usuario, el panel cancela la carga anterior de aplicaciones. El enlace de suscripción se reserva a responsables de empresa.

El perfil de proveedor se carga por identificador dentro de la empresa. Solo los responsables de inventario consultan el estado de cuenta. La prueba en PostgreSQL comprueba que dos abonos simultáneos de 70 sobre un saldo de 100 dejan un saldo de 30 y un solo movimiento. Falta verificar la concurrencia entre un abono directo y uno registrado desde facturas, y el reintento de abonos parciales después de una desconexión.

Resultados locales sobre el árbol de trabajo: 297 pruebas de backend con PostgreSQL 15 y 126 del panel. Lint y compilación del panel correctos con avisos de estilos en la compilación y el entorno de pruebas. Falta revisar la navegación en navegador con sesiones reales de prueba.

## Verificación

Desde backend, instalar las dependencias bloqueadas y pytest 9.1.1 en un entorno de desarrollo. Asignar DATABASE_URL y LUMEFY_TEST_DATABASE_URL a una base PostgreSQL 15 desechable y exclusiva. Ejecutar en orden:

    python -m pytest tests -q
    python -m alembic upgrade head
    python -m alembic downgrade -1
    python -m alembic upgrade head
    python -m alembic current --check-heads

Desde frontend_mantis ejecutar npm run lint, npm test -- --watch=false y npm run build. Desde storefront_nextmerce ejecutar npm run lint y npm run build.

Para aceptar una entrega, completar la [prueba integrada con dos empresas](odd-13-qa-staging-runbook.md). El [plan de octubre](plan-panel-saas-odd-2026-10-06.md) documenta el trabajo anterior y las decisiones pendientes.
