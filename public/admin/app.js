let negociosAdmin = [];
let negocioEditandoAdmin = null;
let versionesAdmin = [];
let resumenAdmin = null;
const ADMIN_KEY_STORAGE = "nexoAdminKey";
const ADMIN_SESION_STORAGE = "nexoAdminSesion"; // sesion del administrador (correo + contraseña): se queda en este equipo

const formatoDineroAdmin = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  maximumFractionDigits: 0
});

function fechaInputAdmin(valor) {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return fecha.toISOString().slice(0, 10);
}

function fechaCortaAdmin(valor) {
  if (!valor) return "-";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "-";
  return fecha.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

function fechaHoraCortaAdmin(valor) {
  if (!valor) return "-";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "-";
  return fecha.toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function pillClaseAdmin(valor) {
  const texto = String(valor || "").toLowerCase();
  if (["activo", "activa", "normal"].includes(texto)) return "ok";
  if (["prueba", "gracia"].includes(texto)) return "trial";
  if (["limitado", "vencida"].includes(texto)) return "warning";
  if (["bloqueado", "suspendido", "suspendida", "cancelada", "cancelado"].includes(texto)) return "danger";
  return "lead";
}

function escaparHTMLAdmin(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function slugAdmin(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function adminKeyActual() {
  return localStorage.getItem(ADMIN_SESION_STORAGE) || sessionStorage.getItem(ADMIN_KEY_STORAGE) || "";
}

function setAdminSesion(activa) {
  document.body.classList.toggle("admin-authenticated", Boolean(activa));
  const estado = document.getElementById("adminSesionEstado");
  if (estado) estado.textContent = activa ? "Sesion activa" : "Sin sesion";
}

async function apiAdmin(endpoint, options = {}) {
  const adminKey = adminKeyActual();
  if (!adminKey) {
    setAdminSesion(false);
    throw new Error("Captura la clave de administrador.");
  }

  const respuesta = await fetch(endpoint, {
    ...options,
    headers: {
      "content-type": "application/json",
      "x-admin-key": adminKey,
      ...(options.headers || {})
    }
  });
  const data = await respuesta.json().catch(() => ({}));
  // Solo un 401 real (clave incorrecta) cierra la sesion. Un 503 aqui no
  // siempre significa "clave invalida" -- Render tambien puede devolver
  // 503 desde su propio proxy cuando el servidor esta ocupado (ej.
  // comprimiendo fotos de un ZIP grande en Banco de Nexo), y cerrar la
  // sesion por eso pedia la clave de nuevo a medio uso sin motivo real.
  if (respuesta.status === 401) {
    sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    localStorage.removeItem(ADMIN_SESION_STORAGE);
    setAdminSesion(false);
  }
  if (!respuesta.ok || data.ok === false) {
    throw new Error(data.error || "Error de admin");
  }
  setAdminSesion(true);
  return data;
}

function mostrarVistaAdmin(vista) {
  const target = vista || "resumen";
  actualizarMarcoAppAdmin(target);
  document.querySelectorAll(".admin-view").forEach(section => {
    section.classList.toggle("active", section.id === `view-${target}`);
  });
  document.querySelectorAll(".admin-sidebar nav button").forEach(button => {
    button.classList.toggle("active", button.dataset.view === target);
  });
  const metricas = document.querySelector(".metrics-grid");
  if (metricas) metricas.hidden = target !== "resumen";
  if (target === "ingresos") cargarDescuentoFundadoresAdmin();
  if (target === "recargas") cargarRecargasAdmin();
  if (target === "limpieza") pintarLimpiezaAdmin();
  if (target === "fotos") abrirVistaBancoImagenesAdmin();
  if (target === "ofertas-market") cargarBannersMarketAdmin();
  if (target === "catalogos") cargarCatalogosFabricante();
  if (target === "errores") cargarErroresAdmin();
  if (target === "solicitudes") { cargarSolicitudesAdmin(); cargarPilotosAdmin(); }
}

// ---- Marco de app en el celular: barra de abajo, titulo arriba y boton de volver ----
const TITULOS_APP_ADMIN = {
  resumen: "Hoy", clientes: "Clientes", recargas: "Recargas", pendientes: "Pendientes", mas: "Más",
  ingresos: "Ingresos y planes", soporte: "Clientes por atender", solicitudes: "Solicitudes de pilotos", errores: "Errores",
  versiones: "Versiones", fotos: "Banco de imágenes", "ofertas-market": "Ofertas de Market", catalogos: "Catálogos", limpieza: "Limpiar negocios"
};
// A que pestaña de abajo pertenece cada pantalla, y a donde regresa la flecha.
const PESTANA_APP_ADMIN = { soporte: "pendientes", solicitudes: "pendientes", errores: "pendientes", ingresos: "mas", versiones: "mas", fotos: "mas", "ofertas-market": "mas", catalogos: "mas", limpieza: "mas" };

function actualizarMarcoAppAdmin(target) {
  const pestana = PESTANA_APP_ADMIN[target] || target;
  document.querySelectorAll("#appTabs button").forEach(boton => boton.classList.toggle("activa", boton.dataset.tab === pestana));
  const titulo = document.getElementById("appTitulo");
  if (titulo) titulo.textContent = TITULOS_APP_ADMIN[target] || "Nexo Admin";
  const atras = document.getElementById("appAtras");
  if (atras) { atras.hidden = !PESTANA_APP_ADMIN[target]; atras.dataset.destino = PESTANA_APP_ADMIN[target] || ""; }
  const nuevo = document.getElementById("appNuevo");
  if (nuevo) nuevo.hidden = target !== "clientes";
  window.scrollTo(0, 0);
}

// ---- Instalar como app y abrir directo en una seccion (/admin/#clientes) ----
let instalacionPendienteAdmin = null;
const yaInstaladaAdmin = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

window.addEventListener("beforeinstallprompt", evento => {
  evento.preventDefault();
  instalacionPendienteAdmin = evento;
});

function pintarBotonInstalarAdmin() {
  const boton = document.getElementById("appInstalar");
  if (boton) boton.hidden = yaInstaladaAdmin();
}

async function instalarAppAdmin() {
  if (instalacionPendienteAdmin) {
    instalacionPendienteAdmin.prompt();
    await instalacionPendienteAdmin.userChoice.catch(() => {});
    instalacionPendienteAdmin = null;
    return;
  }
  await alertaAdmin("Abre el menú de tu navegador (los tres puntos, o el botón Compartir en iPhone) y toca \"Instalar app\" o \"Agregar a pantalla de inicio\". Aparece con su icono, como cualquier app.", "Instalar Nexo Admin", "info");
}

function abrirSeccionDelEnlaceAdmin() {
  const vista = decodeURIComponent(location.hash.replace("#", ""));
  if (vista && TITULOS_APP_ADMIN[vista] && document.getElementById("view-" + vista)) mostrarVistaAdmin(vista);
}
window.addEventListener("hashchange", abrirSeccionDelEnlaceAdmin);
document.addEventListener("DOMContentLoaded", () => { pintarBotonInstalarAdmin(); abrirSeccionDelEnlaceAdmin(); });

function volverAppAdmin() {
  const destino = document.getElementById("appAtras")?.dataset.destino || "resumen";
  mostrarVistaAdmin(destino);
}

// Los numeros rojos de la barra salen de los mismos avisos que ya calcula el panel.
function sincronizarInsigniasAppAdmin() {
  const copiar = (origen, destino) => {
    const a = document.getElementById(origen);
    const b = document.getElementById(destino);
    if (!a || !b) return 0;
    const n = Number(String(a.textContent).replace(/\D/g, "")) || 0;
    const visible = a.style.display !== "none" && n > 0;
    b.hidden = !visible;
    b.textContent = visible ? n : "";
    return visible ? n : 0;
  };
  const total = copiar("badgeSolicitudesAdmin", "appInsigniaSolicitudes") + copiar("badgeErroresAdmin", "appInsigniaErrores");
  const barra = document.getElementById("appInsigniaPendientes");
  if (barra) { barra.hidden = total === 0; barra.textContent = total > 99 ? "99+" : total; }
}

["badgeSolicitudesAdmin", "badgeErroresAdmin"].forEach(id => {
  const el = document.getElementById(id);
  if (el) new MutationObserver(sincronizarInsigniasAppAdmin).observe(el, { childList: true, characterData: true, subtree: true, attributes: true });
});

function pintarMetricasAdmin(resumen) {
  const mrr = Number(resumen?.licencias?.mrr || 0);
  const total = Number(resumen?.negocios?.total || 0);
  const activos = Number(resumen?.negocios?.activos || 0);
  const pruebas = Number(resumen?.negocios?.prueba || 0);
  const vencidas = Number(resumen?.licencias?.vencidas || 0);
  const suspendidas = Number(resumen?.licencias?.suspendidas || 0);
  const pendientes = Number(resumen?.dispositivos?.sync_pendientes || 0);
  const errores = Number(resumen?.dispositivos?.sync_errores || 0);
  const fantasmas = Number(resumen?.negocios?.fantasmas || 0);
  const iaUsos = Number(resumen?.ia?.usosNivel3Mes || 0);
  const iaCostoMin = Number(resumen?.ia?.costoEstimadoMxn?.min || 0);
  const iaCostoMax = Number(resumen?.ia?.costoEstimadoMxn?.max || 0);

  document.getElementById("metricMRR").textContent = formatoDineroAdmin.format(mrr);
  document.getElementById("metricMRRDetalle").textContent = `${activos} activos, ${pruebas} en prueba`;
  document.getElementById("metricClientes").textContent = total;
  document.getElementById("metricClientesDetalle").textContent = `${activos} activos`;
  document.getElementById("metricVencidas").textContent = vencidas + suspendidas;
  document.getElementById("metricSync").textContent = pendientes + errores;
  document.getElementById("metricSyncDetalle").textContent = `${pendientes} pendientes, ${errores} errores`;
  document.getElementById("metricFantasmas").textContent = fantasmas;
  document.getElementById("metricIAUsos").textContent = `${iaUsos} preguntas`;

  // Si la IA no esta respondiendo, eso manda sobre el costo: de nada
  // sirve saber cuanto llevas gastado si tus clientes no la pueden usar.
  const saludIA = resumen?.ia?.salud || {};
  const detalleIA = document.getElementById("metricIACosto");
  const tarjetaIA = detalleIA?.closest(".metric-card");

  if (saludIA.estado && saludIA.estado !== "ok") {
    detalleIA.textContent = saludIA.detalle || "La IA no esta respondiendo.";
    detalleIA.classList.add("metric-alerta");
    if (tarjetaIA) tarjetaIA.classList.add("warning");
  } else {
    detalleIA.textContent = `Costo estimado: ${formatoDineroAdmin.format(iaCostoMin)} - ${formatoDineroAdmin.format(iaCostoMax)} MXN (aproximado)`;
    detalleIA.classList.remove("metric-alerta");
    if (tarjetaIA) tarjetaIA.classList.remove("warning");
  }
  document.getElementById("ingresoMRR").textContent = formatoDineroAdmin.format(mrr);
  document.getElementById("ingresoVencidas").textContent = vencidas;
  document.getElementById("ingresoSuspendidas").textContent = suspendidas;
}

function pintarResumenAdmin() {
  const contenedor = document.getElementById("listaEstadoGeneral");
  if (!contenedor) return;
  const negocios = resumenAdmin?.negocios || {};
  const licencias = resumenAdmin?.licencias || {};
  const dispositivos = resumenAdmin?.dispositivos || {};
  const ia = resumenAdmin?.ia || {};
  contenedor.innerHTML = [
    ["Negocios activos", negocios.activos || 0],
    ["Negocios en prueba", negocios.prueba || 0],
    ["Cuentas fantasma", negocios.fantasmas || 0],
    ["Licencias activas", licencias.activas || 0],
    ["Licencias vencidas", licencias.vencidas || 0],
    ["Equipos en linea", dispositivos.en_linea || 0],
    ["Sync con errores", dispositivos.sync_errores || 0],
    ["Preguntas de Nexo IA este mes", ia.usosNivel3Mes || 0]
  ].map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join("");
}

function negociosFiltradosAdmin() {
  const texto = String(document.getElementById("filtroClientesAdmin")?.value || "").toLowerCase();
  const estado = String(document.getElementById("filtroEstadoAdmin")?.value || "").toLowerCase();
  return negociosAdmin.filter(negocio => {
    const searchable = [
      negocio.nombre,
      negocio.slug,
      negocio.giro,
      negocio.negocio_estado,
      negocio.licencia_estado,
      negocio.licencia_modo,
      negocio.licencia_plan,
      negocio.license_key
    ].join(" ").toLowerCase();
    const matchTexto = !texto || searchable.includes(texto);
    const matchEstado = !estado || (estado === "fantasma" ? Boolean(negocio.anomalia_fantasma) : searchable.includes(estado));
    return matchTexto && matchEstado;
  });
}

function telefonoLimpioAdmin(valor) {
  const numero = String(valor || "").replace(/\D/g, "");
  return numero.length >= 10 ? numero : "";
}

// En el celular cada cliente llega cerrado (nombre, plan, vencimiento y estado); al tocarlo se abren sus datos y acciones.
function alternarClienteAdmin(elemento) {
  elemento.closest(".client-card")?.classList.toggle("abierta");
}

function marcarChipsClientesAdmin() {
  const valor = String(document.getElementById("filtroEstadoAdmin")?.value || "");
  document.querySelectorAll("#chipsClientesAdmin button").forEach(boton => boton.classList.toggle("activo", boton.dataset.estado === valor));
}

document.getElementById("chipsClientesAdmin")?.addEventListener("click", evento => {
  const boton = evento.target.closest("button[data-estado]");
  const select = document.getElementById("filtroEstadoAdmin");
  if (!boton || !select) return;
  select.value = boton.dataset.estado;
  marcarChipsClientesAdmin();
  pintarNegociosAdmin();
});
document.getElementById("filtroEstadoAdmin")?.addEventListener("change", marcarChipsClientesAdmin);

function pintarNegociosAdmin() {
  const board = document.getElementById("clientesBoardAdmin");
  if (!board) return;
  const lista = negociosFiltradosAdmin();

  if (!lista.length) {
    board.innerHTML = '<div class="empty">No hay clientes con ese filtro.</div>';
    return;
  }

  board.innerHTML = lista.map(negocio => {
    const modo = negocio.licencia_modo || "sin licencia";
    const licencia = negocio.licencia_estado || "sin licencia";
    const plan = negocio.licencia_plan || negocio.negocio_plan || "demo";
    const monto = formatoDineroAdmin.format(Number(negocio.monto_mensual || 0));
    const equipos = `${negocio.dispositivos_en_linea || 0}/${negocio.dispositivos || 0}`;
    const sistema = [negocio.plataforma, negocio.os_version, negocio.arch].filter(Boolean).join(" ");
    const update = negocio.update_available ? "Actualizacion pendiente" : "Al dia";
    const updateClase = negocio.update_available ? "warning" : "ok";
    const esFantasma = Boolean(negocio.anomalia_fantasma);
    return `
      <article class="client-card${esFantasma ? " client-card-fantasma" : ""}">
        <div class="client-main">
          <div class="client-titulo" onclick="alternarClienteAdmin(this)">
            <span class="eyebrow">${escaparHTMLAdmin(negocio.giro || "cliente")}</span>
            <h3>${escaparHTMLAdmin(negocio.nombre || negocio.slug)}</h3>
            <small>${escaparHTMLAdmin(plan)} · ${monto}/mes${negocio.fecha_vencimiento ? " · vence " + fechaCortaAdmin(negocio.fecha_vencimiento) : ""}</small>
            <small class="client-slug">${escaparHTMLAdmin(negocio.slug || "")}${negocio.dias_desde_creacion != null ? ` -- creado hace ${negocio.dias_desde_creacion} dia(s)` : ""}</small>
            <span class="client-flecha" aria-hidden="true">&rsaquo;</span>
          </div>
          <div class="client-actions">
            ${telefonoLimpioAdmin(negocio.telefono) ? `<a class="boton-enlace" href="tel:${telefonoLimpioAdmin(negocio.telefono)}">Llamar</a><a class="boton-enlace" href="https://wa.me/52${telefonoLimpioAdmin(negocio.telefono).slice(-10)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
            <button type="button" onclick="abrirLicenciaAdmin(${Number(negocio.id)})">Editar licencia</button>
            <button type="button" class="secondary" onclick="cambiarTipoNegocioAdmin(${Number(negocio.id)})">Tipo de negocio</button>
            <button type="button" class="secondary" onclick="abrirDiagnosticoEquiposAdmin(${Number(negocio.id)}, '${escaparHTMLAdmin(negocio.nombre || negocio.slug).replace(/'/g, "\\'")}')">Ver equipos (${equipos})</button>
            <button type="button" class="danger" onclick="eliminarClienteAdmin(${Number(negocio.id)})">${esFantasma ? "Revisar y eliminar" : "Eliminar"}</button>
          </div>
        </div>
        <div class="client-pills">
          <em class="pill ${pillClaseAdmin(negocio.negocio_estado)}">${escaparHTMLAdmin(negocio.negocio_estado || "-")}</em>
          <em class="pill ${pillClaseAdmin(modo)}">${escaparHTMLAdmin(modo)}</em>
          <em class="pill ${updateClase}">${update}</em>
          ${esFantasma ? '<em class="pill danger">Cuenta fantasma</em>' : ""}
          ${negocio.anomalia_posible_duplicado ? '<em class="pill warning">Posible duplicado</em>' : ""}
          ${negocio.tuvo_auto_provision ? '<em class="pill warning">Creado por conexion no reconocida</em>' : ""}
        </div>
        <div class="client-details">
          <div><span>Plan</span><strong>${escaparHTMLAdmin(plan)}</strong><small>${monto}/mes</small></div>
          <div><span>Licencia</span><strong>${escaparHTMLAdmin(negocio.license_key || "-")}</strong><small>${escaparHTMLAdmin(licencia)}</small></div>
          <div><span>Ultima conexion</span><strong>${fechaHoraCortaAdmin(negocio.ultimo_uso)}</strong><small>${equipos} equipos</small></div>
          <div><span>Ultima sync</span><strong>${fechaHoraCortaAdmin(negocio.ultima_sync)}</strong><small>${negocio.sync_pendientes || 0} pendientes / ${negocio.sync_errores || 0} errores</small></div>
          <div><span>Version</span><strong>${escaparHTMLAdmin(negocio.app_version || "-")}</strong><small>Latest ${escaparHTMLAdmin(negocio.latest_version || "-")}</small></div>
          <div><span>Sistema</span><strong>${escaparHTMLAdmin(sistema || "-")}</strong><small>Instalado ${fechaCortaAdmin(negocio.instalado_at || negocio.created_at)}</small></div>
        </div>
      </article>
    `;
  }).join("");
}

// Tipo de negocio (perfil estricto): el negocio lo elige una sola vez en su asistente
// de inicio y despues solo se cambia desde aqui.
const TIPOS_NEGOCIO_ADMIN = ["abarrotes", "ferreteria", "papeleria", "vinateria", "general"];

async function cambiarTipoNegocioAdmin(id) {
  const negocio = negociosAdmin.find(n => Number(n.id) === id) || {};
  const actual = String(negocio.giro || "").toLowerCase() || "(sin definir)";

  const respuesta = window.prompt(`Tipo de negocio de "${negocio.nombre || id}" (hoy: ${actual}).\nEscribe uno: ${TIPOS_NEGOCIO_ADMIN.join(", ")}`, actual);
  if (respuesta === null) return;

  const perfil = respuesta.trim().toLowerCase();

  if (!TIPOS_NEGOCIO_ADMIN.includes(perfil)) {
    await alertaAdmin("Escribe uno de: " + TIPOS_NEGOCIO_ADMIN.join(", "), "Tipo invalido", "alerta");
    return;
  }

  const confirmado = await confirmarAdmin(
    `Cambiar a "${perfil}" cambia el menu, los formularios y los avisos de ese negocio. Sus datos no se tocan. ¿Continuar?`,
    "Cambiar tipo de negocio",
    "alerta"
  );
  if (!confirmado) return;

  try {
    await apiAdmin(`/admin/api/negocios/${id}/perfil`, { method: "PATCH", body: JSON.stringify({ perfil }) });
    await alertaAdmin("Listo. El negocio lo verá la próxima vez que abra Nexo.", "Tipo de negocio actualizado", "exito");
    if (typeof cargarAdminNexo === "function") cargarAdminNexo();
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo cambiar.", "Error", "peligro");
  }
}

// Diagnostico remoto por equipo (ver plan "Alertas de errores..." y
// la peticion de seguimiento del dueno: "conectar mi compu a la del
// negocio para ver su estado" -- esto es la version sin control
// remoto real, solo los datos que cada equipo ya reporta solo
// (device-checkin.js en el cliente de escritorio) y que hoy nadie
// podia ver desagregados por equipo, solo como un resumen por
// negocio en la tarjeta de arriba. Reusa GET /admin/api/negocios/:id/
// dispositivos, que ya existia pero ningun archivo de admin lo
// consumia todavia.
async function abrirDiagnosticoEquiposAdmin(negocioId, nombreNegocio) {
  const modal = document.getElementById("modalDiagnosticoEquiposAdmin");
  const titulo = document.getElementById("diagnosticoEquiposTitulo");
  const contenedor = document.getElementById("listaDiagnosticoEquiposAdmin");
  if (!modal || !contenedor) return;

  titulo.textContent = `Equipos -- ${nombreNegocio}`;
  contenedor.innerHTML = '<div class="empty">Cargando...</div>';
  modal.hidden = false;

  try {
    const data = await apiAdmin(`/admin/api/negocios/${negocioId}/dispositivos`);
    pintarDiagnosticoEquiposAdmin(data.dispositivos || []);
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudo cargar el diagnostico.")}</div>`;
  }
}

function cerrarDiagnosticoEquiposAdmin() {
  const modal = document.getElementById("modalDiagnosticoEquiposAdmin");
  if (modal) modal.hidden = true;
}

function pintarDiagnosticoEquiposAdmin(dispositivos) {
  const contenedor = document.getElementById("listaDiagnosticoEquiposAdmin");
  if (!contenedor) return;

  if (!dispositivos.length) {
    contenedor.innerHTML = '<div class="empty">Este negocio no tiene ningun equipo de escritorio instalado todavia.</div>';
    return;
  }

  contenedor.innerHTML = dispositivos.map(eq => {
    const sistema = [eq.plataforma, eq.os_version, eq.arch].filter(Boolean).join(" -- ");
    const syncOk = Number(eq.sync_pendientes || 0) === 0 && Number(eq.sync_errores || 0) === 0;
    return `
      <div class="diagnostico-equipo-fila">
        <div class="diagnostico-equipo-cabecera">
          <strong>${escaparHTMLAdmin(eq.nombre_equipo || eq.device_id || "Equipo sin nombre")}</strong>
          <em class="pill ${eq.en_linea ? "ok" : "warning"}">${eq.en_linea ? "En linea" : "Sin conexion reciente"}</em>
          ${eq.update_available ? `<em class="pill warning">Actualizacion disponible (${escaparHTMLAdmin(eq.update_latest_version || "")})</em>` : ""}
          ${syncOk ? "" : `<em class="pill danger">${eq.sync_pendientes || 0} pendientes / ${eq.sync_errores || 0} errores de sync</em>`}
        </div>
        <div class="diagnostico-equipo-detalles">
          <div><span>Version instalada</span><strong>${escaparHTMLAdmin(eq.app_version || "-")}</strong></div>
          <div><span>Sistema</span><strong>${escaparHTMLAdmin(sistema || "-")}</strong></div>
          <div><span>Ultima conexion</span><strong>${fechaHoraCortaAdmin(eq.ultimo_checkin_at)}</strong></div>
          <div><span>Ultima sincronizacion</span><strong>${fechaHoraCortaAdmin(eq.last_sync_at)}</strong></div>
          <div><span>Instalado</span><strong>${fechaCortaAdmin(eq.installed_at)}</strong></div>
        </div>
        ${eq.sync_ultimo_error ? `<div class="diagnostico-equipo-error"><span>Ultimo error de sincronizacion:</span> ${escaparHTMLAdmin(eq.sync_ultimo_error)}</div>` : ""}
      </div>
    `;
  }).join("");
}

function pintarPlanesAdmin() {
  const contenedor = document.getElementById("planesAdmin");
  if (!contenedor) return;
  const filtroEstado = document.getElementById("filtroPlanesEstadoAdmin")?.value || "";
  const lista = filtroEstado
    ? negociosAdmin.filter(negocio => negocio.licencia_estado === filtroEstado)
    : negociosAdmin;
  const conteo = lista.reduce((acc, negocio) => {
    const plan = negocio.licencia_plan || negocio.negocio_plan || "demo";
    acc[plan] = (acc[plan] || 0) + 1;
    return acc;
  }, {});
  contenedor.innerHTML = Object.entries(conteo).length
    ? Object.entries(conteo).map(([plan, total]) => `<div><span>${escaparHTMLAdmin(plan)}</span><strong>${total}</strong></div>`).join("")
    : '<div><span>Sin planes</span><strong>0</strong></div>';
}

async function cargarDescuentoFundadoresAdmin() {
  const contenedor = document.getElementById("descuentoFundadorAdmin");
  if (!contenedor) return;

  try {
    const data = await apiAdmin("/admin/api/descuento-fundadores");
    pintarDescuentoFundadoresAdmin(data);
  } catch (error) {
    contenedor.innerHTML = `<p class="hint">${escaparHTMLAdmin(error.message || "No se pudo cargar el descuento de fundadores.")}</p>`;
  }
}

function pintarDescuentoFundadoresAdmin(data) {
  const contenedor = document.getElementById("descuentoFundadorAdmin");
  if (!contenedor) return;

  if (!data.existe) {
    contenedor.innerHTML = `
      <p class="hint">Los primeros clientes que contraten un plan se quedan con 40% de descuento de por vida. Crea el cupon una sola vez -- el cupo no se puede cambiar despues (usa el dashboard de Stripe para eso).</p>
      <label>Cupo de clientes fundadores
        <input type="number" id="descuentoFundadorCupo" min="1" max="1000" step="1" value="50">
      </label>
      <button type="button" onclick="crearDescuentoFundadoresAdmin()">Crear cupon 40% de por vida</button>
    `;
    return;
  }

  const restantes = data.restantes ?? "-";
  contenedor.innerHTML = `
    <div class="money-list">
      <div><span>Codigo</span><strong>${escaparHTMLAdmin(data.codigo)}</strong></div>
      <div><span>Descuento</span><strong>${escaparHTMLAdmin(data.porcentaje)}% de por vida</strong></div>
      <div><span>Usados / cupo</span><strong>${escaparHTMLAdmin(data.usados)} / ${escaparHTMLAdmin(data.cupo)}</strong></div>
      <div><span>Restantes</span><strong>${escaparHTMLAdmin(restantes)}</strong></div>
    </div>
    <p class="hint">Se aplica solo al primer pago de cada negocio -- ${data.activo ? "activo, sin que el cliente escriba nada en el checkout." : "cupon desactivado desde Stripe."}</p>
  `;
}

async function crearDescuentoFundadoresAdmin() {
  const cupo = Number(document.getElementById("descuentoFundadorCupo")?.value || 0);

  if (!Number.isInteger(cupo) || cupo < 1) {
    await alertaAdmin("Escribe un cupo valido (numero entero, minimo 1).", "Falta el cupo", "alerta");
    return;
  }

  try {
    const data = await apiAdmin("/admin/api/descuento-fundadores", {
      method: "POST",
      body: JSON.stringify({ cupo })
    });
    pintarDescuentoFundadoresAdmin(data);
    await alertaAdmin(`Cupon ${data.codigo} creado con cupo para ${data.cupo} clientes.`, "Descuento de fundadores", "exito");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo crear el cupon.", "Error", "peligro");
  }
}

// ---- Limpieza de negocios: se marcan los que se QUEDAN y se borran los demás ----
let limpiezaConservarAdmin = new Set();
const haceDiasAdmin = valor => (valor ? (Date.now() - new Date(valor).getTime()) / 86400000 : Infinity);
const pagaAdmin = n => Boolean(n.ultimo_pago_at) || Number(n.monto_mensual || 0) > 0 && String(n.licencia_estado) === "activa" && Boolean(n.stripe_customer_id);
const usaAdmin = n => haceDiasAdmin(n.ultimo_uso) <= 30;

function pintarLimpiezaAdmin() {
  const lista = document.getElementById("limpiezaListaAdmin");
  const barra = document.getElementById("limpiezaBarraAdmin");
  if (!lista || !barra) return;

  const ordenados = [...negociosAdmin].sort((a, b) => (Number(pagaAdmin(b)) - Number(pagaAdmin(a))) || (Number(usaAdmin(b)) - Number(usaAdmin(a))) || String(a.nombre).localeCompare(String(b.nombre), "es"));
  lista.innerHTML = ordenados.map(n => {
    const conserva = limpiezaConservarAdmin.has(Number(n.id));
    return `<label class="limpieza-fila ${conserva ? "conserva" : ""}">
      <input type="checkbox" ${conserva ? "checked" : ""} onchange="alternarConservarAdmin(${Number(n.id)})">
      <span class="limpieza-texto"><b>${escaparHTMLAdmin(n.nombre || n.slug)}</b>
        <small>#${Number(n.id)} · ${escaparHTMLAdmin(n.giro || "negocio")} · ${n.ultimo_uso ? "último uso " + fechaCortaAdmin(n.ultimo_uso) : "nunca lo han usado"}</small></span>
      <span class="limpieza-marcas">${pagaAdmin(n) ? '<em class="pill danger">Paga</em>' : ""}${usaAdmin(n) ? '<em class="pill trial">Lo usan</em>' : ""}</span>
    </label>`;
  }).join("") || `<div class="empty">No hay negocios.</div>`;

  const aBorrar = negociosAdmin.filter(n => !limpiezaConservarAdmin.has(Number(n.id)));
  barra.innerHTML = `<span>Te quedas con <b>${limpiezaConservarAdmin.size}</b> · se borrarían <b>${aBorrar.length}</b></span>
    <button type="button" class="danger" ${limpiezaConservarAdmin.size && aBorrar.length ? "" : "disabled"} onclick="borrarNegociosLimpiezaAdmin()">Borrar los ${aBorrar.length} que no marqué</button>`;
}

function alternarConservarAdmin(id) {
  if (limpiezaConservarAdmin.has(id)) limpiezaConservarAdmin.delete(id); else limpiezaConservarAdmin.add(id);
  pintarLimpiezaAdmin();
}

function marcarLimpiezaAdmin(tipo) {
  limpiezaConservarAdmin = new Set(tipo === "ninguno" ? [] : negociosAdmin.filter(tipo === "pagan" ? pagaAdmin : usaAdmin).map(n => Number(n.id)).concat([...limpiezaConservarAdmin]));
  pintarLimpiezaAdmin();
}

async function borrarNegociosLimpiezaAdmin() {
  const aBorrar = negociosAdmin.filter(n => !limpiezaConservarAdmin.has(Number(n.id)));
  if (!limpiezaConservarAdmin.size || !aBorrar.length) return;

  const delicados = aBorrar.filter(n => pagaAdmin(n) || usaAdmin(n));
  const nombres = aBorrar.slice(0, 12).map(n => "• " + (n.nombre || n.slug)).join("\n") + (aBorrar.length > 12 ? `\n• ...y ${aBorrar.length - 12} más` : "");
  const aviso = delicados.length ? `\n\nOJO: ${delicados.length} de ellos pagan o lo usaron en los últimos 30 días (${delicados.slice(0, 4).map(n => n.nombre).join(", ")}${delicados.length > 4 ? "..." : ""}).` : "";

  if (!await confirmarAdmin(`Se van a borrar ${aBorrar.length} negocios con TODOS sus datos. No se puede deshacer.\n\n${nombres}${aviso}`, "Borrar negocios", "peligro")) return;
  const texto = await pedirTextoAdmin(`Para confirmar escribe BORRAR ${aBorrar.length}`, "", "Confirmar borrado");
  if (texto === null) return;
  if (String(texto).trim().toUpperCase() !== `BORRAR ${aBorrar.length}`) { await alertaAdmin("El texto no coincide. No se borró nada.", "Confirmación inválida", "alerta"); return; }

  const barra = document.getElementById("limpiezaBarraAdmin");
  let hechos = 0;

  for (const n of aBorrar) {
    if (barra) barra.innerHTML = `<span>Borrando ${hechos + 1} de ${aBorrar.length}: ${escaparHTMLAdmin(n.nombre || n.slug)}...</span>`;

    try {
      await apiAdmin(`/admin/api/negocios/${Number(n.id)}`, { method: "DELETE", body: JSON.stringify({ confirmarSlug: n.slug }) });
      hechos++;
    } catch (error) {
      await alertaAdmin(`Se borraron ${hechos} y se detuvo en "${n.nombre || n.slug}": ${error.message || "no se pudo borrar"}. Los demás siguen intactos.`, "Se detuvo", "peligro");
      break;
    }
  }

  await cargarAdminNexo().catch(() => {});
  limpiezaConservarAdmin = new Set([...limpiezaConservarAdmin].filter(id => negociosAdmin.some(n => Number(n.id) === id)));
  pintarLimpiezaAdmin();
  if (hechos === aBorrar.length) await alertaAdmin(`Listo: se borraron ${hechos} negocios.`, "Limpieza terminada", "exito");
}

// ---- Recargas: repartir saldo a los negocios y cuentas propias de Taecel ----
const dineroAdmin = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let cupoRecargasAdmin = [];
let cuentasTaecelAdmin = [];

function nombreNegocioAdmin(id) {
  const n = negociosAdmin.find(item => Number(item.id) === Number(id));
  return n?.nombre || `Negocio ${id}`;
}

const tieneCuentaPropiaAdmin = id => cuentasTaecelAdmin.some(c => Number(c.negocioId) === Number(id));

function llenarSelectsNegociosAdmin() {
  const ordenados = [...negociosAdmin].sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"));

  ["cupoNegocioAdmin", "cuentaNegocioAdmin"].forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;
    const previo = select.value;
    select.innerHTML = `<option value="">Elige un negocio...</option>` + ordenados.map(n => `<option value="${Number(n.id)}">${escaparHTMLAdmin(n.nombre || "Sin nombre")} (#${Number(n.id)})${id === "cupoNegocioAdmin" && tieneCuentaPropiaAdmin(n.id) ? " · cuenta propia, va en Mi Red" : ""}</option>`).join("");
    if (previo) select.value = previo;
    mejorarSelectNegociosAdmin(select);
  });
}

// El desplegable de negocios se vuelve un buscador: escribes parte del nombre y tocas el que quieres.
function mejorarSelectNegociosAdmin(select) {
  if (!select) return;
  let caja = document.getElementById(select.id + "Buscar");
  if (!caja) {
    caja = document.createElement("div");
    caja.id = select.id + "Buscar";
    caja.className = "buscador-negocio";
    caja.innerHTML = `<input type="search" placeholder="Escribe el nombre del negocio" autocomplete="off"><div class="buscador-negocio-lista" hidden></div>`;
    select.insertAdjacentElement("afterend", caja);
    select.hidden = true;
    const entrada = caja.querySelector("input");
    const lista = caja.querySelector(".buscador-negocio-lista");
    const mostrar = () => {
      const q = entrada.value.trim().toLowerCase();
      const opciones = [...select.options].filter(o => o.value && (!q || o.textContent.toLowerCase().includes(q))).slice(0, 12);
      lista.innerHTML = opciones.length ? opciones.map(o => `<button type="button" data-id="${o.value}">${escaparHTMLAdmin(o.textContent)}</button>`).join("") : `<p>No hay negocios con ese nombre.</p>`;
      lista.hidden = false;
    };
    entrada.addEventListener("focus", mostrar);
    entrada.addEventListener("input", () => { select.value = ""; mostrar(); });
    lista.addEventListener("click", evento => {
      const boton = evento.target.closest("button[data-id]");
      if (!boton) return;
      select.value = boton.dataset.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      entrada.value = boton.textContent;
      lista.hidden = true;
    });
    document.addEventListener("click", evento => { if (!caja.contains(evento.target)) lista.hidden = true; });
  }
  const elegido = select.options[select.selectedIndex];
  caja.querySelector("input").value = select.value && elegido ? elegido.textContent : "";
}

function pintarResumenRecargasAdmin() {
  const contenedor = document.getElementById("recargasStatsAdmin");
  if (!contenedor) return;
  const repartido = cupoRecargasAdmin.reduce((suma, n) => suma + Number(n.saldo || 0), 0);
  const cobrado = cupoRecargasAdmin.reduce((suma, n) => suma + Number(n.abonadoTotal || 0), 0);
  contenedor.innerHTML = `
    <div class="rc-adm-stat"><span>Saldo repartido hoy</span><strong>${dineroAdmin(repartido)}</strong><small>Lo que los negocios aún pueden gastar</small></div>
    <div class="rc-adm-stat"><span>Total que te han pagado</span><strong>${dineroAdmin(cobrado)}</strong><small>Suma de todos los abonos</small></div>
    <div class="rc-adm-stat"><span>Negocios con saldo</span><strong>${cupoRecargasAdmin.length}</strong><small>Venden mientras les alcance</small></div>
    <div class="rc-adm-stat"><span>Cuentas propias de Taecel</span><strong>${cuentasTaecelAdmin.length}</strong><small>Venden con su propio saldo</small></div>`;
}

async function cargarRecargasAdmin() {
  llenarSelectsNegociosAdmin();
  await Promise.all([cargarCupoRecargasAdmin(), cargarCuentasTaecelAdmin(), cargarTraspasosAdmin()]);
  llenarSelectsNegociosAdmin();
  pintarResumenRecargasAdmin();
  cargarMiDineroAdmin();
  cargarVentaRecargasAdmin();
}

function elegirParteRecargasAdmin(parte) {
  document.getElementById("recParteVender").hidden = parte !== "vender";
  document.getElementById("recParteDinero").hidden = parte !== "dinero";
  document.querySelectorAll("#chipsRecargasAdmin button").forEach(b => b.classList.toggle("activo", b.dataset.parte === parte));
  if (parte === "dinero") cargarMiDineroAdmin();
}

// ---- Mi dinero: saldo real de Taecel, repartido, libre y ganancia ----
const dinero2Admin = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const entero2Admin = v => "$" + Number(v || 0).toLocaleString("es-MX", { maximumFractionDigits: 0 });
let resumenRecargasAdmin = null;

// Tarjeta azul de saldo: la misma que ven los negocios en su pantalla de Recargas.
function bannerSaldoRecargasAdmin(etiqueta, saldo, minis, nota, bajo) {
  const porcentaje = saldo == null ? 4 : Math.max(4, Math.min(100, Math.round((saldo / 3000) * 100)));
  return `<section class="rc-saldo ${bajo ? "rc-bajo" : ""}">
    <div class="rc-saldo-brillo" aria-hidden="true"></div>
    <div class="rc-saldo-izq"><span class="rc-etiqueta">${etiqueta}</span><strong class="rc-saldo-monto">${saldo == null ? "—" : dinero2Admin(saldo)}</strong>
      <div class="rc-barra" aria-hidden="true"><i style="width:${porcentaje}%"></i></div><small>${escaparHTMLAdmin(nota)}</small></div>
    <div class="rc-saldo-der">${minis}</div>
  </section>`;
}

async function cargarMiDineroAdmin() {
  const caja = document.getElementById("miDineroAdmin");
  if (!caja) return;
  try {
    const r = await apiAdmin("/admin/api/mis-recargas/resumen");
    resumenRecargasAdmin = r;
    const saldo = r.taecel.saldoRecargas;
    if (!document.getElementById("botonDepositoAdmin")) caja.insertAdjacentHTML("afterend", '<button type="button" id="botonDepositoAdmin" class="rc-adm-principal" style="width:100%;margin:10px 0" onclick="depositarAdmin()">+ Agregar saldo a mi cuenta</button>');
    caja.innerHTML = bannerSaldoRecargasAdmin("Tengo en Taecel", saldo,
      `<div class="rc-mini"><span>Repartido</span><b>${entero2Admin(r.repartido)}</b></div>
       <div class="rc-mini"><span>Libre (mío)</span><b>${r.libre == null ? "—" : entero2Admin(r.libre)}</b></div>
       <div class="rc-mini rc-mini-verde"><span>Ganancia del mes</span><b>${dinero2Admin(r.ganancia.mes)}</b></div>`,
      r.taecel.error || `Hoy ganaste ${dinero2Admin(r.ganancia.hoy)} · en total ${dinero2Admin(r.ganancia.total)} (aprox.)`, saldo != null && saldo < 500);
  } catch (error) {
    caja.innerHTML = bannerSaldoRecargasAdmin("Tengo en Taecel", null, "", error.message || "No se pudo cargar.", true);
  }
  pintarRecargarAdmin();
}

// ---- Recargar un número desde el admin (mismo flujo y diseño que en los negocios: compañía → número → monto → confirmar) ----
const OPERADORAS_ADMIN = [
  { id: "telcel", nombre: "Telcel", sigla: "T", carrier: "1", color: "#0a6dd8", tinta: "#fff", montos: [10, 20, 30, 50, 80, 100, 150, 200, 300, 500] },
  { id: "att", nombre: "AT&T", sigla: "A", carrier: "5", color: "#00a3e0", tinta: "#fff", montos: [10, 20, 30, 50, 70, 100, 120, 150, 200, 300] },
  { id: "movistar", nombre: "Movistar", sigla: "M", carrier: "2", color: "#0b9b3a", tinta: "#fff", montos: [10, 20, 30, 50, 60, 80, 100, 120, 150, 200, 300, 500] },
  { id: "unefon", nombre: "Unefon", sigla: "U", carrier: "4", color: "#f2c200", tinta: "#1f1700", montos: [10, 20, 30, 50, 70, 100, 120, 150, 200, 300] },
  { id: "bait", nombre: "Bait", sigla: "B", carrier: "239", color: "#ffb800", tinta: "#1f1700", montos: [30, 50, 60, 100, 120, 125, 135, 200, 230, 250, 300, 349, 500] },
  { id: "virgin", nombre: "Virgin", sigla: "V", carrier: "11", color: "#d4112a", tinta: "#fff", montos: [10, 20, 30, 40, 50, 100, 150, 200, 300, 500] },
  { id: "weex", nombre: "Weex", sigla: "W", carrier: "93", color: "#7c3aed", tinta: "#fff", montos: [10, 20, 30, 40, 50, 60, 70, 80, 100, 120, 150, 200, 250, 300, 500] }
];
const PASOS_RECARGA_ADMIN = ["Compañía", "Número", "Monto", "Confirmar"];
let catalogoRecargaAdmin = null;
let historialRecargasAdmin = [];
let ventaRecargaAdmin = { paso: 1, operadora: "", numero: "", monto: 0, token: "", enCurso: false, mensaje: null };

const nuevoTokenRecargaAdmin = () => "adm" + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 24) : String(Date.now()) + Math.random().toString(36).slice(2, 10));
const operadoraAdmin = id => OPERADORAS_ADMIN.find(o => o.id === id);
const numeroBonitoAdmin = d => (d.length <= 3 ? d : d.length <= 6 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`);
const marcaOperadoraAdmin = (o, clase = "") => `<span class="rc-marca ${clase}" style="--mc:${o.color};--mt:${o.tinta}"><img src="/img/marcas/${o.carrier}.png" alt="" loading="lazy" onerror="this.parentNode.classList.add('rc-sin-logo');this.remove()"><b>${o.sigla}</b></span>`;

function montosDeAdmin(o) {
  const delCatalogo = catalogoRecargaAdmin ? [...new Set((catalogoRecargaAdmin.productos || []).filter(p => p.carrierId === o.carrier && p.monto >= 10 && p.monto <= 500).map(p => p.monto))].sort((a, b) => a - b) : [];
  return delCatalogo.length ? delCatalogo : o.montos;
}

async function cargarVentaRecargasAdmin() {
  if (!ventaRecargaAdmin.token) ventaRecargaAdmin.token = nuevoTokenRecargaAdmin();
  pintarRecargarAdmin();
  try { if (!catalogoRecargaAdmin) { catalogoRecargaAdmin = await apiAdmin("/admin/api/mis-recargas/productos"); pintarRecargarAdmin(); } } catch (error) { ventaRecargaAdmin.mensaje = { tipo: "error", texto: error.message || "No se pudo cargar el catálogo de Taecel." }; pintarRecargarAdmin(); }
  cargarHistorialRecargasAdmin();
}

function pintarRecargarAdmin() {
  const raiz = document.getElementById("recParteVender");
  if (!raiz) return;
  const v = ventaRecargaAdmin;
  const o = operadoraAdmin(v.operadora);
  const hoyFilas = historialRecargasAdmin.filter(r => new Date(r.t).toDateString() === new Date().toDateString() && r.estado === "exitosa");
  const saldo = resumenRecargasAdmin?.taecel?.saldoRecargas ?? null;
  const max = !o ? 1 : v.numero.length !== 10 ? 2 : !v.monto ? 3 : 4;
  const paso = Math.min(v.paso, max);

  const banner = bannerSaldoRecargasAdmin("Mi saldo de recargas", saldo,
    `<div class="rc-mini"><span>Vendido hoy</span><b>${entero2Admin(hoyFilas.reduce((s, r) => s + r.monto, 0))}</b></div>
     <div class="rc-mini rc-mini-verde"><span>Ganancia hoy</span><b>${dinero2Admin(hoyFilas.reduce((s, r) => s + r.comision, 0))}</b></div>
     <div class="rc-mini"><span>Recargas hoy</span><b>${hoyFilas.length}</b></div>`,
    saldo != null && saldo < 500 ? "⚠ Tu saldo está bajo: agrega en Taecel para no quedarte sin recargar." : "Sale de tu cuenta de Taecel; la ganancia es toda tuya.", saldo != null && saldo < 500);

  const pasos = `<ol class="rc-pasos" aria-label="Pasos de la recarga" style="--rc-color:${o ? o.color : "#1d5fd1"};--rc-tinta:${o ? o.tinta : "#fff"}">${PASOS_RECARGA_ADMIN.map((nombre, i) => {
    const n = i + 1;
    return `<li class="rc-pn ${n < paso ? "rc-hecho" : ""} ${n === paso ? "rc-actual" : ""}"><button type="button" onclick="irPasoRecargaAdmin(${n})" ${n > max || n === paso ? "disabled" : ""}><i>${n < paso ? "✓" : n}</i><span>${nombre}</span></button></li>`;
  }).join("")}</ol>`;

  let contenido = "";
  if (paso === 1) {
    contenido = `<section class="rc-paso rc-p"><h3>¿De qué compañía es el chip?</h3><p class="rc-sub">Toca la compañía y seguimos.</p>
      <div class="rc-operadoras">${OPERADORAS_ADMIN.map((x, i) => `<button type="button" class="rc-op ${v.operadora === x.id ? "rc-sel" : ""}" onclick="elegirOperadoraRecargaAdmin('${x.id}')" style="--rc-color:${x.color};--rc-tinta:${x.tinta};--i:${i}">${marcaOperadoraAdmin(x)}<span>${x.nombre}</span></button>`).join("")}</div></section>`;
  } else if (paso === 2) {
    contenido = `<section class="rc-paso rc-p rc-p2"><h3>¿A qué número?</h3><p class="rc-sub">Escríbelo con calma: una recarga hecha no se puede deshacer.</p>
      <div class="rc-numero ${v.numero.length === 10 ? "rc-ok" : ""}"><span class="rc-lada">🇲🇽 +52</span>
        <input id="recNumeroAdmin" style="background:transparent !important;border:0 !important;box-shadow:none !important;padding:0" type="tel" inputmode="numeric" autocomplete="off" placeholder="(442) 123-4567" maxlength="14" value="${escaparHTMLAdmin(numeroBonitoAdmin(v.numero))}" aria-label="Número de celular a 10 dígitos">
        <i class="rc-check" aria-hidden="true">✓</i></div>
      <button type="button" class="rc-sigue" id="recSigueAdmin" onclick="irPasoRecargaAdmin(3)" ${v.numero.length === 10 ? "" : "disabled"}>Continuar</button></section>`;
  } else if (paso === 3) {
    const montos = montosDeAdmin(o);
    contenido = `<section class="rc-paso rc-p"><h3>¿De cuánto?</h3><p class="rc-sub">Toca el monto y vemos el resumen.</p>
      <div class="rc-montos">${montos.map((m, i) => `<button type="button" class="rc-monto ${v.monto === m ? "rc-sel" : ""}" onclick="elegirMontoRecargaAdmin(${m})" style="--i:${i}">${entero2Admin(m)}</button>`).join("")}</div></section>`;
  } else {
    contenido = `<section class="rc-paso rc-p rc-p4" style="--rc-color:${o.color};--rc-tinta:${o.tinta}"><h3>Revisa y confirma</h3>
      <div class="rc-ficha"><span class="rc-chip-op">${marcaOperadoraAdmin(o, "rc-chica")}${o.nombre}</span>
        <div class="rc-grande">${entero2Admin(v.monto)}</div>
        <div class="rc-linea"><span>Número</span><b>${escaparHTMLAdmin(numeroBonitoAdmin(v.numero))}</b></div>
        <div class="rc-linea"><span>Sale de tu saldo de Taecel</span><b>${dinero2Admin(v.monto)}</b></div></div>
      ${v.mensaje ? `<p class="${v.mensaje.tipo === "ok" ? "rc-ok-msg" : "rc-error"}" role="alert">${escaparHTMLAdmin(v.mensaje.texto)}</p>` : ""}
      <button type="button" class="rc-recargar" onclick="hacerRecargaAdmin()" ${v.enCurso ? "disabled" : ""}>${v.enCurso ? "Enviando a Taecel..." : "Recargar " + entero2Admin(v.monto)}</button></section>`;
  }

  const aviso = paso !== 4 && v.mensaje ? `<p class="${v.mensaje.tipo === "ok" ? "rc-ok-msg" : "rc-error"}" role="alert">${escaparHTMLAdmin(v.mensaje.texto)}</p>` : "";

  const filas = historialRecargasAdmin.slice(0, 5).map(r => {
    const x = operadoraAdmin(r.operadora);
    const est = { exitosa: ["rc-est-ok", "Exitosa"], pendiente: ["rc-est-pend", "Pendiente"], enviada: ["rc-est-pend", "Pendiente"], fallida: ["rc-est-mal", "Fallida"] }[r.estado] || ["rc-est-pend", escaparHTMLAdmin(r.estado)];
    return `<article class="rc-fila">${x ? marcaOperadoraAdmin(x, "rc-mini") : ""}<div class="rc-fila-info"><b>${escaparHTMLAdmin(numeroBonitoAdmin(r.numero))}</b><small>${x ? x.nombre : escaparHTMLAdmin(r.operadora)} · ${fechaHoraCortaAdmin(r.t)}</small></div>
      <div class="rc-fila-der"><strong>${entero2Admin(r.monto)}</strong><span class="rc-estado ${est[0]}">${est[1]}</span></div></article>`;
  }).join("");
  const recientes = `<section class="rc-recientes"><div class="rc-recientes-cab"><h3>Últimas recargas</h3></div>${filas || '<p class="rc-vacio">Todavía no has hecho recargas desde aquí.</p>'}</section>`;

  raiz.innerHTML = banner + pasos + contenido + aviso + recientes;
  document.getElementById("recNumeroAdmin")?.addEventListener("input", entradaNumeroRecargaAdmin);
}

function entradaNumeroRecargaAdmin(evento) {
  const campo = evento.target;
  ventaRecargaAdmin.numero = campo.value.replace(/\D/g, "").slice(0, 10);
  campo.value = numeroBonitoAdmin(ventaRecargaAdmin.numero);
  campo.closest(".rc-numero")?.classList.toggle("rc-ok", ventaRecargaAdmin.numero.length === 10);
  const sigue = document.getElementById("recSigueAdmin");
  if (sigue) sigue.disabled = ventaRecargaAdmin.numero.length !== 10;
}

function irPasoRecargaAdmin(paso) { ventaRecargaAdmin.paso = paso; ventaRecargaAdmin.mensaje = null; pintarRecargarAdmin(); }
function elegirOperadoraRecargaAdmin(id) { ventaRecargaAdmin.operadora = id; ventaRecargaAdmin.monto = 0; ventaRecargaAdmin.paso = 2; ventaRecargaAdmin.mensaje = null; pintarRecargarAdmin(); document.getElementById("recNumeroAdmin")?.focus(); }
function elegirMontoRecargaAdmin(monto) { ventaRecargaAdmin.monto = monto; ventaRecargaAdmin.paso = 4; ventaRecargaAdmin.mensaje = null; pintarRecargarAdmin(); }

async function hacerRecargaAdmin() {
  const v = ventaRecargaAdmin;
  const o = operadoraAdmin(v.operadora);
  if (v.enCurso || !o || !v.monto || v.numero.length !== 10) return;

  if (!await confirmarAdmin(`Recargar ${entero2Admin(v.monto)} de ${o.nombre} al ${numeroBonitoAdmin(v.numero)}.\n\nSale de tu saldo de Taecel y no se puede deshacer.`, "Confirmar recarga", "alerta")) return;

  v.enCurso = true;
  v.mensaje = null;
  pintarRecargarAdmin();
  const numero = v.numero;
  const monto = v.monto;
  const animacion = animacionAdmin("Enviando recarga...");

  try {
    const r = await apiAdmin("/admin/api/mis-recargas/recargar", { method: "POST", body: JSON.stringify({ token: v.token, operadora: v.operadora, numero, monto }) });
    v.mensaje = { tipo: "ok", texto: r.pendiente ? "Enviada. Taecel aún no confirma; revisa el historial en un momento." : `Listo: ${entero2Admin(monto)} al ${numeroBonitoAdmin(numero)}. Folio ${r.recarga?.folio || "—"}.` };
    if (r.pendiente) animacion.duda("Recarga enviada", v.mensaje.texto); else animacion.bien("¡Recarga hecha!", v.mensaje.texto);
    v.token = nuevoTokenRecargaAdmin();
    v.numero = ""; v.monto = 0; v.operadora = ""; v.paso = 1;
  } catch (error) {
    // Con el mismo token un reintento no cobra dos veces; si Taecel rechazo, se genera token nuevo para poder volver a intentar.
    v.mensaje = { tipo: "error", texto: error.message || "No se pudo hacer la recarga." };
    if (/confirmar con Taecel/i.test(v.mensaje.texto)) animacion.duda("Sin confirmar", v.mensaje.texto); else animacion.mal("No se hizo la recarga", v.mensaje.texto);
    if (!/confirmar con Taecel/i.test(error.message || "")) v.token = nuevoTokenRecargaAdmin();
  } finally {
    v.enCurso = false;
    pintarRecargarAdmin();
    cargarHistorialRecargasAdmin();
    cargarMiDineroAdmin();
  }
}

async function cargarHistorialRecargasAdmin() {
  try {
    historialRecargasAdmin = (await apiAdmin("/admin/api/mis-recargas/historial")).recargas || [];
  } catch (error) { /* el historial es solo informativo */ }
  pintarRecargarAdmin();
}

async function cargarCupoRecargasAdmin() {
  const contenedor = document.getElementById("cupoRecargasAdmin");
  if (!contenedor) return;

  try {
    const data = await apiAdmin("/admin/api/recargas-cupo");
    cupoRecargasAdmin = data.negocios || [];
    contenedor.innerHTML = cupoRecargasAdmin.length
      ? `<div class="rc-adm-lista">${cupoRecargasAdmin.map(n => `
          <div class="rc-adm-fila">
            <span class="rc-adm-inicial">${escaparHTMLAdmin(String(n.nombre || "?").trim().charAt(0).toUpperCase())}</span>
            <div class="rc-adm-fila-info"><strong>${escaparHTMLAdmin(n.nombre || "Negocio " + n.negocioId)}</strong><small>Comisión ${n.comisionPct || 0}% · ha pagado ${dineroAdmin(n.abonadoTotal)}</small></div>
            <div class="rc-adm-fila-saldo ${Number(n.saldo) <= 0 ? "rc-adm-cero" : ""}"><strong>${dineroAdmin(n.saldo)}</strong><button type="button" class="secondary" onclick="elegirNegocioCupoAdmin(${Number(n.negocioId)})">Abonar</button></div>
          </div>`).join("")}</div>`
      : `<p class="hint">Todavía no hay negocios con saldo. Pasa saldo al primero con el formulario.</p>`;
  } catch (error) {
    contenedor.innerHTML = `<p class="hint">${escaparHTMLAdmin(error.message || "No se pudo cargar.")}</p>`;
  }
}

function elegirNegocioCupoAdmin(id) {
  const select = document.getElementById("cupoNegocioAdmin");
  if (select) { select.value = String(id); mejorarSelectNegociosAdmin(select); }
  ponerComisionGuardadaAdmin();
  document.getElementById("cupoMontoAdmin")?.focus();
  select?.scrollIntoView({ behavior: "smooth", block: "center" });
}

document.addEventListener("click", evento => {
  const chip = evento.target.closest?.(".rc-adm-chips [data-monto]");
  if (!chip) return;
  const campo = document.getElementById("cupoMontoAdmin");
  if (campo) campo.value = chip.dataset.monto;
  pintarVistaCupoAdmin();
});

// ---- Comision: lo que se le regala de saldo extra, a la vista antes de confirmar ----
const extraComisionAdmin = (monto, pct) => monto > 0 && pct > 0 ? Math.round(monto * pct) / 100 : 0;

function ponerComisionGuardadaAdmin() {
  const id = Number(document.getElementById("cupoNegocioAdmin")?.value);
  const campo = document.getElementById("cupoComisionAdmin");
  if (!campo) return;
  const guardado = cupoRecargasAdmin.find(n => Number(n.negocioId) === id)?.comisionPct;
  campo.value = guardado ? String(guardado) : "";
  pintarVistaCupoAdmin();
}

function pintarVistaCupoAdmin() {
  const vista = document.getElementById("cupoVistaAdmin");
  if (!vista) return;
  const id = Number(document.getElementById("cupoNegocioAdmin")?.value);
  const monto = Number(document.getElementById("cupoMontoAdmin")?.value);
  const pct = Number(document.getElementById("cupoComisionAdmin")?.value);
  const extra = extraComisionAdmin(monto, pct);
  vista.hidden = !(id > 0 && monto > 0);
  if (vista.hidden) return;
  const nombre = escaparHTMLAdmin(nombreNegocioAdmin(id));
  vista.innerHTML = extra > 0
    ? `<span>${nombre} tiene ${pct}% de comisión: se le abonan <b>${dinero2Admin(extra)} extra</b>.</span><strong>Recibe ${dinero2Admin(monto + extra)}</strong>`
    : `<span>${nombre} no tiene comisión.</span><strong>Recibe ${dinero2Admin(monto)}</strong>`;
}

function comisionTraspasoAdmin() {
  const enviar = document.getElementById("traspasoDireccionAdmin")?.value !== "recuperar";
  const monto = Number(document.getElementById("traspasoMontoAdmin")?.value) || 0;
  const pct = enviar ? Number(document.getElementById("traspasoComisionAdmin")?.value) || 0 : 0;
  const extra = extraComisionAdmin(monto, Math.min(pct, 20));
  return { monto, pct: Math.min(pct, 20), extra, total: Math.round((monto + extra) * 100) / 100 };
}

function pintarVistaTraspasoAdmin() {
  const vista = document.getElementById("traspasoVistaAdmin");
  if (!vista) return;
  const c = comisionTraspasoAdmin();
  vista.hidden = !(c.extra > 0);
  if (!vista.hidden) vista.innerHTML = `<span>Comisión de ${c.pct}%: se mandan <b>${dinero2Admin(c.extra)} extra</b>, de tu cuenta.</span><strong>Salen ${dinero2Admin(c.total)}</strong>`;
}

// El ultimo porcentaje que se le mando a esa cuenta, para no teclearlo cada vez.
let historialTraspasosAdmin = [];
function ponerComisionTraspasoAdmin() {
  const id = Number(document.getElementById("traspasoNegocioAdmin")?.value);
  const campo = document.getElementById("traspasoComisionAdmin");
  if (!campo || document.activeElement === campo) return;
  const ultimo = historialTraspasosAdmin.find(t => Number(t.negocioId) === id && t.direccion === "enviar" && t.estado === "aplicado");
  campo.value = /comision \(([\d.]+) pct\)/i.exec(ultimo?.nota || "")?.[1] || "";
  pintarVistaTraspasoAdmin();
}

document.addEventListener("input", evento => {
  if (["cupoMontoAdmin", "cupoComisionAdmin"].includes(evento.target.id)) pintarVistaCupoAdmin();
  if (["traspasoMontoAdmin", "traspasoComisionAdmin"].includes(evento.target.id)) pintarVistaTraspasoAdmin();
});
document.addEventListener("change", evento => {
  if (evento.target.id === "cupoNegocioAdmin") ponerComisionGuardadaAdmin();
  if (evento.target.id === "traspasoNegocioAdmin") ponerComisionTraspasoAdmin();
  if (evento.target.id === "traspasoDireccionAdmin") pintarVistaTraspasoAdmin();
});

async function depositarAdmin() {
  try { await window.nexoDeposito(await apiAdmin("/admin/api/mis-recargas/deposito"), "aire"); }
  catch (error) { await alertaAdmin(error.message || "No se pudo cargar.", "Error", "peligro"); }
}

// ---- Animacion de "enviando" y del resultado (recarga, pasar saldo y traspaso) ----
function animacionAdmin(titulo) {
  if (!document.getElementById("animAdminCss")) {
    const estilo = document.createElement("style");
    estilo.id = "animAdminCss";
    estilo.textContent = `.anim-adm{position:fixed;inset:0;z-index:100000;display:grid;place-items:center;padding:24px;background:rgba(10,14,22,.6);animation:anim-f .15s ease-out}
