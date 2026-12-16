// Centro de notificaciones del POS (version nueva). Se carga DESPUES de shell-topbar.js y reemplaza sus funciones del centro:
// notificacionesSistemaPOS, renderNotificacionesPOS, toggleNotificacionesPOS y las del modal de recordatorios.
//
// - Los recordatorios viven en el servidor (recordatorios-server.js): se ven tambien en el celular y a su hora llega un push.
//   Los que estaban guardados solo en esta computadora se suben solos la primera vez que hay internet. Sin internet, un recordatorio
//   nuevo se guarda aqui (clave antigua) y se sube despues.
// - Atrasados / Hoy / Proximos, con Hecho, Posponer y Quitar en cada uno.
// - Creditos e inventario van agrupados en una tarjeta cada uno (no una por producto) y se pueden marcar como vistos.
(function () {
 "use strict";

 const ZONA = "America/Mexico_City";
 const CACHE_KEY = "recordatoriosNubeCachePOS";
 const INTERVALO_MS = 45 * 1000;

 let nube = leerCache();
 let cargando = false;
 let avisadosEnPantalla = null;
 let posponiendo = null;
 let expandidos = new Set();

 const esc = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const dinero0 = n => (typeof dinero === "function" ? dinero(n) : "$" + Number(n || 0).toFixed(2));
 const fechaMX = (fecha = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA }).format(fecha);
 const plural = (n, uno, varios) => n + " " + (n === 1 ? uno : varios);

 function leerCache() { try { const d = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]"); return Array.isArray(d) ? d : []; } catch (e) { return []; } }

 const ICONOS = {
  check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  reloj: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  basura: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3"/></svg>',
  repetir: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3"/></svg>',
  campana: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0"/></svg>'
 };
 const icono = nombre => ICONOS[nombre] || (typeof iconoUISVG === "function" ? iconoUISVG(nombre) : "");

 // ---------- datos: nube + lo que quedo guardado solo en esta computadora ----------
 function localesPendientes() { return recordatoriosPOSGuardados().filter(r => !r.completado).map(r => ({ ...r, local: true })); }

 function instante(item) {
  if (item.aviso_en) return new Date(item.aviso_en);
  return new Date((item.fecha || fechaMX()) + "T" + (item.hora || "09:00") + ":00");
 }

 function todosLosRecordatorios() {
  return [...nube.map(r => ({ ...r })), ...localesPendientes().map(r => ({ ...r, id: String(r.id) }))].sort((a, b) => instante(a) - instante(b));
 }

 function guardarCache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(nube)); } catch (e) { /* cache llena: no pasa nada */ } }

 async function api(ruta, metodo = "GET", cuerpo) {
  const r = await fetch(ruta, { method: metodo, headers: cuerpo ? { "Content-Type": "application/json" } : undefined, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || datos.ok === false) throw Object.assign(new Error(datos.error || "No se pudo completar."), { estado: r.status });
  return datos;
 }

 async function subirLosDeEstaComputadora() {
  const locales = localesPendientes();
  if (!locales.length) return;
  try {
   await api("/recordatorios/importar", "POST", { items: locales.map(r => ({ titulo: r.titulo, fecha: r.fecha, hora: r.hora, prioridad: r.prioridad })) });
   localStorage.removeItem(RECORDATORIOS_POS_KEY);
  } catch (e) { /* sin internet o sin sesion: se intenta en la siguiente vuelta */ }
 }

 async function cargarRecordatoriosNubePOS() {
  if (cargando) return;
  cargando = true;
  try {
   await subirLosDeEstaComputadora();
   const datos = await api("/recordatorios");
   nube = datos.pendientes || [];
   guardarCache();
   avisarLosQueLlegaronAHora();
  } catch (e) { /* se queda con lo ultimo que se supo */ } finally {
   cargando = false;
   renderNotificacionesPOS();
  }
 }

 // Si el POS esta abierto cuando llega la hora, se ve un aviso en pantalla (en el celular ya llego el push).
 function avisarLosQueLlegaronAHora() {
  const ahora = Date.now();
  const llegaron = nube.filter(r => instante(r).getTime() <= ahora);
  if (avisadosEnPantalla === null) { avisadosEnPantalla = new Set(llegaron.map(r => r.id + "@" + r.aviso_en)); return; }
  llegaron.forEach(r => {
   const clave = r.id + "@" + r.aviso_en;
   if (avisadosEnPantalla.has(clave)) return;
   avisadosEnPantalla.add(clave);
   if (typeof mostrarToastPOS === "function") mostrarToastPOS(r.titulo, { titulo: "Recordatorio", tipo: "info" });
  });
 }

 // ---------- texto de tiempo ----------
 function hora12(item) {
  const [h, m] = String(item.hora || "09:00").split(":").map(Number);
  return ((h % 12) || 12) + ":" + String(m).padStart(2, "0") + " " + (h >= 12 ? "pm" : "am");
 }

 function clasificar(item) {
  const ahora = Date.now();
  const hoy = fechaMX();
  const t = instante(item).getTime();
  const dia = item.fecha || hoy;
  if (dia < hoy) {
   const dias = Math.round((new Date(hoy + "T12:00:00") - new Date(dia + "T12:00:00")) / 86400000);
   return { grupo: "atrasados", texto: "Atrasado " + plural(dias, "día", "días") + " · " + hora12(item) };
  }
  if (t <= ahora) return { grupo: "atrasados", texto: dia === hoy ? "Ya es la hora · " + hora12(item) : hora12(item) };
  if (dia === hoy) return { grupo: "hoy", texto: "Hoy · " + hora12(item) };
  const dias = Math.round((new Date(dia + "T12:00:00") - new Date(hoy + "T12:00:00")) / 86400000);
  if (dias === 1) return { grupo: "proximos", texto: "Mañana · " + hora12(item) };
  const fechaTexto = new Date(dia + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
  return { grupo: "proximos", texto: fechaTexto + " · " + hora12(item) };
 }

 // ---------- grupos de creditos e inventario ----------
 function descartadas() { return new Set(notificacionesDescartadasPOS()); }

 function gruposAutomaticos() {
  const ocultas = descartadas();
  const grupos = [];
  const bajos = typeof productosInventarioBajoPOS === "function" ? productosInventarioBajoPOS() : [];
  const negativos = bajos.filter(p => Number(p.stock || 0) < 0);
  const soloBajos = bajos.filter(p => Number(p.stock || 0) >= 0);
  const creditos = typeof creditosPendientesPOS === "function" ? creditosPendientesPOS() : [];

  if (negativos.length) {
   grupos.push({
    id: "grupo-stock-negativo:" + negativos.length, tipo: "stock-negativo", icono: "alert", color: "rojo",
    titulo: plural(negativos.length, "producto con stock negativo", "productos con stock negativo"),
    detalle: "Se vendió más de lo que había registrado. Revisa y corrige el inventario.",
    filas: negativos.slice(0, 20).map(p => ({ texto: p.nombre || "Producto", valor: String(Number(p.stock || 0)), accion: { tipo: "inventarioBajo", productoId: p.id || null, texto: p.nombre || p.codigo || "" } })),
    boton: { texto: "Revisar inventario", accion: { tipo: "inventarioBajo" } }
   });
  }
  if (soloBajos.length) {
   grupos.push({
    id: "grupo-stock-bajo:" + soloBajos.length, tipo: "stock-bajo", icono: "inventory", color: "ambar",
    titulo: plural(soloBajos.length, "producto con stock bajo", "productos con stock bajo"),
    detalle: "Ya llegaron a su mínimo. Considera pedir más.",
    filas: soloBajos.slice(0, 20).map(p => ({ texto: p.nombre || "Producto", valor: Number(p.stock || 0) + " / " + Number(p.stock_minimo ?? p.stockMinimo ?? 5), accion: { tipo: "inventarioBajo", productoId: p.id || null, texto: p.nombre || p.codigo || "" } })),
    boton: { texto: "Ver inventario bajo", accion: { tipo: "inventarioBajo" } }
   });
  }
  if (creditos.length) {
   const total = creditos.reduce((s, c) => s + Number(c.saldo || 0), 0);
   grupos.push({
    id: "grupo-creditos:" + creditos.length + ":" + Math.round(total), tipo: "creditos", icono: "users", color: "azul",
    titulo: plural(creditos.length, "cliente con crédito pendiente", "clientes con crédito pendiente"),
    detalle: "Por cobrar: " + dinero0(total),
    filas: creditos.slice(0, 20).map(c => ({ texto: c.nombre || "Cliente", valor: dinero0(c.saldo || 0), accion: { tipo: "credito", clienteId: c.id } })),
    boton: { texto: "Ver créditos", accion: { tipo: "creditos" } }
   });
  }
  return grupos.filter(g => !ocultas.has(g.id));
 }

 // ---------- compatibilidad con el codigo viejo de shell-topbar.js ----------
 window.notificacionesSistemaPOS = function () {
  const recordatorios = todosLosRecordatorios().map(r => ({ id: r.id, tipo: "Recordatorio", titulo: r.titulo, detalle: clasificar(r).texto, prioridad: r.prioridad || "Media", icono: "bell", recordatorio: true }));
  return [...recordatorios, ...gruposAutomaticos().map(g => ({ id: g.id, tipo: g.tipo, titulo: g.titulo, detalle: g.detalle, prioridad: "Media", icono: g.icono }))];
 };

 // ---------- dibujo ----------
 function tarjetaRecordatorio(r) {
  const { grupo, texto } = clasificar(r);
  const id = esc(r.id);
  const abierto = posponiendo === String(r.id);
  const chips = [
   r.prioridad === "Alta" ? '<em class="nc-chip nc-chip-alta">Importante</em>' : "",
   r.repite && r.repite !== "ninguna" ? '<em class="nc-chip">' + icono("repetir") + { diaria: "Cada día", semanal: "Cada semana", mensual: "Cada mes" }[r.repite] + "</em>" : "",
   r.local ? '<em class="nc-chip nc-chip-local">Sin subir</em>' : ""
  ].join("");
  return '<article class="nc-card nc-rec nc-' + grupo + '">' +
   '<div class="nc-rec-main"><strong>' + esc(r.titulo) + '</strong><small class="nc-tiempo">' + esc(texto) + "</small>" + (chips ? '<div class="nc-chips">' + chips + "</div>" : "") + "</div>" +
   '<div class="nc-acciones">' +
    '<button type="button" class="nc-btn nc-btn-ok" data-nc="hecho" data-id="' + id + '" title="Marcar como hecho">' + icono("check") + "<span>Hecho</span></button>" +
    '<button type="button" class="nc-btn" data-nc="posponer-menu" data-id="' + id + '" title="Posponer">' + icono("reloj") + "<span>Posponer</span></button>" +
    '<button type="button" class="nc-btn nc-btn-icono" data-nc="quitar" data-id="' + id + '" title="Quitar">' + icono("basura") + "</button>" +
   "</div>" +
   (abierto ? '<div class="nc-posponer"><span>Avisarme otra vez:</span><button type="button" data-nc="posponer" data-id="' + id + '" data-min="60">En 1 hora</button><button type="button" data-nc="posponer" data-id="' + id + '" data-min="180">En 3 horas</button><button type="button" data-nc="posponer" data-id="' + id + '" data-op="manana">Mañana</button></div>' : "") +
  "</article>";
 }

 function seccionRecordatorios(titulo, lista, clase) {
  if (!lista.length) return "";
  return '<section class="nc-seccion"><h4 class="' + clase + '">' + titulo + " <b>" + lista.length + "</b></h4>" + lista.map(tarjetaRecordatorio).join("") + "</section>";
 }

 function tarjetaGrupo(g) {
  const abierto = expandidos.has(g.id);
  const filas = g.filas.slice(0, abierto ? 20 : 3).map(f => '<button type="button" class="nc-fila" data-nc="accion" data-accion="' + esc(JSON.stringify(f.accion)) + '"><span>' + esc(f.texto) + "</span><b>" + esc(f.valor) + "</b></button>").join("");
  const mas = g.filas.length > 3 ? '<button type="button" class="nc-mas" data-nc="expandir" data-id="' + esc(g.id) + '">' + (abierto ? "Ver menos" : "Ver " + (Math.min(g.filas.length, 20) - 3) + " más") + "</button>" : "";
  return '<article class="nc-card nc-grupo nc-' + g.color + '">' +
   '<div class="nc-grupo-cab"><div class="nc-icono">' + icono(g.icono) + "</div><div><strong>" + esc(g.titulo) + "</strong><small>" + esc(g.detalle) + "</small></div></div>" +
   '<div class="nc-filas">' + filas + "</div>" + mas +
   '<div class="nc-grupo-pie"><button type="button" class="nc-btn nc-btn-ok" data-nc="accion" data-accion="' + esc(JSON.stringify(g.boton.accion)) + '">' + esc(g.boton.texto) + '</button><button type="button" class="nc-btn" data-nc="visto" data-id="' + esc(g.id) + '">Marcar visto</button></div>' +
  "</article>";
 }

 window.renderNotificacionesPOS = function () {
  const panel = document.getElementById("panelNotificacionesPOS");
  const badge = document.getElementById("badgeNotificacionesPOS");
  if (!panel || !badge) return;

  const recordatorios = todosLosRecordatorios();
  const grupos = recordatorios.reduce((acc, r) => { acc[clasificar(r).grupo].push(r); return acc; }, { atrasados: [], hoy: [], proximos: [] });
  const automaticos = gruposAutomaticos();
  const urgentes = grupos.atrasados.length + grupos.hoy.length;
  const cuenta = urgentes + automaticos.length;

  badge.textContent = cuenta;
  badge.style.display = cuenta ? "inline-flex" : "none";

  const resumen = [];
  if (grupos.atrasados.length) resumen.push(plural(grupos.atrasados.length, "atrasado", "atrasados"));
  if (grupos.hoy.length) resumen.push(plural(grupos.hoy.length, "para hoy", "para hoy"));
  if (automaticos.length) resumen.push(plural(automaticos.length, "aviso del negocio", "avisos del negocio"));

  const cabeza = '<div class="nc-head"><div><strong>Notificaciones</strong><span>' + (resumen.join(" · ") || "Todo está al día") + "</span></div>" +
   '<button type="button" class="nc-nuevo" data-nc="nuevo">+ Recordatorio</button></div>';

  let cuerpo = seccionRecordatorios("Atrasados", grupos.atrasados, "nc-t-rojo") + seccionRecordatorios("Hoy", grupos.hoy, "nc-t-azul") + seccionRecordatorios("Próximos", grupos.proximos, "nc-t-gris");
  if (automaticos.length) cuerpo += '<section class="nc-seccion"><h4 class="nc-t-gris">Avisos del negocio <b>' + automaticos.length + "</b></h4>" + automaticos.map(tarjetaGrupo).join("") + "</section>";

  if (!cuerpo) {
   cuerpo = '<div class="nc-vacio"><div>' + icono("campana") + "</div><strong>Todo al día</strong><p>No tienes recordatorios ni avisos pendientes. Crea un recordatorio y te llegará aquí y al celular a su hora.</p></div>";
  }

  panel.innerHTML = cabeza + '<div class="nc-cuerpo">' + cuerpo + "</div>";
 };

 window.toggleNotificacionesPOS = function () {
  const panel = document.getElementById("panelNotificacionesPOS");
  if (!panel) return;
  panel.classList.toggle("abierto");
  posponiendo = null;
  renderNotificacionesPOS();
  if (panel.classList.contains("abierto")) cargarRecordatoriosNubePOS();
 };

 window.cargarRecordatoriosNubePOS = cargarRecordatoriosNubePOS;

 // ---------- acciones ----------
 async function sobreRecordatorio(id, accion, cuerpo) {
  if (String(id).startsWith("rec-")) {
   // Guardado solo en esta computadora (sin internet al crearlo).
   const lista = recordatoriosPOSGuardados();
   if (accion === "quitar") guardarRecordatoriosPOS(lista.filter(r => String(r.id) !== String(id)));
   else if (accion === "hecho") guardarRecordatoriosPOS(lista.map(r => String(r.id) === String(id) ? { ...r, completado: true } : r));
   else if (accion === "posponer") {
    const nuevo = new Date(Date.now() + (cuerpo.minutos || 60) * 60000);
    const fecha = cuerpo.opcion === "manana" ? fechaMX(new Date(Date.now() + 86400000)) : fechaMX(nuevo);
    const hora = cuerpo.opcion === "manana" ? (lista.find(r => String(r.id) === String(id))?.hora || "09:00") : nuevo.toTimeString().slice(0, 5);
    guardarRecordatoriosPOS(lista.map(r => String(r.id) === String(id) ? { ...r, fecha, hora, horaTexto: undefined } : r));
   }
   return;
  }
  const ruta = "/recordatorios/" + encodeURIComponent(id);
  if (accion === "quitar") await api(ruta, "DELETE");
  else if (accion === "hecho") await api(ruta + "/completar", "PUT");
  else if (accion === "posponer") await api(ruta + "/posponer", "PUT", cuerpo);
  await cargarRecordatoriosNubePOS();
 }

 function ejecutarAccionGrupo(accion) {
  if (accion?.tipo === "creditos") {
   cerrarNotificacionesPOS();
   if (typeof abrirCreditos === "function") abrirCreditos();
   else if (typeof mostrarClientes === "function") mostrarClientes();
   return;
  }
  ejecutarAccionNotificacionPOS(accion);
 }

 document.addEventListener("click", async evento => {
  const boton = evento.target.closest && evento.target.closest("[data-nc]");
  if (!boton) return;
  // El panel se vuelve a dibujar al hacer clic: sin esto el clic "de afuera" lo cerraria.
  evento.stopPropagation();

  const { nc, id } = boton.dataset;
  try {
   if (nc === "nuevo") { abrirRecordatorioPOS(); return; }
   if (nc === "expandir") { expandidos.has(id) ? expandidos.delete(id) : expandidos.add(id); renderNotificacionesPOS(); return; }
   if (nc === "visto") { guardarNotificacionesDescartadasPOS([...notificacionesDescartadasPOS(), id]); return; }
   if (nc === "accion") { ejecutarAccionGrupo(JSON.parse(boton.dataset.accion || "{}")); return; }
   if (nc === "posponer-menu") { posponiendo = posponiendo === String(id) ? null : String(id); renderNotificacionesPOS(); return; }
   if (nc === "hecho") { await sobreRecordatorio(id, "hecho"); return; }
   if (nc === "quitar") {
    const seguro = typeof confirmarPOS === "function" ? await confirmarPOS("Se borra este recordatorio.", "Quitar recordatorio", "alerta") : true;
    if (seguro) await sobreRecordatorio(id, "quitar");
    return;
   }
   if (nc === "posponer") {
    posponiendo = null;
    await sobreRecordatorio(id, "posponer", boton.dataset.op ? { opcion: boton.dataset.op } : { minutos: Number(boton.dataset.min) });
    if (typeof mostrarToastPOS === "function") mostrarToastPOS("Te lo vuelvo a recordar.", { titulo: "Pospuesto", tipo: "exito" });
   }
  } catch (error) {
   posponiendo = null;
   if (typeof alertaPOS === "function") alertaPOS("No se pudo", error.message || "Revisa tu internet e intenta de nuevo.", "peligro");
   renderNotificacionesPOS();
  }
 }, true);

 // ---------- modal para crear ----------
 window.asegurarModalRecordatorioPOS = function () {
  let modal = document.getElementById("modalRecordatorioPOS");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "modalRecordatorioPOS";
  modal.className = "modal-personalizado";
  modal.style.display = "none";
  modal.innerHTML = '<div class="modal-card recordatorio-card"><div class="modal-card-header"><div><span>Agenda del negocio</span><h3>Nuevo recordatorio</h3></div><button type="button" onclick="cerrarRecordatorioPOS()">Cerrar</button></div>' +
   '<div class="recordatorio-form"><label>Tarea<input id="recordatorioTituloPOS" type="text" maxlength="200" placeholder="Ej. llamar proveedor Truper"></label>' +
   '<label>Fecha<input id="recordatorioFechaPOS" type="date"></label>' +
   '<div class="recordatorio-hora-card"><span>Hora del aviso</span><div class="recordatorio-hora-grid">' +
   '<label>Hora<select id="recordatorioHoraNumeroPOS" onchange="actualizarVistaHoraRecordatorioPOS()">' + opcionesHorasRecordatorioPOS() + "</select></label>" +
   '<label>Minutos<select id="recordatorioMinutosPOS" onchange="actualizarVistaHoraRecordatorioPOS()">' + opcionesMinutosRecordatorioPOS() + "</select></label>" +
   '<label>Turno<select id="recordatorioPeriodoPOS" onchange="actualizarVistaHoraRecordatorioPOS()"><option>AM</option><option>PM</option></select></label></div>' +
   '<strong id="recordatorioVistaHoraPOS">Recordarme a las 9:00 AM</strong></div>' +
   '<div class="recordatorio-dos"><label>Prioridad<select id="recordatorioPrioridadPOS"><option>Media</option><option>Alta</option><option>Baja</option></select></label>' +
   '<label>Repetir<select id="recordatorioRepitePOS"><option value="ninguna">No repetir</option><option value="diaria">Cada día</option><option value="semanal">Cada semana</option><option value="mensual">Cada mes</option></select></label></div>' +
   '<small class="recordatorio-nota">Te avisa aquí y, a su hora, con una notificación en tu celular.</small></div>' +
   '<div class="modal-actions-row"><button type="button" onclick="cerrarRecordatorioPOS()">Cancelar</button><button type="button" class="btn-principal" onclick="guardarRecordatorioDesdeModalPOS()">Guardar recordatorio</button></div></div>';
  document.body.appendChild(modal);
  modal.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "recordatorioTituloPOS") { e.preventDefault(); guardarRecordatorioDesdeModalPOS(); } });
  return modal;
 };

 window.abrirRecordatorioPOS = function () {
  const modal = asegurarModalRecordatorioPOS();
  const proxima = new Date(Date.now() + 3600000);
  const h24 = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, hour: "2-digit", hour12: false }).format(proxima)) % 24;
  document.getElementById("recordatorioTituloPOS").value = "";
  document.getElementById("recordatorioFechaPOS").value = fechaMX(proxima);
  document.getElementById("recordatorioHoraNumeroPOS").value = String((h24 % 12) || 12);
  document.getElementById("recordatorioMinutosPOS").value = "00";
  document.getElementById("recordatorioPeriodoPOS").value = h24 >= 12 ? "PM" : "AM";
  document.getElementById("recordatorioPrioridadPOS").value = "Media";
  document.getElementById("recordatorioRepitePOS").value = "ninguna";
  modal.style.display = "flex";
  actualizarVistaHoraRecordatorioPOS();
  setTimeout(() => document.getElementById("recordatorioTituloPOS")?.focus(), 80);
 };

 window.guardarRecordatorioDesdeModalPOS = async function () {
  const titulo = document.getElementById("recordatorioTituloPOS")?.value.trim();
  const fecha = document.getElementById("recordatorioFechaPOS")?.value;
  const hora = horaRecordatorio24hPOS();
  const prioridad = document.getElementById("recordatorioPrioridadPOS")?.value || "Media";
  const repite = document.getElementById("recordatorioRepitePOS")?.value || "ninguna";
  if (!titulo) { alertaPOS("Falta informacion", "Escribe la tarea del recordatorio."); return; }
  if (!fecha) { alertaPOS("Falta informacion", "Elige la fecha del recordatorio."); return; }

  try {
   await api("/recordatorios", "POST", { titulo, fecha, hora, prioridad, repite, creadoPor: (typeof usuarioActual !== "undefined" && usuarioActual?.nombre) || "" });
   cerrarRecordatorioPOS();
   await cargarRecordatoriosNubePOS();
   alertaPOS("Recordatorio guardado", "Te avisará aquí y en tu celular a las " + document.getElementById("recordatorioVistaHoraPOS").textContent.replace("Recordarme a las ", "") + ".", "exito");
  } catch (error) {
   if (error.estado) { alertaPOS("No se pudo guardar", error.message, "peligro"); return; }
   // Sin internet: se guarda en esta computadora y se sube solo despues.
   const lista = recordatoriosPOSGuardados();
   lista.unshift({ id: "rec-" + Date.now(), titulo, fecha, hora, prioridad, completado: false, creado: new Date().toISOString() });
   guardarRecordatoriosPOS(lista);
   cerrarRecordatorioPOS();
   alertaPOS("Guardado sin internet", "Quedó en esta computadora y se subirá al celular cuando haya internet.", "alerta");
  }
 };

 window.completarRecordatorioPOS = id => sobreRecordatorio(id, "hecho");
 window.limpiarTodasNotificacionesPOS = async function () {
  guardarNotificacionesDescartadasPOS([...notificacionesDescartadasPOS(), ...gruposAutomaticos().map(g => g.id)]);
 };

 // Arranque: carga y revisa cada rato (para el aviso en pantalla y para ver lo que se agrego desde el celular).
 setTimeout(cargarRecordatoriosNubePOS, 3500);
 setInterval(() => { if (!document.hidden) cargarRecordatoriosNubePOS(); }, INTERVALO_MS);
})();
