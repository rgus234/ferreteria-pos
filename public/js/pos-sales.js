// Contador para el id sintetico de los "articulos rapidos" (ver agregarArticuloRapido) --
// siempre negativo para no colisionar nunca con un id real de producto (serial positivo).
let contadorArticuloRapido = 0;

// Si el panel de descuento esta abierto -- renderResumenCobroPOS() rehace
// todo el innerHTML del resumen en cada cambio (select o cada digito del
// monto), asi que la clase "abierto" del DOM se perdia con cada rerender
// y el panel parecia "cerrarse solo" al elegir tipo o al escribir. Ahora
// el estado vive aqui, no en el DOM, y se vuelve a aplicar en cada render.
let resumenDescuentoAbierto = false;

// Misma razon que resumenDescuentoAbierto arriba -- el checkbox
// "Requiere factura" vive fuera del DOM para sobrevivir el rerender de
// renderResumenCobroPOS(). Se resetea al limpiar el carrito (venta
// nueva = intencion nueva, nunca se arrastra de una venta a otra).
let carritoRequiereFactura = false;

// Misma llave de idempotencia mientras dure ESTE intento de cobro -- si
// la red se cae justo cuando el servidor ya guardo la venta y el
// cajero reintenta, la segunda peticion manda la misma llave y el
// servidor regresa la venta original en vez de registrarla dos veces.
// Se limpia al cobrar con exito o al vaciar el carrito; una venta
// nueva (carrito distinto) siempre saca una llave nueva.
let idempotencyKeyVentaActual = null;
let idempotencyKeyCreditoActual = null;

// Codigo publico del ticket digital (ver crearCodigoPublicoTicketPOS en
// offline-sync.js) -- misma vida que la llave de idempotencia de
// arriba: se genera una vez por intento de cobro, se reusa si el mismo
// intento se reintenta, y se limpia al cobrar con exito o al vaciar el
// carrito.
let codigoPublicoVentaActual = null;
let codigoPublicoCreditoActual = null;

// Mismo umbral que server.js (UMBRAL_DESCUENTO_REQUIERE_PIN) -- se
// repite aqui solo para no mandar la peticion y esperar el rechazo en
// el caso comun; la seguridad real la da el servidor, esto es nomas
// para no hacerle dar una vuelta de mas al cajero.
const UMBRAL_DESCUENTO_REQUIERE_PIN_POS = 0.20;

function descuentoRequierePinAdminPOS(resumen) {
 if (!resumen.subtotal || resumen.subtotal <= 0) return false;
 return porcentajeDescuentoPOS(resumen) >= UMBRAL_DESCUENTO_REQUIERE_PIN_POS;
}

// Pide el PIN de un administrador antes de cobrar un descuento grande.
// null si el cajero cancela (la venta completa se cancela con el, no
// se manda a medias) -- la validacion real de que sea un PIN de
// administrador de verdad la hace el servidor (validarPinAdministrador).
async function pedirPinAdministradorParaDescuentoPOS(porcentaje) {
 const datos =
 await abrirFormularioCredito({
 titulo: "Autorizacion requerida",
 subtitulo: `Este descuento (${porcentaje}%) necesita el PIN de un administrador.`,
 campos: [{
 nombre: "adminPin",
 etiqueta: "PIN de administrador",
 tipo: "password",
 requerido: true
 }]
 });

 return datos ? datos.adminPin : null;
}

// limite_credito = 0 en el cliente significa "sin limite configurado"
// -- mismo criterio que el servidor. saldo/limite_credito ya vienen en
// la lista de /creditos/clientes que carga el selector, asi que se
// puede avisar antes de mandar la peticion (el servidor vuelve a
// calcular el saldo real dentro de la transaccion, esto es solo para
// no hacer un viaje de mas en el caso comun).
function limiteCreditoSeExcederiaPOS(cliente, montoCargo) {
 const limite = Number(cliente?.limite_credito || 0);
 if (limite <= 0) return false;
 return (Number(cliente?.saldo || 0) + montoCargo) > limite;
}

async function pedirPinAdministradorParaLimiteCreditoPOS(cliente, montoCargo) {
 const nuevoSaldo = Number(cliente?.saldo || 0) + montoCargo;

 const datos =
 await abrirFormularioCredito({
 titulo: "Autorizacion requerida",
 subtitulo: `Este cargo deja a ${cliente?.nombre || "el cliente"} en $${nuevoSaldo.toFixed(2)}, por encima de su limite de $${Number(cliente?.limite_credito || 0).toFixed(2)}. Necesita el PIN de un administrador.`,
 campos: [{
 nombre: "adminPin",
 etiqueta: "PIN de administrador",
 tipo: "password",
 requerido: true
 }]
 });

 return datos ? datos.adminPin : null;
}

const DIAS_SEMANA_HORARIO_POS_VENTA = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

// Mismo criterio que el servidor (exigirTurnoDentroDeHorario): si el
// horario de hoy del empleado ya vencio, regresa la hora de fin --
// null si no tiene horario configurado hoy o todavia no vence.
function turnoVencidoHoyPOS(usuario) {
 const horario = usuario?.horarioLaboral;
 if (!horario) return null;

 const deHoy = horario[DIAS_SEMANA_HORARIO_POS_VENTA[new Date().getDay()]];
 if (!deHoy?.fin) return null;

 const ahora = new Date();
 const horaActual = `${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`;

 return horaActual >= deHoy.fin ? deHoy.fin : null;
}

async function pedirPinAdministradorParaTurnoVencidoPOS(horaFin) {
 const datos =
 await abrirFormularioCredito({
 titulo: "Autorizacion requerida",
 subtitulo: `Tu turno termino a las ${horaFin} y la caja sigue abierta. Cierra tu caja, o pide el PIN de un administrador para seguir vendiendo.`,
 campos: [{
 nombre: "adminPin",
 etiqueta: "PIN de administrador",
 tipo: "password",
 requerido: true
 }]
 });

 return datos ? datos.adminPin : null;
}

