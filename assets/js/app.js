import { api, clearToken, getToken, saveToken } from "./api.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const authScreen = $("#auth-screen");
const appScreen = $("#app-screen");
const itemDialog = $("#item-dialog");
const userDialog = $("#user-dialog");
let currentUser = null;
let items = [];
let orderCart = new Map();
let receivedOrders = [];
let currentTrackingId = "";
let trackingInterval = null;
let users = [];
let articles = [];
let recoveryToken = null;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const money = (value) => new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0,
}).format(Number(value) || 0);
const shortDate = (value) => value
  ? new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value))
  : "—";

function toast(message, type = "success") {
  const element = document.createElement("div");
  element.className = `toast-message${type === "error" ? " error" : ""}`;
  element.textContent = message;
  $("#toast-container").append(element);
  window.setTimeout(() => element.remove(), 4200);
}

function renderAuth(mode = "login", message = "") {
  authScreen.classList.remove("d-none");
  appScreen.classList.add("d-none");
  const registering = mode === "register";
  const recovering = mode === "forgot";
  const resetting = mode === "reset";
  const title = registering ? "Crea tu cuenta."
    : recovering ? "Recupera tu acceso."
      : resetting ? "Nueva contraseña."
        : "Inicia sesión.";
  const subtitle = registering ? "Registra tus datos para acceder al catálogo."
    : recovering ? "Te enviaremos instrucciones al correo asociado a tu cuenta."
      : resetting ? "Elige una contraseña segura de mínimo 8 caracteres."
        : "Ingresa tus credenciales para continuar.";
  $("#auth-form-content").innerHTML = `
    <p class="eyebrow">${registering ? "ÚNETE A NORWICH" : recovering || resetting ? "RECUPERACIÓN DE CUENTA" : "BIENVENIDO DE NUEVO"}</p>
    <h2>${title}</h2>
    <p class="auth-subtitle">${subtitle}</p>
    ${message ? `<div class="notice-card auth-error" role="alert"><span>!</span><p>${escapeHtml(message)}</p></div>` : ""}
    <form class="auth-form" id="auth-form">
      ${registering ? `<label class="form-label">Nombre completo<input class="form-control" name="name" minlength="2" maxlength="80" autocomplete="name" required></label>` : ""}
      ${!resetting ? `<label class="form-label">Correo electrónico<input class="form-control" type="email" name="email" maxlength="120" autocomplete="email" required></label>` : ""}
      ${resetting ? `
        <label class="form-label">Nueva contraseña<input class="form-control" type="password" name="newPassword" minlength="8" autocomplete="new-password" required></label>
        <label class="form-label">Confirmar nueva contraseña<input class="form-control" type="password" name="confirmPassword" minlength="8" autocomplete="new-password" required></label>
      ` : ""}
      ${!recovering && !resetting ? `<label class="form-label">Contraseña<input class="form-control" type="password" name="password" minlength="${registering ? "8" : "1"}" autocomplete="${registering ? "new-password" : "current-password"}" required></label>` : ""}
      ${registering ? `<input type="hidden" name="role" value="usuario global"><p class="form-hint">Perfil inicial: usuario global. Un administrador puede gestionar tu rol.</p>` : ""}
      <button class="btn btn-neon" type="submit">${registering ? "Crear cuenta" : recovering ? "Enviar instrucciones" : resetting ? "Guardar nueva contraseña" : "Ingresar a Norwich"} <span aria-hidden="true">→</span></button>
    </form>
    <p class="auth-switch">${recovering || resetting ? "" : registering ? "¿Ya tienes una cuenta?" : "¿Primera vez en Norwich?"}<button type="button" id="auth-mode-toggle">${recovering || resetting ? "← Volver al inicio de sesión" : registering ? "Inicia sesión" : "Crear cuenta"}</button></p>
    ${mode === "login" ? `<p class="auth-switch auth-forgot"><button type="button" id="forgot-password-link">¿Olvidaste tu contraseña?</button></p>` : ""}
    ${recovering ? `<div class="auth-demo-note">En local sin SMTP, el enlace aparecerá en la terminal donde ejecutaste <code>npm start</code>. Si configuraste SMTP, revisa el correo recibido.</div>` : ""}
    ${mode === "login" ? `<div class="auth-demo-note"><strong>Acceso administrador de demostración</strong><br>Correo: admin@norwich.local<br>Clave: Norwich2026!<br><span>Cambia esta clave antes de usar datos reales.</span></div>` : ""}
  `;
  $("#auth-mode-toggle").addEventListener("click", () => renderAuth(mode === "login" ? "register" : "login"));
  $("#forgot-password-link")?.addEventListener("click", () => renderAuth("forgot"));
  $("#auth-form").addEventListener("submit", (event) => handleAuthSubmit(event, mode));
}

