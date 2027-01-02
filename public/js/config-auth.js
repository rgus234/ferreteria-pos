const PLANTILLAS_GIRO_NEGOCIO = {
 ferreteria: {
 nombre: "Ferreteria",
 categorias: [
 "Tornilleria",
 "Herramienta manual",
 "Herramienta electrica",
 "Electrico",
 "Plomeria",
 "Pintura y solventes",
 "Construccion",
 "Cementos y morteros",
 "Adhesivos y selladores",
 "Seguridad industrial",
 "Jardineria",
 "Cerrajeria",
 "Fijacion y taquetes",
 "Ferreteria general",
 "Pinturas",
 "Seguridad"
 ],
 unidades: ["pieza", "metro", "kg", "litro", "caja", "paquete", "tramo", "saco", "bulto", "servicio"]
 },
 abarrotes: {
 nombre: "Abarrotes",
 categorias: [
 "Bebidas",
 "Lacteos",
 "Botanas",
 "Abarrotes secos",
 "Limpieza",
 "Higiene",
 "Dulces",
 "Granel",
 "Caducidad corta"
 ],
 unidades: ["pieza", "kg", "gramo", "litro", "caja", "paquete", "servicio"]
 },
 papeleria: {
 nombre: "Papeleria",
 categorias: [
 "Utiles escolares",
 "Oficina",
 "Arte",
 "Impresiones",
 "Copias",
 "Engargolado",
 "Servicios",
 "Tecnologia"
 ],
 unidades: ["pieza", "paquete", "caja", "servicio"]
 },
 vinateria: {
 nombre: "Vinateria",
 categorias: [
 "Cerveza",
 "Vinos",
 "Licores",
 "Refrescos",
 "Botanas",
 "Hielo",
 "Promociones",
 "Caja / six"
 ],
 unidades: ["pieza", "paquete", "caja", "litro", "servicio"]
 },
 general: {
 nombre: "General",
 categorias: [
 "Productos",
 "Servicios",
 "Promociones",
 "Granel",
 "Temporada",
 "Sin categoria"
 ],
 unidades: ["pieza", "kg", "gramo", "litro", "metro", "caja", "paquete", "servicio"]
 }
};

// Giros con arbol curado real en categorias_nexo (Fase 2) -- vinateria
// y general siguen sin taxonomia propia, activarlos solo deja el
// formulario en texto libre para esos productos (sin romper nada).
const GIROS_CON_CATEGORIAS_CURADAS = new Set(["ferreteria", "abarrotes", "papeleria"]);

function dialogoPOS(opciones = {}) {
 const {
 tipo = "info",
 titulo = "Aviso",
 mensaje = "",
 textoAceptar = "Aceptar",
 textoCancelar = "Cancelar",
 mostrarCancelar = false,
 entrada = false,
 valorInicial = "",
 placeholder = "",
 tipoEntrada = "text",
 // Lista de { etiqueta, detalle?, valor }: se pintan como botones y el
 // dialogo resuelve con el valor del que se toque. Con esto no hace
 // falta el boton Aceptar: elegir YA es aceptar.
 lista = null
 } = opciones;

 return new Promise(resolve => {
 let modal =
 document.getElementById("modalDialogoPOS");

 if (!modal) {
 modal = document.createElement("div");
 modal.id = "modalDialogoPOS";
 modal.className = "dialogo-pos-overlay";
 document.body.appendChild(modal);
 }

 const limpiar =
 valor => String(valor ?? "")
 .replace(/&/g, "&amp;")
 .replace(/</g, "&lt;")
 .replace(/>/g, "&gt;")
 .replace(/"/g, "&quot;");

 const iconos = {
 info: "i",
 exito: "OK",
 alerta: "!",
 peligro: "!"
 };

 modal.innerHTML = `
 <div class="dialogo-pos-card dialogo-${tipo}">
 <div class="dialogo-pos-icon">${iconos[tipo] || "i"}</div>
 <div class="dialogo-pos-body">
 <h2>${limpiar(titulo)}</h2>
 <p>${limpiar(mensaje)}</p>
 ${
 entrada
 ? `<input id="dialogoPOSInput" type="${limpiar(tipoEntrada)}" value="${limpiar(valorInicial)}" placeholder="${limpiar(placeholder)}">`
 : ""
 }
 ${
 Array.isArray(lista) && lista.length
 ? `<div class="dialogo-pos-lista">${
 lista.map((o, i) => `
 <button type="button" class="dialogo-opcion" data-indice="${i}">
 <span class="dialogo-opcion-etiqueta">${limpiar(o.etiqueta)}</span>
 ${o.detalle ? `<span class="dialogo-opcion-detalle">${limpiar(o.detalle)}</span>` : ""}
 </button>`).join("")
 }</div>`
 : ""
 }
 <div class="dialogo-pos-actions">
 ${
 mostrarCancelar
 ? `<button type="button" class="dialogo-cancelar">${textoCancelar}</button>`
 : ""
 }
 ${
 Array.isArray(lista) && lista.length
 ? ""
 : `<button type="button" class="dialogo-aceptar">${textoAceptar}</button>`
 }
 </div>
 </div>
 </div>
 `;

 modal.style.display = "flex";

 const cerrar = valor => {
 modal.style.display = "none";
 resolve(valor);
 };

 const input =
 modal.querySelector("#dialogoPOSInput");

 modal.querySelector(".dialogo-aceptar")
 ?.addEventListener("click", () => {
 cerrar(entrada ? input.value : true);
 });

 modal.querySelectorAll(".dialogo-opcion").forEach(boton => {
 boton.addEventListener("click", () => {
 cerrar(lista[Number(boton.dataset.indice)].valor);
 });
 });

 modal.querySelector(".dialogo-cancelar")
 ?.addEventListener("click", () => {
 cerrar(entrada ? null : false);
 });

 modal.addEventListener(
 "click",
 event => {
 if (event.target === modal && mostrarCancelar) {
 cerrar(entrada ? null : false);
 }
 },
 { once: true }
 );

 modal.addEventListener(
 "keydown",
 event => {
 if (event.key === "Escape" && mostrarCancelar) {
 cerrar(entrada ? null : false);
 }

 if (event.key === "Enter") {
 cerrar(entrada ? input?.value : true);
 }
 },
 { once: true }
 );

 (input || modal.querySelector(".dialogo-aceptar"))?.focus();
 input?.select();
 });
}

function alertaPOS(mensaje, titulo = "Aviso", tipo = "info") {
 mostrarToastPOS(mensaje, { titulo, tipo });
 return Promise.resolve(true);
}

function confirmarPOS(mensaje, titulo = "Confirmar", tipo = "alerta") {
 return dialogoPOS({
 tipo,
 titulo,
 mensaje,
 mostrarCancelar: true,
 textoAceptar: "Confirmar",
 textoCancelar: "Cancelar"
 });
}

function pedirTextoPOS(mensaje, valorInicial = "", titulo = "Completar dato") {
 return dialogoPOS({
 tipo: "info",
 titulo,
 mensaje,
 entrada: true,
 valorInicial,
 mostrarCancelar: true,
 textoAceptar: "Guardar",
 textoCancelar: "Cancelar"
 });
}

function pedirPasswordPOS(mensaje, titulo = "Completar dato") {
 return dialogoPOS({
 tipo: "info",
 titulo,
 mensaje,
 entrada: true,
 tipoEntrada: "password",
 mostrarCancelar: true,
 textoAceptar: "Continuar",
 textoCancelar: "Cancelar"
 });
}

window.alert = mensaje => {
 alertaPOS(String(mensaje || ""));
};

const MODULOS_SISTEMA = [
 { clave: "inicio", nombre: "Inicio / Dashboard" },
 { clave: "puntoVenta", nombre: "Punto de venta" },
 { clave: "inventario", nombre: "Inventario" },
 { clave: "inventarioBajo", nombre: "Inventario bajo" },
 { clave: "reportes", nombre: "Reportes / Ventas" },
 { clave: "clientes", nombre: "Clientes" },
 { clave: "proveedores", nombre: "Proveedores" },
 { clave: "catalogo", nombre: "Catalogo proveedor" },
 { clave: "recepcion", nombre: "Recepcion" },
 { clave: "caja", nombre: "Caja" },
 { clave: "finanzas", nombre: "Finanzas" },
 { clave: "pedidos", nombre: "Pedidos" },
 { clave: "ajustes", nombre: "Ajustes" },
 { clave: "dueno", nombre: "App dueno" },
 { clave: "configuracion", nombre: "Configuracion" }
];

const WIDGETS_DASHBOARD = [
 { clave: "productos", nombre: "Productos" },
 { clave: "inventarioBajo", nombre: "Inventario bajo" },
 { clave: "ventas", nombre: "Ultimas ventas" },
 { clave: "credito", nombre: "Credito pendiente" },
 { clave: "alertas", nombre: "Alertas de inventario" },
 { clave: "ultimasVentas", nombre: "Lista de ultimas ventas" }
];

// Fase 3.2 del ecosistema Nexo: estos son los permisos granulares de
// rbac.js (PERMISOS.*), distintos de MODULOS_SISTEMA de arriba -- los
// de arriba controlan que ve el empleado en el POS de escritorio (PIN
// + equipo vinculado), estos controlan que puede HACER un empleado
// desde /dueno con su propia cuenta Nexo (negocio_miembros.permisos).
const PERMISOS_NEXO = [
 { clave: "hacer_ventas", nombre: "Cobrar ventas", descripcion: "Puede vender desde la pestana Vender de /dueno" },
 { clave: "hacer_corte", nombre: "Abrir y cerrar caja", descripcion: "Puede abrir turno y hacer el corte desde /dueno" },
 { clave: "ver_pedidos", nombre: "Ver pedidos de Nexo Market", descripcion: "Puede ver la lista de pedidos en /dueno" },
 { clave: "gestionar_pedidos", nombre: "Gestionar pedidos de Nexo Market", descripcion: "Puede aceptar, preparar y entregar pedidos" },
 { clave: "ver_inventario", nombre: "Ver inventario", descripcion: "Puede consultar el inventario desde /dueno" },
 { clave: "modificar_inventario", nombre: "Modificar inventario", descripcion: "Puede editar productos y existencias desde /dueno" },
 { clave: "ver_reportes", nombre: "Ver reportes", descripcion: "Puede ver reportes de ventas del negocio" },
 { clave: "administrar_usuarios", nombre: "Administrar empleados", descripcion: "Puede ver, crear, editar y eliminar otros empleados -- otorgalo con cuidado" },
 { clave: "ver_credito", nombre: "Ver creditos", descripcion: "Puede consultar la pantalla de Creditos: saldos, vencimientos y solicitudes" },
 { clave: "gestionar_credito", nombre: "Gestionar creditos", descripcion: "Puede dar de alta clientes de credito y modificar su limite o plazo" },
 { clave: "registrar_abonos_credito", nombre: "Registrar abonos de credito", descripcion: "Puede recibir pagos a cuenta de un cliente de credito" },
 { clave: "aprobar_solicitudes_credito", nombre: "Aprobar solicitudes de credito", descripcion: "Puede revisar, aprobar o rechazar solicitudes de credito -- incluye ver la identificacion oficial adjunta" }
];

function configuracionNegocio() {
 try {
 return JSON.parse(
 localStorage.getItem(CONFIG_NEGOCIO_KEY) || "null"
 );
 } catch (error) {
 return null;
 }
}

function inicialesNegocio(nombre) {
 return String(nombre || "Nexo")
 .split(/\s+/)
 .filter(Boolean)
 .slice(0, 2)
 .map(parte => parte[0])
 .join("")
 .toUpperCase() || "POS";
}

function logoMarcaHtml(configuracion) {
 if (configuracion?.logo) {
 return `
 <img
 class="brand-logo-img"
 src="${configuracion.logo}"
 alt="Logo ${configuracion.nombre}"
 >
 `;
 }

 return `
 <span class="brand-logo-fallback">
 ${inicialesNegocio(configuracion?.nombre)}
 </span>
 `;
}

function aplicarConfiguracionNegocio(configuracion) {
 if (!configuracion) return;

 if (!configuracion.negocioSlug) {
 configuracion.negocioSlug =
 normalizarSlugNegocio(configuracion.nombre);

 localStorage.setItem(
 CONFIG_NEGOCIO_KEY,
 JSON.stringify(configuracion)
 );
 }

 guardarNegocioActivo(configuracion.negocioSlug);

 if (window.perfilNegocio) window.perfilNegocio.aplicar();

 document.title =
 configuracion.nombre || "POS Ferreteria";

 document.documentElement.style.setProperty(
 "--brand-color",
 configuracion.color || "#0d6efd"
 );

 const marcaSidebar =
 document.getElementById("marcaSidebar");

 if (marcaSidebar) {
 marcaSidebar.innerHTML = `
 <div class="brand-sidebar">
 ${logoMarcaHtml(configuracion)}
 <span>${configuracion.nombre}</span>
 </div>
 `;
 }

 const loginMarca =
 document.getElementById("loginMarcaNegocio");

 if (loginMarca) {
 loginMarca.innerHTML = `
 <div class="login-brand-logo">
 ${logoMarcaHtml(configuracion)}
 </div>
 <strong>${configuracion.nombre}</strong>
 <span>${configuracion.slogan || "Sistema de punto de venta"}</span>
 `;
 }
}

function actualizarBotonModo() {
 const boton =
 document.getElementById("btnModoDashboard");

 if (boton) {
 boton.innerHTML =
 document.body.classList.contains("oscuro")
 ? " Modo claro"
 : " Modo oscuro";
 }

 const botonTopbar =
 document.getElementById("btnTemaPOS");

 if (botonTopbar && typeof iconoUISVG === "function" && typeof temaIconoDestinoPOS === "function") {
 botonTopbar.innerHTML = iconoUISVG(temaIconoDestinoPOS());
 }
}

function aplicarPreferenciaTema() {
 const tema =
 localStorage.getItem(TEMA_POS_KEY);

 document.body.classList.toggle(
 "oscuro",
 tema === "oscuro"
 );

 actualizarBotonModo();
}

// Guarda con que nivel de precio arranca cada venta.
//
// Va al SERVIDOR, no solo al localStorage de este equipo: es una regla
// del negocio y debe ser la misma en todas sus cajas. La copia local
// solo sirve para que el POS pueda arrancar sin esperar la red.
async function guardarNivelPrecioNegocio(nivel) {
 const estado = document.getElementById("configNivelPrecioEstado");
 const decir = (texto, ok) => {
  if (!estado) return;
  estado.textContent = texto;
  estado.style.color = ok === false ? "var(--color-peligro, #c0392b)" : "";
 };

 try {
  const respuesta = await fetch("/negocio-actual/nivel-precio", {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ nivel })
  });

  const datos = await respuesta.json().catch(() => null);

  if (!datos || !datos.ok) {
   decir("No se pudo guardar. Revisa tu conexion.", false);
   return;
  }

  // La copia local solo despues de que el servidor confirmo: si se
  // guardara antes, esta caja cobraria a un nivel que el resto del
  // negocio no tiene.
  const actual = configuracionNegocio() || {};
  localStorage.setItem(
   CONFIG_NEGOCIO_KEY,
   JSON.stringify({ ...actual, nivelPrecioPorDefecto: nivel })
  );

  decir("Guardado. Si un cliente de credito tiene su propio nivel, ese manda.");
 } catch (error) {
  decir("No se pudo guardar. Revisa tu conexion.", false);
 }
}

function guardarConfiguracionNegocioDesdeServidor(negocio) {
 // Preserva giroNegocio de lo que ya hubiera en este equipo -- esta
 // funcion reconstruye el objeto completo de configuracion en cada
 // reconexion/login, y al no incluirlo antes lo borraba en silencio.
 // El servidor es la fuente real desde la migracion de Fase 1 (tabla
 // negocio_giros, ver giroNegocioEsFerreteria en product-inventory.js),
 // pero esta copia local sigue usandose para preseleccionar el select
 // de Configuracion mientras carga.
 const actual = configuracionNegocio() || {};

 // Lo que se configura solo en ESTA computadora (opciones del ticket: mensaje, redes,
 // IVA, codigo de barras, cajero...; impresora, ancho, copias) vive unicamente aqui.
 // Antes se reconstruia todo de cero en cada inicio de sesion y esas opciones se
 // perdian (el ticket salia con valores de fabrica). Solo se heredan si es el MISMO
 // negocio; lo que viene del servidor sigue mandando.
 const propiasDelEquipo = actual.negocioSlug === negocio.slug ? actual : {};

 const configuracionReconstruida = {
 ...propiasDelEquipo,
 negocioSlug: negocio.slug,
 nombre: negocio.nombre,
 // El eslogan ahora puede venir del servidor (asistente de inicio). Si el
 // negocio no tiene uno guardado queda vacio, igual que antes.
 slogan: negocio.slogan || "",
 telefono: negocio.telefono || "",
 direccion: negocio.direccion || "",
 color: negocio.color || "#0d6efd",
 logo: negocio.logo || null,
 adminNombre: "",
 giroNegocio: actual.giroNegocio || "ferreteria",
 // Tipo de negocio ESTRICTO (negocios.giro): define menu y formularios. Ver perfil-negocio.js.
 perfilNegocio: String(negocio.giro || "").trim().toLowerCase() || actual.perfilNegocio || null,
 // Giros activos (ferreteria + abarrotes = "ambos"): ver perfilTieneAbarrotes en perfil-negocio.js.
 // Solo se hereda el de antes si es el MISMO negocio: otro negocio en esta computadora trae sus propios giros.
 girosActivos: Array.isArray(negocio.girosActivos) ? negocio.girosActivos : (actual.negocioSlug === negocio.slug ? (actual.girosActivos || null) : null),
 // Con que nivel de precio arranca cada venta. Viene del NEGOCIO (una
 // sola vez para todas sus cajas), no de este equipo. Se guarda aqui
 // nada mas para que el POS pueda arrancar sin esperar la red; la
 // fuente real es negocios.nivel_precio_por_defecto.
 nivelPrecioPorDefecto:
 negocio.nivel_precio_por_defecto || actual.nivelPrecioPorDefecto || "mayoreo",
 fechaConfiguracion: new Date().toISOString()
 };

 // Equipo de ESTA computadora (lo elige el asistente de inicio o Configuracion).
 for (const clave of ["usaLector", "imprimirAutomatico", "abrirCajonDespuesTicket"]) {
 if (actual[clave] !== undefined) configuracionReconstruida[clave] = actual[clave];
 }

 // Los ajustes de impresion de ESTA computadora (ancho, impresora, copias...) tienen su propia copia y mandan encima.
 localStorage.setItem(
 CONFIG_NEGOCIO_KEY,
 JSON.stringify(typeof aplicarAjustesImpresionEquipo === "function" ? aplicarAjustesImpresionEquipo(configuracionReconstruida) : configuracionReconstruida)
 );

 // Lo guardado desde otra computadora manda sobre esta copia recien armada.
 setTimeout(() => window.nexoAjustes?.sincronizar(), 800);
 guardarNegocioActivo(negocio.slug);

 return configuracionReconstruida;
}

