async function cargarHistorial() {

 const respuesta =
 await fetch(
 "/historial"
 );

 const historial =
 await respuesta.json();

 asegurarPanelVentasDashboard();
 actualizarPulsoVentasDashboard(historial);
 actualizarMetricasPOSReales(historial);

 const contenedor =
 document.getElementById(
 "historial"
 );

 const ultimas =
 document.getElementById(
 "ultimasVentas"
 );

 const conteo =
 document.getElementById(
 "conteoVentas"
 );

 if (conteo) {

 conteo.textContent =
 historial.length;
 }

 if (contenedor) {
 contenedor.innerHTML = historial.length
 ? historial.slice(0, 18).map(venta => renderVentaHistorialPOS(venta)).join("")
 : `<div class="historial-vacio-pos">Todavia no hay ventas registradas.</div>`;
 }

 if (ultimas) {

 ultimas.innerHTML = "";
 }

 if (ultimas) {
 ultimas.innerHTML =
 historial.slice(0, 6).map(venta => {
 const total =
 Number(venta.total || 0);

 return `
 <div class="venta-dashboard-item">
 <div>
 <strong>${venta.folio || "Venta"} · ${dinero(total)} ${venta.requiere_factura ? '<span class="venta-badge-pendiente-factura">Pendiente de facturar</span>' : ""}</strong>
 <span>${formatearFechaVenta(venta.fecha)}</span>
 </div>
 <b>Ingreso</b>
 </div>
 `;
 }).join("");
 }
}

function fechaVenta(valor) {
 const fecha =
 new Date(valor);

 return Number.isNaN(fecha.getTime())
 ? new Date()
 : fecha;
}

function mismaFecha(a, b) {
 return a.getFullYear() === b.getFullYear() &&
 a.getMonth() === b.getMonth() &&
 a.getDate() === b.getDate();
}

function formatearFechaVenta(valor) {
 const fecha =
 fechaVenta(valor);

 return fecha.toLocaleString("es-MX", {
 day: "2-digit",
 month: "short",
 hour: "2-digit",
 minute: "2-digit"
 });
}

function ventasDeFecha(historial, fechaObjetivo) {
 return historial.filter(venta =>
 venta.estado !== "cancelada" &&
 mismaFecha(
 fechaVenta(venta.fecha),
 fechaObjetivo
 )
 );
}

function actualizarPulsoVentasDashboard(historial) {
 const hoy =
 new Date();

 const ayer =
 new Date();

 ayer.setDate(hoy.getDate() - 1);

 const ventasHoy =
 ventasDeFecha(historial, hoy);

 const ventasAyer =
 ventasDeFecha(historial, ayer);

 const totalHoy =
 ventasHoy.reduce(
 (suma, venta) => suma + Number(venta.total || 0),
 0
 );

 const totalAyer =
 ventasAyer.reduce(
 (suma, venta) => suma + Number(venta.total || 0),
 0
 );

 const ticketPromedio =
 ventasHoy.length
 ? totalHoy / ventasHoy.length
 : 0;

 const ventaAlta =
 ventasHoy.reduce(
 (mayor, venta) => Math.max(mayor, Number(venta.total || 0)),
 0
 );

 document.getElementById("ventasHoyMonto").textContent =
 dinero(totalHoy);

 document.getElementById("ventasHoyConteo").textContent =
 ventasHoy.length;

 document.getElementById("ticketPromedioHoy").textContent =
 dinero(ticketPromedio);

 document.getElementById("ventaAltaHoy").textContent =
 dinero(ventaAlta);

 const estado =
 document.getElementById("ventasHoyEstado");

 if (estado) {
 const diferencia =
 totalAyer > 0
 ? ((totalHoy - totalAyer) / totalAyer) * 100
 : totalHoy > 0 ? 100 : 0;

 estado.textContent =
 `${diferencia >= 0 ? "+" : ""}${diferencia.toFixed(0)}% vs ayer`;

 estado.className =
 diferencia >= 0 ? "estado-positivo" : "estado-negativo";
 }

 renderGraficaDashboardVentas(ventasHoy);
}

function mismoMes(a, b) {
 return a.getFullYear() === b.getFullYear() &&
 a.getMonth() === b.getMonth();
}

function ventasDelMes(historial, fechaObjetivo) {
 return historial.filter(venta =>
 venta.estado !== "cancelada" &&
 mismoMes(fechaVenta(venta.fecha), fechaObjetivo)
 );
}

function productosVendidosEnVentas(ventas) {
 return ventas.reduce((total, venta) => {
 const productos = Array.isArray(venta.productos) ? venta.productos : [];
 return total + productos.reduce((suma, producto) => suma + Number(producto.cantidad || 0), 0);
 }, 0);
}

function textoTendenciaPorcentaje(actual, anterior, etiqueta) {
 if (anterior <= 0) return actual > 0 ? `nuevo ${etiqueta}` : etiqueta;

 const diferencia = ((actual - anterior) / anterior) * 100;

 return `${diferencia >= 0 ? "+" : ""}${diferencia.toFixed(0)}% ${etiqueta}`;
}

