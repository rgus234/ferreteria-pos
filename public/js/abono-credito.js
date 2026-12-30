/* Abonos de credito: cuanto debe, cuanto abona, con cuanto paga y el cambio; pagar todo con un boton; al terminar
   se queda el resumen con "Imprimir ticket". Tambien la vista previa de tickets y el ticket de un pago anterior. */
(function () {
 const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const pesos = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
 const redondo = v => Math.round(Number(v || 0) * 100) / 100;
 const METODOS = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia" };
 const negocioActual = () => (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};

 function cerrarCapa() {
  const capa = document.getElementById("capaAbono");
  if (!capa) return;
  document.removeEventListener("keydown", capa.__teclas, true);
  capa.remove();
 }

 // Una sola capa para la ventana de abono, su resumen y la vista previa. Escape cierra; Enter hace la accion principal.
 function abrirCapa(html, alEnter) {
  cerrarCapa();
  const capa = document.createElement("div");
  capa.id = "capaAbono";
  capa.className = "abono-fondo";
  capa.innerHTML = `<div class="abono" role="dialog" aria-modal="true">${html}</div>`;
  capa.__teclas = evento => {
   if (evento.key === "Escape") { evento.preventDefault(); evento.stopPropagation(); cerrarCapa(); }
   if (evento.key === "Enter" && !evento.target.matches?.("button")) { evento.preventDefault(); evento.stopPropagation(); alEnter?.(); }
  };
  document.addEventListener("keydown", capa.__teclas, true);
  document.body.appendChild(capa);
  capa.querySelectorAll("[data-cerrar]").forEach(b => { b.onclick = cerrarCapa; });
  return capa;
 }

 async function imprimir(html) {
  const enviado = await imprimirTicketPOS(html, negocioActual(), { abrirCajon: false, manual: true });
  if (!enviado) await alertaPOS("No se pudo enviar a la impresora.", "Impresion", "alerta");
  return enviado;
 }

 window.vistaPreviaTicketPOS = function (html, titulo) {
  const mandar = async () => { cerrarCapa(); await imprimir(html); };
  const capa = abrirCapa(`
   <header><h3>${esc(titulo)}</h3><span>Vista previa del ticket</span></header>
   <div class="abono-papel">${html}</div>
   <div class="abono-botones"><button type="button" class="abono-secundario" data-cerrar>Cerrar</button><button type="button" class="abono-principal" data-imprimir>Imprimir (Enter)</button></div>`, mandar);
  capa.querySelector("[data-imprimir]").onclick = mandar;
  capa.querySelector("[data-imprimir]").focus();
 };

 function ticketAbono({ cliente, debia, abono, resta, metodoPago, recibido, cambio, fecha, referencia }) {
  const config = negocioActual();
  const fila = (nombre, valor, fuerte) => `<div style="display:flex;justify-content:space-between;${fuerte ? "font-weight:bold;" : ""}"><span>${nombre}</span><span>${valor}</span></div>`;
  return `
   <div style="text-align:center;margin-bottom:8px;">
    ${config.mostrarNombreTicket === false ? "" : `<h2 style="margin:0;font-size:20px;text-transform:uppercase;">${esc(config.ticketNombre || config.nombre || "")}</h2>`}
    <div style="font-weight:bold;margin-top:4px;">${resta <= 0.009 ? "CUENTA SALDADA" : "RECIBO DE ABONO"}</div>
    <div>${esc(fecha)}</div>
    <div>Cliente: ${esc(cliente)}</div>
    ${referencia ? `<div>Folio: ${esc(referencia)}</div>` : ""}
   </div>
   <hr>
   ${fila("Debia", pesos(debia))}
   ${fila("Abono", pesos(abono), true)}
   ${fila("Resta", pesos(Math.max(0, resta)), true)}
   <hr>
   ${fila("Metodo", METODOS[metodoPago] || "Efectivo")}
   ${recibido ? fila("Recibido", pesos(recibido)) + fila("Cambio", pesos(cambio)) : ""}
   <hr>
   <div style="text-align:center;">Gracias por su pago</div>`;
 }

 // Ticket de un pago ya registrado: lo que debia y lo que restaba se calculan con los movimientos hasta ese momento.
 window.ticketDeAbonoCredito = function (indice) {
  const movimientos = window.movimientosCreditoActuales || [];
  const pago = movimientos[indice];
  if (!pago || pago.tipo !== "abono") return;

  const orden = [...movimientos].sort((a, b) => new Date(a.fecha) - new Date(b.fecha) || Number(a.id || 0) - Number(b.id || 0));
  let saldo = 0;
  for (const m of orden) {
   if (m === pago) break;
   saldo += m.tipo === "venta" ? Number(m.monto) : -Number(m.monto);
  }

  vistaPreviaTicketPOS(ticketAbono({
   cliente: creditoActual?.nombre || "", debia: redondo(saldo), abono: Number(pago.monto), resta: redondo(saldo - Number(pago.monto)),
   metodoPago: pago.metodo_pago, fecha: new Date(pago.fecha).toLocaleString("es-MX"), referencia: pago.referencia
  }), "Ticket de pago");
 };

 window.pintarAccionesAbonoCredito = function (saldo) {
  const debe = Number(saldo || 0) > 0.009;
  const boton = document.querySelector("#detalleCliente .btn-abono, .acciones-credito .btn-abono");
  if (boton) boton.style.display = debe ? "" : "none";
  const aviso = document.getElementById("creditoAlCorriente");
  if (aviso) aviso.hidden = debe;
 };

 window.registrarAbonoCredito = async function () {
  if (!creditoActual) { await alertaPOS("Primero abre la cuenta de un cliente.", "Registrar pago", "info"); return; }

  const cliente = { id: creditoActual.id, nombre: creditoActual.nombre };
  const debe = redondo(creditoActual.saldo);
  if (debe <= 0.009) { await alertaPOS(`${cliente.nombre} no debe nada.`, "Cuenta al corriente", "info"); return; }

  // Sin forma de pago marcada: antes salia en Efectivo y un abono se guardaba sin que nadie hubiera dicho como pago.
  let metodo = "";
  let enviando = false;
  const capa = abrirCapa(`
   <header><h3>Registrar pago</h3><span>${esc(cliente.nombre)}</span><small>Debe</small><strong>${pesos(debe)}</strong></header>
   <label class="abono-campo">Abona
    <span class="abono-dinero"><em>$</em><input id="abonoMonto" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0.00"></span>
   </label>
   <button type="button" class="abono-todo" data-todo>Pagar todo (${pesos(debe)})</button>
   <div class="abono-metodos" role="radiogroup">${Object.entries(METODOS).map(([clave, texto]) => `<button type="button" role="radio" data-metodo="${clave}">${texto}</button>`).join("")}</div>
   <label class="abono-campo" data-solo-efectivo>Me da <small>(para calcular el cambio)</small>
    <span class="abono-dinero"><em>$</em><input id="abonoRecibido" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Igual a lo que abona"></span>
   </label>
   <div class="abono-cuenta" id="abonoCuenta" aria-live="polite"></div>
   <input id="abonoConcepto" class="abono-nota" placeholder="Nota (opcional)">
   <p class="abono-error" id="abonoError" role="alert"></p>
   <div class="abono-botones"><button type="button" class="abono-secundario" data-cerrar>Cancelar</button><button type="button" class="abono-principal" data-guardar>Registrar (Enter)</button></div>`, () => guardar());

  const $ = selector => capa.querySelector(selector);
  const monto = () => redondo($("#abonoMonto").value);
  const recibido = () => ($("#abonoRecibido").value === "" || metodo !== "efectivo" ? 0 : redondo($("#abonoRecibido").value));

  function pintar() {
   capa.querySelectorAll("[data-metodo]").forEach(b => { const marcado = b.dataset.metodo === metodo; b.classList.toggle("activo", marcado); b.setAttribute("aria-checked", String(marcado)); });
   $("[data-solo-efectivo]").hidden = metodo !== "efectivo";

   const abona = monto();
   const da = recibido();
   const partes = [];
   if (abona > debe + 0.009) partes.push(`<span class="mal">Abona más de lo que debe. Si te dio de más, escríbelo en "Me da".</span>`);
   else if (abona > 0) partes.push(`<span>Queda debiendo <b>${pesos(debe - abona)}</b></span>`);
   if (da > 0 && abona > 0) partes.push(da + 0.009 < abona ? `<span class="mal">Lo que te da no alcanza para ese abono.</span>` : `<span class="cambio">Cambio <b>${pesos(da - abona)}</b></span>`);
   $("#abonoCuenta").innerHTML = partes.join("");
   $("#abonoError").textContent = "";
  }

  // Una sola referencia por ventana: si el registro falla y se reintenta, la terminal no vuelve a cobrar.
  const referenciaCobro = `abono-${cliente.id}-${Date.now()}`;
  let cobradoEnTerminal = 0;

  async function guardar() {
   if (enviando) return;
   const abona = monto();
   const da = recibido();
   const falla = texto => { $("#abonoError").textContent = texto; };
   if (abona <= 0) return falla("Escribe cuánto abona.");
   if (abona > debe + 0.009) return falla(`Solo debe ${pesos(debe)}.`);
   if (!metodo) return falla("Escoge cómo paga: Efectivo, Tarjeta o Transferencia.");
   if (da > 0 && da + 0.009 < abona) return falla("Lo que te da no alcanza para ese abono.");

   enviando = true;
   $("[data-guardar]").disabled = true;
   // Con tarjeta el abono se manda a la terminal y solo se registra si el pago pasa.
   if (metodo === "tarjeta" && typeof cobroTerminalPOS !== "undefined" && cobradoEnTerminal !== abona) {
    if (!(await cobroTerminalPOS.cobrar(abona, referenciaCobro, true))) {
     enviando = false;
     $("[data-guardar]").disabled = false;
     return;
    }
    cobradoEnTerminal = abona;
   }
   let respuesta = null;
   try {
    respuesta = await fetch(`/creditos/clientes/${cliente.id}/abonos`, {
     method: "POST",
     headers: { "Content-Type": "application/json" },
     body: JSON.stringify({ monto: abona, concepto: $("#abonoConcepto").value.trim() || (abona >= debe - 0.009 ? "Pago total" : "Pago parcial"), metodoPago: metodo })
    });
   } catch (error) { respuesta = null; }
   const cuerpo = respuesta ? await respuesta.json().catch(() => null) : null;

   if (!respuesta?.ok) {
    enviando = false;
    $("[data-guardar]").disabled = false;
    const motivo = cuerpo?.error || "No se pudo registrar el pago. Revisa tu conexión y mira en Pagos antes de intentar otra vez.";
    return falla(cobradoEnTerminal && metodo === "tarjeta" ? `La tarjeta YA se cobró. No cierres esta ventana: toca Registrar otra vez. ${motivo}` : motivo);
   }

   // Con efectivo se abre el cajon para guardar y dar cambio.
   const config = negocioActual();
   if (metodo === "efectivo" && config.abrirCajonDespuesTicket === true && typeof window.nexoDesktop?.openCashDrawer === "function") {
    window.nexoDesktop.openCashDrawer({ printerName: config.impresoraNombre || "" }).catch(error => console.warn("No se pudo abrir cajon", error));
   }

   mostrarResumen({ cliente: cliente.nombre, debia: debe, abono: abona, resta: redondo(debe - abona), metodoPago: metodo, recibido: da, cambio: da ? redondo(da - abona) : 0, fecha: new Date().toLocaleString("es-MX"), referencia: cuerpo?.movimiento?.referencia });
   await cargarCreditos();
   await abrirCuentaCreditoDetalle(cliente.id);
  }

  $("#abonoMonto").oninput = pintar;
  $("#abonoRecibido").oninput = pintar;
  $("[data-todo]").onclick = () => { $("#abonoMonto").value = debe.toFixed(2); pintar(); $("#abonoRecibido").focus(); };
  capa.querySelectorAll("[data-metodo]").forEach(b => { b.onclick = () => { metodo = b.dataset.metodo; pintar(); }; });
  $("[data-guardar]").onclick = guardar;
  pintar();
  $("#abonoMonto").focus();
 };

 // El resumen se queda hasta que se cierre: cuanto debia, abono, resta y el cambio en grande.
 function mostrarResumen(datos) {
  const html = ticketAbono(datos);
  const mandar = async () => { cerrarCapa(); await imprimir(html); };
  const capa = abrirCapa(`
   <header class="bien"><h3>${datos.resta <= 0.009 ? "Cuenta saldada" : "Pago registrado"}</h3><span>${esc(datos.cliente)}</span>
    ${datos.cambio > 0 ? `<small>Dale de cambio</small><strong>${pesos(datos.cambio)}</strong>` : `<small>Resta</small><strong>${pesos(datos.resta)}</strong>`}</header>
   <dl class="abono-resumen">
    <dt>Debía</dt><dd>${pesos(datos.debia)}</dd>
    <dt>Abonó</dt><dd>${pesos(datos.abono)}</dd>
    <dt>Resta</dt><dd>${pesos(datos.resta)}</dd>
    ${datos.recibido ? `<dt>Te dio</dt><dd>${pesos(datos.recibido)}</dd><dt>Cambio</dt><dd>${pesos(datos.cambio)}</dd>` : ""}
   </dl>
   <div class="abono-botones"><button type="button" class="abono-secundario" data-cerrar>Sin ticket (Esc)</button><button type="button" class="abono-principal" data-imprimir>Imprimir ticket (Enter)</button></div>`, mandar);
  capa.querySelector("[data-imprimir]").onclick = mandar;
  capa.querySelector("[data-imprimir]").focus();
 }
})();