async function intentarReconexionAutomaticaNegocio() {
 try {
 if (!window.nexoDesktop || typeof window.nexoDesktop.getConfig !== "function") return false;

 const configDesktop =
 await window.nexoDesktop.getConfig();

 if (!configDesktop?.activatedAt || !configDesktop?.dispositivoToken) return false;

 // El token del dispositivo se manda explicito aqui (en vez de dejar que
 // el interceptor global de fetch lo tome de localStorage) porque este
 // camino existe justo para cuando localStorage esta vacio -- el token
 // guardado en disco por Electron (apps/desktop/main.js) es la unica
 // copia que puede quedar viva en ese caso.
 const respuesta =
 await fetch("/negocio-actual", {
 headers: { "x-dispositivo-token": configDesktop.dispositivoToken }
 });

 if (!respuesta.ok) return false;

 const datos =
 await respuesta.json();

 const negocio =
 datos?.negocio;

 if (!datos?.ok || !negocio?.nombre || !negocio?.slug) return false;

 guardarConfiguracionNegocioDesdeServidor(negocio);
 localStorage.setItem(DISPOSITIVO_TOKEN_KEY, configDesktop.dispositivoToken);

 return true;
 } catch (error) {
 console.warn("No se pudo reconectar automaticamente con el negocio activado", error);
 return false;
 }
}

async function abrirBuscarNegocioSetup() {
 let modal =
 document.getElementById("modalBuscarNegocioSetup");

 if (!modal) {
 modal = document.createElement("div");
 modal.id = "modalBuscarNegocioSetup";
 modal.className = "modal-personalizado modal-buscar-negocio";
 document.body.appendChild(modal);
 }

 modal.innerHTML = `
 <div class="modal-card buscar-negocio-card">
 <div class="modal-card-header">
 <div>
 <span>Reconectar</span>
 <h3>Inicia sesion</h3>
 </div>
 <button type="button" onclick="cerrarBuscarNegocioSetup()">Cerrar</button>
 </div>
 <p class="buscar-negocio-ayuda">Entra con el correo y la contrasena de tu cuenta de Nexo.</p>

 <div id="loginCuentaError" class="login-cuenta-error" style="display:none;"></div>

 <label class="login-cuenta-campo">
 Correo
 <input type="email" id="loginCuentaCorreo" placeholder="tu@correo.com" autocomplete="username">
 </label>
 <label class="login-cuenta-campo">
 Contrasena
 <input type="password" id="loginCuentaPassword" placeholder="Tu contrasena" autocomplete="current-password">
 </label>

 <button type="button" class="btn-login-cuenta" id="btnLoginCuenta" onclick="iniciarSesionCuenta()">Entrar</button>

 <div class="buscar-negocio-enlaces">
 <button type="button" onclick="abrirOlvidePasswordCuenta()">¿Olvidaste tu contrasena?</button>
 <button type="button" onclick="alternarBusquedaNegocioSetup()">No recuerdo mi correo, buscar por nombre o telefono</button>
 </div>

 <div id="buscarNegocioSetupSeccion" style="display:none;">
 <input type="text" id="buscarNegocioSetupInput" placeholder="Nombre o telefono del negocio..." oninput="buscarNegocioSetup(this.value)">
 <div id="resultadosBuscarNegocioSetup" class="buscar-negocio-resultados"></div>
 </div>
 </div>
 `;

 modal.style.display = "flex";

 setTimeout(() => document.getElementById("loginCuentaCorreo")?.focus(), 50);
}

function alternarBusquedaNegocioSetup() {
 const seccion =
 document.getElementById("buscarNegocioSetupSeccion");

 if (!seccion) return;

 const mostrar =
 seccion.style.display === "none";

 seccion.style.display = mostrar ? "block" : "none";

 if (mostrar) {
 setTimeout(() => document.getElementById("buscarNegocioSetupInput")?.focus(), 50);
 }
}

async function iniciarSesionCuenta() {
 const correo =
 document.getElementById("loginCuentaCorreo")?.value.trim();

 const password =
 document.getElementById("loginCuentaPassword")?.value || "";

 const cajaError =
 document.getElementById("loginCuentaError");

 const boton =
 document.getElementById("btnLoginCuenta");

 if (cajaError) cajaError.style.display = "none";

 if (!correo || !password) {
 if (cajaError) {
 cajaError.textContent = "Escribe tu correo y tu contrasena.";
 cajaError.style.display = "block";
 }
 return;
 }

 if (boton) {
 boton.disabled = true;
 boton.textContent = "Entrando...";
 }

 try {
 const respuesta =
 await fetch("/cuenta/login", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ correo, password })
 });

 const datos =
 await respuesta.json();

 if (!datos.ok) {
 if (cajaError) {
 cajaError.textContent = datos.error || "No se pudo iniciar sesion.";
 cajaError.style.display = "block";
 }

 if (datos.correoSinVerificar) {
 const reenviar = await confirmarPOS(
 "¿Quieres que te reenviemos el correo de verificacion?",
 "Correo sin verificar"
 );

 if (reenviar) {
 try {
 await fetch("/cuenta/reenviar-verificacion", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ correo })
 });
 await alertaPOS("Te mandamos un nuevo correo de verificacion. Revisa tu bandeja de entrada.", "Listo", "exito");
 } catch (error) {
 await alertaPOS("No se pudo conectar. Revisa tu internet e intenta de nuevo.", "Sin conexion", "alerta");
 }
 }
 }

 return;
 }

 localStorage.setItem(CUENTA_SESION_TOKEN_KEY, datos.token);

 guardarConfiguracionNegocioDesdeServidor(datos.negocio);

 try {
 await vincularDispositivoActual(datos.token);
 } catch (error) {
 await alertaPOS(
 "Iniciaste sesion pero no se pudo vincular este equipo. Intenta de nuevo cuando tengas internet.",
 "Aviso",
 "alerta"
 );
 }

 cerrarBuscarNegocioSetup();

 await inicializarConfiguracionInicial();
 } catch (error) {
 if (cajaError) {
 cajaError.textContent = "No se pudo conectar. Revisa tu internet e intenta de nuevo.";
 cajaError.style.display = "block";
 }
 } finally {
 if (boton) {
 boton.disabled = false;
 boton.textContent = "Entrar";
 }
 }
}

async function pedirCodigoRecuperacionCuenta(correo) {
 try {
 await fetch("/cuenta/olvide-password", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ correo })
 });
 return true;
 } catch (error) {
 await alertaPOS("No se pudo conectar. Revisa tu internet e intenta de nuevo.", "Sin conexion", "alerta");
 return false;
 }
}

async function abrirOlvidePasswordCuenta() {
 const correoPrellenado =
 document.getElementById("loginCuentaCorreo")?.value.trim() || "";

 const correo = await pedirTextoPOS(
 "Escribe el correo de tu cuenta. Te mandaremos un codigo de 6 digitos.",
 correoPrellenado,
 "Recuperar contrasena"
 );

 if (!correo) return;

 const correoLimpio = correo.trim();

 if (!(await pedirCodigoRecuperacionCuenta(correoLimpio))) return;

 await alertaPOS(
 "Si el correo esta registrado, te enviamos un codigo de 6 digitos. Revisa tu bandeja de entrada (y spam).",
 "Revisa tu correo",
 "exito"
 );

 let tokenRestablecimiento = null;

 while (!tokenRestablecimiento) {
 const codigo = await pedirTextoPOS(
 "Escribe el codigo de 6 digitos que te enviamos por correo.",
 "",
 "Verificar codigo"
 );

 if (!codigo) return;

 try {
 const respuesta = await fetch("/cuenta/verificar-codigo-reset", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ correo: correoLimpio, codigo: codigo.trim() })
 });

 const datos = await respuesta.json();

 if (!datos.ok) {
 const reenviar = await confirmarPOS(
 `${datos.error || "Codigo invalido o vencido."} ¿Quieres que te mandemos un codigo nuevo?`,
 "No se pudo verificar"
 );

 if (reenviar) {
 if (!(await pedirCodigoRecuperacionCuenta(correoLimpio))) return;
 await alertaPOS("Te mandamos un codigo nuevo. Revisa tu correo.", "Codigo reenviado", "exito");
 }

 continue;
 }

 tokenRestablecimiento = datos.tokenRestablecimiento;
 } catch (error) {
 await alertaPOS("No se pudo conectar. Revisa tu internet e intenta de nuevo.", "Sin conexion", "alerta");
 return;
 }
 }

 while (true) {
 const nuevaPassword = await pedirPasswordPOS(
 "Escribe tu nueva contrasena (minimo 8 caracteres).",
 "Nueva contrasena"
 );

 if (!nuevaPassword) return;

 const confirmarPassword = await pedirPasswordPOS(
 "Escribe de nuevo tu nueva contrasena para confirmarla.",
 "Confirmar contrasena"
 );

 if (!confirmarPassword) return;

 try {
 const respuesta = await fetch("/cuenta/restablecer-password", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ tokenRestablecimiento, password: nuevaPassword, confirmarPassword })
 });

 const datos = await respuesta.json();

 if (!datos.ok) {
 await alertaPOS(datos.error || "No se pudo cambiar la contrasena.", "Intenta de nuevo", "alerta");
 continue;
 }

 await alertaPOS("Tu contrasena se cambio correctamente. Ya puedes iniciar sesion con ella.", "Listo", "exito");

 const campoCorreo = document.getElementById("loginCuentaCorreo");
 const campoPassword = document.getElementById("loginCuentaPassword");

 if (campoCorreo) campoCorreo.value = correo.trim();
 if (campoPassword) campoPassword.value = "";

 return;
 } catch (error) {
 await alertaPOS("No se pudo conectar. Revisa tu internet e intenta de nuevo.", "Sin conexion", "alerta");
 return;
 }
 }
}

function cerrarBuscarNegocioSetup() {
 const modal =
 document.getElementById("modalBuscarNegocioSetup");

 if (modal) modal.style.display = "none";
}

let temporizadorBusquedaNegocioSetup = null;

function buscarNegocioSetup(texto) {
 clearTimeout(temporizadorBusquedaNegocioSetup);

 const contenedor =
 document.getElementById("resultadosBuscarNegocioSetup");

 if (!contenedor) return;

 const limpio =
 String(texto || "").trim();

 if (limpio.length < 3) {
 contenedor.innerHTML =
 limpio ? `<div class="buscar-negocio-vacio">Escribe al menos 3 letras.</div>` : "";
 return;
 }

 contenedor.innerHTML =
 `<div class="buscar-negocio-vacio">Buscando...</div>`;

 temporizadorBusquedaNegocioSetup = setTimeout(async () => {
 try {
 const respuesta =
 await fetch(`/negocios/buscar?q=${encodeURIComponent(limpio)}`);

 const datos =
 await respuesta.json();

 const negocios =
 datos?.negocios || [];

 if (!negocios.length) {
 contenedor.innerHTML =
 `<div class="buscar-negocio-vacio">Sin resultados para "${escaparPOS(limpio)}".</div>`;
 return;
 }

 contenedor.innerHTML =
 negocios.map(n => `
 <button type="button" class="buscar-negocio-resultado" onclick="seleccionarNegocioEncontradoSetup('${encodeURIComponent(n.slug)}')">
 ${escaparPOS(n.nombre)}
 </button>
 `).join("");
 } catch (error) {
 contenedor.innerHTML =
 `<div class="buscar-negocio-vacio">No se pudo buscar. Revisa tu conexion.</div>`;
 }
 }, 300);
}

async function seleccionarNegocioEncontradoSetup(slugCodificado) {
 const slug =
 decodeURIComponent(slugCodificado);

 guardarNegocioActivo(slug);

 const respuesta =
 await fetch("/negocio-actual");

 const datos =
 await respuesta.json().catch(() => null);

 const negocio =
 datos?.negocio;

 if (!datos?.ok || !negocio) {
 await alertaPOS("No se pudo conectar con ese negocio. Intenta de nuevo.", "Reconectar", "peligro");
 return;
 }

 guardarConfiguracionNegocioDesdeServidor(negocio);

 cerrarBuscarNegocioSetup();

 await inicializarConfiguracionInicial();
}

// "?accion=iniciar-sesion" (boton de la pagina publica) abre el acceso por correo UNA vez:
// se quita de la direccion para que, ya con la sesion iniciada, el cuadro no vuelva a salir.
function consumirAccionIniciarSesion() {
 const parametros = new URLSearchParams(window.location.search);

 if (parametros.get("accion") !== "iniciar-sesion") return false;

 try {
  parametros.delete("accion");
  const consulta = parametros.toString();
  window.history.replaceState(null, "", window.location.pathname + (consulta ? "?" + consulta : "") + window.location.hash);
 } catch (error) {
  // sin historial: se queda como esta
 }

 return true;
}

async function inicializarConfiguracionInicial() {
 let configuracion =
 configuracionNegocio();

 if (!configuracion && await intentarReconexionAutomaticaNegocio()) {
 configuracion = configuracionNegocio();
 }

 if (!configuracion) {
 document.getElementById("configuracionInicial").style.display =
 "flex";

 document.getElementById("login").style.display =
 "none";

 document.getElementById("sistema").style.display =
 "none";

 setTimeout(() => {
  document
  .getElementById("setupNombreNegocio")
  ?.focus();

  cambiarPasoSetup(0);

  if (consumirAccionIniciarSesion()) {
  abrirBuscarNegocioSetup();
  }
  }, 50);

 const campoNombre =
 document.getElementById("setupNombreNegocio");

 const campoCodigo =
 document.getElementById("setupCodigoNegocio");

 const campoColor =
 document.getElementById("setupColorNegocio");

 campoNombre?.addEventListener("input", () => {
 const preview =
 document.getElementById("previewLogoNegocio");

  if (preview && !logoConfiguracionTemporal) {
  preview.innerHTML =
  campoNombre.value.trim()
  ? inicialesNegocio(campoNombre.value)
  : `<img src="nexo-pos-icon.jpg" alt="Nexo">`;
  }
 });

 campoNombre?.addEventListener("input", () => {
 if (!campoCodigo || campoCodigo.dataset.editado === "true") return;
 campoCodigo.value = normalizarSlugNegocio(campoNombre.value);
 });

 campoCodigo?.addEventListener("input", () => {
 campoCodigo.dataset.editado = "true";
 campoCodigo.value = normalizarSlugNegocio(campoCodigo.value);
 });

 campoColor?.addEventListener("input", () => {
 document.documentElement.style.setProperty(
 "--brand-color",
 campoColor.value
 );
 });

 return false;
 }

 aplicarConfiguracionNegocio(configuracion);

 document.getElementById("configuracionInicial").style.display =
 "none";

 document.getElementById("login").style.display =
 "flex";

 const campoNegocioLogin =
 document.getElementById("negocioLogin");

 if (campoNegocioLogin) {
 campoNegocioLogin.value =
 negocioActivoSlug();
 }

 if (typeof iconoUISVG === "function") {
 document.querySelectorAll("#login [data-kpi-icon]").forEach(el => {
 if (!el.innerHTML) el.innerHTML = iconoUISVG(el.dataset.kpiIcon);
 });
 }

 const versionLogin =
 document.getElementById("loginVersionTexto");

 if (versionLogin && typeof VERSION_NEXO_POS !== "undefined") {
 versionLogin.textContent =
 `Version ${VERSION_NEXO_POS}`;
 }

 mostrarPantallaDeEntradaPOS();

 // Viene del boton "Iniciar sesion" de la pagina publica: aunque este equipo
 // ya este vinculado a un negocio, se ofrece entrar con otra cuenta.
 if (consumirAccionIniciarSesion()) {
  setTimeout(() => abrirBuscarNegocioSetup(), 300);
 }

 return true;
}

// Decide cual de las 3 pantallas dentro de #login mostrar: seleccion
// de perfil (equipo ya vinculado), vincular equipo (tiene negocio
// local pero nunca inicio sesion con correo/contrasena en esta
// computadora), o el formulario clasico como respaldo si algo sale
// mal cargando los perfiles.
async function mostrarPantallaDeEntradaPOS() {
 const panelVincular =
 document.getElementById("loginVincularEquipo");

 const panelPerfiles =
 document.getElementById("loginSeleccionPerfil");

 const panelClasico =
 document.getElementById("loginFormularioClasico");

 const panelCrearPerfilInicial =
 document.getElementById("loginCrearPerfilInicial");

 if (panelVincular) panelVincular.style.display = "none";
 if (panelPerfiles) panelPerfiles.style.display = "none";
 if (panelClasico) panelClasico.style.display = "none";
 if (panelCrearPerfilInicial) panelCrearPerfilInicial.style.display = "none";

 const panelPin = document.getElementById("loginPinPerfil");
 if (panelPin) { panelPin.style.display = "none"; panelPin.classList.remove("modo-nip"); }

 if (!dispositivoTokenActual()) {
 if (panelVincular) panelVincular.style.display = "block";
 return;
 }

 if (navigator.onLine) {
 await sincronizarEmpleadosDispositivo();
 }

 const hayPerfilesSincronizados =
 usuariosSistema().length > 0;

 const divisorAcceso =
 document.getElementById("loginDivisorAcceso");

 const botonAccesoRapido =
 document.getElementById("loginBotonAccesoRapido");

 if (divisorAcceso) divisorAcceso.style.display = hayPerfilesSincronizados ? "flex" : "none";
 if (botonAccesoRapido) botonAccesoRapido.style.display = hayPerfilesSincronizados ? "block" : "none";

 if (!hayPerfilesSincronizados) {
 // Vinculado pero todavia sin ningun empleado creado -- en vez de
 // caer al formulario clasico (que no tiene con que comparar, sin
 // importar que se escriba), se deja crear el primer perfil de
 // Administrador aqui mismo, con nombre y PIN elegidos por el
 // dueño. Requiere sesion de cuenta (correo/contrasena) vigente,
 // que es justo lo que ya se acaba de usar para vincular el
 // equipo -- si por alguna razon ya no es valida, el propio boton
 // lo detecta y regresa a pedir correo/contrasena de nuevo.
 if (cuentaSesionToken() && panelCrearPerfilInicial) {
 panelCrearPerfilInicial.style.display = "block";
 } else if (panelClasico) {
 panelClasico.style.display = "block";
 }
 return;
 }

 // Nexo Mostrador: sin lista de perfiles, solo el NIP (ver js/mostrador-nip.js).
 if (window.nexoMostradorNip?.activo() && window.nexoMostradorNip.mostrar()) return;

 if (panelPerfiles) panelPerfiles.style.display = "block";
 renderSeleccionPerfilPOS();
}

