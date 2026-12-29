# Sistema de diseño del panel de Lumefy

**Segunda fase verificada localmente.** [UI09–UI16](#fase-activa-ui09ui16) · [Tablero](#tablero-de-ejecución) · [Criterios de aceptación](#criterios-comunes-de-aceptación) · [Objetivo general](LUMEFY-ODD.md)

Este contrato cubre el panel del comercio y la administración SaaS en Angular. La tienda pública tiene su propio tema. El patrón que se toma de TuHogarOnline es reunir acciones, campos, filtros, tablas y diálogos en componentes compartidos. Lumefy mantiene Angular, Bootstrap y el tema Mantis actual.

## Cómo organizar una pantalla

El usuario debe reconocer dónde está, qué objeto o empresa modifica, qué puede hacer ahora y qué pasó después. Empezar por la tarea más frecuente de cada rol. Evitar repetir título, descripción, instrucciones y una alerta con la misma información.

| Vista | Orden de lectura | Acción principal | En móvil |
|---|---|---|---|
| Lista | Título y acción → búsqueda y filtros → filtros aplicados y recuento → resultados → paginación | Crear el objeto cuando se permita | Buscar siempre visible. Filtros en panel con cantidad y limpiar. Los resultados conservan identidad, estado e importe. |
| Alta o edición | Regreso → objeto y estado → datos imprescindibles → grupos opcionales → resumen y guardado | Crear pedido, guardar producto u otro verbo concreto | Una columna. Barra final accesible con teclado abierto. Reservar espacio si se fija al pie. |
| Detalle | Regreso → identificador y estado → datos decisivos → líneas → historial | Siguiente transición permitida | Identidad, saldo y acción antes del historial. Volver recupera búsqueda, página y posición. |
| Configuración | Alcance → estado actual → campos básicos → prueba → opciones avanzadas → guardar | Probar y continuar o guardar, según el paso | Pestañas breves con indicador activo. Mostrar un grupo a la vez y conservar entradas al retroceder. |
| SaaS global | Alcance de plataforma → cola pendiente → empresas afectadas → decisión → registro | Revisar, aprobar o resolver según permiso | Mostrar impacto antes de confirmar. Separar ocultar de suspender. |
| POS y preparación | Contexto operativo → escáner o búsqueda → líneas y cantidades → total o progreso | Cobrar o cerrar preparación | Mantener el lector y los atajos. Probar operación repetida sin ratón. |

## Especificación visual

| Elemento | Regla |
|---|---|
| Ritmo | Escala de 4, 8, 12, 16, 24 y 32 px. Usar 8 entre acciones, 16 entre campos, 24 entre secciones. Un solo contenedor por grupo. Evitar tarjetas dentro de tarjetas. |
| Tipografía | Familia del tema. Un h1 de 22–28 px, h2 de 18–20 px, texto de 14–16 px, metadatos de 12–14 px. Cifras alineadas por la derecha con dígitos tabulares e ISO de moneda cuando sea ambiguo. |
| Color | Heredar superficies, texto y borde del tema. Azul para la acción principal, neutro para navegación, rojo reservado a riesgos. Estado con texto e icono opcional. Contraste objetivo 4,5 a 1 para texto normal y 3 a 1 para controles. Verificar cada tema habilitado. |
| Controles | Altura base 40 px, objetivo táctil mínimo 44 × 44 px, radio de 8 px en las acciones. Icono junto a verbo cuando aporta información. Foco visible de 2 px y separación de 3 px. |
| Ancho | Formularios de lectura acotada, hasta dos columnas de campos relacionados. Validar el espacio disponible con el lateral abierto y cerrado. Una columna cuando las etiquetas o errores no caben. Tablas aprovechan el ancho de trabajo. |

## Decisiones de interacción

- **Acciones.** Una primaria por tarea activa. En escritorio agrupar la secundaria antes de la principal a la derecha. Mantener el orden de teclado en móvil. Mover acciones ocasionales a «Más acciones» cuando compitan con la principal. Los botones de icono requieren nombre accesible. Los enlaces navegan y los botones ejecutan.
- **Formularios.** Etiqueta visible vinculada por id, ayuda debajo y ejemplo como complemento. Explicar obligatorios, unidades, decimales y zona horaria. Error contextual asociado por aria-describedby tras interacción o envío. Enfocar el primer error y conservar el resto. Bloquear doble envío, indicar progreso, confirmar con respuesta del servidor y avisar al salir con cambios.
- **Listas.** Al filtrar actualizar la selección al instante y cargar solo resultados. Cancelar respuestas obsoletas. Diferenciar primera visita, cero coincidencias, error y falta de permiso. Limitar altura de desplegables. Mantener las acciones relevantes visibles sin desplazamiento horizontal. En matrices excepcionales ofrecer desplazamiento interno identificado y primera columna fija.
- **Diálogos.** Para una decisión breve o creación auxiliar. Para formularios extensos abrir una página. Explicar la consecuencia, el objeto y el alcance. Foco inicial seguro, Tab contenido, Escape y retorno al origen. Si cambia inventario, acceso o dinero, conservar controles de permiso e idempotencia.
- **Comercio y SaaS.** Identificar empresa y rol. Ocultar acciones sin autorización y explicar bloqueos temporales. Una acción global identifica empresas afectadas y exige confirmación del impacto. Distinguir instalación, publicación, suspensión y revocación.
- **Accesibilidad.** Comprobar teclado, foco tras error, zoom 200 %, nombres largos, campos con teclado virtual y controles sin depender del color o del cursor. En pestañas usar flechas, Inicio y Fin. Los avisos urgentes y los cambios de estado deben anunciarse sin interrumpir la escritura.

## Implementación compartida

- Usar [PanelHeaderComponent](../frontend_mantis/src/app/theme/shared/components/panel-header.component.ts) con acciones nativas proyectadas. El encabezado se adapta al ancho real del contenido. Usar la clase `panel-actions` en pies de formulario y grupos de fila. Sus reglas viven en [lumefy-admin.scss](../frontend_mantis/src/scss/themes/lumefy-admin.scss).
- Reutilizar SkeletonComponent y RequestFeedbackComponent. Centralizar las variantes restantes al migrar una segunda pantalla real. Evitar duplicar reglas por módulo o imponer cambios globales a pantallas que no se han probado.
- Al empezar una ruta identificar componentes existentes, permisos, acción más utilizada y datos que el usuario necesita antes de actuar. Registrar una captura anterior. Revisar la tarea completa tras el cambio.

```html
<app-panel-header heading="Pedidos" description="Consulta y prepara los pedidos de tu tienda.">
  @if (canCreate) {
    <a class="btn btn-primary" routerLink="new">Crear pedido</a>
  }
</app-panel-header>
```

## Fase activa UI09–UI16

**Resultado esperado.** Una persona que aprende a buscar, editar, confirmar y volver en un módulo debe poder hacer lo mismo en los demás. El comerciante trabaja sobre su empresa y el administrador SaaS debe ver cuándo una acción afecta a varias. Conservar las diferencias de cada tarea, los permisos, los atajos y la información necesaria para decidir.

**Punto de partida.** [UI08](odd-evidence/panel-ui/UI08/resultado.md) registró 119 declaraciones de ruta, 109 con cabecera y 10 excepciones. La auditoría de menú contiene 57 rutas y solo 8 con un registro de interacción en ese informe. Hay otras pruebas por separado. En las plantillas HTML revisadas, la barra compartida aparece en una, el pie de formulario en tres y la directiva de sección en una. Son referencias históricas. Volver a medir el árbol actual, incluidas plantillas en línea. Una cabecera, un selector añadido o una captura sin desbordamiento no demuestran que una tarea funcione bien.

### Tablero de ejecución

| Fase | Entrega | Estado | Evidencia, pendientes y próxima acción |
|---|---|---|---|
| [UI09](#ui09) | Acciones y botones | Verificada localmente | Acciones, estados y permisos en la [matriz final](odd-evidence/panel-ui/fase-2/matriz.json). [Pilotos](odd-evidence/panel-ui/UI09/resultado.json) |
| [UI10](#ui10) | Campos, secciones y formularios | Verificada localmente | Validación, guardado y recuperación por rol. [Pilotos](odd-evidence/panel-ui/UI10/resultado.json) · [Matriz](odd-evidence/panel-ui/fase-2/matriz.json) |
| [UI11](#ui11) | Listas, filtros, tablas y paginación | Verificada localmente | Búsqueda y paginación por tarea. [Pilotos](odd-evidence/panel-ui/UI11/resultado.json) · [Matriz](odd-evidence/panel-ui/fase-2/matriz.json) |
| [UI12](#ui12) | Diálogos, confirmaciones y paneles laterales | Verificada localmente | Confirmación, cancelación y recuperación. [Pilotos](odd-evidence/panel-ui/UI12/resultado.json) · [Matriz](odd-evidence/panel-ui/fase-2/matriz.json) |
| [UI13](#ui13) | Navegación y estructura general | Verificada localmente | Navegación, foco y accesos por rol. [Pilotos](odd-evidence/panel-ui/UI13/resultado.json) · [Matriz](odd-evidence/panel-ui/fase-2/matriz.json) |
| [UI14](#ui14) | Revisión completa del comercio | Verificada localmente | [Informe por módulo y patrón](odd-evidence/panel-ui/UI14/resultado.md). 1588 filas verificadas y 133 excepciones justificadas. |
| [UI15](#ui15) | Revisión completa del administrador SaaS | Verificada localmente | [Informe por módulo y patrón](odd-evidence/panel-ui/UI15/resultado.md). 92 filas verificadas y 2 excepciones justificadas. |
| [UI16](#ui16) | Auditoría final de los dos paneles | Verificada localmente | [Auditoría y regresión](odd-evidence/panel-ui/UI16/resultado.md). Cero filas abiertas. |

### Registro obligatorio desde UI09

1. Revisar Git, preservar el trabajo local de UI01–UI08 y crear `docs/odd-evidence/panel-ui/fase-2/matriz.json`. Cruzar rutas Angular, menús, enlaces internos, permisos, [inventario previo](odd-evidence/panel-ui/UI08/inventario-rutas.json), [rutas](panel-route-smoke.json) y [roles](panel-role-routes.json). Resolver rutas hijas y diferidas, parámetros con IDs sintéticos, páginas fuera de menú y variantes de alta, edición y detalle. No incluir el storefront público. El contenedor del panel se revisa en UI13 aunque figure como excepción anterior.
2. Una fila por **panel, ruta efectiva, rol con experiencia distinta y tarea**. Registrar módulo, identificador estable, URL de prueba, precondición, componentes aplicables, problemas, cambios, resultado esperado y observado, estados probados, dimensiones, capturas, prueba reproducible y pendiente. Incluir modales y pestañas como tareas cuando cambien el flujo. Asociar alias al caso que los cubre y comprobar su destino.
3. Reportar por separado comercio y SaaS. Para cada patrón indicar pantallas aplicables, migradas, verificadas, pendientes, bloqueadas y excepciones justificadas. Una excepción exige motivo funcional, alternativa y prueba equivalente. Conservar el denominador original y explicar cambios. Una pantalla bloqueada no cuenta como aprobada. No estimar avance por archivos modificados.
4. En UI09–UI13 construir o mejorar el patrón compartido, probarlo en dos pantallas distintas y migrar usos aplicables por lotes. En UI14 y UI15 completar los usos restantes y validar las tareas enteras. Evitar componentes vacíos que solo cambien una clase, nuevas dependencias innecesarias y estilos locales duplicados. No forzar un formulario convencional sobre POS, editores o escáneres.
5. Tras cada lote guardar cambios, pruebas, resultado, rutas pendientes y siguiente paso en la matriz y enlazar el informe desde esta tabla. Usar carpetas `docs/odd-evidence/panel-ui/UI09/` a `UI16/`, sin sobrescribir la fase anterior. Si se reinicia el contexto, retomar desde la primera tarea abierta. No detenerse tras hacer inventario, publicar un informe local o terminar un módulo.

### UI09

**Acciones y botones.** Revisar acciones en cabeceras, filas, tarjetas, menús y pies. Centralizar variantes, tamaño, foco, estado ocupado, deshabilitado y semántica de enlace o botón. Mantener una sola acción primaria visible por tarea activa. Separar las destructivas. Si una operación está en curso, impedir doble ejecución y conservar un texto de progreso comprensible.

- En [Ventas móvil](odd-evidence/panel-ui/UI02/ventas-360.png) priorizar «Nueva venta», distinguir «Nueva cotización» y reducir el protagonismo de «Exportar». Conservar permisos y alcance de la exportación.
- En [Empresas](odd-evidence/panel-ui/UI07/admin_companies-360.png) eliminar la duplicación entre «Nueva empresa» y «Crear primera empresa». Distinguir lista vacía de búsqueda sin coincidencias. Comprobar cero, una y muchas empresas.
- Aceptar cuando cada acción tenga nombre, destino y estado correctos, sin botones cortados, duplicados ni operaciones repetidas por doble clic. Probar teclado, toque, perfil restringido, fallo de red y reintento.

### UI10

**Formularios.** Compartir etiqueta asociada, ayuda, indicador de obligatorio, error, agrupación y pie de acciones. Conservar controles nativos accesibles. Permitir navegación con teclado, primer error enfocado, guardado con progreso, salida con cambios y recuperación sin perder entradas. Mostrar unidades, moneda y formatos donde se introducen los datos.

- Corregir las pestañas recortadas de [Nuevo producto](odd-evidence/panel-ui/UI03/products_create-360.png). Hacer visibles o descubribles todas las secciones, incluida Variantes. El regreso no debe desplazar la tarea principal.
- En [Planes](odd-evidence/panel-ui/UI07/admin_plans_new-1440.png) distinguir creación de edición, separar identificación, precio y vigencia, límites y publicación. Comprobar que pulsar una etiqueta activa su campo y que cero, vacío e ilimitado conservan su significado.
- Probar alta y edición con errores locales y de servidor, validación en otra pestaña, campos condicionales, teclado virtual y recarga posterior. Verificar una única escritura y datos guardados correctos.

### UI11

**Listas.** Compartir barra de búsqueda, filtros activos, limpiar, orden, paginación, estados de carga, vacío y error. Alinear importes y acciones, conservar filtros y posición al regresar de un detalle. En móvil mantener visibles identidad, estado, dato decisivo y acción. Evitar encoger campos para hacer caber todos los botones.

- Probar Ventas con búsqueda, filtros acumulados, varias páginas y vuelta desde el pedido. Verificar «Anterior» y «Siguiente» con números largos. En Empresas buscar por nombre, identificación y correo. Al limpiar, recuperar el listado.
- Verificar respuestas invertidas, último elemento de una página, red lenta, error recuperable, 100 opciones y nombres extensos. Inspeccionar recortes dentro de celdas, listas desplegables y contenedores. Una tabla con desplazamiento deliberado necesita acceso por teclado y acciones localizables.

### UI12

**Diálogos y paneles laterales.** Compartir cabecera, área desplazable, acciones, cierre y retorno del foco. Reservar diálogos para tareas cortas. Evitar capas superpuestas y pérdida de datos. Comprobar foco inicial seguro, Tab y Mayús+Tab, Escape, retorno al disparador y bloqueo del fondo.

- Crear cliente desde pedido y volver con líneas, cantidades y cliente seleccionado. Probar cancelar, validación y reintento.
- Ocultar una app, abrirla desde Instaladas, suspender con motivo y comprobar impacto en dos empresas sintéticas. Cancelar no modifica datos. Confirmar una vez genera un único cambio. Verificar que ocultar no equivale a suspender.

### UI13

**Navegación.** Unificar menú, cabecera superior, título de página, ruta de regreso y contexto de empresa. Eliminar títulos repetidos y espacios muertos. Conservar la sección activa tras recargar, usar atrás y entrar por enlace directo. Cerrar el menú móvil al navegar y restaurar el foco.

- Comprobar lateral abierto y contraído, transición móvil a escritorio y regreso, barras fijas, zoom y nombres largos. Ningún control puede quedar tapado tras terminar la transición.
- Verificar comercio, empleado restringido, administrador SaaS y suplantación autorizada si está habilitada. Identificar claramente a quién afecta la acción. Comprobar vistas denegadas por URL y que cambiar contexto no arrastre datos de otra empresa.

### UI14

**Panel del comercio completo.** Recorrer la matriz módulo por módulo. Incluir inicio, sucursales, usuarios, permisos y perfil, ventas y pedidos, clientes y CRM, productos, categorías, marcas y variantes, proveedores, compras, precios, inventario y bodegas, POS, fabricación, logística, facturación, cartera, devoluciones, informes, configuración, ecommerce, editores, integraciones, apps y portal del desarrollador. Añadir cualquier módulo descubierto. Revisar listas, altas, edición, detalle y estados secundarios aplicables.

Probar como mínimo pedido desde SKU y alta auxiliar de cliente, compra con recepción y devolución, cobro y conciliación, inventario y despacho, instalación y configuración de proveedor, error de sincronización recuperado y edición con vista previa móvil. Verificar persistencia, totales, inventario y permisos con API integrada donde haya escritura. Conservar atajos y productividad del operador. Cerrar con informe propio de cobertura del comercio.

### UI15

**Administrador SaaS completo.** Recorrer por separado resumen, empresas, planes, cobros y renovaciones, usuarios globales, configuración, estado del sistema, base de datos, CMS, notificaciones, plantillas, catálogo global, versiones, revisión e historial, además de las rutas descubiertas. Incluir pantallas compartidas que cambien por rol.

Probar creación y edición de empresa, cambio de plan, límites, facturación, revisión de dos apps con motivos distintos, suspensión y recuperación. Comprobar vistas de solo lectura, restricciones, acciones globales, búsqueda sin resultados y auditoría. Para notificaciones, mantenimiento y acciones destructivas usar dobles locales o base desechable. Verificar que un usuario de comercio no puede ejecutar acciones de plataforma. Cerrar con informe propio del SaaS.

### UI16

**Auditoría final independiente de las marcas del tablero.** Volver a extraer rutas y compararlas con la matriz. Revisar la compilación final desde sesiones limpias, sin confiar en capturas antiguas. Inspeccionar visualmente cada pantalla en ambos tamaños principales y repetir los recorridos críticos con teclado y controles visibles. Corregir hallazgos, repetir la prueba afectada y sus dependencias. Si cambia un componente compartido, revisar sus consumidores en ambos paneles.

- Ampliar las comprobaciones actuales para detectar rutas sin evidencia, permisos inesperados, acciones duplicadas, objetivos táctiles insuficientes, etiquetas sin asociación, controles ocultos o superpuestos y errores de ejecución. Combinar análisis estático con DOM, interacción y revisión visual. Comprobar que el verificador falla con un caso negativo controlado. Una cabecera presente nunca es criterio único de aceptación.
- Desde la raíz ejecutar `node scripts/audit-panel-design.mjs --strict`, auditorías de rutas y roles y regresión integrada según la [guía de UI08](odd-evidence/panel-ui/UI08/resultado.md). Usar salidas nuevas. En `frontend_mantis` ejecutar `npm run lint`, `npm test -- --watch=false` y `npm run build`. Añadir pruebas específicas de los cambios. Registrar comandos, resultados, omisiones y advertencias reales.
- Entregar dos resúmenes con numerador y denominador por patrón y módulo, enlaces a evidencia, incidencias resueltas y pendientes. Exigir cero rutas internas sin clasificar, cero tareas aplicables sin verificar, cero defectos abiertos que incumplan estos criterios y cero regresiones de permisos o datos. Si queda un bloqueo, informar «Parcial» y la condición concreta para cerrarlo.

### Criterios comunes de aceptación

- Comparar antes y después con el mismo rol, datos y tarea a 360 × 800, 768 y 1440 × 900. Conservar evidencia legible de estados relevantes, incluidas capas abiertas y errores. Revisar zoom real al 200 % y teclado virtual cuando estén disponibles. Identificar reflujo a 720 px como aproximación y diferenciar emulación de dispositivo físico.
- Confirmar jerarquía, alineación, legibilidad, foco, contraste, botones táctiles de 44 × 44 px y ausencia de recortes o solapamientos. Probar textos largos, listas vacías y pobladas, éxito, carga lenta, error y recuperación. No ocultar desbordamientos para aprobar. Explicar cualquier estado que no aplique.
- Las pruebas con API simulada acreditan la interfaz. Para verificar escritura y aislamiento usar API local con PostgreSQL desechable y empresas sintéticas. Comprobar solicitudes y persistencia. Nunca utilizar credenciales, pagos, envíos ni servicios externos reales. No hacer commit, push o despliegue en esta fase.
- Marcar «Verificada local» solo con evidencia reproducible. Usar «Parcial» o «Bloqueada» ante faltantes. Si una dependencia externa impide un escenario, documentarlo, avanzar con lo independiente y volver al final. El alcance externo se conserva en ODD-13. La finalización de UI16 requiere ambos informes de panel.

## Plan por entregas

**Histórico UI01–UI08.** Conservar como referencia de la primera fase.

| Orden | Alcance | Prueba de aceptación | Estado |
|---|---|---|---|
| UI01 | Cabecera y acciones compartidas. Piloto de Integraciones y Catálogo SaaS | Revisar conector, pestañas, acciones de visibilidad y suspensión, alta y estados de error | Verificada local · [evidencia](odd-evidence/panel-ui/UI01/cierre/) |
| UI02 | Ventas y pedidos. Extraer barra de filtros, grupo de campos y pie de formulario | Buscar por SKU, agregar variante, crear cliente sin perder líneas, guardar y volver a la lista filtrada | Verificada local · [evidencia](odd-evidence/panel-ui/UI02/) |
| UI03 | Productos, variantes, marcas, proveedores y compras | Editar coste, asociar proveedor, ordenar, recibir y devolver sin perder referencia ni moneda | Verificada local · [evidencia](odd-evidence/panel-ui/UI03/) |
| UI04 | Inventario, bodegas, POS, fabricación y logística | Usar escáner y teclado, consultar saldo, cobrar y despachar sin desbordamientos | Verificada local · [evidencia](odd-evidence/panel-ui/UI04/) |
| UI05 | Clientes, facturación, cartera, devoluciones e informes | Encontrar un cliente, consultar deuda, registrar movimiento y comprobar saldo | Verificada local · [evidencia](odd-evidence/panel-ui/UI05/) |
| UI06 | Ecommerce, configuración, integraciones, apps y desarrolladores | Configurar, instalar, probar, recuperar un error y desactivar con contexto | Verificada local · [evidencia](odd-evidence/panel-ui/UI06/) |
| UI07 | Administración SaaS, empresas, usuarios, planes y revisión de apps | Distinguir alcance de empresa y plataforma. Probar permisos, suspensión e historial | Verificada local · [evidencia](odd-evidence/panel-ui/UI07/) |
| UI08 | Inventario completo de rutas por rol y cierre | Cruzar rutas reales con [matriz de roles](panel-role-routes.json), incluir pantallas fuera del menú y resolver excepciones | Verificada local · [auditoría](odd-evidence/panel-ui/UI08/resultado.md) |

### Evidencia de UI01

| Pantalla | Referencia anterior | Móvil | Tableta | Escritorio |
|---|---|---|---|---|
| Catálogo de apps del SaaS | [A02](odd-evidence/revision-pm-sf/A02/resultado.md) | [360](odd-evidence/panel-ui/UI01/catalogo-360.png) | [768](odd-evidence/panel-ui/UI01/catalogo-768.png) | [1440](odd-evidence/panel-ui/UI01/catalogo-1440.png) |
| Conexión de proveedor | [A03](odd-evidence/revision-pm-sf/A03/resultado.md) | [360](odd-evidence/panel-ui/UI01/conector-360.png) | [768](odd-evidence/panel-ui/UI01/conector-768.png) | [1440](odd-evidence/panel-ui/UI01/conector-1440.png) |

Chrome con API sintética verificó nombre e identificador, alta con fallo 503 y reintento conservando datos, visibilidad, suspensión, conector de ElegantHome y foco entre pestañas. Se comprobaron contraste del título y reflujo equivalente a 200 %. Lint, 316 pruebas y compilación correctos. El teclado virtual se aproximó con un viewport reducido, sin dispositivo físico. [Capturas de cierre](odd-evidence/panel-ui/UI01/cierre/).

### Evidencia de UI02

Ventas usa cabecera, barra de filtros y pie de acciones compartidos. El regreso conserva búsqueda, estado y página mediante una ruta interna validada. Chrome verificó lista filtrada, detalle y regreso a 360/768/1440. Dos pruebas cubren la validación del destino. [Capturas](odd-evidence/panel-ui/UI02/). Los recorridos comerciales de creación, variantes y cliente se conservan en la regresión integrada M01 del ODD.

Para repetir desde `frontend_mantis` en PowerShell, con Chrome y dependencias instaladas, guardar las capturas en una carpeta temporal nueva.

```powershell
$env:LUMEFY_PM_EVIDENCE_DIR = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$env:LUMEFY_PANEL_EVIDENCE_DIR = Join-Path $env:LUMEFY_PM_EVIDENCE_DIR 'UI01'
npm run build
if ($LASTEXITCODE -eq 0) { node scripts/verify-audit-pm-sf.mjs }
```

Para cerrar cada entrega anotar ruta, rol, acción realizada, pruebas, límites y evidencia antes y después en 360 × 800, 768 y 1440 × 900. Probar carga directa, cambio de ancho, datos largos, vacío, error, recuperación, red lenta y navegación por teclado. Verificar que el lateral y las barras fijas no cubran controles. Ejecutar lint, pruebas Angular y compilación. Las capturas por sí solas no acreditan el flujo. Mantener pendientes los escenarios sin verificar.

### Evidencia de UI03
Cabeceras compartidas en catálogo y compras, regiones de tabla navegables y eliminación del título duplicado de navegación. Chrome verificó 16 rutas a 360, 768, 1440 y 720 px con API sintética. Lint y compilación correctos. [Capturas y resultado](odd-evidence/panel-ui/UI03/).

### Evidencia de UI04
Inventario, POS, fabricación y logística comparten cabecera. La hoja de preparación dispone de desplazamiento accesible en móvil y conserva la impresión. Chrome verificó 19 rutas a 360, 768, 1440 y 720 px con API sintética. [Capturas y resultado](odd-evidence/panel-ui/UI04/). Los recorridos integrados se comprueban en el cierre UI08.

### Evidencia de UI05
Clientes, CRM, facturación, devoluciones, informes y cartera usan cabeceras compartidas. Chrome verificó 11 rutas a 360, 768, 1440 y 720 px con API sintética. Lint y compilación correctos. [Capturas y resultado](odd-evidence/panel-ui/UI05/). Las operaciones de pago y devolución quedan cubiertas por la regresión integrada.

### Evidencia de UI07
Administración SaaS, empresa, usuarios, planes, perfil y resumen comercial utilizan cabeceras compartidas. Chrome comprobó 26 rutas a 360, 768, 1440 y 720 px con datos sintéticos. Lint, compilación y 318 pruebas Angular correctos. [Capturas y resultado](odd-evidence/panel-ui/UI07/). La regresión integrada y permisos se evalúan en UI08.

### Evidencia de UI06
Tienda, conectores, desarrolladores y editores usan cabeceras compartidas. En móvil los editores alternan estructura y vista previa a ancho completo. Chrome comprobó 23 rutas a 360, 768, 1440 y 720 px, con una segunda revisión de los ocho recorridos visuales corregidos. [Capturas](odd-evidence/panel-ui/UI06/). La regresión con tienda ficticia se comprueba en UI08.

La revisión del editor contraído eliminó el espacio lateral vacío. [Vista corregida](odd-evidence/panel-ui/UI06/editor-visual-expandido-1440.png) y [medidas de interacción](odd-evidence/panel-ui/UI06/interacciones-final.json). Las capturas de tienda local registran el estado anterior a esta corrección.

### Avance de la segunda fase

Se migraron acciones, formularios y tablas a patrones compartidos, incluidas regiones de tabla navegables y encabezados asociados. Ventas y Empresas usan paginación compartida. Se corrigieron la búsqueda remota de empresas, la validación de categorías y roles y la recuperación de avisos y plantillas. El editor de plantillas conserva el borrador tras un fallo y enfoca el aviso de error.

La [auditoría UI16](odd-evidence/panel-ui/UI16/resultado.md) distingue carga, acceso e interacción de los recorridos completos. Los informes de [Comercio](odd-evidence/panel-ui/UI14/resultado.md) y [SaaS](odd-evidence/panel-ui/UI15/resultado.md) permanecen parciales hasta verificar las tareas pendientes de la matriz.

### Último lote de la segunda fase

- UI09 y UI12 comparten confirmaciones con foco inicial seguro, retorno de foco y tratamiento visual de acciones destructivas. [Prueba de cancelación, teclado y escritura única](odd-evidence/panel-ui/UI09/confirmaciones-32/confirmaciones.json).
- UI11 incorpora paginación compartida y tarjetas móviles de producto con estado, precio, acciones y selección múltiple. [Tarjetas](odd-evidence/panel-ui/UI11/tarjetas-32/tarjetas.json) · [Paginación](odd-evidence/panel-ui/UI11/catalogo-paginacion-31/paginacion.json) · [Roles](odd-evidence/panel-ui/UI16/paginacion-roles-26/paginacion-roles.json).
- UI13 corrige los indicadores de expansión y permite abrir y cerrar los grupos con teclado. [Prueba de navegación](odd-evidence/panel-ui/UI13/teclado-31/navegacion.json).
- UI14 y UI15 mantienen las operaciones sin evidencia específica abiertas. El [tablero por ruta, rol y tarea](odd-evidence/panel-ui/fase-2/matriz.json) conserva el alcance y los pendientes.

### Verificación de clientes y usuarios globales

- UI11 usa búsqueda y paginación compartidas en clientes. Se verificaron páginas, búsqueda, error, reintento y eliminación con datos sintéticos, además de navegación por cuatro roles. [Evidencia](odd-evidence/panel-ui/UI11/clientes-49/resultado.json) · [Estados vacíos](odd-evidence/panel-ui/UI11/vacios-45/resultado.json).
- UI15 verificó acceso delegado con motivo y recuperación simulada con cancelación, fallo y reintento. [Evidencia](odd-evidence/panel-ui/UI15/operaciones-43/resultado.json).
- UI15 comprobó renovación contextual y acceso delegado de empresa con motivo obligatorio y cancelación. [Evidencia](odd-evidence/panel-ui/UI15/empresas-46/resultado.json).
- UI15 verificó edición y recuperación de planes, estadísticas y catálogo de aplicaciones. El panel conserva el acceso a la cartera filtrada. [Planes](odd-evidence/panel-ui/UI15/plan-edicion-49/resultado.json) · [Sistema](odd-evidence/panel-ui/UI15/sistema-49/resultado.json) · [Catálogo](odd-evidence/panel-ui/UI15/catalogo-49/resultado.json) · [Panel](odd-evidence/panel-ui/UI15/panel-49/resultado.json).
- El editor de página pública usa pestañas accesibles con teclado. Se comprobaron altas y bajas de características y clientes, y guardado. [Evidencia](odd-evidence/panel-ui/UI15/configuracion-49b/configuracion.json).
### Catálogo, proveedores y cartera

- Marcas y unidades usan tarjetas de tabla en móvil con acciones visibles. [Alta, edición, cancelación y baja](odd-evidence/panel-ui/UI11/entidades-57b/resultado.json) · [Búsqueda y paginación](odd-evidence/panel-ui/UI11/listas-catalogo-57b/resultado.json) · [Solo lectura](odd-evidence/panel-ui/UI11/lectura-catalogo-57b/resultado.json).
- Proveedores incorpora búsqueda remota y paginación. La edición consulta por ID y recupera errores de carga. [Recorrido con 102 proveedores](odd-evidence/panel-ui/UI11/proveedores-54/resultado.json).
- La cartera conserva los datos tras errores y muestra el cobro pendiente tras registrarlo. [Reintento y rechazo](odd-evidence/panel-ui/UI15/cartera-55/resultado.json).
- Las notificaciones permiten buscar destinatarios e historial. Las plantillas permiten buscar por nombre, código o tipo. [Avisos](odd-evidence/panel-ui/UI15/notificaciones-58/notificaciones.json) · [Plantillas](odd-evidence/panel-ui/UI15/plantillas-59/plantillas.json).

### Inventario y estado del sistema

- Bodegas y ubicaciones incorporan búsqueda y paginación compartidas, errores locales y protección frente a respuestas obsoletas. Los formularios conservan los datos tras un error. [Recorrido de creación y búsqueda](odd-evidence/panel-ui/UI11/bodegas-64/resultado.json).
- Lotes y seriales incorporan paginación, búsqueda sin acentos y tarjetas móviles. Se verificaron el reintento y el filtro de sucursal. [Evidencia](odd-evidence/panel-ui/UI11/lotes-64/resultado.json).
- Estado del sistema recupera la carga y el guardado del anuncio, valida el mensaje y conserva los cambios tras un fallo. Los interruptores tienen espacio propio y foco visible. [Evidencia](odd-evidence/panel-ui/UI15/sistema-64/resultado.json).
- Se verificó la paginación con 52 plantillas. [Evidencia](odd-evidence/panel-ui/UI15/lista-plantillas-62/resultado.json).
- La [regresión integrada](odd-evidence/panel-ui/UI16/integrada-64/resultado.md) pasó con la compilación 64. La [edición de cotizaciones](odd-evidence/panel-ui/UI16/integrada-61/resultado.md) conserva evidencia específica de recuperación de precios.

### Existencias y facturas

- Existencias permite buscar por SKU, variante, lote y ubicación, con paginación compartida. Existencias y lotes muestran la moneda del comercio. [Existencias](odd-evidence/panel-ui/UI11/existencias-68/resultado.json) · [Lotes](odd-evidence/panel-ui/UI11/lotes-68/resultado.json).
- Facturas busca el número en el servidor y descarta respuestas anteriores al cambiar filtros. Se conserva la identificación de orígenes ya facturados al buscar. [Navegador](odd-evidence/panel-ui/UI14/facturas-68/resultado.json). La consulta y el aislamiento por empresa pasaron una prueba dirigida con PostgreSQL temporal.

### Compras, devoluciones y ficha de cliente

- Órdenes de compra incorpora búsqueda remota por referencia, proveedor o sucursal, filtro de estado y paginación. Las búsquedas literales escapan comodines y se ordenan de forma estable. [Navegador](odd-evidence/panel-ui/UI12/compras-73/resultado.json) · Prueba PostgreSQL temporal de búsqueda y aislamiento.
- [Devoluciones](odd-evidence/panel-ui/UI14/devoluciones-72/resultado.json) verificó cancelación, aprobación con reintento y rechazo. [Facturas](odd-evidence/panel-ui/UI14/facturas-72/resultado.json) verificó búsqueda, error, reintento y limpieza.
- La ficha de cliente incorpora regreso a la lista con filtros y pestañas accesibles mediante teclado. Pendiente de validar en navegador con la siguiente compilación.

### Validación de ficha de cliente

- La identidad del cliente precede al saldo y las ventas. El resumen se adapta a móvil y las pestañas admiten flechas, Inicio y Fin. El regreso conserva filtros y página.
- La actividad mantiene el contenido tras un error y permite reintentar. El diálogo de abono devuelve el foco al cerrar. [Evidencia](odd-evidence/panel-ui/UI14/cliente-75/resultado.json).
- [Compras por rol](odd-evidence/panel-ui/UI12/compras-roles-75/resultado.json) comprueba búsqueda y disponibilidad de acciones con cinco perfiles. [Regresión integrada](odd-evidence/panel-ui/UI16/integrada-73/resultado.md).

### Historiales y recuperación de perfil

- La ficha de cliente pagina pedidos, recupera la sección y la página al volver del pedido, y oculta enlaces sin permiso de ventas. [Recorrido](odd-evidence/panel-ui/UI14/cliente-78/resultado.json) · [Roles](odd-evidence/panel-ui/UI14/cliente-roles-79/resultado.json).
- La ficha de proveedor pagina compras por proveedor, recupera errores y presenta tarjetas en móvil. [Recorrido](odd-evidence/panel-ui/UI11/compras-proveedor-80/resultado.json).
- La compilación de producción conserva la optimización de estilos y scripts y evita la descarga de fuentes durante el build.
- El perfil conserva cambios ante errores, confirma la salida y permite reintentar la actualización de sesión sin repetir el guardado. Tras cambiar la contraseña se solicita iniciar sesión de nuevo.
- La [comprobación independiente de integridad](odd-evidence/panel-ui/UI16/auditoria-evidencias.json) valida referencias, capturas PNG, dimensiones e identificadores. El alcance funcional pendiente sigue indicado en la matriz.

### Traslados e historial de inventario

- Los traslados permiten buscar por código, producto, sucursal o bodega, filtrar por estado y paginar en el servidor. La recepción valida cantidades positivas y pendientes, y limpia la entrada al guardar. La creación queda plegada para dar prioridad al seguimiento. [Recorrido](odd-evidence/panel-ui/UI11/traslados-86/resultado.json) · [Permisos por rol](odd-evidence/panel-ui/UI11/traslados-roles-86/resultado.json).
- El historial permite consultar páginas anteriores y filtrar por tipo. La vista móvil presenta cada movimiento en una tarjeta. [Recorrido y reintento](odd-evidence/panel-ui/UI11/historial-86/resultado.json).
- La matriz incorpora las rutas de perfil compartidas con SaaS. La evidencia conserva el alcance de cada prueba por rol. [Perfil](odd-evidence/panel-ui/UI14/perfil-roles-83/resultado.json) · [Seguridad](odd-evidence/panel-ui/UI14/perfil-mfa-83/resultado.json).

### Conteos y ajustes

- Los ajustes admiten cantidades negativas para restar y protegen la salida sin guardar. [Recorrido](odd-evidence/panel-ui/UI11/ajuste-88/resultado.json).
- Los conteos incorporan búsqueda, paginación y validación de cantidades. Se conservan los cambios entre páginas y tras un error de guardado. La aplicación confirma el alcance de los productos contados. [Recorrido](odd-evidence/panel-ui/UI11/conteos-90/resultado.json) · [Roles](odd-evidence/panel-ui/UI11/conteos-roles-90/resultado.json).
- La consulta y edición del perfil se verificaron con los roles sintéticos, incluida la cuenta de plataforma. [Recorrido](odd-evidence/panel-ui/UI14/perfil-roles-89/resultado.json).

### Ventas y regresión integrada

- La exportación respeta búsqueda, sucursal y estado operativo. Se corrigió la lectura de campos de venta y el aislamiento por empresa. La regresión integrada con PostgreSQL temporal pasó. [Resultados](odd-evidence/panel-ui/UI16/integrada-92/resultado.md).
- La búsqueda paginada cuenta productos de origen aunque cada uno tenga varias variantes. Al retirar la última línea se descartan las respuestas de precios pendientes. [Pruebas dirigidas](odd-evidence/panel-ui/UI14/ventas-form-roles-94/resultado.json).

### Ficha de proveedor

- La ficha pagina movimientos y ofertas en el servidor, permite buscarlos y distingue cargos, abonos, reembolsos y ajustes. El abono valida el saldo y conserva los datos tras un rechazo. [Roles y recorrido](odd-evidence/panel-ui/UI14/proveedor-roles-99/resultado.json).

### Devoluciones

- La búsqueda y paginación se resuelven en el servidor. El detalle conserva el filtro al volver y muestra fechas en la zona horaria del comercio. [Roles](odd-evidence/panel-ui/UI14/devoluciones-roles-102/resultado.json) · [Acciones y reintento](odd-evidence/panel-ui/UI14/devoluciones-102/resultado.json).

### Referencias del catálogo

- Marcas y unidades permiten buscar y paginar en servidor. La creación y edición conservan los datos tras un rechazo. [Roles y recorrido](odd-evidence/panel-ui/UI11/referencias-103/resultado.json).
- [Regresión integrada](odd-evidence/panel-ui/UI16/integrada-103/resultado.md) aprobada con correo deshabilitado.

### Categorías y catálogo

- Las categorías permiten buscar y paginar, elegir una categoría superior y recuperar el formulario tras un error. Se verificaron edición y eliminación con confirmación, permisos y tres anchos. [Evidencia](odd-evidence/panel-ui/UI11/categorias-110/resultado.json).
- Marcas, unidades y categorías usan búsquedas acotadas en servidor. Las consultas de referencias conservan el aislamiento entre empresas.

### Productos y logística

- Productos busca por SKU mientras se escribe, conserva el contexto en la URL y muestra tarjetas en anchos reducidos. [Roles y búsqueda](odd-evidence/panel-ui/UI11/productos-roles-110/resultado.json).
- El empaque permite buscar productos y consultar paquetes tras una respuesta incierta antes de repetir una creación. [Recorrido](odd-evidence/panel-ui/UI12/empaque-110/resultado.json).
- [Regresión integrada](odd-evidence/panel-ui/UI16/integrada-110/resultado.md).

### Preparación de pedidos

- La preparación filtra por nombre o SKU, guarda cada cantidad explícitamente y conserva el borrador tras errores. La salida con cantidades sin guardar pide confirmación. [Roles y recorrido](odd-evidence/panel-ui/UI12/preparacion-112/resultado.json).

### Aplicaciones y validación integrada

- El portal valida manifiestos antes de importarlos, conserva el borrador ante errores y restringe la edición según la membresía del editor. Se comprobaron los accesos a revisión de plataforma con los roles sintéticos. [Recorrido](odd-evidence/panel-ui/UI15/desarrollador-118/resultado.json).
- La tienda protege acciones simultáneas y muestra las credenciales emitidas una sola vez. [Recorrido](odd-evidence/panel-ui/UI15/tienda-113/resultado.json).
- [Regresión integrada y suite completa](odd-evidence/panel-ui/UI16/integrada-117/resultado.md). El tablero mantiene pendientes los recorridos sin evidencia específica.

### Punto de venta

El catálogo permite agregar productos sin variantes mediante un botón accesible. Se verificaron búsqueda por código, cantidad del carrito, navegación móvil y retorno de foco del diálogo de cajas con roles sintéticos. [Evidencia](odd-evidence/panel-ui/UI12/pos-123/resultado.json).

En POS, buscar ya no agrega productos al escribir. El escaneo confirma con Enter y avisa cuando el código no existe. Se verificaron el error, la cantidad y el foco en el navegador. [Recorrido](odd-evidence/panel-ui/UI12/pos-125/resultado.json).

### Confirmación de compras

La aprobación protege confirmaciones simultáneas y descarta respuestas tras navegar a otra orden. Se verificaron cancelación, aprobación y visibilidad según rol. [Evidencia](odd-evidence/panel-ui/UI12/compra-130/resultado.json).

### Variantes de productos

Agregar una variante marca el formulario como modificado y activa la confirmación de salida. Se verificaron permanencia, descarte y acceso por rol. [Evidencia](odd-evidence/panel-ui/UI10/producto-132/resultado.json).

La eliminación de variantes guardadas solicita confirmación y conserva la variante si falla. Se verificaron cancelación y reintento. [Evidencia](odd-evidence/panel-ui/UI12/variante-133/resultado.json).

El despacho de traslados requiere confirmación y bloquea acciones simultáneas sobre el mismo traslado. [Recorrido](odd-evidence/panel-ui/UI12/traslado-134/resultado.json).

La recepción incierta recarga el traslado y exige revisar las cantidades antes de habilitar otro movimiento. [Evidencia](odd-evidence/panel-ui/UI12/recepcion-140/resultado.json).

El borrador de traslado valida existencias disponibles y conserva los campos ante un error de guardado. [Recorrido](odd-evidence/panel-ui/UI10/traslado-141/resultado.json).

El borrador de traslado protege la salida con cambios y avisa también al cerrar la página. [Recorrido actualizado](odd-evidence/panel-ui/UI10/traslado-143/resultado.json).

La compra protege las líneas sin guardar al salir y muestra el selector de proveedor vacío con su indicación de búsqueda. [Recorrido](odd-evidence/panel-ui/UI10/compra-145/resultado.json).

### Formularios de clientes y categorías

La salida con cambios pide confirmación y permite seguir editando o descartar. La ficha de cliente agrupa identificación, contacto y condiciones comerciales; se retiró el campo de etiquetas deshabilitado. [Recorrido y capturas](odd-evidence/panel-ui/UI10/catalogo-cliente-149/resultado.json).

La regresión integrada 149 terminó correctamente con PostgreSQL temporal, Chrome y storefront local. [Comprobaciones](odd-evidence/panel-ui/UI16/integrada-149/resultado.md).

### Listas de precios y recuperación de clientes

El alta de listas envía excepciones y reglas en la creación. La salida protege los cambios de reglas. La edición de clientes permite reintentar una carga fallida antes de habilitar el guardado. [Lista](odd-evidence/panel-ui/UI10/lista-precios-152/resultado.json) · [Cliente](odd-evidence/panel-ui/UI10/cliente-recuperacion-150/resultado.json).

### Recuperación y salida por rol

La edición de sucursales consulta el registro por identificador y comprueba la empresa. Ya no depende de la primera página. Se verificaron el reintento de carga y guardado, la conservación del nombre y el retorno a la ruta de origen. [Carga](odd-evidence/panel-ui/UI10/sucursal-edicion-170/resultado.json) · [Guardado](odd-evidence/panel-ui/UI10/sucursal-guardado-168/resultado.json).

Chrome comprobó permanencia y descarte de cambios por rol en sucursales, categorías, productos, proveedores y listas de precios. Se conservaron capturas a 360, 768 y 1440 px. [Sucursales y categorías](odd-evidence/panel-ui/UI16/guardias-171/guardias.json) · [Catálogo y compras](odd-evidence/panel-ui/UI16/guardias-172/guardias.json).

La salida de ventas también protege la navegación lateral. La ficha de usuario permite reintentar la carga de roles y del registro. [Ventas](odd-evidence/panel-ui/UI10/ventas-salida-167/resultado.json) · [Usuarios](odd-evidence/panel-ui/UI10/usuario-roles-168/resultado.json).

### Formularios y sucursales con más registros

Se comprobaron validación y guardado en 31 combinaciones de formularios y roles. La lista de sucursales busca y pagina en el servidor, conserva el error recuperable y permite editar registros de páginas posteriores. [Formularios](odd-evidence/panel-ui/UI16/formularios-178/formularios.json) · [Productos y precios](odd-evidence/panel-ui/UI16/formularios-183/formularios.json) · [Sucursales](odd-evidence/panel-ui/UI16/sucursales-182/roles.json).

El proveedor recupera las listas de costos asignadas y conserva los campos ante fallos de guardado. [Recuperación](odd-evidence/panel-ui/UI10/proveedor-recuperacion-174/resultado.json).

### Acciones y exportaciones por rol

Marcas y unidades verificaron altas, edición y eliminación con permisos de gestión. Los roles de consulta no reciben controles de escritura. [Recorridos](odd-evidence/panel-ui/UI16/referencias-186/roles.json).

Las compras exportan los filtros aplicados y corrigen el importe y la referencia del archivo. PostgreSQL temporal verificó la exportación filtrada. Ventas comprobó menús, documentos y cancelación de operaciones de integración simuladas. [Compras](odd-evidence/panel-ui/UI12/compras-filtros-191/resultado.json) · [Ventas](odd-evidence/panel-ui/UI16/ventas-acciones-197/roles.json) · [Acceso denegado](odd-evidence/panel-ui/UI16/acceso-192/roles.json).

### Guardado de ventas y menú de tienda

Ventas verificó altas y edición por rol, validación y reintento tras error con la misma clave de operación. El menú de tienda conserva los identificadores de altas parciales al reintentar, protege el descarte y valida enlaces. Chrome comprobó búsqueda, eliminación y recuperación en ambas rutas por rol y a tres anchos. [Ventas](odd-evidence/panel-ui/UI16/ventas-guardado-201/roles.json) · [Menú](odd-evidence/panel-ui/UI12/menu-recuperacion-203/resultado.json).

### Recuperación de ventas y listas de clientes

Los formularios de venta protegen el descarte por rol. Se comprobó la búsqueda de productos y la ausencia de paginación en formularios individuales. Los productos también se editan sin paginador en su formulario. [Ventas](odd-evidence/panel-ui/UI16/ventas-salida-206/roles.json) · [Productos](odd-evidence/panel-ui/UI16/formularios-sin-pagina-207/roles.json).

La exportación de clientes respeta la búsqueda y el estado aplicados y mantiene el aislamiento por empresa. PostgreSQL temporal y Chrome verificaron el flujo. [Clientes](odd-evidence/panel-ui/UI11/clientes-209/resultado.json).

### Editor de identidad de tienda

El editor conserva cambios ante errores y confirma el descarte. Se corrigió el desplazamiento del contenido y la presentación de botones en móvil. Chrome verificó ambas rutas y roles a tres anchos. [Evidencia](odd-evidence/panel-ui/UI12/identidad-211/roles.json).

### Contenido y SEO de tienda

Los editores de inicio y SEO protegen cambios pendientes y permiten reintentar el guardado. Se ajustaron el desplazamiento y la navegación móvil. Chrome verificó las rutas actuales y heredadas por rol. [Evidencia](odd-evidence/panel-ui/UI12/contenido-214/roles.json).

### Configuración y checkout de tienda

Checkout valida impuestos, importes y colores antes de guardar y permite restaurar valores. La administración de dominios mantiene visibles las instrucciones DNS tras el alta y protege los cambios pendientes. Chrome comprobó errores, reintentos y descarte por rol. [Checkout](odd-evidence/panel-ui/UI12/checkout-217/roles.json) · [Configuración](odd-evidence/panel-ui/UI12/tienda-config-219/roles.json).

### Cupones de tienda

La lista de cupones busca y filtra en el servidor con paginación estable. El formulario valida valores y fechas, conserva datos ante errores y adapta las filas a tarjetas móviles. Chrome y PostgreSQL temporal verificaron búsqueda, permisos, reintento y desactivación. [Evidencia](odd-evidence/panel-ui/UI12/cupones-222/roles.json).

### Promociones de tienda

La lista admite búsqueda, estado y páginas en servidor. El editor valida fechas y recupera el guardado. Chrome verificó edición, duplicación y desactivación en dos roles y tres tamaños. PostgreSQL temporal verificó el aislamiento. [Evidencia](odd-evidence/panel-ui/UI12/promociones-224/roles.json).

### Colecciones, pagos y publicación de tienda

Colecciones y productos usan búsqueda paginada en servidor. La edición de colecciones protege cambios y permite recuperar el guardado de reglas. Las pasarelas conservan credenciales al editar y protegen el descarte. La publicación mantiene la selección entre páginas. Chrome verificó errores y reintentos por rol. [Colecciones](odd-evidence/panel-ui/UI12/colecciones-225/roles.json) · [Pagos](odd-evidence/panel-ui/UI12/pagos-226/roles.json) · [Publicación](odd-evidence/panel-ui/UI12/publicacion-227/roles.json).

### Diseño, ventas y proveedores

Los editores de tienda protegen el descarte y conservan la edición tras un error de guardado. El detalle de venta verifica confirmación y entrega con recuperación. Proveedores verifica pagos y acceso de solo lectura por rol. Chrome comprobó los recorridos a 360, 768 y 1440 px. [Diseño](odd-evidence/panel-ui/UI12/diseno-228/roles.json) · [Ventas](odd-evidence/panel-ui/UI16/venta-detalle-230/roles.json) · [Proveedores](odd-evidence/panel-ui/UI14/proveedor-roles-229/resultado.json).

### Ficha de cliente

La ficha conserva los datos del abono cuando el servidor rechaza la solicitud y permite corregirlos. Los errores de respuesta incierta conservan la clave de reintento. Chrome verificó actividad, abono, cancelación y páginas de ventas por rol. [Evidencia](odd-evidence/panel-ui/UI14/cliente-roles-231/resultado.json).

### Facturación, devoluciones y lista de proveedores

Facturación verifica búsqueda, páginas y operaciones financieras por rol. Un rechazo definitivo del pago permite corregirlo. Las devoluciones protegen la selección frente a respuestas obsoletas y permiten recuperar intentos inciertos. La lista de proveedores verifica búsqueda, páginas y controles por permiso. Chrome comprobó los tres anchos. [Facturas](odd-evidence/panel-ui/UI14/facturas-roles-232/roles.json) · [Devoluciones](odd-evidence/panel-ui/UI14/devoluciones-operaciones-233/roles.json) · [Proveedores](odd-evidence/panel-ui/UI14/proveedores-lista-234/roles.json).

### Inventario y traslados

Traslados, conteos y bodegas verifican operaciones y permisos por rol. El resumen conserva sus filtros durante la actualización y valida intervalos. Las existencias buscan y paginan en servidor y exportan con los filtros aplicados. PostgreSQL temporal verificó búsqueda de variantes, lotes y aislamiento. [Traslados](odd-evidence/panel-ui/UI14/traslados-operaciones-235/roles.json) · [Resumen](odd-evidence/panel-ui/UI14/resumen-comercio-237/roles.json) · [Conteos](odd-evidence/panel-ui/UI14/conteos-roles-238/resultado.json) · [Bodegas](odd-evidence/panel-ui/UI14/bodegas-roles-240/resultado.json) · [Existencias](odd-evidence/panel-ui/UI14/existencias-roles-243/roles.json).

### Compras, preparación y envíos

Compras y devoluciones verificaron operaciones por rol. Preparación y tablero logístico incorporan búsqueda y paginación por etapa. El tablero limita movimientos al permiso de ventas y bloquea el acceso de inventario sin lectura de ventas. Se verificaron empaque, impresión, historial y ajustes de inventario. Las solicitudes de compra permiten buscar y paginar, crear, aprobar, cotizar y convertir. La configuración de envíos de tienda conserva el aislamiento de la selección y pagina sus secciones. [Compras](odd-evidence/panel-ui/UI14/compras-roles-256/resultado.json) · [Preparación](odd-evidence/panel-ui/UI14/preparacion-listas-245/roles.json) · [Empaque](odd-evidence/panel-ui/UI14/empaque-roles-248/resultado.json) · [Envíos](odd-evidence/panel-ui/UI14/envios-config-253/roles.json) · [Solicitudes](odd-evidence/panel-ui/UI14/solicitudes-compra-258/roles.json).

### Auditoría, informes, conexiones y listas de precios

Auditoría verifica búsqueda y páginas por permiso. Los informes verifican filtros, pestañas y exportación. Las conexiones permiten buscar y paginar, limitan las consultas de sincronización a la página visible y respetan el proveedor de la app instalada. Las listas de precios incorporan búsqueda y paginación en servidor y tarjetas móviles. Chrome verificó los recorridos a 360, 768 y 1440 px. [Auditoría](odd-evidence/panel-ui/UI14/auditoria-roles-260/roles.json) · [Informes](odd-evidence/panel-ui/UI14/reportes-roles-260/roles.json) · [Conexiones](odd-evidence/panel-ui/UI14/integraciones-270/roles.json) · [Precios](odd-evidence/panel-ui/UI14/listas-precios-270/roles.json).

### Formularios de compra y producto

Las compras buscan productos en servidor y conservan las selecciones existentes. Se verificó la protección del borrador y la edición de productos con búsqueda de proveedores por rol. La suite completa del backend con PostgreSQL temporal pasó con 645 pruebas y 31 subpruebas. [Compras](odd-evidence/panel-ui/UI14/compras-form-274/roles.json) · [Productos](odd-evidence/panel-ui/UI14/producto-editar-272/roles.json).

### Cierre local UI09–UI16

La [matriz final](odd-evidence/panel-ui/fase-2/matriz.json) reúne 1815 filas y conserva 135 excepciones justificadas. Los informes de [comercio](odd-evidence/panel-ui/UI14/resultado.md) y [SaaS](odd-evidence/panel-ui/UI15/resultado.md) separan módulos y patrones. La [auditoría final](odd-evidence/panel-ui/UI16/resultado.md) documenta las capturas, la regresión y los límites de la revisión local.
