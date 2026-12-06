// "Cambios y devoluciones" (antes solo "Buscar ticket").
// Asistente de 4 pasos dentro de #pantallaBuscarTicket:
//   1 Ticket -> 2 Que regresa -> 3 Que se lleva -> 4 Cobrar/devolver -> listo.
// Cambia VARIOS productos juntos (POST /ventas/:id/cambio-lote). La diferencia de dinero entra
// o sale de la CAJA DE HOY; si la venta fue a credito se suma o resta a la deuda (con PIN de admin).
// Reusa GET /ventas/folio/:folio, GET /ventas/buscar y los productos ya cargados en memoria.

let ventaActualBuscarTicket = null;

const cd = {
 paso: 1,
 venta: null,
 devueltos: new Map(),
 nuevos: new Map(),
 metodo: "efectivo",
 recibido: "",
 revisado: false,
 pin: null,
 volver: null,
 enviando: false,
 error: "",
 resultado: null
};

const CD_PASOS = ["Ticket", "Qué regresa", "Qué se lleva", "Cobrar"];
const cdCacheBusqueda = new WeakMap();
let cdTemporizador = null;

function cdRaiz() { return document.getElementById("cdRaiz"); }
function cdEsc(valor) { return escaparPOS(valor == null ? "" : valor); }
function cdNum(valor) { return Math.round((Number(valor) || 0) * 1000) / 1000; }

// Existencia real: stock entero + fraccion (productos por kilo, metro, litro).
function cdExistencia(producto) {
 return (Number(producto?.stock) || 0) + (Number(producto?.stock_resto) || 0);
}

function cdDecimal(unidad) {
 return typeof esUnidadDecimal === "function" ? esUnidadDecimal(unidad) : /kg|kilo|metro|litro/i.test(String(unidad));
}

// Cuanto sube o baja cada toque de + y -: 1 pieza, o medio kilo / medio metro / medio litro.
function cdPasoUnidad(unidad) {
 return cdDecimal(unidad) ? 0.5 : 1;
}

function cdUnidadClave(clave) {
 const [tipo, idTxt] = clave.split(":");
 if (tipo === "d") return (cd.venta?.productos || []).find(item => Number(item?.id) === Number(idTxt))?.unidadVenta || "pieza";
 return cdProducto(idTxt)?.unidad_venta || "pieza";
}

function cdProducto(id) {
 return (typeof todosProductos !== "undefined" ? todosProductos : []).find(p => Number(p.id) === Number(id)) || null;
}

function cdFoto(producto, nombre) {
 if (producto && typeof miniaturaProducto === "function") return miniaturaProducto(producto, "cd-img");
 return `<span class="cd-inicial">${cdEsc(String(nombre || "?").trim().charAt(0).toUpperCase())}</span>`;
}