async function procesarCodigoBarrasPos(codigoManual) {
 const input =
 document.getElementById("busqueda");

 if (!input) return;

 const codigo =
 normalizarCodigo(codigoManual || input.value);

 if (!codigo) {
 document
 .getElementById("dinero")
 ?.focus();
 return;
 }

 const ahora =
 Date.now();

 if (
 window.__ultimoCodigoBarrasPOS === codigo &&
 ahora - (window.__ultimoCodigoBarrasTiempoPOS || 0) < 700
 ) {
 input.value = "";
 return;
 }

 window.__ultimoCodigoBarrasPOS = codigo;
 window.__ultimoCodigoBarrasTiempoPOS = ahora;

 const coincidencias =
 buscarProductosLocalesPorCodigo(codigo);

 // Dos productos con el mismo codigo: no se cobra a ciegas. Antes se
 // agregaba el primero de la lista y el cajero no tenia forma de saber
 // que habia otro -- con precios que pueden ir de $15 a $79, eso es un
 // cobro equivocado silencioso. Se deja el codigo en la busqueda para
 // que los vea a los dos y elija.
 if (coincidencias.length > 1) {
 input.value = codigo;
 if (typeof buscarProductos === "function") buscarProductos();

 await dialogoPOS({
  tipo: "alerta",
  titulo: "Ese codigo esta en varios productos",
  mensaje:
  `${coincidencias.length} productos de tu inventario tienen el codigo ${codigo}. ` +
  "Estan abajo en la busqueda: elige cual estas vendiendo."
 });

 return;
 }

 const producto = coincidencias[0] || null;

 if (!producto) {
 const productoCatalogo =
 await productoDesdeCatalogo(codigo);

 // Abarrotes: hay un cliente esperando. Ventanita con foto y precio sugerido; se guarda y se cobra de una vez.
 if (typeof abrirAltaEnCaja === "function" && typeof perfilEsSimple === "function" && perfilEsSimple() && /^\d{6,}$/.test(codigo)) {
   input.value = "";
   await abrirAltaEnCaja(codigo, productoCatalogo);
   return;
 }

 if (productoCatalogo) {
 llenarFormularioConProductoCatalogo(
 productoCatalogo,
 codigo
 );

 alert(
 "Producto encontrado en catalogo. Revisa stock y guarda para venderlo."
 );

 input.value = "";
 return;
 }

 // Si lo escrito es un nombre (trae letras) y no un codigo: un solo producto que coincida se agrega directo (con su modal de peso si
 // va por kilo); si hay varios se deja la lista abierta para que elija. Un codigo de barras (solo numeros) sigue igual.
 const textoEscrito = String(codigoManual || input.value || "").trim();

 if (/[a-zA-ZÀ-ſ]/.test(textoEscrito) && typeof todosProductos !== "undefined") {
  const sinAcentos = valor => String(valor || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const palabras = sinAcentos(textoEscrito).split(/\s+/).filter(Boolean);
  const hallados = todosProductos.filter(p => Number(p.id) > 0 && palabras.every(w => sinAcentos(p.nombre).includes(w)));

  if (hallados.length === 1 && typeof agregarDesdeFlyoutPOS === "function") {
   await agregarDesdeFlyoutPOS(hallados[0].id);
   return;
  }

  if (hallados.length > 1) {
   if (typeof buscarProductos === "function") buscarProductos();
   if (typeof mostrarToastPOS === "function") mostrarToastPOS("Hay varios productos con ese nombre: elige uno de la lista.");
   return;
  }
 }

 if (/^\d{6,}$/.test(codigo) && !(typeof perfilEsSimple === "function" && perfilEsSimple()) && typeof abrirFormularioAgregarProductoNuevo === "function") {
  input.value = "";
  const agregar = await dialogoPOS({ tipo: "alerta", titulo: "Ese código es nuevo", mensaje: `${codigo} todavía no está en tu tienda. Tu venta no se pierde.`, mostrarCancelar: true, textoAceptar: "Agregarlo", textoCancelar: "Seguir vendiendo" });
  if (!agregar) return;
  mostrarInventario();
  abrirFormularioAgregarProductoNuevo();
  if (window.aggCodigoNuevo) await window.aggCodigoNuevo(codigo);
  else document.getElementById("nuevoCodigo").value = codigo;
  return;
 }

 alert(
 "Producto no encontrado en inventario ni catalogo"
 );

 return;
 }

 if (producto.permite_venta_pieza) {
 const eleccion =
 await pedirModoVentaPOS(producto);

 if (!eleccion) {
 input.value = "";
 return;
 }

 agregar(
 producto.id,
 producto.nombre,
 precioVentaProducto(producto),
 producto,
 { modoVenta: eleccion.modo, cantidadInicial: eleccion.cantidad }
 );
 } else if (esUnidadDecimal(unidadProducto(producto))) {
 const cantidad =
 await pedirPesoPOS(producto);

 if (!cantidad) {
 input.value = "";
 return;
 }

 agregar(
 producto.id,
 producto.nombre,
 precioVentaProducto(producto),
 producto,
 { cantidadInicial: cantidad }
 );
 } else {
 agregar(
 producto.id,
 producto.nombre,
 precioVentaProducto(producto),
 producto
 );
 }

 input.value = "";
 buscarProductos();

 setTimeout(() => {
 document
 .getElementById("busqueda")
 ?.focus();
 }, 50);
}

function iconoProducto(nombre) {
 const texto =
 String(nombre || "").toLowerCase();

 // Sin foto: en abarrotes y otros perfiles de tienda el icono de la caja de herramientas no tiene sentido.
 let icono = typeof perfilEsSimple === "function" && perfilEsSimple() ? "📦" : "🧰";

 if (texto.includes("martillo")) icono = "🔨";
 else if (texto.includes("tornillo") || texto.includes("clavo")) icono = "🔩";
 else if (texto.includes("pintura")) icono = "🎨";
 else if (texto.includes("taladro")) icono = "🛠";
 else if (texto.includes("disco")) icono = "⚙️";
 else if (texto.includes("cinta")) icono = "📏";
 else if (texto.includes("pinza") || texto.includes("llave")) icono = "🔧";
 else if (texto.includes("cable")) icono = "🔌";
 else if (texto.includes("foco") || texto.includes("bombilla") || texto.includes("lampara")) icono = "💡";
 else if (texto.includes("cemento")) icono = "🧱";
 else if (texto.includes("manguera") || texto.includes("flexible")) icono = "🚿";
 else if (texto.includes("cpvc") || texto.includes("codo") || texto.includes("tubo")) icono = "🚰";
 else if (texto.includes("sierra")) icono = "🪚";

 return `<span class="producto-mini-icon" aria-hidden="true">${icono}</span>`;
}

function miniaturaProducto(producto, claseImg = "", opciones = {}) {
 if (producto?.imagenUrl) {
 const nombreEscapado =
 escaparPOS(producto?.nombre || "");

 const claseAmpliable = opciones.ampliable ? " pos-thumb-ampliable" : "";
 const clickAmpliar = opciones.ampliable ? ` onclick="ampliarImagenProductoPOS(this)"` : "";

 // codigo/precio/marca via data-* (no en el onclick, para no repetir
 // el bug de comillas de Recepcion Inteligente) -- ampliarImagenProductoPOS
 // los usa para traer la galeria completa y para Proyectar, sin
 // depender de en que pantalla se llamo esta miniatura.
 const codigo = producto?.codigo || producto?.codigoInterno || "";
 const precio = producto?.precio_publico ?? producto?.precio;

 return `<img src="${producto.imagenUrl}" class="${claseImg}${claseAmpliable}" alt="" loading="lazy" data-fallback-nombre="${nombreEscapado}" data-codigo="${escaparPOS(codigo)}" data-precio="${precio ?? ""}" data-marca="${escaparPOS(producto?.marca || "")}" onerror="reemplazarImagenRotaPOS(this)"${clickAmpliar}>`;
 }

 return iconoProducto(producto?.nombre);
}

function reemplazarImagenRotaPOS(img) {
 img.outerHTML = iconoProducto(img.dataset.fallbackNombre || "");
}

function agregarProductoPorId(id, opciones = {}) {
 const producto =
 todosProductos.find(p => Number(p.id) === Number(id));

 if (!producto) {
 alertaPOS("No se encontro el producto para agregar al carrito.", "Producto no disponible", "alerta");
 return;
 }

 agregar(
 producto.id,
 producto.nombre,
 precioVentaProducto(producto),
 producto,
 opciones
 );
}

function agregar(
 id,
 nombre,
 precio,
 producto = {},
 opciones = {}
) {
 const modoVenta =
 opciones.modoVenta === "pieza" ? "pieza" : "bolsa";

 const unidad =
 modoVenta === "pieza" ? unidadSueltaDeProducto(producto) : unidadProducto(producto);

 const sueltaEsEntera =
 modoVenta === "pieza" && !esUnidadDecimal(unidad);

 const existente =
 carrito.find(item =>
 Number(item.id) === Number(id) &&
 (item.modoVenta || "bolsa") === modoVenta &&
 !item.envaseDevuelto
 );

 const cantidadCapturada =
 opciones.cantidadInicial != null && Number(opciones.cantidadInicial) > 0
 ? Number(opciones.cantidadInicial)
 : null;

 if (existente) {
 existente.cantidad =
 sueltaEsEntera
 ? Number(existente.cantidad || 0) + Math.max(1, cantidadCapturada || 1)
 : Number(existente.cantidad || 0) + (cantidadCapturada || pasoUnidad(unidad));
 } else {
 const precioPublico =
 Number(producto.precio_publico || producto.precio || precio || 0);

 const precioLinea =
 modoVenta === "pieza"
 ? Number(producto.precio_pieza || precio || 0)
 : Number(precio || 0);

 const cantidadInicial =
 sueltaEsEntera
 ? Math.max(1, cantidadCapturada || 1)
 : (cantidadCapturada || pasoUnidad(unidad));

 carrito.push({
 id,
 nombre: modoVenta === "pieza" ? `${nombre}${sufijoNombreVentaSuelta(unidad)}` : nombre,
 precio: precioLinea,
 cantidad: cantidadInicial,
 codigo: producto.codigo || "",
 codigoInterno: typeof codigoInternoDeProducto === "function" ? codigoInternoDeProducto(producto) : (producto.codigo || ""),
 unidadVenta: unidad,
 modoVenta,
 proveedor: producto.proveedor || "",
 marca: producto.marca || "",
 categoria: producto.categoria || "",
 stockDisponible: modoVenta === "pieza"
 ? Number(producto.piezas_sueltas_stock || 0)
 : (producto.stock !== undefined && producto.stock !== null ? Number(producto.stock) : null),
 tipoProducto: producto.tipo_producto || producto.tipoProducto || "",
 basculaDigital: producto.bascula_digital || producto.basculaDigital || "no",
 precioPublico,
 precioMayoreo: Number(producto.precio_mayoreo || 0),
 precioMayor: Number(producto.precio_mayor || 0),
 precioDistribuidor: Number(producto.precio_distribuidor || 0),
 // Los tres precios de lo que se vende SUELTO, mas su precio de
 // referencia por si algun nivel viene vacio.
 precioPiezaBase: Number(producto.precio_pieza || 0),
 precioPiezaPublico: Number(producto.precio_pieza_publico || 0),
 precioPiezaMayoreo: Number(producto.precio_pieza_mayoreo || 0),
 precioPiezaDistribuidor: Number(producto.precio_pieza_distribuidor || 0),
 // Precio por cantidad (precios-cantidad.js): vacio si el producto no lo tiene o se vende suelto.
 escalones: modoVenta !== "pieza" && Array.isArray(producto.precios_por_cantidad) ? producto.precios_por_cantidad : [],
 // Promocion "lleva N, paga M" (promociones-producto.js).
 promocion: modoVenta !== "pieza" && producto.promocion ? producto.promocion : null,
 // Costo real (Fase "Finanzas avanzadas real", ver plan) -- vive por
 // BOLSA en el producto. Si esta linea se vende suelta (modoVenta
 // "pieza"), hay que dividir entre las piezas que trae la bolsa antes
 // de guardarlo: guardar el costo de bolsa completa en una venta de 1
 // pieza suelta daria un margen absurdamente negativo. costoConocido
 // distingue "no se sabe el costo" de "cuesta $0 de verdad" -- nunca
 // se trata un producto sin costo capturado como si fuera gratis.
 costo: producto.costo != null && Number(producto.costo) > 0
 ? (modoVenta === "pieza" && Number(producto.piezas_por_bolsa) > 0
 ? Number(producto.costo) / Number(producto.piezas_por_bolsa)
 : Number(producto.costo))
 : 0,
 costoConocido: producto.costo != null && Number(producto.costo) > 0,
 imagenUrl: producto.imagenUrl || null,
 // Envases retornables (envases-pos.js): 0 si el producto no lleva envase o la funcion esta apagada.
 envaseImporte: modoVenta === "bolsa" && typeof envaseImporteDe === "function" ? envaseImporteDe(id) : 0,
 envaseDevuelto: false
 });

 // La venta suelta TAMBIEN entra aqui.
 //
 // Antes se excluia (modoVenta !== "pieza"), asi que un kilo se cobraba
 // siempre al mismo precio aunque el cliente fuera distribuidor. Y se
 // entra tambien con nivel "publico": lo suelto tiene su propio precio
 // publico, que no tiene por que ser el de referencia.
 if (nivelPrecioActual) {
 aplicarNivelPrecioAItem(carrito[carrito.length - 1], nivelPrecioActual);
 }
 }

 actualizarCarrito();
}

// Agrega un item que no existe como producto real en el inventario (sin
// codigo, sin registro formal) -- id negativo unico para que el carrito lo
// trate como cualquier otro renglon (cantidad +/-, quitar) sin colisionar
// con productos reales. El servidor (descontarStockVentaProducto) ignora
// cualquier id que no matchee un producto real, asi que nunca descuenta
// inventario -- por diseno, no requiere logica especial en el backend.
function agregarArticuloRapido(nombre, precio, cantidad) {
 const idSintetico =
 -(++contadorArticuloRapido);

 carrito.push({
 id: idSintetico,
 nombre,
 precio: Number(precio || 0),
 cantidad: Number(cantidad || 1),
 codigo: "Sin codigo",
 codigoInterno: "Sin codigo",
 unidadVenta: "pieza",
 modoVenta: "bolsa",
 proveedor: "",
 marca: "",
 categoria: "Articulo rapido",
 stockDisponible: null,
 tipoProducto: "",
 basculaDigital: "no",
 precioPublico: Number(precio || 0),
 precioMayoreo: 0,
 precioDistribuidor: 0,
 // Sin producto real detras, nunca hay costo que conocer -- costoConocido
 // false para que el calculo de margen real lo excluya en vez de
 // tratarlo como si costara $0 de verdad.
 costo: 0,
 costoConocido: false,
 imagenUrl: null,
 articuloRapido: true
 });

 actualizarCarrito();
}

function eliminar(index) {

 carrito.splice(
 index,
 1
 );

 actualizarCarrito();
}

function quitarUnoCarrito(id, indiceLinea) {
 const index =
 Number.isInteger(indiceLinea) && carrito[indiceLinea] && Number(carrito[indiceLinea].id) === Number(id)
 ? indiceLinea
 : carrito.findIndex(
 producto => Number(producto.id) === Number(id)
 );

 if (index >= 0) {
 const producto =
 carrito[index];

 const nuevaCantidad =
 Number(producto.cantidad || 0) -
 pasoUnidad(producto.unidadVenta);

 if (nuevaCantidad > 0) {
 producto.cantidad =
 Number(nuevaCantidad.toFixed(3));
 } else {
 eliminar(index);
 return;
 }

 actualizarCarrito();
 }
}

async function limpiarCarrito() {

 if (carrito.length === 0) return;

 const confirmar =
 await confirmarPOS(
 "Vaciar todos los productos del carrito?",
 "Limpiar carrito",
 "alerta"
 );

 if (!confirmar) return;

 carrito = [];
 descuentoCarrito = {
 tipo: "ninguno",
 valor: 0
};
 metodoPagoSeleccionado = "efectivo";
 nivelPrecioActual = nivelPrecioPorDefectoDelNegocio();
 idempotencyKeyVentaActual = null;
 idempotencyKeyCreditoActual = null;
 codigoPublicoVentaActual = null;
 codigoPublicoCreditoActual = null;
 carritoRequiereFactura = false;

 actualizarCarrito();
}

// Descuento a un solo producto: item.descuento = { tipo: "monto" | "porcentaje", valor }. El precio del renglon no se toca (cambiar
// cantidad o nivel de precio sigue igual); al cobrar se manda el precio ya rebajado y el de antes (precioAntes) para el ticket.
function descuentoLineaPOS(item) {
 const d = item?.descuento;
 if (!d || item.promocionAuto) return 0;
 const importe = Number(item.cantidad || 1) * Number(item.precio || 0);
 const valor = Math.max(0, Number(d.valor || 0));
 const bruto = d.tipo === "porcentaje" ? importe * Math.min(valor, 100) / 100 : Math.min(valor, importe);
 return Math.round((bruto + Number.EPSILON) * 100) / 100;
}

function precioNetoPOS(item) {
 const precio = Number(item?.precio || 0);
 const descuento = descuentoLineaPOS(item);
 if (!(descuento > 0)) return precio;
 const cantidad = Number(item.cantidad || 1);
 return Math.round((cantidad * precio - descuento) / cantidad * 1000000) / 1000000;
}

// Lo rebajado en total (productos + toda la venta) contra lo que costaba sin descuentos.
function porcentajeDescuentoPOS(resumen) {
 const antes = resumen.subtotal + (resumen.descuentoLineas || 0);
 return antes > 0 ? (resumen.descuento + (resumen.descuentoLineas || 0)) / antes : 0;
}

async function descuentoProductoPOS(index) {
 const item = carrito[index];
 if (!item) return;
 const actual = item.descuento ? (item.descuento.tipo === "porcentaje" ? `${item.descuento.valor}%` : String(item.descuento.valor)) : "";
 const importe = Number(item.cantidad || 1) * Number(item.precio || 0);
 const texto = await pedirTextoPOS(
  `${item.nombre} (${dinero(importe)}). Escribe cuánto le quitas: en pesos (15) o en porcentaje (10%). Pon 0 para quitar el descuento.`,
  actual,
  "Descuento a este producto"
 );
 if (texto === null || texto === undefined || carrito[index] !== item) return;

 const limpio = String(texto).replace(/[$\s]/g, "").replace(",", ".");
 const partes = limpio.match(/^(\d*\.?\d+)(%?)$/);

 if (limpio && !partes) {
  await alertaPOS("Escribe solo un número, por ejemplo 15 o 10%.", "Descuento", "alerta");
  return;
 }

 const valor = partes ? Number(partes[1]) : 0;
 const tipo = partes && partes[2] ? "porcentaje" : "monto";

 if (tipo === "porcentaje" ? valor >= 100 : valor >= importe) {
  await alertaPOS("El descuento no puede ser igual o mayor que lo que cuesta el producto.", "Descuento", "alerta");
  return;
 }

 if (valor > 0) item.descuento = { tipo, valor };
 else delete item.descuento;
 actualizarCarrito();
}

function resumenCarritoPOS() {
 const subtotal =
 carrito.reduce((suma, producto) => {
  const cantidad = Number(producto.cantidad || 1);
  return suma + cantidad * precioNetoPOS(producto);
 }, 0);

 const descuentoLineas =
 Math.round(carrito.reduce((suma, producto) => suma + descuentoLineaPOS(producto), 0) * 100) / 100;

 const valorDescuento =
 Math.max(0, Number(descuentoCarrito.valor || 0));

 const descuentoBruto =
 descuentoCarrito.tipo === "porcentaje"
 ? subtotal * Math.min(valorDescuento, 100) / 100
 : descuentoCarrito.tipo === "monto"
 ? Math.min(valorDescuento, subtotal)
 : 0;

 const redondearCentavos =
 valor => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;

 const subtotalRedondeado =
 redondearCentavos(subtotal);

 const descuento =
 redondearCentavos(descuentoBruto);

 const total =
 redondearCentavos(Math.max(0, subtotalRedondeado - descuento));

 return {
 subtotal: subtotalRedondeado,
 descuento,
 descuentoLineas,
 total,
 descuentoTipo: descuentoCarrito.tipo,
 descuentoValor: valorDescuento
 };
}

function actualizarDescuentoCarrito(tipo, valor) {
 descuentoCarrito = {
 tipo: tipo || "ninguno",
 valor: Number(valor || 0)
 };
 actualizarCarrito();
}

function quitarDescuentoCarrito() {
 descuentoCarrito = {
 tipo: "ninguno",
 valor: 0
 };
 actualizarCarrito();
}

function aplicarNivelPrecioAItem(item, nivel) {
 // Precio apartado por una cotizacion vigente: no cambia al elegir cliente o nivel.
 if (!item || item.precioCotizado) return;

 // Un cambio de nivel arranca de cero: el precio por cantidad se vuelve a aplicar en actualizarCarrito().
 delete item.precioAntesEscalon;
 delete item.enEscalon;

 // Lo que se vende SUELTO tiene sus propios tres precios.
 //
 // Antes la venta suelta cobraba siempre precio_pieza, un valor unico
 // sin niveles -- y el POS ni la llamaba aqui. Caso real, PERRON
 // ADULTO: llega en bulto de 25 kg (535/700/750) y se vende por kilo
 // (23/33/43). Sin esto habia que elegir entre vender el bulto o
 // cobrar bien el kilo.
 const suelto = item.modoVenta === "pieza";

 const candidato = suelto
 ? (nivel === "mayoreo"
  ? item.precioPiezaMayoreo
  : nivel === "distribuidor"
  ? item.precioPiezaDistribuidor
  : item.precioPiezaPublico)
 : (nivel === "mayoreo"
  ? item.precioMayoreo
  : nivel === "distribuidor"
  ? precioDeMayoreo(item)
  : item.precioPublico);

 // Sin precio para ese nivel se cae al de referencia del MISMO modo de
 // venta: nunca al del contenedor. Cobrar el bulto cuando se pidio un
 // kilo seria mucho peor que cobrar el kilo a otro nivel.
 const respaldo = suelto
 ? Number(item.precioPiezaBase || item.precio || 0)
 : Number(item.precioPublico || item.precio || 0);

 item.precio =
 Number(candidato) > 0
 ? Number(candidato)
 : respaldo;

 // Envase devuelto: el importe del envase (por pieza) ya no se cobra.
 if (item.envaseDevuelto && Number(item.envaseImporte) > 0) {
 item.precioAntesEnvase = item.precio;
 item.precio = Math.max(0, Math.round((item.precio - Number(item.envaseImporte)) * 100) / 100);
 }
}

// El nivel "Mayoreo" (por dentro "distribuidor"): su precio propio. Si no se ha capturado, el de distribuidor solo cuando no es
// menor que el medio mayoreo (entonces era precio de venta); si es menor es el costo y se cobra medio mayoreo: nunca al costo.
function precioDeMayoreo(item) {
 if (Number(item.precioMayor) > 0) return Number(item.precioMayor);
 const medio = Number(item.precioMayoreo) || 0;
 return medio > 0 && !(Number(item.precioDistribuidor) >= medio) ? medio : item.precioDistribuidor;
}

// Los tres niveles que el POS sabe aplicar. El nombre interno "mayoreo"
// se muestra como "Medio mayoreo" -- es historico, no se toca aqui.
const NIVELES_PRECIO_POS = ["publico", "mayoreo", "distribuidor"];

// Con que nivel arranca una venta sin cliente seleccionado.
//
// Sale de la configuracion del NEGOCIO, no de este equipo: si cada caja
// lo guardara por su cuenta habria que ponerlo una por una, y una caja
// nueva empezaria cobrando publico sin que nadie lo note.
// El respaldo es "mayoreo", NO "publico".
//
// Antes de que existiera este ajuste el POS arrancaba en medio
// mayoreo, escrito a mano aqui mismo en seis lugares:
//
//     nivelPrecioActual = "mayoreo";
//
// Al cambiarlas por esta funcion con respaldo "publico", los 13
// negocios que no habian tocado el ajuste pasaron a cobrar publico de
// un dia para otro. Lo reporto el dueno de Ferreteria Olimpico
// vendiendo: un Plasti Acero de $105 se cobro en $115, y una barra
// LED de $140 salio en $155. Cobro de MAS, a sus clientes.
//
// El respaldo de una funcion asi no es "el valor mas razonable", es
// "lo que el programa hacia antes". Cualquier otra cosa le cambia el
// precio a alguien sin avisarle.
function nivelPrecioPorDefectoDelNegocio() {
 const configurado =
 (configuracionNegocio() || {}).nivelPrecioPorDefecto;

 // Un abarrotes (perfil simple) vende a un solo precio: el del publico.
 if (typeof perfilEsSimple === "function" && perfilEsSimple()) return "publico";

 return NIVELES_PRECIO_POS.includes(configurado) ? configurado : "mayoreo";
}

function recalcularPreciosPorNivel(nivel) {
 // Un abarrotes vende a un solo precio (publico), aunque tenga "Mas herramientas" abierto o una venta guardada con otro nivel.
 nivelPrecioActual = (typeof perfilEsSimple === "function" && perfilEsSimple()) ? "publico" : (nivel || "mayoreo");

 carrito.forEach(item => {
 aplicarNivelPrecioAItem(item, nivelPrecioActual);
 });

 actualizarCarrito();
}

const VENTAS_EN_ESPERA_POS_KEY = "ventasEnEsperaFerreteriaPOS";

function listarVentasEnEsperaPOS() {
 try {
  const datos =
  JSON.parse(localStorage.getItem(VENTAS_EN_ESPERA_POS_KEY) || "[]");

  return Array.isArray(datos) ? datos : [];
 } catch (error) {
  return [];
 }
}

function guardarListaVentasEnEsperaPOS(lista) {
 localStorage.setItem(VENTAS_EN_ESPERA_POS_KEY, JSON.stringify(lista || []));
}

function renderIndicadorVentasEnEsperaPOS() {
 const pendientes =
 listarVentasEnEsperaPOS();

 if (!pendientes.length) return "";

 return `
 <button type="button" class="pos-ventas-espera-indicador" onclick="abrirVentasEnEsperaPOS()">
 <span>Ventas en espera</span>
 <strong>${pendientes.length}</strong>
 </button>
 `;
}

async function guardarVentaEnEspera() {
 if (carrito.length === 0) {
  await alertaPOS("Agrega productos al carrito antes de guardarlo en espera.", "Carrito vacio", "alerta");
  return;
 }

 const etiqueta =
 await pedirTextoPOS("Nombre o referencia para esta venta en espera:", "", "Guardar venta en espera");

 if (etiqueta === null) return;

 const lista =
 listarVentasEnEsperaPOS();

 lista.push({
  id: Date.now(),
  fecha: new Date().toISOString(),
  etiqueta: etiqueta || "Venta en espera",
  carrito: JSON.parse(JSON.stringify(carrito)),
  cliente: clienteVentaActual,
  descuentoCarrito: JSON.parse(JSON.stringify(descuentoCarrito)),
  nivelPrecioActual,
  metodoPagoSeleccionado
 });

 guardarListaVentasEnEsperaPOS(lista);

 carrito = [];
 descuentoCarrito = { tipo: "ninguno", valor: 0 };
 clienteVentaActual = null;
 metodoPagoSeleccionado = "efectivo";
 nivelPrecioActual = nivelPrecioPorDefectoDelNegocio();

 actualizarCarrito();
 actualizarClientePOS();

 await alertaPOS("La venta quedo guardada en espera.", "Venta en espera", "exito");
}

async function abrirVentasEnEsperaPOS() {
 let modal =
 document.getElementById("modalVentasEnEsperaPOS");

 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalVentasEnEsperaPOS";
  modal.className = "modal-personalizado modal-ventas-espera-pos";
  document.body.appendChild(modal);
 }

 renderModalVentasEnEsperaPOS(modal);

 modal.style.display = "flex";
}

