// Configuracion -> Cobro con terminal: conectar el Mercado Pago del negocio y escoger su terminal.
// Va por pasos, con letra y botones grandes (lo usan personas mayores).
// La tarjeta del menu solo aparece si el servidor dice que este negocio ya puede usarlo.
const terminalPOS = (() => {
 let vigilante = null;
 let pinGuardado = ""; // se pide una sola vez por visita a la pantalla
 let enlace = "";
 let alContinuar = null; // a donde seguir despues del PIN
 const PASOS = ["Tu PIN", "Mercado Pago", "Tu terminal", "¡Listo!"];
 const el = id => document.getElementById(id);
 const seguro = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const serie = id => String(id || "").split("__")[1] || String(id || "");

 const ICONOS = {
  candado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/><path d="M12 15v2"/>',
  enlace: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  terminal: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><rect x="8.5" y="5" width="7" height="9" rx="1"/><path d="M9 17.5h.01M12 17.5h.01M15 17.5h.01"/>',
  listo: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>'
 };
 const icono = nombre => `<svg class="ct-icono" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[nombre]}</svg>`;

 async function pedir(url, cuerpo) {
  const respuesta = await fetch(url, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : undefined);
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo completar. Intenta de nuevo.");
  return datos;
 }

 function pantalla() {
  let p = el("pantallaTerminal");
  if (!p) {
   p = document.createElement("section");
   p.id = "pantallaTerminal";
   (document.querySelector(".contenido") || document.body).appendChild(p);
  }
  return p;
 }

 const error = e => { const n = el("ctError"); if (n) n.textContent = e.message || String(e); };

 // paso: 1 a 4 (0 = sin barra de pasos).
 function pintar(paso, cuerpo) {
  const barra = paso ? `<ol class="ct-pasos">${PASOS.map((nombre, i) => `<li class="${i + 1 < paso || paso === 4 ? "ct-hecho" : i + 1 === paso ? "ct-actual" : ""}"${i + 1 === paso ? ' aria-current="step"' : ""}><span>${i + 1 < paso || paso === 4 ? "✓" : i + 1}</span>${nombre}</li>`).join("")}</ol>` : "";
  pantalla().innerHTML = `<div class="ct-pagina">${barra}<div class="ct-tarjeta">${cuerpo}<p class="ct-error" id="ctError" role="alert"></p></div></div>`;
 }

 function abrir() {
  if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
  pantalla().style.display = "block";
  if (typeof actualizarTopbarContexto === "function") actualizarTopbarContexto("Cobro con terminal", "Tu Mercado Pago conectado a Nexo", "terminal");
  pinGuardado = "";
  return cargar();
 }

 async function cargar() {
  clearInterval(vigilante);
  alContinuar = null;
  pintar(0, "<p class='ct-texto'>Cargando…</p>");
  try {
   const estado = await pedir("/mercadopago/estado");
   if (!estado.disponible) return pintar(0, `${icono("terminal")}<h2>Todavía no disponible</h2><p class="ct-texto">El cobro con terminal aún no está activado para tu negocio.</p>`);
   if (estado.conectado && estado.terminalId) return pasoListo(estado.terminalId);
   if (!pinGuardado) return pasoPin();
   return estado.conectado ? await pasoTerminal() : pasoConectar();
  } catch (e) {
   pintar(0, `<h2>No se pudo cargar</h2><button type="button" class="ct-boton" onclick="terminalPOS.cargar()">Intentar de nuevo</button>`);
   error(e);
  }
 }

 function pasoPin() {
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "Borrar", "0"]
   .map(t => `<button type="button" class="ct-tecla${t === "Borrar" ? " ct-borrar" : ""}" onclick="terminalPOS.tecla('${t}')">${t}</button>`).join("");
  pintar(1, `${icono("candado")}<h2>Escribe tu PIN de administrador</h2>
   <p class="ct-texto">Es el mismo número que usas para autorizar en la caja.</p>
   <input id="ctPin" class="ct-pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="PIN de administrador" onkeydown="if (event.key === 'Enter') terminalPOS.continuar()">
   <div class="ct-teclado">${teclas}</div>
   <button type="button" class="ct-boton" onclick="terminalPOS.continuar()">Continuar</button>`);
  el("ctPin")?.focus();
 }

 function tecla(t) {
  const campo = el("ctPin");
  if (!campo) return;
  if (t === "Borrar") campo.value = campo.value.slice(0, -1);
  else if (campo.value.length < 8) campo.value += t;
  const aviso = el("ctError");
  if (aviso) aviso.textContent = "";
 }

 async function continuar() {
  const escrito = el("ctPin")?.value || "";
  if (!escrito) return error(new Error("Primero escribe tu PIN."));
  try {
   await pedir("/mercadopago/pin", { pin: escrito });
   pinGuardado = escrito;
   const sigue = alContinuar || cargar;
   alContinuar = null;
   await sigue();
  } catch (e) {
   if (el("ctPin")) el("ctPin").value = "";
   error(e);
  }
 }

 function pasoConectar() {
  pintar(2, `${icono("enlace")}<h2>Conecta el Mercado Pago de la tienda</h2>
   <ul class="ct-lista">
    <li><b>Se abre Mercado Pago</b>Entra con la cuenta donde quieres que caiga el dinero.</li>
    <li><b>Toca «Permitir»</b>Nexo nunca ve tu contraseña.</li>
    <li><b>Regresa a Nexo</b>Esta pantalla avanza sola.</li>
   </ul>
   <p class="ct-aviso">Revisa que sea la cuenta de la tienda. Si aparece la de otra persona, cierra esa sesión antes de permitir.</p>
   <button type="button" class="ct-boton" onclick="terminalPOS.conectar()">Abrir Mercado Pago</button>`);
 }

 async function conectar() {
  try {
   enlace = (await pedir("/mercadopago/conectar", { pin: pinGuardado })).url;
   window.open(enlace, "_blank", "noopener");
   pintar(2, `<div class="ct-espera" aria-hidden="true"></div><h2>Termina en la ventana de Mercado Pago</h2>
    <p class="ct-texto">Cuando aceptes, regresa aquí. No cierres Nexo.</p>
    <button type="button" class="ct-boton ct-claro" onclick="terminalPOS.reabrir()">No se abrió, abrirla otra vez</button>
    <button type="button" class="ct-liga" onclick="terminalPOS.cargar()">Cancelar</button>`);
   vigilante = setInterval(async () => {
    if (pantalla().offsetParent === null) return clearInterval(vigilante);
    try { if ((await pedir("/mercadopago/estado")).conectado) cargar(); } catch { /* se reintenta */ }
   }, 3000);
  } catch (e) { error(e); }
 }

 function reabrir() { if (enlace) window.open(enlace, "_blank", "noopener"); }

 async function pasoTerminal() {
  const { terminales, elegida } = await pedir("/mercadopago/terminales");
  const filas = terminales.map(t => `<article class="ct-aparato${t.id === elegida ? " ct-en-uso" : ""}">${icono("terminal")}<div><b>${seguro(serie(t.id))}</b><small>${t.id === elegida ? "La que usas ahora" : "Número de serie"}</small></div><button type="button" class="ct-boton" data-id="${seguro(t.id)}" onclick="terminalPOS.usar(this.dataset.id)">${t.id === elegida ? "Seguir con esta" : "Usar esta"}</button></article>`).join("");
  pintar(3, terminales.length
   ? `<h2>¿Cuál es tu terminal?</h2><p class="ct-texto">Compara el número con el que está <b>atrás de la terminal</b>.</p>${filas}
      <button type="button" class="ct-liga" onclick="terminalPOS.desconectar()">Desconectar Mercado Pago</button>`
   : `${icono("terminal")}<h2>No encontramos tu terminal</h2>
      <ul class="ct-lista">
       <li><b>Enciéndela</b>Y conéctala a internet.</li>
       <li><b>Revisa la cuenta</b>Debe tener abierta la misma cuenta que acabas de conectar.</li>
       <li><b>Ponla en una sucursal y caja</b>Se hace en Mercado Pago, en «Sucursales y cajas».</li>
      </ul>
      <button type="button" class="ct-boton" onclick="terminalPOS.cargar()">Buscar otra vez</button>
      <button type="button" class="ct-liga" onclick="terminalPOS.desconectar()">Conectar otra cuenta</button>`);
 }

 function pasoListo(id) {
  pintar(4, `${icono("listo")}<h2>¡Listo para cobrar!</h2>
   <p class="ct-texto">Tu terminal <b>${seguro(serie(id))}</b> ya está conectada.</p>
   <ul class="ct-lista">
    <li><b>Cobra como siempre</b>Escoge «Tarjeta» y confirma la venta.</li>
    <li><b>El total aparece en la terminal</b>No lo teclees.</li>
    <li><b>El cliente paga</b>La venta se guarda sola.</li>
   </ul>
   <button type="button" class="ct-liga" onclick="terminalPOS.cambiar()">Cambiar de terminal o desconectar</button>`);
 }

 async function cambiar() {
  if (!pinGuardado) {
   pasoPin();
   el("ctPin")?.closest(".ct-tarjeta")?.insertAdjacentHTML("beforeend", `<button type="button" class="ct-liga" onclick="terminalPOS.cargar()">Regresar</button>`);
   alContinuar = cambiar;
   return;
  }
  try { await pasoTerminal(); } catch (e) { error(e); }
 }

 async function usar(id) {
  try { await pedir("/mercadopago/terminal", { id, pin: pinGuardado }); await cargar(); }
  catch (e) { error(e); }
 }

 async function desconectar() {
  if (!await nexoConfirmar("¿Desconectar Mercado Pago? La terminal vuelve a como estaba: tecleas el total a mano.")) return;
  try { await pedir("/mercadopago/desconectar", { pin: pinGuardado }); await cargar(); }
  catch (e) { error(e); }
 }

 // Se pregunta unas veces al arrancar (antes de entrar el equipo todavia no esta vinculado).
 let intentos = 0;
 const preguntar = async () => {
  try { window.mpDisponible = Boolean((await pedir("/mercadopago/estado")).disponible); }
  catch { if (++intentos < 20) setTimeout(preguntar, 15000); }
 };
 setTimeout(preguntar, 4000);

 window.abrirTerminalPOS = abrir;
 return { abrir, cargar, tecla, continuar, conectar, reabrir, cambiar, usar, desconectar };
})();