function mostrarSeleccionPerfilDesdeClasico() {
 const panelClasico =
 document.getElementById("loginFormularioClasico");

 const panelPerfiles =
 document.getElementById("loginSeleccionPerfil");

 if (panelClasico) panelClasico.style.display = "none";
 if (panelPerfiles) panelPerfiles.style.display = "block";

 renderSeleccionPerfilPOS();
}

// Primer perfil de Administrador de un negocio recien vinculado, sin
// ningun empleado todavia (misma ruta /cuenta/empleados que ya usa la
// pantalla Configuracion -- Usuarios, mismo criterio de plantilla de
// permisos segun rol). El nombre y el PIN los elige el dueño aqui
// mismo, nunca un valor por defecto.
async function crearPerfilAdministradorInicial() {
 const cajaError =
 document.getElementById("crearPerfilInicialError");

 const boton =
 document.getElementById("botonCrearPerfilInicial");

 function mostrarErrorCrearPerfil(mensaje) {
 if (!cajaError) return;
 cajaError.textContent = mensaje;
 cajaError.style.display = "block";
 }

 if (cajaError) cajaError.style.display = "none";

 const nombre =
 document.getElementById("crearPerfilInicialNombre")?.value.trim();

 const pin =
 document.getElementById("crearPerfilInicialPin")?.value.trim();

 const pinConfirmar =
 document.getElementById("crearPerfilInicialPinConfirmar")?.value.trim();

 if (!nombre) {
 mostrarErrorCrearPerfil("Escribe tu nombre.");
 return;
 }

 if (!/^[0-9]{4,6}$/.test(pin || "")) {
 mostrarErrorCrearPerfil("El PIN debe tener entre 4 y 6 digitos.");
 return;
 }

 if (pin !== pinConfirmar) {
 mostrarErrorCrearPerfil("Los dos PIN no coinciden.");
 return;
 }

 if (!cuentaSesionToken()) {
 mostrarErrorCrearPerfil("Tu sesion expiro. Vuelve a entrar con tu correo y contrasena.");
 await mostrarPantallaDeEntradaPOS();
 return;
 }

 if (boton) {
 boton.disabled = true;
 boton.textContent = "Creando...";
 }

 try {
 const plantilla =
 plantillaUsuario("Administrador");

 const respuesta =
 await cuentaFetchAutenticado("/cuenta/empleados", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 nombre,
 rol: "Administrador",
 pin,
 permisos: plantilla.permisos,
 widgets: plantilla.widgets
 })
 });

 if (!respuesta.ok) {
 mostrarErrorCrearPerfil(respuesta.error || "No se pudo crear tu perfil.");
 return;
 }

 await sincronizarEmpleadosDispositivo();

 const usuarioCreado =
 usuariosSistema().find(item => item.id === respuesta.empleado.id);

 if (!usuarioCreado) {
 mostrarErrorCrearPerfil("Tu perfil se creo, pero no se pudo entrar automaticamente. Recarga la pagina e intenta de nuevo.");
 return;
 }

 guardarSesionPersistente(usuarioCreado);

 window.animarEntradaNexo?.();
 await entrarAlSistemaConUsuario(usuarioCreado);

 // Negocio recien registrado: primero el asistente de inicio. Si no hace
 // falta (ya estaba terminado) o no se pudo abrir, la bienvenida de siempre.
 let asistenteMostrado = false;
 if (typeof iniciarAsistenteInicio === "function") {
 asistenteMostrado = await iniciarAsistenteInicio();
 }

 if (!asistenteMostrado && typeof mostrarBienvenidaNexoOnboarding === "function") {
 mostrarBienvenidaNexoOnboarding();
 }
 } catch (error) {
 mostrarErrorCrearPerfil("No se pudo conectar. Revisa tu internet e intenta de nuevo.");
 } finally {
 if (boton) {
 boton.disabled = false;
 boton.textContent = "Crear mi perfil y entrar";
 }
 }
}

function alternarVerPasswordLogin() {
 const campo =
 document.getElementById("password");

 const boton =
 document.querySelector(".login-ver-password");

 if (!campo || !boton) return;

 const mostrar =
 campo.type === "password";

 campo.type =
 mostrar ? "text" : "password";

 if (typeof iconoUISVG === "function") {
 boton.innerHTML =
 iconoUISVG(mostrar ? "eyeOff" : "eye");
 }

 boton.classList.toggle("activo", mostrar);
}

function cargarLogoConfiguracion(event) {
 const archivo =
 event.target.files?.[0];

 if (!archivo) return;

 const lector =
 new FileReader();

 lector.onload = e => {
 logoConfiguracionTemporal =
 e.target.result;

 const preview =
 document.getElementById("previewLogoNegocio");

 if (preview) {
 preview.innerHTML = `
 <img src="${logoConfiguracionTemporal}" alt="Logo">
 `;
 }
 };

  lector.readAsDataURL(archivo);
}

let pasoSetupActual = 0;

function cambiarPasoSetup(paso) {
 const pasos =
 Array.from(document.querySelectorAll("[data-setup-step]"));

 if (!pasos.length) return;

 pasoSetupActual =
 Math.max(0, Math.min(Number(paso || 0), pasos.length - 1));

 pasos.forEach((elemento, indice) => {
 elemento.classList.toggle("active", indice === pasoSetupActual);
 });

 document.querySelectorAll("[data-setup-dot]").forEach((elemento, indice) => {
 elemento.classList.toggle("active", indice === pasoSetupActual);
 elemento.classList.toggle("done", indice < pasoSetupActual);
 });

 const botonAtras =
 document.getElementById("setupBackButton");

 const botonSiguiente =
 document.getElementById("setupNextButton");

 const botonFinal =
 document.getElementById("setupFinishButton");

 if (botonAtras) botonAtras.disabled = pasoSetupActual === 0;
 if (botonSiguiente) botonSiguiente.style.display = pasoSetupActual === pasos.length - 1 ? "none" : "inline-flex";
 if (botonFinal) botonFinal.style.display = pasoSetupActual === pasos.length - 1 ? "inline-flex" : "none";
}

function setupSiguiente() {
 if (pasoSetupActual === 0) {
  const nombre =
  document.getElementById("setupNombreNegocio")?.value.trim();

  if (!nombre) {
   alert("Primero escribe el nombre del negocio.");
   return;
  }
 }

 cambiarPasoSetup(pasoSetupActual + 1);
}

function setupAnterior() {
 cambiarPasoSetup(pasoSetupActual - 1);
}

function guardarConfiguracionInicial() {
 const nombre =
 document.getElementById("setupNombreNegocio").value.trim();

 const negocioSlug =
 normalizarSlugNegocio(
 document.getElementById("setupCodigoNegocio")?.value ||
 nombre
 );

 const adminNombre =
 document.getElementById("setupAdminNombre").value.trim();

 const adminPin =
 document.getElementById("setupAdminPin").value.trim();

 if (!nombre || !adminNombre || adminPin.length < 4) {
 alert("Completa negocio, administrador y un PIN minimo de 4 digitos");
 return;
 }

 const configuracion = {
 negocioSlug,
 nombre,
 slogan: document.getElementById("setupSloganNegocio").value.trim(),
 telefono: document.getElementById("setupTelefonoNegocio").value.trim(),
 direccion: document.getElementById("setupDireccionNegocio").value.trim(),
 color: document.getElementById("setupColorNegocio").value || "#0d6efd",
 logo: logoConfiguracionTemporal,
 adminNombre,
 fechaConfiguracion: new Date().toISOString()
 };

 localStorage.setItem(
 CONFIG_NEGOCIO_KEY,
 JSON.stringify(configuracion)
 );

 guardarNegocioActivo(negocioSlug);

 const usuarios =
 asegurarUsuariosSistema();

 const admin =
 usuarios.find(usuario => usuario.id === "admin");

 if (admin) {
 admin.nombre = adminNombre;
 admin.pin = adminPin;
 }

 guardarEmpleadosCache(usuarios);
 aplicarConfiguracionNegocio(configuracion);
 logoConfiguracionTemporal = null;

 document.getElementById("configuracionInicial").style.display =
 "none";

 document.getElementById("login").style.display =
 "flex";

 document.getElementById("usuario").value =
 adminNombre;

 document.getElementById("password").value =
 "";

 inicializarLoginUsuarios();
}

function ocultarPantallasPrincipales() {
 // "Pedidos hechos" muestra solo la lista; al irse a otra pantalla la de Pedidos a proveedor vuelve a su forma completa
 document.getElementById("pantallaPedidosProveedor")?.classList.remove("pu-solo-lista");
 [
 "pantallaInicio",
 "pantallaPuntoVenta",
 "pantallaInventario",
 "pantallaCategoriasInventario",
 "pantallaCatalogo",
 "pantallaClientes",
 "pantallaCreditos",
 "pantallaProveedores",
 "pantallaInventarioBajo",
 "pantallaPorVencer",
 "pantallaReportes",
 "pantallaConfiguracion",
 "pantallaRecepcionMercancia",
 "pantallaPedidosProveedor",
 "pantallaAjustesInventario",
 "pantallaCaja",
 "pantallaFinanzas",
 "pantallaReglasPrecios",
 "pantallaAplicarPrecios",
 "pantallaCuenta",
 "pantallaNexoIA",
 "pantallaBuscarTicket",
 "pantallaEncargos",
 "pantallaCotizaciones",
 "pantallaListasProducto",
 "pantallaExhibidores",
 "pantallaArmado",
 "pantallaGafiCaptura",
 "pantallaRecargas",
 "pantallaTele",
 "pantallaMiMercancia",
 "pantallaSoloInicio",
 "pantallaMapaTienda",
 "pantallaRecibirMarca",
 "pantallaPedidosUnico",
 "pantallaAgendaPagos",
 "pantallaPreciosLote",
 "pantallaCorreoFacturas",
 "pantallaComputadoras",
 "pantallaTerminal",
 "pantallaUnirProveedores",
 "pantallaCatalogoProductos",
 "pantallaMinimosVentas",
 "pantallaEnlaceCelular",
 "pantallaFuncionesBeta",
 "pantallaHubMenu",
 "pantallaMiEquipo",
 "pantallaPedidoSugerido",
 "pantallaFotosSugeridas",
 "pantallaCargaInventario",
 "pantallaExplorarNexo",
 "pantallaRecepcionInteligente",
 "pantallaCodigosBarras",
 "pantallaSitioWeb",
 "pantallaPedidosMarket",
 "pantallaFacturacion",
 "modalAgregar"
 ].forEach(id => {
 const pantalla =
 document.getElementById(id);

 if (pantalla) {
 pantalla.style.display = "none";
 }
 });

 [
 "modalCategoriaProductos",
 "modalSugerenciaPedido"
 ].forEach(id => {
 const modal =
 document.getElementById(id);

 if (modal) {
 modal.style.display = "none";
 }
 });
}

function opcionesUsuariosConfiguracion() {
 return asegurarUsuariosSistema()
 .map(usuario => `
 <div class="config-user-row">
 <div>
 <strong>${usuario.nombre}</strong>
 <span>${usuario.rol}</span>
 </div>
 <button type="button" onclick="abrirPermisosUsuario('${usuario.id}')">
 Permisos
 </button>
 </div>
 `)
 .join("");
}

function previewConfiguracionEmpresa() {
 const nombre =
 document.getElementById("configNombreNegocio")?.value || "";

 const slogan =
 document.getElementById("configSloganNegocio")?.value || "";

 const previewNombre =
 document.getElementById("configNombrePreview");

 const previewSlogan =
 document.getElementById("configSloganPreview");

 const logoPreview =
 document.getElementById("configLogoPreview");

 if (previewNombre) {
 previewNombre.textContent = nombre || "Mi ferreteria";
 }

 if (previewSlogan) {
 previewSlogan.textContent = slogan || "Sistema de punto de venta";
 }

 if (logoPreview && !logoConfiguracionTemporal && !configuracionNegocio()?.logo) {
 logoPreview.textContent = inicialesNegocio(nombre);
 }
}

function previewColorConfiguracion() {
 const color =
 document.getElementById("configColorNegocio")?.value || "#0d6efd";

 document.documentElement.style.setProperty(
 "--brand-color",
 color
 );
}

// El logo se achica en el navegador (el servidor rechaza imagenes pesadas) y solo se aplica al tocar "Guardar cambios".
// Se avisa cada paso: antes, si algo fallaba o faltaba guardar, parecia que no pasaba nada.
function cargarLogoConfiguracionSistema(event) {
 const entrada = event.target;
 const archivo = entrada.files?.[0];

 if (!archivo) return;

 const avisar = (texto, tipo) => {
  if (typeof window.mostrarToastPOS === "function") window.mostrarToastPOS(texto, { titulo: "Logo", tipo });
  else if (typeof alertaPOS === "function") alertaPOS(texto, "Logo", tipo === "exito" ? "info" : "alerta");
 };

 if (!/^image\//.test(archivo.type || "")) {
  entrada.value = "";
  avisar("Elige una imagen (JPG o PNG).", "advertencia");
  return;
 }

 const lector = new FileReader();

 lector.onerror = () => { entrada.value = ""; avisar("No se pudo leer la imagen. Prueba con otra.", "advertencia"); };

 lector.onload = e => {
  const imagen = new Image();

  imagen.onerror = () => { entrada.value = ""; avisar("Esa imagen no se pudo abrir. Prueba con un JPG o PNG.", "advertencia"); };

  imagen.onload = () => {
   const escala = Math.min(1, 600 / Math.max(imagen.width, imagen.height));
   const lienzo = document.createElement("canvas");
   lienzo.width = Math.max(1, Math.round(imagen.width * escala));
   lienzo.height = Math.max(1, Math.round(imagen.height * escala));
   lienzo.getContext("2d").drawImage(imagen, 0, 0, lienzo.width, lienzo.height);

   // PNG conserva la transparencia de un logo; el resto va como JPG.
   logoConfiguracionTemporal = archivo.type === "image/png"
    ? lienzo.toDataURL("image/png")
    : lienzo.toDataURL("image/jpeg", 0.9);

   const preview = document.getElementById("configLogoPreview");
   if (preview) preview.innerHTML = `<img src="${logoConfiguracionTemporal}" alt="Logo">`;

   entrada.value = ""; // asi se puede volver a elegir el mismo archivo
   avisar("Logo listo. Toca \"Guardar cambios\" para aplicarlo.", "exito");
   if (typeof renderVistaPreviaTicket === "function") { try { renderVistaPreviaTicket(); } catch (error) { /* la vista del ticket no es indispensable */ } }
  };

  imagen.src = e.target.result;
 };

 lector.readAsDataURL(archivo);
}

function restaurarLogoConfiguracion() {
 logoConfiguracionTemporal = "";

 const preview =
 document.getElementById("configLogoPreview");

 if (preview) {
 preview.textContent =
 inicialesNegocio(
 document.getElementById("configNombreNegocio")?.value
 );
 }
}

function valorConfigCampo(id, respaldo = "") {
 const campo =
 document.getElementById(id);

 return campo ? campo.value : respaldo;
}

function checkConfigCampo(id, respaldo = true) {
 const campo =
 document.getElementById(id);

 return campo ? campo.checked : respaldo;
}

function valorTicketFormulario(config = configuracionNegocio() || {}) {
 return {
 ...config,
 nombre: valorConfigCampo("configNombreNegocio", config.nombre || "").trim(),
 slogan: valorConfigCampo("configSloganNegocio", config.slogan || "").trim(),
 telefono: valorConfigCampo("configTelefonoNegocio", config.telefono || "").trim(),
 direccion: valorConfigCampo("configDireccionNegocio", config.direccion || "").trim(),
 transferTitular: valorConfigCampo("configTransferTitular", config.transferTitular || "").trim(),
 transferBanco: valorConfigCampo("configTransferBanco", config.transferBanco || "").trim(),
 transferCuenta: valorConfigCampo("configTransferCuenta", config.transferCuenta || "").trim(),
 color: valorConfigCampo("configColorNegocio", config.color || "#0d6efd"),
 logo: logoConfiguracionTemporal !== null ? logoConfiguracionTemporal : config.logo,
 moneda: valorConfigCampo("configMoneda", config.moneda || "MXN").trim() || "MXN",
 sucursal: valorConfigCampo("configSucursal", config.sucursal || "").trim(),
 duracionSesionHoras: Number(valorConfigCampo("configDuracionSesion", config.duracionSesionHoras ?? 12)),
 ticketAncho: valorConfigCampo("configTicketAncho", config.ticketAncho || "80"),
 ticketAlineacion: valorConfigCampo("configTicketAlineacion", config.ticketAlineacion || "center"),
 ticketNombre: valorConfigCampo("configTicketNombre", config.ticketNombre || config.nombre || "").trim(),
 ticketSubtitulo: valorConfigCampo("configTicketSubtitulo", config.ticketSubtitulo || config.slogan || "").trim(),
 mensajeTicket: valorConfigCampo("configMensajeTicket", config.mensajeTicket || "Gracias por su compra").trim(),
 notaTicket: valorConfigCampo("configNotaTicket", config.notaTicket || "").trim(),
 mostrarLogoTicket: checkConfigCampo("configMostrarLogoTicket", config.mostrarLogoTicket !== false),
 mostrarNombreTicket: checkConfigCampo("configMostrarNombreTicket", config.mostrarNombreTicket !== false),
 mostrarDireccionTicket: checkConfigCampo("configMostrarDireccionTicket", config.mostrarDireccionTicket !== false),
 mostrarTelefonoTicket: checkConfigCampo("configMostrarTelefonoTicket", config.mostrarTelefonoTicket !== false),
 mostrarCajeroTicket: checkConfigCampo("configMostrarCajeroTicket", config.mostrarCajeroTicket !== false),
 mostrarBarcodeTicket: checkConfigCampo("configMostrarBarcodeTicket", config.mostrarBarcodeTicket === true),
 // Ticket digital (ver plan stateless-doodling-tarjan.md): a diferencia
 // del codigo de barras, este va prendido por default -- el pedido del
 // dueno fue que TODAS las ventas tengan su recibo en linea, asi que el
 // QR debe aparecer sin que nadie tenga que ir a activarlo primero.
 mostrarQrTicket: checkConfigCampo("configMostrarQrTicket", config.mostrarQrTicket !== false),
 sitioWebNegocio: valorConfigCampo("configSitioWebNegocio", config.sitioWebNegocio || "").trim(),
 mostrarSitioWebTicket: checkConfigCampo("configMostrarSitioWebTicket", config.mostrarSitioWebTicket !== false),
 facebookNegocio: valorConfigCampo("configFacebookNegocio", config.facebookNegocio || "").trim(),
 instagramNegocio: valorConfigCampo("configInstagramNegocio", config.instagramNegocio || "").trim(),
 whatsappNegocio: valorConfigCampo("configWhatsappNegocio", config.whatsappNegocio || "").trim(),
 mostrarRedesTicket: checkConfigCampo("configMostrarRedesTicket", config.mostrarRedesTicket === true),
 mostrarIvaTicket: checkConfigCampo("configMostrarIvaTicket", config.mostrarIvaTicket === true),
 impresoraNombre: valorConfigCampo("configImpresoraNombre", config.impresoraNombre || "").trim(),
 impresionSilenciosa: checkConfigCampo("configImpresionSilenciosa", config.impresionSilenciosa === true),
 impresionDirecta: document.getElementById("configModoImpresion") ? document.getElementById("configModoImpresion").value === "directo" : config.impresionDirecta === true,
 usaLector: checkConfigCampo("configUsaLector", config.usaLector !== false),
 imprimirAutomatico: checkConfigCampo("configImprimirAutomatico", config.imprimirAutomatico !== false),
 abrirCajonDespuesTicket: checkConfigCampo("configAbrirCajonDespuesTicket", config.abrirCajonDespuesTicket === true),
 abrirCajonPrueba: checkConfigCampo("configAbrirCajonPrueba", config.abrirCajonPrueba === true),
 cortarPapelTicket: checkConfigCampo("configCortarPapelTicket", config.cortarPapelTicket !== false),
 ticketCopias: Math.max(1, Number(valorConfigCampo("configTicketCopias", config.ticketCopias || 1)) || 1)
 };
}

