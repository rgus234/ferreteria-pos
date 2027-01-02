// Billetes rapidos al cobrar en efectivo: el total exacto y los montos redondos con los que normalmente pagan.
function montosBilletesPOS(total) {
 const exacto = Math.round(Number(total || 0) * 100) / 100;
 const arriba = paso => Math.ceil(exacto / paso) * paso;
 const montos = [arriba(50), arriba(100), arriba(100) + 100, arriba(500), arriba(1000)].filter(monto => monto > exacto);
 return [exacto, ...[...new Set(montos)].sort((a, b) => a - b)];
}

/* Modal de confirmacion de metodo de pago (Efectivo/Tarjeta/Transferencia/Credito/Mixto),
   navegable con las flechas del teclado. Reemplaza al viejo fase7-pagos.js (que
   interceptaba window.fetch/window.cobrar desde afuera y causaba el bug del doble
   Enter) -- esta version es una funcion nativa que cobrarInternoPOS() llama y espera,
   sin monkeypatching. Reusa las clases CSS de pos-payment-modal.css (ya existian,
   dejadas del sistema viejo). */

function datosTransferenciaPOS() {
 const config = (typeof configuracionNegocio === "function" ? configuracionNegocio() : null) || {};
 const titular = (config.transferTitular || "").trim();
 const banco = (config.transferBanco || "").trim();
 const cuenta = (config.transferCuenta || "").trim();

 return titular || banco || cuenta ? { config, titular, banco, cuenta } : null;
}

// Ticket chico para que el cliente haga la transferencia: no es comprobante de compra.
function htmlDatosTransferencia(datos, total) {
 const { config, titular, banco, cuenta } = datos;
 const renglon = (etiqueta, valor, grande) => valor
 ? `<div style="margin-top:8px;"><div style="font-size:11px;">${etiqueta}</div><div style="font-size:${grande ? 17 : 14}px;font-weight:bold;word-break:break-all;">${escaparPOS(valor)}</div></div>`
 : "";

 return `
 <div style="width:300px;font-family:monospace;padding:12px 8px;color:#000;text-align:center;">
  ${config.logo && config.mostrarLogoTicket !== false ? `<img src="${config.logo}" style="width:58px;height:58px;object-fit:contain;border-radius:10px;margin-bottom:8px;">` : ""}
  <h2 style="margin:0;font-size:18px;text-transform:uppercase;">${escaparPOS(config.ticketNombre || config.nombre || "")}</h2>
  <div style="font-size:12px;font-weight:bold;margin-top:4px;">DATOS PARA TRANSFERENCIA</div>
  <hr>
  ${renglon("A nombre de", titular)}
  ${renglon("Banco", banco)}
  ${renglon("CLABE / cuenta", cuenta, true)}
  ${renglon("Total a transferir", dinero(total), true)}
  <hr>
  <div style="font-size:11px;">Esto no es un comprobante de compra.</div>
 </div>`;
}

function renderNotaTransferencia(total) {
 const datos = datosTransferenciaPOS();

 if (!datos) {
  return `<div class="metodo-pago-nota">Se registra el total (${dinero(total)}) como pagado por transferencia. Configura los datos de tu cuenta en Configuracion &gt; Empresa para que aparezcan aqui.</div>`;
 }

 const { titular, banco, cuenta } = datos;

 return `
 <div class="metodo-pago-transferencia">
  <span class="metodo-pago-transferencia-titulo">Datos para la transferencia (${dinero(total)})</span>
  ${titular ? `<div><span>Titular</span><strong>${escaparPOS(titular)}</strong></div>` : ""}
  ${banco ? `<div><span>Banco</span><strong>${escaparPOS(banco)}</strong></div>` : ""}
  ${cuenta ? `<div><span>CLABE / cuenta</span><strong>${escaparPOS(cuenta)}</strong></div>` : ""}
  <button type="button" class="metodo-pago-imprimir-datos" data-accion="imprimir-datos">Imprimir estos datos</button>
  <small>Cobra hasta que veas que la transferencia ya llegó.</small>
 </div>
 `;
}