.anim-adm>div{width:min(340px,100%);background:#fff;color:#16202c;border-radius:22px;padding:28px 22px 20px;text-align:center;box-shadow:0 24px 60px rgba(10,14,22,.35)}
.anim-adm h3{margin:16px 0 6px;font-size:21px;color:#16202c}.anim-adm p{margin:0;color:#4b5666;line-height:1.45;white-space:pre-line}
.anim-adm i{display:grid;place-items:center;width:84px;height:84px;margin:0 auto;border-radius:50%;font-style:normal;font-size:44px;font-weight:800;color:#fff}
.anim-adm .va i{border:7px solid #e3e9f2;border-top-color:#1f62c4;box-sizing:border-box;animation:anim-g .8s linear infinite}
.anim-adm .ok i{background:#16a34a;animation:anim-p .45s cubic-bezier(.2,1.6,.4,1)}.anim-adm .mal i{background:#dc2626;animation:anim-t .45s}
.anim-adm .duda i{background:#d97706;animation:anim-p .45s cubic-bezier(.2,1.6,.4,1)}
.anim-adm button{width:100%;margin-top:18px;min-height:48px;border:0;border-radius:12px;background:#1f62c4;color:#fff;font-weight:700;font-size:16px}
@keyframes anim-f{from{opacity:0}}@keyframes anim-g{to{transform:rotate(360deg)}}@keyframes anim-p{from{transform:scale(.3);opacity:0}}@keyframes anim-t{20%,60%{transform:translateX(-10px)}40%,80%{transform:translateX(10px)}}`;
    document.head.appendChild(estilo);
  }
  const capa = document.createElement("div");
  capa.className = "anim-adm";
  capa.setAttribute("role", "alertdialog");
  const pintar = (clase, icono, encabezado, texto) => {
    capa.innerHTML = `<div class="${clase}"><i aria-hidden="true">${icono}</i><h3>${escaparHTMLAdmin(encabezado)}</h3><p>${escaparHTMLAdmin(texto)}</p>${clase === "va" ? "" : '<button type="button">Entendido</button>'}</div>`;
    capa.querySelector("button")?.addEventListener("click", () => capa.remove());
    if (clase !== "va") navigator.vibrate?.(clase === "mal" ? [80, 60, 80] : 60);
  };
  pintar("va", "", titulo, "No cierres la app.");
  document.body.appendChild(capa);
  return {
    bien: (encabezado, texto) => pintar("ok", "✓", encabezado, texto),
    mal: (encabezado, texto) => pintar("mal", "✕", encabezado, texto),
    duda: (encabezado, texto) => pintar("duda", "…", encabezado, texto)
  };
}

async function abonarCupoRecargasAdmin() {
  const negocioId = Number(document.getElementById("cupoNegocioAdmin")?.value || 0);
  const montoTexto = document.getElementById("cupoMontoAdmin")?.value ?? "";
  const monto = Number(montoTexto || 0);
  const comision = document.getElementById("cupoComisionAdmin")?.value ?? "";
  const nota = document.getElementById("cupoNotaAdmin")?.value || "";

  if (!Number.isInteger(negocioId) || negocioId < 1) { await alertaAdmin("Elige a qué negocio le vas a pasar saldo.", "Falta el negocio", "alerta"); return; }
  if (!monto && comision === "") { await alertaAdmin("Escribe cuánto te pagó, o un porcentaje si solo quieres cambiar su comisión.", "Falta el monto", "alerta"); return; }

  const nombre = nombreNegocioAdmin(negocioId);
  if (!(monto < 0) && tieneCuentaPropiaAdmin(negocioId)) {
    await alertaAdmin(`${nombre} tiene su propia cuenta de Taecel y vende con ese saldo; anotarle aquí no le sirve. Pásale el saldo en Taecel: Mi Red, botón "Traspasos y Retiros" en su renglón.`, "Va en Mi Red", "alerta");
    return;
  }
  const partes = [];
  const extra = extraComisionAdmin(monto, Number(comision));
  if (monto > 0) partes.push(`pasarle ${dineroAdmin(monto)} de saldo${extra ? ` más ${dineroAdmin(extra)} de comisión (${Number(comision)}%), en total ${dineroAdmin(monto + extra)},` : ""}`);
  if (monto < 0) partes.push(`quitarle ${dineroAdmin(Math.abs(monto))} de saldo`);
  if (!monto) partes.push(`dejar su comisión en ${Number(comision)}%`);
  if (!await confirmarAdmin(`Vas a ${partes.join(" y ")} a ${nombre}. ¿Está bien?`, "Confirmar", "alerta")) return;

  const animacion = animacionAdmin("Pasando saldo...");
  try {
    const data = await apiAdmin("/admin/api/recargas-cupo/abonar", {
      method: "POST",
      body: JSON.stringify({ negocioId, monto, comisionPct: comision === "" ? 0 : Number(comision), nota })
    });
    animacion.bien("¡Listo!", `${data.nombre || nombre} ahora tiene ${dineroAdmin(data.saldo)} de saldo.${data.extra ? `\nIncluye ${dineroAdmin(data.extra)} de comisión (${data.comisionPct}%).` : ""}`);
    ["cupoMontoAdmin", "cupoNotaAdmin"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    pintarVistaCupoAdmin();
    cargarRecargasAdmin();
  } catch (error) {
    animacion.mal("No se pasó el saldo", error.message || "No se pudo pasar el saldo.");
  }
}

// Cuenta de Taecel propia de cada negocio (recargas-cuentas.js): se crea con RegistroCuenta y sus claves quedan cifradas en el servidor.
async function cargarCuentasTaecelAdmin() {
  const contenedor = document.getElementById("cuentasTaecelAdmin");
  if (!contenedor) return;

  try {
    const data = await apiAdmin("/admin/api/recargas-cuentas");
    cuentasTaecelAdmin = data.cuentas || [];
    contenedor.innerHTML = cuentasTaecelAdmin.length
      ? `<div class="rc-adm-lista">${cuentasTaecelAdmin.map(c => `
          <div class="rc-adm-fila">
            <span class="rc-adm-inicial">${escaparHTMLAdmin(String(c.nombre || "?").trim().charAt(0).toUpperCase())}</span>
            <div class="rc-adm-fila-info"><strong>${escaparHTMLAdmin(c.nombre || "Negocio " + c.negocioId)}</strong><small>Titular ${escaparHTMLAdmin(c.titular)} · ${escaparHTMLAdmin(c.correo)}</small></div>
            <div class="rc-adm-fila-saldo"><small>Cuenta ${escaparHTMLAdmin(c.cuentaId)}</small><small>Referencia ${escaparHTMLAdmin(c.referenciaPagos)}</small></div>
          </div>`).join("")}</div>`
      : `<p class="hint">Todavía ningún negocio tiene cuenta propia de Taecel.</p>`;
  } catch (error) {
    contenedor.innerHTML = `<p class="hint">${escaparHTMLAdmin(error.message || "No se pudo cargar.")}</p>`;
  }
}

async function activarCuentaTaecelAdmin() {
  const valor = id => document.getElementById(id)?.value?.trim() || "";
  const cuerpo = { negocioId: Number(valor("cuentaNegocioAdmin")), nombre: valor("cuentaNombreAdmin"), apellidos: valor("cuentaApellidosAdmin"), correo: valor("cuentaCorreoAdmin"), telefono: valor("cuentaTelefonoAdmin") };

  if (!Number.isInteger(cuerpo.negocioId) || cuerpo.negocioId < 1) { await alertaAdmin("Elige el negocio.", "Falta el negocio", "alerta"); return; }
  if (!cuerpo.nombre || !cuerpo.apellidos || !cuerpo.correo || !cuerpo.telefono) { await alertaAdmin("Llena nombre, apellidos, correo y teléfono del titular.", "Faltan datos", "alerta"); return; }
  if (!await confirmarAdmin(`Se va a crear una cuenta de Taecel para ${nombreNegocioAdmin(cuerpo.negocioId)} a nombre de ${cuerpo.nombre} ${cuerpo.apellidos}. Esto no se puede repetir. ¿Seguimos?`, "Crear cuenta", "alerta")) return;

  try {
    const data = await apiAdmin("/admin/api/recargas-cuentas/activar", { method: "POST", body: JSON.stringify(cuerpo) });
    await alertaAdmin(`${data.nombre}: cuenta de Taecel ${data.cuentaId} creada. Su referencia para depositar es ${data.referenciaPagos}. Sus accesos de Taecel llegan a ${data.correo}.`, "Cuenta creada", "exito");
    ["cuentaNombreAdmin", "cuentaApellidosAdmin", "cuentaCorreoAdmin", "cuentaTelefonoAdmin"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    cargarRecargasAdmin();
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo crear la cuenta.", "Error", "peligro");
  }
}

// ---- Traspasos de saldo de Taecel (recargas-traspasos.js): dinero real entre la cuenta de la distribuidora y las de su red ----
let tokenTraspasoAdmin = "";
let saldosTraspasosAdmin = null;
let traspasoEnCursoAdmin = false;
const nuevoTokenTraspasoAdmin = () => "tr" + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 28) : String(Date.now()) + Math.random().toString(36).slice(2, 12));
const estadoTraspasoAdmin = { aplicado: "Listo", fallido: "No se hizo", incierto: "Sin confirmar", enviando: "Enviando" };

async function cargarTraspasosAdmin() {
  const aviso = document.getElementById("traspasosAvisoAdmin");
  const historial = document.getElementById("traspasosHistorialAdmin");
  if (!aviso || !historial) return;
  if (!tokenTraspasoAdmin) tokenTraspasoAdmin = nuevoTokenTraspasoAdmin();

  try {
    const r = await apiAdmin("/admin/api/traspasos");
    aviso.innerHTML = r.listo ? "" : `<p class="hint">⚠ ${escaparHTMLAdmin(r.motivo)}</p>`;
    const select = document.getElementById("traspasoNegocioAdmin");
    if (select) {
      const anterior = select.value;
      select.innerHTML = r.cuentas.length
        ? r.cuentas.map(c => `<option value="${c.negocioId}">${escaparHTMLAdmin(c.nombre || "Negocio " + c.negocioId)} · cuenta ${escaparHTMLAdmin(c.cuentaId)}</option>`).join("")
        : '<option value="">Ningún negocio tiene cuenta propia</option>';
      if (anterior) select.value = anterior;
    }
    historialTraspasosAdmin = r.historial || [];
    ponerComisionTraspasoAdmin();
    historial.innerHTML = r.historial.length
      ? `<div class="rc-adm-lista">${r.historial.map(t => `
          <div class="rc-adm-fila">
            <span class="rc-adm-inicial">${t.direccion === "enviar" ? "→" : "←"}</span>
            <div class="rc-adm-fila-info"><strong>${t.direccion === "enviar" ? "Enviado a" : "Recuperado de"} ${escaparHTMLAdmin(t.nombre || "cuenta " + t.cuentaDestino)}</strong>
              <small>${new Date(t.fecha).toLocaleString("es-MX")} · ${escaparHTMLAdmin(t.bolsaTexto)}${t.mensaje ? " · " + escaparHTMLAdmin(t.mensaje) : ""}</small></div>
            <div class="rc-adm-fila-saldo"><strong>${dinero2Admin(t.monto)}</strong><small>${estadoTraspasoAdmin[t.estado] || t.estado}</small></div>
          </div>`).join("")}</div>`
      : '<p class="hint">Todavía no has hecho traspasos desde aquí.</p>';
  } catch (error) {
    historial.innerHTML = `<p class="hint">${escaparHTMLAdmin(error.message || "No se pudo cargar.")}</p>`;
  }
  pintarFormularioTraspasoAdmin();
}

// Consulta a Taecel cuánto hay en la cuenta de la distribuidora y en cada cuenta de la red (tarda unos segundos).
async function verSaldosTraspasosAdmin() {
  const caja = document.getElementById("traspasosSaldosAdmin");
  if (!caja) return;
  caja.innerHTML = '<p class="hint">Consultando a Taecel...</p>';

  try {
    saldosTraspasosAdmin = await apiAdmin("/admin/api/traspasos/saldos");
    const fila = (nombre, cuenta, s) => `<div class="rc-adm-fila"><span class="rc-adm-inicial">${escaparHTMLAdmin(String(nombre).charAt(0).toUpperCase())}</span>
      <div class="rc-adm-fila-info"><strong>${escaparHTMLAdmin(nombre)}</strong><small>Cuenta ${escaparHTMLAdmin(cuenta)}</small></div>
      <div class="rc-adm-fila-saldo">${s.error ? `<small>${escaparHTMLAdmin(s.error)}</small>` : `<strong>${s.recargas == null ? "—" : dinero2Admin(s.recargas)}</strong><small>Servicios ${s.servicios == null ? "—" : dinero2Admin(s.servicios)}</small>`}</div></div>`;
    caja.innerHTML = `<div class="rc-adm-lista">${fila("Mi cuenta (distribuidora)", saldosTraspasosAdmin.distribuidora.cuentaId, saldosTraspasosAdmin.distribuidora)}${saldosTraspasosAdmin.cuentas.map(c => fila(c.nombre || "Negocio " + c.negocioId, c.cuentaId, c)).join("")}</div>`;
  } catch (error) {
    caja.innerHTML = `<p class="hint">${escaparHTMLAdmin(error.message || "No se pudieron consultar los saldos.")}</p>`;
  }
  pintarFormularioTraspasoAdmin();
}

function pintarFormularioTraspasoAdmin() {
  const resumen = document.getElementById("traspasoResumenAdmin");
  if (!resumen) return;
  const direccion = document.getElementById("traspasoDireccionAdmin")?.value;
  const negocioId = Number(document.getElementById("traspasoNegocioAdmin")?.value);
  const bolsa = Number(document.getElementById("traspasoBolsaAdmin")?.value);
  const cuenta = saldosTraspasosAdmin?.cuentas?.find(c => Number(c.negocioId) === negocioId);
  const origen = direccion === "recuperar" ? cuenta : saldosTraspasosAdmin?.distribuidora;
  const disponible = origen ? (bolsa === 2 ? origen.servicios : origen.recargas) : null;
  resumen.textContent = disponible != null ? `Puedes mandar hasta ${dinero2Admin(disponible)} de esa bolsa.` : "Toca “Ver saldos” para saber cuánto hay disponible antes de mandar.";
}

async function hacerTraspasoAdmin() {
  if (traspasoEnCursoAdmin) return;
  const direccion = document.getElementById("traspasoDireccionAdmin")?.value;
  const negocioId = Number(document.getElementById("traspasoNegocioAdmin")?.value);
  const bolsa = Number(document.getElementById("traspasoBolsaAdmin")?.value);
  const comision = comisionTraspasoAdmin();
  const monto = comision.total;
  const escrita = document.getElementById("traspasoNotaAdmin")?.value?.trim() || "";
  const nota = comision.extra ? `Incluye ${comision.extra.toFixed(2)} de comision (${comision.pct} pct)${escrita ? ". " + escrita : ""}`.slice(0, 150) : escrita;

  if (!Number.isInteger(negocioId) || negocioId < 1) { await alertaAdmin("Elige la cuenta de la red.", "Falta la cuenta", "alerta"); return; }
  if (!(monto > 0)) { await alertaAdmin("Escribe cuánto quieres traspasar.", "Falta el monto", "alerta"); return; }

  const nombre = document.getElementById("traspasoNegocioAdmin").selectedOptions[0]?.textContent.split(" · ")[0] || "esa cuenta";
  const bolsaTexto = bolsa === 2 ? "servicios" : "tiempo aire";
  const frase = direccion === "enviar" ? `Vas a ENVIAR ${dinero2Admin(monto)} de ${bolsaTexto} de TU cuenta a la cuenta de ${nombre}.` : `Vas a RECUPERAR ${dinero2Admin(monto)} de ${bolsaTexto} de la cuenta de ${nombre} hacia TU cuenta.`;
  const detalle = comision.extra ? `\nSon ${dinero2Admin(comision.monto)} más ${dinero2Admin(comision.extra)} de comisión (${comision.pct}%).` : "";
  if (!await confirmarAdmin(`${frase}${detalle}\n\nEs dinero real y no se puede deshacer desde Nexo. ¿Lo hacemos?`, "Hacer traspaso", "alerta")) return;

  traspasoEnCursoAdmin = true;
  const animacion = animacionAdmin("Haciendo el traspaso...");
  try {
    const r = await apiAdmin("/admin/api/traspasos", { method: "POST", body: JSON.stringify({ token: tokenTraspasoAdmin, direccion, negocioId, bolsa, monto, nota }) });
    animacion.bien("¡Traspaso hecho!", `${dinero2Admin(r.traspaso.monto)} ${direccion === "enviar" ? "enviados a" : "recuperados de"} ${nombre}.${detalle}`);
    tokenTraspasoAdmin = nuevoTokenTraspasoAdmin();
    document.getElementById("traspasoMontoAdmin").value = "";
    document.getElementById("traspasoNotaAdmin").value = "";
  } catch (error) {
    // Si Taecel no confirmó, el mismo intento no se repite: se pide uno nuevo solo cuando de verdad no se hizo (el servidor ya avisó cuál fue el caso).
    if (!/NO lo repitas/i.test(error.message || "")) tokenTraspasoAdmin = nuevoTokenTraspasoAdmin();
    const motivo = error.message || "No se pudo hacer el traspaso.";
    if (/NO lo repitas/i.test(motivo)) animacion.duda("Sin confirmar", motivo); else animacion.mal("No se hizo el traspaso", motivo);
  } finally {
    traspasoEnCursoAdmin = false;
    saldosTraspasosAdmin = null;
    document.getElementById("traspasosSaldosAdmin").innerHTML = "";
    cargarTraspasosAdmin();
  }
}

// ==========================================================================
// Banco de imagenes global -- rediseno premium: tiles de proveedor,
// metricas, importacion masiva con cola en el navegador, grilla con
// panel de detalle, solicitudes de fotografia.
// ==========================================================================

let bancoImagenesPaginaActual = 1;
let bancoImagenesBuscarActual = "";
let bancoImagenesBuscarTimeout = null;
let bancoImagenesMarcaFiltro = "";
let bancoImagenesOrdenActual = "recientes";
let bancoImagenesCodigoSeleccionado = null;
let bancoImagenesTabDetalleActual = "info";
let bancoImagenesObserverThumbs = null;

const BANCO_IMAGENES_COLORES = {
  diprofer: "#2563eb", gafi: "#ea580c", truper: "#dc2626", volteck: "#7c3aed",
  urrea: "#0f766e", pretul: "#b45309", foy: "#be185d"
};
const BANCO_IMAGENES_PALETA_RESPALDO = ["#0d6efd", "#7c3aed", "#0f766e", "#b45309", "#be185d", "#0891b2", "#4338ca", "#15803d"];

function colorParaMarcaBanco(marca) {
  const clave = String(marca || "").trim().toLowerCase();
  if (!clave) return "#667085";
  if (BANCO_IMAGENES_COLORES[clave]) return BANCO_IMAGENES_COLORES[clave];
  let hash = 0;
  for (let i = 0; i < clave.length; i++) hash = (hash * 31 + clave.charCodeAt(i)) >>> 0;
  return BANCO_IMAGENES_PALETA_RESPALDO[hash % BANCO_IMAGENES_PALETA_RESPALDO.length];
}

function formatoBytesAdmin(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ---- Tiles de proveedor + franja de metricas ----

async function cargarResumenBancoImagenes() {
  try {
    const data = await apiAdmin("/admin/api/banco-imagenes/resumen");
    pintarTilesBancoImagenes(data);
    pintarMetricasBancoImagenes(data);
    pintarFiltroMarcaBancoImagenes(data.marcas || []);
  } catch (error) {
    const tiles = document.getElementById("tilesBancoImagenes");
    if (tiles) tiles.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudo cargar el resumen.")}</div>`;
  }
}

function pintarTilesBancoImagenes(data) {
  const contenedor = document.getElementById("tilesBancoImagenes");
  if (!contenedor) return;

  const marcas = data.marcas || [];

  if (!marcas.length) {
    contenedor.innerHTML = `<div class="empty">Sin proveedores todavia -- importa un .zip para empezar.</div>`;
    return;
  }

  const tileTodos = `
    <div class="banco-imagenes-tile${bancoImagenesMarcaFiltro === "" ? " activo" : ""}" style="--tile-color:#0d6efd" onclick="seleccionarTileBancoImagenes('')">
      <div class="banco-imagenes-tile-icono">∗</div>
      <div>
        <strong>Ver todos los proveedores</strong>
        <span>${data.totalCodigos} imagenes</span>
      </div>
    </div>
  `;

  const tilesMarca = marcas.map(m => {
    const color = colorParaMarcaBanco(m.marca);
    const activo = bancoImagenesMarcaFiltro === m.marca ? " activo" : "";
    const inicial = m.marca === "Sin marca" ? "?" : m.marca.trim().charAt(0).toUpperCase();
    return `
      <div class="banco-imagenes-tile${activo}" style="--tile-color:${color}" onclick="seleccionarTileBancoImagenes('${escaparHTMLAdmin(m.marca).replace(/'/g, "\\'")}')">
        <div class="banco-imagenes-tile-icono">${escaparHTMLAdmin(inicial)}</div>
        <div>
          <strong>${escaparHTMLAdmin(m.marca)}</strong>
          <span>${m.totalCodigos} imagenes</span>
        </div>
      </div>
    `;
  }).join("");

  contenedor.innerHTML = tileTodos + tilesMarca;
}

function seleccionarTileBancoImagenes(marca) {
  bancoImagenesMarcaFiltro = marca;
  const select = document.getElementById("filtroMarcaBancoImagenes");
  if (select) select.value = marca;
  cargarResumenBancoImagenes();
  cargarBancoImagenesAdmin(1);
}

function pintarFiltroMarcaBancoImagenes(marcas) {
  const select = document.getElementById("filtroMarcaBancoImagenes");
  if (!select) return;
  const actual = select.value;
  select.innerHTML = `<option value="">Todas las marcas</option>` + marcas.map(m =>
    `<option value="${escaparHTMLAdmin(m.marca)}">${escaparHTMLAdmin(m.marca)} (${m.totalCodigos})</option>`
  ).join("");
  select.value = actual || "";
}

function pintarMetricasBancoImagenes(data) {
  const contenedor = document.getElementById("metricasBancoImagenes");
  if (!contenedor) return;

  contenedor.innerHTML = `
    <article class="metric-card strong">
      <span>Imagenes totales</span>
      <strong>${data.totalCodigos}</strong>
      <small>Codigos con foto principal</small>
    </article>
    <article class="metric-card">
      <span>Fotos totales</span>
      <strong>${data.totalFotos}</strong>
      <small>Incluye galeria</small>
    </article>
    <article class="metric-card sync">
      <span>Marcas</span>
      <strong>${data.totalMarcas}</strong>
      <small>Proveedores distintos</small>
    </article>
    <article class="metric-card">
      <span>Almacenamiento</span>
      <strong>${formatoBytesAdmin(data.tamanoTotalBytes)}</strong>
      <small>Bytes reales en base de datos</small>
    </article>
    <article class="metric-card warning">
      <span>Ultima actualizacion</span>
      <strong style="font-size:16px;">${data.actualizadoRecienteAt ? fechaHoraCortaAdmin(data.actualizadoRecienteAt) : "-"}</strong>
      <small>Import mas reciente</small>
    </article>
  `;
}

// ---- Grilla + buscador + orden ----

async function cargarBancoImagenesAdmin(pagina = 1) {
  const contenedor = document.getElementById("grillaBancoImagenes");
  if (!contenedor) return;

  bancoImagenesPaginaActual = pagina;
  bancoImagenesOrdenActual = document.getElementById("ordenBancoImagenes")?.value || "recientes";
  const marcaSelect = document.getElementById("filtroMarcaBancoImagenes")?.value || "";
  if (marcaSelect !== bancoImagenesMarcaFiltro) bancoImagenesMarcaFiltro = marcaSelect;

  try {
    const params = new URLSearchParams({ pagina: String(pagina), orden: bancoImagenesOrdenActual });
    if (bancoImagenesBuscarActual) params.set("buscar", bancoImagenesBuscarActual);
    if (bancoImagenesMarcaFiltro) params.set("marca", bancoImagenesMarcaFiltro);
    const data = await apiAdmin(`/admin/api/banco-imagenes?${params.toString()}`);
    pintarGrillaBancoImagenesAdmin(data);
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudo cargar el banco de imagenes.")}</div>`;
  }
}

function buscarBancoImagenesAdmin(texto) {
  clearTimeout(bancoImagenesBuscarTimeout);
  bancoImagenesBuscarTimeout = setTimeout(() => {
    bancoImagenesBuscarActual = String(texto || "").trim();
    cargarBancoImagenesAdmin(1);
  }, 250);
}

function pintarGrillaBancoImagenesAdmin(data) {
  const contenedor = document.getElementById("grillaBancoImagenes");
  const paginacion = document.getElementById("paginacionBancoImagenes");
  if (!contenedor) return;

  if (bancoImagenesObserverThumbs) {
    bancoImagenesObserverThumbs.disconnect();
    bancoImagenesObserverThumbs = null;
  }

  if (!data.items.length) {
    contenedor.innerHTML = `<div class="empty">Sin imagenes todavia -- sube un .zip arriba para empezar.</div>`;
    if (paginacion) paginacion.innerHTML = "";
    return;
  }

  contenedor.innerHTML = data.items.map(item => `
    <article class="banco-imagenes-item${bancoImagenesCodigoSeleccionado === item.codigo ? " seleccionado" : ""}" data-codigo="${escaparHTMLAdmin(item.codigo)}" onclick="abrirDetalleBancoImagenAdmin('${escaparHTMLAdmin(item.codigo).replace(/'/g, "\\'")}')">
      <div class="banco-imagenes-thumb" id="thumb-${escaparHTMLAdmin(item.codigo)}" data-codigo="${escaparHTMLAdmin(item.codigo)}">
        <span class="empty">···</span>
        <span class="banco-imagenes-punto" title="Disponible"></span>
        <span class="banco-imagenes-badge-fotos">${1 + item.totalGaleria} foto${item.totalGaleria === 0 ? "" : "s"}</span>
      </div>
      <div class="banco-imagenes-info">
        <strong>${escaparHTMLAdmin(item.codigo)}</strong>
        <span>${escaparHTMLAdmin(item.marca || "Sin marca")}${item.ancho && item.alto ? ` · ${item.ancho}×${item.alto}` : ""}</span>
        <small>${formatoBytesAdmin(item.tamanoBytes)} · ${fechaCortaAdmin(item.actualizadoAt)}</small>
      </div>
    </article>
  `).join("");

  // Miniaturas perezosas -- solo se piden cuando la tarjeta entra en
  // pantalla, en vez de disparar todas las peticiones de una vez.
  bancoImagenesObserverThumbs = new IntersectionObserver(entradas => {
    entradas.forEach(entrada => {
      if (!entrada.isIntersecting) return;
      const codigo = entrada.target.dataset.codigo;
      bancoImagenesObserverThumbs.unobserve(entrada.target);
      cargarThumbnailBancoImagenAdmin(codigo);
    });
  }, { rootMargin: "200px" });

  contenedor.querySelectorAll(".banco-imagenes-thumb").forEach(el => bancoImagenesObserverThumbs.observe(el));

  const totalPaginas = Math.max(1, Math.ceil(data.total / data.porPagina));
  if (paginacion) {
    paginacion.innerHTML = totalPaginas > 1
      ? `
        <button type="button" class="ghost" ${data.pagina <= 1 ? "disabled" : ""} onclick="cargarBancoImagenesAdmin(${data.pagina - 1})">Anterior</button>
        <span>Pagina ${data.pagina} de ${totalPaginas}</span>
        <button type="button" class="ghost" ${data.pagina >= totalPaginas ? "disabled" : ""} onclick="cargarBancoImagenesAdmin(${data.pagina + 1})">Siguiente</button>
      `
      : "";
  }
}

// <img src> no puede llevar el header x-admin-key -- se pide la imagen
// como blob autenticado y se convierte a un object URL, mismo recurso ya
// usado para exportar clientes a JSON (exportarClientesAdmin), aplicado
// aqui a bytes de imagen en vez de JSON.
async function cargarThumbnailBancoImagenAdmin(codigo) {
  const contenedor = document.getElementById(`thumb-${codigo}`);
  if (!contenedor) return;

  try {
    const respuesta = await fetch(`/admin/api/banco-imagenes/${encodeURIComponent(codigo)}/principal`, {
      headers: { "x-admin-key": adminKeyActual() }
    });
    if (!respuesta.ok) throw new Error("No se pudo cargar la miniatura");
    const blob = await respuesta.blob();
    const url = URL.createObjectURL(blob);
    const img = document.createElement("img");
    img.src = url;
    img.alt = codigo;
    contenedor.querySelector("span.empty")?.replaceWith(img);
  } catch (error) {
    const marcador = contenedor.querySelector("span.empty");
    if (marcador) marcador.textContent = "Sin imagen";
  }
}

async function eliminarBancoImagenAdmin(codigo) {
  const confirmar = await confirmarAdmin(`¿Eliminar la imagen del codigo ${codigo} del banco de Nexo? Esto no afecta las fichas de producto donde ya se haya usado.`, "Eliminar del banco", "alerta");
  if (!confirmar) return;

  try {
    await apiAdmin(`/admin/api/banco-imagenes/${encodeURIComponent(codigo)}`, { method: "DELETE" });
    if (bancoImagenesCodigoSeleccionado === codigo) {
      bancoImagenesCodigoSeleccionado = null;
      const panel = document.getElementById("panelDetalleBancoImagenes");
      if (panel) panel.innerHTML = `<div class="banco-imagenes-detalle-vacio">Selecciona una imagen para ver su detalle</div>`;
    }
    await Promise.all([cargarBancoImagenesAdmin(bancoImagenesPaginaActual), cargarResumenBancoImagenes()]);
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo eliminar la imagen.", "Error", "peligro");
  }
}

async function descargarImagenBancoAdmin(codigo) {
  try {
    const respuesta = await fetch(`/admin/api/banco-imagenes/${encodeURIComponent(codigo)}/principal`, {
      headers: { "x-admin-key": adminKeyActual() }
    });
    if (!respuesta.ok) throw new Error("No se pudo descargar la imagen");
    const blob = await respuesta.blob();
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = `${codigo}.jpg`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo descargar la imagen.", "Error", "peligro");
  }
}

function reemplazarImagenBancoAdmin(codigo) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".zip";
  input.onchange = async () => {
    const archivo = input.files?.[0];
    if (!archivo) return;
    try {
      // false a proposito -- "Reemplazar" es una accion explicita sobre
      // UN codigo ya conocido, quiere sobreescribirlo si o si, no
      // saltarlo por ya tener foto.
      await subirZipBancoImagenesAdmin(archivo, "", () => {}, false);
      await Promise.all([cargarBancoImagenesAdmin(bancoImagenesPaginaActual), cargarResumenBancoImagenes()]);
      await abrirDetalleBancoImagenAdmin(codigo);
      await alertaAdmin("Imagen reemplazada -- se importo el ZIP y se actualizo el codigo si venia incluido.", "Listo", "exito");
    } catch (error) {
      await alertaAdmin(error.message || "No se pudo reemplazar la imagen.", "Error", "peligro");
    }
  };
  input.click();
}

// ---- Panel de detalle (pestanas Informacion / Usos / Historial) ----

async function abrirDetalleBancoImagenAdmin(codigo) {
  bancoImagenesCodigoSeleccionado = codigo;
  bancoImagenesTabDetalleActual = "info";

  document.querySelectorAll(".banco-imagenes-item").forEach(el => {
    el.classList.toggle("seleccionado", el.dataset.codigo === codigo);
  });

  const panel = document.getElementById("panelDetalleBancoImagenes");
  if (!panel) return;
  panel.innerHTML = `<div class="banco-imagenes-detalle-vacio">Cargando...</div>`;

  try {
    const data = await apiAdmin(`/admin/api/banco-imagenes/${encodeURIComponent(codigo)}/detalle`);
    await pintarPanelDetalleBancoImagenes(data);
  } catch (error) {
    panel.innerHTML = `<div class="banco-imagenes-detalle-vacio">${escaparHTMLAdmin(error.message || "No se pudo cargar el detalle.")}</div>`;
  }
}

async function pintarPanelDetalleBancoImagenes(data) {
  const panel = document.getElementById("panelDetalleBancoImagenes");
  if (!panel) return;

  const codigo = data.codigo;

  panel.innerHTML = `
    <div class="banco-imagenes-detalle-preview" id="detallePreviewBanco"><span class="empty">Cargando...</span></div>
    <div class="banco-imagenes-detalle-tiras" id="detalleTirasBanco"></div>
    <div class="banco-imagenes-detalle-codigo">${escaparHTMLAdmin(codigo)}</div>
    <div class="banco-imagenes-detalle-tabs">
      <button type="button" class="activo" data-tab="info" onclick="cambiarTabDetalleBancoImagenes('info')">Informacion</button>
      <button type="button" data-tab="usos" onclick="cambiarTabDetalleBancoImagenes('usos')">Usos (${data.usos})</button>
      <button type="button" data-tab="historial" onclick="cambiarTabDetalleBancoImagenes('historial')">Historial</button>
    </div>
    <div class="banco-imagenes-detalle-tabpanel activo" data-tab-panel="info">
      <div class="banco-imagenes-detalle-campo"><span>Marca</span><span>${escaparHTMLAdmin(data.marca || "Sin marca")}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Resolucion</span><span>${data.principal.ancho && data.principal.alto ? `${data.principal.ancho}×${data.principal.alto} px` : "-"}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Tamano</span><span>${formatoBytesAdmin(data.principal.tamanoBytes)}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Fotos de galeria</span><span>${data.galeria.length}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Fuente (ZIP)</span><span>${escaparHTMLAdmin(data.origen || "-")}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Creado</span><span>${fechaHoraCortaAdmin(data.creadoAt)}</span></div>
      <div class="banco-imagenes-detalle-campo"><span>Actualizado</span><span>${fechaHoraCortaAdmin(data.actualizadoAt)}</span></div>
    </div>
    <div class="banco-imagenes-detalle-tabpanel" data-tab-panel="usos">
      <div class="banco-imagenes-detalle-campo"><span>Total de usos</span><span>${data.usos}</span></div>
      <p class="hint" style="font-size:12px;color:var(--muted);">Cuantas veces un negocio Pro copio esta foto (o una de su galeria) a su propia ficha de producto.</p>
    </div>
    <div class="banco-imagenes-detalle-tabpanel" data-tab-panel="historial">
      ${data.historial.length ? data.historial.map(fila => `
        <div class="banco-imagenes-detalle-historial-fila">
          <strong>${escaparHTMLAdmin(fila.negocioNombre)}</strong>
          <span>${fechaHoraCortaAdmin(fila.fecha)}${fila.fotoGaleria ? " · foto de galeria" : " · foto principal"}</span>
        </div>
      `).join("") : `<p class="hint" style="font-size:12px;color:var(--muted);">Sin usos todavia.</p>`}
    </div>
    <div class="banco-imagenes-detalle-acciones">
      <button type="button" class="secondary" onclick="descargarImagenBancoAdmin('${escaparHTMLAdmin(codigo).replace(/'/g, "\\'")}')">Descargar</button>
      <button type="button" class="secondary" onclick="reemplazarImagenBancoAdmin('${escaparHTMLAdmin(codigo).replace(/'/g, "\\'")}')">Reemplazar</button>
      <button type="button" class="danger" onclick="eliminarBancoImagenAdmin('${escaparHTMLAdmin(codigo).replace(/'/g, "\\'")}')">Eliminar</button>
    </div>
  `;

  // Vista previa grande + tira de miniaturas -- mismo patron de blob
  // autenticado que las miniaturas de la grilla.
  const todasLasFotos = [{ esPrincipal: true, url: `/admin/api/banco-imagenes/${encodeURIComponent(codigo)}/principal` }]
    .concat(data.galeria.map(g => ({ esPrincipal: false, id: g.id, url: `/admin/api/banco-imagenes/${encodeURIComponent(codigo)}/galeria/${g.id}` })));

  const previewEl = document.getElementById("detallePreviewBanco");
  const tirasEl = document.getElementById("detalleTirasBanco");

  const urlsBlob = await Promise.all(todasLasFotos.map(async foto => {
    try {
      const respuesta = await fetch(foto.url, { headers: { "x-admin-key": adminKeyActual() } });
      if (!respuesta.ok) return null;
      const blob = await respuesta.blob();
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }));

  if (previewEl) {
    previewEl.innerHTML = urlsBlob[0] ? `<img src="${urlsBlob[0]}" alt="${escaparHTMLAdmin(codigo)}">` : `<span class="empty">Sin imagen</span>`;
  }

  if (tirasEl && todasLasFotos.length > 1) {
    tirasEl.innerHTML = todasLasFotos.map((foto, i) =>
      `<button type="button" class="${i === 0 ? "activo" : ""}" data-indice="${i}" onclick="cambiarPreviewDetalleBancoImagenes(${i}, this)">${urlsBlob[i] ? `<img src="${urlsBlob[i]}">` : ""}</button>`
    ).join("");
    tirasEl.dataset.urls = JSON.stringify(urlsBlob);
  }
}

function cambiarPreviewDetalleBancoImagenes(indice, boton) {
  const tirasEl = document.getElementById("detalleTirasBanco");
  const previewEl = document.getElementById("detallePreviewBanco");
  if (!tirasEl || !previewEl) return;
  const urls = JSON.parse(tirasEl.dataset.urls || "[]");
  if (!urls[indice]) return;
  previewEl.innerHTML = `<img src="${urls[indice]}" alt="">`;
  tirasEl.querySelectorAll("button").forEach(b => b.classList.toggle("activo", b === boton));
}

function cambiarTabDetalleBancoImagenes(tab) {
  bancoImagenesTabDetalleActual = tab;
  const panel = document.getElementById("panelDetalleBancoImagenes");
  if (!panel) return;
  panel.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("activo", b.dataset.tab === tab));
  panel.querySelectorAll("[data-tab-panel]").forEach(p => p.classList.toggle("activo", p.dataset.tabPanel === tab));
}

// ---- Subida individual (compartida por la cola y por "Reemplazar") ----
// apiAdmin() fuerza content-type: application/json y no soporta
// FormData -- aqui hace falta XMLHttpRequest crudo (para poder mostrar
// avance real) con el header x-admin-key puesto a mano, mismo patron ya
// usado en supplier-catalog-view.js para el importador por-negocio.
function subirZipBancoImagenesAdmin(archivo, marca, alAvanzar, omitirExistentes = true) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.upload.addEventListener("progress", event => {
      if (event.lengthComputable) alAvanzar(event.loaded / event.total);
    });

    xhr.addEventListener("load", () => {
      try {
        const datos = JSON.parse(xhr.responseText);
        if (!datos.ok) {
          reject(new Error(datos.error || "No se pudo importar este archivo"));
          return;
        }
        // El servidor ya no comprime las fotos dentro de esta peticion
        // (zips grandes tardaban mas que el timeout del proxy de
        // produccion) -- solo confirma que el archivo se guardo y
        // encolo. Hay que consultar el trabajo aparte hasta que quede
        // listo o en error.
        esperarTrabajoImportacionBanco(datos.trabajoIds[0]).then(resolve, reject);
      } catch (error) {
        reject(new Error(`Respuesta invalida del servidor (status ${xhr.status}).`));
      }
    });

    xhr.addEventListener("error", () => reject(new Error("Error de conexion al subir el archivo.")));

    const formData = new FormData();
    formData.append("zips", archivo);
    if (marca) formData.append("marca", marca);
    formData.append("omitirExistentes", omitirExistentes ? "1" : "0");

    xhr.open("POST", "/admin/api/banco-imagenes/importar-lote");
    xhr.setRequestHeader("x-admin-key", adminKeyActual());
    xhr.send(formData);
  });
}

const INTERVALO_REVISION_TRABAJO_BANCO_MS = 3000;

function esperarTrabajoImportacionBanco(trabajoId) {
  return new Promise((resolve, reject) => {
    const revisar = async () => {
      try {
        const respuesta = await fetch(`/admin/api/banco-imagenes/importar-lote/trabajos?ids=${trabajoId}`, {
          headers: { "x-admin-key": adminKeyActual() }
        });
        const datos = await respuesta.json();
        const trabajo = datos?.trabajos?.[0];

        if (!datos.ok || !trabajo) {
          reject(new Error("No se pudo consultar el estado de la importacion"));
          return;
        }

        if (trabajo.estado === "listo") {
          resolve({
            zipsProcesados: 1,
            fotosGuardadas: trabajo.fotos_guardadas || 0,
            fotosOmitidas: trabajo.fotos_omitidas || 0,
            solicitudesResueltas: trabajo.solicitudes_resueltas || 0,
            codigosNuevos: trabajo.codigos_nuevos || [],
            codigosOmitidos: trabajo.codigos_omitidos || [],
            errores: trabajo.errores || []
          });
          return;
        }

        if (trabajo.estado === "error") {
          reject(new Error(trabajo.mensaje_error || "No se pudo importar este archivo"));
          return;
        }

        setTimeout(revisar, INTERVALO_REVISION_TRABAJO_BANCO_MS);
      } catch (error) {
        reject(error);
      }
    };

    revisar();
  });
}

// ---- Importacion masiva: cola secuencial en el navegador ----
// Render (plan starter) no tiene disco persistente ni un servicio worker
// separado, asi que en vez de una cola real del lado del servidor, el
// navegador sostiene los archivos seleccionados/arrastrados y los manda
// uno por uno via el mismo endpoint de siempre -- decision confirmada con
// el usuario. Cerrar la pestana a la mitad simplemente detiene ahi.

let bancoImagenesArchivosCola = [];
let colaImportacionBanco = null;
let bancoImagenesUltimoOmitidos = 0;

// Corre como maximo N hasheos de archivo a la vez -- un lote de 30 zips
// de hasta 300MB cada uno no debe intentar leerlos todos en memoria al
// mismo tiempo (el navegador podria quedarse sin RAM), pero tampoco vale
// la pena hacerlo uno por uno cuando la idea es que la verificacion sea
// rapida.
async function mapConLimiteBancoImagenes(items, limite, fn) {
  const resultados = new Array(items.length);
  let indice = 0;
  async function trabajador() {
    while (indice < items.length) {
      const miIndice = indice++;
      resultados[miIndice] = await fn(items[miIndice], miIndice);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, trabajador));
  return resultados;
}

async function calcularHashArchivoBancoImagenes(archivo) {
  const buffer = await archivo.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(hashBuffer)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function agregarArchivosColaBancoImagenes(fileList) {
  const nuevos = [...(fileList || [])].filter(archivo => /\.zip$/i.test(archivo.name));
  const yaEstan = new Set(bancoImagenesArchivosCola.map(a => `${a.name}:${a.size}`));
  let omitidos = 0;
  const candidatos = [];

  nuevos.forEach(archivo => {
    const clave = `${archivo.name}:${archivo.size}`;
    if (yaEstan.has(clave)) return;
    candidatos.push(archivo);
    yaEstan.add(clave);
  });

  if (candidatos.length === 0) {
    bancoImagenesUltimoOmitidos = omitidos;
    pintarListaArchivosBancoImagenes();
    return;
  }

  const contenedor = document.getElementById("listaArchivosBancoImagenes");
  if (contenedor) {
    contenedor.innerHTML = `<div class="empty">Verificando cuales de estos ${candidatos.length} archivo(s) ya se subieron antes...</div>`;
  }

  // Verificacion real contra el servidor por hash (no solo nombre+tamano
  // en localStorage): detecta un ZIP ya importado aunque sea desde otro
  // navegador o equipo, o si se limpio el localStorage de este.
  const hashesPorArchivo = new Map();
  await mapConLimiteBancoImagenes(candidatos, 3, async archivo => {
    try {
      hashesPorArchivo.set(archivo, await calcularHashArchivoBancoImagenes(archivo));
    } catch (error) {
      // Si no se puede hashear (navegador viejo, etc.) simplemente no
      // se verifica ese archivo -- no bloquea que se agregue a la cola.
    }
  });

  let yaSubidosServidor = new Set();
  const hashesUnicos = [...new Set(hashesPorArchivo.values())];
  if (hashesUnicos.length > 0) {
    try {
      const datos = await apiAdmin("/admin/api/banco-imagenes/importar-lote/verificar-hashes", {
        method: "POST",
        body: JSON.stringify({ hashes: hashesUnicos })
      });
      yaSubidosServidor = new Set(
        (datos.encontrados || [])
          .filter(f => f.estado === "listo" || f.estado === "procesando" || f.estado === "pendiente")
          .map(f => f.hash)
      );
    } catch (error) {
      // Ayuda extra, no requisito -- si falla la verificacion se sigue
      // igual y el archivo se agrega a la cola sin marcar.
    }
  }

  candidatos.forEach(archivo => {
    const hash = hashesPorArchivo.get(archivo);
    if (hash && yaSubidosServidor.has(hash)) {
      omitidos += 1;
      return;
    }
    bancoImagenesArchivosCola.push(archivo);
  });

  bancoImagenesUltimoOmitidos = omitidos;
  pintarListaArchivosBancoImagenes();
}

function quitarArchivoColaBancoImagenes(indice) {
  bancoImagenesArchivosCola.splice(indice, 1);
  pintarListaArchivosBancoImagenes();
}

function limpiarColaArchivosBancoImagenes() {
  bancoImagenesArchivosCola = [];
  bancoImagenesUltimoOmitidos = 0;
  pintarListaArchivosBancoImagenes();
}

function pintarListaArchivosBancoImagenes() {
  const contenedor = document.getElementById("listaArchivosBancoImagenes");
  if (!contenedor) return;

  const avisoOmitidos = bancoImagenesUltimoOmitidos > 0
    ? `<div class="banco-imagenes-lista-omitidos">${bancoImagenesUltimoOmitidos} ZIP(s) omitidos -- ya se habian subido antes.</div>`
    : "";

  if (!bancoImagenesArchivosCola.length) {
    contenedor.innerHTML = avisoOmitidos;
    return;
  }

  const filas = bancoImagenesArchivosCola.map((archivo, i) => `
    <div class="banco-imagenes-lista-archivo">
      <span>${escaparHTMLAdmin(archivo.name)}</span>
      <small>${formatoBytesAdmin(archivo.size)}</small>
      <button type="button" class="ghost" style="min-height:26px;padding:0 8px;" onclick="quitarArchivoColaBancoImagenes(${i})">Quitar</button>
    </div>
  `).join("");

  contenedor.innerHTML = avisoOmitidos + filas + `
    <div class="banco-imagenes-lista-archivo" style="background:transparent;border:none;">
      <span><strong>${bancoImagenesArchivosCola.length} archivo(s) listo(s)</strong></span>
      <button type="button" class="ghost" onclick="limpiarColaArchivosBancoImagenes()">Limpiar todo</button>
      <button type="button" onclick="iniciarImportacionMasivaBanco()">Importar ${bancoImagenesArchivosCola.length} ZIP(s)</button>
    </div>
  `;
}

function estadoInicialColaImportacionBanco(archivos, omitirExistentes) {
  return {
    archivos,
    indice: 0,
    pausado: false,
    cancelado: false,
    omitirExistentes,
    resumen: {
      zipsProcesados: 0,
      fotosGuardadas: 0,
      fotosOmitidas: 0,
      solicitudesResueltas: 0,
      codigosNuevos: [],
      codigosOmitidos: [],
      errores: []
    }
  };
}

async function iniciarImportacionMasivaBanco() {
  if (!bancoImagenesArchivosCola.length) return;
  const marca = document.getElementById("marcaBancoImagenes")?.value.trim() || "";
  const omitirExistentes = document.getElementById("omitirExistentesBancoImagenes")?.checked !== false;

  colaImportacionBanco = estadoInicialColaImportacionBanco(bancoImagenesArchivosCola, omitirExistentes);
  bancoImagenesArchivosCola = [];
  bancoImagenesUltimoOmitidos = 0;
  pintarListaArchivosBancoImagenes();

  document.getElementById("importActivoBancoImagenes").style.display = "grid";
  pintarProgresoImportacionBanco("Subiendo", null);
  await procesarSiguienteZipBanco(marca);
}

async function procesarSiguienteZipBanco(marca) {
  const cola = colaImportacionBanco;
  if (!cola) return;

  if (cola.cancelado || cola.pausado) {
    pintarProgresoImportacionBanco(cola.pausado ? "Pausado" : "Cancelado", null);
    return;
  }

  if (cola.indice >= cola.archivos.length) {
    await mostrarResumenFinalImportacionBanco(cola.resumen);
    return;
  }

  const archivo = cola.archivos[cola.indice];
  pintarProgresoImportacionBanco("Subiendo", archivo.name, 0);

  try {
    const datos = await subirZipBancoImagenesAdmin(archivo, marca, fraccion => {
      pintarProgresoImportacionBanco("Subiendo", archivo.name, fraccion);
    }, cola.omitirExistentes);
    pintarProgresoImportacionBanco("Procesando en el servidor...", archivo.name, 1);
    cola.resumen.zipsProcesados += datos.zipsProcesados;
    cola.resumen.fotosGuardadas += datos.fotosGuardadas;
    cola.resumen.fotosOmitidas += datos.fotosOmitidas || 0;
    cola.resumen.solicitudesResueltas += datos.solicitudesResueltas || 0;
    if (datos.codigosNuevos?.length) cola.resumen.codigosNuevos.push(...datos.codigosNuevos);
    if (datos.codigosOmitidos?.length) cola.resumen.codigosOmitidos.push(...datos.codigosOmitidos);
    if (datos.errores?.length) {
      cola.resumen.errores.push(...datos.errores.map(e => `${archivo.name}: ${e}`));
    }
    // Ya no se marca nada en localStorage aqui -- el hash_zip que quedo
    // guardado del lado del servidor (ver verificar-hashes) es la unica
    // fuente de verdad de "ya subido", y a diferencia de este marcado
    // local SI distingue un exito real de un ZIP que fallo por completo.
  } catch (error) {
    // Un ZIP fallido no detiene el lote -- se agrega al reporte y sigue.
    cola.resumen.errores.push(`${archivo.name}: ${error.message || "No se pudo importar"}`);
  }

  cargarHistorialImportacionBanco();
  cola.indice += 1;
  await procesarSiguienteZipBanco(marca);
}

function pintarProgresoImportacionBanco(estado, nombreArchivo, fraccion) {
  const cola = colaImportacionBanco;
  const contenedor = document.getElementById("importActivoBancoImagenes");
  if (!contenedor || !cola) return;

  const total = cola.archivos.length;
  const hecho = cola.indice;
  const porcentaje = total ? Math.round((hecho / total) * 100) : 0;
  const pct = fraccion != null ? Math.round(fraccion * 100) : null;

  contenedor.innerHTML = `
    <div class="banco-imagenes-import-cabecera">
      <div>
        <strong>Importacion masiva ${cola.pausado ? "(pausada)" : cola.cancelado ? "(cancelada)" : "en progreso"}</strong>
        <span>ZIP ${Math.min(hecho + 1, total)} de ${total} -- ${escaparHTMLAdmin(estado)}${nombreArchivo ? `: ${escaparHTMLAdmin(nombreArchivo)}` : ""}${pct != null ? ` (${pct}%)` : ""}</span>
      </div>
      <div class="banco-imagenes-import-acciones">
        ${!cola.cancelado && !cola.pausado ? `<button type="button" class="secondary" onclick="pausarImportacionBanco()">Pausar</button>` : ""}
        ${cola.pausado ? `<button type="button" onclick="reanudarImportacionBanco()">Reanudar</button>` : ""}
        ${!cola.cancelado ? `<button type="button" class="danger" onclick="cancelarImportacionBanco()">Cancelar</button>` : ""}
      </div>
    </div>
    <div class="banco-imagenes-import-barra"><div class="banco-imagenes-import-barra-relleno" style="width:${porcentaje}%"></div></div>
    <div class="banco-imagenes-import-conteos">
      <div><span>Procesados</span><strong>${cola.resumen.zipsProcesados}</strong></div>
      <div><span>Imagenes nuevas</span><strong>${cola.resumen.fotosGuardadas}</strong></div>
      <div><span>Ya estaban (omitidas)</span><strong>${cola.resumen.fotosOmitidas}</strong></div>
      <div><span>Solicitudes resueltas</span><strong>${cola.resumen.solicitudesResueltas}</strong></div>
      <div class="errores"><span>Errores</span><strong>${cola.resumen.errores.length}</strong></div>
    </div>
  `;
}

function pausarImportacionBanco() {
  if (colaImportacionBanco) colaImportacionBanco.pausado = true;
  pintarProgresoImportacionBanco("Pausado", null);
}

async function reanudarImportacionBanco() {
  if (!colaImportacionBanco) return;
  colaImportacionBanco.pausado = false;
  const marca = document.getElementById("marcaBancoImagenes")?.value.trim() || "";
  await procesarSiguienteZipBanco(marca);
}

function cancelarImportacionBanco() {
  if (colaImportacionBanco) colaImportacionBanco.cancelado = true;
  pintarProgresoImportacionBanco("Cancelado", null);
}

async function mostrarResumenFinalImportacionBanco(resumen) {
  const contenedor = document.getElementById("importActivoBancoImagenes");
  if (contenedor) {
    const nuevos = resumen.codigosNuevos || [];
    const omitidos = resumen.codigosOmitidos || [];

    contenedor.innerHTML = `
      <div class="banco-imagenes-import-cabecera">
        <div>
          <strong>Importacion terminada</strong>
          <span>${resumen.zipsProcesados} ZIP(s) procesados -- ${resumen.fotosGuardadas} imagen(es) nuevas, ${resumen.fotosOmitidas} ya estaban en el banco</span>
        </div>
        <div class="banco-imagenes-import-acciones">
          ${resumen.errores.length ? `<button type="button" class="secondary" onclick="descargarReporteErroresBanco()">Descargar reporte de errores</button>` : ""}
          <button type="button" class="ghost" onclick="document.getElementById('importActivoBancoImagenes').style.display='none'">Cerrar</button>
        </div>
      </div>
      <div class="banco-imagenes-import-conteos">
        <div><span>Procesados</span><strong>${resumen.zipsProcesados}</strong></div>
        <div><span>Imagenes nuevas</span><strong>${resumen.fotosGuardadas}</strong></div>
        <div><span>Ya estaban (omitidas)</span><strong>${resumen.fotosOmitidas}</strong></div>
        <div><span>Solicitudes resueltas</span><strong>${resumen.solicitudesResueltas}</strong></div>
        <div class="errores"><span>Errores</span><strong>${resumen.errores.length}</strong></div>
      </div>
      ${nuevos.length || omitidos.length ? `
        <div class="banco-imagenes-import-listas">
          ${nuevos.length ? `<button type="button" class="ghost" onclick="descargarListaCodigosBanco('nuevos')">Ver/descargar ${nuevos.length} codigo(s) nuevo(s)</button>` : ""}
          ${omitidos.length ? `<button type="button" class="ghost" onclick="descargarListaCodigosBanco('omitidos')">Ver/descargar ${omitidos.length} codigo(s) que ya estaban</button>` : ""}
        </div>
      ` : ""}
      ${resumen.errores.length ? `<div class="banco-imagenes-import-errores-detalle">${resumen.errores.map(e => `<div>${escaparHTMLAdmin(e)}</div>`).join("")}</div>` : ""}
    `;
  }

  window.bancoImagenesUltimoResumenErrores = resumen.errores;
  window.bancoImagenesUltimoResumenCodigos = {
    nuevos: resumen.codigosNuevos || [],
    omitidos: resumen.codigosOmitidos || []
  };
  await Promise.all([cargarBancoImagenesAdmin(1), cargarResumenBancoImagenes(), cargarHistorialImportacionBanco()]);
}

function descargarReporteErroresBanco() {
  const errores = window.bancoImagenesUltimoResumenErrores || [];
  const contenido = errores.join("\n");
  const blob = new Blob([contenido], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `banco-imagenes-errores-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// tipo: "nuevos" o "omitidos" -- mismos codigos que ya trae el ultimo
// resumen de importacion (window.bancoImagenesUltimoResumenCodigos),
// exportados como .csv de una columna para revisarlos en Excel.
function descargarListaCodigosBanco(tipo) {
  const codigos = window.bancoImagenesUltimoResumenCodigos?.[tipo] || [];
  if (!codigos.length) return;
  const contenido = ["codigo", ...codigos].join("\n");
  const blob = new Blob([contenido], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `banco-imagenes-codigos-${tipo}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function inicializarDropzoneBancoImagenes() {
  const zona = document.getElementById("dropzoneBancoImagenes");
  if (!zona || zona.dataset.listo === "1") return;
  zona.dataset.listo = "1";

  if ("webkitdirectory" in document.createElement("input")) {
    const labelCarpeta = document.getElementById("labelCarpetaBancoImagenes");
    if (labelCarpeta) labelCarpeta.style.display = "inline-flex";
  }

  zona.addEventListener("dragover", event => {
    event.preventDefault();
    zona.classList.add("arrastrando");
  });
  zona.addEventListener("dragleave", () => zona.classList.remove("arrastrando"));
  zona.addEventListener("drop", event => {
    event.preventDefault();
    zona.classList.remove("arrastrando");
    agregarArchivosColaBancoImagenes(event.dataTransfer?.files);
  });
}

// ---- Solicitudes de fotografia ----

let bancoImagenesSolicitudesPagina = 1;

async function cargarSolicitudesBancoImagenes(pagina = 1) {
  const contenedor = document.getElementById("tablaSolicitudesBancoImagenes");
  if (!contenedor) return;

  bancoImagenesSolicitudesPagina = pagina;
  const estado = document.getElementById("filtroEstadoSolicitudesBanco")?.value || "pendiente";

  try {
    const data = await apiAdmin(`/admin/api/banco-imagenes/solicitudes?estado=${estado}&pagina=${pagina}`);
    pintarTablaSolicitudesBancoImagenes(data, estado);
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudo cargar solicitudes.")}</div>`;
  }
}

function pintarTablaSolicitudesBancoImagenes(data, estado) {
  const contenedor = document.getElementById("tablaSolicitudesBancoImagenes");
  const paginacion = document.getElementById("paginacionSolicitudesBancoImagenes");
  if (!contenedor) return;

  if (!data.items.length) {
    contenedor.innerHTML = `<div class="empty">Sin solicitudes ${estado === "pendiente" ? "pendientes" : "resueltas"}.</div>`;
    if (paginacion) paginacion.innerHTML = "";
    return;
  }

  contenedor.innerHTML = data.items.map(fila => `
    <div class="banco-imagenes-solicitud-fila">
      <strong>${escaparHTMLAdmin(fila.codigo)}</strong>
      <span>${escaparHTMLAdmin(fila.marca || "-")}</span>
      <span>${escaparHTMLAdmin(fila.negocioNombre)}</span>
      <span>${fechaHoraCortaAdmin(fila.createdAt)}</span>
      ${fila.estado === "pendiente" ? `<button type="button" class="ghost" onclick="descartarSolicitudBancoImagenes(${fila.id})">Descartar</button>` : `<span class="pill ok">Resuelta</span>`}
    </div>
  `).join("");

  const totalPaginas = Math.max(1, Math.ceil(data.total / data.porPagina));
  if (paginacion) {
    paginacion.innerHTML = totalPaginas > 1
      ? `
        <button type="button" class="ghost" ${data.pagina <= 1 ? "disabled" : ""} onclick="cargarSolicitudesBancoImagenes(${data.pagina - 1})">Anterior</button>
        <span>Pagina ${data.pagina} de ${totalPaginas}</span>
        <button type="button" class="ghost" ${data.pagina >= totalPaginas ? "disabled" : ""} onclick="cargarSolicitudesBancoImagenes(${data.pagina + 1})">Siguiente</button>
      `
      : "";
  }
}

async function descartarSolicitudBancoImagenes(id) {
  const confirmar = await confirmarAdmin("¿Descartar esta solicitud sin agregar foto? Util para productos descontinuados.", "Descartar solicitud", "alerta");
  if (!confirmar) return;

  try {
    await apiAdmin(`/admin/api/banco-imagenes/solicitudes/${id}/descartar`, { method: "PATCH" });
    await Promise.all([cargarSolicitudesBancoImagenes(bancoImagenesSolicitudesPagina), cargarConteoSolicitudesBancoImagenes()]);
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo descartar la solicitud.", "Error", "peligro");
  }
}

async function cargarConteoSolicitudesBancoImagenes() {
  try {
    const data = await apiAdmin("/admin/api/banco-imagenes/solicitudes/conteo");
    pintarBadgeSolicitudesBancoImagenes(data.pendientes);
  } catch (error) {
    // Silencioso -- el badge simplemente no aparece si falla.
  }
}

function pintarBadgeSolicitudesBancoImagenes(pendientes) {
  const badge = document.getElementById("badgeBancoImagenesAdmin");
  const pill = document.getElementById("pillSolicitudesPendientesBanco");

  if (badge) {
    badge.textContent = pendientes > 99 ? "99+" : String(pendientes);
    badge.style.display = pendientes > 0 ? "inline-flex" : "none";
  }

  if (pill) {
    pill.textContent = `Solicitudes pendientes ${pendientes}`;
    pill.classList.toggle("visible", pendientes > 0);
  }
}

// Errores de produccion (ver plan "Alertas de errores en produccion +
// panel de administrador") -- mismo patron de lista+badge que
// Solicitudes del Banco de Imagenes arriba.
async function cargarErroresAdmin() {
  const contenedor = document.getElementById("listaErroresAdmin");
  if (!contenedor) return;

  const estado = document.getElementById("filtroEstadoErroresAdmin")?.value ?? "false";

  try {
    const data = await apiAdmin(`/admin/api/errores${estado !== "" ? `?resuelto=${estado}` : ""}`);
    pintarErroresAdmin(data.errores || []);
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudo cargar errores.")}</div>`;
  }
}

// La ruta trae numeros y datos de cada llamada (/producto/123?x=1): se quitan para juntar los errores que son el mismo problema.
function grupoDeRutaErrorAdmin(ruta) {
  return String(ruta || "desconocida").split("?")[0].replace(/\/\d+/g, "/:id");
}

function pintarErroresAdmin(errores) {
  const contenedor = document.getElementById("listaErroresAdmin");
  if (!contenedor) return;

  window.__erroresAdminCache = errores;

  if (!errores.length) {
    contenedor.innerHTML = `<div class="empty">Sin errores en este filtro. Todo en orden.</div>`;
    return;
  }

  const grupos = new Map();
  errores.forEach(fila => {
    const clave = grupoDeRutaErrorAdmin(fila.ruta);
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(fila);
  });

  const pendientes = errores.filter(f => !f.resuelto);
  const barra = pendientes.length
    ? `<div class="err-barra"><span><b>${pendientes.length}</b> pendiente${pendientes.length === 1 ? "" : "s"} en <b>${[...grupos.values()].filter(g => g.some(f => !f.resuelto)).length}</b> problema${grupos.size === 1 ? "" : "s"}</span><button type="button" onclick="resolverVariosErroresAdmin(null)">Ya los revisé todos</button></div>`
    : "";

  contenedor.innerHTML = barra + [...grupos.entries()]
    .sort((a, b) => Math.max(...b[1].map(f => new Date(f.ultima_vez))) - Math.max(...a[1].map(f => new Date(f.ultima_vez))))
    .map(([ruta, filas]) => {
      const abiertos = filas.filter(f => !f.resuelto);
      const veces = filas.reduce((suma, f) => suma + Number(f.veces || 0), 0);
      const ultima = filas.reduce((m, f) => (new Date(f.ultima_vez) > new Date(m) ? f.ultima_vez : m), filas[0].ultima_vez);
      return `<details class="err-grupo">
        <summary>
          <span class="err-ruta">${escaparHTMLAdmin(ruta)}</span>
          <span class="err-meta">${veces} vez/veces · ${fechaHoraCortaAdmin(ultima)}</span>
          <em class="pill ${abiertos.length ? "danger" : "ok"}">${abiertos.length ? abiertos.length + " pendiente" + (abiertos.length === 1 ? "" : "s") : "Resuelto"}</em>
        </summary>
        ${abiertos.length ? `<div class="err-acciones"><button type="button" class="secondary" onclick='resolverVariosErroresAdmin(${JSON.stringify(abiertos.map(f => f.id))})'>Ya revisé este problema</button></div>` : ""}
        ${filas.map(fila => `
        <div class="err-fila">
          <span class="err-mensaje">${escaparHTMLAdmin(fila.mensaje)}</span>
          <small>${escaparHTMLAdmin(fila.negocio_nombre)} · ${fila.veces}x · ${fechaHoraCortaAdmin(fila.ultima_vez)}</small>
          <div class="err-botones">
            <button type="button" class="secondary" onclick="copiarDiagnosticoErrorAdmin(${fila.id})">Copiar diagnóstico</button>
            ${fila.resuelto ? "" : `<button type="button" class="secondary" onclick="resolverErrorAdmin(${fila.id})">Revisado</button>`}
          </div>
        </div>`).join("")}
      </details>`;
    }).join("");
}

// ids = lista de errores, o null para todos los pendientes
async function resolverVariosErroresAdmin(ids) {
  const mensaje = ids ? "¿Marcar este problema como revisado? Si vuelve a ocurrir, reaparece solo." : "¿Marcar TODOS los errores pendientes como revisados? Si alguno vuelve a ocurrir, reaparece solo.";
  if (!await confirmarAdmin(mensaje, "Ya los revisé", "alerta")) return;

  try {
    await apiAdmin("/admin/api/errores/resolver-varios", { method: "POST", body: JSON.stringify(ids ? { ids } : { todos: true }) });
    await Promise.all([cargarErroresAdmin(), cargarConteoErroresAdmin()]);
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo marcar como revisado.", "Error", "peligro");
  }
}

async function copiarDiagnosticoErrorAdmin(id) {
  const fila = (window.__erroresAdminCache || []).find(e => e.id === id);
  if (!fila) return;

  const texto = [
    `Ruta: ${fila.ruta}`,
    `Negocio: ${fila.negocio_nombre} (id ${fila.negocio_id ?? "sin negocio"})`,
    `Mensaje: ${fila.mensaje}`,
    `Visto ${fila.veces} veces, ultima vez ${fechaHoraCortaAdmin(fila.ultima_vez)}`,
    "",
    "Stack:",
    fila.stack || "(sin stack)"
  ].join("\n");

  try {
    await navigator.clipboard.writeText(texto);
    await alertaAdmin("Diagnostico copiado -- pegalo en el chat con Claude.", "Copiado", "exito");
  } catch (error) {
    await alertaAdmin("No se pudo copiar automaticamente. Copia este texto a mano:\n\n" + texto, "Diagnostico", "info");
  }
}

async function resolverErrorAdmin(id) {
  try {
    await apiAdmin(`/admin/api/errores/${id}/resolver`, { method: "PATCH" });
    await Promise.all([cargarErroresAdmin(), cargarConteoErroresAdmin()]);
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo marcar como resuelto.", "Error", "peligro");
  }
}

async function cargarConteoErroresAdmin() {
  try {
    const data = await apiAdmin("/admin/api/errores/conteo");
    pintarBadgeErroresAdmin(data.pendientes);
  } catch (error) {
    // Silencioso -- el badge simplemente no aparece si falla.
  }
}

function pintarBadgeErroresAdmin(pendientes) {
  const badge = document.getElementById("badgeErroresAdmin");
  if (!badge) return;
  badge.textContent = pendientes > 99 ? "99+" : String(pendientes);
  badge.style.display = pendientes > 0 ? "inline-flex" : "none";
}

// ---------------------------------------------------------------------
// Solicitudes de pilotos: aceptar (genera y envia la invitacion) o descartar
// ---------------------------------------------------------------------

const ETIQUETA_ESTADO_SOLICITUD = {
  nueva: { texto: "Nueva", clase: "lead" },
  invitada: { texto: "Invitacion enviada", clase: "trial" },
  configurada: { texto: "Ya configuro su cuenta", clase: "ok" },
  vencida: { texto: "Invitacion vencida", clase: "warning" },
  descartada: { texto: "Descartada", clase: "danger" }
};

async function cargarSolicitudesAdmin() {
  const contenedor = document.getElementById("listaSolicitudesAdmin");
  if (!contenedor) return;

  try {
    const data = await apiAdmin("/admin/api/solicitudes-participacion");
    window.__solicitudesAdminCache = data.solicitudes || [];
    pintarBadgeSolicitudesAdmin(window.__solicitudesAdminCache);
    pintarSolicitudesAdmin();
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudieron cargar las solicitudes.")}</div>`;
  }
}

async function cargarConteoSolicitudesAdmin() {
  try {
    const data = await apiAdmin("/admin/api/solicitudes-participacion");
    window.__solicitudesAdminCache = data.solicitudes || [];
    pintarBadgeSolicitudesAdmin(window.__solicitudesAdminCache);
  } catch (error) {
    // Silencioso -- el badge simplemente no aparece si falla.
  }
}

function pintarBadgeSolicitudesAdmin(solicitudes) {
  const badge = document.getElementById("badgeSolicitudesAdmin");
  if (!badge) return;
  const nuevas = solicitudes.filter(s => s.estado === "nueva").length;
  badge.textContent = nuevas > 99 ? "99+" : String(nuevas);
  badge.style.display = nuevas > 0 ? "inline-flex" : "none";
}

function pintarSolicitudesAdmin() {
  const contenedor = document.getElementById("listaSolicitudesAdmin");
  if (!contenedor) return;

  const filtro = document.getElementById("filtroSolicitudesAdmin")?.value || "pendientes";
  const todas = window.__solicitudesAdminCache || [];
  const lista = filtro === "todas"
    ? todas
    : todas.filter(s => ["nueva", "invitada", "vencida"].includes(s.estado));

  if (!lista.length) {
    contenedor.innerHTML = `<div class="empty">${filtro === "todas" ? "Todavia no hay solicitudes." : "No hay solicitudes por atender."}</div>`;
    return;
  }

  contenedor.innerHTML = lista.map(s => {
    const estado = ETIQUETA_ESTADO_SOLICITUD[s.estado] || ETIQUETA_ESTADO_SOLICITUD.nueva;
    const sinCorreo = !s.correo;
    const puedeInvitar = s.estado !== "configurada" && s.estado !== "descartada";
    const textoBoton = s.estado === "nueva" ? "Aceptar y enviar invitacion" : "Reenviar invitacion (enlace nuevo)";

    return `
    <div class="solicitud-fila">
      <div class="solicitud-cabecera">
        <div>
          <strong>${escaparHTMLAdmin(s.negocio || "(sin nombre de negocio)")}</strong>
          <span>${escaparHTMLAdmin(s.nombre)} &middot; ${fechaHoraCortaAdmin(s.creadaEn)}</span>
        </div>
        <em class="pill ${estado.clase}">${estado.texto}</em>
      </div>
      <div class="solicitud-datos">
        ${s.giro ? `<span><b>Giro:</b> ${escaparHTMLAdmin(s.giro)}</span>` : ""}
        ${s.ciudad ? `<span><b>Ciudad:</b> ${escaparHTMLAdmin(s.ciudad)}</span>` : ""}
        <span><b>Correo:</b> ${s.correo ? escaparHTMLAdmin(s.correo) : "<em>no dejo correo</em>"}</span>
        ${s.telefono ? `<span><b>Telefono:</b> ${escaparHTMLAdmin(s.telefono)}</span>` : ""}
        ${s.sistemaActual ? `<span><b>Sistema actual:</b> ${escaparHTMLAdmin(s.sistemaActual)}</span>` : ""}
        ${s.problema ? `<span class="solicitud-ancho"><b>Problema que quiere resolver:</b> ${escaparHTMLAdmin(s.problema)}</span>` : ""}
        ${s.mensaje ? `<span class="solicitud-ancho"><b>Mensaje:</b> ${escaparHTMLAdmin(s.mensaje)}</span>` : ""}
        ${s.invitacion?.venceEn && s.estado === "invitada" ? `<span class="solicitud-ancho"><b>Su enlace vence:</b> ${fechaHoraCortaAdmin(s.invitacion.venceEn)}${s.invitacion.enviadaEn ? "" : " &middot; <em>el correo no salio: copia el enlace al reenviar</em>"}</span>` : ""}
      </div>
      <div class="solicitud-acciones">
        ${puedeInvitar ? `<button type="button" class="primary" onclick="invitarSolicitudAdmin(${s.id})" ${sinCorreo ? "disabled title=\"Sin correo no se puede enviar la invitacion\"" : ""}>${textoBoton}</button>` : ""}
        ${puedeInvitar ? `<button type="button" class="secondary" onclick="invitarPorWhatsappAdmin(${s.id})">Enlace por WhatsApp</button>` : ""}
        ${puedeInvitar ? `<button type="button" class="secondary" onclick="corregirCorreoSolicitudAdmin(${s.id})">Corregir correo</button>` : ""}
        ${s.estado !== "descartada" && s.estado !== "configurada" ? `<button type="button" class="secondary" onclick="descartarSolicitudAdmin(${s.id})">Descartar</button>` : ""}
        ${s.invitacion?.negocioId ? `<span class="pill ok">Negocio #${s.invitacion.negocioId}</span>` : ""}
      </div>
    </div>`;
  }).join("");
}

async function invitarSolicitudAdmin(id) {
  const solicitud = (window.__solicitudesAdminCache || []).find(s => s.id === id);
  if (!solicitud) return;

  const confirmado = await confirmarAdmin(
    `Se enviara una invitacion personal a ${solicitud.correo} para que ${solicitud.negocio || solicitud.nombre} configure su cuenta de prueba (todas las funciones, 30 dias sin costo). Si ya tenia un enlace, el anterior deja de servir.`,
    "Aceptar solicitud",
    "info"
  );

  if (!confirmado) return;

  try {
    const data = await apiAdmin(`/admin/api/solicitudes-participacion/${id}/invitar`, { method: "POST" });

    let copiado = false;
    try {
      await navigator.clipboard.writeText(data.enlace);
      copiado = true;
    } catch (error) {
      // Se muestra el enlace en el mensaje para copiarlo a mano.
    }

    const partes = [
      data.correoEnviado
        ? `Invitacion enviada a ${solicitud.correo}.`
        : (data.aviso || "El correo no salio."),
      copiado ? "El enlace quedo copiado: puedes pegarlo en WhatsApp." : `Enlace: ${data.enlace}`
    ];

    await alertaAdmin(partes.join("\n\n"), data.correoEnviado ? "Invitacion enviada" : "Copia el enlace", data.correoEnviado ? "exito" : "alerta");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo crear la invitacion.", "Error", "peligro");
  }

  cargarSolicitudesAdmin();
}

// Si el correo no le llega (mal escrito, spam), se arma el enlace y se abre WhatsApp con el mensaje listo.
async function invitarPorWhatsappAdmin(id) {
  const solicitud = (window.__solicitudesAdminCache || []).find(s => s.id === id);
  if (!solicitud) return;

  const digitos = String(solicitud.telefono || "").replace(/\D/g, "");

  if (digitos.length < 10) {
    await alertaAdmin("Esta solicitud no dejo un telefono valido. Usa Reenviar invitacion y copia el enlace.", "Sin telefono", "alerta");
    return;
  }

  const confirmado = await confirmarAdmin(
    `Se creara un enlace NUEVO para ${solicitud.negocio || solicitud.nombre} (el anterior deja de servir) y se abrira WhatsApp para que se lo mandes.`,
    "Enlace por WhatsApp",
    "info"
  );

  if (!confirmado) return;

  try {
    const data = await apiAdmin(`/admin/api/solicitudes-participacion/${id}/invitar`, { method: "POST", body: JSON.stringify({ sinCorreo: true }) });
    const nombre = solicitud.nombre ? ` ${solicitud.nombre}` : "";
    const mensaje = `Hola${nombre}! Te paso tu enlace para probar Nexo POS gratis 30 dias. Entra aqui y configura tu cuenta: ${data.enlace}`;
    const telefono = digitos.length === 10 ? `52${digitos}` : digitos;

    nexoWA.enviar({ telefono, texto: mensaje });
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo crear el enlace.", "Error", "peligro");
  }

  cargarSolicitudesAdmin();
}

// Cuando dejaron mal el correo: se corrige y la invitacion sale a ese correo.
async function corregirCorreoSolicitudAdmin(id) {
  const solicitud = (window.__solicitudesAdminCache || []).find(s => s.id === id);
  if (!solicitud) return;

  const nuevo = (window.prompt(`Correo correcto para ${solicitud.negocio || solicitud.nombre}:`, solicitud.correo || "") || "").trim().toLowerCase();
  if (!nuevo) return;

  try {
    const data = await apiAdmin(`/admin/api/solicitudes-participacion/${id}/invitar`, { method: "POST", body: JSON.stringify({ correo: nuevo }) });
    await alertaAdmin(data.correoEnviado ? `Invitacion enviada a ${nuevo}.` : (data.aviso || "El correo no salio."), "Correo corregido", data.correoEnviado ? "exito" : "alerta");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo enviar.", "Error", "peligro");
  }

  cargarSolicitudesAdmin();
}

const ETIQUETA_FASE_PILOTO = {
  prueba: { texto: "En prueba", clase: "trial" },
  suscrito: { texto: "Suscrito", clase: "ok" },
  gracia: { texto: "Prueba terminada (gracia)", clase: "warning" },
  vencida: { texto: "Vencida", clase: "danger" }
};

const ETIQUETA_DECISION_PILOTO = {
  seguir: { texto: "Quiere seguir", clase: "ok" },
  no_por_ahora: { texto: "No por ahora", clase: "danger" }
};

async function cargarPilotosAdmin() {
  const contenedor = document.getElementById("listaPilotosAdmin");
  if (!contenedor) return;

  try {
    const data = await apiAdmin("/admin/api/pilotos");
    const pilotos = data.pilotos || [];

    if (!pilotos.length) {
      contenedor.innerHTML = '<div class="empty">Todavia no hay negocios piloto.</div>';
      return;
    }

    contenedor.innerHTML = pilotos.map(p => {
      const fase = ETIQUETA_FASE_PILOTO[p.fase] || ETIQUETA_FASE_PILOTO.prueba;
      const decision = p.decision ? ETIQUETA_DECISION_PILOTO[p.decision] : null;
      const dias = p.diasRestantes === null ? "sin fecha" : (p.diasRestantes >= 0 ? p.diasRestantes + " dias restantes" : "vencio hace " + Math.abs(p.diasRestantes) + " dias");

      return `
      <div class="solicitud-fila">
        <div class="solicitud-cabecera">
          <div>
            <strong>${escaparHTMLAdmin(p.nombre)}</strong>
            <span>${escaparHTMLAdmin(p.correo || "")} &middot; negocio #${p.negocioId}</span>
          </div>
          <em class="pill ${fase.clase}">${fase.texto}</em>
        </div>
        <div class="solicitud-datos">
          <span><b>Prueba:</b> ${dias}${p.fechaFinTexto ? " (termina el " + escaparHTMLAdmin(p.fechaFinTexto) + ")" : ""}</span>
          <span><b>Aviso de fin:</b> ${p.avisadoAt ? fechaHoraCortaAdmin(p.avisadoAt) : "aun no"}</span>
          <span><b>Encuesta:</b> ${p.encuestas ? p.promedio + " / 5 (" + p.encuestas + ")" : "sin responder"}</span>
          ${decision ? '<span><b>Decision:</b> <em class="pill ' + decision.clase + '">' + decision.texto + "</em></span>" : ""}
        </div>
        <div class="solicitud-acciones">
          ${p.encuestas ? '<button type="button" class="secondary" onclick="verEncuestasPilotoAdmin(' + p.negocioId + ')">Ver respuestas</button>' : ""}
          <button type="button" class="secondary" onclick="extenderPilotoAdmin(${p.negocioId})">Extender prueba</button>
        </div>
      </div>`;
    }).join("");
  } catch (error) {
    contenedor.innerHTML = `<div class="empty">${escaparHTMLAdmin(error.message || "No se pudieron cargar los pilotos.")}</div>`;
  }
}

async function verEncuestasPilotoAdmin(negocioId) {
  try {
    const data = await apiAdmin("/admin/api/pilotos/" + negocioId + "/encuestas");
    const texto = (data.encuestas || []).map(e =>
      fechaHoraCortaAdmin(e.created_at) + " - " + e.calificacion + "/5\nLo mejor: " + (e.lo_mejor || "-") + "\nLe falta: " + (e.lo_que_falta || "-") + "\nSeguiria: " + (e.seguiria === null ? "no contesto" : e.seguiria ? "si" : "no")
    ).join("\n\n");

    await alertaAdmin(texto || "Sin respuestas.", "Encuesta del piloto", "info");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo cargar la encuesta.", "Error", "peligro");
  }
}

async function extenderPilotoAdmin(negocioId) {
  const respuesta = window.prompt("Cuantos dias quieres extenderle la prueba? (1 a 120)", "15");
  if (respuesta === null) return;

  const dias = Number(respuesta);

  if (!Number.isInteger(dias) || dias < 1 || dias > 120) {
    await alertaAdmin("Escribe un numero de dias entre 1 y 120.", "Dato invalido", "alerta");
    return;
  }

  try {
    await apiAdmin("/admin/api/pilotos/" + negocioId + "/extender", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dias })
    });
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo extender.", "Error", "peligro");
  }

  cargarPilotosAdmin();
}

async function descartarSolicitudAdmin(id) {
  const confirmado = await confirmarAdmin(
    "La solicitud queda descartada y su enlace de invitacion (si tenia uno pendiente) deja de servir.",
    "Descartar solicitud",
    "alerta"
  );

  if (!confirmado) return;

  try {
    await apiAdmin(`/admin/api/solicitudes-participacion/${id}/descartar`, { method: "POST" });
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo descartar.", "Error", "peligro");
  }

  cargarSolicitudesAdmin();
}

function abrirVistaBancoImagenesAdmin() {
  inicializarDropzoneBancoImagenes();
  cargarResumenBancoImagenes();
  cargarBancoImagenesAdmin(1);
  cargarSolicitudesBancoImagenes(1);
  cargarHistorialImportacionBanco();
}

const ETIQUETA_ESTADO_TRABAJO_BANCO = {
  pendiente: "En cola",
  procesando: "Procesando...",
  listo: "Subido",
  error: "Error"
};

// Lee directo de banco_imagenes_importacion_trabajos -- a diferencia de
// colaImportacionBanco (memoria del navegador, se pierde al refrescar),
// esto sobrevive a un refresh de pagina porque vive en la base de
// datos, y muestra el estado real de cada ZIP subido desde cualquier
// equipo, no solo el de la sesion actual.
//
// Se llama una vez por cada ZIP terminado durante un lote grande --
// justo el momento en que el servidor esta mas ocupado comprimiendo
// fotos. A proposito usa fetch crudo en vez de apiAdmin(): un hipo
// transitorio (502/503 del proxy) aqui nunca debe cerrar la sesion de
// administrador a medio import, mismo criterio ya usado por
// esperarTrabajoImportacionBanco. Si falla, el historial se queda como
// estaba y se reintenta solo con el siguiente ZIP.
async function cargarHistorialImportacionBanco() {
  const contenedor = document.getElementById("listaHistorialImportacionBanco");
  if (!contenedor) return;

  const sinDatosTodavia = !contenedor.querySelector(".banco-imagenes-historial-fila");

  try {
    const respuesta = await fetch("/admin/api/banco-imagenes/importar-lote/historial?limite=60", {
      headers: { "x-admin-key": adminKeyActual() }
    });
    const datos = await respuesta.json();
    if (!datos.ok) throw new Error(datos.error || "Error de admin");
    pintarHistorialImportacionBanco(datos.trabajos || []);
  } catch (error) {
    if (sinDatosTodavia) {
      contenedor.innerHTML = `<div class="empty">No se pudo cargar el historial: ${escaparHTMLAdmin(error.message)}</div>`;
    }
  }
}

function pintarHistorialImportacionBanco(trabajos) {
  const contenedor = document.getElementById("listaHistorialImportacionBanco");
  if (!contenedor) return;

  if (!trabajos.length) {
    contenedor.innerHTML = '<div class="empty">Todavia no se ha importado ningun ZIP.</div>';
    return;
  }

  contenedor.innerHTML = trabajos.map(trabajo => {
    const estado = trabajo.estado;
    const clase = estado === "listo" ? "ok" : estado === "error" ? "danger" : "warning";
    const totalErrores = Array.isArray(trabajo.errores) ? trabajo.errores.length : 0;
    const detalle = estado === "listo"
      ? `${trabajo.fotos_guardadas || 0} nueva(s), ${trabajo.fotos_omitidas || 0} ya estaban${totalErrores ? `, ${totalErrores} error(es) de match` : ""}`
      : estado === "error"
        ? (trabajo.mensaje_error || "No se pudo procesar")
        : "Esperando su turno...";

    return `
      <div class="banco-imagenes-historial-fila">
        <div>
          <strong>${escaparHTMLAdmin(trabajo.nombre_archivo)}</strong>
          <small>${fechaHoraCortaAdmin(trabajo.created_at)}${trabajo.marca ? ` -- ${escaparHTMLAdmin(trabajo.marca)}` : ""}</small>
        </div>
        <div class="banco-imagenes-historial-fila-derecha">
          <span>${escaparHTMLAdmin(detalle)}</span>
          <em class="pill ${clase}">${ETIQUETA_ESTADO_TRABAJO_BANCO[estado] || escaparHTMLAdmin(estado)}</em>
        </div>
      </div>
    `;
  }).join("");
}

function pintarSoporteAdmin() {
  const contenedor = document.getElementById("soporteAtencionAdmin");
  if (!contenedor) return;
  setTimeout(() => { const espejo = document.getElementById("hoyAtencionAdmin"); if (espejo) espejo.innerHTML = contenedor.innerHTML; }, 0);

  const pendientes = negociosAdmin
    .filter(negocio => negocio.anomalia_fantasma || ["gracia", "limitado"].includes(negocio.licencia_modo))
    .sort((a, b) => (a.anomalia_fantasma === b.anomalia_fantasma ? 0 : a.anomalia_fantasma ? -1 : 1));

  if (!pendientes.length) {
    contenedor.innerHTML = '<div class="empty">Sin clientes que necesiten atencion ahora mismo.</div>';
    return;
  }

  contenedor.innerHTML = pendientes.map(negocio => {
    if (negocio.anomalia_fantasma) {
      return `
        <div class="support-item high">
          <strong>${escaparHTMLAdmin(negocio.nombre || negocio.slug)}</strong>
          <span>Cuenta fantasma: sin telefono/correo/direccion y sin productos ni ventas. Revisar y probablemente eliminar.</span>
          <em>Alta</em>
        </div>
      `;
    }

    const motivo = negocio.licencia_modo === "gracia"
      ? "Licencia vencida, en periodo de gracia."
      : "Licencia en modo limitado -- el cliente ya no puede operar con normalidad.";

    return `
      <div class="support-item">
        <strong>${escaparHTMLAdmin(negocio.nombre || negocio.slug)}</strong>
        <span>${motivo} Vence: ${fechaCortaAdmin(negocio.fecha_vencimiento)}</span>
        <em>Normal</em>
      </div>
    `;
  }).join("");
}

function pintarVersionesAdmin() {
  const lista = document.getElementById("listaVersionesAdmin");
  if (!lista) return;

  if (!versionesAdmin.length) {
    lista.innerHTML = "<li><strong>Sin versiones publicadas</strong><span>Cuando publiques un instalador, registralo en app_versiones.</span></li>";
    return;
  }

  lista.innerHTML = versionesAdmin.map(version => {
    const estado = version.publicada ? "Publicada" : "Borrador";
    const obligatoria = version.obligatoria ? " - obligatoria" : "";
    const canal = escaparHTMLAdmin(`${version.canal || "stable"} / ${version.plataforma || "windows"}`);
    return `
      <li>
        <strong>v${escaparHTMLAdmin(version.version)} <em class="pill ${version.publicada ? "ok" : "lead"}">${estado}</em></strong>
        <span>${canal}${obligatoria}</span>
        <span>${escaparHTMLAdmin(version.notas || version.url_descarga || "Sin notas")}</span>
      </li>
    `;
  }).join("");
}

async function actualizarDatosAdmin() {
  try {
    await cargarAdminNexo();
  } catch (error) {
    await alertaAdmin(error.message || "No se pudieron actualizar los datos.", "Error", "peligro");
  }
}

async function cargarAdminNexo() {
  const [resumen, negocios, versiones] = await Promise.all([
    apiAdmin("/admin/api/resumen"),
    apiAdmin("/admin/api/negocios"),
    apiAdmin("/admin/api/versiones")
  ]);

  resumenAdmin = resumen;
  negociosAdmin = negocios.negocios || [];
  versionesAdmin = versiones.versiones || [];
  pintarMetricasAdmin(resumen);
  pintarResumenAdmin();
  pintarNegociosAdmin();
  pintarPlanesAdmin();
  pintarSoporteAdmin();
  pintarVersionesAdmin();
  cargarConteoSolicitudesBancoImagenes();
  cargarConteoErroresAdmin();
  cargarConteoSolicitudesAdmin();
}

function abrirNuevoClienteAdmin() {
  const form = document.getElementById("formNuevoClienteAdmin");
  form?.reset();
  const vence = document.getElementById("nuevoClienteVence");
  if (vence) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + 30);
    vence.value = fecha.toISOString().slice(0, 10);
  }
  document.getElementById("nuevoClienteGracia").value = 15;
  document.getElementById("modalNuevoClienteAdmin").hidden = false;
  setTimeout(() => document.getElementById("nuevoClienteNombre")?.focus(), 50);
}

function cerrarNuevoClienteAdmin() {
  document.getElementById("modalNuevoClienteAdmin").hidden = true;
}

async function crearClienteAdmin(event) {
  event.preventDefault();

  const nombre = document.getElementById("nuevoClienteNombre")?.value.trim() || "";
  const slugManual = document.getElementById("nuevoClienteSlug")?.value.trim() || "";

  if (!nombre) {
    await alertaAdmin("Escribe el nombre del cliente.", "Falta el nombre", "alerta");
    return;
  }

  try {
    const respuesta = await apiAdmin("/admin/api/negocios", {
      method: "POST",
      body: JSON.stringify({
        nombre,
        slug: slugManual || slugAdmin(nombre),
        telefono: document.getElementById("nuevoClienteTelefono")?.value.trim() || "",
        correo: document.getElementById("nuevoClienteCorreo")?.value.trim() || "",
        direccion: document.getElementById("nuevoClienteDireccion")?.value.trim() || "",
        giro: document.getElementById("nuevoClienteGiro")?.value || "ferreteria",
        plan: document.getElementById("nuevoClientePlan")?.value || "basico",
        estado: document.getElementById("nuevoClienteEstado")?.value || "activo",
        licenciaEstado: document.getElementById("nuevoClienteLicEstado")?.value || "activa",
        montoMensual: Number(document.getElementById("nuevoClienteMonto")?.value || 0),
        fechaVencimiento: document.getElementById("nuevoClienteVence")?.value || null,
        graciaDias: Number(document.getElementById("nuevoClienteGracia")?.value || 15),
        notas: document.getElementById("nuevoClienteNotas")?.value.trim() || ""
      })
    });

    cerrarNuevoClienteAdmin();
    await cargarAdminNexo();

    const clave = respuesta?.licencia?.license_key || respuesta?.licencia?.licenseKey || "";
    await alertaAdmin(`Licencia: ${clave}\nAcceso POS inicial: admin / 1234`, "Cliente creado", "exito");
    mostrarVistaAdmin("clientes");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo crear el cliente.", "Error", "peligro");
  }
}

function abrirLicenciaAdmin(id) {
  const negocio = negociosAdmin.find(item => Number(item.id) === Number(id));
  if (!negocio) return;

  negocioEditandoAdmin = negocio;
  document.getElementById("licenciaTituloAdmin").textContent = negocio.nombre || negocio.slug;
  document.getElementById("licNegocioEstado").value = negocio.negocio_estado || "activo";
  document.getElementById("licPlan").value = negocio.licencia_plan || negocio.negocio_plan || "demo";
  document.getElementById("licEstado").value = negocio.licencia_estado || "activa";
  document.getElementById("licMonto").value = Number(negocio.monto_mensual || 0);
  document.getElementById("licVence").value = fechaInputAdmin(negocio.fecha_vencimiento);
  document.getElementById("licUltimoPago").value = fechaInputAdmin(negocio.ultimo_pago_at);
  document.getElementById("licGracia").value = Number(negocio.gracia_dias || 15);
  document.getElementById("licClave").value = negocio.license_key || "";
  document.getElementById("licNotas").value = negocio.notas || "";
  document.getElementById("modalLicenciaAdmin").hidden = false;
}

function cerrarLicenciaAdmin() {
  negocioEditandoAdmin = null;
  document.getElementById("modalLicenciaAdmin").hidden = true;
}

async function guardarLicenciaAdmin(event) {
  event.preventDefault();
  if (!negocioEditandoAdmin) return;

  try {
    await apiAdmin(`/admin/api/negocios/${negocioEditandoAdmin.id}/licencia`, {
      method: "PUT",
      body: JSON.stringify({
        negocioEstado: document.getElementById("licNegocioEstado").value,
        plan: document.getElementById("licPlan").value,
        licenciaEstado: document.getElementById("licEstado").value,
        montoMensual: Number(document.getElementById("licMonto").value || 0),
        fechaVencimiento: document.getElementById("licVence").value || null,
        ultimoPagoAt: document.getElementById("licUltimoPago").value || null,
        graciaDias: Number(document.getElementById("licGracia").value || 15),
        notas: document.getElementById("licNotas").value.trim()
      })
    });

    cerrarLicenciaAdmin();
    await cargarAdminNexo();
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo guardar la licencia.", "Error", "peligro");
  }
}

async function regenerarClaveAdmin() {
  if (!negocioEditandoAdmin) return;

  const confirmar = await confirmarAdmin(
    "Esto invalida la clave actual -- el cliente necesitara la nueva clave para reactivar cualquier dispositivo nuevo. Los dispositivos ya activados no se ven afectados.",
    "Regenerar clave de licencia",
    "alerta"
  );

  if (!confirmar) return;

  try {
    const respuesta = await apiAdmin(`/admin/api/negocios/${negocioEditandoAdmin.id}/licencia/regenerar-clave`, {
      method: "POST"
    });

    const campoClave = document.getElementById("licClave");
    if (campoClave) campoClave.value = respuesta.licenseKey || "";

    await cargarAdminNexo();
    negocioEditandoAdmin = negociosAdmin.find(item => Number(item.id) === Number(negocioEditandoAdmin.id)) || negocioEditandoAdmin;

    await alertaAdmin(`Nueva clave: ${respuesta.licenseKey}`, "Clave regenerada", "exito");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo regenerar la clave.", "Error", "peligro");
  }
}

async function renovarLicenciaAdmin(dias) {
  if (!negocioEditandoAdmin) return;

  const campoVence = document.getElementById("licVence");
  const actual = campoVence?.value ? new Date(`${campoVence.value}T00:00:00`) : null;
  const base = actual && actual.getTime() > Date.now() ? actual : new Date();
  base.setDate(base.getDate() + Number(dias));
  const nuevaFecha = base.toISOString().slice(0, 10);

  if (campoVence) campoVence.value = nuevaFecha;

  try {
    await apiAdmin(`/admin/api/negocios/${negocioEditandoAdmin.id}/licencia`, {
      method: "PUT",
      body: JSON.stringify({
        negocioEstado: document.getElementById("licNegocioEstado").value,
        plan: document.getElementById("licPlan").value,
        licenciaEstado: document.getElementById("licEstado").value,
        montoMensual: Number(document.getElementById("licMonto").value || 0),
        fechaVencimiento: nuevaFecha,
        ultimoPagoAt: document.getElementById("licUltimoPago").value || null,
        graciaDias: Number(document.getElementById("licGracia").value || 15),
        notas: document.getElementById("licNotas").value.trim()
      })
    });

    await cargarAdminNexo();
    negocioEditandoAdmin = negociosAdmin.find(item => Number(item.id) === Number(negocioEditandoAdmin.id)) || negocioEditandoAdmin;
    await alertaAdmin(`Licencia renovada +${dias} dias. Nueva fecha: ${nuevaFecha}`, "Licencia renovada", "exito");
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo renovar la licencia.", "Error", "peligro");
  }
}

async function eliminarClienteAdmin(id) {
  const negocio = negociosAdmin.find(item => Number(item.id) === Number(id));
  if (!negocio) return;

  const confirmar = await pedirTextoAdmin(
    `Esto eliminara el cliente y sus datos relacionados.\nPara confirmar escribe exactamente:\n${negocio.slug}`,
    "",
    "Eliminar cliente"
  );

  if (confirmar === null) return;

  if (confirmar !== negocio.slug) {
    await alertaAdmin("El texto no coincide con el codigo del cliente. No se elimino nada.", "Confirmacion invalida", "alerta");
    return;
  }

  try {
    await apiAdmin(`/admin/api/negocios/${Number(id)}`, {
      method: "DELETE",
      body: JSON.stringify({
        confirmarSlug: confirmar
      })
    });

    await cargarAdminNexo();
  } catch (error) {
    await alertaAdmin(error.message || "No se pudo eliminar el cliente.", "Error", "peligro");
  }
}

function exportarClientesAdmin() {
  const datos = negociosAdmin.map(({ license_key, ...resto }) => resto);
  const contenido = JSON.stringify(datos, null, 2);
  const blob = new Blob([contenido], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "nexo-pos-clientes.json";
  link.click();
  URL.revokeObjectURL(url);
}

function cerrarSesionAdmin() {
  const sesion = localStorage.getItem(ADMIN_SESION_STORAGE);
  if (sesion) fetch("/admin/auth/salir", { method: "POST", headers: { "x-admin-key": sesion } }).catch(() => {});
  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  localStorage.removeItem(ADMIN_SESION_STORAGE);
  setAdminSesion(false);
  mostrarModoLoginAdmin("cuenta");
}

// ---- Entrada del administrador: correo + contraseña (o la clave de siempre como respaldo) ----
function mostrarModoLoginAdmin(modo) {
  ["cuenta", "codigo", "clave"].forEach(nombre => {
    const caja = document.getElementById({ cuenta: "loginCuenta", codigo: "loginCodigo", clave: "loginClave" }[nombre]);
    if (caja) caja.hidden = nombre !== modo;
  });
  const error = document.getElementById("adminLoginError");
  if (error) error.textContent = "";
  document.getElementById({ cuenta: "adminCorreoInput", codigo: "adminEnviarCodigo", clave: "adminKeyInput" }[modo])?.focus();
}

async function pedirAuthAdmin(ruta, cuerpo) {
  const respuesta = await fetch(ruta, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo completar.");
  return datos;
}

async function terminarLoginConSesion(sesion) {
  localStorage.setItem(ADMIN_SESION_STORAGE, sesion);
  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  await cargarAdminNexo();
  setAdminSesion(true);
}

// Ofertas destacadas de Nexo Market (Fase "Ofertas destacadas", ver
// plan): banners generales del marketplace, creados por el equipo de
// Nexo, nunca ligados a una tienda. editandoBannerMarketId != null
// mientras el formulario esta en modo edicion; el archivo elegido en
// el input de imagen (si lo hay) se sube tal cual con FormData -- el
// servidor la recorta con sharp, no se toca aqui.
let bannersMarketAdmin = [];
let editandoBannerMarketId = null;

async function cargarBannersMarketAdmin() {
  const lista = document.getElementById("listaBannersMarketAdmin");
  if (lista) lista.innerHTML = '<div class="empty">Cargando...</div>';
  try {
    const datos = await apiAdmin("/admin/api/banners-market");
    bannersMarketAdmin = datos.banners || [];
    pintarBannersMarketAdmin();
  } catch (error) {
    if (lista) lista.innerHTML = `<div class="empty">${error.message || "No se pudieron cargar los banners."}</div>`;
  }
}

function pintarBannersMarketAdmin() {
  const lista = document.getElementById("listaBannersMarketAdmin");
  if (!lista) return;

  if (bannersMarketAdmin.length === 0) {
    lista.innerHTML = '<div class="empty">Todavia no hay banners. Crea el primero arriba.</div>';
    return;
  }

  lista.innerHTML = bannersMarketAdmin.map(banner => `
    <div class="banner-market-item${banner.activo ? "" : " inactivo"}">
      <div class="banner-market-item-miniatura">
        ${banner.tieneImagen ? `<img src="/banners-market/${banner.id}/imagen" alt="">` : ""}
      </div>
      <div class="banner-market-item-info">
        <strong>${escaparAdmin(banner.titulo)}</strong>
        <span>${escaparAdmin(banner.subtitulo || "")}</span>
        <span class="banner-market-item-meta">Orden ${banner.orden} -- ${banner.activo ? "Activo" : "Inactivo"} -- Tema ${escaparAdmin(banner.temaColor)}${banner.quitarFondo ? " -- Fondo quitado" : ""}</span>
      </div>
      <div class="banner-market-item-acciones">
        <button type="button" class="secondary" onclick="editarBannerMarketAdmin(${banner.id})">Editar</button>
        <button type="button" class="secondary" onclick="eliminarBannerMarketAdmin(${banner.id})">Eliminar</button>
      </div>
    </div>
  `).join("");
}

function escaparAdmin(texto) {
  return String(texto == null ? "" : texto)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function editarBannerMarketAdmin(id) {
  const banner = bannersMarketAdmin.find(b => b.id === id);
  if (!banner) return;

  editandoBannerMarketId = id;
  document.getElementById("bannerMarketTitulo").value = banner.titulo || "";
  document.getElementById("bannerMarketSubtitulo").value = banner.subtitulo || "";
  document.getElementById("bannerMarketTextoBoton").value = banner.textoBoton || "";
  document.getElementById("bannerMarketEnlace").value = banner.enlace || "";
  document.getElementById("bannerMarketTemaColor").value = banner.temaColor || "azul";
  document.getElementById("bannerMarketOrden").value = banner.orden || 0;
  document.getElementById("bannerMarketActivo").checked = Boolean(banner.activo);
  document.getElementById("bannerMarketQuitarFondo").checked = Boolean(banner.quitarFondo);
  document.getElementById("bannerMarketImagenInput").value = "";
  document.getElementById("bannerMarketImagenPreview").innerHTML = banner.tieneImagen
    ? `<img src="/banners-market/${banner.id}/imagen" alt="" style="max-width:220px; border-radius:10px;">`
    : "";

  document.getElementById("formBannerMarketEyebrow").textContent = "Editar banner";
  document.getElementById("formBannerMarketTitulo").textContent = banner.titulo;
  document.getElementById("botonCancelarEdicionBannerMarket").style.display = "";
  document.getElementById("view-ofertas-market").scrollIntoView({ behavior: "smooth" });
}

function cancelarEdicionBannerMarketAdmin() {
  editandoBannerMarketId = null;
  document.getElementById("formBannerMarket").reset();
  document.getElementById("bannerMarketImagenPreview").innerHTML = "";
  document.getElementById("formBannerMarketEyebrow").textContent = "Nuevo banner";
  document.getElementById("formBannerMarketTitulo").textContent = "Crear banner";
  document.getElementById("botonCancelarEdicionBannerMarket").style.display = "none";
}

function previsualizarImagenBannerMarketAdmin(evento) {
  const archivo = evento.target.files?.[0];
  const preview = document.getElementById("bannerMarketImagenPreview");
  if (!archivo || !preview) return;

  const lector = new FileReader();
  lector.onload = e => {
    preview.innerHTML = `<img src="${e.target.result}" alt="" style="max-width:220px; border-radius:10px;">`;
  };
  lector.readAsDataURL(archivo);
}

async function guardarBannerMarketAdmin(evento) {
  evento.preventDefault();

  const formulario = new FormData();
  formulario.append("titulo", document.getElementById("bannerMarketTitulo").value.trim());
  formulario.append("subtitulo", document.getElementById("bannerMarketSubtitulo").value.trim());
  formulario.append("textoBoton", document.getElementById("bannerMarketTextoBoton").value.trim());
  formulario.append("enlace", document.getElementById("bannerMarketEnlace").value.trim());
  formulario.append("temaColor", document.getElementById("bannerMarketTemaColor").value);
  formulario.append("orden", document.getElementById("bannerMarketOrden").value || "0");
  formulario.append("activo", document.getElementById("bannerMarketActivo").checked ? "true" : "false");
  formulario.append("quitarFondo", document.getElementById("bannerMarketQuitarFondo").checked ? "true" : "false");

  const archivo = document.getElementById("bannerMarketImagenInput").files?.[0];
  if (archivo) formulario.append("imagen", archivo);

  const url = editandoBannerMarketId
    ? `/admin/api/banners-market/${editandoBannerMarketId}`
    : "/admin/api/banners-market";

  try {
    const respuesta = await fetch(url, {
      method: editandoBannerMarketId ? "PATCH" : "POST",
      headers: { "x-admin-key": adminKeyActual() },
      body: formulario
    });
    const datos = await respuesta.json();
    if (!datos.ok) throw new Error(datos.error || "No se pudo guardar el banner.");

    cancelarEdicionBannerMarketAdmin();
    await cargarBannersMarketAdmin();
  } catch (error) {
    alertaAdmin(error.message || "No se pudo guardar el banner.", "Ofertas Market", "alerta");
  }
}

async function eliminarBannerMarketAdmin(id) {
  const confirmado = await confirmarAdmin("¿Eliminar este banner? Esta accion no se puede deshacer.", "Eliminar banner");
  if (!confirmado) return;
  try {
    await apiAdmin(`/admin/api/banners-market/${id}`, { method: "DELETE" });
    await cargarBannersMarketAdmin();
  } catch (error) {
    alertaAdmin(error.message || "No se pudo eliminar el banner.", "Ofertas Market", "alerta");
  }
}

document.getElementById("nuevoClienteNombre")?.addEventListener("input", event => {
  const slugInput = document.getElementById("nuevoClienteSlug");
  if (!slugInput || slugInput.dataset.editado === "true") return;
  slugInput.value = slugAdmin(event.target.value);
});
document.getElementById("nuevoClienteSlug")?.addEventListener("input", event => {
  event.target.dataset.editado = "true";
  event.target.value = slugAdmin(event.target.value);
});
document.getElementById("formNuevoClienteAdmin")?.addEventListener("submit", crearClienteAdmin);
document.getElementById("formLicenciaAdmin")?.addEventListener("submit", guardarLicenciaAdmin);
document.getElementById("filtroClientesAdmin")?.addEventListener("input", pintarNegociosAdmin);
document.getElementById("filtroEstadoAdmin")?.addEventListener("change", pintarNegociosAdmin);
document.querySelectorAll(".admin-sidebar nav button").forEach(button => {
  button.addEventListener("click", () => mostrarVistaAdmin(button.dataset.view));
});
document.getElementById("adminLoginForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const error = document.getElementById("adminLoginError");
  const correo = document.getElementById("adminCorreoInput")?.value.trim() || "";
  const clave = document.getElementById("adminClaveCuentaInput")?.value || "";
  if (!correo || !clave) { error.textContent = "Escribe tu correo y tu contraseña."; return; }
  error.textContent = "Entrando...";
  try {
    const datos = await pedirAuthAdmin("/admin/auth/entrar", { correo, clave });
    await terminarLoginConSesion(datos.sesion);
    error.textContent = "";
    document.getElementById("adminClaveCuentaInput").value = "";
  } catch (err) {
    localStorage.removeItem(ADMIN_SESION_STORAGE);
    setAdminSesion(false);
    error.textContent = err.message || "No se pudo entrar.";
  }
});

document.querySelectorAll("[data-login-modo]").forEach(boton => boton.addEventListener("click", () => mostrarModoLoginAdmin(boton.dataset.loginModo)));

document.getElementById("adminEnviarCodigo")?.addEventListener("click", async () => {
  const error = document.getElementById("adminLoginError");
  const correo = document.getElementById("adminCorreoInput")?.value.trim() || "";
  if (!correo) { mostrarModoLoginAdmin("cuenta"); error.textContent = "Primero escribe tu correo."; return; }
  error.textContent = "Enviando...";
  try {
    const datos = await pedirAuthAdmin("/admin/auth/codigo", { correo });
    document.getElementById("loginCodigoPaso").hidden = false;
    error.textContent = datos.mensaje || "Revisa tu correo.";
    document.getElementById("adminCodigoInput")?.focus();
  } catch (err) { error.textContent = err.message; }
});

document.getElementById("adminGuardarClave")?.addEventListener("click", async () => {
  const error = document.getElementById("adminLoginError");
  const correo = document.getElementById("adminCorreoInput")?.value.trim() || "";
  const codigo = document.getElementById("adminCodigoInput")?.value.trim() || "";
  const clave = document.getElementById("adminNuevaClaveInput")?.value || "";
  const repetida = document.getElementById("adminNuevaClave2Input")?.value || "";
  if (!codigo) { error.textContent = "Escribe el código que te llegó."; return; }
  if (clave.length < 10) { error.textContent = "La contraseña debe tener al menos 10 caracteres."; return; }
  if (clave !== repetida) { error.textContent = "Las dos contraseñas no son iguales."; return; }
  error.textContent = "Guardando...";
  try {
    const datos = await pedirAuthAdmin("/admin/auth/crear", { correo, codigo, clave });
    await terminarLoginConSesion(datos.sesion);
    error.textContent = "";
    ["adminCodigoInput", "adminNuevaClaveInput", "adminNuevaClave2Input"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
  } catch (err) { error.textContent = err.message; }
});

document.getElementById("adminEntrarClave")?.addEventListener("click", async () => {
  const input = document.getElementById("adminKeyInput");
  const error = document.getElementById("adminLoginError");
  const key = input?.value.trim() || "";
  if (!key) { error.textContent = "Escribe la clave de administrador."; return; }
  localStorage.removeItem(ADMIN_SESION_STORAGE);
  sessionStorage.setItem(ADMIN_KEY_STORAGE, key);
  error.textContent = "";
  try {
    await cargarAdminNexo();
    setAdminSesion(true);
  } catch (err) {
    sessionStorage.removeItem(ADMIN_KEY_STORAGE);
    setAdminSesion(false);
    error.textContent = err.message || "Clave incorrecta.";
  }
});

document.addEventListener("DOMContentLoaded", () => {
  setAdminSesion(Boolean(adminKeyActual()));
  if (adminKeyActual()) {
    cargarAdminNexo().catch(error => {
      setAdminSesion(false);
      const errorBox = document.getElementById("adminLoginError");
      if (errorBox) errorBox.textContent = error.message;
    });
  }
});