// Secciones de Configuracion. Los nombres viejos (empresa, usuarios...) los siguen usando otras pantallas.
const SECCIONES_CONFIG_ANTERIORES = { empresa: "negocio", apariencia: "negocio", sistema: "negocio", hardware: "compu", usuarios: "equipo" };
let seccionConfigActual = "negocio";

// Las tarjetas del menu Configuracion (menu-simple.js) abren directo su seccion.
function abrirSeccionConfiguracion(seccion) {
 mostrarConfiguracion();
 cambiarTabConfiguracion(seccion);
}
window.abrirConfigNegocio = () => abrirSeccionConfiguracion("negocio");
window.abrirConfigTicket = () => abrirSeccionConfiguracion("ticket");
window.abrirConfigComputadora = () => abrirSeccionConfiguracion("compu");
window.abrirConfigUsuarios = () => abrirSeccionConfiguracion("equipo");

function cambiarTabConfiguracion(tab) {
 const seccion = SECCIONES_CONFIG_ANTERIORES[tab] || tab;
 const shell = document.querySelector(".config-shell.cfg2");
 if (!shell) return;
 seccionConfigActual = seccion;
 shell.dataset.seccion = seccion;

 shell.querySelectorAll(".config-tab-panel").forEach(panel => {
  panel.classList.toggle("activo", panel.dataset.configPanel === seccion);
 });

 if (seccion === "ticket") {
  renderVistaPreviaTicket();
 }

 shell.querySelectorAll(".cfg2-nav button").forEach(boton => boton.classList.toggle("activo", boton.dataset.ir === seccion));
 window.scrollTo(0, 0);
}

function subTabTicketConfig(nombre) {
 document.querySelectorAll(".cfg2-pest button, .cfg2-sub").forEach(el => el.classList.toggle("activo", el.dataset.sub === nombre));
}

function mostrarConfiguracion() {
 ocultarPantallasPrincipales();

 const pantalla =
 document.getElementById("pantallaConfiguracion");

 const config =
 configuracionNegocio() || {};

 // Tipo principal del negocio (fijo): el que dejo el servidor, o el giro local de siempre.
 const tipoPrincipalConfig =
 String(config.perfilNegocio || config.giroNegocio || "ferreteria").toLowerCase();

 pantalla.innerHTML = `
 <div class="config-shell cfg2${document.body.classList.contains("solo-mostrador") ? " config-mostrador" : ""}" data-seccion="negocio">

 <nav class="cfg2-pest cfg2-nav">
 <button type="button" data-ir="negocio" onclick="cambiarTabConfiguracion('negocio')">Mi negocio</button>
 <button type="button" data-ir="ticket" onclick="cambiarTabConfiguracion('ticket')">Ticket</button>
 <button type="button" data-ir="compu" onclick="cambiarTabConfiguracion('compu')">Esta computadora</button>
 <button type="button" data-ir="equipo" onclick="cambiarTabConfiguracion('equipo')">Usuarios</button>
 </nav>

 <div class="config-tab-panel" data-config-panel="negocio">
 <header class="cfg2-cab">
 <h2>Mi negocio</h2>
 <p>Los datos de tu tienda. <i class="cfg2-marca todas">Todas las computadoras</i></p>
 </header>
 <div class="cfg2-dos">
 <section class="config-panel">
 <h3>Cómo se ve</h3>
 <div class="config-brand-preview">
 <div id="configLogoPreview" class="setup-logo-preview">
 ${config.logo ? `<img src="${config.logo}" alt="Logo">` : inicialesNegocio(config.nombre)}
 </div>
 <div>
 <strong id="configNombrePreview">${config.nombre || "Mi ferreteria"}</strong>
 <span id="configSloganPreview">${config.slogan || "Sistema de punto de venta"}</span>
 </div>
 </div>

 <div class="config-form-grid">
 <label><span>Color principal</span><input id="configColorNegocio" type="color" value="${config.color || "#0d6efd"}" oninput="previewColorConfiguracion(); renderVistaPreviaTicket();"></label>
 <div class="config-campo-archivo"><span>Logo</span>
 <button type="button" class="config-btn-archivo" onclick="document.getElementById('configLogoNegocio').click()">Subir imagen</button>
 <button type="button" class="config-btn-archivo" onclick="restaurarLogoConfiguracion(); renderVistaPreviaTicket();">Quitar logo</button>
 <input id="configLogoNegocio" type="file" accept="image/*" style="display:none" onchange="cargarLogoConfiguracionSistema(event)">
 </div>
 </div>
 </section>
 <section class="config-panel">
 <h3>Datos del negocio</h3>
 <div class="config-form-grid">
 <label>
 <span>Nombre del negocio</span>
 <input id="configNombreNegocio" value="${config.nombre || ""}" oninput="previewConfiguracionEmpresa(); renderVistaPreviaTicket();">
 </label>
 <label>
 <span>Slogan</span>
 <input id="configSloganNegocio" value="${config.slogan || ""}" oninput="previewConfiguracionEmpresa(); renderVistaPreviaTicket();">
 </label>
 <label>
 <span>Teléfono</span>
 <input id="configTelefonoNegocio" value="${config.telefono || ""}" oninput="renderVistaPreviaTicket()">
 </label>
 <label>
 <span>Dirección</span>
 <input id="configDireccionNegocio" value="${config.direccion || ""}" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Precio con el que empieza cada venta</span>
 <select id="configNivelPrecio" onchange="guardarNivelPrecioNegocio(this.value)">
 <option value="publico" ${config.nivelPrecioPorDefecto === "publico" ? "selected" : ""}>Público</option>
 <option value="mayoreo" ${config.nivelPrecioPorDefecto === "mayoreo" ? "selected" : ""}>Medio mayoreo</option>
 <option value="distribuidor" ${config.nivelPrecioPorDefecto === "distribuidor" ? "selected" : ""}>Mayoreo</option>
 </select>
 <small id="configNivelPrecioEstado">Si un cliente de crédito tiene su propio nivel, ese manda.</small>
 </label>
 </div>
 </section>
 <section class="config-panel" data-mostrador="oculto">
 <h3>Para transferencias</h3>
 <p class="config-panel-hint">El cajero lo ve cuando le pagan por transferencia.</p>
 <div class="config-form-grid">
 <label>
 <span>Titular de la cuenta</span>
 <input id="configTransferTitular" value="${config.transferTitular || ""}">
 </label>
 <label>
 <span>Banco</span>
 <input id="configTransferBanco" value="${config.transferBanco || ""}">
 </label>
 <label>
 <span>CLABE o número de cuenta</span>
 <input id="configTransferCuenta" value="${config.transferCuenta || ""}">
 </label>
 </div>
 </section>
 <section class="config-panel" data-mostrador="oculto">
 <h3>Operación</h3>
 <div class="config-form-grid">
 <label data-mostrador="oculto">
 <span>Moneda</span>
 <input id="configMoneda" value="${config.moneda || "MXN"}" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Sucursal</span>
 <input id="configSucursal" value="${config.sucursal || ""}">
 </label>
 </div>
 <div class="config-giro-note" data-mostrador="oculto">
 <strong>Precios y ganancias</strong>
 <span>Cuánto ganas sobre el costo, por proveedor y por categoría. Nexo lo usa para sugerirte el precio al agregar un producto.</span>
 <button type="button" class="config-margen-categoria-btn" onclick="mostrarMargenesCategoria()">Ver precios y ganancias</button>
 </div>
 </section>
 <section class="config-panel cfg2-ancho" data-mostrador="oculto">
 <h3>Qué vendes</h3>
 <div class="config-note config-giro-note" data-mostrador="oculto">
 <strong>Tipo de negocio</strong>
 <span>${(PLANTILLAS_GIRO_NEGOCIO[tipoPrincipalConfig] || { nombre: tipoPrincipalConfig }).nombre}. Define como se ve y como se comporta Nexo, por eso no se cambia desde aqui. Si necesitas cambiarlo, escribenos y lo hacemos por ti.</span>
 <strong style="margin-top:12px;">Tambien vendo</strong>
 <span>Activa lo que vendes ademas de tu giro principal: agrega sus categorias oficiales al formulario de productos.</span>
 <div class="config-giros-lista" id="configGirosLista">
 ${Object.entries(PLANTILLAS_GIRO_NEGOCIO).filter(([clave]) => clave !== tipoPrincipalConfig).map(([clave, plantilla]) => `
 <label class="config-giro-item">
 <input type="checkbox" data-giro="${clave}" onchange="alternarGiroNegocio('${clave}', this.checked)">
 <span>${plantilla.nombre}</span>
 ${GIROS_CON_CATEGORIAS_CURADAS.has(clave) ? '<em class="config-giro-curado">Categorias + IA</em>' : ""}
 </label>
 `).join("")}
 </div>
 </div>
 <div class="config-danger-zone" data-mostrador="oculto">
 <div>
 <strong>Restablecer configuracion inicial</strong>
 <span>Vuelve a mostrar la pantalla donde se captura nombre, logo, color y administrador. No borra inventario, ventas, clientes ni catalogos.</span>
 </div>
 <button type="button" onclick="restablecerConfiguracionInicial()">
 Restablecer inicio
 </button>
 </div>
 </section>
 </div>
 </div>

 <div class="config-tab-panel" data-config-panel="ticket">
 <header class="cfg2-cab">
 <h2>Ticket</h2>
 <p>Toca un interruptor y mira cómo cambia. <i class="cfg2-marca todas">Todas las computadoras</i></p>
 </header>
 <div class="cfg2-pest">
 <button type="button" data-sub="ver" data-mostrador="oculto" onclick="subTabTicketConfig('ver')">Qué se ve</button>
 <button type="button" data-sub="textos" onclick="subTabTicketConfig('textos')">Textos</button>
 <button type="button" data-sub="redes" data-mostrador="oculto" onclick="subTabTicketConfig('redes')">Redes</button>
 </div>
 <div class="config-ticket-layout">
 <section class="config-panel">
 <div class="cfg2-sub" data-sub="ver" data-mostrador="oculto">
 <h3>Arriba</h3>
 <label class="config-check cfg2-fila"><span><b>Logo</b></span><input id="configMostrarLogoTicket" type="checkbox" ${config.mostrarLogoTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Nombre del negocio</b></span><input id="configMostrarNombreTicket" type="checkbox" ${config.mostrarNombreTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Quién cobró</b></span><input id="configMostrarCajeroTicket" type="checkbox" ${config.mostrarCajeroTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <h3>Abajo</h3>
 <label class="config-check cfg2-fila"><span><b>Dirección</b></span><input id="configMostrarDireccionTicket" type="checkbox" ${config.mostrarDireccionTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Teléfono</b></span><input id="configMostrarTelefonoTicket" type="checkbox" ${config.mostrarTelefonoTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Código de barras</b><small>Para que la caja encuentre la venta</small></span><input id="configMostrarBarcodeTicket" type="checkbox" ${config.mostrarBarcodeTicket === true ? "checked" : ""} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Código QR</b><small>Para que el cliente vea su recibo</small></span><input id="configMostrarQrTicket" type="checkbox" ${config.mostrarQrTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Desglosar IVA</b><small>Solo informativo: no cambia lo que cobras</small></span><input id="configMostrarIvaTicket" type="checkbox" ${config.mostrarIvaTicket === true ? "checked" : ""} onchange="renderVistaPreviaTicket()"></label>
 </div>
 <div class="cfg2-sub" data-sub="textos">
 <div class="config-form-grid">
 <label>
 <span>Nombre en ticket</span>
 <input id="configTicketNombre" value="${config.ticketNombre || config.nombre || ""}" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Subtítulo</span>
 <input id="configTicketSubtitulo" value="${config.ticketSubtitulo || config.slogan || ""}" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Mensaje final</span>
 <input id="configMensajeTicket" value="${config.mensajeTicket || "Gracias por su compra"}" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Nota extra</span>
 <input id="configNotaTicket" value="${config.notaTicket || ""}" placeholder="Cambios solo con ticket, garantía, etc." oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Encabezado</span>
 <select id="configTicketAlineacion" onchange="renderVistaPreviaTicket()">
 <option value="center" ${config.ticketAlineacion === "left" ? "" : "selected"}>Centrado</option>
 <option value="left" ${config.ticketAlineacion === "left" ? "selected" : ""}>Izquierda</option>
 </select>
 </label>
 </div>
 </div>
 <div class="cfg2-sub" data-sub="redes" data-mostrador="oculto">
 <label class="config-check cfg2-fila"><span><b>Mostrar sitio web</b></span><input id="configMostrarSitioWebTicket" type="checkbox" ${config.mostrarSitioWebTicket === false ? "" : "checked"} onchange="renderVistaPreviaTicket()"></label>
 <label class="config-check cfg2-fila"><span><b>Mostrar redes sociales</b></span><input id="configMostrarRedesTicket" type="checkbox" ${config.mostrarRedesTicket === true ? "checked" : ""} onchange="renderVistaPreviaTicket()"></label>
 <div class="config-form-grid">
 <label data-mostrador="oculto">
 <span>Sitio web</span>
 <input id="configSitioWebNegocio" value="${config.sitioWebNegocio || ""}" placeholder="www.tunegocio.com" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Facebook</span>
 <input id="configFacebookNegocio" value="${config.facebookNegocio || ""}" placeholder="@tunegocio" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>Instagram</span>
 <input id="configInstagramNegocio" value="${config.instagramNegocio || ""}" placeholder="@tunegocio" oninput="renderVistaPreviaTicket()">
 </label>
 <label data-mostrador="oculto">
 <span>WhatsApp</span>
 <input id="configWhatsappNegocio" value="${config.whatsappNegocio || ""}" placeholder="55 1234 5678" oninput="renderVistaPreviaTicket()">
 </label>
 </div>
 </div>
 </section>
 <aside class="config-panel ticket-preview-panel" data-mostrador="oculto">
 <div>
 <h3>Vista previa</h3>
 <span>Así se verá impreso.</span>
 </div>
 <div id="ticketPreview" class="ticket-preview"></div>
 </aside>
 </div>
 </div>

 <div class="config-tab-panel" data-config-panel="compu">
 <header class="cfg2-cab">
 <h2>Esta computadora</h2>
 <p>Lo de aquí no cambia las otras. <i class="cfg2-marca solo">Solo esta computadora</i></p>
 </header>
 <div class="cfg2-dos">
 <section class="config-panel">
 <div class="config-panel-head"><div><h3>Impresora</h3></div><button type="button" onclick="cargarImpresorasPOS()">Buscar impresoras</button></div>
 <div class="config-form-grid">
 <label>
 <span>Impresora</span>
 <select id="configImpresoraNombre">
 <option value="">Predeterminada del sistema</option>
 ${config.impresoraNombre ? `<option value="${config.impresoraNombre}" selected>${config.impresoraNombre}</option>` : ""}
 </select>
 </label>
 <label><span>Ancho del papel</span>${""}
 <select id="configTicketAncho" onchange="cambiarAnchoTicketPOS(this.value)">
 <option value="80" ${config.ticketAncho === "58" ? "" : "selected"}>80 mm</option>
 <option value="58" ${config.ticketAncho === "58" ? "selected" : ""}>58 mm</option>
 </select></label>
 <label>
 <span>Copias del ticket</span>
 <input id="configTicketCopias" type="number" min="1" max="3" value="${config.ticketCopias || 1}">
 </label>
 </div>
 ${opcionModoImpresionConfig(config)}
 <label class="config-check cfg2-fila"><span><b>Imprimir al cobrar</b></span><input id="configImprimirAutomatico" type="checkbox" ${config.imprimirAutomatico === false ? "" : "checked"}></label>
 <label ${window.nexoDesktop ? "" : "hidden"} class="config-check cfg2-fila"><span><b>Imprimir sin preguntar</b><small>En la app de escritorio</small></span><input id="configImpresionSilenciosa" type="checkbox" ${config.impresionSilenciosa === true ? "checked" : ""}></label>
 <label ${window.nexoDesktop ? "" : "hidden"} class="config-check cfg2-fila"><span><b>Cortar papel</b></span><input id="configCortarPapelTicket" type="checkbox" ${config.cortarPapelTicket === false ? "" : "checked"}></label>
 </section>
 <section class="config-panel">
 <h3>Cajón y lector</h3>
 <label ${window.nexoDesktop ? "" : "hidden"} class="config-check cfg2-fila" data-mostrador="oculto"><span><b>Abrir cajón al imprimir</b></span><input id="configAbrirCajonDespuesTicket" type="checkbox" ${config.abrirCajonDespuesTicket === true ? "checked" : ""}></label>
 <label ${window.nexoDesktop ? "" : "hidden"} class="config-check cfg2-fila" data-mostrador="oculto"><span><b>Abrir cajón en la prueba</b></span><input id="configAbrirCajonPrueba" type="checkbox" ${config.abrirCajonPrueba === true ? "checked" : ""}></label>
 <label class="config-check cfg2-fila"><span><b>Uso lector de códigos</b></span><input id="configUsaLector" type="checkbox" ${config.usaLector === false ? "" : "checked"}></label>
 <div class="config-actions-stack config-actions-row hardware-actions">
 <button type="button" onclick="imprimirTicketPruebaPOS()">Imprimir prueba</button>
 <button type="button" data-mostrador="oculto" ${window.nexoDesktop ? "" : "hidden"} onclick="abrirCajonPruebaPOS()">Abrir cajón</button>
 </div>
 <div class="config-note" id="estadoHardwarePOS">${window.nexoDesktop ? "Cambia algo y usa «Imprimir prueba» para ver cómo sale." : "Estás en el navegador."}</div>
 <h3>Pantalla</h3>
 <div class="config-actions-stack config-actions-row"><button type="button" onclick="cambiarModo()">Cambiar claro / oscuro</button></div>
 </section>
 </div>
 </div>

 <div class="config-tab-panel" data-config-panel="equipo">
 <header class="cfg2-cab">
 <h2>Usuarios</h2>
 <p>Quién entra y desde dónde. <i class="cfg2-marca todas">Todas las computadoras</i></p>
 </header>
 <div class="cfg2-dos">
 <section class="config-panel">
 <h3>Usuarios y permisos</h3>
 <div class="config-users-list">
 ${opcionesUsuariosConfiguracion()}
 </div>
 <button type="button" onclick="abrirNuevoUsuarioSistema()">Nuevo usuario</button>
 </section>
 <section class="config-panel">
 <h3>Computadoras conectadas</h3>
 <p class="config-panel-hint">Las computadoras donde está abierto tu negocio.</p>
 <div class="config-actions-stack config-actions-row"><button type="button" onclick="computadorasPOS.abrirPantalla()">Ver computadoras</button></div>
 <h3>Sesión</h3>
 <div class="config-form-grid"><label>
 <span>Cuánto dura la sesión</span>
 <select id="configDuracionSesion">
 <option value="0" ${duracionSesionHoras(config) === 0 ? "selected" : ""}>Pedir PIN cada vez</option>
 <option value="8" ${duracionSesionHoras(config) === 8 ? "selected" : ""}>8 horas</option>
 <option value="12" ${duracionSesionHoras(config) === 12 ? "selected" : ""}>12 horas</option>
 <option value="24" ${duracionSesionHoras(config) === 24 ? "selected" : ""}>1 día</option>
 <option value="72" ${duracionSesionHoras(config) === 72 ? "selected" : ""}>3 días</option>
 <option value="168" ${duracionSesionHoras(config) === 168 ? "selected" : ""}>1 semana</option>
 </select>
 </label></div>
 </section>
 </div>
 </div>

 <div class="cfg2-guardar">
 <em id="cfg2Estado"></em>
 <button type="button" class="cfg2-secundario" data-solo="ticket" onclick="imprimirTicketPruebaPOS()">Imprimir prueba</button>
 <button type="button" class="cfg2-primario" onclick="guardarConfiguracionSistema()">Guardar</button>
 </div>
 </div>
 `;

 pantalla.style.display = "block";
 cambiarTabConfiguracion("negocio");
 subTabTicketConfig(document.body.classList.contains("solo-mostrador") ? "textos" : "ver");
 pantalla.querySelector(".config-shell").addEventListener("input", marcarConfigSinGuardar);
 pantalla.querySelector(".config-shell").addEventListener("change", marcarConfigSinGuardar);
 renderVistaPreviaTicket();
 cargarImpresorasPOS({ silencioso: true });
 sincronizarGirosActivosConfiguracion();
}

