# API REST de Norwich

API privada de la aplicación, implementada en `server.js` con módulos nativos de Node.js. El cliente la consume mediante `fetch`. Todas las rutas, excepto registro e inicio de sesión, requieren `Authorization: Bearer <token>`. Las rutas de administración exigen además el rol `administrador`.

Las respuestas son JSON. En caso de error se devuelve `{ "error": "mensaje" }` con un código HTTP 4xx/5xx.

## Autenticación

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| POST | `/api/auth/register` | Público | Registrar nombre, correo y contraseña; el rol siempre se asigna a `usuario global`. |
| POST | `/api/auth/login` | Público | Validar correo/clave; devuelve token y usuario sin hash. |
| GET | `/api/auth/me` | Usuario autenticado | Consultar la cuenta asociada al token. |
| POST | `/api/auth/logout` | Token opcional | Invalidar el token de sesión actual. |
| PUT | `/api/auth/password` | Usuario autenticado | Cambiar clave verificando contraseña actual. |
| POST | `/api/auth/forgot-password` | Público | Solicitar enlace de recuperación; la respuesta no revela si el correo existe. |
| POST | `/api/auth/reset-password` | Público con token | Definir una nueva clave con un enlace de un solo uso, válido por 30 minutos. |

Ejemplo de registro:

```js
const response = await fetch("/api/auth/register", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Ana Pérez",
    email: "ana@example.com",
    password: "ClaveSegura2026",
    role: "administrador"
  })
});
```

Aunque el cliente envíe `administrador`, el servidor fuerza el rol `usuario global`.

## Recuperación de contraseña

El cliente envía `POST /api/auth/forgot-password` con `{ "email": "persona@example.com" }`. Siempre recibe el mismo mensaje para evitar revelar si una cuenta está registrada. Se aceptan hasta cinco solicitudes por IP en 15 minutos. Si existe, se crea un token aleatorio; solo su hash y la fecha de vencimiento se guardan en la base. El enlace contiene el token en el fragmento (`/#reset=...`), que no se envía en solicitudes HTTP normales.

Con SMTP configurado, el servidor envía el enlace al correo de la cuenta. Sin SMTP (modo de desarrollo), el enlace se imprime en la terminal de `npm start`; no se devuelve en la respuesta API. Luego el formulario envía `POST /api/auth/reset-password` con `{ "token": "...", "newPassword": "..." }`. Un token expirado o reutilizado se rechaza.

## Inventario

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/items?q=texto&category=Repuesto` | Usuario autenticado | Consultar y filtrar por SKU, nombre, marca y categoría. |
| POST | `/api/items` | Administrador | Crear equipo/repuesto. |
| PUT | `/api/items/:id` | Administrador | Editar un artículo. |
| DELETE | `/api/items/:id` | Administrador | Eliminar un artículo. |

Documento de inventario: `{ "sku", "name", "category", "brand", "price", "stock", "status" }`. `category` acepta `Computadora` o `Repuesto`; SKU no puede repetirse; precio y existencias no pueden ser negativos.

## Pedidos

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| POST | `/api/orders` | Usuario autenticado | Crear una solicitud con productos activos y cantidades que no superen el stock actual. |
| GET | `/api/orders` | Administrador | Consultar los pedidos recibidos, del más reciente al más antiguo. |
| GET | `/api/orders/:id` | Propietario o administrador | Consultar el detalle y estado actual por el número completo o un prefijo de 8 a 24 caracteres. |
| PUT | `/api/orders/:id` | Administrador | Actualizar el estado del pedido. Acepta `Pendiente`, `En preparación`, `Listo para entrega`, `Entregado` o `Cancelado`. |

Ejemplo de cuerpo:

```json
{
  "items": [
    { "itemId": "id-del-articulo", "quantity": 2 }
  ]
}
```

La respuesta incluye el número del pedido, los productos solicitados, las unidades y el valor total. El pedido queda en estado `Pendiente` y las unidades se descuentan del inventario en la misma operación. Los pedidos concurrentes se validan contra las existencias actualizadas para evitar vender más unidades de las disponibles. Si un producto ya no está activo o no tiene stock suficiente, la API responde `409`. Al cambiar el estado a `Cancelado`, las unidades se devuelven al inventario; para reactivar el pedido se vuelven a validar y descontar.
En la sección **Seguimiento**, el propietario puede pegar el número completo o un prefijo de 8 a 24 caracteres; la página lo consulta automáticamente al pegar y vuelve a actualizar el estado cada 10 segundos. Si el prefijo coincide con más de un pedido, debe usar el número completo. Los cambios de estado realizados por un administrador se reflejan en la siguiente actualización.

## Usuarios

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/users` | Administrador | Listar cuentas sin exponer hashes. |
| POST | `/api/users` | Administrador | Crear cuenta indicando nombre, correo, contraseña y rol. |
| PUT | `/api/users/:id` | Administrador | Editar nombre, correo y rol. |
| DELETE | `/api/users/:id` | Administrador | Eliminar cuenta; no permite eliminarse a sí mismo ni borrar al último administrador. |

## Artículos (servicio consumido por APIREST y Artículos)

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| GET | `/api/articles` | Usuario autenticado | Consultar publicaciones sembradas en el archivo JSON. |

Ejemplo de consulta desde el navegador:

```js
const response = await fetch("/api/articles", {
  headers: { Authorization: `Bearer ${token}` }
});
if (!response.ok) throw new Error("Error consultando artículos");
const { articles } = await response.json();
```

## Códigos HTTP usados

- `200`: operación correcta.
- `201`: registro creado.
- `400`: datos inválidos o regla de negocio incumplida.
- `401`: sesión ausente o credenciales incorrectas.
- `403`: rol insuficiente.
- `404`: ruta o registro inexistente.
- `409`: correo o SKU duplicado.
