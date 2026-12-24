# PM10 · instalación de apps

La tarjeta de app ya no anima un porcentaje sintético mientras espera; envía la instalación de inmediato y muestra estado indeterminado hasta la respuesta real del API. En éxito recarga instalaciones y navega a configuración; en fallo termina el estado ocupado y presenta el error de API para reintentar. El listado incluye las instalaciones desactivadas con etiqueta «En pausa» y permite reactivarlas desde la misma operación, sin contarlas como una instalación nueva.

Visual local con el comercio sintético Comercio PM QA: App Store y navegación a Conexiones capturadas a 360/768/1440 px en esta carpeta. La pantalla Conexiones reportó `scrollWidth == viewport` en los tres tamaños; sin errores JS de página.

Angular lint/build PASS y suite completa 93 archivos/296 pruebas (evidencia anterior). Se cerró el hueco de uninstall: las conexiones del tenant ligadas a la instalación se pausan y dejan de programarse; runs QUEUED pasan a CANCELLED, y el worker no inicia trabajos cancelados ni fuentes inactivas. Después de intentar `app.uninstalled`, se revocan API key, OAuth secret/client ID y webhook secret sin borrar settings ni historial; la reinstalación debe emitir credenciales nuevas y no reactiva conexiones pausadas. Pruebas dirigidas actuales `test_app_lifecycle.py`, `test_integration_order_homologation.py`, `test_integration_sync.py`: **46 passed**.

El test PostgreSQL comercial que confirma instalación/desactivación y denegación de acceso se había validado 1/1. Falta una prueba integrada PostgreSQL de uninstall→credenciales revocadas→cola cancelada→reinstalación con conexión aún pausada, además del flujo visual de reactivación. PM10 permanece parcial.

## Actualización de validación local

El recorrido HTTP/PostgreSQL verificó desinstalación, revocación de credenciales, cancelación de cola y reinstalación sin reactivar la conexión ni duplicar la tienda. Chrome verificó ficha y consentimiento de instalación con API simulada en 360/768/1440. Queda pendiente regresión visual de reactivación.

## Cierre local actualizado

Se verificaron instalación, desactivación, reactivación y tienda única con navegador y PostgreSQL. El piloto comprobó revocación y aislamiento entre empresas. [Cierre](../PM15/cierre-local.md).