function cerrarVentasEnEsperaPOS() {
 const modal =
 document.getElementById("modalVentasEnEsperaPOS");

 if (modal) modal.style.display = "none";
}

function renderModalVentasEnEsperaPOS(modal) {
 const lista =
 listarVentasEnEsperaPOS();

 const filas =
 lista.length === 0
 ? `<div class="ventas-espera-vacio">No hay ventas guardadas en espera.</div>`
 : lista.map(venta => {
  const totalVenta =
  (venta.carrito || []).reduce((suma, p) => suma + Number(p.precio || 0) * Number(p.cantidad || 1), 0);

  return `
  <div class="ventas-espera-item">
   <div>
    <strong>${escaparPOS(venta.etiqueta || "Venta en espera")}</strong>
    <small>${escaparPOS(new Date(venta.fecha).toLocaleString("es-MX"))} &middot; $${totalVenta.toFixed(2)} &middot; ${(venta.carrito || []).length} producto(s)</small>
   </div>
   <div class="ventas-espera-acciones">
    <button type="button" onclick="recuperarVentaEnEspera(${venta.id})">Recuperar</button>
    <button type="button" class="btn-eliminar-espera" onclick="eliminarVentaEnEspera(${venta.id})">Eliminar</button>
   </div>
  </div>
  `;
 }).join("");

 modal.innerHTML = `
 <div class="modal-contenido-pos">
  <div class="modal-header-pos">
   <strong>Ventas en espera</strong>
   <button type="button" onclick="cerrarVentasEnEsperaPOS()">Cerrar</button>
  </div>
  <div class="ventas-espera-lista">
   ${filas}
  </div>
 </div>
 `;
}

async function recuperarVentaEnEspera(id) {
 const lista =
 listarVentasEnEsperaPOS();

 const venta =
 lista.find(v => Number(v.id) === Number(id));

 if (!venta) return;

 if (carrito.length > 0) {
  const confirmado =
  await confirmarPOS(
   "El carrito activo tiene productos. Al recuperar esta venta se reemplazara el carrito actual. Continuar?",
   "Reemplazar carrito"
  );

  if (!confirmado) return;
 }

 carrito = JSON.parse(JSON.stringify(venta.carrito || []));
 clienteVentaActual = venta.cliente || null;
 descuentoCarrito = venta.descuentoCarrito || { tipo: "ninguno", valor: 0 };
 nivelPrecioActual = (typeof perfilEsSimple === "function" && perfilEsSimple()) ? "publico" : (venta.nivelPrecioActual || nivelPrecioPorDefectoDelNegocio());
 metodoPagoSeleccionado = venta.metodoPagoSeleccionado || "efectivo";

 guardarListaVentasEnEsperaPOS(lista.filter(v => Number(v.id) !== Number(id)));

 cerrarVentasEnEsperaPOS();
 actualizarCarrito();
 actualizarClientePOS();
}