async function handleAuthSubmit(event, mode) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const credentials = Object.fromEntries(form.entries());
  const submitButton = $("button[type=submit]", event.currentTarget);
  submitButton.disabled = true;
  submitButton.textContent = mode === "register" ? "Creando cuenta..."
    : mode === "forgot" ? "Enviando..."
      : mode === "reset" ? "Actualizando..."
        : "Ingresando...";
  try {
    if (mode === "register") {
      await api("/auth/register", { method: "POST", body: credentials });
      renderAuth("login");
      toast("Cuenta creada. Inicia sesión con tu correo y contraseña.");
    } else if (mode === "forgot") {
      const result = await api("/auth/forgot-password", {
        method: "POST", body: { email: credentials.email },
      });
      renderAuth("forgot", result.message);
    } else if (mode === "reset") {
      if (credentials.newPassword !== credentials.confirmPassword) {
        renderAuth("reset", "La confirmación no coincide con la nueva contraseña.");
        return;
      }
      const result = await api("/auth/reset-password", {
        method: "POST",
        body: { token: recoveryToken, newPassword: credentials.newPassword },
      });
      recoveryToken = null;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      renderAuth("login", result.message);
    } else {
      const result = await api("/auth/login", { method: "POST", body: credentials });
      saveToken(result.token);
      currentUser = result.user;
      await showApplication();
      toast(`Bienvenido, ${currentUser.name}.`);
    }
  } catch (error) {
    renderAuth(mode, error.message);
  }
}

async function showApplication() {
  authScreen.classList.add("d-none");
  appScreen.classList.remove("d-none");
  updateUserHeader();
  updateDateTime();
  $("#footer-year").textContent = new Date().getFullYear();
  $$(".admin-only").forEach((element) => element.classList.toggle("d-none", currentUser.role !== "administrador"));
  try {
    const result = await api("/items");
    items = result.items;
    renderInventory();
    renderDashboard();
  } catch (error) {
    handleApiError(error);
  }
  navigate("home");
}

function updateUserHeader() {
  $("#header-user-name").textContent = currentUser.name;
  $("#header-user-email").textContent = currentUser.email;
  $("#header-user-role").textContent = currentUser.role;
  $("#welcome-name").textContent = currentUser.name.split(/\s+/)[0];
  $("#user-avatar").textContent = currentUser.name.trim().charAt(0).toUpperCase();
}

