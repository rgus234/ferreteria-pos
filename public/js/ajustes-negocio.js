/* La configuracion del negocio vive en el servidor: lo que se guarda en una computadora (o en la web) se ve en las demas.
   En cada computadora se queda SOLO lo que depende del aparato: impresora, ancho del papel, copias, corte, cajon y lector. */
(function () {
 // Valor de fabrica de cada ajuste: sirve para no subir al servidor lo que nadie cambio.
 const FABRICA = {
  nombre: "", slogan: "", telefono: "", direccion: "", transferTitular: "", transferBanco: "", transferCuenta: "",
  moneda: "MXN", sucursal: "", duracionSesionHoras: 12, ticketAlineacion: "center", ticketNombre: "", ticketSubtitulo: "",
  mensajeTicket: "Gracias por su compra", notaTicket: "", sitioWebNegocio: "", facebookNegocio: "", instagramNegocio: "", whatsappNegocio: "",
  mostrarLogoTicket: true, mostrarNombreTicket: true, mostrarDireccionTicket: true, mostrarTelefonoTicket: true, mostrarCajeroTicket: true,
  mostrarBarcodeTicket: false, mostrarQrTicket: true, mostrarSitioWebTicket: true, mostrarRedesTicket: false, mostrarIvaTicket: false
 };
 const ENTRADA = "nexoRelojEntrada"; // reloj, color y fondo de la pantalla de entrada
 const PENDIENTE = "nexoAjustesSinSubir"; // lo guardado sin internet: se sube antes de volver a bajar

 const llaveConfig = () => typeof CONFIG_NEGOCIO_KEY !== "undefined" ? CONFIG_NEGOCIO_KEY : "configuracionNegocioPOS";
 const leer = llave => { try { return JSON.parse(localStorage.getItem(llave) || "null"); } catch (error) { return null; } };
 const poner = (llave, valor) => { try { valor === null ? localStorage.removeItem(llave) : localStorage.setItem(llave, JSON.stringify(valor)); } catch (error) { /* sin almacenamiento */ } };

 function compartidos(config) {
  const salida = {};
  Object.keys(FABRICA).forEach(clave => { if (config?.[clave] !== undefined && config[clave] !== null) salida[clave] = config[clave]; });
  const entrada = leer(ENTRADA);
  if (entrada) salida.entrada = entrada;
  return salida;
 }

 async function subir(ajustes, soloFaltantes) {
  const r = await fetch("/negocio-actual/ajustes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ajustes, soloFaltantes }) });
  if (!r.ok) throw new Error("No se pudo guardar en el servidor");
  return r.json();
 }

 // Al tocar Guardar: lo de esta pantalla manda para todas las computadoras.
 async function guardar() {
  const config = leer(llaveConfig());
  if (!config?.negocioSlug) return false;
  poner(PENDIENTE, config.negocioSlug);
  try {
   await subir(compartidos(config), false);
   poner(PENDIENTE, null);
   return true;
  } catch (error) { return false; }
 }

 let ocupado = false;

 async function sincronizar() {
  const antes = leer(llaveConfig());
  if (ocupado || !antes?.negocioSlug) return;
  ocupado = true;
  try {
   if (leer(PENDIENTE) === antes.negocioSlug && !(await guardar())) return;

   const r = await fetch("/negocio-actual/ajustes");
   if (!r.ok) return;
   const datos = await r.json();
   if (!datos.ok || datos.slug !== antes.negocioSlug) return;
   let ajustes = datos.ajustes || {};

   // Lo que esta computadora ya tenia cambiado y el servidor todavia no conoce, se sube (no pisa lo que ya este).
   const faltan = {};
   Object.entries(compartidos(antes)).forEach(([clave, valor]) => { if (ajustes[clave] === undefined && valor !== FABRICA[clave] && valor !== "") faltan[clave] = valor; });
   if (Object.keys(faltan).length) ajustes = (await subir(faltan, true)).ajustes || ajustes;

   const config = leer(llaveConfig()); // pudo cambiar mientras se consultaba
   if (config?.negocioSlug !== datos.slug || leer(PENDIENTE)) return;

   const nueva = { ...config };
   Object.keys(FABRICA).forEach(clave => { if (ajustes[clave] !== undefined) nueva[clave] = ajustes[clave]; });
   if (datos.color) nueva.color = datos.color;
   if (datos.logo) nueva.logo = datos.logo;

   if (ajustes.entrada && JSON.stringify(ajustes.entrada) !== JSON.stringify(leer(ENTRADA))) {
    poner(ENTRADA, ajustes.entrada);
    window.nexoEntrada?.recargar();
   }

   if (JSON.stringify(nueva) === JSON.stringify(config)) return;
   poner(llaveConfig(), nueva);
   if (typeof aplicarConfiguracionNegocio === "function") aplicarConfiguracionNegocio(nueva);
  } catch (error) { /* sin internet: se queda con lo que tenia */ } finally { ocupado = false; }
 }

 window.nexoAjustes = { guardar, sincronizar };

 // Se baja al abrir, al volver a la ventana y cada 5 minutos.
 setTimeout(sincronizar, 2500);
 setTimeout(sincronizar, 12000);
 setInterval(sincronizar, 5 * 60 * 1000);
 window.addEventListener("focus", sincronizar);
 window.addEventListener("online", sincronizar);
})();
