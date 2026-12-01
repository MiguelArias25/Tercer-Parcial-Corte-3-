const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { createServer } = require("../server");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "norwich-test-"));
let resetEmail;
const server = createServer({
  dbPath: path.join(temporaryDirectory, "db.json"),
  adminEmail: "admin@test.local",
  adminPassword: "AdminClave2026!",
  sendResetEmail: async (message) => { resetEmail = message; },
});
let baseUrl;

before(async () => {
  await server.initialize();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

async function request(endpoint, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}/api${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, payload: await response.json() };
}

test("authenticates, enforces roles and persists inventory changes", async () => {
  const adminLogin = await request("/auth/login", {
    method: "POST",
    body: { email: "admin@test.local", password: "AdminClave2026!" },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.payload.token;
  assert.equal(adminLogin.payload.user.role, "administrador");
  assert.equal("passwordHash" in adminLogin.payload.user, false);

  const registered = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Usuario Norwich",
      email: "persona@example.com",
      password: "ClaveUsuario2026!",
      role: "administrador",
    },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.payload.user.role, "usuario global");

  const userLogin = await request("/auth/login", {
    method: "POST",
    body: { email: "persona@example.com", password: "ClaveUsuario2026!" },
  });
  const userToken = userLogin.payload.token;
  const forbidden = await request("/items", {
    method: "POST",
    token: userToken,
    body: { sku: "TEST-001", name: "Equipo test", category: "Computadora", brand: "Norwich", price: 500, stock: 2, status: "Activo" },
  });
  assert.equal(forbidden.status, 403);

  const created = await request("/items", {
    method: "POST",
    token: adminToken,
    body: { sku: "TEST-001", name: "Equipo test", category: "Computadora", brand: "Norwich", price: 500, stock: 2, status: "Activo" },
  });
  assert.equal(created.status, 201);
  const listed = await request("/items", { token: adminToken });
  assert.ok(listed.payload.items.some((item) => item.sku === "TEST-001"));

  const order = await request("/orders", {
    method: "POST",
    token: userToken,
    body: { items: [{ itemId: listed.payload.items.find((item) => item.sku === "NOR-RAM-016").id, quantity: 2 }] },
  });
  assert.equal(order.status, 201);
  assert.equal(order.payload.order.totalQuantity, 2);
  assert.equal(order.payload.order.status, "Pendiente");
  assert.equal(order.payload.order.totalPrice, 499800);
  const trackedOrder = await request(`/orders/${order.payload.order.id}`, { token: userToken });
  assert.equal(trackedOrder.status, 200);
  assert.equal(trackedOrder.payload.order.id, order.payload.order.id);
  assert.equal(trackedOrder.payload.order.items[0].name, "Memoria DDR5 16 GB");
  assert.equal(trackedOrder.payload.order.items[0].quantity, 2);
  const trackedByShortReference = await request(`/orders/${order.payload.order.id.slice(0, 8)}`, { token: userToken });
  assert.equal(trackedByShortReference.status, 200);
  assert.equal(trackedByShortReference.payload.order.id, order.payload.order.id);
  const changedOrderStatus = await request(`/orders/${order.payload.order.id}`, {
    method: "PUT",
    token: adminToken,
    body: { status: "En preparación" },
  });
  assert.equal(changedOrderStatus.status, 200);
  const updatedTracking = await request(`/orders/${order.payload.order.id}`, { token: userToken });
  assert.equal(updatedTracking.payload.order.status, "En preparación");
  const invalidOrderStatus = await request(`/orders/${order.payload.order.id}`, {
    method: "PUT",
    token: adminToken,
    body: { status: "En camino" },
  });
  assert.equal(invalidOrderStatus.status, 400);
  const forbiddenStatusChange = await request(`/orders/${order.payload.order.id}`, {
    method: "PUT",
    token: userToken,
    body: { status: "Entregado" },
  });
  assert.equal(forbiddenStatusChange.status, 403);
  const cancelledOrder = await request(`/orders/${order.payload.order.id}`, {
    method: "PUT",
    token: adminToken,
    body: { status: "Cancelado" },
  });
  assert.equal(cancelledOrder.status, 200);
  const stockAfterCancellation = await request("/items", { token: userToken });
  assert.equal(stockAfterCancellation.payload.items.find((item) => item.sku === "NOR-RAM-016").stock, 24);
  const reactivatedOrder = await request(`/orders/${order.payload.order.id}`, {
    method: "PUT",
    token: adminToken,
    body: { status: "En preparación" },
  });
  assert.equal(reactivatedOrder.status, 200);
  const savedDatabase = JSON.parse(fs.readFileSync(path.join(temporaryDirectory, "db.json"), "utf8"));
  assert.equal(savedDatabase.orders[0].userId, userLogin.payload.user.id);
  const stockAfterOrder = await request("/items", { token: userToken });
  assert.equal(stockAfterOrder.payload.items.find((item) => item.sku === "NOR-RAM-016").stock, 22);
  const concurrentOrders = await Promise.all([1, 2].map(() => request("/orders", {
    method: "POST",
    token: userToken,
    body: { items: [{ itemId: listed.payload.items.find((item) => item.sku === "NOR-RAM-016").id, quantity: 15 }] },
  })));
  assert.deepEqual(concurrentOrders.map((result) => result.status).sort(), [201, 409]);
  const stockAfterConcurrentOrders = await request("/items", { token: userToken });
  assert.equal(stockAfterConcurrentOrders.payload.items.find((item) => item.sku === "NOR-RAM-016").stock, 7);
  const receivedOrders = await request("/orders", { token: adminToken });
  assert.equal(receivedOrders.status, 200);
  assert.equal(receivedOrders.payload.orders[0].customerName, "Usuario Norwich");
  const hiddenOrders = await request("/orders", { token: userToken });
  assert.equal(hiddenOrders.status, 403);
  const unavailableOrder = await request("/orders", {
    method: "POST",
    token: userToken,
    body: { items: [{ itemId: listed.payload.items.find((item) => item.sku === "NOR-RAM-016").id, quantity: 25 }] },
  });
  assert.equal(unavailableOrder.status, 409);

  const changedPassword = await request("/auth/password", {
    method: "PUT",
    token: userToken,
    body: { currentPassword: "ClaveUsuario2026!", newPassword: "ClaveNueva2026!" },
  });
  assert.equal(changedPassword.status, 200);
  const oldPasswordLogin = await request("/auth/login", {
    method: "POST",
    body: { email: "persona@example.com", password: "ClaveUsuario2026!" },
  });
  assert.equal(oldPasswordLogin.status, 401);

  const recoveryRequest = await request("/auth/forgot-password", {
    method: "POST",
    body: { email: "persona@example.com" },
  });
  const unknownAccountRequest = await request("/auth/forgot-password", {
    method: "POST",
    body: { email: "no-existe@example.com" },
  });
  assert.equal(recoveryRequest.status, 200);
  assert.equal(recoveryRequest.payload.message, unknownAccountRequest.payload.message);
  assert.equal("token" in recoveryRequest.payload, false);
  assert.equal(resetEmail.to, "persona@example.com");
  const listedUsers = await request("/users", { token: adminToken });
  const publicRegisteredUser = listedUsers.payload.users.find((user) => user.email === "persona@example.com");
  assert.equal("passwordResetHash" in publicRegisteredUser, false);
  assert.equal("passwordResetExpiresAt" in publicRegisteredUser, false);

  const recoveryToken = new URLSearchParams(new URL(resetEmail.link).hash.slice(1)).get("reset");
  assert.ok(recoveryToken);
  const recovered = await request("/auth/reset-password", {
    method: "POST",
    body: { token: recoveryToken, newPassword: "ClaveRecuperada2026!" },
  });
  assert.equal(recovered.status, 200);
  const revokedSession = await request("/auth/me", { token: userToken });
  assert.equal(revokedSession.status, 401);
  const reusedLink = await request("/auth/reset-password", {
    method: "POST",
    body: { token: recoveryToken, newPassword: "OtraClave2026!" },
  });
  assert.equal(reusedLink.status, 400);
  const recoveredLogin = await request("/auth/login", {
    method: "POST",
    body: { email: "persona@example.com", password: "ClaveRecuperada2026!" },
  });
  assert.equal(recoveredLogin.status, 200);
});