function actualizarMetricasPOSReales(historial) {
 const posVentasDia = document.getElementById("posVentasDia");
 const posVentasMes = document.getElementById("posVentasMes");
 const posProductosVendidos = document.getElementById("posProductosVendidos");
 const posTicketPromedio = document.getElementById("posTicketPromedio");

 if (!posVentasDia && !posVentasMes && !posProductosVendidos && !posTicketPromedio) return;

 const hoy = new Date();

 const ayer = new Date();
 ayer.setDate(hoy.getDate() - 1);

 const mesAnterior = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);

 const ventasHoy = ventasDeFecha(historial, hoy);
 const ventasAyer = ventasDeFecha(historial, ayer);
 const ventasMesActual = ventasDelMes(historial, hoy);
 const ventasMesPasado = ventasDelMes(historial, mesAnterior);

 const totalHoy = ventasHoy.reduce((suma, venta) => suma + Number(venta.total || 0), 0);
 const totalAyer = ventasAyer.reduce((suma, venta) => suma + Number(venta.total || 0), 0);
 const totalMesActual = ventasMesActual.reduce((suma, venta) => suma + Number(venta.total || 0), 0);
 const totalMesPasado = ventasMesPasado.reduce((suma, venta) => suma + Number(venta.total || 0), 0);

 const productosHoy = productosVendidosEnVentas(ventasHoy);
 const productosAyer = productosVendidosEnVentas(ventasAyer);

 const ticketPromedioHoy = ventasHoy.length ? totalHoy / ventasHoy.length : 0;
 const ticketPromedioAyer = ventasAyer.length ? totalAyer / ventasAyer.length : 0;

 if (posVentasDia) posVentasDia.textContent = dinero(totalHoy);
 if (posVentasMes) posVentasMes.textContent = dinero(totalMesActual);
 if (posProductosVendidos) posProductosVendidos.textContent = String(productosHoy);
 if (posTicketPromedio) posTicketPromedio.textContent = dinero(ticketPromedioHoy);

 const tendenciaDia = document.getElementById("posVentasDiaTendencia");
 const tendenciaMes = document.getElementById("posVentasMesTendencia");
 const tendenciaProductos = document.getElementById("posProductosVendidosTendencia");
 const tendenciaTicket = document.getElementById("posTicketPromedioTendencia");

 if (tendenciaDia) tendenciaDia.textContent = textoTendenciaPorcentaje(totalHoy, totalAyer, "vs ayer");
 if (tendenciaMes) tendenciaMes.textContent = textoTendenciaPorcentaje(totalMesActual, totalMesPasado, "vs mes anterior");
 if (tendenciaProductos) tendenciaProductos.textContent = textoTendenciaPorcentaje(productosHoy, productosAyer, "vs ayer");
 if (tendenciaTicket) tendenciaTicket.textContent = textoTendenciaPorcentaje(ticketPromedioHoy, ticketPromedioAyer, "vs ayer");
}

function renderGraficaDashboardVentas(ventasHoy) {
 const canvas =
 document.getElementById("graficaDashboardVentas");

 if (!canvas || typeof Chart === "undefined") return;

 const horas =
 Array.from({ length: 12 }, (_, indice) => indice + 8);

 const datos =
 horas.map(hora =>
 ventasHoy
 .filter(venta => fechaVenta(venta.fecha).getHours() === hora)
 .reduce((suma, venta) => suma + Number(venta.total || 0), 0)
 );

 if (graficaDashboardVentas) {
 graficaDashboardVentas.destroy();
 }

 graficaDashboardVentas = new Chart(canvas, {
 type: "line",
 data: {
 labels: horas.map(hora => `${hora}:00`),
 datasets: [
 {
 label: "Ventas",
 data: datos,
 borderColor: "#16a34a",
 backgroundColor: "rgba(22, 163, 74, .12)",
 borderWidth: 3,
 tension: .35,
 fill: true,
 pointRadius: 3,
 pointBackgroundColor: "#16a34a"
 }
 ]
 },
 options: {
 responsive: true,
 maintainAspectRatio: false,
 plugins: {
 legend: {
 display: false
 }
 },
 scales: {
 x: {
 grid: {
 display: false
 }
 },
 y: {
 beginAtZero: true,
 ticks: {
 callback: valor => dinero(valor)
 }
 }
 }
 }
 });
}

function mostrarInicio() {
 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();

 document.getElementById(
 "pantallaInicio"
 ).style.display = "block";
}

function cambiarModo() {

 document.body.classList.toggle("oscuro");

 localStorage.setItem(
 TEMA_POS_KEY,
 document.body.classList.contains("oscuro")
 ? "oscuro"
 : "claro"
 );

 actualizarBotonModo();
}