function updateDateTime() {
  const date = new Intl.DateTimeFormat("es-CO", {
    weekday: "short", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(new Date());
  $("#current-datetime").textContent = date;
}

function handleApiError(error) {
  if (error.status === 401) {
    clearToken();
    currentUser = null;
    orderCart.clear();
    receivedOrders = [];
    if (trackingInterval) window.clearInterval(trackingInterval);
    trackingInterval = null;
    currentTrackingId = "";
    renderAuth("login", "Tu sesión venció. Ingresa de nuevo.");
  } else {
    toast(error.message, "error");
  }
}

function navigate(view) {
  const allowedViews = ["home", "api", "articles", "inventory", "orders", "tracking", "settings", "password"];
  const target = allowedViews.includes(view) ? view : "home";
  if (target === "settings" && currentUser.role !== "administrador") {
    toast("Configuración está disponible solo para administradores.", "error");
    return;
  }
  $$(".view-section").forEach((section) => section.classList.toggle("active", section.id === `view-${target}`));
  $$(".side-nav [data-nav]").forEach((link) => link.classList.toggle("active", link.dataset.nav === target));
  $("#current-section").textContent = ({
    home: "Inicio", api: "APIREST", articles: "Artículos", inventory: "Inventario",
    orders: "Pedidos", tracking: "Seguimiento", settings: "Configuración", password: "Contraseña",
  })[target];
  if (trackingInterval) window.clearInterval(trackingInterval);
  trackingInterval = null;
  $("#sidebar").classList.remove("open");
  $("#sidebar-backdrop").classList.remove("visible");
  if (target === "inventory") loadItems();
  if (target === "orders") loadOrderCatalog();
  if (target === "tracking" && currentTrackingId) {
    refreshTrackedOrder(true);
    trackingInterval = window.setInterval(refreshTrackedOrder, 10000);
  }
  if (target === "articles") loadArticles(false);
  if (target === "api") loadArticles(true);
  if (target === "settings") loadUsers();
}

function renderOrderCatalog() {
  const search = $("#order-search").value.trim().toLowerCase();
  const category = $("#order-category-filter").value;
  const availableItems = items.filter((item) => item.status === "Activo" && item.stock > 0);
  const filtered = availableItems.filter((item) => {
    const matchesText = [item.name, item.sku, item.brand].some((value) => String(value).toLowerCase().includes(search));
    return matchesText && (!category || item.category === category);
  });
  $("#order-available-count").textContent = availableItems.reduce((total, item) => total + Number(item.stock), 0).toLocaleString("es-CO");
  $("#order-catalog").innerHTML = filtered.length ? filtered.map((item) => `
    <article class="order-product">
      <div class="order-product-info">
        <span class="category-tag ${item.category === "Repuesto" ? "repuesto" : ""}">${escapeHtml(item.category)}</span>
        <h3>${escapeHtml(item.name)}</h3>
        <p>${escapeHtml(item.brand)} · ${escapeHtml(item.sku)}</p>
        <strong>${money(item.price)}</strong>
      </div>
      <div class="order-product-action">
        <span class="state-tag ${item.stock < 5 ? "low" : ""}">${item.stock} disponibles</span>
        <label class="form-label">Cantidad<input class="form-control order-quantity" type="number" min="1" max="${item.stock}" value="1" data-order-quantity="${escapeHtml(item.id)}" aria-label="Cantidad de ${escapeHtml(item.name)}"></label>
        <button class="button-outline" type="button" data-add-order="${escapeHtml(item.id)}">Agregar al pedido</button>
      </div>
    </article>`).join("") : `<p class="empty-cell">${availableItems.length ? "No hay productos para esta búsqueda." : "No hay productos disponibles en este momento."}</p>`;
  $$("[data-add-order]").forEach((button) => button.addEventListener("click", () => addToOrder(button.dataset.addOrder)));
  renderOrderCart();
}

function renderOrderCart() {
  const selectedItems = [...orderCart.entries()]
    .map(([id, quantity]) => ({ item: items.find((entry) => entry.id === id), quantity }))
    .filter(({ item }) => item && item.status === "Activo" && item.stock > 0);
  const totalQuantity = selectedItems.reduce((total, entry) => total + entry.quantity, 0);
  $("#order-requested-count").textContent = totalQuantity.toLocaleString("es-CO");
  $("#order-product-count").textContent = `${selectedItems.length} ${selectedItems.length === 1 ? "producto" : "productos"}`;
  $("#order-cart-items").innerHTML = selectedItems.length ? selectedItems.map(({ item, quantity }) => `
    <article class="order-cart-item">
      <div><strong>${escapeHtml(item.name)}</strong><small>${quantity} × ${money(item.price)} · ${item.stock} disponibles</small></div>
      <div class="order-cart-controls">
        <input class="form-control order-quantity" type="number" min="1" max="${item.stock}" value="${quantity}" data-cart-quantity="${escapeHtml(item.id)}" aria-label="Cantidad solicitada de ${escapeHtml(item.name)}">
        <button class="row-action danger" type="button" data-remove-order="${escapeHtml(item.id)}" aria-label="Quitar ${escapeHtml(item.name)}">Quitar</button>
      </div>
    </article>`).join("") : `<p class="empty-cell">Aún no agregas productos.</p>`;
  $("#submit-order-button").disabled = selectedItems.length === 0;
  $$("[data-cart-quantity]").forEach((input) => input.addEventListener("change", () => {
    const item = items.find((entry) => entry.id === input.dataset.cartQuantity);
    if (!item) return;
    const quantity = Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > item.stock) {
      input.value = orderCart.get(item.id);
      toast(`La cantidad debe estar entre 1 y ${item.stock}.`, "error");
      return;
    }
    orderCart.set(item.id, quantity);
    renderOrderCart();
  }));
  $$("[data-remove-order]").forEach((button) => button.addEventListener("click", () => {
    orderCart.delete(button.dataset.removeOrder);
    renderOrderCart();
  }));
}

function renderReceivedOrders() {
  const body = $("#received-orders-body");
  body.innerHTML = receivedOrders.length ? receivedOrders.map((order) => `
    <tr>
      <td><div class="product-name order-number">#${escapeHtml(order.id)}</div><button class="row-action order-copy-button" type="button" data-copy-order="${escapeHtml(order.id)}">Copiar número</button><div class="product-sku">${escapeHtml(order.customerName)}</div></td>
      <td>${order.items.map((item) => `${escapeHtml(item.name)} × ${item.quantity}`).join("<br>")}</td>
      <td>${order.totalQuantity}</td>
      <td>${money(order.totalPrice)}</td>
      <td><select class="form-select order-status-select" data-order-status="${escapeHtml(order.id)}" aria-label="Cambiar estado del pedido ${escapeHtml(order.id.slice(0, 8))}">${["Pendiente", "En preparación", "Listo para entrega", "Entregado", "Cancelado"].map((status) => `<option${order.status === status ? " selected" : ""}>${status}</option>`).join("")}</select></td>
      <td>${shortDate(order.createdAt)}</td>
    </tr>`).join("") : `<tr><td class="empty-cell" colspan="6">Todavía no se han recibido pedidos.</td></tr>`;
  $("#received-orders-count").textContent = `${receivedOrders.length} ${receivedOrders.length === 1 ? "pedido" : "pedidos"}`;
  $$("[data-order-status]").forEach((select) => select.addEventListener("change", updateOrderStatus));
  $$("[data-copy-order]", body).forEach((button) => button.addEventListener("click", () => copyOrderNumber(button.dataset.copyOrder)));
}

function renderTrackedOrder(order, showDialog = false) {
  $("#tracking-result").innerHTML = `
    <article class="tracked-order">
      <div class="tracked-order-heading">
        <div><p class="eyebrow">SOLICITUD #${escapeHtml(order.id)}</p><h2>${escapeHtml(order.status)}</h2></div>
        <div class="tracking-order-actions"><span class="category-tag">${shortDate(order.updatedAt || order.createdAt)}</span><button class="row-action" type="button" data-copy-order="${escapeHtml(order.id)}">Copiar número</button></div>
      </div>
      <p class="tracking-customer">Solicitado por ${escapeHtml(order.customerName)}</p>
      <div class="tracked-order-items">${order.items.map((item) => `
        <div class="tracked-order-item"><span>${escapeHtml(item.name)} <small>× ${item.quantity}</small></span><strong>${money(item.quantity * item.unitPrice)}</strong></div>`).join("")}</div>
      <div class="tracked-order-total"><span>${order.totalQuantity} unidades</span><strong>${money(order.totalPrice)}</strong></div>
    </article>`;
  $("#tracking-feedback").textContent = `Última consulta: ${new Date().toLocaleTimeString("es-CO")} · Actualización automática cada 10 segundos.`;
  $$("[data-copy-order]", $("#tracking-result")).forEach((button) => button.addEventListener("click", () => copyOrderNumber(button.dataset.copyOrder)));
  if (showDialog && !$("#tracking-dialog").open) $("#tracking-dialog").showModal();
}

async function copyOrderNumber(orderId) {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error("El navegador no permite copiar automáticamente. Selecciona el número para copiarlo manualmente.");
    }
    await navigator.clipboard.writeText(orderId);
    toast("Número de solicitud copiado.");
  } catch (error) {
    toast(`No se pudo copiar el número: ${error.message}`, "error");
  }
}