async function eliminarVentaEnEspera(id) {
 const confirmado =
 await confirmarPOS("Eliminar esta venta guardada en espera?", "Eliminar venta en espera");

 if (!confirmado) return;

 const lista =
 listarVentasEnEsperaPOS().filter(v => Number(v.id) !== Number(id));

 guardarListaVentasEnEsperaPOS(lista);

 const modal =
 document.getElementById("modalVentasEnEsperaPOS");

 if (modal) renderModalVentasEnEsperaPOS(modal);
}

function resumenClientePOS(cliente = clienteVentaActual) {
 if (!cliente) {
  return {
   nombre: "Publico general",
   detalle: "Venta de mostrador",
   saldo: 0,
   limite: 0,
   disponible: 0
  };
 }

 const saldo =
 Number(cliente.saldo || 0);

 const limite =
 Number(cliente.limite_credito || cliente.limiteCredito || 0);

 return {
  nombre: cliente.nombre || "Cliente",
  detalle: saldo > 0
  ? `Saldo ${dinero(saldo)}`
  : limite > 0
  ? `Disponible ${dinero(Math.max(0, limite - saldo))}`
  : "Sin adeudo",
  saldo,
  limite,
  disponible: Math.max(0, limite - saldo)
 };
}

function actualizarClientePOS() {
 const nombre =
 document.getElementById("clienteVentaNombre");

 const resumen =
 document.getElementById("clienteVentaResumen");

 const datos =
 resumenClientePOS();

 if (nombre) nombre.textContent = datos.nombre;
 if (resumen) resumen.textContent = datos.detalle;
}

function seleccionarClientePOS(id) {
 const clienteId = Number(id || 0);
 clienteVentaActual =
 clienteId > 0
 ? clientesCredito.find(cliente => Number(cliente.id) === clienteId) || null
 : null;

 actualizarClientePOS();
 cerrarSelectorClientePOS();

 const nivelPreferido = clienteVentaActual?.nivel_precio_preferido;

 if (nivelPreferido) {
 // El nivel del CLIENTE manda sobre el de la tienda.
 recalcularPreciosPorNivel(nivelPreferido);
 } else if (clienteId === 0) {
 // Sin cliente: el nivel con el que el negocio decidio trabajar.
 // Antes era siempre "publico", y un negocio que vende casi todo a
 // medio mayoreo --como Ferreteria Olimpico con los productos de
 // Diprofer-- tenia que cambiarlo a mano en CADA venta, o cobrar de
 // mas sin darse cuenta.
 recalcularPreciosPorNivel(nivelPrecioPorDefectoDelNegocio());
 } else {
 actualizarCarrito();
 }
}

async function crearClienteDesdePOS() {
 cerrarSelectorClientePOS();
 await abrirNuevoClienteCredito();
 await intentarRefrescarNubePOS(() => cargarCreditos(), "clientes");
 abrirSelectorClientePOS();
}

function cerrarSelectorClientePOS() {
 const modal =
 document.getElementById("modalClientePOS");

 if (modal) modal.style.display = "none";
}

async function abrirSelectorClientePOS() {
 let modal =
 document.getElementById("modalClientePOS");

 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalClientePOS";
  modal.className = "modal-personalizado modal-cliente-pos";
  document.body.appendChild(modal);
 }

 try {
  await intentarRefrescarNubePOS(() => cargarCreditos(), "clientes");
 } catch (error) {
  console.warn("No se pudieron refrescar clientes", error);
 }

 const clientes =
 [...clientesCredito].sort((a, b) =>
 String(a.nombre || "").localeCompare(String(b.nombre || ""))
 );

 const frecuentes =
 clientes.filter(cliente => Number(cliente.saldo || 0) > 0).slice(0, 4);

 const filas =
 clientes.length === 0
 ? '<div class="cliente-pos-empty">No hay clientes registrados.</div>'
 : clientes.map(cliente => {
  const datos = resumenClientePOS(cliente);
  const activo = clienteVentaActual && Number(clienteVentaActual.id) === Number(cliente.id);
  return `
  <button type="button" class="${activo ? "activo" : ""}" onclick="seleccionarClientePOS(${cliente.id})">
   <strong>${cliente.nombre}</strong>
   <span>Saldo ${dinero(datos.saldo)} · Disponible ${dinero(datos.disponible)}<i class="cliente-pos-monedero" data-monedero-cliente="${cliente.id}" data-monedero-forma="linea"></i></span>
  </button>
  `;
 }).join("");

 modal.innerHTML = `
 <div class="modal-card cliente-pos-card">
  <div class="modal-card-header">
   <div>
    <span>Punto de venta</span>
    <h3>Seleccionar cliente</h3>
   </div>
   <button type="button" onclick="cerrarSelectorClientePOS()">Cerrar</button>
  </div>
  <div class="cliente-pos-resumen-grid">
   <button type="button" onclick="seleccionarClientePOS(0)">
    <strong>Publico general</strong>
    <span>Venta de mostrador sin credito</span>
   </button>
   <button type="button" onclick="crearClienteDesdePOS()">
    <strong>Crear cliente nuevo</strong>
    <span>Alta rapida desde el POS</span>
   </button>
  </div>
  <div class="cliente-pos-bloque">
   <h4>Clientes con credito</h4>
   <div class="cliente-pos-lista">${filas}</div>
  </div>
  ${
   frecuentes.length
   ? `<div class="cliente-pos-bloque"><h4>Atencion frecuente</h4><div class="cliente-pos-chips">${
    frecuentes.map(cliente => `<button onclick="seleccionarClientePOS(${cliente.id})">${cliente.nombre}</button>`).join("")
   }</div></div>`
   : ""
  }
 </div>
 `;

 modal.style.display = "flex";
 if (typeof monederoPOS !== "undefined") monederoPOS.pintarSaldos(modal);
}

function calcularCambio(total) {
 const resumen =
 resumenCarritoPOS();

 const totalReal =
 Number(total ?? resumen.total);

 const dinero =
 Number(
 document.getElementById(
 "dinero"
 )?.value || 0
 );

 const cambio =
 dinero - totalReal;

 const texto =
 document.getElementById(
 "cambioTexto"
 );

 if (!texto) return;

 texto.textContent =
 cambio >= 0
 ? `$${cambio.toFixed(2)}`
 : "Insuficiente";
}

function guardarUltimaVentaPOS(venta = {}) {
 if (!venta.id) return;

 const datos = {
  id: Number(venta.id),
  folio: venta.folio || "",
  total: Number(venta.total || 0),
  recibido: Number(venta.recibido || 0),
  cambio: Number(venta.cambio || 0),
  fecha: venta.fecha || new Date().toISOString()
 };

 localStorage.setItem(ULTIMA_VENTA_POS_KEY, JSON.stringify(datos));
}

function ultimaVentaPOS() {
 try {
  const datos =
  JSON.parse(localStorage.getItem(ULTIMA_VENTA_POS_KEY) || "null");

  return datos && datos.id ? datos : null;
 } catch (error) {
  return null;
 }
}

function renderAccesoUltimaVentaPOS() {
 const venta =
 ultimaVentaPOS();

 if (!venta) {
  return `
  <div class="ultima-venta-pos vacia">
   <div>
    <strong>Sin venta reciente</strong>
    <span>Al cobrar una venta aparecera aqui para hacer nota o reimprimir.</span>
   </div>
   <div class="ultima-venta-acciones-pos">
    <button type="button" onclick="enfocarHistorialVentasPOS()">Ver historial</button>
   </div>
  </div>
  `;
 }

 return `
 <div class="ultima-venta-pos">
  <div>
   <span>Ultima venta</span>
   <strong>${escaparPOS(venta.folio || "Venta reciente")} · ${dinero(venta.total || 0)}</strong>
   <small>${venta.fecha ? escaparPOS(new Date(venta.fecha).toLocaleString("es-MX")) : "Recien cobrada"}</small>
  </div>
  <div class="ultima-venta-acciones-pos">
   <button type="button" onclick="abrirDetalleVentaPOS(${Number(venta.id)})">Detalle / nota</button>
   <button type="button" onclick="abrirNotaVentaPOS(${Number(venta.id)})">Hacer nota</button>
   <button type="button" onclick="enfocarHistorialVentasPOS()">Historial</button>
  </div>
 </div>
 `;
}

async function enfocarHistorialVentasPOS() {
 try {
  if (typeof cargarHistorial === "function") {
   await cargarHistorial();
  }
 } catch (error) {
  console.warn("No se pudo refrescar historial", error);
 }

 const tarjeta =
 document.querySelector(".pos-historial-card");

 if (tarjeta) {
  tarjeta.scrollIntoView({
   behavior: "smooth",
   block: "center"
  });
 }
}

function actualizarCarrito() {
 if (typeof aplicarPreciosPorCantidadPOS === "function") aplicarPreciosPorCantidadPOS();
 if (typeof aplicarPromocionesPOS === "function") aplicarPromocionesPOS();
 renderCarritoReferenciaPOS();
 if (typeof sincronizarHojaActivaVentaPOS === "function") sincronizarHojaActivaVentaPOS();
}

function renderCarritoReferenciaPOS() {
 renderCarritoTablaPOS();
 renderResumenCobroPOS();
}

function renderCarritoTablaPOS() {

 const contenedor =
 document.getElementById(
 "carritoTabla"
 );

 if (!contenedor) return;

 let itemsHtml =
 renderIndicadorVentasEnEsperaPOS();

 if (carrito.length === 0) {
 itemsHtml += `
 <div class="carrito-vacio pos-cart-empty pos-cart-empty-state">
 <span class="pos-cart-empty-icon">${typeof iconoUISVG === "function" ? iconoUISVG("cart") : ""}</span>
 ${(configuracionNegocio() || {}).usaLector === false
 ? `<strong>Busca un producto para empezar</strong>
 <span>Escribe el nombre o el codigo y elígelo de la lista</span>`
 : `<strong>Escanea un codigo de barras</strong>
 <span>o busca un producto para agregar a la venta</span>`}
 </div>
 `;
 } else {
 itemsHtml += `
 <table class="pos-cart-table">
 <thead>
 <tr>
 <th>#</th>
 <th>Codigo</th>
 <th>Producto</th>
 <th>Cantidad</th>
 <th>Precio unitario</th>
 <th>Total</th>
 <th></th>
 </tr>
 </thead>
 <tbody>
 `;

 carrito.forEach((p, index) => {
 const unidad =
 p.unidadVenta || "pieza";

 const cantidad =
 Number(p.cantidad || 1);

 const descuentoLinea =
 descuentoLineaPOS(p);

 const importe =
 Number(p.precio || 0) * cantidad - descuentoLinea;

 const codigo =
 p.codigoInterno || p.codigo || `PROD-${p.id}`;

 const etiquetas =
 [
 p.marca ? `<span>${escaparPOS(p.marca)}</span>` : "",
 p.proveedor ? `<span>${escaparPOS(p.proveedor)}</span>` : "",
 p.categoria ? `<span>${escaparPOS(p.categoria)}</span>` : "",
 p.stockDisponible !== null && p.stockDisponible !== undefined ? `<span>Stock ${escaparPOS(p.stockDisponible)} ${escaparPOS(unidad)}</span>` : ""
 ].filter(Boolean).join("");

 itemsHtml += `
 <tr class="pos-cart-row${p.promocionAuto ? " pos-cart-promo" : ""}" data-id="${p.id}">
 <td class="pos-cart-index">${index + 1}</td>
 <td class="pos-cart-code" title="${escaparPOS(codigo)}">${escaparPOS(codigo)}</td>
 <td class="pos-cart-product">
 <span class="pos-cart-thumb item-icono">${miniaturaProducto(p, "pos-cart-thumb-img", { ampliable: true })}</span>
 <div>
 <strong>${escaparPOS(p.nombre)}</strong>
 ${p.enEscalon ? `<span class="pos-cart-escalon">Precio por ${p.enEscalon}+ pzas</span>` : ""}
 ${etiquetas ? `<div class="pos-cart-meta">${etiquetas}</div>` : ""}
 ${Number(p.envaseImporte) > 0 ? `<button type="button" class="pos-envase-boton${p.envaseDevuelto ? " activo" : ""}" onclick="alternarEnvaseDevueltoPOS(${index})">${p.envaseDevuelto ? `Envase devuelto &minus;$${+Number(p.envaseImporte).toFixed(2)} &middot; quitar` : `Trae envase (&minus;$${+Number(p.envaseImporte).toFixed(2)})`}</button>` : ""}
 </div>
 </td>
 <td class="pos-cart-qty">
 <div class="item-cantidad">
 <button onclick="quitarUnoConPulso(${p.id}, ${index})">-</button>
 <input
 type="number"
 min="0"
 step="${esUnidadDecimal(unidad) ? "0.001" : "1"}"
 value="${cantidad}"
 onchange="cambiarCantidadConPulso(${index}, this.value, ${p.id})"
 >
 <button onclick="sumarCantidadConPulso(${index}, ${p.id})">+</button>
 </div>
 ${p.basculaDigital === "preparado" || esUnidadDecimal(unidad) ? `
 <button class="btn-bascula" onclick="capturarPesoManual(${index})">
 Corregir peso
 </button>
 ` : ""}
 </td>
 <td class="pos-cart-price">$${Number(p.precio).toFixed(2)}
 ${p.promocionAuto ? "" : `<button type="button" class="pos-cart-descuento${descuentoLinea > 0 ? " activo" : ""}" onclick="descuentoProductoPOS(${index})">${descuentoLinea > 0 ? `−$${descuentoLinea.toFixed(2)}${p.descuento.tipo === "porcentaje" ? ` (${p.descuento.valor}%)` : ""}` : "Descuento"}</button>`}
 </td>
 <td class="pos-cart-total">${descuentoLinea > 0 ? `<s class="pos-cart-antes">$${(importe + descuentoLinea).toFixed(2)}</s>` : ""}<strong>$${importe.toFixed(2)}</strong></td>
 <td class="pos-cart-actions">
 <button type="button" class="pos-cart-remove" onclick="eliminarConAnimacion(${index}, ${p.id})" aria-label="Quitar producto">
 &times;
 </button>
 </td>
 </tr>
 `;
 });

 itemsHtml += `
 </tbody>
 </table>
 `;
 }

 contenedor.innerHTML = `<div class="carrito-items">${itemsHtml}</div>`;
}

