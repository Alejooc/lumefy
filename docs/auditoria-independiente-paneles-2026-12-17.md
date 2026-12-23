# Lumefy · Auditoría independiente de los paneles

17 de diciembre de 2026. Revisión de la compilación local en Chrome con vistas de 360 × 800 y 1440 px de ancho. Se capturó también 768 px. Se ejecutaron dos recorridos de captura con FastAPI y PostgreSQL desechable, uno de primera venta y otro de plataforma. Para cuatro rutas adicionales se usó la API simulada del proyecto con permisos por rol. Los importes y empresas son ficticios. No se enviaron avisos reales ni se probó producción.

La muestra amplía la auditoría de menú. No certifica las 57 rutas, todos los permisos, dispositivos físicos ni compatibilidad con lectores de pantalla. Las propuestas de diseño requieren validación con operadores.

## Primero · Evitar errores de operación

### 1. El mismo pedido tiene dos horas de creación

[Detalle en escritorio](odd-evidence/revision-independiente/v2-comprobante-venta-1440-viewport.png) · [Móvil](odd-evidence/revision-independiente/v2-comprobante-venta-360-viewport.png)

En la orden 92a73254, la cabecera marca 20:51:36, el historial 15:51:36 y la entrega 15:51:38 del mismo día. La diferencia observada es de cinco horas. El modelo base genera created_at en UTC sin zona y Sale declara entrega y cierre con zona. Es una pista que debe contrastarse con la respuesta HTTP y los datos históricos antes de migrar nada.

Unificar el contrato de fechas y presentar en la zona del comercio, en español. Probar Bogotá y UTC, incluyendo una venta cerca de medianoche. Cabecera e historial deben coincidir al segundo y conservar el orden de eventos. No restar cinco horas como constante.

### 2. Cartera prioriza registrar un cobro cuando la tarea es revisar uno

[Cartera en escritorio](odd-evidence/revision-independiente/plataforma/v3-cartera-1440-viewport.png) · [Móvil](odd-evidence/revision-independiente/plataforma/v3-cartera-360-viewport.png) · [Origen de la tarea](odd-evidence/revision-independiente/plataforma/a1-saas-con-alertas-360-viewport.png)

El tablero ya enlaza con filtro de estado. La cartera abre con un formulario de registro. A 1440 px, cartera e historial tienen desplazamiento horizontal interno y las acciones quedan parcialmente fuera de vista. Los campos de hora se recortan. A 360 px el formulario ocupa la primera vista. Se mezclan ACTIVE, PENDING y «Pendiente».

Dar ancho completo a la lista. Abrir el registro manual bajo demanda con empresa explícita. Al entrar desde una alerta mostrar primero la lista filtrada, el importe con moneda, el vencimiento y la acción de revisión. Reservar el historial para el detalle. Comprobar que volver conserva filtros, que un solo pendiente se identifica sin desplazar lateralmente y que revisar no crea un movimiento.

### 3. Envío global con la misma acción que un mensaje individual

[Formulario móvil](odd-evidence/revision-independiente/plataforma/v5-envío-global-de-notificaciones-360-viewport.png) · [Código de envío](../frontend_mantis/src/app/modules/admin/notifications/send/send-notification.component.ts)

El formulario permite activar todos los destinatarios y llama al servicio tras validar los campos. No encontré confirmación específica del envío global en el componente. Hallazgo de interfaz y código, sin ejecutar envíos. Separar «Una persona» y «Toda la plataforma». Para esta última mostrar alcance, cantidad si está disponible, vista previa y confirmación explícita. Cancelar debe preservar el borrador y generar cero solicitudes.

## Después · Hacer más cortas las tareas diarias