async function refreshTrackedOrder(showDialog = false) {
  if (!currentTrackingId) return;
  try {
    const result = await api(`/orders/${encodeURIComponent(currentTrackingId)}`);
    renderTrackedOrder(result.order, showDialog);
  } catch (error) {
    $("#tracking-feedback").textContent = error.status === 404 || error.status === 403 || error.status === 409
      ? error.message
      : `No se pudo actualizar el seguimiento: ${error.message}`;
    if (error.status === 401) {
      handleApiError(error);
    } else if (error.status === 403 || error.status === 404 || error.status === 409) {
      if (trackingInterval) window.clearInterval(trackingInterval);
      trackingInterval = null;
      currentTrackingId = "";
    }
  }
}

function trackOrder(event) {
  event.preventDefault();
  const orderId = $("#tracking-number").value.trim().replace(/^#/, "").replace(/\s/g, "");
  if (!/^[a-f0-9]{8,24}$/i.test(orderId)) {
    $("#tracking-feedback").textContent = "Pega el número de solicitud (entre 8 y 24 caracteres hexadecimales).";
    if (trackingInterval) window.clearInterval(trackingInterval);
    trackingInterval = null;
    currentTrackingId = "";
    return;
  }
  if ($("#tracking-dialog").open) $("#tracking-dialog").close();
  $("#tracking-number").value = orderId;
  currentTrackingId = orderId;
  $("#tracking-feedback").textContent = "Buscando tu solicitud...";
  navigate("tracking");
}

async function updateOrderStatus(event) {
  const select = event.currentTarget;
  try {
    await api(`/orders/${encodeURIComponent(select.dataset.orderStatus)}`, {
      method: "PUT",
      body: { status: select.value },
    });
    const result = await api("/orders");
    receivedOrders = result.orders;
    renderReceivedOrders();
    toast("Estado del pedido actualizado.");
  } catch (error) {
    handleApiError(error);
    loadOrderCatalog();
  }
}

function addToOrder(id) {
  const item = items.find((entry) => entry.id === id);
  const quantityInput = $(`[data-order-quantity="${CSS.escape(id)}"]`);
  const quantity = Number(quantityInput?.value);
  const existingQuantity = orderCart.get(id) || 0;
  if (!item || item.status !== "Activo" || !Number.isInteger(quantity) || quantity < 1 || existingQuantity + quantity > item.stock) {
    toast(`La cantidad solicitada supera las ${item?.stock || 0} unidades disponibles.`, "error");
    return;
  }
  orderCart.set(id, existingQuantity + quantity);
  renderOrderCatalog();
  toast("Producto agregado a tu solicitud.");
}

async function loadOrderCatalog() {
  try {
    const result = await api("/items");
    items = result.items;
    for (const [id, quantity] of orderCart) {
      const item = items.find((entry) => entry.id === id);
      if (!item || item.status !== "Activo" || item.stock < 1) orderCart.delete(id);
      else if (quantity > item.stock) orderCart.set(id, item.stock);
    }
    renderOrderCatalog();
    renderDashboard();
    if (currentUser.role === "administrador") {
      const orders = await api("/orders");
      receivedOrders = orders.orders;
      renderReceivedOrders();
    }
  } catch (error) {
    handleApiError(error);
  }
}

async function submitOrder() {
  if (orderCart.size === 0) return;
  const button = $("#submit-order-button");
  button.disabled = true;
  button.textContent = "Enviando...";
  try {
    const result = await api("/orders", {
      method: "POST",
      body: { items: [...orderCart.entries()].map(([itemId, quantity]) => ({ itemId, quantity })) },
    });
    orderCart.clear();
    $("#tracking-number").value = result.order.id;
    currentTrackingId = result.order.id;
    await loadOrderCatalog();
    toast(`Solicitud enviada. Número de solicitud: ${result.order.id}.`);
    navigate("tracking");
  } catch (error) {
    handleApiError(error);
  } finally {
    button.textContent = "Enviar solicitud";
    renderOrderCart();
  }
}

function productMarkup(item, showActions = false) {
  const stockClass = item.stock === 0 ? "inactive" : item.stock < 5 ? "low" : "";
  const stockLabel = item.stock === 0 ? "Agotado" : `${item.stock} unid.`;
  const statusClass = item.status === "Activo" ? "" : "inactive";
  return `<tr>
    <td><div class="product-name">${escapeHtml(item.name)}</div><div class="product-sku">${escapeHtml(item.sku)}</div></td>
    <td><span class="category-tag ${item.category === "Repuesto" ? "repuesto" : ""}">${escapeHtml(item.category)}</span></td>
    <td>${escapeHtml(item.brand)}</td>
    <td>${money(item.price)}</td>
    <td><span class="state-tag ${stockClass}">${stockLabel}</span></td>
    <td><span class="state-tag ${statusClass}">${escapeHtml(item.status)}</span></td>
    ${showActions ? `<td><div class="row-actions"><button class="row-action" type="button" data-edit-item="${escapeHtml(item.id)}">Editar</button><button class="row-action danger" type="button" data-delete-item="${escapeHtml(item.id)}">Eliminar</button></div></td>` : ""}
  </tr>`;
}

function dashboardItemMarkup(item) {
  return `<tr>
    <td><div class="product-name">${escapeHtml(item.name)}</div><div class="product-sku">${escapeHtml(item.sku)}</div></td>
    <td><span class="category-tag ${item.category === "Repuesto" ? "repuesto" : ""}">${escapeHtml(item.category)}</span></td>
    <td>${money(item.price)}</td>
    <td><span class="state-tag ${item.stock === 0 ? "inactive" : item.stock < 5 ? "low" : ""}">${item.stock === 0 ? "Agotado" : `${item.stock} unid.`}</span></td>
  </tr>`;
}

function renderDashboard() {
  $("#stat-items").textContent = items.length;
  $("#stat-computers").textContent = items.filter((item) => item.category === "Computadora").length;
  $("#stat-parts").textContent = items.filter((item) => item.category === "Repuesto").length;
  $("#stat-stock").textContent = items.reduce((total, item) => total + Number(item.stock), 0).toLocaleString("es-CO");
  const recent = [...items].sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || "")).slice(0, 5);
  $("#recent-items-body").innerHTML = recent.length
    ? recent.map(dashboardItemMarkup).join("")
    : `<tr><td class="empty-cell" colspan="4">Aún no hay artículos en el inventario.</td></tr>`;
}

