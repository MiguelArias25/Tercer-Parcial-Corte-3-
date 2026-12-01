# Parcial-tercer-corte

Página web de inventarios.

## NORWICH · Tecnología sin límites

Proyecto final de **Programación Web – Proyecto Corte 3**, Tecnología en Desarrollo de Sistemas Informáticos, Unidades Tecnológicas de Santander (UTS).

| Dato | Información |
|---|---|
| Docente | Carlos Adolfo Beltrán Castro |
| Integrantes | 1. **[Nombre completo del estudiante 1]** · 2. **[Nombre completo del estudiante 2]** |
| Temática | Venta de computadores y repuestos; administración de inventario CRUD |
| Tecnologías | HTML5, Bootstrap 5, CSS, JavaScript moderno (ES Modules), Node.js y persistencia JSON |

> Antes de entregar, reemplacen los nombres de ejemplo por los nombres reales de ambos integrantes.

## Presentación

Norwich es una aplicación web académica para presentar un catálogo de computadores y repuestos y administrar su inventario. Incluye acceso con correo y contraseña, perfiles de administrador y usuario global, panel con existencias, operaciones CRUD, pedidos de productos disponibles con conteo de unidades solicitadas, gestión de cuentas, cambio y recuperación de contraseña, artículos tecnológicos y una API REST propia.

La interfaz conserva una identidad oscura con acentos neón turquesa, tipografía moderna y diseño adaptable a escritorio y móvil. Bootstrap 5 se utiliza como framework de presentación y se complementa con estilos propios.

## Objetivos

1. Construir una aplicación web modular para un negocio de computadores y repuestos.
2. Implementar autenticación con correo electrónico y contraseña y autorización por perfiles.
3. Aplicar las operaciones crear, consultar/filtrar, editar y eliminar al inventario y a las cuentas.
4. Persistir información en una base no relacional basada en documentos JSON.
5. Consumir y documentar una API REST mediante `fetch`.
6. Aplicar prácticas básicas de seguridad y preparar una sustentación reproducible.

## Justificación

Un inventario digital facilita la consulta de existencias, evita registros dispersos y permite controlar quién puede modificar datos. Norwich reúne en una sola aplicación el catálogo de equipos y partes, el control de acceso y una API REST sencilla que demuestra la comunicación entre cliente y servidor. La persistencia JSON mantiene el proyecto ligero y fácil de ejecutar durante la demostración académica.

## Requerimientos funcionales

- **RF-01. Registro:** crear una cuenta con nombre, correo electrónico y contraseña. El rol inicial siempre es `usuario global`; un registro público no puede otorgarse privilegios administrativos.
- **RF-02. Inicio de sesión:** validar correo y contraseña y presentar los datos del usuario autenticado.
- **RF-03. Roles:** diferenciar `administrador` y `usuario global`. El administrador gestiona inventario y usuarios; el usuario global consulta el inventario, solicita pedidos, consulta artículos y gestiona su perfil.
- **RF-04. Inventario:** listar, buscar y filtrar computadores y repuestos por nombre, SKU, marca y categoría. Crear, editar y eliminar registros requiere administrador.
- **RF-05. Campos del artículo:** código/SKU único, nombre, categoría, marca, precio, existencias y estado.
- **RF-06. Pedidos:** permitir a usuarios autenticados solicitar productos activos del inventario, contar las unidades solicitadas y validar las existencias al enviar; al confirmar, descuenta el stock, queda visible en la bandeja del administrador y puede consultarse por su número con actualización automática del estado.
- **RF-07. Usuarios:** el administrador consulta, crea, edita y elimina cuentas desde Configuración. Las solicitudes se realizan con `fetch`.
- **RF-08. APIREST:** consumir el endpoint propio `GET /api/articles` con `fetch` y mostrar su respuesta.
- **RF-09. Artículos:** presentar las publicaciones tecnológicas obtenidas desde la API.
- **RF-10. Contraseña:** cambiar la clave comprobando la contraseña actual y la confirmación de la nueva.
- **RF-11. Recuperación:** solicitar por correo un enlace de un solo uso (válido 30 minutos) para establecer una contraseña nueva.
- **RF-12. Sesión:** cerrar sesión y mostrar un mensaje de despedida.
- **RF-13. Cabecera:** mantener visible el logo, nombre, correo/rol y fecha/hora local mientras haya sesión autenticada.