function pulsarCantidadCarritoPorId(id) {
 const fila =
 document.querySelector(`.pos-cart-row[data-id="${Number(id)}"]`);

 if (!fila) return;

 const input =
 fila.querySelector(".item-cantidad input");

 if (!input) return;

 input.classList.add("pulso");
 setTimeout(() => input.classList.remove("pulso"), 260);
}

function sumarCantidadConPulso(index, id) {
 sumarCantidadCarrito(index);
 pulsarCantidadCarritoPorId(id);
}

function quitarUnoConPulso(id, indiceLinea) {
 quitarUnoCarrito(id, indiceLinea);
 pulsarCantidadCarritoPorId(id);
}

function cambiarCantidadConPulso(index, valor, id) {
 cambiarCantidadCarrito(index, valor);
 pulsarCantidadCarritoPorId(id);
}

function eliminarConAnimacion(index, id) {
 const fila =
 document.querySelector(`.pos-cart-row[data-id="${Number(id)}"]`);

 if (!fila) {
 eliminar(index);
 return;
 }

 fila.classList.add("saliendo");
 setTimeout(() => eliminar(index), 150);
}

function renderResumenCobroPOS() {

 const contenedor =
 document.getElementById(
 "resumenCobro"
 );

 if (!contenedor) return;

 // El input de monto pierde el elemento de foco en cada rerender (se
 // reconstruye desde cero via innerHTML) -- sin esto, escribir "25"
 // perdia el cursor despues del primer digito y habia que volver a
 // hacer clic para seguir escribiendo.
 const inputDescuentoEnfocado =
 document.activeElement?.id === "valorDescuentoCarrito";

 const cursorDescuento =
 inputDescuentoEnfocado ? document.activeElement.selectionStart : null;

 // abarrotes: si quedo otro nivel (hoja vieja, "Mas herramientas"), se vuelve al precio publico antes de calcular
 if (typeof perfilEsSimple === "function" && perfilEsSimple() && nivelPrecioActual !== "publico") {
  nivelPrecioActual = "publico";
  carrito.forEach(item => aplicarNivelPrecioAItem(item, "publico"));
 }

 const resumen =
 resumenCarritoPOS();

 const total =
 resumen.total;

 contenedor.innerHTML = `

 <div class="resumen-cobro">

 <div class="resumen-precio-aplicado">
 <span>Precio aplicado <em class="pos-shortcut-hint">F7</em></span>
 <div class="precio-aplicado-opciones">
 <button type="button" class="${nivelPrecioActual === "publico" ? "activo" : ""}" onclick="recalcularPreciosPorNivel('publico')">
 Publico
 </button>
 <button type="button" class="${nivelPrecioActual === "mayoreo" ? "activo" : ""}" onclick="recalcularPreciosPorNivel('mayoreo')">
 Medio mayoreo
 </button>
 <button type="button" class="${nivelPrecioActual === "distribuidor" ? "activo" : ""}" onclick="recalcularPreciosPorNivel('distribuidor')">
 Mayoreo
 </button>
 </div>
 </div>

 <button type="button" class="pos-discount-button" onclick="resumenDescuentoAbierto = !resumenDescuentoAbierto; document.querySelector('.resumen-descuento')?.classList.toggle('abierto', resumenDescuentoAbierto)">
 <span>Agregar descuento</span>
 <strong>&gt;</strong>
 </button>

 <div class="resumen-linea">
 <span>Subtotal</span>
 <strong>$${resumen.subtotal.toFixed(2)}</strong>
 </div>
 ${resumen.descuentoLineas > 0 ? `<div class="resumen-linea pos-ahorro-productos"><span>Ya rebajado en productos</span><strong>−$${resumen.descuentoLineas.toFixed(2)}</strong></div>` : ""}

 <div class="resumen-descuento${resumenDescuentoAbierto ? " abierto" : ""}">
 <label>
 <span>Descuento</span>
 <select onchange="actualizarDescuentoCarrito(this.value, document.getElementById('valorDescuentoCarrito')?.value || 0)">
 <option value="ninguno" ${resumen.descuentoTipo === "ninguno" ? "selected" : ""}>Sin descuento</option>
 <option value="porcentaje" ${resumen.descuentoTipo === "porcentaje" ? "selected" : ""}>Porcentaje</option>
 <option value="monto" ${resumen.descuentoTipo === "monto" ? "selected" : ""}>Monto</option>
 </select>
 </label>
 <label>
 <span>Cantidad</span>
 <input
 id="valorDescuentoCarrito"
 type="text"
 inputmode="decimal"
 value="${resumen.descuentoValor || ""}"
 placeholder="0"
 oninput="if(/[^0-9.]/.test(this.value)){const p=this.selectionStart;this.value=this.value.replace(/[^0-9.]/g,'');this.setSelectionRange(p-1,p-1);} actualizarDescuentoCarrito(document.querySelector('.resumen-descuento select')?.value || 'ninguno', this.value)"
 >
 </label>
 </div>

 <div class="resumen-linea">
 <span>Descuento</span>
 <strong>-$${resumen.descuento.toFixed(2)}</strong>
 </div>

 <div class="resumen-linea resumen-iva-informativo">
 <span title="El precio ya incluye IVA: no se suma al total">IVA incluido (16%)</span>
 <strong>$${(total - total / 1.16).toFixed(2)}</strong>
 </div>

 <div class="resumen-linea total-final">
 <span>Total</span>
 <strong>$${total.toFixed(2)}</strong>
 </div>

 <div class="resumen-metodo-pago">
 <span>Metodo de pago</span>
 <div class="metodo-pago-opciones">
 <button type="button" class="${metodoPagoSeleccionado === "efectivo" ? "activo" : ""}" onclick="seleccionarMetodoPagoPOS('efectivo', ${total})">
 Efectivo
 </button>
 <button type="button" class="${metodoPagoSeleccionado === "tarjeta" ? "activo" : ""}" onclick="seleccionarMetodoPagoPOS('tarjeta', ${total})">
 Tarjeta
 </button>
 <button type="button" class="${metodoPagoSeleccionado === "transferencia" ? "activo" : ""}" onclick="seleccionarMetodoPagoPOS('transferencia', ${total})">
 Transferencia
 </button>
 </div>
 </div>

 <label class="campo-recibido">
 <span>Recibido</span>
 <input
 type="number"
 id="dinero"
 placeholder="0.00"
 value="${metodoPagoSeleccionado !== "efectivo" ? total.toFixed(2) : ""}"
 ${metodoPagoSeleccionado !== "efectivo" ? "readonly" : ""}
 oninput="calcularCambio(${total})"
 onkeydown="cobrarConEnter(event, ${total})"
 >
 </label>

 <div class="resumen-linea cambio-linea">
 <span>Cambio</span>
 <strong id="cambioTexto">$0.00</strong>
 </div>

 <label class="resumen-requiere-factura">
 <input type="checkbox" id="requiereFacturaCarrito" ${carritoRequiereFactura ? "checked" : ""} onchange="carritoRequiereFactura = this.checked">
 <span>Requiere factura</span>
 </label>

 <div class="carrito-acciones-cobro">
 <button class="btn-cobrar" onclick="cobrar(${total})">
 Cobrar <span>F8</span>
 </button>

 <div class="carrito-acciones-secundarias">
 <button class="btn-credito-carrito" onclick="cobrarCredito(${total})">
 ${typeof perfilEsSimple === "function" && perfilEsSimple() ? "Fiado" : "Credito"}
 </button>

 <button class="btn-cotizar-carrito" onclick="cotizarVentaPOS()">
 Cotizar
 </button>

 <button class="btn-guardar-carrito" onclick="guardarVentaEnEspera()">
 Guardar
 </button>

 <button class="btn-limpiar" onclick="limpiarCarrito()">
 Cancelar
 </button>
 </div>
 </div>
 </div>
 `;

 if (inputDescuentoEnfocado) {
 const inputDescuentoNuevo =
 document.getElementById("valorDescuentoCarrito");

 if (inputDescuentoNuevo) {
 inputDescuentoNuevo.focus();
 if (cursorDescuento !== null) {
 inputDescuentoNuevo.setSelectionRange(cursorDescuento, cursorDescuento);
 }
 }
 }

 if (metodoPagoSeleccionado !== "efectivo") {
 calcularCambio(total);
 }

}

function seleccionarMetodoPagoPOS(metodo, total) {
 metodoPagoSeleccionado = metodo || "efectivo";
 actualizarCarrito();
}

function cambiarCantidadCarrito(index, valor) {
 const producto =
 carrito[index];

 if (!producto) return;

 const cantidad =
 Math.max(0, Number(valor || 0));

 if (cantidad <= 0) {
 carrito.splice(index, 1);
 } else {
 producto.cantidad =
 Number(cantidad.toFixed(3));
 }

 actualizarCarrito();
}

function sumarCantidadCarrito(index) {
 const producto =
 carrito[index];

 if (!producto) return;

 const cantidad =
 Number(producto.cantidad || 0) +
 pasoUnidad(producto.unidadVenta);

 producto.cantidad =
 Number(cantidad.toFixed(3));

 actualizarCarrito();
}

async function capturarPesoManual(index) {
 const producto =
 carrito[index];

 if (!producto) return;

 const valor =
 await pedirTextoPOS(
 `Cantidad en ${producto.unidadVenta || "unidad"}:`,
 String(producto.cantidad || 1),
 "Corregir peso / cantidad"
 );

 if (valor === null) return;

 cambiarCantidadCarrito(index, valor);
}

