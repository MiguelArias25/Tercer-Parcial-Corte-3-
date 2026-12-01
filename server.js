const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const {
  createHash,
  randomBytes,
  scrypt: scryptCallback,
  timingSafeEqual,
} = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(scryptCallback);
const ROOT = __dirname;
const DEFAULT_DB = path.join(ROOT, "data", "db.json");
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};
const sessions = new Map();
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function loadEnvironment() {
  const envPath = path.join(ROOT, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#") || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

loadEnvironment();

function publicUser(user) {
  const {
    passwordHash,
    passwordResetHash,
    passwordResetExpiresAt,
    ...safeUser
  } = user;
  return safeUser;
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string" || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(Object.assign(new Error("La solicitud es demasiado grande."), { status: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error("El cuerpo debe ser JSON válido."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateItem(input) {
  const item = {
    sku: String(input.sku || "").trim().toUpperCase(),
    name: String(input.name || "").trim(),
    category: String(input.category || "").trim(),
    brand: String(input.brand || "").trim(),
    price: Number(input.price),
    stock: Number(input.stock),
    status: String(input.status || "Activo"),
  };
  if (!item.sku || !item.name || !item.brand || !["Computadora", "Repuesto"].includes(item.category)) {
    throw Object.assign(new Error("Completa código, nombre, categoría y marca."), { status: 400 });
  }
  if (!Number.isFinite(item.price) || item.price < 0 || !Number.isInteger(item.stock) || item.stock < 0) {
    throw Object.assign(new Error("Precio y stock deben ser valores válidos y no negativos."), { status: 400 });
  }
  if (!["Activo", "Inactivo"].includes(item.status)) {
    throw Object.assign(new Error("El estado seleccionado no es válido."), { status: 400 });
  }
  return item;
}

function validateUser(input, { requirePassword = true } = {}) {
  const user = {
    name: String(input.name || "").trim(),
    email: normalizeEmail(input.email),
    role: String(input.role || "usuario global"),
  };
  if (user.name.length < 2 || !validEmail(user.email)) {
    throw Object.assign(new Error("Ingresa un nombre y un correo electrónico válidos."), { status: 400 });
  }
  if (!["administrador", "usuario global"].includes(user.role)) {
    throw Object.assign(new Error("El rol seleccionado no es válido."), { status: 400 });
  }
  if (requirePassword && (typeof input.password !== "string" || input.password.length < 8)) {
    throw Object.assign(new Error("La contraseña debe tener al menos 8 caracteres."), { status: 400 });
  }
  return user;
}

function createResetMailer(options) {
  if (options.sendResetEmail) return options.sendResetEmail;

  const host = process.env.SMTP_HOST;
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.SMTP_FROM;
  const username = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !from || !username || !password) {
    throw new Error("Configura SMTP_PORT, SMTP_FROM, SMTP_USER y SMTP_PASS para habilitar el correo.");
  }

  const transporter = require("nodemailer").createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user: username, pass: password },
  });
  return ({ to, link }) => transporter.sendMail({
    from,
    to,
    subject: "Recupera tu contraseña de Norwich",
    text: `Recibimos una solicitud para cambiar la contraseña de tu cuenta Norwich.\n\nAbre este enlace antes de 30 minutos:\n${link}\n\nSi no solicitaste este cambio, ignora este correo.`,
    html: `<p>Recibimos una solicitud para cambiar la contraseña de tu cuenta Norwich.</p><p><a href="${link}">Crear una nueva contraseña</a></p><p>El enlace vence en 30 minutos. Si no solicitaste este cambio, ignora este correo.</p>`,
  });
}

