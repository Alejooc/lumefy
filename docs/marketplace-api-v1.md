# API de aplicaciones externas v1

Registra un editor en **Apps → Desarrolladores**, prepara una versión con permiso de lectura de catálogo y envíala a revisión. Tras la aprobación y publicación, el comercio instala la app y guarda las credenciales de cliente entregadas en la configuración.

Solicita un token con autenticación HTTP Basic del cliente y un cuerpo de formulario con `grant_type=client_credentials` y `scope=products:read` en `POST /api/v1/external-apps/oauth/token`. Usa el token como `Authorization: Bearer …` en `GET /api/v1/external-apps/v1/products?limit=50`. Si aparece `next_cursor`, envíalo como parámetro `after` en la siguiente página. El máximo es 100.

Para eventos, habilita la capacidad de eventos y configura una URL HTTPS en el manifiesto. Verifica `X-Lumefy-Signature` con HMAC SHA-256 sobre los bytes originales del cuerpo y el secreto de la instalación. Deduplica usando `X-Lumefy-Event-Id`. Una entrega puede repetirse. Al rotar las credenciales, solicita un token nuevo.

Para probar localmente usa una empresa ficticia y una URL HTTPS de ensayo autorizada por la política de salida. La documentación interactiva se encuentra en `/docs` de la API.

Las apps privadas requieren una invitación de un solo uso creada por el editor. El administrador la canjea desde la tienda antes de instalar. Los secretos nuevos se muestran al crear o rotar credenciales y deben guardarse de forma segura. La publicación de una versión nueva requiere consentimiento cuando cambian los permisos solicitados.

## Catálogo de prueba para desarrolladores

En el portal selecciona una versión con API externa y lectura de catálogo y pulsa **Probar catálogo aislado**. Se crea una empresa inactiva exclusiva del editor con un producto sintético. El token temporal dura diez minutos y solo permite leer el catálogo de prueba de esa versión. No habilita operaciones comerciales ni acceso al catálogo de comercios.

El ejemplo [catalog_reader.py](../examples/marketplace/catalog_reader.py) consume el mismo formato paginado de la API. Define `LUMEFY_API_BASE_URL` con la URL de la API hasta `/api/v1`, `LUMEFY_ACCESS_TOKEN` con el token temporal y `LUMEFY_SANDBOX=1`. Ejecuta `python examples/marketplace/catalog_reader.py`. Para una instalación autorizada usa un token OAuth y omite `LUMEFY_SANDBOX`. Usa HTTPS fuera de localhost. El ejemplo rechaza redirecciones para proteger el token.