function productosCarritoAgrupados() {
 return carrito.map(producto => {
 const cantidad =
 Number(producto.cantidad || 1);

 const precio =
 precioNetoPOS(producto);

 const base = {
 id: producto.id,
 codigo: producto.codigo || "",
 nombre: producto.nombre,
 precio,
 cantidad,
 unidadVenta: producto.unidadVenta || "pieza",
 modoVenta: producto.modoVenta || "bolsa",
 importe: cantidad * precio
 };

 // Descuento a este producto: precio ya viene rebajado; precioAntes es lo que costaba (ticket y "Ahorraste").
 if (descuentoLineaPOS(producto) > 0) {
  base.precioAntes = Number(producto.precio || 0);
  base.importe = Math.round(base.importe * 100) / 100;
 }

 // costo solo se incluye cuando de verdad se conoce (Fase "Finanzas
 // avanzadas real", ver plan) -- el calculo de margen en el servidor
 // distingue por la PRESENCIA de esta llave (item ? 'costo'), nunca
 // por su valor, asi que una linea sin costo conocido debe quedar
 // totalmente sin la llave, no con costo:0.
 if (producto.costoConocido) {
 base.costo = Number(producto.costo || 0);
 }

 // Envase devuelto: el precio ya viene sin el envase; esto solo deja constancia en el ticket y el historial.
 if (producto.envaseDevuelto && Number(producto.envaseImporte) > 0) {
 base.envaseDevuelto = true;
 base.envaseImporte = Number(producto.envaseImporte);
 }

 // Recargas y pago de servicios (servicios-pos.js): se guarda con la venta para el Inicio y el reporte de ganancia.
 if (producto.servicio) {
 base.servicio = producto.servicio;
 }

 return base;
 });
}

function abrirCajonSinTicketPOS(pago) {
 const negocio = configuracionNegocio() || {};
 const llevaEfectivo = pago.metodoPago === "efectivo" || Number(pago.pagos?.efectivo || 0) > 0;
 if (!llevaEfectivo || negocio.abrirCajonDespuesTicket !== true || typeof window.nexoDesktop?.openCashDrawer !== "function") return;
 window.nexoDesktop.openCashDrawer({ printerName: negocio.impresoraNombre || "" }).catch(error => console.warn("No se pudo abrir cajon", error));
}

// Espera a que carguen el logo y el QR antes de imprimir.
async function esperarImagenesTicketPOS(documento) {
 const imagenes = [...documento.images].filter(img => !img.complete);
 await Promise.race([
  Promise.all(imagenes.map(img => new Promise(listo => { img.onload = img.onerror = listo; }))),
  new Promise(listo => setTimeout(listo, 2500))
 ]);
}

async function imprimirTicketPOS(ticket, configOverride = null, opciones = {}) {
 try {
  const abrirCajon =
  opciones.abrirCajon !== false;

  const negocio =
  configOverride || configuracionNegocio() || {};

  const anchoMm =
  negocio.ticketAncho === "58" ? 58 : 80;

  const anchoContenido =
  negocio.ticketAncho === "58" ? "44mm" : "72mm";

  const margenContenido =
  negocio.ticketAncho === "58" ? "0" : "0 auto";

  // Una impresora de 58 mm solo pinta 48 mm: armar la hoja de 58 cortaba las letras y los importes por la derecha.
  const anchoHoja =
  anchoMm === 58 ? 48 : anchoMm;

  // "Imprimir al cobrar" apagado solo aplica a lo automatico: un boton de imprimir siempre imprime.
  if (negocio.imprimirAutomatico === false && opciones.manual !== true) {
   return true;
  }

  const htmlTicket = `<!DOCTYPE html>
   <html>
   <head>
   <title>Ticket</title>
   <style>
   @page {
    size: ${anchoHoja}mm auto;
    margin: 0;
   }

   * {
    box-sizing: border-box;
   }

   html,
   body {
    width: ${anchoHoja}mm;
    margin: 0;
    padding: 0;
    background: #fff;
    color: #000;
   }

   body {
    display: block;
    font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
    font-size: 11px;
    line-height: 1.25;
   }

   .ticket-print-page {
    width: ${anchoHoja}mm;
    min-height: auto;
    padding: 3mm ${anchoMm === 58 ? 2 : 3}mm 12mm; /* lo que hay entre la cabeza de impresion y la cuchilla: que el corte no caiga sobre el codigo */
    background: #fff;
   }

   .ticket-print-page > div > div {
    break-inside: avoid;
    page-break-inside: avoid;
   }

   .ticket-print-page > div {
    width: ${anchoContenido} !important;
    max-width: ${anchoContenido} !important;
    padding: 0 !important;
    margin: ${margenContenido} !important;
   }

   .ticket-print-page h1,
   .ticket-print-page h2,
   .ticket-print-page h3 {
    font-size: 15px !important;
    line-height: 1.05 !important;
    margin: 0 0 1.5mm !important;
   }

   .ticket-print-page img {
    max-width: 16mm !important;
    max-height: 16mm !important;
   }

   .ticket-print-page img.ticket-qr-img {
    max-width: 24mm !important;
    max-height: 24mm !important;
   }

   .ticket-print-page svg {
    max-width: 100% !important;
    height: auto !important;
   }

   .ticket-print-page hr {
    border: 0;
    border-top: 1px dashed #000;
    margin: 2mm 0;
   }

   @media print {
    html,
    body {
     width: ${anchoHoja}mm;
    }

    .ticket-print-page {
     width: ${anchoHoja}mm;
    }
   }
   </style>
   </head>
   <body>
   <main class="ticket-print-page">
   ${ticket}
   </main>
   </body>
   </html>
  `;

  // El largo del papel lo pone la impresora: pedirle uno exacto hacia que algunas sacaran papel en blanco sin parar.
  const iframe =
  document.createElement("iframe");

  iframe.title = "Ticket de venta";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";

  document.body.appendChild(iframe);

  const documento =
  iframe.contentWindow.document;

  documento.open();
  documento.write(htmlTicket);
  documento.close();

  await esperarImagenesTicketPOS(documento);

  // Modo directo (app de escritorio, impresora termica): se manda el ticket tal cual, sin el acomodo de hojas de Windows.
  if (negocio.impresionDirecta === true && typeof window.nexoDesktop?.printTicketDirect === "function") {
   const html = "<!DOCTYPE html>" + documento.documentElement.outerHTML;
   iframe.remove();

   const resultado =
   await window.nexoDesktop.printTicketDirect({
    html,
    anchoMm,
    ...opcionesImpresionPOS(negocio),
    ...(abrirCajon ? {} : { openCashDrawer: false })
   });

   return Boolean(resultado?.ok);
  }

  if (
   negocio.impresionSilenciosa === true &&
   window.nexoDesktop &&
   typeof window.nexoDesktop.printTicket === "function"
  ) {
   const html = "<!DOCTYPE html>" + documento.documentElement.outerHTML;
   iframe.remove();

   const resultado =
   await window.nexoDesktop.printTicket({
    html,
    anchoMm,
    ...opcionesImpresionPOS(negocio),
    // Sin cajon tampoco se manda el corte: la app de escritorio abre el cajon al mandarlo.
    ...(abrirCajon ? {} : { openCashDrawer: false, cutPaper: false })
   });

   return Boolean(resultado?.ok);
  }

  setTimeout(() => {
   iframe.contentWindow.focus();
   iframe.contentWindow.print();

   if (
    abrirCajon &&
    negocio.abrirCajonDespuesTicket === true &&
    window.nexoDesktop &&
    typeof window.nexoDesktop.openCashDrawer === "function"
   ) {
    window.nexoDesktop.openCashDrawer({
     printerName: negocio.impresoraNombre || ""
    }).catch(error => console.warn("No se pudo abrir cajon", error));
   }

   setTimeout(() => {
    iframe.remove();
   }, 1200);
  }, 180);

  return true;
 } catch (error) {
  console.warn("No se pudo imprimir ticket", error);
  return false;
 }
}

async function cobrar(total) {
 if (window.__cobrandoEnCursoPOS) return;

 window.__cobrandoEnCursoPOS = true;

 try {
 await cobrarInternoPOS(total);
 } finally {
 window.__cobrandoEnCursoPOS = false;
 }
}