function createServer(options = {}) {
  const dbPath = path.resolve(options.dbPath || process.env.DB_PATH || DEFAULT_DB);
  const resetMailer = createResetMailer(options);
  const resetRequestsByIp = new Map();
  const configuredAppUrl = options.appUrl || process.env.APP_URL || "http://localhost:3000";
  const parsedAppUrl = new URL(configuredAppUrl);
  if (!["http:", "https:"].includes(parsedAppUrl.protocol)) {
    throw new Error("APP_URL debe usar HTTP o HTTPS.");
  }
  const appOrigin = parsedAppUrl.origin;
  let inventoryMutationQueue = Promise.resolve();
  function serializeInventoryMutation(operation) {
    const result = inventoryMutationQueue.then(operation, operation);
    inventoryMutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify({ users: [], items: [], articles: [] }, null, 2));
  }

  function readDb() {
    const data = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    return {
      users: Array.isArray(data.users) ? data.users : [],
      items: Array.isArray(data.items) ? data.items : [],
      articles: Array.isArray(data.articles) ? data.articles : [],
      orders: Array.isArray(data.orders) ? data.orders : [],
    };
  }

  function writeDb(data) {
    const temporaryPath = `${dbPath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(data, null, 2));
    fs.renameSync(temporaryPath, dbPath);
  }

  async function ensureAdmin() {
    const email = normalizeEmail(options.adminEmail || process.env.ADMIN_EMAIL || "admin@norwich.local");
    const password = options.adminPassword || process.env.ADMIN_PASSWORD || "Norwich2026!";
    const db = readDb();
    if (!db.users.some((user) => user.role === "administrador")) {
      const admin = validateUser({ name: "Administración Norwich", email, role: "administrador", password });
      db.users.push({
        id: randomBytes(12).toString("hex"),
        ...admin,
        passwordHash: await hashPassword(password),
        createdAt: new Date().toISOString(),
      });
      writeDb(db);
    }
    if (db.items.length === 0) {
      db.items = [
        { id: randomBytes(12).toString("hex"), sku: "NOR-PC-001", name: "Laptop gaming RTX 4060", category: "Computadora", brand: "ASUS", price: 4299900, stock: 8, status: "Activo" },
        { id: randomBytes(12).toString("hex"), sku: "NOR-RAM-016", name: "Memoria DDR5 16 GB", category: "Repuesto", brand: "Kingston", price: 249900, stock: 24, status: "Activo" },
        { id: randomBytes(12).toString("hex"), sku: "NOR-SSD-001", name: "SSD NVMe 1 TB", category: "Repuesto", brand: "Western Digital", price: 389900, stock: 0, status: "Inactivo" },
      ];
      writeDb(db);
    }
    if (db.articles.length === 0) {
      db.articles = [
        { id: randomBytes(12).toString("hex"), title: "Cómo elegir tu primer PC gamer", category: "Guía de compra", excerpt: "Procesador, tarjeta gráfica y memoria: conoce los componentes que más impactan tu experiencia.", publishedAt: new Date().toISOString() },
        { id: randomBytes(12).toString("hex"), title: "¿Cuándo conviene actualizar a un SSD NVMe?", category: "Tecnología", excerpt: "Descubre las diferencias entre SSD SATA y NVMe para renovar tu equipo.", publishedAt: new Date().toISOString() },
        { id: randomBytes(12).toString("hex"), title: "Cuidados básicos para prolongar la vida de tu computador", category: "Mantenimiento", excerpt: "Buenas prácticas de limpieza, ventilación y respaldo para cuidar tus dispositivos.", publishedAt: new Date().toISOString() },
      ];
      writeDb(db);
    }
  }

  function getCurrentUser(request, db) {
    const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) {
      if (session) sessions.delete(token);
      return null;
    }
    return db.users.find((user) => user.id === session.userId) || null;
  }

  async function handleApi(request, response, url) {
    const db = readDb();
    const pathname = url.pathname;
    const method = request.method;
    const currentUser = getCurrentUser(request, db);
    const requireUser = () => {
      if (!currentUser) throw Object.assign(new Error("Inicia sesión para continuar."), { status: 401 });
    };
    const requireAdmin = () => {
      requireUser();
      if (currentUser.role !== "administrador") {
        throw Object.assign(new Error("Esta acción requiere el perfil administrador."), { status: 403 });
      }
    };

    if (pathname === "/api/auth/register" && method === "POST") {
      const input = await readBody(request);
      const user = validateUser({ ...input, role: "usuario global" });
      if (db.users.some((entry) => entry.email === user.email)) {
        throw Object.assign(new Error("Ya existe una cuenta con ese correo."), { status: 409 });
      }
      const saved = { id: randomBytes(12).toString("hex"), ...user, passwordHash: await hashPassword(input.password), createdAt: new Date().toISOString() };
      db.users.push(saved);
      writeDb(db);
      sendJson(response, 201, { user: publicUser(saved) });
      return;
    }

    if (pathname === "/api/auth/forgot-password" && method === "POST") {
      const input = await readBody(request);
      const email = normalizeEmail(input.email);
      const user = db.users.find((entry) => entry.email === email);
      const requestIp = request.socket.remoteAddress || "unknown";
      const cutoff = Date.now() - 15 * 60 * 1000;
      const recentRequests = (resetRequestsByIp.get(requestIp) || []).filter((timestamp) => timestamp > cutoff);
      const allowedByRateLimit = recentRequests.length < 5;
      if (allowedByRateLimit) recentRequests.push(Date.now());
      resetRequestsByIp.set(requestIp, recentRequests);
      if (resetRequestsByIp.size > 1000) {
        for (const [ip, timestamps] of resetRequestsByIp) {
          if (!timestamps.some((timestamp) => timestamp > cutoff)) resetRequestsByIp.delete(ip);
        }
      }

      let delivery = null;
      if (user && validEmail(email) && allowedByRateLimit) {
        const resetToken = randomBytes(32).toString("hex");
        user.passwordResetHash = createHash("sha256").update(resetToken).digest("hex");
        user.passwordResetExpiresAt = Date.now() + 30 * 60 * 1000;
        writeDb(db);
        delivery = {
          userId: user.id,
          email: user.email,
          tokenHash: user.passwordResetHash,
          link: `${appOrigin}/#reset=${resetToken}`,
        };
      }
      sendJson(response, 200, {
        message: "Si el correo está registrado, recibirás instrucciones para recuperar tu contraseña.",
      });
      if (delivery) {
        setImmediate(async () => {
          try {
            if (resetMailer) {
              await resetMailer({ to: delivery.email, link: delivery.link });
            } else {
              console.info(`[RECUPERACIÓN LOCAL] Enlace de Norwich para ${delivery.email}: ${delivery.link}`);
            }
          } catch (error) {
            const latestDb = readDb();
            const latestUser = latestDb.users.find((entry) => entry.id === delivery.userId);
            if (latestUser?.passwordResetHash === delivery.tokenHash) {
              delete latestUser.passwordResetHash;
              delete latestUser.passwordResetExpiresAt;
              writeDb(latestDb);
            }
            console.error("No se pudo enviar el correo de recuperación:", error.message);
          }
        });
      }
      return;
    }

    if (pathname === "/api/auth/reset-password" && method === "POST") {
      const input = await readBody(request);
      const resetToken = String(input.token || "");
      const tokenHash = createHash("sha256").update(resetToken).digest("hex");
      const user = db.users.find((entry) => entry.passwordResetHash === tokenHash);
      if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < Date.now()) {
        throw Object.assign(new Error("El enlace venció o ya fue utilizado. Solicita uno nuevo."), { status: 400 });
      }
      if (typeof input.newPassword !== "string" || input.newPassword.length < 8) {
        throw Object.assign(new Error("La nueva contraseña debe tener al menos 8 caracteres."), { status: 400 });
      }
      user.passwordHash = await hashPassword(input.newPassword);
      delete user.passwordResetHash;
      delete user.passwordResetExpiresAt;
      for (const [sessionToken, session] of sessions) {
        if (session.userId === user.id) sessions.delete(sessionToken);
      }
      writeDb(db);
      sendJson(response, 200, { message: "Contraseña recuperada. Ya puedes iniciar sesión." });
      return;
    }

    if (pathname === "/api/auth/login" && method === "POST") {
      const input = await readBody(request);
      const user = db.users.find((entry) => entry.email === normalizeEmail(input.email));
      if (!user || !(await verifyPassword(String(input.password || ""), user.passwordHash))) {
        throw Object.assign(new Error("Correo o contraseña incorrectos."), { status: 401 });
      }
      const token = randomBytes(32).toString("hex");
      sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
      sendJson(response, 200, { token, user: publicUser(user) });
      return;
    }

    if (pathname === "/api/auth/me" && method === "GET") {
      requireUser();
      sendJson(response, 200, { user: publicUser(currentUser) });
      return;
    }

    if (pathname === "/api/auth/logout" && method === "POST") {
      const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
      sessions.delete(token);
      sendJson(response, 200, { message: "Sesión cerrada." });
      return;
    }

    if (pathname === "/api/auth/password" && method === "PUT") {
      requireUser();
      const input = await readBody(request);
      if (!(await verifyPassword(String(input.currentPassword || ""), currentUser.passwordHash))) {
        throw Object.assign(new Error("La contraseña actual no coincide."), { status: 400 });
      }
      if (typeof input.newPassword !== "string" || input.newPassword.length < 8) {
        throw Object.assign(new Error("La nueva contraseña debe tener al menos 8 caracteres."), { status: 400 });
      }
      currentUser.passwordHash = await hashPassword(input.newPassword);
      delete currentUser.passwordResetHash;
      delete currentUser.passwordResetExpiresAt;
      writeDb(db);
      sendJson(response, 200, { message: "Contraseña actualizada correctamente." });
      return;
    }

    if (pathname === "/api/items" && method === "GET") {
      requireUser();
      const search = (url.searchParams.get("q") || "").toLowerCase();
      const category = url.searchParams.get("category");
      const items = db.items.filter((item) => {
        const matchesText = [item.sku, item.name, item.brand].some((value) => String(value).toLowerCase().includes(search));
        return matchesText && (!category || item.category === category);
      });
      sendJson(response, 200, { items });
      return;
    }

    if (pathname === "/api/orders" && method === "GET") {
      requireAdmin();
      sendJson(response, 200, { orders: db.orders.slice().reverse() });
      return;
    }

    if (pathname === "/api/orders" && method === "POST") {
      requireUser();
      const input = await readBody(request);
      await serializeInventoryMutation(() => {
        const latestDb = readDb();
        const orderUser = latestDb.users.find((user) => user.id === currentUser.id);
        if (!orderUser) throw Object.assign(new Error("Inicia sesión para continuar."), { status: 401 });
        if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 50) {
          throw Object.assign(new Error("Agrega entre 1 y 50 productos al pedido."), { status: 400 });
        }
        const seenItemIds = new Set();
        const requestedItems = input.items.map((entry) => {
          const itemId = String(entry.itemId || "");
          const quantity = Number(entry.quantity);
          if (!itemId || seenItemIds.has(itemId) || !Number.isInteger(quantity) || quantity < 1) {
            throw Object.assign(new Error("Cada producto debe ser único y tener una cantidad entera mayor que cero."), { status: 400 });
          }
          seenItemIds.add(itemId);
          const item = latestDb.items.find((candidate) => candidate.id === itemId);
          if (!item || item.status !== "Activo") {
            throw Object.assign(new Error("Uno de los productos ya no está disponible."), { status: 409 });
          }
          if (quantity > item.stock) {
            throw Object.assign(new Error(`Stock insuficiente para ${item.name}: quedan ${item.stock} unidades.`), { status: 409 });
          }
          return {
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            quantity,
            unitPrice: item.price,
          };
        });
        const createdAt = new Date().toISOString();
        for (const requestedItem of requestedItems) {
          const inventoryItem = latestDb.items.find((item) => item.id === requestedItem.itemId);
          inventoryItem.stock -= requestedItem.quantity;
          inventoryItem.updatedAt = createdAt;
        }
        const order = {
          id: randomBytes(12).toString("hex"),
          userId: orderUser.id,
          customerName: orderUser.name,
          items: requestedItems,
          totalQuantity: requestedItems.reduce((total, item) => total + item.quantity, 0),
          totalPrice: requestedItems.reduce((total, item) => total + item.quantity * item.unitPrice, 0),
          status: "Pendiente",
          createdAt,
        };
        latestDb.orders.push(order);
        writeDb(latestDb);
        sendJson(response, 201, { order });
      });
      return;
    }

    const orderMatch = pathname.match(/^\/api\/orders\/([a-f0-9]{8,24})$/i);
    if (orderMatch && method === "GET") {
      requireUser();
      const reference = orderMatch[1].toLowerCase();
      const matches = db.orders.filter((entry) =>
        entry.id.toLowerCase().startsWith(reference)
        && (entry.userId === currentUser.id || currentUser.role === "administrador"));
      if (matches.length === 0) {
        throw Object.assign(new Error("No se encontró una solicitud asociada a ese número."), { status: 404 });
      }
      if (matches.length > 1) {
        throw Object.assign(new Error("Ese número coincide con varias solicitudes. Pega el número completo."), { status: 409 });
      }
      const [order] = matches;
      sendJson(response, 200, { order });
      return;
    }

    if (orderMatch && method === "PUT") {
      requireAdmin();
      const input = await readBody(request);
      await serializeInventoryMutation(() => {
        const latestDb = readDb();
        if (latestDb.users.find((user) => user.id === currentUser.id)?.role !== "administrador") {
          throw Object.assign(new Error("Esta acción requiere el perfil administrador."), { status: 403 });
        }
        const order = latestDb.orders.find((entry) => entry.id.toLowerCase() === orderMatch[1].toLowerCase());
        if (!order) throw Object.assign(new Error("Pedido no encontrado."), { status: 404 });
        const allowedStatuses = ["Pendiente", "En preparación", "Listo para entrega", "Entregado", "Cancelado"];
        if (!allowedStatuses.includes(input.status)) {
          throw Object.assign(new Error("El estado seleccionado para el pedido no es válido."), { status: 400 });
        }
        const timestamp = new Date().toISOString();
        if (input.status === "Cancelado" && order.status !== "Cancelado") {
          for (const requestedItem of order.items) {
            const inventoryItem = latestDb.items.find((item) => item.id === requestedItem.itemId);
            if (inventoryItem) {
              inventoryItem.stock += requestedItem.quantity;
              inventoryItem.updatedAt = timestamp;
            }
          }
        } else if (order.status === "Cancelado" && input.status !== "Cancelado") {
          const inventoryItems = order.items.map((requestedItem) => {
            const inventoryItem = latestDb.items.find((item) =>
              item.id === requestedItem.itemId && item.status === "Activo");
            if (!inventoryItem || inventoryItem.stock < requestedItem.quantity) {
              throw Object.assign(new Error(`No hay existencias suficientes para reactivar el pedido: ${requestedItem.name}.`), { status: 409 });
            }
            return { inventoryItem, quantity: requestedItem.quantity };
          });
          for (const { inventoryItem, quantity } of inventoryItems) {
            inventoryItem.stock -= quantity;
            inventoryItem.updatedAt = timestamp;
          }
        }
        order.status = input.status;
        order.updatedAt = timestamp;
        writeDb(latestDb);
        sendJson(response, 200, { order });
      });
      return;
    }

    if (pathname === "/api/items" && method === "POST") {
      requireAdmin();
      const item = validateItem(await readBody(request));
      await serializeInventoryMutation(() => {
        const latestDb = readDb();
        if (latestDb.users.find((user) => user.id === currentUser.id)?.role !== "administrador") {
          throw Object.assign(new Error("Esta acción requiere el perfil administrador."), { status: 403 });
        }
        if (latestDb.items.some((entry) => entry.sku === item.sku)) {
          throw Object.assign(new Error("Ya existe un artículo con ese código/SKU."), { status: 409 });
        }
        const saved = { id: randomBytes(12).toString("hex"), ...item, createdAt: new Date().toISOString() };
        latestDb.items.push(saved);
        writeDb(latestDb);
        sendJson(response, 201, { item: saved });
      });
      return;
    }

    const itemMatch = pathname.match(/^\/api\/items\/([a-f0-9]+)$/);
    if (itemMatch && ["PUT", "DELETE"].includes(method)) {
      requireAdmin();
      const item = method === "PUT" ? validateItem(await readBody(request)) : null;
      await serializeInventoryMutation(() => {
        const latestDb = readDb();
        if (latestDb.users.find((user) => user.id === currentUser.id)?.role !== "administrador") {
          throw Object.assign(new Error("Esta acción requiere el perfil administrador."), { status: 403 });
        }
        const index = latestDb.items.findIndex((entry) => entry.id === itemMatch[1]);
        if (index < 0) throw Object.assign(new Error("Artículo no encontrado."), { status: 404 });
        if (method === "DELETE") {
          latestDb.items.splice(index, 1);
          writeDb(latestDb);
          sendJson(response, 200, { message: "Artículo eliminado." });
          return;
        }
        if (latestDb.items.some((entry) => entry.sku === item.sku && entry.id !== itemMatch[1])) {
          throw Object.assign(new Error("Ya existe otro artículo con ese código/SKU."), { status: 409 });
        }
        latestDb.items[index] = { ...latestDb.items[index], ...item, updatedAt: new Date().toISOString() };
        writeDb(latestDb);
        sendJson(response, 200, { item: latestDb.items[index] });
      });
      return;
    }

    if (pathname === "/api/users" && method === "GET") {
      requireAdmin();
      sendJson(response, 200, { users: db.users.map(publicUser) });
      return;
    }

    if (pathname === "/api/users" && method === "POST") {
      requireAdmin();
      const input = await readBody(request);
      const user = validateUser(input);
      if (db.users.some((entry) => entry.email === user.email)) {
        throw Object.assign(new Error("Ya existe una cuenta con ese correo."), { status: 409 });
      }
      const saved = { id: randomBytes(12).toString("hex"), ...user, passwordHash: await hashPassword(input.password), createdAt: new Date().toISOString() };
      db.users.push(saved);
      writeDb(db);
      sendJson(response, 201, { user: publicUser(saved) });
      return;
    }

    const userMatch = pathname.match(/^\/api\/users\/([a-f0-9]+)$/);
    if (userMatch && ["PUT", "DELETE"].includes(method)) {
      requireAdmin();
      const index = db.users.findIndex((entry) => entry.id === userMatch[1]);
      if (index < 0) throw Object.assign(new Error("Usuario no encontrado."), { status: 404 });
      const target = db.users[index];
      if (method === "DELETE") {
        if (target.id === currentUser.id) {
          throw Object.assign(new Error("No puedes eliminar tu propia cuenta mientras tienes la sesión activa."), { status: 400 });
        }
        if (target.role === "administrador" && db.users.filter((user) => user.role === "administrador").length === 1) {
          throw Object.assign(new Error("No puedes eliminar al último administrador."), { status: 400 });
        }
        db.users.splice(index, 1);
        for (const [token, session] of sessions) {
          if (session.userId === target.id) sessions.delete(token);
        }
        writeDb(db);
        sendJson(response, 200, { message: "Usuario eliminado." });
        return;
      }
      const input = await readBody(request);
      const user = validateUser(input, { requirePassword: false });
      if (db.users.some((entry) => entry.email === user.email && entry.id !== target.id)) {
        throw Object.assign(new Error("Ya existe una cuenta con ese correo."), { status: 409 });
      }
      if (target.id === currentUser.id && user.role !== target.role) {
        throw Object.assign(new Error("No puedes cambiar tu propio rol."), { status: 400 });
      }
      if (target.role === "administrador" && user.role !== "administrador" && db.users.filter((entry) => entry.role === "administrador").length === 1) {
        throw Object.assign(new Error("Debe existir al menos un administrador."), { status: 400 });
      }
      db.users[index] = { ...target, ...user, updatedAt: new Date().toISOString() };
      if (user.email !== target.email) {
        delete db.users[index].passwordResetHash;
        delete db.users[index].passwordResetExpiresAt;
      }
      writeDb(db);
      sendJson(response, 200, { user: publicUser(db.users[index]) });
      return;
    }

    if (pathname === "/api/articles" && method === "GET") {
      requireUser();
      sendJson(response, 200, { articles: db.articles });
      return;
    }

    throw Object.assign(new Error("Ruta API no encontrada."), { status: 404 });
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url);
        return;
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        sendJson(response, 405, { error: "Método no permitido." });
        return;
      }
      const requestedPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
      const filePath = path.resolve(ROOT, `.${requestedPath}`);
      if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
        sendJson(response, 403, { error: "Acceso denegado." });
        return;
      }
      fs.readFile(filePath, (error, content) => {
        if (error) {
          sendJson(response, 404, { error: "Página no encontrada." });
          return;
        }
        response.writeHead(200, {
          "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(request.method === "HEAD" ? undefined : content);
      });
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, error.status || 500, { error: error.status ? error.message : "Error interno del servidor." });
      }
    }
  });

  server.initialize = ensureAdmin;
  return server;
}

if (require.main === module) {
  const server = createServer();
  server.initialize().then(() => {
    const port = Number(process.env.PORT || 3000);
    server.listen(port, () => {
      console.log(`Norwich listo en http://localhost:${port}`);
      console.log(`Administrador de demostración: ${normalizeEmail(process.env.ADMIN_EMAIL || "admin@norwich.local")}`);
    });
  }).catch((error) => {
    console.error("No fue posible inicializar la base JSON:", error);
    process.exitCode = 1;
  });
}

module.exports = { createServer, hashPassword, verifyPassword, publicUser };