function opcionModoImpresionConfig(config) {
 if (!window.nexoDesktop) {
  return `<div class="config-note cfg2-ayuda"><strong>Si el ticket sale cortado o partido</strong>
  <span>En la ventana de impresión elige tu impresora de tickets, márgenes «Ninguno» y escala 100. En las preferencias de la impresora en Windows elige el papel más largo.</span>
  <span>Para imprimir sin esa ventana y abrir el cajón, <a href="/descargar" target="_blank" rel="noopener">instala Nexo en la computadora</a>.</span></div>`;
 }
 if (typeof window.nexoDesktop.printTicketDirect !== "function") {
  return `<div class="config-note cfg2-ayuda"><strong>Ticket directo a la impresora</strong><span>Actualiza la app de Nexo para usarlo.</span></div>`;
 }
 const directo = config.impresionDirecta === true;
 return `<div class="config-form-grid cfg2-modo"><label><span>¿Qué impresora tienes?</span>
  <select id="configModoImpresion">
  <option value="directo" ${directo ? "selected" : ""}>De tickets (térmica): directo</option>
  <option value="windows" ${directo ? "" : "selected"}>Otra (tinta o láser): por Windows</option>
  </select><small>Si tu ticket sale cortado, partido o sin código, usa «De tickets».</small></label></div>`;
}

function marcarConfigSinGuardar() {
 const estado = document.getElementById("cfg2Estado");
 if (estado) estado.textContent = "Hay cambios sin guardar";
}

function renderVistaPreviaTicket() {
 const preview =
 document.getElementById("ticketPreview");

 if (!preview) return;

 const config =
 valorTicketFormulario();

 const anchoClase =
 config.ticketAncho === "58" ? "ticket-58" : "ticket-80";

 const datosEjemplo = {
  folio: "V-000123",
  codigoPublico: "EJEMPLO123",
  fecha: new Date().toLocaleString("es-MX"),
  cajero: usuarioActual?.nombre || "Administrador",
  cliente: "Publico general",
  productos: [
   { nombre: "Martillo una", cantidad: 1, unidadVenta: "pieza", precio: 120, importe: 120 },
   { nombre: "Tornillo 1/2 x 50", cantidad: 1, unidadVenta: "pieza", precio: 50, importe: 50 },
   { nombre: "Pintura blanca", cantidad: 1, unidadVenta: "pieza", precio: 250, importe: 250 }
  ],
  subtotal: 420,
  descuento: 0,
  total: 420,
  metodoPago: "efectivo",
  recibido: 500,
  cambio: 80
 };

 preview.className =
 `ticket-preview ${anchoClase}`;

 preview.innerHTML = `
 <div class="ticket-paper">
  ${construirTicketVentaHTML(datosEjemplo, config, { tipo: "venta" })}
 </div>
 `;
}

function actualizarEstadoHardwarePOS(mensaje, tipo = "info") {
 const estado =
 document.getElementById("estadoHardwarePOS");

 if (!estado) return;

 estado.textContent = mensaje;
 estado.dataset.estado = tipo;
}

async function cargarImpresorasPOS(opciones = {}) {
 const select =
 document.getElementById("configImpresoraNombre");

 if (!select) return;

 const actual =
 select.value || configuracionNegocio()?.impresoraNombre || "";

 if (!window.nexoDesktop || typeof window.nexoDesktop.listPrinters !== "function") {
  if (!opciones.silencioso) {
   actualizarEstadoHardwarePOS("Listado disponible solo en la app de escritorio. Se usara la impresora predeterminada del sistema.", "info");
  }
  return;
 }

 try {
  const resultado =
  await window.nexoDesktop.listPrinters();

  const impresoras =
  Array.isArray(resultado?.printers)
  ? resultado.printers
  : [];

  select.innerHTML =
  '<option value="">Predeterminada del sistema</option>' +
  impresoras.map(impresora => {
   const nombre =
   String(impresora.name || "");

   return `<option value="${nombre.replace(/"/g, "&quot;")}" ${nombre === actual ? "selected" : ""}>${nombre}${impresora.isDefault ? " (predeterminada)" : ""}</option>`;
  }).join("");

  if (actual && !impresoras.some(impresora => impresora.name === actual)) {
   select.insertAdjacentHTML(
   "beforeend",
   `<option value="${actual.replace(/"/g, "&quot;")}" selected>${actual}</option>`
   );
  }

  if (!opciones.silencioso) {
   actualizarEstadoHardwarePOS(
   impresoras.length
   ? `Se encontraron ${impresoras.length} impresoras.`
   : "No se encontraron impresoras instaladas.",
   impresoras.length ? "exito" : "alerta"
   );
  }
 } catch (error) {
  console.warn("No se pudieron listar impresoras", error);
  if (!opciones.silencioso) {
   actualizarEstadoHardwarePOS("No se pudieron leer las impresoras instaladas.", "alerta");
  }
 }
}

function opcionesImpresionPOS(config = configuracionNegocio() || {}) {
 return {
  printerName: config.impresoraNombre || "",
  silent: config.impresionSilenciosa === true,
  copies: Math.max(1, Number(config.ticketCopias || 1) || 1),
  openCashDrawer: config.abrirCajonDespuesTicket === true,
  cutPaper: config.cortarPapelTicket !== false,
  width: config.ticketAncho === "58" ? 58 : 80
 };
}

function ticketPruebaPOS() {
 const config =
 valorTicketFormulario();

 const fecha =
 new Date().toLocaleString("es-MX");

 return `
 <div style="width:${config.ticketAncho === "58" ? 230 : 300}px;font-family:monospace;padding:20px;color:black;text-align:${config.ticketAlineacion || "center"};">
 ${config.logo && config.mostrarLogoTicket ? `<img src="${config.logo}" style="width:58px;height:58px;object-fit:contain;border-radius:10px;margin-bottom:8px;">` : ""}
 ${config.mostrarNombreTicket ? `<h2 style="margin:0;font-size:22px;text-transform:uppercase;">${config.ticketNombre || config.nombre || "Mi negocio"}</h2>` : ""}
 ${config.ticketSubtitulo ? `<div style="font-size:12px;">${config.ticketSubtitulo}</div>` : ""}
 ${config.mostrarDireccionTicket && config.direccion ? `<div>${config.direccion}</div>` : ""}
 ${config.mostrarTelefonoTicket && config.telefono ? `<div>Tel. ${config.telefono}</div>` : ""}
 <div>${fecha}</div>
 <hr>
 <div style="text-align:left;font-weight:bold;">PRUEBA DE IMPRESION</div>
 <div style="display:flex;justify-content:space-between;margin:6px 0;"><span>Ticket termico ${config.ticketAncho === "58" ? "58 mm" : "80 mm"}</span><span>OK</span></div>
 <div style="display:flex;justify-content:space-between;margin:6px 0;"><span>Conexion cajon</span><span>${config.abrirCajonPrueba ? "Pulso" : "Sin pulso"}</span></div>
 <hr>
 <div style="font-weight:bold;">${config.mensajeTicket || "Gracias por su compra"}</div>
 ${config.notaTicket ? `<br><small>${config.notaTicket}</small>` : ""}
 </div>
 `;
}

async function imprimirTicketPruebaPOS() {
 const config =
 valorTicketFormulario();

 const nuevaConfig = {
  ...(configuracionNegocio() || {}),
  ...config,
  abrirCajonDespuesTicket: config.abrirCajonPrueba === true
 };

 localStorage.setItem(CONFIG_NEGOCIO_KEY, JSON.stringify(nuevaConfig));
 if (typeof respaldarAjustesImpresionEquipo === "function") respaldarAjustesImpresionEquipo(nuevaConfig);
 aplicarConfiguracionNegocio(nuevaConfig);

 const ok =
 await imprimirTicketPOS(ticketPruebaPOS(), nuevaConfig, { manual: true });

 actualizarEstadoHardwarePOS(
 ok
 ? "Prueba enviada a la impresora."
 : "No se pudo enviar la prueba. Revisa la impresora seleccionada.",
 ok ? "exito" : "alerta"
 );
}

async function abrirCajonPruebaPOS() {
 const config =
 valorTicketFormulario();

 if (window.nexoDesktop && typeof window.nexoDesktop.openCashDrawer === "function") {
  const resultado =
  await window.nexoDesktop.openCashDrawer({
   printerName: config.impresoraNombre || ""
  }).catch(error => ({ ok: false, error: error.message }));

  actualizarEstadoHardwarePOS(
  resultado?.ok
  ? "Pulso enviado al cajon."
  : (resultado?.error || "No se pudo abrir el cajon."),
  resultado?.ok ? "exito" : "alerta"
  );
  return;
 }

 actualizarEstadoHardwarePOS("El pulso del cajon requiere la app de escritorio.", "alerta");
}

function guardarConfiguracionSistema() {
 const actual =
 configuracionNegocio() || {};

 const nombre =
 valorConfigCampo("configNombreNegocio", actual.nombre || "").trim();

 if (!nombre) {
 alert("El nombre del negocio es obligatorio");
 return;
 }

 const datosPantalla =
 valorTicketFormulario(actual);

 const nuevaConfig = {
 ...actual,
 ...datosPantalla,
 nombre,
 logo: logoConfiguracionTemporal !== null
 ? logoConfiguracionTemporal
 : actual.logo,
 actualizada: new Date().toISOString()
 };

 localStorage.setItem(
 CONFIG_NEGOCIO_KEY,
 JSON.stringify(nuevaConfig)
 );
 if (typeof respaldarAjustesImpresionEquipo === "function") respaldarAjustesImpresionEquipo(nuevaConfig);
 // Al servidor, para que las demas computadoras lo vean (ajustes-negocio.js).
 window.nexoAjustes?.guardar();

 logoConfiguracionTemporal = null;
 aplicarConfiguracionNegocio(nuevaConfig);
 const seccionAntes = seccionConfigActual;
 mostrarConfiguracion();
 cambiarTabConfiguracion(seccionAntes);
 alert("Configuración guardada");

 // Respaldo en el servidor -- si el localStorage de este equipo se
 // llega a perder, intentarReconexionAutomaticaNegocio() puede traer
 // de vuelta el logo/color reales en vez de dejarlos en blanco. No
 // bloquea el guardado local si falla (ej. sin internet).
 fetch("/negocio-actual/marca", {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 color: nuevaConfig.color || "",
 logo: nuevaConfig.logo || null
 })
 }).catch(() => {});
}

// El giro del negocio vive en el servidor (tabla negocio_giros, Fase 1
// de "Catalogo Maestro Nexo") -- cada checkbox de "Giros del negocio"
// llama esto directo al cambiar, independiente del boton "Guardar
// cambios" general, porque activar/desactivar un giro tiene efecto
// inmediato real (agrega/quita categorias del formulario) y necesita
// poder rechazarse (el ultimo giro activo no se puede apagar).
async function alternarGiroNegocio(giro, activo) {
 const casilla =
 document.querySelector(`#configGirosLista input[data-giro="${giro}"]`);

 try {
 const respuesta = await fetch("/negocio-actual/giro", {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ giro, activo })
 });

 const datos = await respuesta.json();

 if (!datos.ok) {
 if (casilla) casilla.checked = !activo;
 alertaPOS(datos.error || "No se pudo actualizar el giro.", "Giros del negocio", "alerta");
 return;
 }

 if (activo) {
 const actual = configuracionNegocio() || {};
 localStorage.setItem(CONFIG_NEGOCIO_KEY, JSON.stringify({ ...actual, giroNegocio: giro }));
 }
 } catch (error) {
 if (casilla) casilla.checked = !activo;
 alertaPOS("No se pudo actualizar el giro. Revisa tu conexion.", "Giros del negocio", "alerta");
 }
}

// Corrige las casillas con el estado real del servidor -- el render
// inicial solo adivina desde el ultimo giro guardado localmente (por
// dispositivo), asi que si otro equipo del mismo negocio activo un
// giro distinto, esto lo refleja sin esperar a que el usuario
// interactue.
async function sincronizarGirosActivosConfiguracion() {
 try {
 const respuesta = await fetch("/categorias-nexo");
 const datos = await respuesta.json();

 if (!datos.ok) return;

 const girosActivos = new Set(datos.girosActivos || []);

 document.querySelectorAll("#configGirosLista input[data-giro]").forEach(casilla => {
 casilla.checked = girosActivos.has(casilla.dataset.giro);
 });
 } catch (error) {
 // Sin conexion -- se queda con el estimado local.
 }
}

async function restablecerConfiguracionInicial() {
 if (!usuarioActual || usuarioActual.rol !== "Administrador") {
 alert("Solo un administrador puede restablecer la configuracion inicial");
 return;
 }

 const confirmar =
 await confirmarPOS(
 "Vas a volver a la pantalla de configuracion inicial. No se borran inventario, ventas, clientes ni catalogos.",
 "Restablecer inicio",
 "peligro"
 );

 if (!confirmar) return;

 const confirmarFinal =
 await confirmarPOS(
 "Confirma otra vez: se reiniciaran datos de empresa, logo, tema de marca y usuarios de acceso.",
 "Confirmacion final",
 "peligro"
 );

 if (!confirmarFinal) return;

 const pinCorrecto =
 await pedirPinUsuario(usuarioActual);

 if (!pinCorrecto) return;

 localStorage.removeItem(CONFIG_NEGOCIO_KEY);
 localStorage.removeItem("usuariosSistema");
 localStorage.removeItem("usuarioActualSistema");
 localStorage.removeItem(SESION_POS_KEY);

 usuarioActual = null;
 logoConfiguracionTemporal = null;

 document.getElementById("sistema").style.display =
 "none";

 document.getElementById("login").style.display =
 "none";

 document.getElementById("configuracionInicial").style.display =
 "flex";

 const preview =
 document.getElementById("previewLogoNegocio");

 if (preview) {
 preview.textContent = "POS";
 }

 [
 "setupNombreNegocio",
 "setupSloganNegocio",
 "setupTelefonoNegocio",
 "setupDireccionNegocio",
 "setupAdminNombre",
 "setupAdminPin"
 ].forEach(id => {
 const campo =
 document.getElementById(id);

 if (campo) {
 campo.value = "";
 }
 });

 const color =
 document.getElementById("setupColorNegocio");

 if (color) {
 color.value = "#0d6efd";
 document.documentElement.style.setProperty("--brand-color", "#0d6efd");
 }

 setTimeout(() => {
 document.getElementById("setupNombreNegocio")?.focus();
 }, 50);
}

