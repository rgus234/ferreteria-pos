/* Precio por cantidad (mayoreo automatico).
   - Formulario de producto: hasta 3 renglones "desde N piezas, a $X" (se guardan con PUT /productos/:id/precios-cantidad).
   - Carrito: al llegar a la cantidad, el renglon baja solo al precio del escalon. Si el nivel de precio del cliente (por ejemplo
     distribuidor) ya es mas barato, se respeta el mas barato. Un precio cambiado a mano o un producto vendido suelto no se tocan. */

(function () {
 const RENGLONES = 3;
 let original = "[]";

 function leerFormulario() {
  const lista = [];

  for (let i = 1; i <= RENGLONES; i++) {
   const desde = Number(document.getElementById(`pcDesde${i}`)?.value);
   const precio = Number(document.getElementById(`pcPrecio${i}`)?.value);
   if (desde > 0 || precio > 0) lista.push({ desde, precio });
  }

  return lista;
 }

 // Llena el formulario con los escalones del producto (producto = null para uno nuevo).
 window.preciosCantidadPonerProducto = function (producto) {
  const lista = Array.isArray(producto?.precios_por_cantidad) ? producto.precios_por_cantidad : [];

  for (let i = 1; i <= RENGLONES; i++) {
   const e = lista[i - 1];
   const d = document.getElementById(`pcDesde${i}`);
   const p = document.getElementById(`pcPrecio${i}`);
   if (d) d.value = e ? e.desde : "";
   if (p) p.value = e ? e.precio : "";
  }

  original = JSON.stringify(lista.map(e => ({ desde: Number(e.desde), precio: Number(e.precio) })));
 };

 window.guardarPreciosCantidadProductoPOS = async function (productoId) {
  const id = Number(productoId);
  if (!document.getElementById("pcDesde1") || !(id > 0)) return;

  const lista = leerFormulario();
  if (JSON.stringify(lista) === original) return;

  try {
   const respuesta = await fetch(`/productos/${id}/precios-cantidad`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ escalones: lista })
   });
   const datos = await respuesta.json().catch(() => ({}));

   if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo guardar.");
   original = JSON.stringify(datos.escalones);
  } catch (error) {
   if (typeof alertaPOS === "function") await alertaPOS(`El producto se guardó, pero no el precio por cantidad: ${error.message}`, "Precio por cantidad", "alerta");
  }
 };

 // Lo llama actualizarCarrito(): deja cada renglon con el precio que le toca segun su cantidad.
 window.aplicarPreciosPorCantidadPOS = function () {
  if (typeof carrito === "undefined" || !Array.isArray(carrito)) return;

  for (const item of carrito) {
   const escalones = Array.isArray(item?.escalones) ? item.escalones : [];
   if (!escalones.length || item.modoVenta === "pieza" || item.envaseDevuelto) continue;

   const cantidad = Number(item.cantidad || 0);
   let elegido = null;

   for (const e of escalones) {
    if (cantidad + 1e-9 >= Number(e.desde) && (!elegido || Number(e.desde) > Number(elegido.desde))) elegido = e;
   }

   if (elegido) {
    if (item.precioAntesEscalon === undefined) item.precioAntesEscalon = Number(item.precio);
    item.precio = Math.min(item.precioAntesEscalon, Number(elegido.precio));
    item.enEscalon = Number(elegido.desde);
   } else if (item.precioAntesEscalon !== undefined) {
    item.precio = item.precioAntesEscalon;
    delete item.precioAntesEscalon;
    delete item.enEscalon;
   }
  }
 };
})();