function renderInventory() {
  const search = $("#inventory-search").value.trim().toLowerCase();
  const category = $("#category-filter").value;
  const filtered = items.filter((item) => {
    const matchesText = [item.name, item.sku, item.brand].some((value) => String(value).toLowerCase().includes(search));
    return matchesText && (!category || item.category === category);
  });
  const isAdmin = currentUser?.role === "administrador";
  const body = $("#inventory-body");
  body.innerHTML = filtered.length
    ? filtered.map((item) => productMarkup(item, isAdmin)).join("")
    : `<tr><td class="empty-cell" colspan="${isAdmin ? 7 : 6}">No se encontraron artículos para esta búsqueda.</td></tr>`;
  $("#inventory-count").textContent = `${filtered.length} ${filtered.length === 1 ? "artículo" : "artículos"}`;
  $$(".norwich-table .admin-only").forEach((element) => element.classList.toggle("d-none", !isAdmin));
  if (isAdmin) {
    $$("[data-edit-item]").forEach((button) => button.addEventListener("click", () => openItemDialog(button.dataset.editItem)));
    $$("[data-delete-item]").forEach((button) => button.addEventListener("click", () => deleteItem(button.dataset.deleteItem)));
  }
}

async function loadItems() {
  try {
    const result = await api("/items");
    items = result.items;
    renderInventory();
    renderDashboard();
  } catch (error) {
    handleApiError(error);
  }
}

