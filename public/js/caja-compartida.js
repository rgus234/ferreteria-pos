/* "Un solo cajon": entregar la caja en el cambio de turno y ver las cajas del dia.
   Se pinta arriba de la pantalla de Caja con lo que regresa /caja/turno-activo. Nunca bloquea las ventas. */
(function () {
 const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const dinero = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
 const hora = v => (v ? new Date(v).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : "");
 const yo = () => (typeof usuarioActual !== "undefined" && usuarioActual) || null;
 const esAdmin = () => !yo() || yo().rol === "Administrador";
 const deOtro = datos => Boolean(datos.compartida && datos.turno && yo() && Number(datos.turno.empleado_id) !== Number(yo().id));
 let ultimo = null;

 function contenedor() {
  let caja = document.getElementById("cajaCompartidaPanel");
  const sesion = document.getElementById("cajaEstadoSesion");
  if (!caja && sesion) {
   caja = document.createElement("div");
   caja.id = "cajaCompartidaPanel";
   sesion.parentNode.insertBefore(caja, sesion);
  }
  return caja;
 }

 window.pintarCajaCompartidaPOS = function (datos) {
  ultimo = datos;
  const panel = contenedor();
  if (!panel) return;

  const interruptor = esAdmin() ? `<label class="caja-cajon-opcion"><input type="checkbox" ${datos.compartida ? "checked" : ""} onchange="cambiarCajaCompartidaPOS(this)"> Usamos un solo cajón entre todos (se entrega en el cambio de turno)</label>` : "";

  if (!datos.compartida) { panel.innerHTML = interruptor; return; }

  const turno = datos.turno;
  const relevo = turno ? `
   <div class="caja-relevo${deOtro(datos) ? " ajena" : ""}">
    <div><strong>La caja la tiene ${esc(turno.usuario || "alguien")} desde las ${hora(turno.abierto_at)}</strong>
    <span>${deOtro(datos) ? "Si te toca, cuenta el dinero y recíbela." : "Al cambiar de turno, entrégala aquí."}</span></div>
    <button type="button" onclick="abrirEntregaCajaPOS()">${deOtro(datos) ? "Recibir la caja" : "Entregar caja"}</button>
   </div>` : "";

  const filas = (datos.hoy || []).map(c => `<tr><td>${esc(c.usuario)}</td><td>${hora(c.abiertoAt)} – ${c.abierta ? "abierta" : hora(c.cerradoAt)}</td><td>${dinero(c.ventas)}</td><td class="${c.diferencia < 0 ? "falta" : ""}">${c.diferencia === null ? "—" : Math.abs(c.diferencia) < 0.01 ? "Cuadró" : c.diferencia < 0 ? `Faltan ${dinero(-c.diferencia)}` : `Sobran ${dinero(c.diferencia)}`}</td></tr>`).join("");
  const total = (datos.hoy || []).reduce((suma, c) => suma + Number(c.ventas || 0), 0);
  const dia = filas ? `<table class="caja-dia"><thead><tr><th>Quién</th><th>Horario</th><th>Vendió</th><th>Diferencia</th></tr></thead><tbody>${filas}</tbody><tfoot><tr><td colspan="2">Total</td><td>${dinero(total)}</td><td></td></tr></tfoot></table>` : "";

  panel.innerHTML = relevo + dia + interruptor;
 };

 window.cambiarCajaCompartidaPOS = async function (casilla) {
  const respuesta = await fetch("/caja/compartida", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo: casilla.checked }) });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
   casilla.checked = !casilla.checked;
   alertaPOS(datos.error || "No se pudo cambiar.", "Caja", "peligro");
   return;
  }
  await cargarCajaPOS();
 };

 window.abrirEntregaCajaPOS = function () {
  const datos = ultimo;
  if (!datos?.turno) return;
  cerrarEntregaCajaPOS();

  const candidatos = (datos.empleados || []).filter(e => Number(e.id) !== Number(datos.turno.empleado_id));
  const modal = document.createElement("div");
  modal.id = "modalEntregarCaja";
  modal.className = "modal-overlay caja-modal-overlay";
  modal.style.display = "flex";
  modal.innerHTML = `
   <div class="caja-modal-card">
    <h3>Entregar caja</h3>
    <p>La entrega ${esc(datos.turno.usuario || "")}. Se esperan <b>${dinero(datos.resumen?.esperado_efectivo)}</b> en efectivo.</p>
    <div class="caja-form-cierre">
     <label>Efectivo contado<input id="entregaContado" type="number" step="0.01" min="0" placeholder="0.00"></label>
     <label>Se queda en el cajón<input id="entregaFondo" type="number" step="0.01" min="0" placeholder="0.00"></label>
     <label>Quién la recibe<select id="entregaQuien">${candidatos.map(e => `<option value="${Number(e.id)}"${yo() && Number(yo().id) === Number(e.id) ? " selected" : ""}>${esc(e.nombre)}</option>`).join("")}</select></label>
     <label>PIN de quien recibe<input id="entregaPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></label>
    </div>
    <label class="caja-campo-full">Notas (opcional)<input id="entregaNotas"></label>
    <p id="entregaError" class="caja-entrega-error"></p>
    <div class="caja-modal-acciones">
     <button type="button" class="btn-caja-secundario" onclick="cerrarEntregaCajaPOS()">Cancelar</button>
     <button type="button" class="btn-caja-primario" id="entregaBoton" onclick="confirmarEntregaCajaPOS()">Entregar</button>
    </div>
   </div>`;
  document.body.appendChild(modal);
  document.getElementById("entregaContado").focus();
 };

 window.cerrarEntregaCajaPOS = function () { document.getElementById("modalEntregarCaja")?.remove(); };

 window.confirmarEntregaCajaPOS = async function () {
  const valor = id => document.getElementById(id).value;
  const boton = document.getElementById("entregaBoton");
  boton.disabled = true;

  const respuesta = await fetch("/caja/entregar", {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ efectivoContado: valor("entregaContado"), fondoSiguiente: valor("entregaFondo"), empleadoEntraId: Number(valor("entregaQuien")), pin: valor("entregaPin"), notas: valor("entregaNotas") })
  }).catch(() => null);
  const datos = respuesta ? await respuesta.json().catch(() => ({})) : {};

  if (!respuesta?.ok) {
   document.getElementById("entregaError").textContent = datos.error || "No se pudo entregar. Revisa la conexión.";
   boton.disabled = false;
   return;
  }

  cerrarEntregaCajaPOS();
  const dif = Number(datos.diferencia || 0);
  const cuadre = Math.abs(dif) < 0.01 ? "La caja cuadró." : dif < 0 ? `Faltaron ${dinero(-dif)}.` : `Sobraron ${dinero(dif)}.`;
  const cambia = !yo() || Number(yo().id) !== Number(datos.nueva.empleado_id) ? ` Ahora entra con tu usuario, ${datos.nueva.usuario}.` : "";
  await alertaPOS(`Caja entregada a ${datos.nueva.usuario}. ${cuadre}${cambia}`, "Caja", "exito");
  await cargarCajaPOS();
 };

 // Al entrar o cambiar de usuario: si el cajon lo tiene otra persona, se le recuerda recibirlo.
 window.avisarCajaDeOtroPOS = async function () {
  let datos = null;
  try { datos = await (await fetch("/caja/turno-activo")).json(); } catch (error) { return; }
  if (!datos?.turno || datos.aviso || !deOtro(datos)) return;

  mostrarToastPOS(`La caja la tiene ${datos.turno.usuario}. Si te toca, recíbela antes de vender.`, {
   titulo: "Cambio de turno",
   tipo: "alerta",
   autoDismiss: false,
   accion: { texto: "Recibir la caja", onClick: async () => { await mostrarCajaPOS(); abrirEntregaCajaPOS(); } }
  });
 };
})();
