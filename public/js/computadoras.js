// "Conectar otra computadora" por pasos. En la computadora que ya se usa: Configuracion ->
// Computadoras. En la nueva: bienvenida -> "Ya tengo Nexo en otra computadora".
const computadorasPOS = (() => {
 let vigilante = null;
 let tokenNuevo = "";

 const el = id => document.getElementById(id);
 const seguro = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

 async function pedir(url, opciones = {}) {
  const token = tokenNuevo || (typeof dispositivoTokenActual === "function" ? dispositivoTokenActual() : "");
  const respuesta = await fetch(url, {
   ...opciones,
   headers: { "Content-Type": "application/json", ...(token ? { "x-dispositivo-token": token } : {}), ...(opciones.headers || {}) }
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo completar. Intenta de nuevo.");
  return datos;
 }

 function detener() {
  clearInterval(vigilante);
  vigilante = null;
 }

 function cerrar() {
  detener();
  el("pcAsistente")?.remove();
 }

 function pintar(paso, cuerpo, sinCerrar) {
  let capa = el("pcAsistente");
  if (!capa) {
   capa = document.createElement("div");
   capa.id = "pcAsistente";
   capa.className = "pc-capa";
   capa.setAttribute("role", "dialog");
   capa.setAttribute("aria-modal", "true");
   document.body.appendChild(capa);
  }
  capa.innerHTML = `<div class="pc-caja"><div class="pc-barra"><span>${seguro(paso)}</span>${sinCerrar ? "" : '<button type="button" onclick="computadorasPOS.cerrar()" aria-label="Cerrar">×</button>'}</div><div class="pc-cuerpo">${cuerpo}<p class="pc-error" id="pcError" role="alert"></p></div></div>`;
  capa.querySelector("input")?.focus();
 }

 const error = e => { const n = el("pcError"); if (n) n.textContent = e.message || String(e); };

 // ----- En la computadora que ya se usa

 async function abrirLista() {
  detener();
  pintar("Computadoras y equipos", "<p class='pc-gris'>Cargando…</p>");
  try {
   const datos = await pedir("/computadoras");
   const filas = datos.equipos.map(e => `<div class="pc-fila"><span><b>${seguro(e.nombre || "Equipo")}</b><small>${e.esEsta ? "Esta computadora" : "Último uso: " + (e.ultimoUsoAt ? new Date(e.ultimoUsoAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : "sin usar")}</small></span><span class="pc-ok">● Conectado</span></div>`).join("");
   pintar("Computadoras y equipos", `<h2>Tus equipos conectados</h2>${filas}<button type="button" class="pc-boton" onclick="computadorasPOS.pedirPin()">+ Agregar computadora</button><p class="pc-gris">${datos.limite === null ? `${datos.equipos.length} conectados.` : `Usas ${datos.equipos.length} de ${datos.limite}.`}</p>`);
  } catch (e) {
   pintar("Computadoras y equipos", "<h2>No se pudo cargar</h2>");
   error(e);
  }
 }

 function pedirPin() {
  pintar("Agregar computadora", `<h2>Confirma que eres el administrador</h2><input id="pcPin" type="password" inputmode="numeric" maxlength="8" placeholder="Tu PIN" autocomplete="off" onkeydown="if(event.key==='Enter')computadorasPOS.pedirCodigo()"><button type="button" class="pc-boton" onclick="computadorasPOS.pedirCodigo()">Continuar</button>`);
 }

 async function pedirCodigo() {
  try {
   const datos = await pedir("/computadoras/codigo", { method: "POST", body: JSON.stringify({ pin: el("pcPin").value }) });
   const mensaje = encodeURIComponent("Instala Nexo en la otra computadora: https://nexoposoficial.com/descargar");
   pintar("Agregar computadora", `<h2>En la otra computadora instala Nexo, elige “Ya tengo Nexo en otra computadora” y escribe este código</h2><div class="pc-codigo">${datos.codigo.slice(0, 3)} ${datos.codigo.slice(3)}</div><p class="pc-gris">Vence en ${datos.minutos} minutos y sirve una sola vez. No necesitas dar tu contraseña.</p><button type="button" class="pc-boton pc-claro" onclick="window.open('https://wa.me/?text=${mensaje}','_blank','noopener')">Mandar la descarga por WhatsApp</button><p class="pc-gris" id="pcEspera">⏳ Esperando a la otra computadora…</p>`);
   detener();
   vigilante = setInterval(async () => {
    try {
     const estado = await pedir(`/computadoras/codigo/${datos.id}`);
     if (estado.usado) {
      detener();
      pintar("Agregar computadora", `<h2 class="pc-ok">✓ ${seguro(!estado.nombre || estado.nombre === "Otra computadora" ? "La otra computadora" : estado.nombre)} quedó conectada</h2><button type="button" class="pc-boton" onclick="computadorasPOS.abrirLista()">Ver mis equipos</button>`);
     } else if (estado.vencido) {
      detener();
      if (el("pcEspera")) el("pcEspera").textContent = "El código venció. Cierra y pide otro.";
     }
    } catch { /* sin conexion un momento: se reintenta */ }
   }, 3000);
  } catch (e) {
   error(e);
  }
 }

 // ----- En la computadora nueva

 function conectar() {
  tokenNuevo = "";
  pintar("Computadora nueva", `<h2>Escribe el código de 6 números</h2><p class="pc-gris">Lo sacas en la otra computadora: Configuración → Computadoras → Agregar computadora.</p><input id="pcCodigo" class="pc-codigo" inputmode="numeric" maxlength="7" placeholder="000 000" autocomplete="off" onkeydown="if(event.key==='Enter')computadorasPOS.enviarCodigo()"><button type="button" class="pc-boton" id="pcConectar" onclick="computadorasPOS.enviarCodigo()">Conectar</button>`);
 }

 async function enviarCodigo() {
  const boton = el("pcConectar");
  boton.disabled = true;
  try {
   const datos = await pedir("/computadoras/conectar", { method: "POST", body: JSON.stringify({ codigo: el("pcCodigo").value }) });
   tokenNuevo = datos.token;
   const negocio = (await pedir("/negocio-actual")).negocio;
   guardarConfiguracionNegocioDesdeServidor(negocio);
   localStorage.setItem(DISPOSITIVO_TOKEN_KEY, datos.token);
   try {
    await window.nexoDesktop?.saveDeviceLink?.({ dispositivoToken: datos.token, negocioSlug: negocio.slug || "" });
   } catch { /* el token ya quedo guardado en la app */ }
   await aparatos();
  } catch (e) {
   boton.disabled = false;
   error(e);
  }
 }

 async function aparatos() {
  let impresoras = [];
  try {
   const r = await window.nexoDesktop?.listPrinters?.();
   impresoras = Array.isArray(r) ? r : (r?.printers || []);
  } catch { /* sin lista de impresoras */ }
  const opciones = impresoras.map(i => `<option value="${seguro(i.name)}">${seguro(i.displayName || i.name)}</option>`).join("");
  pintar("Tu computadora nueva", `<h2>Ponle nombre y prueba tus aparatos</h2><label>¿Cómo se llama?<input id="pcNombre" maxlength="60" value="Caja 2"></label><label>Lector: escanea cualquier producto<input id="pcLector" placeholder="Escanea aquí" onkeydown="if(event.key==='Enter'){document.getElementById('pcLectorOk').textContent=this.value.trim().length>3?'✓ El lector funciona':'';this.select()}"><span class="pc-ok" id="pcLectorOk"></span></label>${window.nexoDesktop?.printTicket ? `<label>Impresora de tickets<select id="pcImpresora"><option value="">No tengo / después</option>${opciones}</select></label><div class="pc-dos"><button type="button" class="pc-boton pc-claro" onclick="computadorasPOS.probarImpresora()">Imprimir prueba</button><button type="button" class="pc-boton pc-claro" onclick="computadorasPOS.probarCajon()">Abrir cajón</button></div>` : ""}<button type="button" class="pc-boton" onclick="computadorasPOS.terminar()">Continuar</button>`, true);
 }

 function guardarImpresora() {
  const nombre = el("pcImpresora")?.value || "";
  const config = { ...(configuracionNegocio() || {}), impresoraNombre: nombre };
  localStorage.setItem(CONFIG_NEGOCIO_KEY, JSON.stringify(config));
  return config;
 }

 async function probarImpresora() {
  if (!el("pcImpresora")?.value) return error(new Error("Elige primero tu impresora."));
  const ok = await imprimirTicketPOS("<div style='width:260px;font-family:monospace;padding:16px'><h2>Nexo</h2><p>Prueba de impresión</p></div>", guardarImpresora(), { manual: true, abrirCajon: false });
  error(new Error(ok ? "Prueba enviada a la impresora." : "No se pudo imprimir. Revisa la impresora."));
 }

 async function probarCajon() {
  const r = await window.nexoDesktop.openCashDrawer({ printerName: el("pcImpresora")?.value || "" }).catch(e => ({ ok: false, error: e.message }));
  error(new Error(r?.ok ? "Pulso enviado al cajón." : (r?.error || "No se pudo abrir el cajón.")));
 }

 async function terminar() {
  try {
   const nombre = el("pcNombre").value.trim() || "Caja 2";
   await pedir("/computadoras/esta/nombre", { method: "PUT", body: JSON.stringify({ nombre }) });
   guardarImpresora();
   pintar("Computadora nueva", "<h2>Descargando tu información…</h2>", true);
   const lineas = [];
   try {
    const p = await pedir("/productos");
    const lista = Array.isArray(p) ? p : (p.productos || []);
    lineas.push(`✓ ${lista.length} productos descargados`);
   } catch { lineas.push("• Los productos se descargan al entrar"); }
   try {
    const c = await pedir("/creditos");
    const n = (c.clientes || []).length; lineas.push(`✓ ${n} ${n === 1 ? "cliente" : "clientes"} de crédito`);
   } catch { /* sin permiso o sin creditos */ }
   pintar(nombre, `<h2>${seguro(nombre)} ya está conectada</h2>${lineas.map(l => `<p class="pc-ok">${seguro(l)}</p>`).join("")}<button type="button" class="pc-boton" onclick="computadorasPOS.entrar()">Elegir mi perfil y vender</button>`, true);
  } catch (e) {
   error(e);
  }
 }

 async function entrar() {
  cerrar();
  tokenNuevo = "";
  await inicializarConfiguracionInicial();
 }

 window.abrirComputadorasPOS = () => { mostrarConfiguracion(); abrirLista(); };

 return { abrirLista, pedirPin, pedirCodigo, conectar, enviarCodigo, probarImpresora, probarCajon, terminar, entrar, cerrar };
})();
