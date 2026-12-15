/* Monedero electronico de clientes (primera version). Apagado por defecto en cada negocio.
   - Panel en Clientes para encenderlo y ver lo regalado/gastado (solo quien gestiona credito).
   - Al cobrar con un cliente elegido que tiene saldo, ofrece usarlo (cobrarInternoPOS llama a monederoPOS.preguntarUso).
   - Despues de la venta avisa cuanto gano y cuanto le queda; el ticket lo imprime ticket-template.js. */

const monederoPOS = (() => {
 let config = { activo: false, porcentaje: 1 };
 let cargada = false;

 const dinero2 = n => (typeof dinero === "function" ? dinero(n) : `$${Number(n || 0).toFixed(2)}`);
 const esc = t => (typeof escaparPOS === "function" ? escaparPOS(t) : String(t ?? ""));

 async function cargarConfig(forzar = false) {
  if (cargada && !forzar) return config;

  try {
   const r = await fetch("/monedero/config");
   const j = await r.json();
   if (j && j.ok) {
    config = { activo: Boolean(j.activo), porcentaje: Number(j.porcentaje) || 1 };
    cargada = true;
   }
  } catch (error) { /* sin internet: el monedero simplemente no se ofrece */ }

  return config;
 }

 async function saldoDe(clienteId) {
  try {
   const r = await fetch(`/monedero/cliente/${encodeURIComponent(clienteId)}`);
   const j = await r.json();
   return j && j.ok && j.activo ? Number(j.saldo) || 0 : 0;
  } catch (error) { return 0; }
 }

 // Devuelve cuanto del monedero se va a usar en este cobro (0 = nada).
 async function preguntarUso(total) {
  const cliente = typeof clienteVentaActual !== "undefined" ? clienteVentaActual : null;
  if (!cliente || !cliente.id || !(Number(total) > 0)) return 0;

  const c = await cargarConfig();
  if (!c.activo) return 0;

  const saldo = await saldoDe(cliente.id);
  if (!(saldo >= 0.01)) return 0;

  const maximo = Math.min(saldo, Number(total));

  return new Promise(resolve => {
   let modal = document.getElementById("modalMonederoPOS");

   if (!modal) {
    modal = document.createElement("div");
    modal.id = "modalMonederoPOS";
    modal.className = "modal-personalizado modal-metodo-pago";
    document.body.appendChild(modal);
   }

   let cerrado = false;
   const cerrar = valor => {
    if (cerrado) return;
    cerrado = true;
    modal.style.display = "none";
    modal.innerHTML = "";
    document.removeEventListener("keydown", teclas, true);
    resolve(valor);
   };

   const usar = () => {
    const monto = Math.round(Number(modal.querySelector("#monederoUsarMonto").value) * 100) / 100;
    if (!(monto > 0) || monto > maximo + 0.001) {
     modal.querySelector("#monederoUsarMonto").focus();
     return;
    }
    cerrar(monto);
   };

   const teclas = evento => {
    if (evento.key === "Escape") { evento.preventDefault(); evento.stopPropagation(); cerrar(0); }
    else if (evento.key === "Enter") { evento.preventDefault(); evento.stopPropagation(); usar(); }
   };

   modal.innerHTML = `
    <div class="modal-card metodo-pago-card monedero-modal">
     <span class="monedero-modal-etiqueta">Monedero</span>
     <h3>${esc(cliente.nombre || "Cliente")} tiene ${dinero2(saldo)}</h3>
     <p>¿Quieres usarlo para pagar esta compra de ${dinero2(total)}?</p>
     <label>Usar
      <input type="number" id="monederoUsarMonto" step="0.01" min="0.01" max="${maximo.toFixed(2)}" value="${maximo.toFixed(2)}">
     </label>
     <div class="modal-actions-row">
      <button type="button" data-monedero="no">No usar</button>
      <button type="button" class="btn-principal" data-monedero="si">Usar monedero</button>
     </div>
    </div>`;
   modal.style.display = "flex";
   modal.querySelector('[data-monedero="no"]').onclick = () => cerrar(0);
   modal.querySelector('[data-monedero="si"]').onclick = usar;
   document.addEventListener("keydown", teclas, true);
   const campo = modal.querySelector("#monederoUsarMonto");
   campo.focus();
   campo.select();
  });
 }

 // ---------- Saldo y porcentaje de cada cliente (lista de Clientes y selector del cobro) ----------
 let datosSaldos = null;
 let saldosAl = 0;

 async function cargarSaldos(forzar = false) {
  if (!forzar && datosSaldos && Date.now() - saldosAl < 3000) return datosSaldos;

  try {
   const r = await fetch("/monedero/saldos");
   const j = await r.json();
   if (j && j.ok) { datosSaldos = j; saldosAl = Date.now(); }
  } catch (error) { /* sin internet: se queda con lo ultimo que se supo */ }

  return datosSaldos;
 }

 // Llena los huecos marcados con data-monedero-cliente="ID" dentro de "raiz": una celda en la tabla (data-monedero-forma="celda") o una linea corta en el selector ("linea").
 async function pintarSaldos(raiz = document, forzar = false) {
  const j = await cargarSaldos(forzar);
  const tabla = document.querySelector(".tabla-clientes");
  if (tabla) tabla.classList.toggle("sin-monedero", !(j && j.activo));

  raiz.querySelectorAll("[data-monedero-cliente]").forEach(nodo => {
   if (!j || !j.activo) { nodo.textContent = ""; return; }

   const id = nodo.dataset.monederoCliente;
   const saldo = Number(j.saldos[id] || 0);
   const propio = j.porcentajes[id];
   const porcentaje = propio !== undefined ? propio : j.porcentajeGeneral;

   if (nodo.dataset.monederoForma === "linea") {
    nodo.textContent = saldo >= 0.01 ? ` · Monedero ${dinero2(saldo)}` : "";
    return;
   }

   nodo.innerHTML = `<span class="monedero-saldo${saldo >= 0.01 ? "" : " cero"}">${dinero2(saldo)}</span>
    <button type="button" class="monedero-pct${propio !== undefined ? " propio" : ""}" data-monedero-pct="${esc(id)}" title="Porcentaje que gana este cliente: toca para cambiarlo">${porcentaje}%</button>`;
  });
 }

 // Ventana para ponerle a un cliente su propio porcentaje (o volver al general).
 async function editarPorcentaje(clienteId) {
  const j = await cargarSaldos(true);
  if (!j || !j.activo) return;

  const lista = typeof clientesCredito !== "undefined" && Array.isArray(clientesCredito) ? clientesCredito : [];
  const cliente = lista.find(c => Number(c.id) === Number(clienteId));
  const propio = j.porcentajes[clienteId];

  let modal = document.getElementById("modalMonederoPorcentaje");
  if (!modal) {
   modal = document.createElement("div");
   modal.id = "modalMonederoPorcentaje";
   modal.className = "modal-personalizado modal-metodo-pago";
   document.body.appendChild(modal);
  }

  const cerrar = () => { modal.style.display = "none"; modal.innerHTML = ""; };
  const guardar = async valor => {
   try {
    const r = await fetch(`/monedero/cliente/${encodeURIComponent(clienteId)}/porcentaje`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ porcentaje: valor }) });
    const respuesta = await r.json().catch(() => ({}));
    if (!r.ok || !respuesta.ok) {
     if (typeof alertaPOS === "function") await alertaPOS(respuesta.error || "No se pudo guardar el porcentaje.", "Monedero", "peligro");
     return;
    }
    cerrar();
    if (typeof mostrarToastPOS === "function") mostrarToastPOS(valor === null ? `${cliente?.nombre || "El cliente"} vuelve al ${j.porcentajeGeneral}% general.` : `${cliente?.nombre || "El cliente"} gana ${valor}% de cada compra.`, { titulo: "Monedero", tipo: "exito" });
    pintarSaldos(document, true);
   } catch (error) {
    if (typeof alertaPOS === "function") await alertaPOS("No se pudo conectar para guardar el porcentaje.", "Monedero", "peligro");
   }
  };

  modal.innerHTML = `
   <div class="modal-card metodo-pago-card monedero-modal">
    <span class="monedero-modal-etiqueta">Monedero</span>
    <h3>${esc(cliente?.nombre || "Cliente")}</h3>
    <p>Ahora gana el <b>${propio !== undefined ? propio : j.porcentajeGeneral}%</b> de lo que paga${propio !== undefined ? " (porcentaje propio)" : " (el general del negocio)"}. Pon 0 si no quieres que gane.</p>
    <label>Porcentaje de este cliente
     <input type="number" id="monederoPctCliente" min="0" max="10" step="0.1" placeholder="General: ${j.porcentajeGeneral}" value="${propio !== undefined ? propio : ""}">
    </label>
    <div class="modal-actions-row">
     <button type="button" data-monedero="general">Usar el general (${j.porcentajeGeneral}%)</button>
     <button type="button" class="btn-principal" data-monedero="guardar">Guardar</button>
    </div>
    <button type="button" class="monedero-modal-cerrar" data-monedero="cerrar">Cancelar</button>
   </div>`;
  modal.style.display = "flex";

  const campo = modal.querySelector("#monederoPctCliente");
  const aceptar = () => { const v = campo.value.trim(); guardar(v === "" ? null : Number(v)); };
  modal.querySelector('[data-monedero="general"]').onclick = () => guardar(null);
  modal.querySelector('[data-monedero="guardar"]').onclick = aceptar;
  modal.querySelector('[data-monedero="cerrar"]').onclick = cerrar;
  campo.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); aceptar(); } else if (e.key === "Escape") { e.preventDefault(); cerrar(); } };
  campo.focus();
  campo.select();
 }

 document.addEventListener("click", evento => {
  const boton = evento.target.closest && evento.target.closest("[data-monedero-pct]");
  if (boton) { evento.preventDefault(); editarPorcentaje(boton.dataset.monederoPct); }
 });

 function avisarResultado(datos, nombreCliente) {
  datosSaldos = null; // el saldo cambio: la proxima vez se vuelve a pedir
  if (!datos || typeof mostrarToastPOS !== "function") return;
  const partes = [];
  if (datos.gastado > 0) partes.push(`usó ${dinero2(datos.gastado)}`);
  if (datos.ganado > 0) partes.push(`ganó ${dinero2(datos.ganado)}`);
  if (!partes.length) return;
  mostrarToastPOS(`${nombreCliente || "El cliente"} ${partes.join(" y ")}. Su saldo es ${dinero2(datos.saldo)}.`, { titulo: "Monedero", tipo: "exito" });
 }

 // ---------- Panel en Clientes ----------
 async function pintarPanel() {
  const panel = document.getElementById("monederoPanel");
  if (!panel) return;

  const c = await cargarConfig(true);
  let resumen = null;

  if (c.activo) {
   try {
    const r = await fetch("/monedero/resumen");
    const j = await r.json();
    if (j && j.ok) resumen = j;
   } catch (error) { /* se queda sin resumen */ }
  }

  panel.innerHTML = `
   <div class="monedero-panel">
    <div class="monedero-panel-cabeza">
     <div>
      <strong>Monedero electrónico</strong>
      <small>Regala un porcentaje de cada compra como saldo para que el cliente lo gaste en su siguiente compra.</small>
     </div>
     <label class="monedero-panel-interruptor">
      <input type="checkbox" id="monederoActivo" ${c.activo ? "checked" : ""}>
      <span>${c.activo ? "Encendido" : "Apagado"}</span>
     </label>
    </div>
    <div class="monedero-panel-fila">
     <label>Regalar el
      <input type="number" id="monederoPorcentaje" min="0.1" max="10" step="0.1" value="${c.porcentaje}">
      <span>% de lo que paga el cliente</span>
     </label>
     <button type="button" id="monederoGuardar">Guardar</button>
    </div>
    ${resumen ? `
     <div class="monedero-panel-cifras">
      <div><span>Regalado</span><strong>${dinero2(resumen.regalado)}</strong></div>
      <div><span>Gastado</span><strong>${dinero2(resumen.gastado)}</strong></div>
      <div><span>Saldo vivo</span><strong>${dinero2(resumen.saldoVivo)}</strong></div>
     </div>
     ${resumen.clientes.length ? `<div class="monedero-panel-lista"><span>Clientes con saldo</span>${resumen.clientes.map(k => `<div><em>${esc(k.nombre)}</em><b>${dinero2(k.saldo)}</b></div>`).join("")}</div>` : ""}
    ` : ""}
    <small class="monedero-panel-nota">Para ganar o usar saldo, elige al cliente al cobrar. No se combina con fiado y necesita internet. A cada cliente le puedes poner su propio porcentaje en la lista de abajo (toca su %).</small>
   </div>`;

  pintarSaldos(document, true);

  panel.querySelector("#monederoGuardar").onclick = async () => {
   const activo = panel.querySelector("#monederoActivo").checked;
   const porcentaje = Number(panel.querySelector("#monederoPorcentaje").value);

   try {
    const r = await fetch("/monedero/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo, porcentaje }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) {
     if (typeof alertaPOS === "function") await alertaPOS(j.error || "No se pudo guardar el monedero.", "Monedero", "peligro");
     return;
    }
    cargada = false;
    if (typeof mostrarToastPOS === "function") mostrarToastPOS(activo ? `Monedero encendido al ${porcentaje}%.` : "Monedero apagado.", { titulo: "Monedero", tipo: "exito" });
    pintarPanel();
   } catch (error) {
    if (typeof alertaPOS === "function") await alertaPOS("No se pudo conectar para guardar el monedero.", "Monedero", "peligro");
   }
  };
 }

 return { cargarConfig, preguntarUso, avisarResultado, pintarPanel, pintarSaldos, editarPorcentaje };
})();

window.actualizarPanelMonederoPOS = () => monederoPOS.pintarPanel();