function permisosTodos(valor = true) {
 return MODULOS_SISTEMA.reduce((permisos, modulo) => {
 permisos[modulo.clave] = valor;
 return permisos;
 }, {});
}

function widgetsTodos(valor = true) {
 return WIDGETS_DASHBOARD.reduce((widgets, widget) => {
 widgets[widget.clave] = valor;
 return widgets;
 }, {});
}

function plantillaUsuario(rol) {
 if (rol === "Cajero") {
 return {
 permisos: {
 ...permisosTodos(false),
 inicio: true,
 puntoVenta: true,
 inventarioBajo: true,
 clientes: true
 },
 widgets: {
 ...widgetsTodos(false),
 ventas: true,
 credito: true,
 ultimasVentas: true
 }
 };
 }

 if (rol === "Inventario") {
 return {
 permisos: {
 ...permisosTodos(false),
 inicio: true,
 inventario: true,
 inventarioBajo: true,
 proveedores: true,
 catalogo: true
 },
 widgets: {
 ...widgetsTodos(false),
 productos: true,
 inventarioBajo: true,
 alertas: true
 }
 };
 }

 return {
 permisos: permisosTodos(true),
 widgets: widgetsTodos(true)
 };
}

// Los empleados ya no viven solo en localStorage -- se administran en
// el servidor (/cuenta/empleados/*) y cada equipo vinculado guarda
// una copia sincronizada para poder entrar sin internet. Se mantiene
// el nombre usuariosSistema() sin cambios porque el resto del codigo
// (permisos, ventas, widgets) ya lo llama asi.
function empleadosCache() {
 try {
 const datos =
 JSON.parse(localStorage.getItem(EMPLEADOS_CACHE_KEY) || "null");

 if (!datos || !Array.isArray(datos.empleados)) {
 return { empleados: [], sincronizadoAt: null };
 }

 return datos;
 } catch (error) {
 return { empleados: [], sincronizadoAt: null };
 }
}

function guardarEmpleadosCache(empleados) {
 localStorage.setItem(
 EMPLEADOS_CACHE_KEY,
 JSON.stringify({ empleados, sincronizadoAt: Date.now() })
 );
}

function usuariosSistema() {
 return empleadosCache().empleados;
}

function dispositivoTokenActual() {
 return localStorage.getItem(DISPOSITIVO_TOKEN_KEY);
}

function limpiarVinculacionDispositivo() {
 localStorage.removeItem(DISPOSITIVO_TOKEN_KEY);
 localStorage.removeItem(EMPLEADOS_CACHE_KEY);

 if (window.nexoDesktop?.clearDeviceLink) {
 window.nexoDesktop.clearDeviceLink().catch(() => {});
 }
}

// Copia de la lista de cajeros locales tal como vivia antes de este
// cambio (localStorage plano, PIN en claro) -- se usa una sola vez,
// al vincular el equipo, para migrarlos al servidor sin que nadie
// tenga que volver a crearlos a mano.
function leerCajerosLocalesLegado() {
 try {
 const usuarios =
 JSON.parse(localStorage.getItem("usuariosSistema") || "[]");

 return Array.isArray(usuarios) ? usuarios : [];
 } catch (error) {
 return [];
 }
}

async function sincronizarEmpleadosDispositivo() {
 const token =
 dispositivoTokenActual();

 if (!token) return false;

 try {
 const respuesta =
 await fetch("/dispositivo/empleados", {
 headers: { "x-dispositivo-token": token }
 });

 const datos =
 await respuesta.json();

 if (!datos.ok) return false;

 guardarEmpleadosCache(datos.empleados);
 window.nexoMostradorNip?.marcarModo(datos.soloMostrador === true);
 return true;
 } catch (error) {
 return false;
 }
}

async function vincularDispositivoActual(cuentaToken) {
 const respuesta =
 await fetch("/dispositivo/vincular", {
 method: "POST",
 headers: {
 "Content-Type": "application/json",
 Authorization: `Bearer ${cuentaToken}`
 },
 body: JSON.stringify({
 nombreDispositivo: `${navigator.platform || "Equipo"} -- ${new Date().toLocaleDateString("es-MX")}`
 })
 });

 const datos =
 await respuesta.json();

 if (!datos.ok) {
 throw new Error(datos.error || "No se pudo vincular este equipo");
 }

 localStorage.setItem(DISPOSITIVO_TOKEN_KEY, datos.token);

 if (window.nexoDesktop?.saveDeviceLink) {
 try {
 await window.nexoDesktop.saveDeviceLink({
 dispositivoToken: datos.token,
 negocioSlug: configuracionNegocio()?.negocioSlug || ""
 });
 } catch (error) {
 // Guardado local del token ya funciono -- esto solo respalda
 // la reconexion automatica si algun dia se pierde localStorage.
 }
 }

 const cajerosLocales =
 leerCajerosLocalesLegado();

 if (cajerosLocales.length > 0) {
 try {
 await fetch("/cuenta/empleados/importar-locales", {
 method: "POST",
 headers: {
 "Content-Type": "application/json",
 Authorization: `Bearer ${cuentaToken}`
 },
 body: JSON.stringify({
 empleados: cajerosLocales.map(usuario => ({
 nombre: usuario.nombre,
 rol: usuario.rol,
 pin: usuario.pin,
 permisos: usuario.permisos,
 widgets: usuario.widgets
 }))
 })
 });
 } catch (error) {
 // La migracion es un extra -- si falla, el admin puede crear a
 // sus empleados a mano desde la pantalla de Empleados.
 }
 }

 await sincronizarEmpleadosDispositivo();
}

async function calcularVerificadorPinOfflineCliente(pin, saltHex, iteraciones) {
 const saltBytes =
 new Uint8Array((saltHex.match(/.{1,2}/g) || []).map(byte => parseInt(byte, 16)));

 const materialClave =
 await crypto.subtle.importKey(
 "raw",
 new TextEncoder().encode(String(pin)),
 { name: "PBKDF2" },
 false,
 ["deriveBits"]
 );

 const bits =
 await crypto.subtle.deriveBits(
 { name: "PBKDF2", salt: saltBytes, iterations: iteraciones, hash: "SHA-256" },
 materialClave,
 32 * 8
 );

 return Array.from(new Uint8Array(bits))
 .map(byte => byte.toString(16).padStart(2, "0"))
 .join("");
}

// Mismo criterio que limitadorPinEmpleado en server.js (6 intentos /
// 5 minutos) -- el verificador offline corre 100% en el navegador, sin
// ningun servidor de por medio, asi que el limite tambien tiene que
// vivir aqui. No es tan fuerte como el del servidor (alguien con la
// consola del navegador podria borrar localStorage o llamar la funcion
// de verificacion directo, sin pasar por este contador) pero sube la
// barrera para el caso comun: adivinar el PIN tecleando en la pantalla
// real. En localStorage para que sobreviva un refresco de pagina.
const LIMITADOR_PIN_OFFLINE_KEY = "limitadorPinOfflinePOS";
const LIMITADOR_PIN_OFFLINE_MAX_INTENTOS = 6;
const LIMITADOR_PIN_OFFLINE_VENTANA_MS = 5 * 60 * 1000;

function leerLimitadorPinOffline() {
 try {
 return JSON.parse(localStorage.getItem(LIMITADOR_PIN_OFFLINE_KEY) || "{}");
 } catch (error) {
 return {};
 }
}

function guardarLimitadorPinOffline(registro) {
 localStorage.setItem(LIMITADOR_PIN_OFFLINE_KEY, JSON.stringify(registro));
}

function pinOfflineBloqueado(empleadoId) {
 const entrada = leerLimitadorPinOffline()[empleadoId];
 return Boolean(entrada?.bloqueadoHasta && entrada.bloqueadoHasta > Date.now());
}

function pinOfflineRegistrarFallo(empleadoId) {
 const registro = leerLimitadorPinOffline();
 const entrada = registro[empleadoId] || { fallos: 0, bloqueadoHasta: 0 };
 entrada.fallos += 1;

 if (entrada.fallos >= LIMITADOR_PIN_OFFLINE_MAX_INTENTOS) {
 entrada.bloqueadoHasta = Date.now() + LIMITADOR_PIN_OFFLINE_VENTANA_MS;
 }

 registro[empleadoId] = entrada;
 guardarLimitadorPinOffline(registro);
}

function pinOfflineRegistrarExito(empleadoId) {
 const registro = leerLimitadorPinOffline();
 delete registro[empleadoId];
 guardarLimitadorPinOffline(registro);
}

async function verificarPinEmpleadoOffline(empleado, pin) {
 if (!empleado?.pinOffline?.salt || !empleado?.pinOffline?.verificador) {
 return false;
 }

 const calculado =
 await calcularVerificadorPinOfflineCliente(
 pin,
 empleado.pinOffline.salt,
 empleado.pinOffline.iteraciones || 100000
 );

 return calculado === empleado.pinOffline.verificador;
}