function openItemDialog(id = "") {
  const form = $("#item-form");
  form.reset();
  const item = items.find((entry) => entry.id === id);
  $("#item-dialog-title").textContent = item ? "Editar artículo" : "Nuevo artículo";
  form.elements.id.value = item?.id || "";
  if (item) {
    for (const field of ["name", "sku", "category", "brand", "price", "stock", "status"]) {
      form.elements[field].value = item[field];
    }
  }
  itemDialog.showModal();
}

async function saveItem(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const id = values.id;
  delete values.id;
  values.price = Number(values.price);
  values.stock = Number(values.stock);
  try {
    await api(id ? `/items/${encodeURIComponent(id)}` : "/items", {
      method: id ? "PUT" : "POST", body: values,
    });
    itemDialog.close();
    await loadItems();
    toast(id ? "Artículo actualizado." : "Artículo creado.");
  } catch (error) {
    handleApiError(error);
  }
}

async function deleteItem(id) {
  const item = items.find((entry) => entry.id === id);
  if (!item || !window.confirm(`¿Eliminar "${item.name}" del inventario?`)) return;
  try {
    await api(`/items/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadItems();
    toast("Artículo eliminado.");
  } catch (error) {
    handleApiError(error);
  }
}

function renderArticles(target) {
  const container = $("#articles-list");
  container.innerHTML = articles.length
    ? articles.map(articleMarkup).join("")
    : `<div class="panel-card empty-cell">No hay artículos publicados.</div>`;
  if (target) {
    $("#api-articles").innerHTML = articles.length
      ? articles.map(articleMarkup).join("")
      : `<div class="panel-card empty-cell">La API respondió correctamente, pero no hay artículos.</div>`;
  }
}

function articleMarkup(article) {
  return `<article class="article-card">
    <span class="category-tag">${escapeHtml(article.category)}</span>
    <h3>${escapeHtml(article.title)}</h3>
    <p>${escapeHtml(article.excerpt)}</p>
    <time class="article-date" datetime="${escapeHtml(article.publishedAt)}">${shortDate(article.publishedAt)}</time>
  </article>`;
}

async function loadArticles(showResponse) {
  const target = showResponse ? $("#api-articles") : $("#articles-list");
  target.innerHTML = `<div class="panel-card empty-cell">Consultando la API de Norwich…</div>`;
  try {
    const response = await fetch("/api/articles", {
      headers: { Authorization: `Bearer ${getToken()}`, Accept: "application/json" },
    });
    const payload = await response.json();
    if (!response.ok) throw Object.assign(new Error(payload.error || "No fue posible consultar los artículos."), { status: response.status });
    articles = payload.articles;
    renderArticles(showResponse);
    if (showResponse) {
      $("#api-response-meta").textContent = `GET /api/articles · 200 OK · ${articles.length} registros · ${new Date().toLocaleTimeString("es-CO")}`;
    }
  } catch (error) {
    target.innerHTML = `<div class="panel-card empty-cell">No se pudo consultar la API: ${escapeHtml(error.message)}</div>`;
    if (showResponse) $("#api-response-meta").textContent = "Error al consultar el endpoint";
    handleApiError(error);
  }
}

async function loadUsers() {
  try {
    const response = await api("/users");
    users = response.users;
    renderUsers();
  } catch (error) {
    handleApiError(error);
  }
}

function renderUsers() {
  $("#users-body").innerHTML = users.length ? users.map((user) => `
    <tr>
      <td><div class="product-name">${escapeHtml(user.name)}</div><div class="product-sku">ID ${escapeHtml(user.id.slice(0, 8))}</div></td>
      <td>${escapeHtml(user.email)}</td>
      <td><span class="role-tag">${escapeHtml(user.role)}</span></td>
      <td>${shortDate(user.createdAt)}</td>
      <td><div class="row-actions"><button class="row-action" type="button" data-edit-user="${escapeHtml(user.id)}">Editar</button><button class="row-action danger" type="button" data-delete-user="${escapeHtml(user.id)}">Eliminar</button></div></td>
    </tr>`).join("") : `<tr><td class="empty-cell" colspan="5">No hay usuarios registrados.</td></tr>`;
  $$("[data-edit-user]").forEach((button) => button.addEventListener("click", () => openUserDialog(button.dataset.editUser)));
  $$("[data-delete-user]").forEach((button) => button.addEventListener("click", () => deleteUser(button.dataset.deleteUser)));
}

function openUserDialog(id = "") {
  const form = $("#user-form");
  form.reset();
  const user = users.find((entry) => entry.id === id);
  $("#user-dialog-title").textContent = user ? "Editar usuario" : "Nuevo usuario";
  form.elements.id.value = user?.id || "";
  const passwordInput = form.elements.password;
  const passwordField = $(".user-password-field", form);
  passwordField.classList.toggle("d-none", Boolean(user));
  passwordInput.required = !user;
  passwordInput.disabled = Boolean(user);
  if (user) {
    form.elements.name.value = user.name;
    form.elements.email.value = user.email;
    form.elements.role.value = user.role;
    form.elements.role.disabled = user.id === currentUser.id;
  } else {
    form.elements.role.disabled = false;
  }
  userDialog.showModal();
}

async function saveUser(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const id = form.elements.id.value;
  const values = Object.fromEntries(new FormData(form).entries());
  delete values.id;
  if (id && form.elements.role.disabled) values.role = currentUser.role;
  try {
    await api(id ? `/users/${encodeURIComponent(id)}` : "/users", {
      method: id ? "PUT" : "POST", body: values,
    });
    userDialog.close();
    await loadUsers();
    toast(id ? "Usuario actualizado." : "Usuario creado.");
  } catch (error) {
    handleApiError(error);
  }
}

async function deleteUser(id) {
  const user = users.find((entry) => entry.id === id);
  if (!user || !window.confirm(`¿Eliminar la cuenta de ${user.name}?`)) return;
  try {
    await api(`/users/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadUsers();
    toast("Usuario eliminado.");
  } catch (error) {
    handleApiError(error);
  }
}

async function changePassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  if (values.newPassword !== values.confirmPassword) {
    toast("La confirmación no coincide con la nueva contraseña.", "error");
    return;
  }
  try {
    await api("/auth/password", {
      method: "PUT",
      body: { currentPassword: values.currentPassword, newPassword: values.newPassword },
    });
    form.reset();
    toast("Contraseña actualizada correctamente.");
  } catch (error) {
    handleApiError(error);
  }
}

