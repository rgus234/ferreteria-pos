let creditosTabActual = "todos";
let creditosDetalleTabActual = "movimientos";
let datosCreditosActuales = null;

function inicialesClienteCredito(nombre) {
 return String(nombre || "Cliente")
 .trim()
 .split(/\s+/)
 .filter(Boolean)
 .slice(0, 2)
 .map(parte => parte[0])
 .join("")
 .toUpperCase() || "C";
}

function clienteCreditoVencido(cliente) {
 return Boolean(cliente?.vencido);
}

async function cargarCreditos() {
 const respuesta =
 await fetch("/creditos");

 if (!respuesta.ok) {
 const error =
 await respuesta.json()
 .catch(() => ({}));

 throw new Error(
 error.error ||
 "No se pudieron cargar los creditos"
 );
 }

 const datos =
 await respuesta.json();

 clientesCredito =
 datos.clientes || [];

 datosCreditosActuales = datos;

 if (clienteVentaActual && Number(clienteVentaActual.id)) {
  clienteVentaActual =
  clientesCredito.find(cliente => Number(cliente.id) === Number(clienteVentaActual.id)) ||
  clienteVentaActual;
  actualizarClientePOS();
 }

 const creditoPendiente =
 document.getElementById(
 "creditoPendiente"
 );

 const clientesDeuda =
 document.getElementById(
 "clientesDeuda"
 );

 if (creditoPendiente) {
 const deudaReal =
 clientesCredito.reduce(
 (total, cliente) =>
 total + Math.max(0, Number(cliente.saldo || 0)),
 0
 );

 creditoPendiente.textContent =
 dinero(deudaReal);
 }

 if (clientesDeuda) {
 const conAdeudo =
 clientesCredito.filter(cliente =>
 Number(cliente.saldo || 0) > 0
 ).length;

 clientesDeuda.textContent =
 `${conAdeudo} clientes`;
 }

 renderCreditos(datos);
 renderResumenStatsCreditos(datos);

 if (
 document.getElementById("pantallaClientes")?.style.display === "block"
 ) {
 renderClientes();
 }
}

function renderResumenStatsCreditos(datos) {
 const contenedor = document.getElementById("resumenStatsCreditos");
 if (!contenedor || !datos) return;

 contenedor.innerHTML = `
 <article class="credito-stat-purple">
 <span>${iconoUISVG("wallet")}</span>
 <div>
 <small>Saldo pendiente total</small>
 <strong>${dinero(datos.total)}</strong>
 </div>
 </article>
 <article class="credito-stat-blue">
 <span>${iconoUISVG("users")}</span>
 <div>
 <small>Creditos pendientes</small>
 <strong>${datos.clientesConAdeudo || 0}</strong>
 <em>Clientes con saldo</em>
 </div>
 </article>
 <article class="credito-stat-orange">
 <span>${iconoUISVG("alert")}</span>
 <div>
 <small>Creditos vencidos</small>
 <strong>${datos.clientesVencidos || 0}</strong>
 <em class="credito-stat-alerta">${dinero(datos.totalVencido || 0)} vencidos</em>
 </div>
 </article>
 <article class="credito-stat-green">
 <span>${iconoUISVG("chart")}</span>
 <div>
 <small>Pagos este mes</small>
 <strong>${dinero(datos.pagosEsteMes || 0)}</strong>
 </div>
 </article>
 `;
}

function creditosClientesTab() {
 let lista = clientesCredito;

 if (creditosTabActual === "vencidos") lista = lista.filter(clienteCreditoVencido);
 else if (creditosTabActual === "al-dia") lista = lista.filter(cliente => !clienteCreditoVencido(cliente));

 const texto = normalizarTexto(document.getElementById("buscarListaCreditos")?.value || "");

 if (texto) {
 lista = lista.filter(cliente =>
 normalizarTexto(cliente.nombre || "").includes(texto) ||
 String(cliente.id).includes(texto)
 );
 }

 return lista;
}

function cambiarTabCreditos(tab) {
 creditosTabActual = tab;
 renderCreditos(datosCreditosActuales || {});
}

function renderCreditos(datos) {
 const lista =
 document.querySelector(
 ".creditos-principales"
 );

 if (!lista) return;

 const tabs = document.getElementById("creditosTabs");
 const vencidos = clientesCredito.filter(clienteCreditoVencido).length;
 const alDia = clientesCredito.length - vencidos;

 if (tabs) {
 tabs.innerHTML = `
 <button type="button" class="${creditosTabActual === "todos" ? "activo" : ""}" onclick="cambiarTabCreditos('todos')">Todos (${clientesCredito.length})</button>
 <button type="button" class="${creditosTabActual === "vencidos" ? "activo" : ""}" onclick="cambiarTabCreditos('vencidos')">Vencidos (${vencidos})</button>
 <button type="button" class="${creditosTabActual === "al-dia" ? "activo" : ""}" onclick="cambiarTabCreditos('al-dia')">Al dia (${alDia})</button>
 `;
 }

 const clientesTab = creditosClientesTab();

 if (clientesTab.length === 0) {
 lista.innerHTML =
 `<tr><td colspan="3" class="creditos-tabla-vacio">No hay cuentas de credito en este filtro.</td></tr>`;
 } else {
 lista.innerHTML =
 clientesTab.map(cliente => {
 const vencido = clienteCreditoVencido(cliente);

 return `
 <tr class="fila-cliente-credito ${creditoActual && Number(creditoActual.id) === Number(cliente.id) ? "activo" : ""}" onclick="abrirCuentaCreditoDetalle(${cliente.id})">
 <td class="celda-cliente-credito">
 <span class="cliente-avatar">${inicialesClienteCredito(cliente.nombre)}</span>
 <span class="cliente-credito-texto">
 <strong>${escaparPOS(cliente.nombre || "Cliente")}</strong>
 <small>CR-${String(cliente.id).padStart(6, "0")}${cliente.vencido ? ` &middot; <span class="rojo">Vencido: ${dinero(cliente.totalVencido)}</span>` : ""}</small>
 </span>
 </td>
 <td class="celda-saldo-credito"><strong>${dinero(cliente.saldo)}</strong></td>
 <td class="celda-estado-credito"><span class="credito-badge ${vencido ? "vencido" : "al-dia"}">${vencido ? "Vencido" : "Al dia"}</span></td>
 </tr>
 `;
 }).join("");
 }

 const textoPaginacion = document.getElementById("creditosListaTexto");
 if (textoPaginacion) {
 textoPaginacion.textContent = `Mostrando 1 a ${clientesTab.length} de ${clientesTab.length} clientes`;
 }
}

async function abrirCreditos() {
 await mostrarCreditos();
}

async function mostrarCreditos() {
 ocultarPantallasPrincipales();

 document.getElementById("pantallaCreditos").style.display = "block";

 if (typeof actualizarTopbarContexto === "function") {
  actualizarTopbarContexto("Creditos", "Cuentas, saldos y pagos de clientes", "creditos");
 }

 creditosTabActual = "todos";
 regresarListaCreditos();

 try {
 await cargarCreditos();
 } catch (error) {
 const lista =
 document.querySelector(
 ".creditos-principales"
 );

 if (lista) {
 lista.innerHTML =
 `<tr><td colspan="3" class="creditos-tabla-vacio">Error cargando creditos: ${escaparPOS(error.message)}</td></tr>`;
 }

 alert(error.message);
 }
}

function cerrarCreditos() {
 mostrarInicio();
}

async function abrirCuentaCreditoDetalle(id) {
 await abrirCuentaCliente(id);

 creditosDetalleTabActual = "movimientos";
 renderCreditoDetalleExtra();
 mostrarTabDetalleCredito("movimientos");
 renderCreditos(datosCreditosActuales || {});
}

function antiguedadClienteTexto(dias) {
 if (dias == null) return "";
 if (dias < 30) return `${dias} ${dias === 1 ? "dia" : "dias"}`;
 if (dias < 365) {
  const meses = Math.floor(dias / 30);
  return `${meses} ${meses === 1 ? "mes" : "meses"}`;
 }
 const anos = Math.floor(dias / 365);
 return `${anos} ${anos === 1 ? "ano" : "anos"}`;
}