## Requerimientos no funcionales

- **RNF-01. Usabilidad:** navegación clara, mensajes de éxito/error y formularios con validación.
- **RNF-02. Adaptabilidad:** interfaz responsive para móvil y escritorio.
- **RNF-03. Seguridad:** hash de contraseñas con `scrypt`, comparación segura, token de sesión aleatorio, verificación de permisos en el servidor, validación de datos y protección de la cuenta del último administrador.
- **RNF-04. Persistencia:** conservar datos entre reinicios en `data/db.json`, generado localmente.
- **RNF-05. Mantenibilidad:** separar vistas, estilos, cliente API y servidor; documentar endpoints.
- **RNF-06. Compatibilidad:** Node.js 20 o superior y navegador moderno con soporte para ES Modules, `fetch` y `localStorage`.

## Estructura del proyecto

```text
norwich/
├── assets/
│   ├── css/
│   │   └── styles.css       # Tema Norwich: oscuro, neón y responsive
│   └── js/
│       ├── api.js           # Cliente fetch y token de sesión
│       └── app.js           # Login, navegación, vistas y CRUD
├── data/
│   ├── .gitkeep
│   └── db.json              # Se crea al iniciar; no subir a Git
├── docs/
│   └── API.md               # Rutas, roles y ejemplos de la API REST
├── tests/
│   └── server.test.js       # Prueba de API, roles e inventario
├── .env.example             # Configuración de demostración
├── .gitignore
├── index.html               # Estructura HTML5
├── package-lock.json
├── package.json
├── README.md
└── server.js                # API REST, persistencia JSON y servidor estático
```

### Buenas prácticas para GitHub

1. Crear un repositorio privado o público autorizado por el grupo, por ejemplo `norwich-inventory-uts`.
2. Subir fuentes, documentación y pruebas; no subir contraseñas reales, tokens, `.env`, `node_modules/` ni `data/db.json`.
3. Mantener `main` estable y trabajar en ramas cortas (`feat/inventario-crud`, `docs/guia-sustentacion`).
4. Usar commits descriptivos y revisar los cambios del compañero antes de integrar.
5. Crear issues para tareas y registrar capturas o el enlace de despliegue en el README si el docente lo solicita.
6. Configurar el repositorio para que ambos estudiantes puedan colaborar; añadir nombres reales y acordar quién presenta cada módulo.

## Instalación y ejecución local

**Requisitos:** Node.js 20+ y npm. Instala Nodemailer para habilitar el envío SMTP:

```bash
git clone <URL_DEL_REPOSITORIO>
cd norwich
cp .env.example .env
npm install
npm start
```