// Punto de entrada unico para revisar un PIN: intenta en linea primero
// (mas rapido de invalidar si alguien cambio su PIN o fue dado de
// baja), y si no hay conexion cae al verificador cacheado localmente.
async function verificarPinEmpleado(empleadoId, pin) {
 const token =
 dispositivoTokenActual();

 if (navigator.onLine && token) {
 try {
 const respuesta =
 await fetch("/dispositivo/empleados/verificar-pin", {
 method: "POST",
 headers: {
 "Content-Type": "application/json",
 "x-dispositivo-token": token
 },
 body: JSON.stringify({ empleadoId, pin })
 });

 if (respuesta.status === 401) {
 const datos = await respuesta.json();
 return { ok: false, error: datos.error || "PIN incorrecto" };
 }

 if (respuesta.status === 429) {
 const datos = await respuesta.json();
 return { ok: false, error: datos.error || "Demasiados intentos" };
 }

 const datos =
 await respuesta.json();

 if (datos.ok) {
 const cache = empleadosCache();
 const indice = cache.empleados.findIndex(item => item.id === datos.empleado.id);

 if (indice >= 0) cache.empleados[indice] = datos.empleado;
 else cache.empleados.push(datos.empleado);

 guardarEmpleadosCache(cache.empleados);
 return { ok: true, empleado: datos.empleado };
 }
 } catch (error) {
 // Sin conexion real pese a navigator.onLine -- sigue abajo con
 // el verificador offline cacheado.
 }
 }

 const empleado =
 empleadosCache().empleados.find(item => item.id === Number(empleadoId));

 if (!empleado) {
 return { ok: false, error: "Este perfil no esta disponible sin internet todavia. Conectate para sincronizar." };
 }

 if (pinOfflineBloqueado(empleadoId)) {
 return { ok: false, error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." };
 }

 const valido =
 await verificarPinEmpleadoOffline(empleado, pin);

 if (!valido) {
 pinOfflineRegistrarFallo(empleadoId);
 return { ok: false, error: "PIN incorrecto" };
 }

 pinOfflineRegistrarExito(empleadoId);
 return { ok: true, empleado };
}

// Usado por pantallas que piden "PIN de administrador" como
// confirmacion rapida (ej. ajustar el total de una nota de venta) sin
// pasar por la pantalla completa de seleccion de perfil. Revisa contra
// la cache local -- no necesita internet. Llave fija de limitador (no
// hay un empleadoId especifico en este punto -- se prueba el PIN
// contra todos los administradores) para que probar contra varios
// administradores no sirva para esquivar el limite de intentos.
const LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN = "admin-local";

async function buscarAdminPorPinLocal(pin) {
 if (pinOfflineBloqueado(LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN)) {
 return null;
 }

 const candidatos =
 usuariosSistema().filter(usuario => usuario.rol === "Administrador");

 for (const candidato of candidatos) {
 if (await verificarPinEmpleadoOffline(candidato, pin)) {
 pinOfflineRegistrarExito(LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN);
 return candidato;
 }
 }

 pinOfflineRegistrarFallo(LIMITADOR_PIN_OFFLINE_LLAVE_ADMIN);
 return null;
}

function asegurarUsuariosSistema() {
 const usuarios =
 usuariosSistema();

 usuarios.forEach(usuario => {
 if (!usuario.permisos) {
 usuario.permisos = permisosTodos(usuario.rol === "Administrador");
 }

 if (usuario.permisos.configuracion === undefined) {
 usuario.permisos.configuracion =
 usuario.rol === "Administrador";
 }

 MODULOS_SISTEMA.forEach(modulo => {
 if (usuario.permisos[modulo.clave] === undefined) {
 usuario.permisos[modulo.clave] =
 usuario.rol === "Administrador";
 }
 });

 if (!usuario.widgets) {
 usuario.widgets = widgetsTodos(true);
 }
 });

 return usuarios;
}

function normalizarTexto(texto) {
 return String(texto || "")
 .toLowerCase()
 .normalize("NFD")
 .replace(/[\u0300-\u036f]/g, "")
 .trim();
}

function puedeEntrar(modulo) {
 if (!usuarioActual) return true;
 if (usuarioActual.rol === "Administrador") return true;
 return usuarioActual.permisos?.[modulo] !== false;
}

function configurarMenuPorModulos() {
 const botones =
 document.querySelectorAll(".sidebar button");

 botones.forEach(boton => {
 const moduloShell = boton.dataset.shellModule || moduloDesdeEtiquetaPOS(boton.dataset.navLabel || boton.textContent);
 const moduloPermiso = {
  inicio: "inicio",
  venta: "puntoVenta",
  inventario: "inventario",
  productos: "inventario",
  categorias: "inventario",
  "inventario-bajo": "inventarioBajo",
  reportes: "reportes",
  clientes: "clientes",
  proveedores: "proveedores",
  catalogo: "catalogo",
  recepcion: "inventario",
  caja: "reportes",
  finanzas: "reportes",
  pedidos: "proveedores",
  ajustes: "inventario",
  dueno: "reportes",
  configuracion: "configuracion"
 }[moduloShell] || moduloShell;

 boton.dataset.permModulo = moduloPermiso;

 if (moduloPermiso !== "configuracion" && !boton.dataset.ocultaConfig) {
 boton.dataset.ocultaConfig = "1";
 boton.addEventListener("click", () => {
 const pantalla =
 document.getElementById("pantallaConfiguracion");

 if (pantalla) {
 pantalla.style.display = "none";
 }
 });
 }
 });

 const botonConfiguracion =
 document.querySelector(".btn-configuracion-sidebar");

 if (botonConfiguracion) {
 botonConfiguracion.dataset.permModulo = "configuracion";
 }
}

function asignarWidgetsDashboard() {
 const mapa = [
 ["totalProductos", "productos"],
 ["totalBajos", "inventarioBajo"],
 ["conteoVentas", "ventas"],
 ["creditoPendiente", "credito"],
 ["inventarioBajo", "alertas"],
 ["ultimasVentas", "ultimasVentas"]
 ];

 mapa.forEach(([id, widget]) => {
 const elemento =
 document.getElementById(id);

 const caja =
 elemento?.closest(".caja");

 if (caja) {
 caja.dataset.widget = widget;
 }
 });
}

function aplicarPermisosUsuario() {
 configurarMenuPorModulos();

 document
 .querySelectorAll(".sidebar button[data-modulo]")
 .forEach(boton => {
 const modulo =
 boton.dataset.permModulo || boton.dataset.modulo;

 if (modulo === "configuracion") {
 boton.style.display = "";
 return;
 }

 boton.style.display =
 puedeEntrar(modulo) ? "" : "none";
 });

 aplicarWidgetsDashboard();
}

function aplicarWidgetsDashboard() {
 asignarWidgetsDashboard();

 document
 .querySelectorAll("[data-widget]")
 .forEach(caja => {
 const widget =
 caja.dataset.widget;

 const visible =
 usuarioActual?.widgets?.[widget] !== false;

 caja.style.display =
 visible ? "" : "none";
 });
}

function aplicarSesionUsuario(usuario) {
 usuarioActual = usuario;

 localStorage.setItem(
 "usuarioActualSistema",
 usuario.id
 );

 document.getElementById("saludoUsuario").textContent =
 `Bienvenido, ${usuario.nombre}`;

 renderSelectorUsuario();
 renderPanelUsuariosDashboard();
 aplicarPermisosUsuario();
}

function duracionSesionHoras(config = configuracionNegocio() || {}) {
 const horas =
 Number(config.duracionSesionHoras);

 if (!Number.isFinite(horas) || horas < 0) {
 return 12;
 }

 return horas;
}

function guardarSesionPersistente(usuario) {
 const horas =
 duracionSesionHoras();

 if (!horas) {
 localStorage.removeItem(SESION_POS_KEY);
 return;
 }

 localStorage.setItem(
 SESION_POS_KEY,
 JSON.stringify({
 usuarioId: usuario.id,
 negocioSlug: negocioActivoSlug(),
 expira: Date.now() + horas * 60 * 60 * 1000
 })
 );
}

function leerSesionPersistente() {
 try {
 const sesion =
 JSON.parse(localStorage.getItem(SESION_POS_KEY) || "null");

 if (!sesion || !sesion.usuarioId || Date.now() > Number(sesion.expira)) {
 localStorage.removeItem(SESION_POS_KEY);
 return null;
 }

 return sesion;
 } catch (error) {
 localStorage.removeItem(SESION_POS_KEY);
 return null;
 }
}

async function abrirDesvincularEquipoPOS() {
 const confirmar =
 await confirmarPOS(
 "Se va a desvincular este equipo del negocio. Vas a necesitar el correo y la contrasena del administrador para volver a usarlo (aqui mismo o con otro negocio).",
 "Cambiar de negocio o desvincular equipo",
 "peligro"
 );

 if (!confirmar) return;

 const correo =
 await pedirTextoPOS(
 "Escribe el correo de la cuenta del administrador para confirmar.",
 "",
 "Confirmar identidad"
 );

 if (!correo) return;

 const password =
 await pedirPasswordPOS(
 "Escribe la contrasena de esa cuenta.",
 "Confirmar identidad"
 );

 if (!password) return;

 const token =
 dispositivoTokenActual();

 try {
 const respuesta =
 await fetch("/dispositivo/desvincular", {
 method: "POST",
 headers: {
 "Content-Type": "application/json",
 "x-dispositivo-token": token || ""
 },
 body: JSON.stringify({ correo: correo.trim(), password })
 });

 const datos =
 await respuesta.json();

 if (!datos.ok) {
 await alertaPOS(datos.error || "No se pudo desvincular el equipo.", "No se pudo confirmar", "alerta");
 return;
 }

 localStorage.removeItem(CONFIG_NEGOCIO_KEY);
 localStorage.removeItem(CUENTA_SESION_TOKEN_KEY);
 localStorage.removeItem(SESION_POS_KEY);
 localStorage.removeItem("usuarioActualSistema");
 limpiarVinculacionDispositivo();

 window.location.reload();
 } catch (error) {
 await alertaPOS("No se pudo conectar. Revisa tu internet e intenta de nuevo.", "Sin conexion", "alerta");
 }
}

let empleadoSeleccionadoPinPOS = null;
let bufferPinPerfilPOS = "";

// Comparte el circulo de iniciales (fondo de color + texto) o la foto
// real segun tenga o no fotoUrl el empleado. data-nombre/data-color en
// vez de pasarlos como argumentos de la funcion de error evita tener
// que escapar comillas para meterlas dentro de un atributo onerror.
function avatarHtmlEmpleado(empleado) {
 if (!empleado.fotoUrl) {
 return `<span class="perfil-avatar" style="background:${escaparPOS(empleado.colorAvatar || "#0d6efd")};">${escaparPOS(inicialesNegocio(empleado.nombre))}</span>`;
 }

 return `<img class="perfil-avatar perfil-avatar-foto" src="${escaparPOS(empleado.fotoUrl)}" alt="${escaparPOS(empleado.nombre)}" data-nombre="${escaparPOS(empleado.nombre)}" data-color="${escaparPOS(empleado.colorAvatar || "#0d6efd")}" onerror="reemplazarFotoRotaPorIniciales(this)">`;
}

// El token firmado de la URL expira en minutos (ver firmarTokenImagen
// en server.js) -- si esta pantalla se queda abierta mucho tiempo sin
// red o el navegador reintenta la imagen ya vencida, esto evita el
// icono de imagen rota y cae de vuelta al circulo de iniciales de
// siempre.
function reemplazarFotoRotaPorIniciales(img) {
 const span = document.createElement("span");
 span.className = "perfil-avatar";
 span.style.background = img.dataset.color || "#0d6efd";
 span.textContent = inicialesNegocio(img.dataset.nombre || "");
 img.replaceWith(span);
}

// Variante para el avatar de la pantalla de PIN: ahi el contenedor
// (#pinPerfilAvatar) es un div fijo que se reutiliza entre perfiles, no
// un <span> que se pueda reemplazar entero sin perder el id.
function reemplazarFotoRotaPorInicialesEnContenedor(img) {
 const contenedor = img.parentElement;
 if (!contenedor) return;

 contenedor.style.background = img.dataset.color || "#0d6efd";
 contenedor.textContent = inicialesNegocio(img.dataset.nombre || "");
}

function renderSeleccionPerfilPOS() {
 const grid =
 document.getElementById("gridPerfilesPOS");

 if (!grid) return;

 const empleados =
 usuariosSistema();

 grid.innerHTML = empleados.map(empleado => `
 <button type="button" class="perfil-tarjeta" onclick="abrirPinPerfilPOS(${empleado.id})">
 ${avatarHtmlEmpleado(empleado)}
 <strong>${escaparPOS(empleado.nombre)}</strong>
 <span>${escaparPOS(empleado.rol || "")}</span>
 </button>
 `).join("");
}

function abrirPinPerfilPOS(empleadoId) {
 const empleado =
 usuariosSistema().find(item => item.id === Number(empleadoId));

 if (!empleado) return;

 empleadoSeleccionadoPinPOS = empleado;
 bufferPinPerfilPOS = "";

 document.getElementById("loginSeleccionPerfil").style.display = "none";
 document.getElementById("loginPinPerfil").style.display = "block";

 const avatar =
 document.getElementById("pinPerfilAvatar");

 if (avatar) {
 if (empleado.fotoUrl) {
 avatar.style.background = "transparent";
 avatar.innerHTML = `<img src="${escaparPOS(empleado.fotoUrl)}" alt="${escaparPOS(empleado.nombre)}" data-nombre="${escaparPOS(empleado.nombre)}" data-color="${escaparPOS(empleado.colorAvatar || "#0d6efd")}" onerror="reemplazarFotoRotaPorInicialesEnContenedor(this)">`;
 } else {
 avatar.style.background = empleado.colorAvatar || "#0d6efd";
 avatar.textContent = inicialesNegocio(empleado.nombre);
 }
 }

 const nombre = document.getElementById("pinPerfilNombre");
 if (nombre) nombre.textContent = empleado.nombre;

 const rol = document.getElementById("pinPerfilRol");
 if (rol) rol.textContent = empleado.rol || "";

 const error = document.getElementById("pinPerfilError");
 if (error) error.style.display = "none";

 renderPuntosPinPerfilPOS();
}

function cerrarPinPerfilPOS() {
 empleadoSeleccionadoPinPOS = null;
 bufferPinPerfilPOS = "";

 document.getElementById("loginPinPerfil").style.display = "none";
 document.getElementById("loginSeleccionPerfil").style.display = "block";
}

function renderPuntosPinPerfilPOS() {
 const contenedor =
 document.getElementById("pinPerfilPuntos");

 if (!contenedor) return;

 const max = 6;

 contenedor.innerHTML = Array.from({ length: max }, (_, indice) => `
 <span class="pin-perfil-casilla ${indice < bufferPinPerfilPOS.length ? "llena" : ""}">${indice < bufferPinPerfilPOS.length ? "&bull;" : ""}</span>
 `).join("");

 const boton =
 document.getElementById("pinPerfilConfirmar");

 if (boton) boton.disabled = bufferPinPerfilPOS.length < 4;
}

function tecleoPinPerfilPOS(digito) {
 if (bufferPinPerfilPOS.length >= 6) return;

 bufferPinPerfilPOS += digito;
 renderPuntosPinPerfilPOS();

 if (bufferPinPerfilPOS.length === 6) {
 confirmarPinPerfilPOS();
 }
}

function borrarPinPerfilPOS() {
 bufferPinPerfilPOS = bufferPinPerfilPOS.slice(0, -1);
 renderPuntosPinPerfilPOS();
}

async function confirmarPinPerfilPOS() {
 if (!empleadoSeleccionadoPinPOS || bufferPinPerfilPOS.length < 4) return;

 const boton =
 document.getElementById("pinPerfilConfirmar");

 const error =
 document.getElementById("pinPerfilError");

 if (error) error.style.display = "none";
 if (boton) boton.disabled = true;

 const modoNip = document.getElementById("loginPinPerfil")?.classList.contains("modo-nip");

 const resultado = modoNip
 ? await window.nexoMostradorNip.verificar(bufferPinPerfilPOS)
 : await verificarPinEmpleado(empleadoSeleccionadoPinPOS.id, bufferPinPerfilPOS);

 if (!resultado.ok) {
 if (error) {
 error.textContent = resultado.error || "PIN incorrecto";
 error.style.display = "block";
 }

 bufferPinPerfilPOS = "";
 renderPuntosPinPerfilPOS();
 return;
 }

 bufferPinPerfilPOS = "";
 empleadoSeleccionadoPinPOS = null;

 guardarSesionPersistente(resultado.empleado);

 if (modoNip) await window.nexoMostradorNip.saludar(resultado.empleado.nombre);

 window.animarEntradaNexo?.();
 await entrarAlSistemaConUsuario(resultado.empleado);
}

// La pantalla de PIN solo tenia botones en pantalla -- un equipo con
// teclado fisico (la mayoria de los POS de escritorio) no podia teclear
// el codigo, tenia que tocar la pantalla si o si. Escucha a nivel
// documento porque la pantalla reemplaza el contenido, nunca abre un
// input real; se filtra con el display inline que ya controla
// abrirPinPerfilPOS/cerrarPinPerfilPOS.
document.addEventListener("keydown", event => {
 // El display inline de #loginPinPerfil se queda en "block" despues de
 // entrar (solo cerrarPinPerfilPOS lo regresa a "none", y el flujo de
 // login exitoso no la llama) -- filtrar solo por eso hacia que este
 // listener se tragara TODOS los numeros, Retroceso y Enter en toda la
 // app ya dentro del POS (bug real en Ferreteria Olimpico, 2026-10-08).
 // Hay que exigir tambien que haya un perfil esperando PIN y que la
 // pantalla de verdad se vea.
 const pantallaPin = document.getElementById("loginPinPerfil");
 if (!empleadoSeleccionadoPinPOS) return;
 if (!pantallaPin || pantallaPin.style.display !== "block" || pantallaPin.offsetParent === null) return;

 const destino = event.target;
 if (destino instanceof HTMLElement && (destino.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(destino.tagName))) return;

 if (/^[0-9]$/.test(event.key)) {
 event.preventDefault();
 tecleoPinPerfilPOS(event.key);
 return;
 }

 if (event.key === "Backspace") {
 event.preventDefault();
 borrarPinPerfilPOS();
 return;
 }

 if (event.key === "Enter") {
 event.preventDefault();
 confirmarPinPerfilPOS();
 }
});

async function entrarAlSistemaConUsuario(usuario) {
 document.getElementById("login").style.display =
 "none";

 document.getElementById("sistema").style.display =
 "block";

 aplicarSesionUsuario(usuario);
 actualizarBotonModo();

 await revisarLicenciaNexoPOS();

 await cargarProductos();

 cargarHistorial();

 actualizarDashboard();

 cargarCreditos()
 .catch(error => {
 console.log(
 "Error cargando creditos:",
 error
 );
 });

 aplicarWidgetsDashboard();

 if (typeof revisarAperturaCajaPOS === "function") revisarAperturaCajaPOS();
 if (typeof iniciarRecordatorioCierreCajaPOS === "function") iniciarRecordatorioCierreCajaPOS();
 if (typeof revisarEncargosVencidosPOS === "function") revisarEncargosVencidosPOS();
 if (typeof iniciarMonitorPedidosMarket === "function") iniciarMonitorPedidosMarket();
 // Si el asistente de inicio quedo a medias, un recordatorio lo retoma.
 if (typeof revisarAsistenteInicioPendiente === "function") revisarAsistenteInicioPendiente(usuario);
}

async function intentarRestaurarSesion() {
 const sesion =
 leerSesionPersistente();

 if (!sesion) return false;

 if (sesion.negocioSlug) {
 guardarNegocioActivo(sesion.negocioSlug);
 }

 const usuario =
 asegurarUsuariosSistema()
 .find(item => item.id === sesion.usuarioId);

 if (!usuario) {
 localStorage.removeItem(SESION_POS_KEY);
 return false;
 }

 await entrarAlSistemaConUsuario(usuario);
 return true;
}

function asegurarPanelVentasDashboard() {
 const dashboardTop =
 document.querySelector("#pantallaInicio .dashboard-top");

 if (!dashboardTop) return;

 let contenedor =
 document.getElementById("dashboardMainGrid");

 if (!contenedor) {
 contenedor = document.createElement("div");
 contenedor.id = "dashboardMainGrid";
 contenedor.className = "dashboard-main-grid";
 dashboardTop.insertAdjacentElement("afterend", contenedor);
 }

 let panel =
 document.getElementById("dashboardVentasDia");

 if (!panel) {
 panel = document.createElement("div");

 panel.id = "dashboardVentasDia";
 panel.className = "dashboard-ventas-dia";
 panel.dataset.widget = "ventas";
 panel.innerHTML = `
 <div class="dashboard-chart-card">
 <div class="dashboard-card-head">
 <div>
 <span>Ventas del dia</span>
 <h2 id="ventasHoyMonto">$0.00</h2>
 </div>
 <strong id="ventasHoyEstado" class="estado-positivo">+0%</strong>
 </div>
 <canvas id="graficaDashboardVentas"></canvas>
 </div>

 <div class="dashboard-pulso">
 <div>
 <span>Transacciones hoy</span>
 <strong id="ventasHoyConteo">0</strong>
 </div>
 <div>
 <span>Ticket promedio</span>
 <strong id="ticketPromedioHoy">$0.00</strong>
 </div>
 <div>
 <span>Venta mas alta</span>
 <strong id="ventaAltaHoy">$0.00</strong>
 </div>
 </div>
 `;
 }

 contenedor.appendChild(panel);

 const alertas =
 document.getElementById("inventarioBajo")?.closest(".caja");

 const ultimas =
 document.getElementById("ultimasVentas")?.closest(".caja");

 [alertas, ultimas].forEach(caja => {
 if (!caja) return;
 caja.classList.add("dashboard-side-card");
 contenedor.appendChild(caja);
 });

 aplicarWidgetsDashboard();
}

function renderSelectorUsuario() {
 const contenedor =
 document.getElementById("rolUsuario");

 if (!contenedor || !usuarioActual) return;

 const usuarios =
 asegurarUsuariosSistema();

 contenedor.innerHTML = `
 <span class="usuario-rol-pill">${usuarioActual.rol}</span>
 <div class="usuario-switch">
 <select id="selectorUsuarioActivo" onchange="cambiarUsuarioActivo()">
 ${usuarios.map(usuario => `
 <option value="${usuario.id}" ${usuario.id === usuarioActual.id ? "selected" : ""}>
 ${usuario.nombre}
 </option>
 `).join("")}
 </select>
 ${
 usuarioActual.rol === "Administrador"
 ? `<button type="button" onclick="togglePanelUsuarios()">Usuarios</button>`
 : ""
 }
 </div>
 `;
}

async function cambiarUsuarioActivo() {
 const selector =
 document.getElementById("selectorUsuarioActivo");

 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(selector.value));

 if (!usuario) return;

 const usuarioVerificado =
 await pedirPinUsuario(usuario);

 if (!usuarioVerificado) {
 selector.value = usuarioActual.id;
 return;
 }

 aplicarSesionUsuario(usuarioVerificado);
 mostrarInicio();
 if (typeof avisarCajaDeOtroPOS === "function") avisarCajaDeOtroPOS();
}

// Regresa el empleado (mas fresco, si hubo conexion) si el PIN es
// correcto, o null si no. Usado por el selector rapido de usuario
// dentro del sistema (no la pantalla de entrada).
async function pedirPinUsuario(usuario) {
 const datos =
 await abrirFormularioCredito({
 titulo: `Entrar como ${usuario.nombre}`,
 subtitulo: "Escribe el PIN de este usuario",
 campos: [
 {
 nombre: "pin",
 etiqueta: "PIN o contrasena",
 tipo: "password",
 requerido: true
 }
 ]
 });

 if (!datos) return null;

 const resultado =
 await verificarPinEmpleado(usuario.id, datos.pin);

 if (!resultado.ok) {
 await alertaPOS(resultado.error || "PIN incorrecto", "No se pudo verificar", "alerta");
 return null;
 }

 return resultado.empleado;
}

function asegurarPanelUsuariosDashboard() {
 if (document.getElementById("panelUsuariosDashboard")) return;

 const header =
 document.querySelector("#pantallaInicio .dashboard-header");

 if (!header) return;

 const panel =
 document.createElement("div");

 panel.id = "panelUsuariosDashboard";
 panel.className = "panel-usuarios-dashboard";
 panel.style.display = "none";

 header.insertAdjacentElement("afterend", panel);
}

function togglePanelUsuarios() {
 asegurarPanelUsuariosDashboard();

 const panel =
 document.getElementById("panelUsuariosDashboard");

 if (!panel) return;

 panel.style.display =
 panel.style.display === "none" ? "block" : "none";

 renderPanelUsuariosDashboard();
}

function renderPanelUsuariosDashboard() {
 asegurarPanelUsuariosDashboard();

 const panel =
 document.getElementById("panelUsuariosDashboard");

 if (!panel) return;

 if (usuarioActual?.rol !== "Administrador") {
 panel.style.display = "none";
 return;
 }

 const usuarios =
 asegurarUsuariosSistema();

 panel.innerHTML = `
 <div class="panel-usuarios-head">
 <div>
 <h2>Usuarios y permisos</h2>
 <p>Controla quien trabaja, que modulos ve y que tarjetas aparecen en inicio.</p>
 </div>
 <button type="button" onclick="abrirNuevoUsuarioSistema()">+ Nuevo usuario</button>
 </div>

 <div class="usuarios-grid">
 ${usuarios.map(usuario => `
 <div class="usuario-card ${usuario.id === usuarioActual.id ? "activo" : ""}">
 <div class="usuario-card-cabecera">
 ${avatarHtmlEmpleado(usuario)}
 <div>
 <strong>${usuario.nombre}</strong>
 <span>${usuario.rol}</span>
 </div>
 </div>
 <small>${resumenPermisosUsuario(usuario)}</small>
 <div class="usuario-card-acciones">
 <button type="button" onclick="abrirPermisosUsuario(${usuario.id})">Permisos</button>
 <button type="button" onclick="abrirHorarioUsuario(${usuario.id})">Horario</button>
 <button type="button" onclick="cambiarPinUsuario(${usuario.id})">PIN</button>
 <button type="button" onclick="elegirFotoUsuario(${usuario.id})">${usuario.fotoUrl ? "Cambiar foto" : "Subir foto"}</button>
 ${usuario.fotoUrl ? `<button type="button" onclick="quitarFotoUsuario(${usuario.id})">Quitar foto</button>` : ""}
 <button type="button" onclick="eliminarUsuarioSistema(${usuario.id})">Eliminar</button>
 </div>
 </div>
 `).join("")}
 </div>
 `;
}

function resumenPermisosUsuario(usuario) {
 const modulos =
 MODULOS_SISTEMA.filter(modulo =>
 usuario.rol === "Administrador" ||
 usuario.permisos?.[modulo.clave] !== false
 ).length;

 const widgets =
 WIDGETS_DASHBOARD.filter(widget =>
 usuario.widgets?.[widget.clave] !== false
 ).length;

 return `${modulos} modulos activos - ${widgets} tarjetas de inicio`;
}

async function abrirNuevoUsuarioSistema() {
 const datos =
 await abrirFormularioCredito({
 titulo: "Nuevo usuario",
 subtitulo: "Crea un acceso para caja, inventario o administracion",
 campos: [
 {
 nombre: "nombre",
 etiqueta: "Nombre",
 placeholder: "Ej. Luis",
 requerido: true
 },
 {
 nombre: "rol",
 etiqueta: "Rol",
 tipo: "select",
 opciones: [
 { valor: "Cajero", etiqueta: "Cajero" },
 { valor: "Inventario", etiqueta: "Inventario" },
 { valor: "Administrador", etiqueta: "Administrador" }
 ],
 requerido: true
 },
 {
 nombre: "pin",
 etiqueta: "PIN o contrasena",
 tipo: "password",
 requerido: true
 }
 ]
 });

 if (!datos) return;

 const plantilla =
 plantillaUsuario(datos.rol);

 try {
 const respuesta =
 await cuentaFetchAutenticado("/cuenta/empleados", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 nombre: datos.nombre,
 rol: datos.rol,
 pin: datos.pin,
 permisos: plantilla.permisos,
 widgets: plantilla.widgets
 })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo crear el usuario");
 }

 await sincronizarEmpleadosDispositivo();
 renderSelectorUsuario();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo crear el usuario.", "Error", "alerta");
 }
}

