/* Proveedor mas barato (guia, solo lectura).
   - Formulario de producto: "Costos por proveedor" con el ultimo costo recibido de cada uno (el mas barato resaltado).
   - Pedido a proveedor: debajo de cada partida avisa si otro proveedor te ha costado menos.
   Los datos salen de las recepciones de mercancia de los ultimos 12 meses (GET /productos/:id/precios-proveedor y POST /precios-proveedor/lote). */

(function () {
 const cache = new Map(); // productoId -> [{ proveedor, costo, fecha, veces }]
 const dinero2 = n => (typeof dinero === "function" ? dinero(n) : `$${Number(n || 0).toFixed(2)}`);
 const esc = t => (typeof escaparPOS === "function" ? escaparPOS(t) : String(t ?? ""));
 const mismo = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

 function hace(fecha) {
  const dias = Math.max(0, Math.round((Date.now() - new Date(fecha).getTime()) / 86400000));
  if (dias < 1) return "hoy";
  if (dias < 14) return `hace ${dias} d`;
  if (dias < 60) return `hace ${Math.round(dias / 7)} sem`;
  return `hace ${Math.round(dias / 30)} meses`;
 }

 // Trae los que faltan. Devuelve true si llego informacion nueva (para volver a pintar).
 window.preciosProveedorCargar = async function (productoIds) {
  const faltan = [...new Set((productoIds || []).map(Number).filter(id => id > 0 && !cache.has(id)))];
  if (!faltan.length) return false;

  try {
   const respuesta = await fetch("/precios-proveedor/lote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productoIds: faltan })
   });
   const datos = await respuesta.json().catch(() => ({}));
   if (!respuesta.ok || !datos.ok) return false;

   faltan.forEach(id => cache.set(id, Array.isArray(datos.precios?.[id]) ? datos.precios[id] : []));
   return true;
  } catch (error) {
   return false; // sin internet: simplemente no hay aviso
  }
 };

 // Texto corto para la partida de un pedido ("" si no hay nada que avisar).
 window.preciosProveedorAviso = function (productoId, proveedorActual, costoActual) {
  const lista = cache.get(Number(productoId));
  if (!lista || !lista.length) return "";

  const masBarato = lista[0];
  const delActual = lista.find(l => mismo(l.proveedor, proveedorActual));
  const referencia = Number(costoActual) > 0 ? Number(costoActual) : (delActual ? delActual.costo : 0);

  if (mismo(masBarato.proveedor, proveedorActual)) return "";
  if (referencia > 0 && masBarato.costo >= referencia) return "";

  const ahorro = referencia > 0 ? ` (${Math.round((1 - masBarato.costo / referencia) * 100)}% menos)` : "";
  return `<small class="proveedor-barato">Más barato: ${esc(masBarato.proveedor)} ${dinero2(masBarato.costo)}, ${hace(masBarato.fecha)}${ahorro}</small>`;
 };

 // ---------- Formulario de producto ----------
 window.preciosProveedorPonerProducto = async function (producto) {
  const caja = document.getElementById("preciosProveedorCampo");
  if (!caja) return;

  const id = Number(producto?.id);
  caja.hidden = true;
  caja.innerHTML = "";
  if (!(id > 0)) return;

  try {
   const respuesta = await fetch(`/productos/${id}/precios-proveedor`);
   const datos = await respuesta.json().catch(() => ({}));
   const lista = respuesta.ok && datos.ok ? datos.precios : [];
   if (!lista.length) return;

   caja.innerHTML = `<span>Costos por proveedor</span><small>Lo último que pagaste a cada uno según tus recepciones (12 meses).</small>${
    lista.map((l, i) => `<div class="proveedor-costo-fila${i === 0 && lista.length > 1 ? " mas-barato" : ""}"><em>${esc(l.proveedor)}</em><b>${dinero2(l.costo)}</b><small>${hace(l.fecha)}${i === 0 && lista.length > 1 ? " · más barato" : ""}</small></div>`).join("")
   }`;
   caja.hidden = false;
  } catch (error) { /* sin internet: el bloque simplemente no aparece */ }
 };
})();
