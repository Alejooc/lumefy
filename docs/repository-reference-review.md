# Revisión local de eliminaciones

Se conservaron las 26 eliminaciones preexistentes del árbol. La revisión local encontró un script manual de devoluciones, recursos y componentes de blog, y datos de testimonios.

- No se encontraron referencias a las rutas de imágenes de blog, al tipo de blog ni a los datos de testimonios en el código activo mediante búsqueda textual. El build limpio de Next valida las importaciones estáticas.
- El script manual de devoluciones realiza una petición de escritura al ejecutarse. La suite incluye pruebas automatizadas de integridad y aislamiento de devoluciones.
- Las referencias externas a imágenes y rutas antiguas requieren revisar tráfico y despliegues antes de aprobar la retirada definitiva.

Los archivos generados y las eliminaciones ajenas requieren revisión de integración. Las 635 entradas pyc se retiraron del índice después de comparar los hashes de todos los archivos locales. Las 26 eliminaciones preexistentes se conservaron.
## Bytecode revisado

Los 635 archivos rastreados están ignorados y permanecen en disco con sus hashes originales. Se retiraron únicamente sus entradas del índice. Cuatro cachés de migraciones carecen de fuente activa y un nombre de caché de pytest no coincide con su fuente. Las migraciones activas y sus archivos se conservan. La instalación limpia pasó después del cambio.


## Demos y marca del panel

La ruta raíz carga `DefaultComponent`; las rutas de landing y autenticación cargan componentes dentro de `src/app/demo`. `app-routing.module.ts` contiene referencias de carga dinámica para landing, inicio, recuperación, restablecimiento y registro. Por eso la carpeta `demo` no es residuo purgable: contiene pantallas activas del producto. Los README del template incluyen enlaces externos a documentación de Gradient Able, que son recursos de desarrollo, no enlaces de navegación del producto. No se retiraron demos ni referencias sin autorización.

La marca Lumefy cuenta con activos propios bajo `frontend_mantis/src/assets/images/lumefy-*`. El título/metadata `src/index.html`, el manifiesto PWA, la navegación del panel, autenticación y tienda de apps usan nombre o logo Lumefy. La búsqueda en código activo Angular/Next (sin README, logs y el área `demo`) no encontró marcas del template. La landing y autenticación bajo `demo` usan Lumefy; los README y logs conservan menciones del template. Se mantienen los archivos de marca y demos porque las rutas raíz/landing/auth siguen activas y no se verificó el uso externo de assets.