// Historial comercial (calcularHistorialComercial en el servidor,
// credit-historial-comercial.js): metricas de la relacion de credito
// de este cliente CON ESTE NEGOCIO -- pensado para que el dueno decida
// si sube un limite sin tener que leer el estado de cuenta completo.
// Vive en la pestana "Informacion" (categoria-info-grid), mismo
// formato de fila que Nombre/Telefono/Cliente desde de arriba.
function renderHistorialComercialCredito(historial) {
 if (!historial) return "";

 const filas = [
  `<div><span>Compras a credito</span><strong>${historial.totalCompras || "Sin compras registradas"}</strong></div>`
 ];

 if (historial.totalCompras > 0) {
  filas.push(`<div><span>Promedio de compra</span><strong>${dinero(historial.promedioCompra)}</strong></div>`);
 }

 filas.push(`<div><span>Ultimo pago</span><strong>${
  historial.diasDesdeUltimoPago != null
   ? (historial.diasDesdeUltimoPago === 0 ? "Hoy" : `Hace ${antiguedadClienteTexto(historial.diasDesdeUltimoPago)}`)
   : "Sin pagos registrados"
 }</strong></div>`);

 if (historial.diasPromedioParaPagar != null) {
  filas.push(`<div><span>Dias promedio para pagar</span><strong>${Math.round(historial.diasPromedioParaPagar)} dias</strong></div>`);
 }

 if (historial.comprasConSeguimiento > 0) {
  filas.push(`<div><span>Historial de pagos</span><strong class="${historial.nuncaSeHaAtrasado ? "verde" : "rojo"}">${
   historial.nuncaSeHaAtrasado
    ? "Nunca se ha atrasado"
    : `Se ha atrasado ${historial.vecesAtrasado} ${historial.vecesAtrasado === 1 ? "vez" : "veces"}`
  }</strong></div>`);
 }

 return filas.join("");
}

function renderCreditoDetalleExtra() {
 if (!creditoActual) return;

 const saldo = Number(creditoActual.saldo || 0);
 const limite = Number(creditoActual.limite_credito || 0);
 const vencido = Boolean(window.creditoAgingActual?.vencido) || clienteCreditoVencido(creditoActual);

 const avatar = document.getElementById("creditoDetalleAvatar");
 if (avatar) avatar.textContent = inicialesClienteCredito(creditoActual.nombre);

 // Tri-estado del Acuerdo de Credito primero (APROBADA ->
 // PENDIENTE_DE_ACEPTACION -> ACTIVA): una cuenta pendiente o
 // suspendida no es "al dia" ni "vencida", es otra cosa por completo,
 // y el badge lo tiene que decir antes que nada.
 const badge = document.getElementById("creditoDetalleBadge");
 if (badge) {
 if (creditoActual.suspendido) {
 badge.textContent = "Suspendida";
 badge.className = "credito-badge vencido";
 } else if (!creditoActual.acuerdo_vigente_id && window.creditoAcuerdoActual?.exigido === true) {
 badge.textContent = "Pendiente de aceptacion";
 badge.className = "credito-badge vencido";
 } else {
 badge.textContent = saldo <= 0 ? "Sin saldo" : vencido ? "Vencido" : "Al dia";
 badge.className = "credito-badge " + (saldo <= 0 ? "al-dia" : vencido ? "vencido" : "al-dia");
 }
 }

 const codigo = document.getElementById("creditoDetalleCodigo");
 if (codigo) codigo.textContent = `CR-${String(creditoActual.id).padStart(6, "0")}`;

 const movimientos = window.movimientosCreditoActuales || [];
 const ultimoMovimiento = movimientos.length
 ? movimientos.reduce((ultima, mov) => new Date(mov.fecha) > new Date(ultima) ? mov.fecha : ultima, movimientos[0].fecha)
 : null;

 const aging = window.creditoAgingActual;

 const infoTab = document.getElementById("creditoInfoTab");
 if (infoTab) {
 const historial = window.creditoHistorialComercialActual;
 const antiguedad = historial && historial.diasComoCliente != null
 ? ` (${antiguedadClienteTexto(historial.diasComoCliente)})`
 : "";

 infoTab.innerHTML = `
 <div><span>Nombre</span><strong>${escaparPOS(creditoActual.nombre || "")}</strong></div>
 <div><span>Telefono</span><strong>${escaparPOS(creditoActual.telefono || "Sin registrar")}</strong></div>
 <div><span>Cliente desde</span><strong>${new Date(creditoActual.created_at).toLocaleDateString("es-MX")}${antiguedad}</strong></div>
 ${renderHistorialComercialCredito(historial)}
 `;
 }

 const accionWhatsapp = document.getElementById("creditoAccionWhatsapp");
 if (accionWhatsapp) {
 const planPermitido = ["pro", "prueba", "demo"].includes(estadoLicenciaNexoPOS?.plan);
 accionWhatsapp.innerHTML = (planPermitido && aging && aging.vencido)
 ? `<button class="btn-whatsapp-recordatorio" type="button" onclick="enviarRecordatorioCreditoWhatsApp()">Recordar por WhatsApp</button>`
 : "";
 }

 const accionPortal = document.getElementById("creditoAccionPortal");
 if (accionPortal) {
 accionPortal.innerHTML = creditoActual.codigoAccesoActivo
 ? `<button class="btn-portal-cliente" type="button" onclick="activarPortalCliente()">Regenerar codigo de acceso</button>
 <button class="btn-portal-cliente-desactivar" type="button" onclick="desactivarPortalCliente()">Desactivar portal</button>`
 : `<button class="btn-portal-cliente" type="button" onclick="activarPortalCliente()">Activar portal del cliente</button>`;
 }

 renderAccionAcuerdoCredito();
 if (typeof pintarAccionesAbonoCredito === "function") pintarAccionesAbonoCredito(saldo);

 pintarAvisoCuentaCredito();
}

// Lo que pide atencion se dice arriba, no escondido en el menu.
function pintarAvisoCuentaCredito() {
 const aviso = document.getElementById("ccAviso");
 if (!aviso || !creditoActual) return;

 const aging = window.creditoAgingActual;
 const lineas = [];
 if (aging && aging.vencido) {
  const dias = aging.ventaVencidaMasAntigua?.diasVencido;
  lineas.push(`<p><b>Pago atrasado:</b> ${dinero(aging.totalVencido)} vencido${dias ? ` · ${dias} ${dias === 1 ? "dia" : "dias"} de atraso` : ""}</p>`);
 }
 const pendiente = creditoActual.suspendido ? "Credito suspendido." : window.creditoAcuerdoActual?.pendiente ? "Hay un acuerdo sin aceptar." : "";
 if (pendiente) {
  lineas.push(`<p>${pendiente} <button type="button" onclick="event.stopPropagation(); document.getElementById('creditoMasOpciones').open = true">Ver opciones</button></p>`);
 }
 aviso.innerHTML = lineas.join("");
 aviso.hidden = lineas.length === 0;
}

// Bloque de acciones del Acuerdo de Credito (§6g/§6j del diseno):
// cliente viejo sin acuerdo -> ofrecer generarlo; acuerdo pendiente ->
// reenviar el QR/enlace; cuenta activa -> suspender/reactivar.
function renderAccionAcuerdoCredito() {
 const contenedor = document.getElementById("creditoAccionAcuerdo");
 if (!contenedor || !creditoActual) return;

 const acuerdoInfo = window.creditoAcuerdoActual;
 const botonesSuspension = creditoActual.suspendido
 ? `<button class="btn-portal-cliente" type="button" onclick="reactivarCreditoPOS()">Reactivar credito</button>`
 : `<button class="btn-portal-cliente-desactivar" type="button" onclick="suspenderCreditoPOS()">Suspender credito</button>`;

 // Si el negocio no exige que el cliente acepte las condiciones (lo normal),
 // un cliente sin acuerdo o con uno sin aceptar compra a credito igual --
 // el aviso en rojo solo confunde, asi que se muestra neutro y el acuerdo
 // queda como algo opcional que se puede generar si el cliente lo pide.
 const acuerdoExigido = acuerdoInfo?.exigido === true;
 const claseAviso = acuerdoExigido ? "credito-badge vencido" : "credito-badge al-dia";

 if (!acuerdoInfo || !acuerdoInfo.tieneAlgunAcuerdo) {
 // Cliente de antes de esta capa -- sigue funcionando (§6g), solo
 // se le ofrece formalizarlo.
 contenedor.innerHTML = acuerdoExigido ? `
 <div class="credito-badge vencido" style="display:inline-block; margin-bottom:8px;">Credito existente -- sin acuerdo digital registrado</div><br>
 <button class="btn-portal-cliente" type="button" onclick="generarAcuerdoCreditoPOS(${creditoActual.id})">Generar acuerdo</button>
 ${botonesSuspension}
 ` : `
 <button class="btn-portal-cliente" type="button" onclick="generarAcuerdoCreditoPOS(${creditoActual.id})">Generar acuerdo (opcional)</button>
 ${botonesSuspension}
 `;
 return;
 }

 if (acuerdoInfo.pendiente) {
 contenedor.innerHTML = `
 <div class="${claseAviso}" style="display:inline-block; margin-bottom:8px;">${acuerdoExigido ? "Pendiente de aceptacion" : "Acuerdo sin aceptar (opcional)"} -- version ${acuerdoInfo.pendiente.version}</div><br>
 <button class="btn-portal-cliente" type="button" onclick="reenviarAcuerdoCreditoPOS(${creditoActual.id})">${acuerdoInfo.pendiente.tieneTokenVigente ? "Mostrar QR de nuevo" : "Generar enlace nuevo (el anterior vencio)"}</button>
 `;
 return;
 }

 contenedor.innerHTML = `
 <button class="btn-portal-cliente" type="button" onclick="descargarAcuerdoPdfPOS(${creditoActual.id})">Descargar PDF del acuerdo</button>
 ${botonesSuspension}
 `;
}

