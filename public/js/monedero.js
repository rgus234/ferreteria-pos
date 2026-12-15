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

 function avisarResultado(datos, nombreCliente) {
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
      % de lo que paga el cliente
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
    <small class="monedero-panel-nota">Para ganar o usar saldo, elige al cliente al cobrar. No se combina con fiado y necesita internet.</small>
   </div>`;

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

 return { cargarConfig, preguntarUso, avisarResultado, pintarPanel };
})();

window.actualizarPanelMonederoPOS = () => monederoPOS.pintarPanel();
