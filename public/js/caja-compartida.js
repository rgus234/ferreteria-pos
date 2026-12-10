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

 const COLORES = ["#2563eb", "#0f766e", "#b45309", "#7c3aed", "#be123c", "#0369a1"];
 const colorDe = e => (/^#[0-9a-f]{6}$/i.test(e?.color || "") ? e.color : COLORES[Number(e?.id || 0) % COLORES.length]);
 const avatar = (e, extra = "") => `<span class="entrega-avatar ${extra}" style="background:${colorDe(e)}">${esc(String(e?.nombre || "?").trim().charAt(0).toUpperCase())}</span>`;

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
  const elegido = candidatos.find(e => yo() && Number(yo().id) === Number(e.id)) || (candidatos.length === 1 ? candidatos[0] : null);
  const sale = (datos.empleados || []).find(e => Number(e.id) === Number(datos.turno.empleado_id)) || { nombre: datos.turno.usuario };
  const esperado = Number(datos.resumen?.esperado_efectivo || 0);

  const modal = document.createElement("div");
  modal.id = "modalEntregarCaja";
  modal.className = "entrega-fondo";
  modal.dataset.esperado = String(esperado);
  modal.innerHTML = `
   <div class="entrega" role="dialog" aria-modal="true" aria-labelledby="entregaTitulo">
    <header class="entrega-cabeza">
     <button type="button" class="entrega-cerrar" aria-label="Cerrar" onclick="cerrarEntregaCajaPOS()">×</button>
     <h3 id="entregaTitulo">Entregar caja</h3>
     <div class="entrega-cambio">
      <div class="entrega-quien">${avatar(sale, "grande")}<small>Sale</small><b>${esc(sale.nombre || "—")}</b></div>
      <span class="entrega-flecha" aria-hidden="true">→</span>
      <div class="entrega-quien" id="entregaEntraVista"></div>
     </div>
     <div class="entrega-esperado"><small>Debe haber en efectivo</small><strong>${dinero(esperado)}</strong></div>
    </header>

    <section class="entrega-paso">
     <h4><i>1</i> Cuenta el cajón</h4>
     <div class="entrega-montos">
      <label>Efectivo contado
       <span class="entrega-dinero"><em>$</em><input id="entregaContado" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" oninput="calcularEntregaCajaPOS()"></span>
       <button type="button" class="entrega-liga" onclick="abrirContadorEfectivo('entregaContado')">Contar billetes y monedas</button>
      </label>
      <label>Se queda en el cajón
       <span class="entrega-dinero"><em>$</em><input id="entregaFondo" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" oninput="calcularEntregaCajaPOS()"></span>
       <span class="entrega-retiro" id="entregaRetiro"></span>
      </label>
     </div>
     <div class="entrega-cuadre" id="entregaCuadre" aria-live="polite"></div>
    </section>

    <section class="entrega-paso">
     <h4><i>2</i> ¿Quién la recibe?</h4>
     <div class="entrega-personas" role="radiogroup">${candidatos.map(e => `
      <button type="button" class="entrega-persona" role="radio" data-id="${Number(e.id)}" onclick="elegirEntregaCajaPOS(${Number(e.id)})">${avatar(e)}<b>${esc(e.nombre)}</b><small>${esc(e.rol || "")}</small></button>`).join("") || `<p>No hay otra persona registrada.</p>`}
     </div>
    </section>

    <section class="entrega-paso">
     <h4><i>3</i> Su PIN</h4>
     <input id="entregaPin" class="entrega-pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="••••" onkeydown="if(event.key==='Enter')confirmarEntregaCajaPOS()">
     <input id="entregaNotas" class="entrega-notas" placeholder="Nota (opcional)">
    </section>

    <p id="entregaError" class="caja-entrega-error" role="alert"></p>
    <button type="button" class="entrega-boton" id="entregaBoton" onclick="confirmarEntregaCajaPOS()">Entregar caja</button>
   </div>`;
  document.body.appendChild(modal);
  elegirEntregaCajaPOS(elegido ? Number(elegido.id) : 0);
  document.getElementById("entregaContado").focus();
 };

 window.elegirEntregaCajaPOS = function (id) {
  const modal = document.getElementById("modalEntregarCaja");
  if (!modal) return;
  const entra = (ultimo?.empleados || []).find(e => Number(e.id) === id);
  modal.dataset.entra = entra ? String(id) : "";
  modal.querySelectorAll(".entrega-persona").forEach(boton => {
   const marcado = Number(boton.dataset.id) === id;
   boton.classList.toggle("elegida", marcado);
   boton.setAttribute("aria-checked", String(marcado));
  });
  document.getElementById("entregaEntraVista").innerHTML = entra
   ? `${avatar(entra, "grande")}<small>Entra</small><b>${esc(entra.nombre)}</b>`
   : `<span class="entrega-avatar grande vacio">?</span><small>Entra</small><b>Elige</b>`;
 };

 // La cuenta se ve mientras se escribe: si cuadra y cuanto se retira.
 window.calcularEntregaCajaPOS = function () {
  const modal = document.getElementById("modalEntregarCaja");
  const contado = document.getElementById("entregaContado").value;
  const fondo = document.getElementById("entregaFondo").value;
  const cuadre = document.getElementById("entregaCuadre");
  const retiro = document.getElementById("entregaRetiro");
  const dif = Number(contado) - Number(modal.dataset.esperado);

  cuadre.className = "entrega-cuadre" + (contado === "" ? "" : Math.abs(dif) < 0.01 ? " bien" : dif < 0 ? " falta" : " sobra");
  cuadre.textContent = contado === "" ? "" : Math.abs(dif) < 0.01 ? "✓ La caja cuadra" : dif < 0 ? `Faltan ${dinero(-dif)}` : `Sobran ${dinero(dif)}`;

  const sacar = Number(contado) - Number(fondo);
  retiro.textContent = contado === "" || fondo === "" ? "" : sacar < 0 ? "No puede quedarse más de lo que hay" : `Se retiran ${dinero(sacar)}`;
  retiro.classList.toggle("mal", sacar < 0);
 };

 window.cerrarEntregaCajaPOS = function () { document.getElementById("modalEntregarCaja")?.remove(); };

 window.confirmarEntregaCajaPOS = async function () {
  const valor = id => document.getElementById(id).value;
  const entra = Number(document.getElementById("modalEntregarCaja").dataset.entra);
  const error = document.getElementById("entregaError");
  const boton = document.getElementById("entregaBoton");

  if (!entra) { error.textContent = "Elige quién recibe la caja."; return; }
  boton.disabled = true;

  const respuesta = await fetch("/caja/entregar", {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ efectivoContado: valor("entregaContado"), fondoSiguiente: valor("entregaFondo"), empleadoEntraId: entra, pin: valor("entregaPin"), notas: valor("entregaNotas") })
  }).catch(() => null);
  const datos = respuesta ? await respuesta.json().catch(() => ({})) : {};

  if (!respuesta?.ok) {
   error.textContent = datos.error || "No se pudo entregar. Revisa la conexión.";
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

 // El candado: al cobrar sobre una caja de otro dia, se cierra o un administrador autoriza por hoy.
 window.resolverCajaViejaPOS = function (datos) {
  document.getElementById("modalCajaVieja")?.remove();
  const modal = document.createElement("div");
  modal.id = "modalCajaVieja";
  modal.className = "entrega-fondo";
  modal.innerHTML = `
   <div class="entrega" role="alertdialog" aria-modal="true">
    <header class="entrega-cabeza vieja"><h3>La caja es de otro día</h3><div class="entrega-esperado"><small>Abierta desde el</small><strong>${esc(datos.desde)}</strong></div></header>
    <section class="entrega-paso"><p>Cuenta el dinero y ciérrala para empezar la de hoy. La venta sigue en el carrito.</p>
     <button type="button" class="entrega-boton" onclick="cerrarCajaViejaPOS()">Contar y cerrar esa caja</button></section>
    <section class="entrega-paso"><h4>¿No se puede ahorita?</h4>
     <input id="cajaViejaPin" class="entrega-pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="••••" onkeydown="if(event.key==='Enter')autorizarCajaViejaPOS()">
     <p id="cajaViejaError" class="caja-entrega-error" role="alert"></p>
     <button type="button" class="entrega-liga" onclick="autorizarCajaViejaPOS()">Seguir vendiendo hoy con PIN de administrador</button> ·
     <button type="button" class="entrega-liga" onclick="document.getElementById('modalCajaVieja').remove()">Cancelar</button></section>
   </div>`;
  document.body.appendChild(modal);
 };

 window.cerrarCajaViejaPOS = async function () {
  document.getElementById("modalCajaVieja")?.remove();
  const cobro = document.getElementById("modalMetodoPagoPOS");
  if (cobro) cobro.style.display = "none";
  await mostrarCajaPOS();
  abrirModalCerrarTurnoCaja();
 };

 window.autorizarCajaViejaPOS = async function () {
  const error = document.getElementById("cajaViejaError");
  const respuesta = await fetch("/caja/autorizar-vieja", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adminPin: document.getElementById("cajaViejaPin").value }) }).catch(() => null);
  const datos = respuesta ? await respuesta.json().catch(() => ({})) : {};
  if (!respuesta?.ok) { error.textContent = datos.error || "No se pudo autorizar."; return; }
  document.getElementById("modalCajaVieja")?.remove();
  mostrarToastPOS("Autorizado por hoy. Vuelve a cobrar.", { titulo: "Caja", tipo: "alerta" });
 };

 // Al entrar o cambiar de usuario: si el cajon lo tiene otra persona, se le recuerda recibirlo.
 window.avisarCajaDeOtroPOS = async function () {
  if (typeof window.funcionBeta === "function" && window.funcionBeta("solo_mostrador")) return;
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