async function cambiarPinUsuario(id) {
 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(id));

 if (!usuario) return;

 const datos =
 await abrirFormularioCredito({
 titulo: `Cambiar PIN de ${usuario.nombre}`,
 subtitulo: "Guarda un PIN nuevo para este usuario (4 a 6 digitos)",
 campos: [
 {
 nombre: "pin",
 etiqueta: "Nuevo PIN",
 tipo: "password",
 requerido: true
 }
 ]
 });

 if (!datos) return;

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${usuario.id}`, {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ pin: datos.pin })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo cambiar el PIN");
 }

 await sincronizarEmpleadosDispositivo();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo cambiar el PIN.", "Error", "alerta");
 }
}

async function abrirPermisosUsuario(id) {
 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(id));

 if (!usuario) return;

 // La vinculacion Nexo (negocio_miembros) no vive en la copia local del
 // dispositivo, solo en el servidor -- se pide fresca cada vez que se
 // abre el modal para no mostrar un estado viejo.
 let estadoNexo = { vinculadoNexo: false, permisosNexo: null };
 try {
 const respuesta =
 await cuentaFetchAutenticado("/cuenta/empleados");

 if (respuesta.ok) {
 const fresco =
 respuesta.empleados.find(item => item.id === Number(id));

 if (fresco) {
 estadoNexo = { vinculadoNexo: fresco.vinculadoNexo, permisosNexo: fresco.permisosNexo };
 }
 }
 } catch (error) {
 // Si no hay conexion o falla, la seccion de Nexo abajo simplemente
 // muestra el estado "sin vincular" -- no bloquea el resto del modal.
 }

 let modal =
 document.getElementById("modalPermisosUsuario");

 if (!modal) {
 modal = document.createElement("div");
 modal.id = "modalPermisosUsuario";
 modal.className = "modal-permisos-usuario";
 document.body.appendChild(modal);
 }

 modal.innerHTML = `
 <div class="permisos-card">
 <div class="permisos-header">
 <div>
 <h2>${usuario.nombre}</h2>
 <p>Permisos de ${usuario.rol}</p>
 </div>
 <button type="button" onclick="cerrarPermisosUsuario()">Cerrar</button>
 </div>

 <div class="permisos-secciones">
 <section>
 <h3>Rol del usuario</h3>
 <select id="permisosRolSeleccionado" class="permisos-rol-select" onchange="actualizarChecksPorRolSeleccionado()">
 <option value="Cajero" ${usuario.rol === "Cajero" ? "selected" : ""}>Cajero</option>
 <option value="Inventario" ${usuario.rol === "Inventario" ? "selected" : ""}>Inventario</option>
 <option value="Administrador" ${usuario.rol === "Administrador" ? "selected" : ""}>Administrador</option>
 </select>
 <p class="permisos-rol-nota">Al cambiar el rol se ajustan los modulos y tarjetas de abajo a los valores tipicos de ese rol. Puedes ajustarlos antes de guardar.</p>
 </section>

 <section>
 <h3>Modulos del sistema</h3>
 ${MODULOS_SISTEMA.map(modulo => `
 <label class="permiso-check">
 <input
 type="checkbox"
 data-tipo="permisos"
 data-clave="${modulo.clave}"
 ${usuario.rol === "Administrador" || usuario.permisos?.[modulo.clave] !== false ? "checked" : ""}
 >
 <span>${modulo.nombre}</span>
 </label>
 `).join("")}
 </section>

 <section>
 <h3>Tarjetas del inicio</h3>
 ${WIDGETS_DASHBOARD.map(widget => `
 <label class="permiso-check">
 <input
 type="checkbox"
 data-tipo="widgets"
 data-clave="${widget.clave}"
 ${usuario.widgets?.[widget.clave] !== false ? "checked" : ""}
 >
 <span>${widget.nombre}</span>
 </label>
 `).join("")}
 </section>

 <section class="permisos-seccion-nexo">
 <h3>Acceso a Nexo (celular)</h3>
 ${!estadoNexo.vinculadoNexo ? `
 <p class="permisos-rol-nota">Este empleado todavia no vincula su propia cuenta Nexo -- sin vincular, no puede entrar a /dueno desde su celular. Genera un codigo de un solo uso y compartelo con el (de palabra, WhatsApp, impreso).</p>
 <button type="button" onclick="generarCodigoVinculoEmpleado(${usuario.id})">Generar codigo de vinculacion</button>
 ` : `
 <p class="permisos-rol-nota">Cuenta Nexo vinculada. Elige que puede hacer este empleado desde /dueno con su propio celular.</p>
 ${PERMISOS_NEXO.map(permiso => `
 <label class="permiso-check">
 <input
 type="checkbox"
 data-tipo="permisosNexo"
 data-clave="${permiso.clave}"
 ${estadoNexo.permisosNexo?.[permiso.clave] === true ? "checked" : ""}
 >
 <span>${permiso.nombre}<br><small>${permiso.descripcion}</small></span>
 </label>
 `).join("")}
 <div class="permisos-acciones">
 <button type="button" onclick="guardarPermisosNexoUsuario(${usuario.id})">Guardar accesos de Nexo</button>
 </div>
 `}
 </section>
 </div>

 <div class="permisos-acciones">
 <button type="button" onclick="cerrarPermisosUsuario()">Cancelar</button>
 <button type="button" onclick="guardarPermisosUsuario(${usuario.id})">Guardar permisos</button>
 </div>
 </div>
 `;

 modal.style.display = "flex";
}

function actualizarChecksPorRolSeleccionado() {
 const select =
 document.getElementById("permisosRolSeleccionado");

 const modal =
 document.getElementById("modalPermisosUsuario");

 if (!select || !modal) return;

 const plantilla =
 plantillaUsuario(select.value);

 modal
 .querySelectorAll("input[type='checkbox']")
 .forEach(input => {
 input.checked =
 select.value === "Administrador" ||
 plantilla[input.dataset.tipo]?.[input.dataset.clave] !== false;
 });
}

function cerrarPermisosUsuario() {
 const modal =
 document.getElementById("modalPermisosUsuario");

 if (modal) {
 modal.style.display = "none";
 }
}

async function guardarPermisosUsuario(id) {
 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(id));

 const modal =
 document.getElementById("modalPermisosUsuario");

 if (!usuario || !modal) return;

 const selectRol =
 document.getElementById("permisosRolSeleccionado");

 const rol =
 selectRol?.value || usuario.rol;

 const permisos =
 permisosTodos(false);

 const widgets =
 widgetsTodos(false);

 modal
 .querySelectorAll("input[type='checkbox']")
 .forEach(input => {
 (input.dataset.tipo === "widgets" ? widgets : permisos)[input.dataset.clave] =
 input.checked;
 });

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${usuario.id}`, {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ rol, permisos, widgets })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudieron guardar los permisos");
 }

 await sincronizarEmpleadosDispositivo();

 if (usuarioActual?.id === usuario.id) {
 aplicarSesionUsuario(respuesta.empleado);
 }

 cerrarPermisosUsuario();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudieron guardar los permisos.", "Error", "alerta");
 }
}

// Horario laboral por empleado -- a la hora de fin del turno de hoy,
// si el empleado todavia tiene una caja abierta, el servidor bloquea
// nuevas ventas hasta que la cierre (o un administrador autoriza con
// PIN). Mismo dia null = no trabaja ese dia -- coincide exactamente
// con las llaves que server.js espera (DIAS_SEMANA_HORARIO).
const DIAS_HORARIO_ORDEN = [
 { clave: "lunes", nombre: "Lunes" },
 { clave: "martes", nombre: "Martes" },
 { clave: "miercoles", nombre: "Miercoles" },
 { clave: "jueves", nombre: "Jueves" },
 { clave: "viernes", nombre: "Viernes" },
 { clave: "sabado", nombre: "Sabado" },
 { clave: "domingo", nombre: "Domingo" }
];

function abrirHorarioUsuario(id) {
 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(id));

 if (!usuario) return;

 const horario =
 usuario.horarioLaboral || {};

 let modal =
 document.getElementById("modalHorarioUsuario");

 if (!modal) {
 modal = document.createElement("div");
 modal.id = "modalHorarioUsuario";
 modal.className = "modal-permisos-usuario";
 document.body.appendChild(modal);
 }

 modal.innerHTML = `
 <div class="permisos-card">
 <div class="permisos-header">
 <div>
 <h2>${usuario.nombre}</h2>
 <p>Horario laboral</p>
 </div>
 <button type="button" onclick="cerrarHorarioUsuario()">Cerrar</button>
 </div>

 <div class="permisos-secciones">
 <section>
 <p class="permisos-rol-nota">Marca los dias que trabaja y su horario. Al terminar su turno de ese dia, si todavia tiene la caja abierta, el sistema le avisa y bloquea nuevas ventas hasta que la cierre (o un administrador autoriza con su PIN). Un dia sin marcar no tiene ningun limite.</p>
 ${DIAS_HORARIO_ORDEN.map(dia => {
 const deDia = horario[dia.clave];
 const activo = Boolean(deDia);
 return `
 <label class="permiso-check horario-dia-check">
 <input type="checkbox" data-horario-dia="${dia.clave}" ${activo ? "checked" : ""} onchange="alternarHorarioDia('${dia.clave}')">
 <span>${dia.nombre}</span>
 </label>
 <div class="horario-dia-horas" id="horarioHoras_${dia.clave}" style="${activo ? "" : "display:none;"} margin:4px 0 12px 26px;">
 <input type="time" id="horarioInicio_${dia.clave}" value="${deDia?.inicio || "08:00"}">
 <span> a </span>
 <input type="time" id="horarioFin_${dia.clave}" value="${deDia?.fin || "18:00"}">
 </div>
 `;
 }).join("")}
 </section>
 </div>

 <div class="permisos-acciones">
 <button type="button" onclick="cerrarHorarioUsuario()">Cancelar</button>
 <button type="button" onclick="guardarHorarioUsuario(${usuario.id})">Guardar horario</button>
 </div>
 </div>
 `;

 modal.style.display = "flex";
}

function alternarHorarioDia(dia) {
 const casilla =
 document.querySelector(`input[data-horario-dia="${dia}"]`);

 const filaHoras =
 document.getElementById(`horarioHoras_${dia}`);

 if (!casilla || !filaHoras) return;

 filaHoras.style.display = casilla.checked ? "" : "none";
}

function cerrarHorarioUsuario() {
 const modal =
 document.getElementById("modalHorarioUsuario");

 if (modal) modal.style.display = "none";
}

async function guardarHorarioUsuario(id) {
 const usuarios =
 asegurarUsuariosSistema();

 const usuario =
 usuarios.find(item => item.id === Number(id));

 if (!usuario) return;

 const horarioLaboral = {};

 for (const dia of DIAS_HORARIO_ORDEN) {
 const casilla =
 document.querySelector(`input[data-horario-dia="${dia.clave}"]`);

 if (!casilla?.checked) {
 horarioLaboral[dia.clave] = null;
 continue;
 }

 const inicio = document.getElementById(`horarioInicio_${dia.clave}`)?.value || "";
 const fin = document.getElementById(`horarioFin_${dia.clave}`)?.value || "";

 if (!inicio || !fin || inicio >= fin) {
 await alertaPOS(`Revisa el horario de ${dia.nombre.toLowerCase()}: la hora de inicio debe ser antes que la de fin.`, "Horario laboral", "alerta");
 return;
 }

 horarioLaboral[dia.clave] = { inicio, fin };
 }

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${usuario.id}`, {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ horarioLaboral })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo guardar el horario");
 }

 await sincronizarEmpleadosDispositivo();

 if (usuarioActual?.id === usuario.id) {
 aplicarSesionUsuario(respuesta.empleado);
 }

 cerrarHorarioUsuario();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo guardar el horario.", "Error", "alerta");
 }
}

// Fase 3.2 del ecosistema Nexo: el dueno genera, desde este mismo
// panel, el codigo de un solo uso que el empleado canjea en su celular
// (mi-cuenta.html -> "vincular-empleado") para tener su propia cuenta
// Nexo -- mismo patron de codigo mostrado una sola vez que ya usa el
// portal del cliente de credito (activarPortalCliente en
// credit-customers.js).
async function generarCodigoVinculoEmpleado(id) {
 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${Number(id)}/generar-codigo-vinculo`, { method: "POST" });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo generar el codigo de vinculacion");
 }

 navigator.clipboard?.writeText(respuesta.codigo).catch(() => {});

 await dialogoPOS({
 tipo: "exito",
 titulo: "Codigo generado",
 mensaje: `Codigo de vinculacion: ${respuesta.codigo}. Compartelo tu mismo (de palabra, WhatsApp, impreso) para que el empleado entre a Nexo con su propia cuenta y lo canjee -- este codigo solo se muestra una vez. Ya se copio a tu portapapeles.`,
 textoAceptar: "Entendido"
 });
 } catch (error) {
 await alertaPOS(error.message || "No se pudo generar el codigo de vinculacion.", "Error", "alerta");
 }
}

// Guarda los permisos granulares de rbac.js (negocio_miembros.permisos)
// para un empleado YA vinculado -- ruta y tabla distintas de
// guardarPermisosUsuario() de arriba, que solo toca empleados.permisos
// (visibilidad de modulos en el POS de escritorio).
async function guardarPermisosNexoUsuario(id) {
 const modal =
 document.getElementById("modalPermisosUsuario");

 if (!modal) return;

 const permisos = {};

 modal
 .querySelectorAll("input[data-tipo='permisosNexo']")
 .forEach(input => {
 permisos[input.dataset.clave] = input.checked;
 });

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${Number(id)}/permisos-nexo`, {
 method: "PUT",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ permisos })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudieron guardar los accesos de Nexo");
 }

 cerrarPermisosUsuario();
 await alertaPOS("Accesos de Nexo actualizados.", "Listo", "exito");
 } catch (error) {
 await alertaPOS(error.message || "No se pudieron guardar los accesos de Nexo.", "Error", "alerta");
 }
}

// Un <input type=file> compartido en vez de uno por tarjeta -- se crea
// una sola vez y se reusa, igual que el patron de modales de este
// archivo (se crea perezoso la primera vez que hace falta).
function elegirFotoUsuario(id) {
 let input = document.getElementById("inputFotoUsuario");

 if (!input) {
 input = document.createElement("input");
 input.type = "file";
 input.id = "inputFotoUsuario";
 input.accept = "image/*";
 input.style.display = "none";
 document.body.appendChild(input);
 }

 input.value = "";
 input.onchange = () => {
 const archivo = input.files?.[0];
 if (archivo) subirFotoUsuario(id, archivo);
 };
 input.click();
}

async function subirFotoUsuario(id, archivo) {
 try {
 const imagenBase64 = await new Promise((resolve, reject) => {
 const lector = new FileReader();
 lector.onload = () => resolve(lector.result);
 lector.onerror = () => reject(new Error("No se pudo leer la imagen"));
 lector.readAsDataURL(archivo);
 });

 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${Number(id)}/foto`, {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({ imagenBase64 })
 });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo subir la foto");
 }

 await sincronizarEmpleadosDispositivo();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo subir la foto.", "Error", "alerta");
 }
}

async function quitarFotoUsuario(id) {
 const confirmar =
 await confirmarPOS(
 "Quitar la foto de este usuario? Volvera a mostrar el circulo con sus iniciales.",
 "Quitar foto"
 );

 if (!confirmar) return;

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${Number(id)}/foto`, { method: "DELETE" });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo quitar la foto");
 }

 await sincronizarEmpleadosDispositivo();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo quitar la foto.", "Error", "alerta");
 }
}

async function eliminarUsuarioSistema(id) {
 const confirmar =
 await confirmarPOS(
 "Eliminar este usuario? Esta accion no afecta ventas ni inventario.",
 "Eliminar usuario",
 "peligro"
 );

 if (!confirmar) return;

 try {
 const respuesta =
 await cuentaFetchAutenticado(`/cuenta/empleados/${Number(id)}`, { method: "DELETE" });

 if (!respuesta.ok) {
 throw new Error(respuesta.error || "No se pudo eliminar el usuario");
 }

 await sincronizarEmpleadosDispositivo();
 renderSelectorUsuario();
 renderPanelUsuariosDashboard();
 } catch (error) {
 await alertaPOS(error.message || "No se pudo eliminar el usuario.", "Error", "alerta");
 }
}

function inicializarLoginUsuarios() {
 asegurarUsuariosSistema();
 aplicarConfiguracionNegocio(
 configuracionNegocio()
 );

 const usuarioGuardado =
 localStorage.getItem("usuarioActualSistema") || "admin";

 const usuario =
 document.getElementById("usuario");

 if (usuario && !usuario.value) {
 const encontrado =
 usuariosSistema().find(item => item.id === usuarioGuardado);

 usuario.value = encontrado?.nombre || "";
 }

 ["usuario", "password"].forEach(id => {
 const campo =
 document.getElementById(id);

 if (!campo) return;

 campo.addEventListener("keydown", event => {
 if (event.key === "Enter") {
 iniciarSesion();
 }
 });
 });

 document.getElementById("password")?.focus();
}

// Equipos vinculados antes de que el escritorio guardara su propio token (ej. Ferreteria Olimpico) tenian el token solo en
// localStorage: la parte de escritorio mandaba su reporte de version y su sincronizacion sin credencial y el servidor contestaba
// "Este equipo no esta vinculado a ningun negocio". Se le pasa UNA vez; si ya lo tiene no se toca nada.
async function respaldarVinculoEnEscritorio() {
 try {
  const escritorio = window.nexoDesktop;
  const token = dispositivoTokenActual();

  if (!token || !escritorio || typeof escritorio.getConfig !== "function" || typeof escritorio.saveDeviceLink !== "function") return;

  const configuracion = await escritorio.getConfig();
  if (configuracion && configuracion.dispositivoToken) return;

  await escritorio.saveDeviceLink({ dispositivoToken: token, negocioSlug: configuracionNegocio()?.negocioSlug || "" });
 } catch (error) {
  // se vuelve a intentar en el proximo arranque
 }
}

window.addEventListener("load", () => setTimeout(respaldarVinculoEnEscritorio, 4000));
