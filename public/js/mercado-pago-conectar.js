// Configuracion -> Cobro con terminal: conectar el Mercado Pago del negocio y escoger su terminal.
// La tarjeta del menu solo aparece si el servidor dice que este negocio ya puede usarlo.
const terminalPOS = (() => {
 let vigilante = null;
 const el = id => document.getElementById(id);
 const seguro = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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

 const pin = () => `<label class="pc-gris">PIN de administrador<input id="mpPin" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>`;
 const error = e => { const n = el("mpError"); if (n) n.textContent = e.message || String(e); };
 const pintar = cuerpo => { pantalla().innerHTML = `<div class="pc-pagina">${cuerpo}<p class="pc-error" id="mpError" role="alert"></p></div>`; };

 function abrir() {
  if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
  pantalla().style.display = "block";
  if (typeof actualizarTopbarContexto === "function") actualizarTopbarContexto("Cobro con terminal", "Tu Mercado Pago conectado a Nexo", "terminal");
  return cargar();
 }

 const portada = (titulo, texto) => `<header class="pc-portada"><div><h2 style="margin:0">${titulo}</h2><p>${texto}</p></div></header>`;

 async function cargar() {
  clearInterval(vigilante);
  pintar("<p class='pc-gris'>Cargando…</p>");
  try {
   const estado = await pedir("/mercadopago/estado");
   if (!estado.disponible) return pintar(portada("Todavía no disponible", "El cobro con terminal aún no está activado para tu negocio."));
   if (!estado.conectado) {
    return pintar(`${portada("Cobra sin teclear el total", "Nexo manda la cuenta a tu terminal Point Smart. El dinero cae en tu Mercado Pago.")}
     <ul class="pc-ventajas"><li><b>1. Autoriza</b>Entras a tu Mercado Pago y aceptas. Nexo nunca ve tu contraseña.</li><li><b>2. Escoge tu terminal</b>La que tienes en el mostrador.</li><li><b>3. Cobra</b>El total aparece solo en la terminal.</li></ul>
     ${pin()}<button type="button" class="pc-secundario" onclick="terminalPOS.conectar()">Conectar mi Mercado Pago</button>`);
   }
   const { terminales, elegida } = await pedir("/mercadopago/terminales");
   const filas = terminales.map(t => `<article class="pc-equipo${t.id === elegida ? " pc-esta" : ""}"><div><b>${seguro(t.id.split("__")[1] || t.id)}</b><small>Número de serie (está atrás de la terminal)</small></div>${t.id === elegida ? '<span class="pc-etiqueta">En uso</span>' : `<button type="button" class="pc-quitar" data-id="${seguro(t.id)}" onclick="terminalPOS.usar(this.dataset.id)">Usar esta</button>`}</article>`).join("");
   pintar(`${portada(elegida ? "✓ Lista para cobrar" : "Escoge tu terminal", "Al escogerla, la terminal queda en modo punto de venta: el total lo manda Nexo.")}
    <div class="pc-rejilla">${filas || "<p class='pc-gris'>Tu cuenta no tiene terminales. Enciéndela, inicia sesión en ella con esta cuenta y vuelve a intentar.</p>"}</div>
    ${pin()}<button type="button" class="pc-secundario" onclick="terminalPOS.desconectar()">Desconectar y dejar la terminal como estaba</button>`);
  } catch (e) {
   pintar(`<h2>No se pudo cargar</h2><button type="button" class="pc-secundario" onclick="terminalPOS.cargar()">Intentar de nuevo</button>`);
   error(e);
  }
 }

 async function conectar() {
  try {
   const { url } = await pedir("/mercadopago/conectar", { pin: el("mpPin").value });
   window.open(url, "_blank", "noopener");
   pintar(`${portada("Autoriza en la ventana que se abrió", "Cuando termines, regresa aquí. Esta pantalla se actualiza sola.")}<button type="button" class="pc-secundario" onclick="terminalPOS.cargar()">Cancelar</button>`);
   vigilante = setInterval(async () => {
    if (pantalla().offsetParent === null) return clearInterval(vigilante);
    try { if ((await pedir("/mercadopago/estado")).conectado) cargar(); } catch { /* se reintenta */ }
   }, 3000);
  } catch (e) { error(e); }
 }

 async function usar(id) {
  try { await pedir("/mercadopago/terminal", { id, pin: el("mpPin").value }); await cargar(); }
  catch (e) { error(e); }
 }

 async function desconectar() {
  try { await pedir("/mercadopago/desconectar", { pin: el("mpPin").value }); await cargar(); }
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
 return { abrir, cargar, conectar, usar, desconectar };
})();