function cdIcono(nombre) {
 const t = {
  ticket: '<path d="M4 4h16v16l-3-2-3 2-3-2-3 2-4-2V4Z"/><path d="M8 9h8M8 13h5"/>',
  regresa: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  lleva: '<path d="M6 7h14l-1.5 9h-11L6 7Z"/><path d="M6 7 5 3H2"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>',
  efectivo: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v.01M18 14.5v.01"/>',
  tarjeta: '<rect x="2.5" y="5" width="19" height="14" rx="2.2"/><path d="M2.5 10h19M6.5 15h4"/>',
  transferencia: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  buscar: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  codigo: '<path d="M4 6v12M7.5 6v12M11 6v12M15 6v12M18 6v12M21 6v12" />',
  imprimir: '<path d="M7 8V4h10v4"/><rect x="5" y="8" width="14" height="8" rx="1.5"/><path d="M7 16h10v5H7z"/>',
  alerta: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v5M12 17.5v.01"/>',
  candado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  flecha: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  caja: '<path d="M3 9h18v11H3z"/><path d="M3 9l2-5h14l2 5M10 14h4"/>',
  escudo: '<path d="M12 3 5 6v5c0 4.5 3 8.4 7 10 4-1.6 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>'
 };
 return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${t[nombre] || ""}</svg>`;
}

// ---------- Entrada ----------

async function mostrarBuscarTicket() {
 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();

 const pantalla = document.getElementById("pantallaBuscarTicket");
 if (!pantalla) return;

 pantalla.style.display = "block";

 if (typeof actualizarTopbarContexto === "function") {
  actualizarTopbarContexto("Cambios y devoluciones", "Cambia o devuelve productos de un ticket", "buscar-ticket");
 }

 if (cd.conservar && cd.venta) {
  // Se fue a abrir la caja a medio cambio: se regresa justo donde iba.
  cd.conservar = false;
  cd.enviando = false;
 } else {
  cdReiniciar();
 }

 cdPintarBase();
 cdRender();
}

function cdReiniciar() {
 cd.conservar = false;
 cd.paso = 1;
 cd.venta = null;
 cd.devueltos = new Map();
 cd.nuevos = new Map();
 cd.metodo = "efectivo";
 cd.recibido = "";
 cd.revisado = false;
 cd.pin = null;
 cd.volver = null;
 cd.enviando = false;
 cd.error = "";
 cd.resultado = null;
 ventaActualBuscarTicket = null;
}

// Lo usa Creditos > Editar compra: ya tiene la venta y el PIN del administrador.
function abrirCambioProductoPOS(productoId, adminPinAutorizado = null, volver = null) {
 const venta = ventaActualBuscarTicket;
 if (!venta) return null;

 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
 const pantalla = document.getElementById("pantallaBuscarTicket");
 if (!pantalla) return null;
 pantalla.style.display = "block";

 if (typeof actualizarTopbarContexto === "function") {
  actualizarTopbarContexto("Cambios y devoluciones", "Cambia o devuelve productos de un ticket", "buscar-ticket");
 }

 cdReiniciar();
 cdPintarBase();
 cdCargarVenta(venta);
 cd.pin = adminPinAutorizado || null;
 cd.volver = volver;

 const linea = (venta.productos || []).find(item => Number(item?.id) === Number(productoId));
 if (linea && linea.admiteCambios !== false) cd.devueltos.set(Number(linea.id), Number(linea.cantidad) || 1);
 cd.paso = 3;
 cdRender();
 return null;
}

function cdCargarVenta(venta) {
 cd.venta = venta;
 ventaActualBuscarTicket = venta;
 cd.devueltos = new Map();
 cd.nuevos = new Map();
 cd.revisado = false;
 cd.error = "";
}

function cdPintarBase() {
 const pantalla = document.getElementById("pantallaBuscarTicket");
 pantalla.innerHTML = `
  <div class="cd" id="cdRaiz">
   <header class="cd-cabecera">
    <div class="cd-cabecera-icono">${cdIcono("regresa")}</div>
    <div>
     <h2>Cambios y devoluciones</h2>
     <p>Cambia o devuelve productos de un ticket en 4 pasos. El dinero entra o sale de la caja de hoy.</p>
    </div>
   </header>
   <ol class="cd-pasos" id="cdPasos"></ol>
   <div id="cdTicket"></div>
   <main class="cd-cuerpo" id="cdCuerpo"></main>
   <footer class="cd-pie" id="cdPie"></footer>
  </div>`;

 cdRaiz().addEventListener("click", cdAlClick);
 cdRaiz().addEventListener("input", cdAlInput);
 cdRaiz().addEventListener("keydown", cdAlTecla);
 cdRaiz().addEventListener("submit", evento => {
  evento.preventDefault();
  if (evento.target.id === "cdFormFolio") cdBuscarFolio();
 });
}

// ---------- Calculos ----------

function cdLineasDevueltas() {
 const productos = Array.isArray(cd.venta?.productos) ? cd.venta.productos : [];
 return [...cd.devueltos.entries()]
  .map(([id, cantidad]) => {
   const linea = productos.find(item => Number(item?.id) === Number(id));
   return linea ? { id, cantidad, nombre: linea.nombre, precio: Number(linea.precio) || 0, unidad: linea.unidadVenta || "pieza" } : null;
  })
  .filter(Boolean);
}

function cdLineasNuevas() {
 return [...cd.nuevos.entries()]
  .map(([id, cantidad]) => {
   const p = cdProducto(id);
   return p ? { id, cantidad, nombre: p.nombre, precio: Number(p.precio) || 0, stock: cdExistencia(p), unidad: p.unidad_venta || "pieza", producto: p } : null;
  })
  .filter(Boolean);
}

function cdTotales() {
 const dev = cdLineasDevueltas().reduce((s, l) => s + l.precio * l.cantidad, 0);
 const nue = cdLineasNuevas().reduce((s, l) => s + l.precio * l.cantidad, 0);
 const diferencia = Math.round((nue - dev) * 100) / 100;
 return { dev, nue, diferencia };
}

function cdEsCredito() {
 return Number(cd.venta?.pago_credito || 0) > 0 || String(cd.venta?.metodo_pago || "").toLowerCase() === "credito";
}

// ---------- Pintado ----------

function cdRender() {
 if (!cdRaiz()) return;
 cdPintarPasos();
 cdPintarTicket();

 const cuerpo = document.getElementById("cdCuerpo");

 if (cd.paso === 1) cuerpo.innerHTML = cdHtmlPaso1();
 else if (cd.paso === 2) cuerpo.innerHTML = cdHtmlPaso2();
 else if (cd.paso === 3) { cuerpo.innerHTML = cdHtmlPaso3(); cdPrepararBusqueda(); cdPintarResultados(); }
 else if (cd.paso === 4) cuerpo.innerHTML = cdHtmlPaso4();
 else cuerpo.innerHTML = cdHtmlListo();

 cdPintarPie();

 if (cd.paso === 1) { document.getElementById("cdFolio")?.focus(); cdCargarRecientes(); }
 if (cd.paso === 3) document.getElementById("cdBuscar")?.focus();
 cuerpo.scrollTop = 0;
}

function cdPintarPasos() {
 const lista = document.getElementById("cdPasos");
 if (cd.paso > 4) { lista.innerHTML = ""; lista.hidden = true; return; }
 lista.hidden = false;

 lista.innerHTML = CD_PASOS.map((nombre, i) => {
  const n = i + 1;
  const estado = n < cd.paso ? "hecho" : n === cd.paso ? "actual" : "pendiente";
  const puedeIr = n < cd.paso && !cd.enviando;
  return `<li class="cd-paso cd-paso-${estado}">
   <button type="button" ${puedeIr ? `data-ir="${n}"` : "disabled"}>
    <span class="cd-paso-num">${estado === "hecho" ? cdIcono("check") : n}</span>
    <span class="cd-paso-txt">${cdEsc(nombre)}</span>
   </button>
  </li>`;
 }).join("");
}

function cdPintarTicket() {
 const caja = document.getElementById("cdTicket");
 const v = cd.venta;
 if (!v || cd.paso === 1 || cd.paso > 4) { caja.innerHTML = ""; return; }

 const fecha = v.fecha ? new Date(v.fecha).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
 const metodo = cdEsCredito() ? "Crédito" : (v.metodo_pago || "");

 caja.innerHTML = `
  <div class="cd-ticket-chip">
   <span class="cd-ticket-icono">${cdIcono("ticket")}</span>
   <div><small>Ticket</small><b>${cdEsc(v.folio || "")}</b></div>
   <div><small>Fecha</small><b>${cdEsc(fecha)}</b></div>
   <div><small>Cliente</small><b>${cdEsc(v.cliente_nombre || "Público general")}</b></div>
   <div><small>Pagó con</small><b>${cdEsc(metodo)}</b></div>
   <div><small>Total</small><b>${dinero(v.total || 0)}</b></div>
  </div>`;
}

function cdHtmlPaso1() {
 return `
  <section class="cd-hoja cd-paso1">
   <div class="cd-hero">
    <div class="cd-hero-icono">${cdIcono("codigo")}</div>
    <h3>Escanea el ticket</h3>
    <p>Pasa el lector por el código de barras del ticket, o escribe el folio (ej. V-000123).</p>
    <form id="cdFormFolio" class="cd-form-folio">
     <input id="cdFolio" placeholder="Folio del ticket" autocomplete="off" autofocus>
     <button type="submit" class="cd-btn cd-btn-primario">Buscar ${cdIcono("flecha")}</button>
    </form>
    <p class="cd-error" id="cdErrorFolio" ${cd.error ? "" : "hidden"}>${cdEsc(cd.error)}</p>
   </div>
   <div class="cd-recientes">
    <h4>¿El cliente no trae el ticket? Elige su venta</h4>
    <div id="cdRecientes" class="cd-recientes-lista"><p class="cd-vacio">Cargando ventas recientes…</p></div>
   </div>
  </section>`;
}

function cdHtmlPaso2() {
 const productos = Array.isArray(cd.venta?.productos) ? cd.venta.productos : [];
 const cambios = [
  ...(Array.isArray(cd.venta?.cambiosLote) ? cd.venta.cambiosLote : []),
  ...(Array.isArray(cd.venta?.cambios) ? cd.venta.cambios : [])
 ];

 const tarjetas = productos.map(linea => {
  const id = Number(linea.id);
  const max = Number(linea.cantidad) || 0;
  const elegido = cd.devueltos.has(id);
  const cantidad = cd.devueltos.get(id) || 0;
  const bloqueado = linea.admiteCambios === false || !id;
  const producto = cdProducto(id);

  return `
   <article class="cd-carta ${elegido ? "cd-carta-elegida" : ""} ${bloqueado ? "cd-carta-bloqueada" : ""}" ${bloqueado ? "" : `data-alternar="${id}"`}>
    <div class="cd-carta-foto">${cdFoto(producto, linea.nombre)}${elegido ? `<span class="cd-palomita">${cdIcono("check")}</span>` : ""}</div>
    <div class="cd-carta-info">
     <b>${cdEsc(linea.nombre || "Producto")}</b>
     <small>${cdEsc(formatearCantidad(max, linea.unidadVenta || "pieza"))} × ${dinero(linea.precio || 0)} = ${dinero((Number(linea.precio) || 0) * max)}</small>
     <span class="cd-garantia ${linea.tieneGarantia ? "cd-garantia-si" : ""}">${bloqueado ? "No admite cambios" : linea.tieneGarantia ? `${cdIcono("escudo")} Con garantía${linea.garantiaDetalle ? " · " + cdEsc(linea.garantiaDetalle) : ""}` : "Sin garantía"}</span>
    </div>
    ${elegido ? `
     <div class="cd-cantidad" data-no-alternar>
      <span>Regresa</span>
      <div class="cd-stepper">
       <button type="button" data-menos="d:${id}" aria-label="Menos">${cdIcono("menos")}</button>
       <input type="number" inputmode="decimal" min="0" max="${max}" step="any" value="${cdNum(cantidad)}" data-cant="d:${id}">
       ${cdDecimal(linea.unidadVenta) ? `<i class="cd-stepper-unidad">${cdEsc(linea.unidadVenta)}</i>` : ""}
       <button type="button" data-mas="d:${id}" aria-label="Más">${cdIcono("mas")}</button>
      </div>
      <small>de ${cdNum(max)}</small>
     </div>` : (bloqueado ? "" : `<span class="cd-carta-pista">Toca para devolver</span>`)}
   </article>`;
 }).join("");

 const historial = cambios.length ? `
  <div class="cd-historial">
   <h4>Ya se hicieron cambios en este ticket</h4>
   ${cambios.map(c => {
    const cuando = new Date(c.created_at).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    if (Array.isArray(c.devueltos)) {
     const dev = c.devueltos.map(x => `${cdNum(x.cantidad)} ${cdEsc(x.nombre)}`).join(", ");
     const nue = (c.nuevos || []).map(x => `${cdNum(x.cantidad)} ${cdEsc(x.nombre)}`).join(", ");
     return `<p>${cuando} · Regresó <b>${dev}</b>${nue ? ` y se llevó <b>${nue}</b>` : " (sin reemplazo)"}</p>`;
    }
    return `<p>${cuando} · ${c.producto_nuevo_nombre ? `Cambió <b>${cdEsc(c.producto_devuelto_nombre)}</b> por <b>${cdEsc(c.producto_nuevo_nombre)}</b>` : `Quitó <b>${cdEsc(c.producto_devuelto_nombre)}</b>`}</p>`;
   }).join("")}
  </div>` : "";

 return `
  <section class="cd-hoja">
   <div class="cd-titulo-paso">
    <span class="cd-titulo-icono">${cdIcono("regresa")}</span>
    <div><h3>¿Qué producto regresa el cliente?</h3><p>Toca los productos que devuelve. Puedes elegir varios y cambiar la cantidad.</p></div>
   </div>
   ${cd.venta?.estado === "cancelada" ? `<p class="cd-aviso cd-aviso-rojo">${cdIcono("alerta")} Este ticket está cancelado, ya no se puede cambiar.</p>` : ""}
   <div class="cd-cartas">${tarjetas || `<p class="cd-vacio">Esta venta no tiene productos registrados.</p>`}</div>
   ${historial}
  </section>`;
}

function cdHtmlPaso3() {
 return `
  <section class="cd-hoja cd-dos-col">
   <div class="cd-col-buscar">
    <div class="cd-titulo-paso">
     <span class="cd-titulo-icono">${cdIcono("lleva")}</span>
     <div><h3>¿Qué se lleva a cambio?</h3><p>Busca por nombre o escanea el código. Si no se lleva nada, solo devuelve.</p></div>
    </div>
    <label class="cd-buscador">
     ${cdIcono("buscar")}
     <input id="cdBuscar" type="search" placeholder="Nombre, marca o código de barras" autocomplete="off">
     <button type="button" class="er-boton cd-celular" onclick="abrirEscanerRemotoPOS && abrirEscanerRemotoPOS()" title="Escanear con el celular" aria-label="Escanear con el celular"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg></button>
    </label>
    <div id="cdResultados" class="cd-grid"></div>
   </div>
   <aside class="cd-col-carrito" id="cdCarrito"></aside>
  </section>`;
}

function cdHtmlCarrito() {
 const lineas = cdLineasNuevas();
 const t = cdTotales();

 const cuerpo = lineas.length ? lineas.map(l => `
  <div class="cd-linea">
   <div class="cd-linea-foto">${cdFoto(l.producto, l.nombre)}</div>
   <div class="cd-linea-info"><b>${cdEsc(l.nombre)}</b><small>${dinero(l.precio)}${cdDecimal(l.unidad) ? " por " + cdEsc(l.unidad) : " c/u"} · ${dinero(l.precio * l.cantidad)}</small></div>
   <div class="cd-stepper cd-stepper-chico">
    <button type="button" data-menos="n:${l.id}" aria-label="Menos">${cdIcono("menos")}</button>
    <input type="number" inputmode="decimal" min="0" max="${l.stock}" step="any" value="${cdNum(l.cantidad)}" data-cant="n:${l.id}">
    ${cdDecimal(l.unidad) ? `<i class="cd-stepper-unidad">${cdEsc(l.unidad)}</i>` : ""}
    <button type="button" data-mas="n:${l.id}" aria-label="Más">${cdIcono("mas")}</button>
   </div>
   <button type="button" class="cd-quitar" data-quitar="${l.id}" aria-label="Quitar">${cdIcono("x")}</button>
  </div>`).join("") : `<div class="cd-carrito-vacio">${cdIcono("lleva")}<p>Aún no eliges nada.</p><small>Si el cliente no se lleva otra cosa, pasa al siguiente paso.</small></div>`;

 return `
  <div class="cd-panel-carrito">
   <h4>El cliente se lleva</h4>
   <div class="cd-carrito-lista">${cuerpo}</div>
   <div class="cd-mini-resumen">
    <div><span>Regresa</span><b>− ${dinero(t.dev)}</b></div>
    <div><span>Se lleva</span><b>+ ${dinero(t.nue)}</b></div>
   </div>
  </div>`;
}

function cdHtmlPaso4() {
 const t = cdTotales();
 const dev = cdLineasDevueltas();
 const nue = cdLineasNuevas();
 const credito = cdEsCredito();
 const abs = Math.abs(t.diferencia);

 let banner;
 if (t.diferencia > 0) banner = `<div class="cd-banner cd-banner-cobrar"><small>${credito ? "Se suma a la deuda del cliente" : "El cliente paga"}</small><strong>${dinero(abs)}</strong></div>`;
 else if (t.diferencia < 0) banner = `<div class="cd-banner cd-banner-devolver"><small>${credito ? "Se resta de la deuda del cliente" : "Le regresas al cliente"}</small><strong>${dinero(abs)}</strong></div>`;
 else banner = `<div class="cd-banner cd-banner-igual"><small>Sin diferencia de precio</small><strong>$0.00</strong></div>`;

 const metodos = [
  ["efectivo", "Efectivo"],
  ["tarjeta", "Tarjeta"],
  ["transferencia", "Transferencia"]
 ];

 const recibe = (!credito && t.diferencia > 0 && cd.metodo === "efectivo") ? `
  <label class="cd-recibe">
   <span>¿Con cuánto paga?</span>
   <input id="cdRecibido" type="number" inputmode="decimal" min="0" step="any" placeholder="${abs.toFixed(2)}" value="${cdEsc(cd.recibido)}">
   <b id="cdCambioTxt">${cd.recibido !== "" && Number(cd.recibido) >= abs ? "Cambio: " + dinero(Number(cd.recibido) - abs) : ""}</b>
  </label>` : "";

 const bloqueMetodo = (credito || t.diferencia === 0) ? "" : `
  <div class="cd-metodos-caja">
   <h4>${t.diferencia > 0 ? "¿Cómo paga la diferencia?" : "¿Cómo se le devuelve el dinero?"}</h4>
   <div class="cd-metodos">
    ${metodos.map(([clave, texto]) => `
     <button type="button" class="cd-metodo ${cd.metodo === clave ? "cd-metodo-activo" : ""}" data-metodo="${clave}">
      ${cdIcono(clave)}<span>${texto}</span>
     </button>`).join("")}
   </div>
   ${recibe}
   <p class="cd-nota">${cdIcono("caja")}<span>Este movimiento queda en la <b>caja de hoy</b>.</span></p>
  </div>`;

 const errorFinal = cd.error ? `
  <div class="cd-error cd-error-final" id="cdErrorFinal">
   ${cdIcono("alerta")}
   <div>${cdEsc(cd.error)}${/caja/i.test(cd.error) ? ` <button type="button" class="cd-btn cd-btn-chico" data-acc="caja">Ir a Caja</button>` : ""}</div>
  </div>` : "";

 const avisoCredito = credito ? `
  <div class="cd-aviso cd-aviso-azul">
   ${cdIcono("candado")}
   <div><b>Compra a crédito</b><br>La diferencia se aplica a la cuenta del cliente. ${cd.pin ? "Ya validaste el PIN de administrador." : "Se pedirá el PIN de un administrador al confirmar."}</div>
  </div>` : "";

 return `
  <section class="cd-hoja">
   <div class="cd-titulo-paso">
    <span class="cd-titulo-icono">${cdIcono("check")}</span>
    <div><h3>Revisa y confirma</h3><p>Así queda el cambio. Todavía no se guarda nada.</p></div>
   </div>
   <div class="cd-balance">
    <div class="cd-balance-col cd-balance-dev">
     <h4>Regresa</h4>
     ${dev.map(l => `<p><span>${cdEsc(formatearCantidad(l.cantidad, l.unidad))} × ${cdEsc(l.nombre)}</span><b>${dinero(l.precio * l.cantidad)}</b></p>`).join("")}
     <div class="cd-balance-total"><span>Subtotal</span><b>${dinero(t.dev)}</b></div>
    </div>
    <div class="cd-balance-flecha">${cdIcono("flecha")}</div>
    <div class="cd-balance-col cd-balance-nue">
     <h4>Se lleva</h4>
     ${nue.length ? nue.map(l => `<p><span>${cdEsc(formatearCantidad(l.cantidad, l.unidad))} × ${cdEsc(l.nombre)}</span><b>${dinero(l.precio * l.cantidad)}</b></p>`).join("") : `<p class="cd-vacio">Nada, solo devolución</p>`}
     <div class="cd-balance-total"><span>Subtotal</span><b>${dinero(t.nue)}</b></div>
    </div>
   </div>
   ${banner}
   ${errorFinal}
   ${avisoCredito}
   ${bloqueMetodo}
   <label class="cd-revision">
    <input type="checkbox" id="cdRevisado" ${cd.revisado ? "checked" : ""}>
    <span>Revisé lo que regresa y está en condiciones de volver a venderse.</span>
   </label>
  </section>`;
}

function cdHtmlListo() {
 const r = cd.resultado || {};
 const abs = Math.abs(Number(r.diferencia) || 0);
 let linea;

 if (!abs) linea = "No hubo diferencia de precio.";
 else if (r.aCredito) linea = r.diferencia > 0 ? `Se sumaron ${dinero(abs)} a la deuda del cliente.` : `Se restaron ${dinero(abs)} de la deuda del cliente.`;
 else if (r.diferencia > 0) linea = `Cobra ${dinero(abs)} en ${cdEsc(r.metodo)}. Ya quedó en la caja de hoy.`;
 else linea = `Regresa ${dinero(abs)} en ${cdEsc(r.metodo)}. Ya quedó registrado en la caja de hoy.`;

 return `
  <section class="cd-hoja cd-listo">
   <div class="cd-listo-check">${cdIcono("check")}</div>
   <h3>¡Cambio listo!</h3>
   <p class="cd-listo-folio">Ticket ${cdEsc(r.folio || "")}</p>
   <div class="cd-banner ${r.diferencia > 0 ? "cd-banner-cobrar" : r.diferencia < 0 ? "cd-banner-devolver" : "cd-banner-igual"}">
    <small>${r.diferencia > 0 ? "Cobrar" : r.diferencia < 0 ? "Devolver" : "Diferencia"}</small>
    <strong>${dinero(abs)}</strong>
   </div>
   <p class="cd-listo-texto">${linea}</p>
   <div class="cd-listo-acciones">
    <button type="button" class="cd-btn cd-btn-primario" data-acc="comprobante">${cdIcono("imprimir")} Imprimir comprobante</button>
    <button type="button" class="cd-btn" data-acc="ticket">${cdIcono("ticket")} Imprimir ticket actualizado</button>
    <button type="button" class="cd-btn" data-acc="otro">${cdIcono("regresa")} Hacer otro cambio</button>
    ${cd.volver ? `<button type="button" class="cd-btn" data-acc="volver">${cdIcono("flecha")} Volver a la cuenta del cliente</button>` : ""}
   </div>
  </section>`;
}

function cdPintarPie() {
 const pie = document.getElementById("cdPie");
 if (cd.paso === 1 || cd.paso > 4) { pie.innerHTML = ""; pie.hidden = true; return; }
 pie.hidden = false;

 const t = cdTotales();
 const nDev = cd.devueltos.size;
 const nNue = cd.nuevos.size;

 let resumen = "";
 let siguiente = "";
 let habilitado = true;

 if (cd.paso === 2) {
  resumen = nDev ? `<b>${nDev}</b> producto${nDev === 1 ? "" : "s"} regresa${nDev === 1 ? "" : "n"} · ${dinero(t.dev)}` : "Elige al menos un producto";
  siguiente = `Siguiente ${cdIcono("flecha")}`;
  habilitado = nDev > 0 && cd.venta?.estado !== "cancelada";
 } else if (cd.paso === 3) {
  resumen = nNue ? `Se lleva <b>${nNue}</b> producto${nNue === 1 ? "" : "s"} · ${dinero(t.nue)}` : "Todavía no eliges nada. Puedes seguir solo con la devolución.";
  siguiente = nNue ? `Siguiente ${cdIcono("flecha")}` : `Solo devolver, sin reemplazo ${cdIcono("flecha")}`;
 } else {
  resumen = t.diferencia > 0 ? `Cobrar <b>${dinero(t.diferencia)}</b>` : t.diferencia < 0 ? `Devolver <b>${dinero(-t.diferencia)}</b>` : "Sin diferencia";
  siguiente = cd.enviando ? "Guardando…" : `${cdIcono("check")} Confirmar cambio`;
  habilitado = cd.revisado && !cd.enviando;
 }

 pie.innerHTML = `
  <button type="button" class="cd-btn" data-acc="atras" ${cd.enviando ? "disabled" : ""}>Atrás</button>
  <div class="cd-pie-resumen">${resumen}</div>
  <button type="button" class="cd-btn cd-btn-primario cd-btn-grande" data-acc="${cd.paso === 4 ? "confirmar" : "siguiente"}" ${habilitado ? "" : "disabled"}>${siguiente}</button>`;
}

// ---------- Paso 1: ticket ----------

function cdNormalizarFolio(texto) {
 return normalizarFolioBuscado(texto);
}

// Algunos lectores USB mandan mal el guion del folio (ej. "V°000052"): se reconstruye con los digitos.
function normalizarFolioBuscado(texto) {
 const limpio = String(texto || "").trim();
 const digitos = limpio.match(/\d+/);
 if (digitos) return "V-" + digitos[0].padStart(6, "0");
 return limpio;
}

async function cdBuscarFolio() {
 const input = document.getElementById("cdFolio");
 const folio = cdNormalizarFolio(input?.value);
 if (!folio) return;

 const error = document.getElementById("cdErrorFolio");
 error.hidden = true;

 try {
  const respuesta = await fetch(`/ventas/folio/${encodeURIComponent(folio)}`);
  const datos = await respuesta.json().catch(() => ({}));

  if (!respuesta.ok || !datos.ok || !datos.venta) {
   error.textContent = "No se encontró ningún ticket con ese folio.";
   error.hidden = false;
   input.select();
   return;
  }

  cdAbrirVenta(datos.venta);
 } catch (e) {
  error.textContent = "No se pudo buscar el ticket. Revisa la conexión e intenta de nuevo.";
  error.hidden = false;
 }
}

function cdAbrirVenta(venta) {
 cdCargarVenta(venta);
 cd.paso = 2;
 cdRender();
}

async function cdCargarRecientes() {
 const caja = document.getElementById("cdRecientes");
 if (!caja) return;

 try {
  const respuesta = await fetch("/ventas/buscar?limite=8");
  const datos = await respuesta.json().catch(() => ({}));
  const ventas = (datos.ventas || []).filter(v => v.estado !== "cancelada");

  if (!document.getElementById("cdRecientes")) return;

  if (!ventas.length) {
   caja.innerHTML = `<p class="cd-vacio">Todavía no hay ventas recientes.</p>`;
   return;
  }

  caja.innerHTML = ventas.map(v => {
   const hora = v.fecha ? new Date(v.fecha).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
   return `<button type="button" class="cd-reciente" data-venta="${cdEsc(v.folio)}">
    <b>${cdEsc(v.folio)}</b><span>${cdEsc(hora)}</span><span>${cdEsc(v.cliente_nombre || "Público general")}</span><strong>${dinero(v.total || 0)}</strong>
   </button>`;
  }).join("");
 } catch (e) {
  if (caja) caja.innerHTML = `<p class="cd-vacio">No se pudieron cargar las ventas recientes.</p>`;
 }
}

// ---------- Paso 3: buscador ----------

function cdCamposBuscables(producto) {
 let campos = cdCacheBusqueda.get(producto);
 if (!campos) {
  campos = camposBuscablesProducto(producto);
  cdCacheBusqueda.set(producto, campos);
 }
 return campos;
}

// Calienta el cache de busqueda en tandas para que la primera letra no congele la pantalla.
function cdPrepararBusqueda() {
 const lista = typeof todosProductos !== "undefined" ? todosProductos : [];
 let i = 0;

 const tanda = () => {
  const fin = Math.min(i + 1500, lista.length);
  for (; i < fin; i++) cdCamposBuscables(lista[i]);
  if (i < lista.length && cd.paso === 3) setTimeout(tanda, 0);
 };

 setTimeout(tanda, 0);
}

function cdBuscarProductos(texto) {
 const palabras = palabrasDeBusqueda(texto);
 if (!palabras.length) return [];

 const lista = typeof todosProductos !== "undefined" ? todosProductos : [];
 const devueltos = new Set(cd.devueltos.keys());
 const salida = [];

 for (const producto of lista) {
  if (producto.activo === false || devueltos.has(Number(producto.id))) continue;
  const campos = cdCamposBuscables(producto);
  if (palabras.every(p => palabraCoincide(p, campos))) {
   salida.push(producto);
   if (salida.length >= 120) break;
  }
 }

 return salida
  .sort((a, b) => puntajeBusquedaProducto(b, texto) - puntajeBusquedaProducto(a, texto) || String(a.nombre).localeCompare(String(b.nombre), "es"))
  .slice(0, 24);
}

function cdPintarResultados() {
 const caja = document.getElementById("cdResultados");
 const carrito = document.getElementById("cdCarrito");
 if (carrito) carrito.innerHTML = cdHtmlCarrito();
 if (!caja) return;

 const texto = document.getElementById("cdBuscar")?.value || "";

 if (!texto.trim()) {
  caja.innerHTML = `<div class="cd-grid-vacio">${cdIcono("buscar")}<p>Escribe lo que busca el cliente</p><small>También puedes escanear el código de barras del producto.</small></div>`;
  return;
 }

 const encontrados = cdBuscarProductos(texto);

 if (!encontrados.length) {
  caja.innerHTML = `<div class="cd-grid-vacio">${cdIcono("alerta")}<p>No encontré "${cdEsc(texto)}"</p><small>Prueba con otra palabra o con el código de barras.</small></div>`;
  return;
 }

 caja.innerHTML = encontrados.map(p => {
  const stock = cdExistencia(p);
  const agotado = stock <= 0.0005;
  const enCarrito = cd.nuevos.has(Number(p.id));
  return `<button type="button" class="cd-producto ${agotado ? "cd-producto-agotado" : ""} ${enCarrito ? "cd-producto-en" : ""}" ${agotado ? "disabled" : `data-agregar="${p.id}"`}>
   <span class="cd-producto-foto">${cdFoto(p, p.nombre)}${enCarrito ? `<i>${cdIcono("check")}</i>` : ""}</span>
   <b>${cdEsc(p.nombre)}</b>
   <span class="cd-producto-pie"><strong>${dinero(p.precio || 0)}${cdDecimal(p.unidad_venta) ? `<em>/${cdEsc(p.unidad_venta)}</em>` : ""}</strong><small class="${stock > 0 && stock <= (Number(p.stock_minimo) || 0) ? "cd-poco" : ""}">${agotado ? "Agotado" : `${cdEsc(formatearCantidad(stock, p.unidad_venta || "pieza"))} disp.`}</small></span>
  </button>`;
 }).join("");
}

function cdAgregar(id, cantidad = 1) {
 const producto = cdProducto(id);
 if (!producto) return;
 const stock = cdExistencia(producto);
 const actual = cd.nuevos.get(Number(id)) || 0;
 const nueva = Math.min(actual + (actual ? cdPasoUnidad(producto.unidad_venta) : cantidad), stock);
 if (nueva <= 0) return;
 cd.nuevos.set(Number(id), cdNum(nueva));
 cdPintarResultados();
 cdPintarPie();
}

// ---------- Eventos ----------

function cdAjustarCantidad(clave, delta, valorDirecto = null) {
 const [tipo, idTxt] = clave.split(":");
 const id = Number(idTxt);

 if (tipo === "d") {
  const linea = (cd.venta?.productos || []).find(item => Number(item?.id) === id);
  const max = Number(linea?.cantidad) || 0;
  let cantidad = valorDirecto !== null ? Number(valorDirecto) : (cd.devueltos.get(id) || 0) + delta;
  if (!(cantidad > 0)) { cd.devueltos.delete(id); }
  else cd.devueltos.set(id, cdNum(Math.min(cantidad, max)));
  return "d";
 }

 const producto = cdProducto(id);
 const stock = cdExistencia(producto);
 let cantidad = valorDirecto !== null ? Number(valorDirecto) : (cd.nuevos.get(id) || 0) + delta;
 if (!(cantidad > 0)) cd.nuevos.delete(id);
 else cd.nuevos.set(id, cdNum(Math.min(cantidad, stock)));
 return "n";
}

function cdAlClick(evento) {
 const objetivo = evento.target.closest("button, [data-alternar], [data-ir], [data-venta]");
 if (!objetivo && !evento.target.closest("[data-alternar]")) return;

 const d = (objetivo || evento.target.closest("[data-alternar]")).dataset;

 if (d.menos || d.mas) {
  const clave = d.menos || d.mas;
  const paso = cdPasoUnidad(cdUnidadClave(clave));
  const tipo = cdAjustarCantidad(clave, d.menos ? -paso : paso);
  if (tipo === "d") cdRender(); else { cdPintarResultados(); cdPintarPie(); }
  evento.stopPropagation();
  return;
 }

 if (d.quitar) {
  cd.nuevos.delete(Number(d.quitar));
  cdPintarResultados();
  cdPintarPie();
  return;
 }

 if (d.agregar) { cdAgregar(Number(d.agregar)); return; }

 if (d.venta) {
  document.getElementById("cdFolio").value = d.venta;
  cdBuscarFolio();
  return;
 }

 if (d.metodo) {
  cd.metodo = d.metodo;
  cd.recibido = "";
  cdRender();
  return;
 }

 if (d.ir) { cd.paso = Number(d.ir); cd.error = ""; cdRender(); return; }

 if (d.alternar !== undefined && !evento.target.closest("[data-no-alternar]")) {
  const id = Number(d.alternar);
  if (cd.devueltos.has(id)) cd.devueltos.delete(id);
  else {
   const linea = (cd.venta?.productos || []).find(item => Number(item?.id) === id);
   cd.devueltos.set(id, Number(linea?.cantidad) || 1);
  }
  cdRender();
  return;
 }

 if (d.acc) cdAccion(d.acc);
}

function cdAlInput(evento) {
 const el = evento.target;

 if (el.id === "cdBuscar") {
  clearTimeout(cdTemporizador);
  cdTemporizador = setTimeout(cdPintarResultados, 140);
  return;
 }

 if (el.dataset.cant) {
  // Se aplica al salir del campo (change) para no pelear con lo que se esta tecleando.
  return;
 }

 if (el.id === "cdRecibido") {
  cd.recibido = el.value;
  const abs = Math.abs(cdTotales().diferencia);
  const txt = document.getElementById("cdCambioTxt");
  if (txt) txt.textContent = el.value !== "" && Number(el.value) >= abs ? "Cambio: " + dinero(Number(el.value) - abs) : "";
  return;
 }

 if (el.id === "cdRevisado") {
  cd.revisado = el.checked;
  cdPintarPie();
 }
}

function cdAgregarPorTexto(texto) {
 texto = String(texto || '').trim();
 if (!texto) return false;
 const codigo = typeof normalizarCodigo === 'function' ? normalizarCodigo(texto) : texto;
 const exacto = typeof buscarProductoPorCodigo === 'function' ? buscarProductoPorCodigo(codigo) : null;
 const candidato = exacto && !cd.devueltos.has(Number(exacto.id)) ? exacto : (() => {
  const r = cdBuscarProductos(texto);
  return r.length === 1 ? r[0] : null;
 })();
 if (!candidato) return false;
 cdAgregar(Number(candidato.id));
 const campo = document.getElementById('cdBuscar');
 if (campo) campo.value = '';
 cdPintarResultados();
 return true;
}

// Lo llama el escaner del celular (escaner-remoto.js) cuando esta abierto el paso de lo que se lleva.
window.cdRecibirCodigo = function (codigo) {
 const campo = document.getElementById('cdBuscar');
 if (!campo || !campo.getClientRects().length) return false;
 if (cdAgregarPorTexto(codigo)) return true;
 campo.value = codigo;
 campo.dispatchEvent(new Event('input', { bubbles: true }));
 return true;
};

function cdAlTecla(evento) {
 if (evento.key === 'Enter' && evento.target.id === 'cdBuscar') {
  evento.preventDefault();
  cdAgregarPorTexto(evento.target.value);
  return;
 }

 if (evento.key === "Enter" && evento.target.dataset.cant) {
  evento.target.blur();
 }
}

document.addEventListener("change", evento => {
 const el = evento.target;
 if (!cdRaiz() || !cdRaiz().contains(el) || !el.dataset.cant) return;
 const tipo = cdAjustarCantidad(el.dataset.cant, 0, el.value);
 if (tipo === "d") cdRender(); else { cdPintarResultados(); cdPintarPie(); }
});

async function cdAccion(accion) {
 if (accion === "atras") {
  cd.error = "";
  if (cd.paso === 2) { cd.paso = 1; cd.venta = null; ventaActualBuscarTicket = null; }
  else cd.paso -= 1;
  cdRender();
  return;
 }

 if (accion === "siguiente") {
  if (cd.paso === 2 && !cd.devueltos.size) return;
  cd.paso += 1;
  cdRender();
  return;
 }

 if (accion === "confirmar") { await cdConfirmar(); return; }

 if (accion === "caja") {
  cd.conservar = true;
  if (typeof mostrarCajaPOS === "function") mostrarCajaPOS();
  return;
 }

 if (accion === "otro") {
  cdReiniciar();
  cdRender();
  return;
 }

 if (accion === "volver") { const v = cd.volver; if (typeof v === "function") v(); return; }
 if (accion === "ticket") { if (cd.resultado?.ventaId) reimprimirTicketVentaPOS(cd.resultado.ventaId); return; }
 if (accion === "comprobante") { cdImprimirComprobante(); }
}

// ---------- Guardar ----------

async function cdConfirmar() {
 if (cd.enviando) return;
 const t = cdTotales();
 const credito = cdEsCredito();

 let pin = cd.pin;

 if (credito && !pin) {
  pin = typeof pedirPasswordPOS === "function"
   ? await pedirPasswordPOS("Ingresa el PIN de un administrador para editar esta compra a crédito.", "Compra a crédito")
   : null;
  if (pin === null || pin === undefined) return;
 }

 cd.enviando = true;
 cd.error = "";
 cdPintarPie();

 const metodo = t.diferencia === 0 || credito ? "efectivo" : cd.metodo;

 try {
  const respuesta = await fetch(`/ventas/${cd.venta.id}/cambio-lote`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({
    devueltos: cdLineasDevueltas().map(l => ({ productoId: l.id, cantidad: l.cantidad })),
    nuevos: cdLineasNuevas().map(l => ({ productoId: l.id, cantidad: l.cantidad })),
    metodoPago: metodo,
    usuarioNombre: (typeof usuarioActual !== "undefined" && usuarioActual?.nombre) || "",
    adminPin: pin || ""
   })
  });

  const datos = await respuesta.json().catch(() => ({}));

  if (!respuesta.ok || !datos.ok) {
   cd.error = datos.error || "No se pudo hacer el cambio.";
   if (credito && /PIN/i.test(cd.error)) cd.pin = null;
   cd.enviando = false;
   cdRender();
   return;
  }

  cd.resultado = {
   ...datos,
   ventaId: cd.venta.id,
   metodo,
   devueltos: cdLineasDevueltas(),
   nuevos: cdLineasNuevas().map(l => ({ id: l.id, cantidad: l.cantidad, nombre: l.nombre, precio: l.precio }))
  };
  cd.enviando = false;
  cd.paso = 5;
  cdRender();

  if (typeof cargarProductos === "function") Promise.resolve(cargarProductos()).catch(() => {});
 } catch (error) {
  cd.error = "No se pudo conectar. Revisa tu internet e intenta de nuevo.";
  cd.enviando = false;
  cdRender();
 }
}

function cdImprimirComprobante() {
 const r = cd.resultado;
 if (!r) return;

 const config = (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};
 const fecha = new Date().toLocaleString("es-MX");
 const fila = l => `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${cdNum(l.cantidad)} x ${cdEsc(l.nombre)}</span><span>${dinero(l.precio * l.cantidad)}</span></div>`;
 const abs = Math.abs(Number(r.diferencia) || 0);
 const texto = !abs ? "SIN DIFERENCIA"
  : r.aCredito ? (r.diferencia > 0 ? "SE SUMA A LA CUENTA" : "SE RESTA DE LA CUENTA")
  : r.diferencia > 0 ? `COBRADO (${String(r.metodo).toUpperCase()})` : `DEVUELTO (${String(r.metodo).toUpperCase()})`;

 const html = `
  <div style="text-align:center;margin-bottom:6px;">
   <div style="font-size:16px;font-weight:bold;text-transform:uppercase;">${cdEsc(config.ticketNombre || config.nombre || "")}</div>
   <div style="display:inline-block;background:#000;color:#fff;padding:2px 10px;border-radius:4px;font-size:11px;font-weight:bold;letter-spacing:1px;margin-top:4px;">COMPROBANTE DE CAMBIO</div>
  </div>
  <div>Ticket: ${cdEsc(r.folio || "")}</div>
  <div>Fecha: ${cdEsc(fecha)}</div>
  <div>Atendió: ${cdEsc((typeof usuarioActual !== "undefined" && usuarioActual?.nombre) || "")}</div>
  <hr style="border:0;border-top:1px dashed #000;margin:6px 0;">
  <div style="font-weight:bold;">REGRESA</div>
  ${r.devueltos.map(fila).join("")}
  <hr style="border:0;border-top:1px dashed #000;margin:6px 0;">
  <div style="font-weight:bold;">SE LLEVA</div>
  ${r.nuevos.length ? r.nuevos.map(fila).join("") : "<div>Nada (solo devolución)</div>"}
  <hr style="border:0;border-top:1px dashed #000;margin:6px 0;">
  <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:bold;"><span>${texto}</span><span>${dinero(abs)}</span></div>
  <div style="text-align:center;margin-top:10px;">Gracias por su preferencia</div>`;

 imprimirTicketPOS(html, { ...config, abrirCajonDespuesTicket: false }, { abrirCajon: false, manual: true });
}