// Igual que las fotos de identificacion (mismo criterio en
// sitio-web-view.js): esta ruta solo acepta el header de auth, nunca
// un token en la URL -- se pide por fetch (el interceptor global ya lo
// manda) y se abre como blob, nunca con un <a href> directo.
async function descargarAcuerdoPdfPOS(clienteId) {
	try {
		const respuesta = await fetch(`/creditos/clientes/${clienteId}/acuerdo/pdf`);
		if (!respuesta.ok) {
			const datos = await respuesta.json().catch(() => ({}));
			await alertaPOS(datos.error || "No se pudo descargar el PDF.", "Acuerdo de credito", "peligro");
			return;
		}
		const blob = await respuesta.blob();
		const url = URL.createObjectURL(blob);
		window.open(url, "_blank");
		setTimeout(() => URL.revokeObjectURL(url), 60000);
	} catch (error) {
		await alertaPOS("Error de conexion, intenta de nuevo.", "Acuerdo de credito", "peligro");
	}
}

async function generarAcuerdoCreditoPOS(clienteId) {
 try {
 const respuesta = await fetch(`/creditos/clientes/${clienteId}/acuerdo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
 const datos = await respuesta.json();
 if (!respuesta.ok) { await alertaPOS(datos.error || "No se pudo generar el acuerdo.", "Generar acuerdo", "peligro"); return; }
 await mostrarModalAcuerdoPendientePOS({ cliente: creditoActual, tokenAceptacion: datos.tokenAceptacion });
 await abrirCuentaCreditoDetalle(clienteId);
 } catch (error) {
 await alertaPOS("Error de conexion, intenta de nuevo.", "Generar acuerdo", "peligro");
 }
}

async function reenviarAcuerdoCreditoPOS(clienteId) {
 try {
 const respuesta = await fetch(`/creditos/clientes/${clienteId}/acuerdo/reenviar`, { method: "POST" });
 const datos = await respuesta.json();
 if (!respuesta.ok) { await alertaPOS(datos.error || "No se pudo generar un enlace nuevo.", "Reenviar acuerdo", "peligro"); return; }
 await mostrarModalAcuerdoPendientePOS({ cliente: creditoActual, tokenAceptacion: datos.tokenAceptacion });
 } catch (error) {
 await alertaPOS("Error de conexion, intenta de nuevo.", "Reenviar acuerdo", "peligro");
 }
}

async function suspenderCreditoPOS() {
 if (!creditoActual) return;
 const confirmado = await confirmarPOS("El cliente no podra comprar a credito hasta que lo reactives. Puede seguir abonando.", "Suspender credito");
 if (!confirmado) return;
 const respuesta = await fetch(`/creditos/clientes/${creditoActual.id}/suspender`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
 if (respuesta.ok) { await abrirCuentaCreditoDetalle(creditoActual.id); } else { await alertaPOS("No se pudo suspender.", "Suspender credito", "peligro"); }
}

async function reactivarCreditoPOS() {
 if (!creditoActual) return;
 const respuesta = await fetch(`/creditos/clientes/${creditoActual.id}/reactivar`, { method: "POST" });
 if (respuesta.ok) { await abrirCuentaCreditoDetalle(creditoActual.id); } else { await alertaPOS("No se pudo reactivar.", "Reactivar credito", "peligro"); }
}

function mostrarTabDetalleCredito(tab) {
 creditosDetalleTabActual = tab;

 document.querySelectorAll(".credito-detalle-tabs button").forEach(boton => {
 boton.classList.toggle("activo", boton.dataset.tab === tab);
 });

 document.querySelectorAll(".credito-tab-panel").forEach(panel => {
 panel.style.display = panel.dataset.tabPanel === tab ? "block" : "none";
 });
}

function verDetallesClienteDesdeCreditos() {
 if (!creditoActual) return;

 mostrarClientes();

 setTimeout(() => {
 const campo = document.getElementById("buscarClientes");
 if (campo) {
 campo.value = creditoActual.nombre;
 buscarClientes();
 }
 }, 80);
}

async function abrirCuentaCliente(id) {
 if (!id) {
 alert(
 "Primero carga o crea un cliente de credito."
 );
 return;
 }

 const respuesta =
 await fetch(`/creditos/clientes/${id}`);

 if (!respuesta.ok) {
 alert("No se pudo abrir la cuenta");
 return;
 }

 const datos =
 await respuesta.json();

 creditoActual =
 datos.cliente;

 const saldo =
 Number(datos.cliente.saldo || 0);

 const limite =
 Number(datos.cliente.limite_credito || 0);

 document.querySelector("#detalleCliente .cliente-info h2").textContent = datos.cliente.nombre;
 document.getElementById("creditoDetalleFecha").textContent = new Date(datos.cliente.created_at).toLocaleDateString("es-MX");

 pintarSaldoCuentaCredito(saldo, limite);

 const telefono = document.getElementById("creditoDetalleTelefono");
 if (telefono) telefono.textContent = datos.cliente.telefono ? `${datos.cliente.telefono} · ` : "";

 window.movimientosCreditoActuales =
 datos.movimientos || [];

 window.creditoAgingActual =
 datos.aging || null;

 window.creditoHistorialComercialActual =
 datos.historialComercial || null;

 window.creditoAcuerdoActual =
 datos.acuerdo || null;

 const menu = document.getElementById("creditoMasOpciones");
 if (menu) menu.open = false;

 pintarMovimientosCredito(window.movimientosCreditoActuales);

 document.getElementById("listaCreditos").style.display = "none";
 document.getElementById("detalleCliente").style.display = "block";
}

function pintarSaldoCuentaCredito(saldo, limite) {
 document.getElementById("ccDebe").textContent = dinero(saldo);
 const pasado = limite > 0 && saldo > limite;
 const barra = document.getElementById("ccBarra");
 barra.hidden = !(limite > 0);
 barra.classList.toggle("pasado", pasado);
 barra.firstElementChild.style.width = `${limite > 0 ? Math.min(100, Math.max(0, (saldo / limite) * 100)) : 0}%`;
 const texto = document.getElementById("ccDisponible");
 texto.classList.toggle("mal", pasado);
 texto.textContent = !(limite > 0)
  ? "Sin limite de credito definido"
  : pasado
   ? `Pasado del limite por ${dinero(saldo - limite)} (limite ${dinero(limite)})`
   : `Le quedan ${dinero(limite - saldo)} de ${dinero(limite)}`;
}

// Lo mas nuevo arriba. El saldo de cada renglon se suma en orden de llegada y la lista se voltea al final.
// El indice que usan los botones sigue siendo el de movimientosCreditoActuales.
const MOVIMIENTOS_CREDITO_VISIBLES = 8;

function pintarMovimientosCredito(movimientos) {
 const contenedor = document.getElementById("ccMovimientos");
 if (!contenedor) return;

 let saldoAcumulado = 0;
 const renglones = movimientos.map((movimiento, indice) => {
  const esVenta = movimiento.tipo === "venta";
  const monto = Number(movimiento.monto);
  saldoAcumulado += esVenta ? monto : -monto;
  return { movimiento, indice, esVenta, monto, quedo: saldoAcumulado };
 }).reverse();

 if (!renglones.length) {
  contenedor.innerHTML = `<p class="cc-vacio">Sin movimientos registrados.</p>`;
  return;
 }

 contenedor.innerHTML = renglones.map((renglon, posicion) => {
  const { movimiento, indice, esVenta, monto, quedo } = renglon;
  const conProductos = Array.isArray(movimiento.productos) && movimiento.productos.length > 0;
  const acciones = !esVenta ? "" : [
   conProductos ? `<button type="button" onclick="verDetalleVentaCredito(${indice})">Ver detalle</button>` : "",
   movimiento.historial_id && conProductos ? `<button type="button" onclick="editarCompraCreditoPOS(${indice})">Editar compra</button>` : "",
   movimiento.historial_id ? `<button type="button" class="cc-peligro" onclick="cancelarCompraCreditoPOS(${indice})">Cancelar venta</button>` : ""
  ].join("");
  const boton = !esVenta
   ? `<button type="button" class="cc-boton" onclick="ticketDeAbonoCredito(${indice})">Ticket</button>`
   : acciones
    ? `<button type="button" class="cc-boton" aria-expanded="false" onclick="alternarMovimientoCredito(this)">Ver</button>`
    : `<span class="cc-boton"></span>`;
  const datos = [new Date(movimiento.fecha).toLocaleDateString("es-MX"), movimiento.referencia, movimiento.concepto].filter(Boolean);

  return `
  <div class="cc-mov ${esVenta ? "" : "cc-es-abono"}"${posicion >= MOVIMIENTOS_CREDITO_VISIBLES ? " hidden data-extra" : ""}>
   <span class="cc-icono" aria-hidden="true">${esVenta ? "+" : "&#10003;"}</span>
   <div class="cc-texto"><b>${esVenta ? "Compra a credito" : "Abono"}</b><small>${datos.map(escaparPOS).join(" · ")}</small></div>
   <div class="cc-monto"><b>${esVenta ? "+" : "-"}${dinero(monto)}</b><small>quedo en ${dinero(quedo)}</small></div>
   ${boton}
   ${acciones ? `<div class="cc-mov-acciones" hidden>${acciones}</div>` : ""}
  </div>`;
 }).join("") + (renglones.length > MOVIMIENTOS_CREDITO_VISIBLES
  ? `<button type="button" class="cc-ver-mas" onclick="mostrarMasMovimientosCredito(this)">Ver los ${renglones.length - MOVIMIENTOS_CREDITO_VISIBLES} anteriores</button>`
  : "");
}

function alternarMovimientoCredito(boton) {
 const acciones = boton.closest(".cc-mov").querySelector(".cc-mov-acciones");
 acciones.hidden = !acciones.hidden;
 boton.setAttribute("aria-expanded", String(!acciones.hidden));
 boton.textContent = acciones.hidden ? "Ver" : "Cerrar";
}

function mostrarMasMovimientosCredito(boton) {
 document.querySelectorAll("#ccMovimientos [data-extra]").forEach(fila => { fila.hidden = false; });
 boton.remove();
}

// El menu de la cuenta se cierra al tocar fuera o al escoger algo.
document.addEventListener("click", evento => {
 const menu = document.getElementById("creditoMasOpciones");
 if (!menu || !menu.open || evento.target.closest("#creditoMasOpciones summary")) return;
 if (!menu.contains(evento.target) || evento.target.closest(".cc-menu button")) menu.open = false;
});

function regresarListaCreditos() {
 document.getElementById("listaCreditos").style.display = "block";
 document.getElementById("detalleCliente").style.display = "none";
}

function normalizarTelefonoWhatsApp(telefono) {
 const digitos = String(telefono || "").replace(/\D/g, "");
 if (!digitos) return null;
 if (digitos.length === 10) return `52${digitos}`;
 return digitos.length >= 10 ? digitos : null;
}

function enviarRecordatorioCreditoWhatsApp() {
 if (!creditoActual) return;

 const aging = window.creditoAgingActual;
 if (!aging || !aging.vencido) {
 alertaPOS("Este cliente no tiene compras vencidas.", "Recordatorio por WhatsApp", "info");
 return;
 }

 const telefono = normalizarTelefonoWhatsApp(creditoActual.telefono);
 // Si el cliente no tiene telefono, nexoWA pide el numero en una ventanita.

 const negocio = configuracionNegocio() || {};
 const masAntigua = aging.ventaVencidaMasAntigua;
 const fechaTexto = masAntigua ? new Date(masAntigua.fechaVencimiento).toLocaleDateString("es-MX") : "";
 const dias = masAntigua ? masAntigua.diasVencido : 0;

 const mensaje =
 `Hola ${creditoActual.nombre || ""}, te saluda ${negocio.nombre || "Nexo"}. ` +
 `Tienes un saldo vencido de ${dinero(aging.totalVencido)}` +
 (fechaTexto ? ` de una compra con vencimiento el ${fechaTexto} (${dias} dia${dias === 1 ? "" : "s"} de atraso)` : "") +
 `. Te agradecemos tu pago a la brevedad. Cualquier duda, contactanos.`;

 nexoWA.enviar({ telefono, texto: mensaje });
}

// Portal de cliente final (Fase 6 del sitio web por negocio) -- el
// codigo se genera en el servidor y se regresa en texto plano UNA
// sola vez en esta respuesta; nunca se puede volver a consultar
// despues. El dueno lo comparte el mismo con el cliente (de palabra,
// WhatsApp, impreso), mismo criterio que el recordatorio de arriba.
async function activarPortalCliente() {
 if (!creditoActual) return;

 try {
 const respuesta = await fetch(`/creditos/clientes/${creditoActual.id}/codigo-acceso`, { method: "POST" });
 const datos = await respuesta.json();

 if (!datos.ok) {
 await alertaPOS(datos.error || "No se pudo generar el codigo de acceso.", "Portal del cliente", "alerta");
 return;
 }

 navigator.clipboard?.writeText(datos.codigo).catch(() => {});

 await dialogoPOS({
 tipo: "exito",
 titulo: "Portal activado",
 mensaje: `Codigo para ${creditoActual.nombre}: ${datos.codigo}. Compartelo tu mismo (de palabra, WhatsApp, impreso) para que pueda entrar a su area en tu sitio web -- este codigo solo se muestra una vez. Ya se copio a tu portapapeles.`,
 textoAceptar: "Entendido"
 });

 creditoActual.codigoAccesoActivo = true;
 renderCreditoDetalleExtra();
 } catch (error) {
 await alertaPOS("No se pudo generar el codigo de acceso. Intenta de nuevo.", "Portal del cliente", "alerta");
 }
}

async function desactivarPortalCliente() {
 if (!creditoActual) return;

 const confirmar = await confirmarPOS(
 `Desactivar el portal de ${creditoActual.nombre}? Ya no podra iniciar sesion con su codigo actual.`,
 "Desactivar portal",
 "alerta"
 );
 if (!confirmar) return;

 try {
 const respuesta = await fetch(`/creditos/clientes/${creditoActual.id}/codigo-acceso/revocar`, { method: "POST" });
 const datos = await respuesta.json();

 if (!datos.ok) {
 await alertaPOS(datos.error || "No se pudo desactivar el portal.", "Portal del cliente", "alerta");
 return;
 }

 creditoActual.codigoAccesoActivo = false;
 renderCreditoDetalleExtra();
 alertaPOS("Portal desactivado.", "Portal del cliente", "exito");
 } catch (error) {
 await alertaPOS("No se pudo desactivar el portal. Intenta de nuevo.", "Portal del cliente", "alerta");
 }
}

async function imprimirEstadoCuentaCredito() {
 if (!creditoActual) {
 await alertaPOS("Abre primero la cuenta de un cliente para imprimir su estado de cuenta.", "Estado de cuenta", "info");
 return;
 }

 const negocio =
 configuracionNegocio() || {};

 const saldo =
 Number(creditoActual.saldo || 0);

 const limite =
 Number(creditoActual.limite_credito || 0);

 const disponible =
 limite - saldo;

 const estado =
 saldo > limite && limite > 0
 ? "Excedido"
 : saldo > 0
 ? "Por vencer"
 : "Al corriente";

 const movimientos =
 window.movimientosCreditoActuales || [];

 const filasMovimientos =
 movimientos.map(movimiento => {
 const monto =
 Number(movimiento.monto || 0);

 const fecha =
 new Date(movimiento.fecha).toLocaleDateString("es-MX");

 const tipo =
 movimiento.tipo === "venta" ? "Venta" : "Abono";

 const signo =
 movimiento.tipo === "venta" ? "" : "-";

 return `
 <div style="display:flex;justify-content:space-between;font-size:11px;margin:3px 0;">
 <span>${fecha} ${tipo}</span>
 <span>${signo}${dinero(monto)}</span>
 </div>
 `;
 }).join("");

 const ticket = `
 <div style="text-align:center;">
 <h2>${escaparPOS(negocio.nombre || "Nexo")}</h2>
 <div>Estado de cuenta</div>
 </div>
 <hr>
 <div>Cliente: ${escaparPOS(creditoActual.nombre || "")}</div>
 <div>Fecha: ${new Date().toLocaleDateString("es-MX")}</div>
 <hr>
 <div style="display:flex;justify-content:space-between;"><span>Saldo pendiente</span><span>${dinero(saldo)}</span></div>
 <div style="display:flex;justify-content:space-between;"><span>Limite de credito</span><span>${dinero(limite)}</span></div>
 <div style="display:flex;justify-content:space-between;"><span>Disponible</span><span>${dinero(disponible)}</span></div>
 <div style="display:flex;justify-content:space-between;"><span>Estado</span><span>${estado}</span></div>
 <hr>
 <div style="font-weight:bold;">Movimientos</div>
 ${filasMovimientos || "<div>Sin movimientos registrados</div>"}
 <hr>
 <div style="text-align:center;">Gracias por su preferencia</div>
 `;

 vistaPreviaTicketPOS(ticket, "Estado de cuenta");
}

// Deja editar una compra a credito (cambiar un producto por otro) --
// solo disponible para compras nuevas que ya tienen folio real
// (movimiento.historial_id). Pide PIN de administrador primero, y
// reusa el modal de 2 pasos "Cambiar producto" que ya existe en
// Buscar ticket (ticket-lookup-view.js) en vez de duplicar esa logica.
async function editarCompraCreditoPOS(indice) {
 const movimiento =
 (window.movimientosCreditoActuales || [])[indice];

 if (!movimiento || !movimiento.historial_id) return;

 const pin =
 await pedirPasswordPOS(
 "Ingresa el PIN de un administrador para editar esta compra.",
 "Editar compra"
 );

 if (pin === null || pin === undefined) return;

 if (pinOfflineBloqueado(LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN)) {
 await alertaPOS("Demasiados intentos. Espera unos minutos e intenta de nuevo.", "Editar compra", "peligro");
 return;
 }

 const admin =
 await buscarAdminPorPinLocal(pin);

 if (!admin) {
 await alertaPOS("PIN de administrador incorrecto.", "Editar compra", "peligro");
 return;
 }

 let datos;

 try {
 const respuesta =
 await fetch(`/ventas/${movimiento.historial_id}`);

 datos =
 await respuesta.json();

 if (!respuesta.ok || !datos.ok || !datos.venta) {
 throw new Error("respuesta invalida");
 }
 } catch (error) {
 await alertaPOS("No se pudo cargar la compra.", "Editar compra", "peligro");
 return;
 }

 const productos =
 Array.isArray(datos.venta.productos) ? datos.venta.productos : [];

 const productosConCambio =
 productos.filter(producto => producto.admiteCambios !== false && producto.id);

 if (!productosConCambio.length) {
 await alertaPOS("Esta compra no tiene productos que se puedan cambiar.", "Editar compra", "info");
 return;
 }

 // El modal de "Cambiar producto" (ticket-lookup-view.js) depende de
 // esta variable de modulo -- se puede asignar directo (sin "window.")
 // porque ambos archivos son scripts clasicos que comparten el mismo
 // scope global lexico.
 ventaActualBuscarTicket = datos.venta;

 let productoElegidoId =
 productosConCambio.length === 1 ? Number(productosConCambio[0].id) : null;

 if (!productoElegidoId) {
  const eleccion =
  await abrirFormularioCredito({
  titulo: "Elige el producto a cambiar",
  subtitulo: datos.venta.folio || "",
  campos: [
  {
  nombre: "productoId",
  etiqueta: "Producto",
  tipo: "select",
  opciones: productosConCambio.map(producto => ({
  valor: producto.id,
  etiqueta: `${producto.nombre} x ${producto.cantidad}`
  }))
  }
  ]
  });

  if (!eleccion) return;

  productoElegidoId = Number(eleccion.productoId);
 }

 if (typeof abrirCambioProductoPOS !== "function") return;

 // El cambio ahora es una pantalla propia (Cambios y devoluciones); al terminar se vuelve a la cuenta del cliente.
 const clienteVolver = creditoActual?.id;

 await abrirCambioProductoPOS(productoElegidoId, pin, async () => {
  await mostrarCreditos();
  if (clienteVolver) await abrirCuentaCliente(clienteVolver);
 });
}

// Cancela la compra completa -- reusa el mismo endpoint que ya usa
// "Cancelar venta" en Reportes (POST /ventas/:id/cancelar): regresa el
// stock de cada producto, marca la venta 'cancelada' y quita el cargo
// del saldo del cliente. Antes esta pantalla solo ofrecia "Editar
// compra" (cambiar UN producto por otro) -- no habia forma de cancelar
// la compra completa sin salir a buscarla aparte en Reportes.
async function cancelarCompraCreditoPOS(indice) {
 const movimiento =
 (window.movimientosCreditoActuales || [])[indice];

 if (!movimiento || !movimiento.historial_id) return;

 const datos =
 await abrirFormularioCredito({
 titulo: "Cancelar venta",
 subtitulo: "Regresa el stock de todos los productos al inventario y quita el cargo del saldo del cliente. Necesitas el PIN de un administrador.",
 campos: [
 { nombre: "motivo", etiqueta: "Motivo de la cancelacion", tipo: "text", requerido: true },
 { nombre: "adminPin", etiqueta: "PIN de administrador", tipo: "password", requerido: true }
 ]
 });

 if (!datos) return;

 try {
 const respuesta =
 await fetch(`/ventas/${movimiento.historial_id}/cancelar`, {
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

 await alertaPOS(`Venta ${resultado.folio} cancelada. El stock ya se regreso al inventario.`, "Venta cancelada", "exito");

 if (creditoActual?.id) {
 await abrirCuentaCliente(creditoActual.id);
 }
 } catch (error) {
 await alertaPOS("Error de conexion, intenta de nuevo.", "Cancelar venta", "peligro");
 }
}

function verDetalleVentaCredito(indice) {
 const movimiento =
 (window.movimientosCreditoActuales || [])[indice];

 if (!movimiento) return;

 const productos =
 Array.isArray(movimiento.productos)
 ? movimiento.productos
 : [];

 let modal =
 document.getElementById("modalDetalleVentaCredito");

 if (!modal) {
 modal =
 document.createElement("div");

 modal.id =
 "modalDetalleVentaCredito";

 modal.className =
 "modal-form-credito";

 document.body.appendChild(modal);
 }

 const total =
 productos.reduce(
 (suma, producto) =>
 suma + Number(producto.importe || 0),
 0
 );

 modal.innerHTML = `
 <div class="detalle-venta-card">
 <div class="detalle-venta-header">
 <button type="button" class="btn-regresar-detalle-credito" onclick="cerrarDetalleVentaCredito()">Regresar</button>
 <div>
 <h2>Detalle de venta ${escaparPOS(movimiento.referencia || "")}</h2>
 <p>${new Date(movimiento.fecha).toLocaleDateString("es-MX")}</p>
 </div>
 </div>

 <div class="detalle-venta-resumen">
 <div>
 <span>Total de la venta</span>
 <strong>${dinero(movimiento.monto || total)}</strong>
 </div>
 <div>
 <span>Productos</span>
 <strong>${productos.length}</strong>
 </div>
 </div>

 <table class="tabla-detalle-venta">
 <thead>
 <tr>
 <th>Cantidad</th>
 <th>Producto</th>
 <th>Precio unitario</th>
 <th>Importe</th>
 </tr>
 </thead>
 <tbody>
 ${productos.map(producto => `
 <tr>
 <td>${producto.cantidad || 1}</td>
 <td>${escaparPOS(producto.nombre || "Producto")}</td>
 <td>${dinero(producto.precio || 0)}</td>
 <td>${dinero(producto.importe || 0)}</td>
 </tr>
 `).join("")}
 </tbody>
 </table>
 </div>
 `;

 modal.style.display =
 "flex";
}

function cerrarDetalleVentaCredito() {
 const modal =
 document.getElementById("modalDetalleVentaCredito");

 if (modal) {
 modal.style.display = "none";
 }
}

function abrirFormularioCredito(configuracion) {
 const modal =
 document.getElementById(
 "modalFormularioCredito"
 );

 const titulo =
 document.getElementById(
 "formCreditoTitulo"
 );

 const subtitulo =
 document.getElementById(
 "formCreditoSubtitulo"
 );

 const campos =
 document.getElementById(
 "formCreditoCampos"
 );

 titulo.textContent =
 configuracion.titulo;

 subtitulo.textContent =
 configuracion.subtitulo || "";

 campos.innerHTML =
 configuracion.campos.map(campo => `
 <label>
 <span>${campo.etiqueta}</span>
 ${
 campo.tipo === "select"
 ? `<select id="creditoCampo_${campo.nombre}" ${campo.requerido ? "required" : ""}>
 ${(campo.opciones || []).map(opcion => `
 <option value="${opcion.valor}" ${String(opcion.valor) === String(campo.valor ?? "") ? "selected" : ""}>
 ${opcion.etiqueta}
 </option>
 `).join("")}
 </select>`
 : `<input
 id="creditoCampo_${campo.nombre}"
 type="${campo.tipo || "text"}"
 placeholder="${campo.placeholder || ""}"
 value="${campo.valor || ""}"
 ${campo.min !== undefined ? `min="${campo.min}"` : ""}
 ${campo.requerido ? "required" : ""}
 >`
 }
 </label>
 `).join("");

 campos.onsubmit = event => {
  event.preventDefault();
  guardarFormularioCredito();
 };

 campos.onkeydown = event => {
  if (event.key !== "Enter") return;
  if (event.target?.tagName === "TEXTAREA") return;

  event.preventDefault();
  guardarFormularioCredito();
 };

 modal.style.display = "flex";

 setTimeout(() => {
 const primerCampo =
 campos.querySelector("select, input");

 if (!primerCampo) return;

 primerCampo.focus();

 if (
 primerCampo.tagName === "INPUT" &&
 typeof primerCampo.setSelectionRange === "function"
 ) {
  const final =
  primerCampo.value.length;

  primerCampo.setSelectionRange(final, final);
 }
 }, 50);

 return new Promise(resolve => {
 resolverFormularioCredito = {
 resolve,
 campos: configuracion.campos
 };
 });
}

function cerrarFormularioCredito() {
 const modal =
 document.getElementById(
 "modalFormularioCredito"
 );

 modal.style.display = "none";

 if (resolverFormularioCredito) {
 resolverFormularioCredito.resolve(null);
 resolverFormularioCredito = null;
 }
}

function guardarFormularioCredito() {
 if (!resolverFormularioCredito) return;

 const datos = {};

 for (const campo of resolverFormularioCredito.campos) {
 const input =
 document.getElementById(
 `creditoCampo_${campo.nombre}`
 );

 const valor =
 input.value.trim();

 if (campo.requerido && !valor) {
 input.focus();
 return;
 }

 datos[campo.nombre] =
 campo.tipo === "number"
 ? Number(valor || 0)
 : valor;
 }

 const resolver =
 resolverFormularioCredito.resolve;

 resolverFormularioCredito = null;

 document.getElementById(
 "modalFormularioCredito"
 ).style.display = "none";

 resolver(datos);
}

async function abrirNuevoClienteCredito(prellenado = {}) {
 const datos =
 await abrirFormularioCredito({
 titulo: "Nuevo cliente",
 subtitulo: prellenado.nombre ? "Nexo prellenó estos datos -- revisalos antes de guardar" : "Agrega una cuenta de credito",
 campos: [
 {
 nombre: "nombre",
 etiqueta: "Nombre del cliente",
 placeholder: "Ej. Constructora Lopez",
 valor: prellenado.nombre || "",
 requerido: true
 },
 {
 nombre: "telefono",
 etiqueta: "Telefono",
 placeholder: "Ej. 498 000 0000",
 valor: prellenado.telefono || ""
 },
 {
 nombre: "limiteCredito",
 etiqueta: "Limite de credito",
 tipo: "number",
 placeholder: "0",
 valor: String(prellenado.limiteCredito || 0),
 min: 0
 },
 {
 nombre: "diasCredito",
 etiqueta: "Plazo (dias)",
 tipo: "number",
 placeholder: "15",
 valor: String(prellenado.diasCredito || 15),
 min: 1
 },
 {
 nombre: "nivelPrecioPreferido",
 etiqueta: "Precio con el que siempre compra",
 tipo: "select",
 valor: "",
 opciones: [
 { valor: "", etiqueta: "Sin preferencia -- usar el precio activo en el POS" },
 { valor: "publico", etiqueta: "Publico" },
 { valor: "mayoreo", etiqueta: "Medio mayoreo" },
 { valor: "distribuidor", etiqueta: "Mayoreo / distribuidor" }
 ]
 }
 ]
 });

 if (!datos) return;

 const payloadCliente = {
 nombre: datos.nombre,
 telefono: datos.telefono,
 limiteCredito: datos.limiteCredito,
 diasCredito: datos.diasCredito || 15,
 nivelPrecioPreferido: datos.nivelPrecioPreferido || null
 };

 let respuesta;
 let clienteOffline = false;

 try {
 respuesta =
 await fetch(
 "/creditos/clientes",
 {
 method: "POST",
 headers: {
 "Content-Type":
 "application/json"
 },
 body: JSON.stringify(payloadCliente)
 }
 );
 } catch (error) {
 const idLocal =
 -Date.now();

 const offline =
 await registrarCambioCatalogoOfflineDesktopPOS(
 "cliente_credito_creado",
 "cliente_credito",
 "",
 {
 ...payloadCliente,
 clienteId: null,
 localId: idLocal,
 errorConexion: error.message
 }
 );

 if (!offline.offlineDisponible || !offline.ok) {
 alert("No se pudo crear el cliente");
 return;
 }

 clientesCredito = [
 {
 id: idLocal,
 nombre: payloadCliente.nombre,
 telefono: payloadCliente.telefono,
 limite_credito: payloadCliente.limiteCredito || 0,
 fecha_vencimiento: payloadCliente.fechaVencimiento || null,
 saldo: 0,
 created_at: new Date().toISOString(),
 pendienteSync: true
 },
 ...clientesCredito
 ];

 clienteOffline = true;
 }

 if (!clienteOffline && !respuesta.ok) {
 alert("No se pudo crear el cliente");
 return;
 }

 if (clienteOffline) {
 await guardarCatalogosLocalesDesktopPOS();
 renderCreditos({
 clientes: clientesCredito,
 total: clientesCredito.reduce((suma, cliente) => suma + Number(cliente.saldo || 0), 0),
 clientesConAdeudo: clientesCredito.filter(cliente => Number(cliente.saldo || 0) > 0).length
 });
 await alertaPOS("Cliente guardado offline. Se sincronizara cuando vuelva el internet.", "Cliente offline", "exito");
 } else {
 const datosCreados = await respuesta.json().catch(() => null);
 await cargarCreditos();
 if (datosCreados?.tokenAceptacion) {
 await mostrarModalAcuerdoPendientePOS(datosCreados);
 }
 }
}

// El cliente nace en PENDIENTE_DE_ACEPTACION (ver diseno del Acuerdo de
// Credito) -- no puede comprar a credito hasta aceptar. Este modal le
// da al empleado dos caminos: mostrar el QR para que el cliente lo
// escanee con su propio telefono (recomendado, mas privado), o
// aceptarlo ahi mismo en la pantalla del negocio si el cliente no trae
// celular. No se cierra solo -- el empleado decide cuando terminar.
function mostrarModalAcuerdoPendientePOS(datosCreados) {
	return new Promise(resolver => {
		const token = datosCreados.tokenAceptacion;
		const clienteId = datosCreados.cliente?.id;
		const overlay = document.createElement("div");
		overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;";
		overlay.innerHTML = `
			<div style="background:var(--pos-sale-card,#fff);color:var(--pos-sale-text,#101828);border-radius:18px;max-width:380px;width:100%;padding:24px;text-align:center;font-family:inherit;">
				<h3 style="margin:0 0 6px;">Falta un paso</h3>
				<p style="margin:0 0 16px;font-size:14px;color:var(--pos-sale-muted,#667085);">El credito de <strong>${escaparPOS(datosCreados.cliente?.nombre || "")}</strong> queda pendiente hasta que acepte sus condiciones. Que escanee este codigo con su telefono:</p>
				<img src="/acuerdo/${encodeURIComponent(token)}/qr.png" alt="Codigo QR del acuerdo de credito" style="width:220px;height:220px;margin:0 auto 16px;display:block;border-radius:12px;border:1px solid var(--pos-sale-line,#e5e7eb);">
				<a href="/acuerdo/${encodeURIComponent(token)}" target="_blank" rel="noopener" style="display:block;font-size:13px;margin-bottom:16px;">Ver condiciones completas</a>
				<button type="button" id="btnAcuerdoPresencialPOS" style="width:100%;padding:12px;border-radius:12px;border:none;background:var(--pos-sale-brand,#0d6efd);color:#fff;font-weight:600;margin-bottom:8px;">No trae celular -- ya lo leyo, acepta aqui mismo</button>
				<button type="button" id="btnAcuerdoCerrarPOS" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--pos-sale-line,#e5e7eb);background:transparent;color:inherit;">Listo, ya se lo mostre</button>
			</div>
		`;
		document.body.appendChild(overlay);

		function cerrar() {
			overlay.remove();
			resolver();
		}

		overlay.querySelector("#btnAcuerdoCerrarPOS").addEventListener("click", cerrar);
		overlay.querySelector("#btnAcuerdoPresencialPOS").addEventListener("click", async () => {
			const confirmado = clienteId && await confirmarPOS("Confirma que el cliente ya leyo las condiciones y acepta el credito aqui mismo, en esta pantalla.", "Aceptar en el mostrador");
			if (!confirmado) return;
			try {
				const respuesta = await fetch(`/creditos/clientes/${clienteId}/acuerdo/aceptar-presencial`, { method: "POST" });
				const resultado = await respuesta.json().catch(() => ({}));
				if (respuesta.ok && resultado.ok) {
					await alertaPOS("Credito activado -- ya puede comprar a credito.", "Aceptado", "exito");
					await cargarCreditos();
				} else {
					await alertaPOS(resultado.error || "No se pudo aceptar.", "Aceptar credito", "peligro");
				}
			} catch (error) {
				await alertaPOS("Error de conexion, intenta de nuevo.", "Aceptar credito", "peligro");
			}
			cerrar();
		});
	});
}

// El abono (ventana, ticket y reimpresion) vive en abono-credito.js.

async function registrarCargoCredito() {
 if (!(await validarOperacionLicenciaNexoPOS("un cargo a credito"))) return;

 if (!creditoActual) {
 alert(
 "Primero abre la cuenta de un cliente."
 );
 return;
 }

 const datos =
 await abrirFormularioCredito({
 titulo: "Registrar cargo",
 subtitulo: creditoActual.nombre,
 campos: [
 {
 nombre: "monto",
 etiqueta: "Monto del cargo",
 tipo: "number",
 placeholder: "0",
 valor: "0",
 min: 1,
 requerido: true
 },
 {
 nombre: "concepto",
 etiqueta: "Concepto",
 placeholder: "Venta a credito",
 valor: "Venta a credito"
 }
 ]
 });

 if (!datos) return;

 const monto =
 Number(datos.monto);

 if (monto <= 0) return;

 const concepto =
 datos.concepto ||
 "Venta a credito";

 async function enviarCargoManual(adminPin) {
 const cuerpo = {
 monto,
 concepto,
 productos: [],
 idempotencyKey: crearEventIdPOS("cargo-manual")
 };

 if (adminPin) cuerpo.adminPin = adminPin;

 return fetch(
 `/creditos/clientes/${creditoActual.id}/cargos`,
 {
 method: "POST",
 headers: {
 "Content-Type":
 "application/json"
 },
 body: JSON.stringify(cuerpo)
 }
 );
 }

 let respuesta =
 await enviarCargoManual();

 if (!respuesta.ok) {
 const cuerpoError =
 await respuesta.clone().json().catch(() => null);

 if (cuerpoError?.excedeLimiteCredito) {
 const pinDatos =
 await abrirFormularioCredito({
 titulo: "Autorizacion requerida",
 subtitulo: cuerpoError.error,
 campos: [{
 nombre: "adminPin",
 etiqueta: "PIN de administrador",
 tipo: "password",
 requerido: true
 }]
 });

 if (!pinDatos) return;

 respuesta = await enviarCargoManual(pinDatos.adminPin);
 }
 }

 if (!respuesta.ok) {
 const cuerpoError =
 await respuesta.json().catch(() => null);

 alert(cuerpoError?.error || "No se pudo registrar el cargo");
 return;
 }

 await cargarCreditos();
 await abrirCuentaCreditoDetalle(creditoActual.id);
}

function verTodosCreditos() {
 cargarCreditos();
}

async function mostrarClientes() {
 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
 document.getElementById("pantallaClientes").style.display = "block";

 await cargarCreditos();
 renderClientes();
}

function clientesFiltrados() {
 const texto =
 (document.getElementById("buscarClientes")?.value || "")
 .toLowerCase()
 .trim();

 if (!texto) return clientesCredito;

 return clientesCredito.filter(cliente =>
 String(cliente.nombre || "").toLowerCase().includes(texto)
 ||
 String(cliente.telefono || "").toLowerCase().includes(texto)
 ||
 String(cliente.saldo || "").toLowerCase().includes(texto)
 );
}

function buscarClientes() {
 renderClientes();
}

function renderClientes() {
 const tabla =
 document.getElementById("tablaClientes");

 if (!tabla) return;

 const clientes =
 clientesFiltrados();

 const total =
 clientesCredito.reduce(
 (suma, cliente) =>
 suma + Number(cliente.saldo || 0),
 0
 );

 document.getElementById("clientesTotal").textContent =
 clientesCredito.length;

 document.getElementById("clientesConAdeudo").textContent =
 clientesCredito.filter(
 cliente =>
 Number(cliente.saldo || 0) > 0
 ).length;

 document.getElementById("clientesCreditoTotal").textContent =
 dinero(total);

 window.actualizarPanelMonederoPOS?.();

 if (clientes.length === 0) {
 tabla.innerHTML = `
 <tr>
 <td colspan="7" class="clientes-vacio">
 No hay clientes para mostrar.
 </td>
 </tr>
 `;
 return;
 }

 tabla.innerHTML =
 clientes.map(cliente => {
 const saldo =
 Number(cliente.saldo || 0);

 return `
 <tr>
 <td>
 <strong>${cliente.nombre}</strong>
 <span>Cliente desde ${
 new Date(cliente.created_at)
 .toLocaleDateString("es-MX")
 }</span>
 </td>
 <td>${cliente.telefono || "-"}</td>
 <td class="${saldo > 0 ? "cliente-saldo-rojo" : "cliente-saldo-ok"}">
 ${dinero(saldo)}
 </td>
 <td class="col-monedero" data-monedero-cliente="${cliente.id}" data-monedero-forma="celda"></td>
 <td>${dinero(cliente.limite_credito || 0)}</td>
 <td>
 <span class="estado-cliente ${saldo > 0 ? "adeudo" : "ok"}">
 ${saldo > 0 ? "Con adeudo" : "Al corriente"}
 </span>
 </td>
 <td class="acciones-clientes">
 <button onclick="verCreditoDesdeClientes(${cliente.id})">
 Cuenta
 </button>
 <button onclick="editarClienteCredito(${cliente.id})">
 Editar
 </button>
 <button class="accion-peligro" onclick="desactivarClienteCredito(${cliente.id})">
 Baja
 </button>
 </td>
 </tr>
 `;
 }).join("");

 if (typeof monederoPOS !== "undefined") monederoPOS.pintarSaldos(tabla);
}

async function verCreditoDesdeClientes(id) {
 await abrirCreditos();
 await abrirCuentaCreditoDetalle(id);
}

async function editarClienteCredito(id) {
 const cliente =
 clientesCredito.find(
 item =>
 Number(item.id) === Number(id)
 );

 if (!cliente) return;

 const datos =
 await abrirFormularioCredito({
 titulo: "Editar cliente",
 subtitulo: "Actualiza los datos de credito",
 campos: [
 {
 nombre: "nombre",
 etiqueta: "Nombre del cliente",
 valor: cliente.nombre,
 requerido: true
 },
 {
 nombre: "telefono",
 etiqueta: "Telefono",
 valor: cliente.telefono || ""
 },
 {
 nombre: "limiteCredito",
 etiqueta: "Limite de credito",
 tipo: "number",
 valor: cliente.limite_credito || 0
 },
 {
 nombre: "nivelPrecioPreferido",
 etiqueta: "Precio con el que siempre compra",
 tipo: "select",
 valor: cliente.nivel_precio_preferido || "",
 opciones: [
 { valor: "", etiqueta: "Sin preferencia -- usar el precio activo en el POS" },
 { valor: "publico", etiqueta: "Publico" },
 { valor: "mayoreo", etiqueta: "Medio mayoreo" },
 { valor: "distribuidor", etiqueta: "Mayoreo / distribuidor" }
 ]
 }
 ]
 });

 if (!datos) return;

 let respuesta;
 let clienteOffline = false;

 try {
 respuesta =
 await fetch(
 `/creditos/clientes/${id}`,
 {
 method: "PUT",
 headers: {
 "Content-Type": "application/json"
 },
 body: JSON.stringify(datos)
 }
 );
 } catch (error) {
 const offline =
 await registrarCambioCatalogoOfflineDesktopPOS(
 "cliente_credito_actualizado",
 "cliente_credito",
 id,
 {
 ...datos,
 clienteId: id,
 errorConexion: error.message
 }
 );

 if (!offline.offlineDisponible || !offline.ok) {
 alert("No se pudo editar el cliente");
 return;
 }

 clientesCredito =
 clientesCredito.map(item =>
 Number(item.id) === Number(id)
 ? {
 ...item,
 nombre: datos.nombre,
 telefono: datos.telefono,
 limite_credito: datos.limiteCredito,
 fecha_vencimiento: datos.fechaVencimiento || null,
 pendienteSync: true
 }
 : item
 );

 clienteOffline = true;
 }

 if (!clienteOffline && !respuesta.ok) {
 alert("No se pudo editar el cliente");
 return;
 }

 if (clienteOffline) {
 await guardarCatalogosLocalesDesktopPOS();
 } else {
 await cargarCreditos();
 }

 if (document.getElementById("pantallaClientes")?.style.display === "block") {
 renderClientes();
 }

 if (document.getElementById("pantallaCreditos")?.style.display === "block") {
 if (creditoActual && Number(creditoActual.id) === Number(id)) {
 await abrirCuentaCreditoDetalle(id);
 } else {
 renderCreditos(datosCreditosActuales || {});
 }
 }
}

async function desactivarClienteCredito(id) {
 const cliente =
 clientesCredito.find(
 item =>
 Number(item.id) === Number(id)
 );

 if (!cliente) return;

 const confirmar =
 await confirmarPOS(
 `Dar de baja a ${cliente.nombre}?`,
 "Baja de cliente",
 "peligro"
 );

 if (!confirmar) return;

 let respuesta;
 let clienteOffline = false;

 try {
 respuesta =
 await fetch(
 `/creditos/clientes/${id}`,
 {
 method: "DELETE"
 }
 );
 } catch (error) {
 const offline =
 await registrarCambioCatalogoOfflineDesktopPOS(
 "cliente_credito_eliminado",
 "cliente_credito",
 id,
 {
 clienteId: id,
 errorConexion: error.message
 }
 );

 if (!offline.offlineDisponible || !offline.ok) {
 alert("No se pudo dar de baja el cliente");
 return;
 }

 clientesCredito =
 clientesCredito.filter(item => Number(item.id) !== Number(id));

 clienteOffline = true;
 }

 if (!clienteOffline && !respuesta.ok) {
 alert("No se pudo dar de baja el cliente");
 return;
 }

 if (clienteOffline) {
 await guardarCatalogosLocalesDesktopPOS();
 } else {
 await cargarCreditos();
 }

 if (document.getElementById("pantallaClientes")?.style.display === "block") {
 renderClientes();
 }

 if (document.getElementById("pantallaCreditos")?.style.display === "block") {
 if (creditoActual && Number(creditoActual.id) === Number(id)) {
 creditoActual = null;
 regresarListaCreditos();
 }

 renderCreditos(datosCreditosActuales || {});
 }
}

// Condiciones que el negocio ofrece (§6h del diseno del Acuerdo de
// Credito): plazos, si pide identificacion/domicilio, y la politica
// que se congela dentro de cada acuerdo nuevo que se genere. Modal
// propio (no el formulario generico de credito, que solo maneja
// texto/numero/select de un cliente, no listas ni texto largo).
async function abrirConfiguracionCreditoNegocio() {
	let configuracion;
	try {
		const respuesta = await fetch("/negocio-actual/configuracion-credito");
		const datos = await respuesta.json();
		if (!datos.ok) throw new Error(datos.error || "No se pudo cargar");
		configuracion = datos.configuracion;
	} catch (error) {
		await alertaPOS("No se pudo cargar la configuracion de credito.", "Configurar credito", "peligro");
		return;
	}

	const overlay = document.createElement("div");
	overlay.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto;";
	overlay.innerHTML = `
		<div style="background:var(--pos-sale-card,#fff);color:var(--pos-sale-text,#101828);border-radius:18px;max-width:420px;width:100%;padding:24px;max-height:90vh;overflow:auto;">
			<h3 style="margin:0 0 4px;">Configurar credito</h3>
			<p style="margin:0 0 16px;font-size:13px;color:var(--pos-sale-muted,#667085);">Esto es lo que ofreces -- el limite y plazo definitivo de cada cliente lo sigues decidiendo tu al aprobar o dar de alta.</p>
			<label style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Plazos que ofreces (dias, separados por coma)</label>
			<input id="configCreditoPlazos" type="text" placeholder="15, 30, 60" value="${escaparPOS((configuracion.plazosDisponibles || []).join(", "))}" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--pos-sale-line,#e5e7eb);margin-bottom:14px;">
			<label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-bottom:10px;"><input type="checkbox" id="configCreditoIdentificacion" ${configuracion.requiereIdentificacion ? "checked" : ""}> Pedir identificacion oficial en la solicitud en linea</label>
			<label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-bottom:14px;"><input type="checkbox" id="configCreditoDomicilio" ${configuracion.requiereDomicilio ? "checked" : ""}> Pedir domicilio en la solicitud en linea</label>
			<label style="display:flex;gap:8px;align-items:flex-start;font-size:14px;margin-bottom:4px;"><input type="checkbox" id="configCreditoExigirAceptacion" style="margin-top:3px;" ${configuracion.exigirAceptacionAcuerdo ? "checked" : ""}> <span>Pedir que el cliente acepte las condiciones antes de comprar a credito</span></label>
			<p style="margin:0 0 14px 26px;font-size:12px;color:var(--pos-sale-muted,#667085);">Apagado (lo normal): le das credito al cliente y ya. Encendido: el cliente tiene que escanear un QR con su celular, o aceptar en la pantalla, y hasta entonces no puede comprar a credito.</p>
			<label style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Politica (se incluye en cada acuerdo que se genere)</label>
			<textarea id="configCreditoPolitica" rows="4" placeholder="Ej. El credito queda sujeto a aprobacion. Pagos atrasados pueden afectar tu limite futuro." style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--pos-sale-line,#e5e7eb);margin-bottom:16px;font-family:inherit;">${escaparPOS(configuracion.politicaTexto || "")}</textarea>
			<button type="button" id="configCreditoGuardarBtn" style="width:100%;padding:12px;border-radius:12px;border:none;background:var(--pos-sale-brand,#0d6efd);color:#fff;font-weight:600;margin-bottom:8px;">Guardar</button>
			<button type="button" id="configCreditoCerrarBtn" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--pos-sale-line,#e5e7eb);background:transparent;color:inherit;">Cancelar</button>
		</div>
	`;
	document.body.appendChild(overlay);

	overlay.querySelector("#configCreditoCerrarBtn").addEventListener("click", () => overlay.remove());
	overlay.querySelector("#configCreditoGuardarBtn").addEventListener("click", async function() {
		this.disabled = true;
		const plazosDisponibles = overlay.querySelector("#configCreditoPlazos").value
			.split(",")
			.map(texto => parseInt(texto.trim(), 10))
			.filter(numero => Number.isInteger(numero) && numero > 0);

		if (plazosDisponibles.length === 0) {
			await alertaPOS("Escribe al menos un plazo valido, ej. 15, 30, 60.", "Configurar credito", "peligro");
			this.disabled = false;
			return;
		}

		try {
			const respuesta = await fetch("/negocio-actual/configuracion-credito", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					plazosDisponibles,
					requiereIdentificacion: overlay.querySelector("#configCreditoIdentificacion").checked,
					requiereDomicilio: overlay.querySelector("#configCreditoDomicilio").checked,
					politicaTexto: overlay.querySelector("#configCreditoPolitica").value,
					exigirAceptacionAcuerdo: overlay.querySelector("#configCreditoExigirAceptacion").checked
				})
			});
			const resultado = await respuesta.json();
			if (!resultado.ok) throw new Error(resultado.error || "No se pudo guardar");
			overlay.remove();
			await alertaPOS("Configuracion de credito guardada.", "Configurar credito", "exito");
		} catch (error) {
			await alertaPOS(error.message || "No se pudo guardar. Intenta de nuevo.", "Configurar credito", "peligro");
			this.disabled = false;
		}
	});
}