async function pedirMetodoPagoPOS(total, opciones = {}) {
 const metodos = ["efectivo", "tarjeta", "transferencia", "credito", "mixto"].filter(m => m !== "credito" || !window.piezasNegocio || window.piezasNegocio.activa("fiado"));

 const etiquetas = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  credito: typeof perfilEsSimple === "function" && perfilEsSimple() ? "Fiado" : "Credito",
  mixto: "Mixto"
 };

 const num = valor => Number.isFinite(Number(valor)) ? Number(valor) : 0;

 let indice =
 metodos.indexOf(opciones.metodoInicial) >= 0
 ? metodos.indexOf(opciones.metodoInicial)
 : 0;

 let recibidoEfectivo =
 opciones.recibidoInicial != null && Number(opciones.recibidoInicial) > 0
 ? String(opciones.recibidoInicial)
 : "";

 let pagosMixtos = {
 efectivo: "",
 tarjeta: "",
 transferencia: "",
 credito: ""
 };

 // "Ticket: Si / No": arranca en Si; arriba y abajo lo cambian (izquierda y derecha cambian el metodo).
 let conTicket = true;
 const negocioCobro = (typeof configuracionNegocio === "function" ? configuracionNegocio() : null) || {};
 const preguntaTicket = negocioCobro.imprimirAutomatico !== false;

 // Al elegir Transferencia se pregunta una sola vez si se imprimen los datos de la cuenta.
 let yaPreguntoDatos = false;
 let preguntandoDatos = false;

 return new Promise(resolve => {
 let modal =
 document.getElementById("modalMetodoPagoPOS");

 if (!modal) {
 modal = document.createElement("div");
 modal.id = "modalMetodoPagoPOS";
 modal.className = "modal-personalizado modal-metodo-pago";
 document.body.appendChild(modal);
 }

 let cerrado = false;

 const cerrar = valor => {
 if (cerrado) return;
 cerrado = true;
 modal.style.display = "none";
 modal.innerHTML = "";
 document.removeEventListener("keydown", manejarTeclado, true);
 resolve(valor && preguntaTicket && !valor.accion ? { ...valor, imprimirTicket: conTicket } : valor);
 };

 const tocaPreguntarDatos = () =>
 metodos[indice] === "transferencia" && !yaPreguntoDatos && Boolean(datosTransferenciaPOS());

 const preguntarDatos = () => {
 yaPreguntoDatos = true;
 preguntandoDatos = true;
 render();
 };

 const imprimirDatos = async () => {
 const datos = datosTransferenciaPOS();
 if (datos) await imprimirTicketPOS(htmlDatosTransferencia(datos, total), null, { abrirCajon: false, manual: true });
 };

 const responderDatos = imprimir => {
 if (!preguntandoDatos) return;
 preguntandoDatos = false;
 render();
 if (imprimir) imprimirDatos();
 };

 const aceptar = async () => {
 const metodo = metodos[indice];

 if (tocaPreguntarDatos()) {
 preguntarDatos();
 return;
 }

 if (metodo === "credito") {
 cerrar({ accion: "credito" });
 return;
 }

 if (metodo === "mixto") {
 const pagos = {
 efectivo: num(pagosMixtos.efectivo),
 tarjeta: num(pagosMixtos.tarjeta),
 transferencia: num(pagosMixtos.transferencia),
 credito: num(pagosMixtos.credito)
 };

 const recibido =
 pagos.efectivo + pagos.tarjeta + pagos.transferencia + pagos.credito;

 if (recibido < total) {
 await alertaPOS(
 `Faltan ${(total - recibido).toFixed(2)} para completar el pago mixto.`,
 "Pago incompleto",
 "alerta"
 );
 return;
 }

 cerrar({
 metodoPago: "mixto",
 pagos,
 recibido,
 cambio: Math.max(0, recibido - total)
 });
 return;
 }

 if (metodo === "efectivo") {
 const recibido = num(recibidoEfectivo);

 if (recibido < total) {
 await alertaPOS(
 `Faltan ${(total - recibido).toFixed(2)} para completar la venta.`,
 "Dinero insuficiente",
 "alerta"
 );
 return;
 }

 cerrar({
 metodoPago: "efectivo",
 pagos: { efectivo: total, tarjeta: 0, transferencia: 0, credito: 0 },
 recibido,
 cambio: recibido - total
 });
 return;
 }

 cerrar({
 metodoPago: metodo,
 pagos: {
 efectivo: 0,
 tarjeta: metodo === "tarjeta" ? total : 0,
 transferencia: metodo === "transferencia" ? total : 0,
 credito: 0
 },
 recibido: total,
 cambio: 0
 });
 };

 const ponerTicket = valor => {
 conTicket = valor;
 modal.querySelectorAll("[data-ticket]").forEach(boton => {
 const marcado = (boton.dataset.ticket === "si") === valor;
 boton.classList.toggle("activo", marcado);
 boton.setAttribute("aria-checked", String(marcado));
 });
 };

 const mover = paso => {
 indice = (indice + paso + metodos.length) % metodos.length;
 render();
 };

 const actualizarVistaEnVivo = () => {
 if (metodos[indice] === "efectivo") {
 const cambioEl = modal.querySelector("#modalPagoCambioEfectivo");
 if (cambioEl) cambioEl.textContent = dinero(Math.max(0, num(recibidoEfectivo) - total));
 modal.querySelectorAll("[data-billete]").forEach(boton => boton.classList.toggle("activo", Number(boton.dataset.billete) === num(recibidoEfectivo)));
 }

 if (metodos[indice] === "mixto") {
 const suma =
 num(pagosMixtos.efectivo) + num(pagosMixtos.tarjeta) +
 num(pagosMixtos.transferencia) + num(pagosMixtos.credito);

 const falta = Math.max(0, total - suma);
 const cambio = Math.max(0, suma - total);

 const etiquetaEl = modal.querySelector("#modalPagoMixtoEtiqueta");
 const valorEl = modal.querySelector("#modalPagoMixtoValor");

 if (etiquetaEl) etiquetaEl.textContent = falta > 0 ? "Falta" : "Cambio";
 if (valorEl) valorEl.textContent = dinero(falta > 0 ? falta : cambio);
 }
 };

 const render = () => {
 if (preguntandoDatos) {
 modal.innerHTML = `
 <div class="modal-card metodo-pago-card metodo-pago-pregunta">
 <h4>¿Imprimir los datos para transferir?</h4>
 <p>Sale un ticket chico con la cuenta y el total (${dinero(total)}) para dárselo al cliente.</p>
 <div class="modal-actions-row">
 <button type="button" data-datos="no">No</button>
 <button type="button" class="btn-principal" data-datos="si">Sí, imprimir</button>
 </div>
 </div>`;
 modal.style.display = "flex";
 modal.querySelectorAll("[data-datos]").forEach(boton => {
 boton.onclick = () => responderDatos(boton.dataset.datos === "si");
 });
 modal.querySelector('[data-datos="si"]').focus();
 return;
 }

 const metodo = metodos[indice];
 const esEfectivo = metodo === "efectivo";
 const esMixto = metodo === "mixto";
 const esCredito = metodo === "credito";
 const esTransferencia = metodo === "transferencia";

 const cambioEfectivo =
 Math.max(0, num(recibidoEfectivo) - total);

 const sumaMixta =
 num(pagosMixtos.efectivo) + num(pagosMixtos.tarjeta) +
 num(pagosMixtos.transferencia) + num(pagosMixtos.credito);

 const faltanteMixto = Math.max(0, total - sumaMixta);
 const cambioMixto = Math.max(0, sumaMixta - total);

 modal.innerHTML = `
 <div class="modal-card metodo-pago-card">
 <div class="modal-card-header">
 <div>
 <span>Confirmar cobro</span>
 <h3>${dinero(total)}</h3>
 ${opciones.notaMonedero ? `<small class="monedero-nota-cobro">${opciones.notaMonedero}</small>` : ""}
 </div>
 <button type="button" class="metodo-pago-cerrar" data-accion="cancelar">Cerrar</button>
 </div>

 <div class="metodo-pago-label">Metodo de pago (flechas del teclado para cambiar)</div>

 <div class="metodo-pago-selector">
 <button type="button" class="metodo-flecha" data-accion="anterior" title="Anterior">&#8592;</button>
 <div class="metodo-pago-opciones">
 ${metodos.map((m, i) => `
 <button type="button" class="${i === indice ? "activo" : ""}" data-metodo="${m}">
 <strong>${etiquetas[m]}</strong>
 <span>${m === "mixto" ? "Divide el pago" : m === "credito" ? "A cuenta del cliente" : "Pago completo"}</span>
 </button>
 `).join("")}
 </div>
 <button type="button" class="metodo-flecha" data-accion="siguiente" title="Siguiente">&#8594;</button>
 </div>

 ${esEfectivo ? `
 <div class="metodo-pago-billetes">
 ${montosBilletesPOS(total).map((monto, i) => `
 <button type="button" data-billete="${monto}" class="${num(recibidoEfectivo) === monto ? "activo" : ""}">${i === 0 ? `Exacto<small>${dinero(monto)}</small>` : `$${monto.toLocaleString("es-MX")}`}</button>
 `).join("")}
 </div>
 <div class="metodo-pago-efectivo-campos">
 <label>Recibido
 <input type="number" step="0.01" min="0" id="modalPagoRecibido" value="${recibidoEfectivo}" placeholder="0.00">
 </label>
 <div class="metodo-pago-resumen-linea">
 <span>Cambio</span>
 <strong id="modalPagoCambioEfectivo">${dinero(cambioEfectivo)}</strong>
 </div>
 </div>
 ` : ""}

 ${esMixto ? `
 <div class="metodo-pago-mixto">
 <label>Efectivo<input type="number" step="0.01" min="0" id="pagoMixtoEfectivo" value="${pagosMixtos.efectivo}"></label>
 <label>Tarjeta<input type="number" step="0.01" min="0" id="pagoMixtoTarjeta" value="${pagosMixtos.tarjeta}"></label>
 <label>Transferencia<input type="number" step="0.01" min="0" id="pagoMixtoTransferencia" value="${pagosMixtos.transferencia}"></label>
 <label>${etiquetas.credito}<input type="number" step="0.01" min="0" id="pagoMixtoCredito" value="${pagosMixtos.credito}"></label>
 </div>
 <div class="metodo-pago-resumen-linea">
 <span id="modalPagoMixtoEtiqueta">${faltanteMixto > 0 ? "Falta" : "Cambio"}</span>
 <strong id="modalPagoMixtoValor">${dinero(faltanteMixto > 0 ? faltanteMixto : cambioMixto)}</strong>
 </div>
 ` : ""}

 ${esCredito ? `<div class="metodo-pago-nota">Se abrira el flujo de credito al confirmar.</div>` : ""}
 ${esTransferencia ? renderNotaTransferencia(total) : ""}
 ${!esEfectivo && !esMixto && !esCredito && !esTransferencia ? `<div class="metodo-pago-nota">Se registra el total (${dinero(total)}) como pagado por ${etiquetas[metodo].toLowerCase()}.</div>` : ""}

 ${typeof avisoAlcoholCobroHTML === "function" ? avisoAlcoholCobroHTML() : ""}

 ${preguntaTicket && !esCredito ? `
 <div class="metodo-pago-ticket">
 <span>Ticket <small>(flechas arriba y abajo)</small></span>
 <div role="radiogroup">
 <button type="button" role="radio" data-ticket="si" aria-checked="${conTicket}" class="${conTicket ? "activo" : ""}">Sí, imprimir</button>
 <button type="button" role="radio" data-ticket="no" aria-checked="${!conTicket}" class="${conTicket ? "" : "activo"}">No</button>
 </div>
 </div>` : ""}

 <div class="modal-actions-row">
 <button type="button" data-accion="cancelar">Cancelar</button>
 <button type="button" class="btn-principal" data-accion="aceptar">${esCredito ? "Continuar a credito" : esTransferencia && datosTransferenciaPOS() ? "Ya llegó, cobrar" : "Confirmar cobro"}</button>
 </div>
 </div>
 `;

 modal.style.display = "flex";

 const inputRecibido = document.getElementById("modalPagoRecibido");

 if (inputRecibido) {
 inputRecibido.focus();
 inputRecibido.select();

 inputRecibido.oninput = () => {
 recibidoEfectivo = inputRecibido.value;
 actualizarVistaEnVivo();
 };
 }

 ["pagoMixtoEfectivo", "pagoMixtoTarjeta", "pagoMixtoTransferencia", "pagoMixtoCredito"].forEach(id => {
 const campo = document.getElementById(id);
 if (!campo) return;

 campo.oninput = () => {
 const clave = id.replace("pagoMixto", "").toLowerCase();
 pagosMixtos[clave] = campo.value;
 actualizarVistaEnVivo();
 };
 });

 modal.querySelectorAll("[data-billete]").forEach(boton => {
 boton.onclick = () => {
 recibidoEfectivo = boton.dataset.billete;
 if (inputRecibido) { inputRecibido.value = recibidoEfectivo; inputRecibido.focus(); }
 actualizarVistaEnVivo();
 };
 });

 modal.querySelectorAll("[data-ticket]").forEach(boton => {
 boton.onclick = () => ponerTicket(boton.dataset.ticket === "si");
 });

 modal.querySelectorAll("[data-metodo]").forEach(boton => {
 boton.onclick = () => {
 indice = metodos.indexOf(boton.dataset.metodo);
 if (tocaPreguntarDatos()) preguntarDatos();
 else render();
 };
 });

 modal.querySelectorAll("[data-accion]").forEach(boton => {
 boton.onclick = () => {
 const accion = boton.dataset.accion;
 if (accion === "cancelar") cerrar(null);
 if (accion === "anterior") mover(-1);
 if (accion === "siguiente") mover(1);
 if (accion === "aceptar") aceptar();
 if (accion === "imprimir-datos") imprimirDatos();
 };
 });
 };

 const manejarTeclado = event => {
 if (modal.style.display === "none") return;

 if (preguntandoDatos) {
 if (event.key === "Tab") return;
 event.preventDefault();
 if (event.repeat) return;
 if (event.key === "Escape") responderDatos(false);
 if (event.key === "Enter") responderDatos(event.target.dataset?.datos !== "no");
 return;
 }

 // Enter sostenido no debe saltarse la espera de la transferencia.
 if (event.key === "Enter" && event.repeat && metodos[indice] === "transferencia") {
 event.preventDefault();
 return;
 }

 // "Recibido" queda enfocado al abrir (efectivo): con el cursor ahi tambien cambian el metodo izquierda/derecha. En los campos del pago mixto
 // se respetan (ahi se escriben varias cantidades). Sin ningun campo enfocado, las cuatro flechas cambian de metodo.
 const enCampo = Boolean(event.target.matches && event.target.matches("input, textarea, select") && modal.contains(event.target));
 const enRecibido = event.target.id === "modalPagoRecibido";
 const puedeCambiar = !enCampo || enRecibido;

 // Arriba y abajo: con o sin ticket (tambien con el cursor en "Recibido", para que las flechas no le cambien la cantidad).
 if (preguntaTicket && puedeCambiar && modal.querySelector("[data-ticket]") && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
 event.preventDefault();
 ponerTicket(event.key === "ArrowUp");
 return;
 }

 if ((event.key === "ArrowLeft" || (!enCampo && event.key === "ArrowUp")) && puedeCambiar) {
 event.preventDefault();
 mover(-1);
 }

 if ((event.key === "ArrowRight" || (!enCampo && event.key === "ArrowDown")) && puedeCambiar) {
 event.preventDefault();
 mover(1);
 }

 if (event.key === "Escape") {
 event.preventDefault();
 cerrar(null);
 }

 if (event.key === "Enter") {
 event.preventDefault();
 aceptar();
 }
 };

 document.addEventListener("keydown", manejarTeclado, true);
 render();
 });
}