Abrir [http://localhost:3000](http://localhost:3000). `data/db.json` se crea en el primer inicio y se siembra con una cuenta de demostración, algunos productos y publicaciones.

**Cuenta inicial de demostración (solo desarrollo local):**

```text
Correo: admin@norwich.local
Clave:  Norwich2026!
```

Cambiar la contraseña de demostración al comenzar la presentación. Para establecer otra cuenta inicial, editar `.env` con `ADMIN_EMAIL` y `ADMIN_PASSWORD` **antes del primer inicio**. El servidor solo crea el administrador inicial si todavía no existe uno.

### Activar recuperación por correo

La pantalla de acceso incluye **¿Olvidaste tu contraseña?**. Para enviar mensajes reales, configura una cuenta SMTP en `.env` (por ejemplo, un proveedor de correo que permita SMTP) y establece `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER` y `SMTP_PASS`. `SMTP_FROM` debe ser una dirección autorizada por el proveedor. Ajusta `APP_URL` a la dirección desde la que se abre Norwich y reinicia `npm start`. Si usas Gmail, configura una contraseña de aplicación en tu cuenta; no uses ni compartas tu contraseña normal.

Sin SMTP, la recuperación funciona para probar localmente: escribe el correo de la cuenta y busca el enlace en la terminal donde corre `npm start`. El enlace vence en 30 minutos, solo puede utilizarse una vez y nunca se muestra en la respuesta pública del API. No publiques credenciales SMTP ni subas `.env` a GitHub.

Para desarrollo con reinicio automático: `npm run dev`. Para ejecutar las pruebas: `npm test`.

## Persistencia y seguridad

Se eligió una base documental JSON propia: `users`, `items` y `articles` son arreglos de documentos y se guardan en `data/db.json`. El backend es la autoridad para los roles y permisos; ocultar botones en el navegador es solo una mejora de interfaz, no un control de seguridad.

Las contraseñas se almacenan como derivaciones `scrypt` con sal aleatoria, nunca en texto claro. Los tokens de recuperación son aleatorios, se persiste solo su hash y vencen en 30 minutos; cada enlace se invalida después de usarse. El endpoint de recuperación devuelve el mismo mensaje exista o no el correo y limita las solicitudes por IP. Los tokens de sesión vencen a las 8 horas, se guardan en `localStorage` del navegador y las sesiones viven en memoria del proceso, por lo que cerrar/reiniciar el servidor invalida las sesiones. Para desplegar en Internet se requiere HTTPS, secretos y base de datos gestionados, límites de intentos, política de respaldo y controles adicionales. Esta versión está pensada para evaluación local, no es un servicio de producción.

La cuenta creada desde el registro siempre tiene rol `usuario global`; la asignación del rol `administrador` se hace únicamente desde Configuración por un administrador autenticado. La contraseña temporal creada por un administrador se debe entregar por un canal seguro y cambiar en el primer acceso.

## API REST

La interfaz consume la API del mismo proyecto usando `fetch`. Las rutas protegidas requieren el encabezado `Authorization: Bearer <token>`. La referencia completa y ejemplos están en [docs/API.md](./docs/API.md).

## Diagnóstico del `index.html` recibido

El archivo de entrada que estaba disponible junto al entorno era una captura HTML de la página de Google (título y contenido de Google), no una página Norwich. No contenía identidad, estructura de inventario ni IDs de la aplicación para corregir. Para evitar reemplazar una fuente personal que no corresponde al proyecto, se construyó un `index.html` limpio en la carpeta Norwich, con IDs únicos, estructura HTML5, Bootstrap 5 y estilos propios. No se reutilizó contenido de la captura.

## Guía breve de sustentación

1. **Presentación (30 s):** problema, objetivo de Norwich y participación de los dos integrantes.
2. **Tecnologías (30 s):** mostrar la estructura del repositorio y explicar HTML5, Bootstrap/CSS, módulos JavaScript, API REST propia y almacenamiento JSON.
3. **Acceso y perfiles (1 min):** ingresar como administrador; explicar el hash de clave y cómo el registro asigna `usuario global`. Crear una cuenta de prueba y mostrar los permisos de solo lectura.
4. **Inventario (1 min):** filtrar equipos/repuestos; crear un SKU; editar precio/stock; eliminar el registro de prueba; verificar que persiste al recargar.
5. **Usuarios y seguridad (1 min):** Configuración, cambio de rol, restricción de autoeliminación/último administrador y cambio de contraseña.
6. **API y artículos (1 min):** abrir APIREST, consultar `GET /api/articles`, explicar `fetch`, JSON y documentación de [docs/API.md](./docs/API.md); mostrar Artículos.
7. **Cierre (20 s):** cerrar sesión y comentar limitaciones y mejoras futuras (MongoDB, despliegue HTTPS y restablecimiento de clave).

**Reparto sugerido:** estudiante 1 presenta interfaz, catálogo y CRUD; estudiante 2 presenta API, persistencia, autenticación, permisos y pruebas. Ambos explican los objetivos y responden preguntas.