async function cobrarInternoPOS(total) {

 if (!(await validarOperacionLicenciaNexoPOS("una venta"))) return;

 const resumen =
 resumenCarritoPOS();

 total =
 resumen.total;

 if (carrito.length === 0 || Number(total || 0) <= 0) {
 await alertaPOS("Agrega productos al carrito antes de cobrar.", "Carrito vacio", "alerta");
 return;
 }

 const dineroInicial =
 Number(
 document.getElementById("dinero")?.value || 0
 );

 // Monedero electronico (apagado por defecto): si el cliente elegido tiene saldo, se ofrece usarlo antes de cobrar el resto.
 const usoMonedero = typeof monederoPOS !== "undefined" ? await monederoPOS.preguntarUso(total) : 0;
 const totalACobrar = Math.round((total - usoMonedero) * 100) / 100;

 let pago =
 usoMonedero > 0 && totalACobrar <= 0.004
 ? { metodoPago: "mixto", pagos: { efectivo: 0, tarjeta: 0, transferencia: 0, credito: 0 }, recibido: total, cambio: 0 }
 : await pedirMetodoPagoPOS(totalACobrar, {
 metodoInicial: metodoPagoSeleccionado,
 recibidoInicial: dineroInicial > 0 && usoMonedero === 0 ? dineroInicial : totalACobrar,
 notaMonedero: usoMonedero > 0 ? `Ya se descontaron ${dinero(usoMonedero)} del monedero (compra de ${dinero(total)}).` : ""
 });

 if (!pago) return;

 if (pago.accion === "credito") {
 if (usoMonedero > 0) {
 await alertaPOS("El monedero no se combina con fiado. Cobra el resto en efectivo, tarjeta o transferencia.", "Monedero", "alerta");
 return;
 }
 await cobrarCredito(total);
 return;
 }

 if (usoMonedero > 0) {
 pago = {
 ...pago,
 metodoPago: "mixto",
 pagos: { ...pago.pagos, monedero: usoMonedero },
 recibido: Number(pago.recibido || 0) + (totalACobrar <= 0.004 ? 0 : usoMonedero)
 };
 }

 let adminPin = null;

 if (descuentoRequierePinAdminPOS(resumen)) {
 const porcentaje =
 Math.round(porcentajeDescuentoPOS(resumen) * 100);

 adminPin =
 await pedirPinAdministradorParaDescuentoPOS(porcentaje);

 if (!adminPin) return;
 }

 if (!adminPin) {
 const horaFin = turnoVencidoHoyPOS(usuarioActual);

 if (horaFin && await hayTurnoAbiertoCajaPOS()) {
 adminPin = await pedirPinAdministradorParaTurnoVencidoPOS(horaFin);
 if (!adminPin) return;
 }
 }

 if (!adminPin && typeof alcoholMotivoCobroPOS === "function") {
 // Venta de alcohol fuera del horario que el negocio configuro: pide el PIN de un administrador (alcohol-pos.js).
 const motivoAlcohol = await alcoholMotivoCobroPOS();

 if (motivoAlcohol) {
 adminPin = await pedirPinAlcoholPOS(motivoAlcohol);
 if (!adminPin) return;
 }
 }

 const montoRecibido =
 pago.recibido;

const cambio =
pago.cambio;

let respuesta;
let ventaRegistrada = null;
let ventaOffline = false;
const productosVenta =
productosCarritoAgrupados();

// Misma llave mientras el carrito no cambie -- si esta funcion se
// vuelve a llamar porque el intento anterior fallo (reintentar), se
// reusa; asi el servidor puede detectar un cobro repetido en vez de
// registrarlo dos veces.
if (!idempotencyKeyVentaActual) {
 idempotencyKeyVentaActual =
 crearEventIdPOS("venta");
}

const idempotencyKey =
idempotencyKeyVentaActual;

if (!codigoPublicoVentaActual) {
 codigoPublicoVentaActual =
 crearCodigoPublicoTicketPOS();
}

const codigoPublico =
codigoPublicoVentaActual;

// Con terminal conectada: primero se cobra la parte de tarjeta; si no pasa, no se registra la venta (cobro-terminal.js).
const montoTarjeta = Number(pago.pagos?.tarjeta || 0);
if (montoTarjeta > 0 && typeof cobroTerminalPOS !== "undefined" && !(await cobroTerminalPOS.cobrar(montoTarjeta, idempotencyKey))) return;

try {
 respuesta = await fetch(
 "/ventas",
 {
 method: "POST",

 headers: {
 "Content-Type":
 "application/json"
 },

 body: JSON.stringify({
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 clienteId: clienteVentaActual?.id || null,
 clienteNombre: resumenClientePOS().nombre,
 cajeroUsuario: usuarioActual?.id || usuarioActual?.usuario || "",
 cajeroNombre: usuarioActual?.nombre || usuarioActual?.usuario || "Administrador",
 productos: productosVenta,
 metodoPago: pago.metodoPago,
 pagos: pago.pagos,
 idempotencyKey,
 codigoPublico,
 adminPin,
 requiereFactura: carritoRequiereFactura,
 recibido: montoRecibido,
 cambio
 })
 }
 );
 } catch (error) {
 if (usoMonedero > 0) {
 await alertaPOS("No se pudo registrar la venta y el monedero necesita internet. Intenta de nuevo o cobra sin usar el monedero.", "Venta no registrada", "peligro");
 return;
 }

 const offline =
 await registrarVentaOfflineDesktopPOS({
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 clienteId: clienteVentaActual?.id || null,
 clienteNombre: resumenClientePOS().nombre,
 cajeroUsuario: usuarioActual?.id || usuarioActual?.usuario || "",
 cajeroNombre: usuarioActual?.nombre || usuarioActual?.usuario || "Administrador",
 recibido: montoRecibido,
 cambio,
 metodoPago: pago.metodoPago,
 productos: productosVenta,
 idempotencyKey,
 codigoPublico,
 requiereFactura: carritoRequiereFactura,
 errorConexion: error.message
 });

 if (offline.offlineDisponible && offline.ok) {
 ventaRegistrada = {
 success: true,
 offline: true,
 eventId: offline.eventId
 };
 ventaOffline = true;
 } else {
 await alertaPOS("No se pudo conectar con el servidor para registrar la venta.", "Venta no registrada", "peligro");
 return;
 }
 }

 if (!ventaOffline && !respuesta.ok) {
 // Un rechazo por PIN de administrador invalido NO es una falla de
 // red o de servidor -- si se tratara igual y se encolara offline,
 // el descuento se aplicaria de todos modos al sincronizar despues
 // sin que nadie haya autorizado nada. Se avisa de inmediato y no
 // se manda a la cola.
 const cuerpoError =
 await respuesta.clone().json().catch(() => null);

 if (cuerpoError?.requierePinAdmin) {
 await alertaPOS(cuerpoError.error || "PIN de administrador invalido para este descuento.", "Autorizacion requerida", "peligro");
 return;
 }

 // Mismo motivo: un empleado sin permiso para vender no es una falla
 // de red -- /sync/push no vuelve a revisar permisos al aplicar la
 // cola offline, asi que encolar esto igual seria dejar que la venta
 // pase de todos modos sin autorizacion.
 if (cuerpoError?.requiereCajaDeHoy && typeof resolverCajaViejaPOS === "function") {
 resolverCajaViejaPOS(cuerpoError);
 return;
 }

 if (cuerpoError?.requierePermiso) {
 await alertaPOS(cuerpoError.error || "Tu cuenta no tiene permiso para hacer ventas.", "Permiso requerido", "peligro");
 return;
 }

 // Mismo motivo otra vez: el turno vencido no es una falla de red --
 // /sync/push no vuelve a revisar el horario al aplicar la cola.
 if (cuerpoError?.requiereCerrarTurno) {
 await alertaPOS(cuerpoError.error || "Tu turno termino. Cierra tu caja para seguir vendiendo.", "Turno terminado", "peligro");
 return;
 }

 // Mismo bug real que en la venta a credito (ver el comentario ahi):
 // cualquier otro rechazo 4xx (stock insuficiente, producto invalido,
 // etc.) caia aqui y se encolaba offline igual, con internet real de
 // por medio -- un motivo que nunca se arregla solo reintentando
 // despues. Solo un 5xx (la nube con problemas de verdad) tiene
 // sentido encolarlo.
 if (respuesta.status < 500) {
 await alertaPOS(cuerpoError?.error || "No se pudo registrar la venta.", "Venta no registrada", "peligro");
 return;
 }

 if (usoMonedero > 0) {
 await alertaPOS("No se pudo registrar la venta y el monedero necesita internet. Intenta de nuevo o cobra sin usar el monedero.", "Venta no registrada", "peligro");
 return;
 }

 const offline =
 await registrarVentaOfflineDesktopPOS({
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 clienteId: clienteVentaActual?.id || null,
 clienteNombre: resumenClientePOS().nombre,
 cajeroUsuario: usuarioActual?.id || usuarioActual?.usuario || "",
 cajeroNombre: usuarioActual?.nombre || usuarioActual?.usuario || "Administrador",
 recibido: montoRecibido,
 cambio,
 metodoPago: pago.metodoPago,
 productos: productosVenta,
 idempotencyKey,
 codigoPublico,
 errorServidor: respuesta.status
 });

 if (offline.offlineDisponible && offline.ok) {
 ventaRegistrada = {
 success: true,
 offline: true,
 eventId: offline.eventId
 };
 ventaOffline = true;
 } else {
 await alertaPOS("El servidor no pudo registrar la venta. No se imprimio ticket para evitar errores de inventario.", "Venta no registrada", "peligro");
 return;
 }
 }

 // La venta de este intento ya quedo confirmada o encolada offline --
 // la proxima vez que se llame a cobrar() es un cobro nuevo, le toca
 // su propia llave.
 idempotencyKeyVentaActual = null;
 codigoPublicoVentaActual = null;
 carritoRequiereFactura = false;

 if (!ventaRegistrada) {
 ventaRegistrada =
 await respuesta.json().catch(() => ({
 success: true
 }));
 }

 if (!ventaOffline && ventaRegistrada?.monedero) {
 monederoPOS.avisarResultado(ventaRegistrada.monedero, clienteVentaActual?.nombre);
 }

 if (!ventaOffline) {
 await registrarEventoDesktopPOS(
 "venta_creada",
 "venta",
 ventaRegistrada.ventaId || ventaRegistrada.historialId || "",
 {
 ventaId: ventaRegistrada.ventaId || null,
 historialId: ventaRegistrada.historialId || null,
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 clienteId: clienteVentaActual?.id || null,
 clienteNombre: resumenClientePOS().nombre,
 cajeroUsuario: usuarioActual?.id || usuarioActual?.usuario || "",
 cajeroNombre: usuarioActual?.nombre || usuarioActual?.usuario || "Administrador",
 recibido: montoRecibido,
 cambio,
 metodoPago: pago.metodoPago,
 productos: productosVenta,
 fechaServidor: ventaRegistrada.fecha || null
 }
 );
 }

 const cambioTexto =
 document.getElementById(
 "cambioTexto"
 );

if (cambioTexto) {

 cambioTexto.textContent =
 ventaOffline
 ? ` Venta offline guardada | Cambio: ${dinero(cambio)}`
 : ` Venta realizada | Cambio: ${dinero(cambio)}`;
}
const fecha =
 new Date()
 .toLocaleString(
 "es-MX"
 );
const folioTicket =
 ventaRegistrada?.folio || ventaRegistrada?.eventId || "";

const negocio =
 configuracionNegocio() || {};

const ticket = construirTicketVentaHTML({
 folio: folioTicket,
 fecha,
 cajero: usuarioActual?.nombre || "Administrador",
 cliente: resumenClientePOS().nombre,
 productos: productosVenta,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 total,
 metodoPago: pago.metodoPago,
 recibido: montoRecibido,
 cambio,
 ventaOffline,
 codigoPublico,
 pagos: pago.pagos || null,
 monedero: ventaRegistrada?.monedero || null
}, negocio, { tipo: "venta" });

// Sin impresora (ticket apagado en Configuracion): se ensena un QR grande para que el cliente vea su ticket en su celular.
if (typeof debeMostrarQrTicketPOS === "function" && debeMostrarQrTicketPOS(negocio) && codigoPublico) {
 await mostrarQrTicketPOS({ codigoPublico, folio: folioTicket, total, cambio, ventaOffline, imprimir: () => imprimirTicketPOS(ticket, null, { manual: true, abrirCajon: false }) });
}

// "Ticket: No" en la ventana de cobro: no se imprime, pero con efectivo el cajon abre igual.
let ticketEnviado = true;
if (pago.imprimirTicket === false) {
 abrirCajonSinTicketPOS(pago);
} else {
 ticketEnviado =
 await imprimirTicketPOS(ticket);
}

if (!ticketEnviado) {
 await alertaPOS(
 "La venta se registro, pero no se pudo abrir la impresion del ticket.",
 "Ticket no impreso",
 "alerta"
 );
}

if (ventaOffline) {
 await alertaPOS(
 "La venta quedo guardada en esta computadora y se sincronizara cuando vuelva el internet.",
 "Venta offline guardada",
 "exito"
 );
}

 const ventaDetalleId =
 ventaRegistrada?.historialId || ventaRegistrada?.ventaId || null;

 if (!ventaOffline && ventaDetalleId) {
  guardarUltimaVentaPOS({
   id: ventaDetalleId,
   folio: ventaRegistrada.folio,
   total,
   recibido: montoRecibido,
   cambio,
   fecha: ventaRegistrada.fecha || new Date().toISOString()
  });
 }

 if (typeof marcarCotizacionesVendidasPOS === "function") marcarCotizacionesVendidasPOS(carrito, ventaRegistrada?.historialId);
 carrito = [];
 descuentoCarrito = {
 tipo: "ninguno",
 valor: 0
};
 clienteVentaActual = null;
 metodoPagoSeleccionado = "efectivo";
 nivelPrecioActual = nivelPrecioPorDefectoDelNegocio();

 actualizarCarrito();
 actualizarClientePOS();

 if (ventaOffline) {
  descontarInventarioLocalPOS(productosVenta);
 } else {
  intentarRefrescarNubePOS(() => cargarProductos(), "productos");
  intentarRefrescarNubePOS(() => cargarHistorial(), "historial");
 }

 if (
 document.getElementById("pantallaReportes")?.style.display !== "none" &&
 typeof cargarReportesVentas === "function"
 ) {
  intentarRefrescarNubePOS(() => cargarReportesVentas(), "reportes de ventas");
 }

 if (typeof window.refrescarCaja7Metodos === "function") {
  intentarRefrescarNubePOS(() => window.refrescarCaja7Metodos(), "caja");
  }

 if (!ventaOffline && ventaDetalleId) {
  mostrarAccionesVentaCompletadaPOS({
   id: ventaDetalleId,
   folio: ventaRegistrada.folio,
   total,
   recibido: montoRecibido,
   cambio
  });
 }

 if (typeof enfocarBusquedaVentaRapida === "function") {
  enfocarBusquedaVentaRapida(true);
 }
}

async function cobrarCredito(total) {
 if (window.__cobrandoEnCursoPOS) return;

 window.__cobrandoEnCursoPOS = true;

 try {
 await cobrarCreditoInternoPOS(total);
 } finally {
 window.__cobrandoEnCursoPOS = false;
 }
}