| Pantalla | Problema observado y evidencia | Cambio y comprobación |
|---|---|---|
| Comercio activo | [Escritorio](odd-evidence/revision-independiente/plataforma/comercio-activo-1440-viewport.png) y [móvil](odd-evidence/revision-independiente/plataforma/comercio-activo-360-viewport.png). Configuración ya completada y filtros desplazan las cifras de hoy. | Mantener la guía completa para comercios nuevos. En activos mostrar ventas y pendientes permitidos junto a caja. Resumir tareas de tienda en una fila desplegable. Usar Hoy, Semana y Personalizar con fechas Desde/Hasta. Verificar sin desplazarse y con perfil limitado. |
| Alta de producto | [Escritorio](odd-evidence/revision-independiente/v2-producto-vacio-1440-viewport.png) y [móvil](odd-evidence/revision-independiente/v2-producto-vacio-360-viewport.png). Variantes queda fuera de la franja visible en móvil. El código usa desplazamiento horizontal. | Mostrar las tres secciones mediante pestañas que quepan o selector de sección. Mantener visibles guardar y errores de otras secciones. Probar producto con dos medidas y stock distinto. |
| Venta | [Escritorio](odd-evidence/revision-independiente/v2-orden-de-venta-1440-viewport.png) y [móvil](odd-evidence/revision-independiente/v2-orden-de-venta-360-viewport.png). Dirección y notas opcionales preceden al producto. El total queda fuera de la primera vista móvil. | Priorizar producto y cantidad después de sucursal. Agrupar envío y notas si son opcionales. Mostrar total con moneda y acción al pie sin tapar campos con teclado. En detalle priorizar total y comprobante sobre devolución e historial. |
| Inicio SaaS | [Escritorio](odd-evidence/revision-independiente/plataforma/a1-saas-con-alertas-1440-viewport.png). Un solo pendiente ocupa una franja ancha y las seis cifras se distribuyen en dos filas desiguales. | Conservar la alerta arriba. Usar una fila accionable con cantidad e importe por moneda cuando correspondan al mismo conjunto. Agrupar las métricas de negocio y las de uso. Verificar cero, una y varias alertas sin mezclar periodos. |
| Nueva empresa | [Escritorio](odd-evidence/revision-independiente/formularios/admin__companies__new-1440.png) y [móvil](odd-evidence/revision-independiente/formularios/admin__companies__new-360.png). «Email Admin» y «Email de Acceso» dejan ambiguo quién recibirá cada comunicación. El estado simulado sin planes ofrece instrucciones en texto. | Aclarar el destino real de ambos correos y permitir reutilizar uno si procede. Ofrecer crear un plan conservando el borrador, sin guardar contraseñas en almacenamiento local. |
| Planes y ajustes | [Planes](odd-evidence/revision-independiente/plataforma/v5-planes-globales-360-viewport.png) y [ajustes](odd-evidence/revision-independiente/plataforma/v5-ajustes-globales-360-viewport.png). «Nuevo Plan» apenas cabe, hay títulos repetidos y persisten «Nuevos Tenants» y «Branding». | Un encabezado por tarea, acción en línea propia cuando falte espacio, «Nuevas empresas» y «Marca y apariencia». Verificar con texto ampliado. |
| Permisos | [Acceso denegado](odd-evidence/revision-independiente/formularios/acceso-denegado-360.png). El rol sin manage_inventory ve el identificador interno. | Conservar la denegación. Explicar «Necesitas permiso para administrar inventario» y ofrecer volver al catálogo si el rol puede consultarlo. |

## Ampliar la regresión

Las altas de [clientes](odd-evidence/revision-independiente/formularios/clients__new-360.png), empresas, [planes](odd-evidence/revision-independiente/formularios/admin__plans__new-360.png) y [productos](odd-evidence/revision-independiente/formularios/products__create-360.png) se abrieron con permisos apropiados en una copia temporal del verificador. La heurística detectó cuatro campos sin etiqueta asociada en dos pantallas, tres en producto y uno en características del plan. Revisar el árbol de accesibilidad y asociar etiquetas a los campos reales, incluidos los selectores. Repetir al escribir y borrar el texto de ejemplo.

Incorporar estas rutas al verificador habitual. Medir también recortes internos de acciones, pestañas fuera de vista y fechas incoherentes. La página completa puede caber en pantalla mientras una tabla interna oculta botones. Antes de cerrar, pedir a un vendedor que registre una venta y a un administrador que revise un cobro sin instrucciones. Registrar errores, tiempo y pasos. Estas pruebas humanas siguen pendientes.
