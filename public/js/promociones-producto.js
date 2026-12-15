/* Promociones por producto ("lleva N, paga M").
   - Formulario de producto: lleva / paga y fechas opcionales (PUT /productos/:id/promocion).
   - Carrito: por cada grupo completo de "lleva" piezas, se regalan (lleva - paga) piezas. Se agrega un renglon de descuento
     ("Promo ...", precio negativo, id sintetico negativo como los articulos rapidos: nunca toca inventario) debajo del producto,
     asi el total, el ticket y los reportes suman bien sin tocar el resto del cobro. Si el cajero quita ese renglon, la promo
     se omite para ese producto en esta venta. */

(function () {
 let original = "";

 const hoy = () => new Date().toLocaleDateString("en-CA");

 function vigente(promocion) {
  if (!promocion || !(Number(promocion.lleva) >= 2) || !(Number(promocion.paga) >= 1)) return false;
  const dia = hoy();
  if (promocion.desde && dia < promocion.desde) return false;
  if (promocion.hasta && dia > promocion.hasta) return false;
  return true;
 }

 function leerFormulario() {
  const lleva = Number(document.getElementById("pmLleva")?.value);
  const paga = Number(document.getElementById("pmPaga")?.value);
  if (!(lleva > 0) && !(paga > 0)) return null;

  const promocion = { lleva, paga };
  const desde = document.getElementById("pmDesde")?.value;
  const hasta = document.getElementById("pmHasta")?.value;
  if (desde) promocion.desde = desde;
  if (hasta) promocion.hasta = hasta;
  return promocion;
 }

 window.promocionPonerProducto = function (producto) {
  const p = producto?.promocion || null;
  const poner = (id, valor) => { const el = document.getElementById(id); if (el) el.value = valor ?? ""; };

  poner("pmLleva", p?.lleva);
  poner("pmPaga", p?.paga);
  poner("pmDesde", p?.desde);
  poner("pmHasta", p?.hasta);
  original = JSON.stringify(p || null);
 };

 window.guardarPromocionProductoPOS = async function (productoId) {
  const id = Number(productoId);
  if (!document.getElementById("pmLleva") || !(id > 0)) return;

  const promocion = leerFormulario();
  if (JSON.stringify(promocion) === original) return;

  try {
   const respuesta = await fetch(`/productos/${id}/promocion`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ promocion })
   });
   const datos = await respuesta.json().catch(() => ({}));

   if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo guardar.");
   original = JSON.stringify(datos.promocion || null);
  } catch (error) {
   if (typeof alertaPOS === "function") await alertaPOS(`El producto se guardó, pero no la promoción: ${error.message}`, "Promoción", "alerta");
  }
 };

 // Lo llama actualizarCarrito(), despues del precio por cantidad: vuelve a armar los renglones de promocion.
 window.aplicarPromocionesPOS = function () {
  if (typeof carrito === "undefined" || !Array.isArray(carrito)) return;

  const conLineaAntes = new Set(carrito.filter(i => i?.promocionAuto).map(i => Number(i.promoDe)));

  for (let i = carrito.length - 1; i >= 0; i--) {
   if (carrito[i]?.promocionAuto) carrito.splice(i, 1);
  }

  for (let i = 0; i < carrito.length; i++) {
   const item = carrito[i];
   if (!item || item.promocionAuto || !item.promocion) continue;

   // Tenia su renglon de promo y ya no esta: el cajero lo quito a proposito.
   if (item.promoLineaPuesta && !conLineaAntes.has(Number(item.id))) item.promoOmitida = true;
   item.promoLineaPuesta = false;

   if (item.promoOmitida || item.modoVenta === "pieza" || !vigente(item.promocion)) continue;

   const lleva = Number(item.promocion.lleva);
   const paga = Number(item.promocion.paga);
   const gratis = Math.floor(Number(item.cantidad || 0) / lleva) * (lleva - paga);
   const monto = Math.round(gratis * Number(item.precio || 0) * 100) / 100;
   if (!(monto > 0)) continue;

   carrito.splice(i + 1, 0, {
    id: -(900000000 + Number(item.id)),
    promocionAuto: true,
    promoDe: Number(item.id),
    nombre: `Promo lleva ${lleva}, paga ${paga}: ${item.nombre}`,
    precio: -monto,
    cantidad: 1,
    codigo: "Promocion",
    codigoInterno: "Promocion",
    unidadVenta: "pieza",
    modoVenta: "bolsa",
    proveedor: "",
    marca: "",
    categoria: "Promocion",
    stockDisponible: null,
    tipoProducto: "",
    basculaDigital: "no",
    precioPublico: -monto,
    precioMayoreo: 0,
    precioDistribuidor: 0,
    costo: 0,
    costoConocido: false,
    imagenUrl: null,
    articuloRapido: true
   });
   item.promoLineaPuesta = true;
   i++;
  }
 };
})();
