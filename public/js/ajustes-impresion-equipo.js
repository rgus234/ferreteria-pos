/* Ajustes de impresion de ESTA computadora (ancho del ticket, impresora, copias, corte, impresion silenciosa).
   Antes vivian solo dentro de la configuracion general y solo se guardaban al tocar "Guardar cambios": si alguien cambiaba el ancho a 58 mm y no guardaba,
   o la configuracion se reconstruia, el ticket volvia a salir a 80 mm. Ahora:
   - el ancho se guarda en cuanto se cambia (sin esperar el boton),
   - y hay una copia aparte que ningun cierre de sesion, reinicio ni reconstruccion de la configuracion toca. */
(function () {
 const CLAVE_COPIA = "ajustesImpresionEquipoNexo";
 const CAMPOS = ["ticketAncho", "impresoraNombre", "ticketCopias", "cortarPapelTicket", "impresionSilenciosa", "impresionDirecta"];

 function leerCopia() {
  try {
   const copia = JSON.parse(localStorage.getItem(CLAVE_COPIA) || "null");
   return copia && typeof copia === "object" ? copia : {};
  } catch (error) {
   return {};
  }
 }

 // Anota en la copia lo que hay en esta configuracion (solo los campos que de verdad traiga).
 window.respaldarAjustesImpresionEquipo = function (config) {
  if (!config || typeof config !== "object") return;

  const copia = leerCopia();
  CAMPOS.forEach(campo => { if (config[campo] !== undefined && config[campo] !== null) copia[campo] = config[campo]; });

  try { localStorage.setItem(CLAVE_COPIA, JSON.stringify(copia)); } catch (error) { /* sin espacio: no pasa nada, queda la configuracion normal */ }
 };

 // Devuelve la configuracion con los ajustes de esta computadora puestos encima (la copia manda: es lo que se eligio en ESTE equipo).
 window.aplicarAjustesImpresionEquipo = function (config) {
  const copia = leerCopia();
  const salida = { ...(config || {}) };
  CAMPOS.forEach(campo => { if (copia[campo] !== undefined) salida[campo] = copia[campo]; });
  return salida;
 };

 // Al cambiar el ancho: se guarda al momento en la configuracion y en la copia, y se refresca la vista previa.
 // Primera vez: lo que esta computadora ya tenia elegido se anota en la copia.
 try { if (!localStorage.getItem(CLAVE_COPIA) && typeof configuracionNegocio === "function") window.respaldarAjustesImpresionEquipo(configuracionNegocio()); } catch (error) { /* sin configuracion todavia */ }

 // Ferreteria Olimpico pidio codigo de barras y QR en el ticket (26-dic-2026). La casilla vive en cada computadora, asi que
 // se prende UNA vez al abrir; si despues la apagan en Configuracion, se queda apagada.
 try {
  const config = typeof configuracionNegocio === "function" ? configuracionNegocio() : null;
  const HECHO = "ticketDosCodigosOlimpico";
  if (config && config.negocioSlug === "ferreteria-olimpico" && !localStorage.getItem(HECHO)) {
   localStorage.setItem(typeof CONFIG_NEGOCIO_KEY !== "undefined" ? CONFIG_NEGOCIO_KEY : "configuracionNegocioPOS", JSON.stringify({ ...config, mostrarBarcodeTicket: true, mostrarQrTicket: true }));
   localStorage.setItem(HECHO, "1");
  }
 } catch (error) { /* sin almacenamiento */ }

 window.cambiarAnchoTicketPOS = function (valor) {
  const ancho = String(valor) === "58" ? "58" : "80";
  const actual = (typeof configuracionNegocio === "function" ? configuracionNegocio() : null) || {};
  const nueva = { ...actual, ticketAncho: ancho };

  try { localStorage.setItem(typeof CONFIG_NEGOCIO_KEY !== "undefined" ? CONFIG_NEGOCIO_KEY : "configuracionNegocioPOS", JSON.stringify(nueva)); } catch (error) { /* ver arriba */ }
  window.respaldarAjustesImpresionEquipo(nueva);
  if (typeof renderVistaPreviaTicket === "function") renderVistaPreviaTicket();
 };
})();