async function cobrarCreditoInternoPOS(total) {
 if (!(await validarOperacionLicenciaNexoPOS("una venta a credito"))) return;

 const resumen =
 resumenCarritoPOS();

 total =
 resumen.total;

 if (carrito.length === 0 || total <= 0) {
 alert("Agrega productos al carrito.");
 return;
 }

 await intentarRefrescarNubePOS(() => cargarCreditos(), "clientes de credito");

 if (clientesCredito.length === 0) {
 alert("Primero registra un cliente de credito o conecta internet para cargar la lista.");
 return;
 }

 const clienteInicial =
 clienteVentaActual && Number(clienteVentaActual.id)
 ? clienteVentaActual
 : null;

 const opciones =
 clientesCredito.map(cliente => ({
 nombre: String(cliente.id),
 etiqueta: cliente.nombre,
 valor: String(cliente.id)
 }));

 const datos =
 await abrirFormularioCredito({
 titulo: "Venta a credito",
 subtitulo: clienteInicial ? clienteInicial.nombre : `Total ${dinero(total)}`,
 campos: [
 ...(clienteInicial ? [] : [{
 nombre: "clienteId",
 etiqueta: "Cliente",
 tipo: "select",
 opciones,
 requerido: true
 }]),
 {
 nombre: "concepto",
 etiqueta: "Concepto",
 valor: "Venta de productos"
 },
 {
 nombre: "montoPagado",
 etiqueta: `Pago de contado ahora (total ${dinero(total)})`,
 tipo: "number",
 placeholder: "0",
 valor: "0",
 min: 0
 }
 ]
 });

 if (!datos) return;

 const clienteId =
 clienteInicial ? Number(clienteInicial.id) : Number(datos.clienteId);

 const clienteSeleccionado =
 clienteInicial || clientesCredito.find(cliente => Number(cliente.id) === clienteId);

 const montoPagadoAhora =
 Math.max(0, Math.min(Number(datos.montoPagado || 0), total));

 const productos =
 productosCarritoAgrupados();

 let adminPin = null;

 if (descuentoRequierePinAdminPOS(resumen)) {
 const porcentaje =
 Math.round(porcentajeDescuentoPOS(resumen) * 100);

 adminPin =
 await pedirPinAdministradorParaDescuentoPOS(porcentaje);

 if (!adminPin) return;
 }

 if (!adminPin && limiteCreditoSeExcederiaPOS(clienteSeleccionado, total)) {
 adminPin =
 await pedirPinAdministradorParaLimiteCreditoPOS(clienteSeleccionado, total);

 if (!adminPin) return;
 }

 if (!adminPin) {
 const horaFin = turnoVencidoHoyPOS(usuarioActual);

 if (horaFin && await hayTurnoAbiertoCajaPOS()) {
 adminPin = await pedirPinAdministradorParaTurnoVencidoPOS(horaFin);
 if (!adminPin) return;
 }
 }

 if (!adminPin && typeof alcoholMotivoCobroPOS === "function") {
 // Venta de alcohol fuera del horario que el negocio configuro: pide el PIN de un administrador (alcohol-pos.js).
 const motivoAlcohol = await alcoholMotivoCobroPOS();

 if (motivoAlcohol) {
 adminPin = await pedirPinAlcoholPOS(motivoAlcohol);
 if (!adminPin) return;
 }
 }

 let respuesta;
 let creditoRegistrado = null;
 let creditoOffline = false;
 const conceptoCredito =
 datos.concepto || "Venta de productos";

 if (!idempotencyKeyCreditoActual) {
 idempotencyKeyCreditoActual =
 crearEventIdPOS("credito");
 }

 const idempotencyKey =
 idempotencyKeyCreditoActual;

 if (!codigoPublicoCreditoActual) {
 codigoPublicoCreditoActual =
 crearCodigoPublicoTicketPOS();
 }

 const codigoPublico =
 codigoPublicoCreditoActual;

 try {
 respuesta =
 await fetch(
 `/creditos/clientes/${clienteId}/cargos`,
 {
 method: "POST",
 headers: {
 "Content-Type": "application/json"
 },
 body: JSON.stringify({
 monto: total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 concepto: conceptoCredito,
 productos,
 idempotencyKey,
 codigoPublico,
 adminPin,
 requiereFactura: carritoRequiereFactura
 })
 }
 );
 } catch (error) {
 const offline =
 await registrarCreditoOfflineDesktopPOS({
 clienteId,
 clienteNombre: clienteSeleccionado?.nombre || "",
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 concepto: conceptoCredito,
 productos,
 idempotencyKey,
 codigoPublico,
 requiereFactura: carritoRequiereFactura,
 errorConexion: error.message
 });

 if (offline.offlineDisponible && offline.ok) {
 creditoRegistrado = {
 success: true,
 offline: true,
 eventId: offline.eventId
 };
 creditoOffline = true;
 } else {
 alert("No se pudo registrar la venta a credito");
 return;
 }
 }

 if (!creditoOffline && !respuesta.ok) {
 const cuerpoError =
 await respuesta.clone().json().catch(() => null);

 if (cuerpoError?.requierePinAdmin) {
 alert(cuerpoError.error || "PIN de administrador invalido para este descuento.");
 return;
 }

 // Igual que requierePinAdmin: exceder el limite de credito no es una
 // falla de red -- encolarlo dejaria pasar el cargo sin autorizacion
 // al sincronizar, porque /sync/push no vuelve a revisar el limite.
 if (cuerpoError?.requiereCajaDeHoy && typeof resolverCajaViejaPOS === "function") {
 resolverCajaViejaPOS(cuerpoError);
 return;
 }

 if (cuerpoError?.excedeLimiteCredito) {
 alert(cuerpoError.error || "Este cargo excede el limite de credito del cliente.");
 return;
 }

 if (cuerpoError?.requiereCerrarTurno) {
 alert(cuerpoError.error || "Tu turno termino. Cierra tu caja para seguir vendiendo.");
 return;
 }

 // Bug real encontrado en Ferreteria Olimpico: cualquier otro rechazo
 // 4xx (ej. "este cliente no acepto sus condiciones de credito", o
 // esta suspendido -- el caso real: 11 de sus 13 clientes de credito
 // nunca habian aceptado) caia aqui y se encolaba offline igual,
 // mostrando "guardado offline, se sincronizara" con internet real de
 // por medio. El motivo nunca era de conexion, asi que nunca se
 // arreglaba solo -- y al intentar sincronizar despues, /sync/push
 // vuelve a aplicar la MISMA validacion (aplicarCreditoCargoSync) y
 // vuelve a fallar, esta vez en silencio (el chip de sync solo dice
 // "La nube no confirmo el evento", sin el motivo real). Un 4xx es una
 // respuesta CIERTA del servidor: solo un 5xx (la nube realmente con
 // problemas) tiene sentido encolarlo para reintentar despues.
 if (respuesta.status < 500) {
 alert(cuerpoError?.error || "No se pudo registrar la venta a credito.");
 return;
 }

 const offline =
 await registrarCreditoOfflineDesktopPOS({
 clienteId,
 clienteNombre: clienteSeleccionado?.nombre || "",
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 concepto: conceptoCredito,
 productos,
 idempotencyKey,
 codigoPublico,
 errorServidor: respuesta.status
 });

 if (offline.offlineDisponible && offline.ok) {
 creditoRegistrado = {
 success: true,
 offline: true,
 eventId: offline.eventId
 };
 creditoOffline = true;
 } else {
 alert("No se pudo registrar la venta a credito");
 return;
 }
 }

 idempotencyKeyCreditoActual = null;
 codigoPublicoCreditoActual = null;
 carritoRequiereFactura = false;

 if (!creditoRegistrado) {
 creditoRegistrado =
 await respuesta.json().catch(() => ({
 success: true
 }));
 }

 if (!creditoOffline) {
 await registrarEventoDesktopPOS(
 "credito_cargo_creado",
 "credito",
 creditoRegistrado.movimiento?.id || clienteId,
 {
 clienteId,
 clienteNombre: clienteSeleccionado?.nombre || "",
 movimientoId: creditoRegistrado.movimiento?.id || null,
 referencia: creditoRegistrado.movimiento?.referencia || null,
 total,
 subtotal: resumen.subtotal,
 descuento: resumen.descuento,
 descuentoTipo: resumen.descuentoTipo,
 descuentoValor: resumen.descuentoValor,
 concepto: conceptoCredito,
 productos,
 fechaServidor: creditoRegistrado.movimiento?.fecha || null
 }
 );
 }

 // Cobro mixto: si dejo pago de contado al momento de la venta a
 // credito, se registra como abono aparte justo despues del cargo --
 // mismo efecto que hacerlo en 2 pasos desde Creditos, pero en un
 // solo flujo. Si esta venta se registro offline, el abono se omite
 // aqui (no hay endpoint offline para esto todavia) -- se puede
 // registrar despues desde Creditos cuando vuelva la conexion.
 if (!creditoOffline && montoPagadoAhora > 0) {
 try {
 const respuestaAbono =
 await fetch(
 `/creditos/clientes/${clienteId}/abonos`,
 {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 monto: montoPagadoAhora,
 concepto: "Pago al momento de la venta"
 })
 }
 );

 if (!respuestaAbono.ok) throw new Error("respuesta no exitosa");
 } catch (error) {
 alertaPOS(
 `La venta a credito se registro, pero no se pudo guardar el pago de ${dinero(montoPagadoAhora)}. Registralo a mano desde Creditos.`,
 "Pago no guardado",
 "alerta"
 );
 }
 }

 const fechaCredito =
 new Date().toLocaleString("es-MX");

 const ticketCredito = construirTicketVentaHTML({
  folio: creditoRegistrado.folio || creditoRegistrado.eventId || "",
  fecha: fechaCredito,
  cliente: clienteSeleccionado?.nombre || "Cliente",
  productos,
  subtotal: resumen.subtotal,
  descuento: resumen.descuento,
  total,
  abonoInmediato: !creditoOffline ? montoPagadoAhora : 0,
  ventaOffline: creditoOffline,
  codigoPublico
 }, configuracionNegocio() || {}, { tipo: "credito" });

 await imprimirTicketPOS(ticketCredito, null, { abrirCajon: false });

 if (typeof marcarCotizacionesVendidasPOS === "function") marcarCotizacionesVendidasPOS(carrito, creditoRegistrado?.historialId);
 carrito = [];
 descuentoCarrito = {
 tipo: "ninguno",
 valor: 0
};
 clienteVentaActual = null;
 metodoPagoSeleccionado = "efectivo";
 nivelPrecioActual = nivelPrecioPorDefectoDelNegocio();
 actualizarCarrito();
 actualizarClientePOS();

 if (creditoOffline) {
  descontarInventarioLocalPOS(productos);
  const deudor = clientesCredito.find(cliente => String(cliente.id) === String(clienteId));
  if (deudor) deudor.saldo = Number(deudor.saldo || 0) + Number(total || 0);
  await guardarCatalogosLocalesDesktopPOS();
 } else {
 await intentarRefrescarNubePOS(() => cargarProductos(), "productos");
 await intentarRefrescarNubePOS(() => cargarCreditos(), "creditos");
 await intentarRefrescarNubePOS(() => cargarHistorial(), "historial");
 }

 await alertaPOS(
 creditoOffline
 ? `Credito guardado offline para ${clienteSeleccionado?.nombre || "el cliente"} por ${dinero(total)}. Se sincronizara al volver el internet.`
 : `Venta a credito registrada para ${clienteSeleccionado?.nombre || "el cliente"} por ${dinero(total)}.`,
 creditoOffline ? "Credito offline guardado" : "Credito guardado",
 "exito"
 );

 if (typeof mostrarPuntoVenta === "function") {
  mostrarPuntoVenta();
 }

 if (typeof enfocarBusquedaVentaRapida === "function") {
  enfocarBusquedaVentaRapida(true);
 }
}

// Ctrl+Shift+A: abrir el cajon del dinero a mano (sin vender), para cuando
// no tienen la llave fisica del cajon. Pide confirmacion primero -- Enter
// confirma, Escape cancela, igual que el resto de los dialogos del sistema.
let cajonManualEnProceso = false;

async function abrirCajonManualPOS() {
 if (cajonManualEnProceso) return;

 cajonManualEnProceso = true;

 try {
 const confirmado =
 await confirmarPOS("¿Abrir el cajon del dinero?", "Abrir cajon", "info");

 if (!confirmado) return;

 if (!window.nexoDesktop || typeof window.nexoDesktop.openCashDrawer !== "function") {
 await alertaPOS(
 "Esta funcion solo esta disponible en la app de escritorio de Nexo, conectada a la impresora del cajon.",
 "No disponible",
 "alerta"
 );
 return;
 }

 const negocio =
 configuracionNegocio() || {};

 try {
 await window.nexoDesktop.openCashDrawer({
 printerName: negocio.impresoraNombre || ""
 });
 } catch (error) {
 await alertaPOS(error.message || "No se pudo abrir el cajon.", "Error", "alerta");
 }
 } finally {
 cajonManualEnProceso = false;
 }
}

(function instalarAtajoAbrirCajonPOS() {
 if (window.__atajoAbrirCajonPOS) return;
 window.__atajoAbrirCajonPOS = true;

 document.addEventListener("keydown", event => {
 if (!event.ctrlKey || !event.shiftKey) return;
 if (String(event.key || "").toLowerCase() !== "a") return;

 event.preventDefault();
 abrirCajonManualPOS();
 });
})();