function escaparPOS(valor) {
 return String(valor ?? "")
 .replace(/&/g, "&amp;")
 .replace(/</g, "&lt;")
 .replace(/>/g, "&gt;")
 .replace(/"/g, "&quot;")
 .replace(/'/g, "&#039;");
}

function productosVentaPOS(venta) {
 if (Array.isArray(venta?.productos)) return venta.productos;
 try {
  const parsed = JSON.parse(venta?.productos || "[]");
  return Array.isArray(parsed) ? parsed : [];
 } catch (error) {
  return [];
 }
}

function renderVentaHistorialPOS(venta) {
 const total = Number(venta.total || 0);
 const metodo = venta.metodo_pago || venta.metodoPago || "efectivo";
 const cliente = venta.cliente_nombre || venta.cliente_nombre_resuelto || "Publico general";
 const folio = venta.folio || `V-${String(venta.id || 0).padStart(6, "0")}`;
 const pendienteFactura = Boolean(venta.requiere_factura);

 return `
 <article class="venta-historial-card-pos">
  <div>
   <span>${escaparPOS(folio)} ${pendienteFactura ? '<span class="venta-badge-pendiente-factura" title="El cliente pidio factura al cobrar">Pendiente de facturar</span>' : ""}</span>
   <strong>${dinero(total)}</strong>
   <small>${formatearFechaVenta(venta.fecha)} · ${escaparPOS(metodo)} · ${escaparPOS(cliente)}</small>
  </div>
  <button type="button" onclick="abrirDetalleVentaPOS(${Number(venta.id)})">Ver detalle / nota</button>
 </article>
 `;
}

function htmlTicketDesdeVentaPOS(venta, opciones = {}) {
 const config = configuracionNegocio() || {};
 const productos = productosVentaPOS(venta);
 const folio = venta.folio || `V-${String(venta.id || 0).padStart(6, "0")}`;
 const fecha = venta.fecha ? new Date(venta.fecha).toLocaleString("es-MX") : new Date().toLocaleString("es-MX");
 const total = Number(opciones.totalMostrado ?? venta.total ?? 0);
 const cliente = opciones.clienteNombre || venta.cliente_nombre || "Publico general";

 return construirTicketVentaHTML({
  folio,
  codigoPublico: venta.codigo_publico,
  fecha,
  cajero: venta.cajero_nombre || usuarioActual?.nombre || "Administrador",
  cliente,
  obra: opciones.obra || "",
  observaciones: opciones.observaciones || "",
  productos,
  subtotal: venta.subtotal,
  descuento: venta.descuento,
  total,
  metodoPago: venta.metodo_pago || venta.metodoPago,
  recibido: venta.pago_recibido,
  cambio: venta.cambio
 }, config, { tipo: opciones.tipo === "nota" ? "nota" : "venta" });
}

async function abrirDetalleVentaPOS(id) {
 const respuesta = await fetch(`/ventas/${Number(id)}`);
 const datos = await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
  await alertaPOS(datos.error || "No se pudo abrir la venta.", "Historial", "peligro");
  return;
 }

 renderDetalleVentaPOS(datos.venta);
}

function iconoDetalleVentaPOS(nombre) {
 const trazos = {
  recibo: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  candado_check: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.3 2.3 4.7-4.8"/>',
  calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  usuario: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c1.4-3.6 4.4-5.5 7-5.5s5.6 1.9 7 5.5"/>',
  tarjeta: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/>',
  impresora: '<path d="M7 8V4h10v4"/><rect x="5" y="8" width="14" height="8" rx="1.5"/><path d="M7 16h10v5H7z"/>',
  documento: '<path d="M8 3h6l4 4v14H8Z"/><path d="M14 3v4h4"/><path d="M10.5 12h5M10.5 15.5h5"/>',
  descargar: '<path d="M12 4v11"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
  chat: '<path d="M4 19v-3.4A7.6 7.6 0 1 1 8.6 20L4 19Z"/>',
  correo: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 6.5 8 6 8-6"/>',
  alerta: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v5M12 17.5v.01"/>'
 };

 return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${trazos[nombre] || trazos.documento}</svg>`;
}

function copiarFolioVentaPOS(folio) {
 navigator.clipboard?.writeText(folio).catch(() => {});

 const boton = document.querySelector(".detalle-copiar-folio-pos");
 if (!boton) return;

 boton.innerHTML = iconoDetalleVentaPOS("check");
 setTimeout(() => { boton.innerHTML = iconoDetalleVentaPOS("copiar"); }, 1200);
}

function renderDetalleVentaPOS(venta) {
 let modal = document.getElementById("modalDetalleVentaPOS");
 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalDetalleVentaPOS";
  modal.className = "modal-personalizado modal-detalle-venta-pos";
  document.body.appendChild(modal);
 }

 const productos = productosVentaPOS(venta);
 const folio = venta.folio || `V-${String(venta.id || 0).padStart(6, "0")}`;
 const bitacora = Array.isArray(venta.bitacora) ? venta.bitacora : [];
 const id = Number(venta.id);

 modal.innerHTML = `
 <div class="modal-card detalle-venta-card-pos">
  <div class="detalle-venta-header-pos">
   <div class="detalle-venta-titulo-pos">
    <span class="detalle-venta-icono-pos">${iconoDetalleVentaPOS("recibo")}</span>
    <div>
     <span>Transaccion</span>
     <h3>${escaparPOS(folio)} <button type="button" class="detalle-copiar-folio-pos" onclick="copiarFolioVentaPOS('${escaparPOS(folio)}')" title="Copiar folio">${iconoDetalleVentaPOS("copiar")}</button></h3>
    </div>
   </div>
   <div class="detalle-venta-header-acciones-pos">
    <button type="button" class="detalle-boton-fantasma-pos" onclick="reimprimirTicketVentaPOS(${id})">${iconoDetalleVentaPOS("impresora")} Imprimir ticket</button>
    <button type="button" class="detalle-boton-cerrar-pos" onclick="cerrarDetalleVentaPOS()">Cerrar</button>
   </div>
  </div>

  <div class="detalle-venta-total-linea-pos">
   <div>
    <span>Total de la venta</span>
    <strong>${dinero(venta.total || 0)} <small>MXN</small></strong>
   </div>
   ${venta.estado === "cancelada"
    ? `<span class="detalle-venta-estado-pos detalle-venta-estado-cancelada-pos">${iconoDetalleVentaPOS("alerta")} Cancelada</span>`
    : `<span class="detalle-venta-estado-pos">${iconoDetalleVentaPOS("check")} Completada</span>`}
  </div>

  <div class="detalle-venta-resumen-pos">
   <div><span class="detalle-mini-icono-pos">${iconoDetalleVentaPOS("calendario")}</span><div><span>Fecha</span><strong>${escaparPOS(new Date(venta.fecha).toLocaleString("es-MX"))}</strong></div></div>
   <div><span class="detalle-mini-icono-pos">${iconoDetalleVentaPOS("usuario")}</span><div><span>Cliente</span><strong>${escaparPOS(venta.cliente_nombre || "Publico general")}</strong></div></div>
   <div><span class="detalle-mini-icono-pos">${iconoDetalleVentaPOS("usuario")}</span><div><span>Cajero</span><strong>${escaparPOS(venta.cajero_nombre || venta.turno_usuario || "Administrador")}</strong></div></div>
   <div><span class="detalle-mini-icono-pos">${iconoDetalleVentaPOS("tarjeta")}</span><div><span>Metodo</span><strong>${escaparPOS(venta.metodo_pago || "efectivo")}</strong></div></div>
  </div>

  <h4 class="detalle-venta-subtitulo-pos">Productos vendidos</h4>
  <div class="detalle-productos-pos">
   ${productos.map((producto, indice) => `
    <div>
     <span class="detalle-producto-num-pos">${indice + 1}</span>
     <span>${escaparPOS(producto.nombre || "Producto")} · ${formatearCantidad(producto.cantidad || 1, producto.unidadVenta || "pieza")}</span>
     <strong>${dinero(producto.importe || Number(producto.precio || 0) * Number(producto.cantidad || 1))}</strong>
    </div>
   `).join("")}
  </div>

  <div class="detalle-venta-totales-pos">
   <div><span>Subtotal</span><strong>${dinero(venta.subtotal || venta.total || 0)}</strong></div>
   <div><span>Descuento</span><strong>-${dinero(venta.descuento || 0)}</strong></div>
   <div class="detalle-total-destacado-pos"><span>Total</span><strong>${dinero(venta.total || 0)}</strong></div>
   <div><span>Recibido</span><strong>${dinero(venta.pago_recibido || 0)}</strong></div>
   <div class="detalle-cambio-pos"><span>Cambio</span><strong>${dinero(venta.cambio || 0)}</strong></div>
  </div>

  ${bitacora.length ? `<div class="detalle-bitacora-pos"><strong>Bitacora de notas</strong>${bitacora.map(item => `<span>${new Date(item.created_at).toLocaleString("es-MX")} · ${escaparPOS(item.usuario_autorizo)} autorizo ${dinero(item.total_original)} a ${dinero(item.total_mostrado)} · ${escaparPOS(item.motivo)}</span>`).join("")}</div>` : ""}

  <div class="detalle-acciones-pos">
   <button type="button" onclick="reimprimirTicketVentaPOS(${id})">${iconoDetalleVentaPOS("impresora")} Reimprimir ticket</button>
   <button type="button" onclick="abrirNotaVentaPOS(${id})">${iconoDetalleVentaPOS("documento")} Imprimir nota</button>
   <button type="button" onclick="descargarPDFVentaPOS(${id})">${iconoDetalleVentaPOS("descargar")} Descargar PDF</button>
   <button type="button" disabled>${iconoDetalleVentaPOS("chat")} WhatsApp</button>
   <button type="button" disabled>${iconoDetalleVentaPOS("correo")} Correo</button>
   <button type="button" onclick="abrirModalFacturarVenta(${id})">${iconoDetalleVentaPOS("documento")} Factura CFDI</button>
   ${venta.estado === "cancelada" ? "" : `<button type="button" onclick="cambiarMetodoPagoVentaPOS(${id})">${iconoDetalleVentaPOS("documento")} Cambiar forma de pago</button>`}
   ${venta.estado === "cancelada" ? "" : `<button type="button" class="detalle-boton-cancelar-venta-pos" onclick="cancelarVentaPOS(${id})">${iconoDetalleVentaPOS("alerta")} Cancelar venta</button>`}
  </div>
 </div>`;

 modal.style.display = "flex";
}

function cerrarDetalleVentaPOS() {
 const modal = document.getElementById("modalDetalleVentaPOS");
 if (modal) modal.style.display = "none";
}

// Reusa el mismo formulario generico ya usado para pedir PIN de
// administrador en descuentos grandes/turno vencido (pos-sales.js) --
// aqui con un campo extra de motivo, igual que ya exige el servidor.
// Cierra el modal de detalle primero: su z-index (9999) es mayor que
// el del formulario generico (2000), asi que dejarlo abierto tapa por
// completo el formulario sin ningun aviso visible.
// Cambiar la forma de pago de una venta ya cobrada (POST /ventas/:id/cambiar-metodo-pago). El servidor decide si se puede
// (turno abierto, un solo metodo, sin credito ni factura) y explica el motivo si no.
async function cambiarMetodoPagoVentaPOS(id) {
 cerrarDetalleVentaPOS();

 const datos =
 await abrirFormularioCredito({
  titulo: "Cambiar forma de pago",
  subtitulo: "Para cuando se registro con un metodo equivocado. Solo mientras la caja de esa venta siga abierta. Necesitas el PIN de un administrador.",
  campos: [
   { nombre: "metodoPago", etiqueta: "Forma de pago correcta", tipo: "select", opciones: [
    { valor: "efectivo", etiqueta: "Efectivo" },
    { valor: "tarjeta", etiqueta: "Tarjeta" },
    { valor: "transferencia", etiqueta: "Transferencia" }
   ] },
   { nombre: "motivo", etiqueta: "Motivo del cambio", tipo: "text", requerido: true },
   { nombre: "adminPin", etiqueta: "PIN de administrador", tipo: "password", requerido: true }
  ]
 });

 if (!datos) return;

 try {
  const respuesta =
  await fetch(`/ventas/${Number(id)}/cambiar-metodo-pago`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ metodoPago: datos.metodoPago, motivo: datos.motivo, adminPin: datos.adminPin })
  });

  const resultado =
  await respuesta.json().catch(() => ({}));

  if (!respuesta.ok || !resultado.ok) {
   await alertaPOS(resultado.error || "No se pudo cambiar la forma de pago.", "Cambiar forma de pago", "peligro");
   return;
  }

  await alertaPOS(`Venta ${resultado.folio}: ahora esta registrada como ${resultado.metodoNuevo}.`, "Forma de pago cambiada", "exito");
  await intentarRefrescarNubePOS(() => cargarHistorial(), "historial");
 } catch (error) {
  await alertaPOS("Error de conexion, intenta de nuevo.", "Cambiar forma de pago", "peligro");
 }
}

async function cancelarVentaPOS(id) {
 cerrarDetalleVentaPOS();

 const datos =
 await abrirFormularioCredito({
  titulo: "Cancelar venta",
  subtitulo: "Regresa el stock de todos los productos al inventario. Necesitas el PIN de un administrador.",
  campos: [
   { nombre: "motivo", etiqueta: "Motivo de la cancelacion", tipo: "text", requerido: true },
   { nombre: "adminPin", etiqueta: "PIN de administrador", tipo: "password", requerido: true }
  ]
 });

 if (!datos) return;

 try {
  const respuesta =
  await fetch(`/ventas/${Number(id)}/cancelar`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ motivo: datos.motivo, adminPin: datos.adminPin })
  });

  const resultado =
  await respuesta.json().catch(() => ({}));

  if (!respuesta.ok || !resultado.ok) {
   await alertaPOS(resultado.error || "No se pudo cancelar la venta.", "Cancelar venta", "peligro");
   return;
  }

  cerrarDetalleVentaPOS();
  await alertaPOS(`Venta ${resultado.folio} cancelada. El stock ya se regreso al inventario.`, "Venta cancelada", "exito");
  await intentarRefrescarNubePOS(() => cargarHistorial(), "historial");
  await intentarRefrescarNubePOS(() => cargarProductos(), "productos");
 } catch (error) {
  await alertaPOS("Error de conexion, intenta de nuevo.", "Cancelar venta", "peligro");
 }
}

async function obtenerVentaDetallePOS(id) {
 const respuesta = await fetch(`/ventas/${Number(id)}`);
 const datos = await respuesta.json().catch(() => ({}));
 if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo cargar la venta");
 return datos.venta;
}

async function reimprimirTicketVentaPOS(id) {
 try {
  const venta = await obtenerVentaDetallePOS(id);
  await imprimirTicketPOS(htmlTicketDesdeVentaPOS(venta), {
   ...(configuracionNegocio() || {}),
   abrirCajonDespuesTicket: false
  }, { abrirCajon: false, manual: true });
 } catch (error) {
  await alertaPOS(error.message, "Reimprimir ticket", "peligro");
 }
}

async function descargarPDFVentaPOS(id) {
 await reimprimirTicketVentaPOS(id);
}

async function abrirNotaVentaPOS(id) {
 const venta = await obtenerVentaDetallePOS(id);
 let modal = document.getElementById("modalNotaVentaPOS");
 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalNotaVentaPOS";
  modal.className = "modal-personalizado modal-nota-venta-pos";
  document.body.appendChild(modal);
 }

 const folio = venta.folio || `V-${String(venta.id || 0).padStart(6, "0")}`;

 modal.innerHTML = `
 <div class="modal-card nota-venta-card-pos">
  <div class="detalle-venta-header-pos">
   <div class="detalle-venta-titulo-pos">
    <span class="detalle-venta-icono-pos">${iconoDetalleVentaPOS("documento")}</span>
    <div>
     <span>${escaparPOS(folio)}</span>
     <h3>Nota de venta</h3>
    </div>
   </div>
   <button type="button" class="detalle-boton-cerrar-pos" onclick="cerrarNotaVentaPOS()">Cerrar</button>
  </div>

  <label class="nota-campo-pos">Cliente<input id="notaClienteVentaPOS" value="${escaparPOS(venta.cliente_nombre || "Publico general")}"></label>
  <label class="nota-campo-pos">Obra o trabajo<input id="notaObraVentaPOS" placeholder="Opcional"></label>
  <label class="nota-campo-pos">Observaciones<textarea id="notaObsVentaPOS" rows="2" placeholder="Opcional"></textarea></label>

  <details class="nota-ajuste-pos">
   <summary>Ajustar solo importe mostrado</summary>
   <label class="nota-campo-pos">Total mostrado<input id="notaTotalVentaPOS" type="number" step="0.01" value="${Number(venta.total || 0).toFixed(2)}"></label>
   <label class="nota-campo-pos">Motivo<input id="notaMotivoVentaPOS" placeholder="Requerido si cambia el total"></label>
   <label class="nota-campo-pos">PIN administrador<input id="notaPinVentaPOS" type="password" placeholder="Requerido si cambia el total"></label>
  </details>

  <div class="nota-impresora-pos">
   <span>Imprimir en</span>
   <div class="nota-impresora-opciones-pos">
    <button type="button" class="activo" data-imp="termica" onclick="elegirImpresoraNotaPOS(this)">Termica 58/80mm</button>
    <button type="button" data-imp="grande" onclick="elegirImpresoraNotaPOS(this)">Impresora grande</button>
   </div>
  </div>

  <div class="modal-actions-row nota-acciones-pos">
   <button type="button" onclick="cerrarNotaVentaPOS()">Cancelar</button>
   <button type="button" class="btn-principal" onclick="generarNotaVentaPOS(${Number(venta.id)})">Imprimir nota</button>
  </div>
 </div>`;
 modal.style.display = "flex";
}

function elegirImpresoraNotaPOS(boton) {
 document.querySelectorAll(".nota-impresora-opciones-pos button").forEach(b => b.classList.remove("activo"));
 boton.classList.add("activo");
}

function cerrarNotaVentaPOS() {
 const modal = document.getElementById("modalNotaVentaPOS");
 if (modal) modal.style.display = "none";
}

function mostrarAccionesVentaCompletadaPOS(venta = {}) {
 let modal = document.getElementById("modalVentaCompletadaPOS");
 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalVentaCompletadaPOS";
  modal.className = "modal-personalizado modal-venta-completada-pos";
  document.body.appendChild(modal);
 }

 modal.innerHTML = `
 <div class="modal-card venta-completada-card-pos">
  <div class="modal-card-header">
   <div>
    <span>${escaparPOS(venta.folio || "Venta completada")}</span>
    <h3>${dinero(venta.total || 0)}</h3>
   </div>
   <button type="button" onclick="cerrarVentaCompletadaPOS()">Cerrar</button>
  </div>
  <div class="venta-completada-resumen-pos">
   <div><span>Recibido</span><strong>${dinero(venta.recibido || 0)}</strong></div>
   <div><span>Cambio</span><strong>${dinero(venta.cambio || 0)}</strong></div>
  </div>
  <div class="modal-actions-row">
   <button type="button" onclick="cerrarVentaCompletadaPOS()">Nueva venta</button>
   <button type="button" onclick="reimprimirTicketVentaPOS(${Number(venta.id)}); cerrarVentaCompletadaPOS();">Reimprimir ticket</button>
   <button type="button" class="btn-principal" onclick="abrirNotaVentaPOS(${Number(venta.id)}); cerrarVentaCompletadaPOS();">Hacer nota</button>
  </div>
 </div>`;
 modal.style.display = "flex";
}

function cerrarVentaCompletadaPOS() {
 const modal = document.getElementById("modalVentaCompletadaPOS");
 if (modal) modal.style.display = "none";
}

async function generarNotaVentaPOS(id) {
 try {
  const impresora = document.querySelector(".nota-impresora-opciones-pos button.activo")?.dataset.imp || "termica";
  const venta = await obtenerVentaDetallePOS(id);
  const totalMostrado = Number(document.getElementById("notaTotalVentaPOS")?.value || venta.total || 0);
  const totalOriginal = Number(venta.total || 0);
  const requiereAutorizacion = Math.abs(totalMostrado - totalOriginal) >= 0.01;
  let autorizacionLocal = false;
  let usuarioAutoriza = usuarioActual?.nombre || usuarioActual?.usuario || "";

  if (requiereAutorizacion) {
   const pin = document.getElementById("notaPinVentaPOS")?.value || "";

   if (pinOfflineBloqueado(LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN)) {
    await alertaPOS("Demasiados intentos. Espera unos minutos e intenta de nuevo.", "Ajuste de nota", "peligro");
    return;
   }

   const admin = await buscarAdminPorPinLocal(pin);

   if (!admin) {
    await alertaPOS("PIN de administrador incorrecto.", "Ajuste de nota", "peligro");
    return;
   }

   const motivo = document.getElementById("notaMotivoVentaPOS")?.value.trim() || "";
   if (!motivo) {
    await alertaPOS("Captura el motivo del ajuste.", "Ajuste de nota", "alerta");
    return;
   }

   autorizacionLocal = true;
   usuarioAutoriza = admin.nombre || admin.id || "Administrador";
  }

  const payload = {
   tipo: "nota",
   clienteNombre: document.getElementById("notaClienteVentaPOS")?.value.trim() || "Publico general",
   obra: document.getElementById("notaObraVentaPOS")?.value.trim() || "",
   observaciones: document.getElementById("notaObsVentaPOS")?.value.trim() || "",
   totalMostrado,
   motivoAjuste: document.getElementById("notaMotivoVentaPOS")?.value.trim() || "",
   adminPin: document.getElementById("notaPinVentaPOS")?.value || "",
   usuarioAutoriza,
   autorizacionLocal,
   creadoPor: usuarioActual?.nombre || usuarioActual?.usuario || ""
  };

  const respuesta = await fetch(`/ventas/${Number(id)}/comprobantes`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify(payload)
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo generar la nota");

  cerrarNotaVentaPOS();

  if (impresora === "grande") {
   await imprimirDocumentoGrandePOS(htmlNotaGrandeDesdeVentaPOS(venta, {
    clienteNombre: payload.clienteNombre,
    obra: payload.obra,
    observaciones: payload.observaciones,
    totalMostrado
   }), "Nota de venta");
  } else {
   await imprimirTicketPOS(htmlTicketDesdeVentaPOS(venta, {
    tipo: "nota",
    clienteNombre: payload.clienteNombre,
    obra: payload.obra,
    observaciones: payload.observaciones,
    totalMostrado
   }), {
    ...(configuracionNegocio() || {}),
    abrirCajonDespuesTicket: false
   }, { abrirCajon: false, manual: true });
  }

  await abrirDetalleVentaPOS(id);
 } catch (error) {
  await alertaPOS(error.message, "Nota de venta", "peligro");
 }
}

// Version de la nota pensada para una impresora normal (carta/A4) en
// vez de la tira termica de 58/80mm -- misma informacion que
// htmlTicketDesdeVentaPOS, pero como documento formal con tabla de
// productos, para entregarsela al cliente como cotizacion/nota
// completa en una sola hoja en vez de una tira larga.
function htmlNotaGrandeDesdeVentaPOS(venta, opciones = {}) {
 const config = configuracionNegocio() || {};
 const productos = productosVentaPOS(venta);
 const folio = venta.folio || `V-${String(venta.id || 0).padStart(6, "0")}`;
 const fecha = venta.fecha ? new Date(venta.fecha).toLocaleString("es-MX") : new Date().toLocaleString("es-MX");
 const total = Number(opciones.totalMostrado ?? venta.total ?? 0);
 const cliente = opciones.clienteNombre || venta.cliente_nombre || "Publico general";
 const obra = opciones.obra || "";
 const observaciones = opciones.observaciones || "";

 const filas = productos.map(producto => {
  const cantidad = Number(producto.cantidad || 1);
  const precio = Number(producto.precio || 0);
  const importe = Number(producto.importe || cantidad * precio);
  return `
   <tr>
    <td style="padding:7px 6px;border-bottom:1px solid #e5e7eb;">${escaparPOS(producto.nombre || "Producto")}</td>
    <td style="padding:7px 6px;border-bottom:1px solid #e5e7eb;text-align:center;white-space:nowrap;">${formatearCantidad(cantidad, producto.unidadVenta || "pieza")}</td>
    <td style="padding:7px 6px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">$${precio.toFixed(2)}</td>
    <td style="padding:7px 6px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;">$${importe.toFixed(2)}</td>
   </tr>`;
 }).join("");

 return `
 <div style="font-family:Arial, Helvetica, sans-serif;color:#111827;max-width:720px;margin:0 auto;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:2px solid #111827;padding-bottom:14px;margin-bottom:18px;">
   <div>
    ${config.logo && config.mostrarLogoTicket !== false ? `<img src="${config.logo}" style="width:46px;height:46px;object-fit:contain;border-radius:8px;margin-bottom:6px;">` : ""}
    ${config.mostrarNombreTicket === false ? "" : `<div style="font-size:21px;font-weight:bold;">${escaparPOS(config.ticketNombre || config.nombre || "Mi negocio")}</div>`}
    ${config.mostrarDireccionTicket !== false && config.direccion ? `<div style="font-size:12px;color:#4b5563;">${escaparPOS(config.direccion)}</div>` : ""}
    ${config.mostrarTelefonoTicket !== false && config.telefono ? `<div style="font-size:12px;color:#4b5563;">Tel. ${escaparPOS(config.telefono)}</div>` : ""}
   </div>
   <div style="text-align:right;flex-shrink:0;">
    <div style="font-size:19px;font-weight:bold;letter-spacing:.03em;">NOTA DE VENTA</div>
    <div style="font-size:13px;color:#4b5563;">Folio ${escaparPOS(folio)}</div>
    <div style="font-size:13px;color:#4b5563;">${escaparPOS(fecha)}</div>
   </div>
  </div>

  <div style="display:flex;flex-wrap:wrap;gap:20px;margin-bottom:16px;font-size:13px;">
   <div><strong>Cliente:</strong> ${escaparPOS(cliente)}</div>
   ${obra ? `<div><strong>Obra o trabajo:</strong> ${escaparPOS(obra)}</div>` : ""}
   <div><strong>Atendio:</strong> ${escaparPOS(venta.cajero_nombre || usuarioActual?.nombre || "Administrador")}</div>
  </div>

  <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
   <thead>
    <tr style="border-bottom:2px solid #111827;">
     <th style="padding:6px;text-align:left;">Producto</th>
     <th style="padding:6px;text-align:center;">Cantidad</th>
     <th style="padding:6px;text-align:right;">Precio</th>
     <th style="padding:6px;text-align:right;">Importe</th>
    </tr>
   </thead>
   <tbody>${filas}</tbody>
  </table>

  <div style="display:flex;justify-content:flex-end;margin-bottom:18px;">
   <div style="width:260px;font-size:13px;">
    ${Number(venta.descuento || 0) > 0 ? `<div style="display:flex;justify-content:space-between;padding:3px 0;"><span>Subtotal</span><span>${dinero(venta.subtotal || 0)}</span></div><div style="display:flex;justify-content:space-between;padding:3px 0;"><span>Descuento</span><span>-${dinero(venta.descuento || 0)}</span></div>` : ""}
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-top:2px solid #111827;font-weight:bold;font-size:16px;"><span>Total</span><span>${dinero(total)}</span></div>
   </div>
  </div>

  ${observaciones ? `<div style="font-size:13px;margin-bottom:18px;"><strong>Observaciones</strong><br>${escaparPOS(observaciones)}</div>` : ""}

  <div style="font-size:12px;color:#4b5563;border-top:1px solid #d1d5db;padding-top:10px;">${escaparPOS(config.mensajeTicket || "Gracias por su compra")}</div>
 </div>`;
}

// Mismo mecanismo de impresion que imprimirTicketPOS (iframe oculto,
// focus + print) pero sin forzar un @page de 58/80mm -- deja que el
// dialogo de impresion del navegador use la impresora normal que el
// usuario elija, con tamaño de hoja estandar (carta/A4).
async function imprimirDocumentoGrandePOS(contenidoHtml, tituloDocumento = "Documento") {
 const iframe = document.createElement("iframe");
 iframe.title = tituloDocumento;
 iframe.style.position = "fixed";
 iframe.style.right = "0";
 iframe.style.bottom = "0";
 iframe.style.width = "0";
 iframe.style.height = "0";
 iframe.style.border = "0";
 iframe.style.opacity = "0";

 document.body.appendChild(iframe);

 const documento = iframe.contentWindow.document;

 documento.open();
 documento.write(`
  <html>
  <head>
   <title>${escaparPOS(tituloDocumento)}</title>
   <style>
    @page { margin: 18mm; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #fff; }
   </style>
  </head>
  <body>${contenidoHtml}</body>
  </html>
 `);
 documento.close();

 return new Promise(resolve => {
  setTimeout(() => {
   iframe.contentWindow.focus();
   iframe.contentWindow.print();

   setTimeout(() => {
    iframe.remove();
    resolve(true);
   }, 1200);
  }, 180);
 });
}