async function logout() {
  const name = currentUser?.name || "usuario";
  try {
    await api("/auth/logout", { method: "POST", body: {} });
  } catch (error) {
    if (error.status !== 401) toast("No se pudo notificar el cierre al servidor.", "error");
  } finally {
    clearToken();
    currentUser = null;
    items = [];
    orderCart.clear();
    receivedOrders = [];
    if (trackingInterval) window.clearInterval(trackingInterval);
    trackingInterval = null;
    currentTrackingId = "";
    renderAuth("login");
    toast(`Hasta pronto, ${name}.`);
  }
}

$$("[data-nav]").forEach((element) => element.addEventListener("click", (event) => {
  event.preventDefault();
  navigate(element.dataset.nav);
}));
$("#inventory-search").addEventListener("input", renderInventory);
$("#category-filter").addEventListener("change", renderInventory);
$("#order-search").addEventListener("input", renderOrderCatalog);
$("#order-category-filter").addEventListener("change", renderOrderCatalog);
$("#submit-order-button").addEventListener("click", submitOrder);
$("#tracking-form").addEventListener("submit", trackOrder);
$("#tracking-number").addEventListener("paste", () => {
  window.setTimeout(() => $("#tracking-form").requestSubmit(), 0);
});
$("#add-item-button").addEventListener("click", () => openItemDialog());
$("#item-form").addEventListener("submit", saveItem);
$("#add-user-button").addEventListener("click", () => openUserDialog());
$("#user-form").addEventListener("submit", saveUser);
$("#password-form").addEventListener("submit", changePassword);
$("#logout-button").addEventListener("click", logout);
$("#refresh-api-button").addEventListener("click", () => loadArticles(true));
$("#mobile-menu").addEventListener("click", () => {
  $("#sidebar").classList.add("open");
  $("#sidebar-backdrop").classList.add("visible");
});
$("#sidebar-backdrop").addEventListener("click", () => {
  $("#sidebar").classList.remove("open");
  $("#sidebar-backdrop").classList.remove("visible");
});
$$("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => {
  document.getElementById(button.dataset.closeDialog).close();
}));

async function initialize() {
  updateDateTime();
  window.setInterval(updateDateTime, 1000);
  const tokenFromLink = new URLSearchParams(window.location.hash.slice(1)).get("reset");
  if (tokenFromLink) {
    clearToken();
    recoveryToken = tokenFromLink;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    renderAuth("reset");
    return;
  }
  renderAuth("login");
  if (!getToken()) return;
  try {
    const response = await api("/auth/me");
    currentUser = response.user;
    await showApplication();
  } catch {
    clearToken();
  }
}

initialize();
