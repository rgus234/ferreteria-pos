/* Pantalla de configuracion de precios por proveedor: margen general (Fase 3),
   margenes por categoria/producto (Fase 4). Construida dinamicamente, mismo
   patron que asegurarPantallaRecepcion() en ferretero-flow.js. */

let estadoReglasPrecio = {
 proveedorSeleccionado: null,
 reglas: null
};

// Opcion especial del selector: la ganancia por categoria que vale para cualquier proveedor
// (antes era otra pantalla en Configuracion). Se usa cuando agregas un producto y solo sabes el costo.
const REGLAS_GENERALES = "__general__";

const MARGENES_RAPIDOS_PRECIO = [10, 15, 20, 25, 30, 40, 50];

const OPCIONES_REDONDEO_PRECIO = [
 { valor: "ninguno", etiqueta: "Sin redondeo" },
 { valor: "peso", etiqueta: "Al peso mas cercano" },
 { valor: "multiplo5", etiqueta: "Multiplos de $5" },
 { valor: "multiplo10", etiqueta: "Multiplos de $10" },
 { valor: "psicologico", etiqueta: "Precio psicologico" }
];

function asegurarPantallaReglasPrecios() {
 let pantalla =
 document.getElementById("pantallaReglasPrecios");

 if (pantalla) return pantalla;

 const main =
 document.querySelector("main.contenido") || document.getElementById("sistema");

 pantalla = document.createElement("section");
 pantalla.id = "pantallaReglasPrecios";
 pantalla.style.display = "none";

 pantalla.innerHTML = `
 <div class="reglas-precio-shell">
 <div class="reglas-precio-header">
 <div>
 <h2>Precios por proveedor</h2>
 <p>Cuánto ganas sobre el costo de cada proveedor. Nexo usa esto para sugerirte el precio de venta.</p>
 </div>
 <button type="button" onclick="mostrarProveedores()">Volver a Proveedores</button>
 </div>

 <div class="reglas-precio-selector">
 <label>
 Proveedor
 <select id="reglasPrecioProveedorSelect" onchange="seleccionarProveedorReglas(this.value)"></select>
 </label>
 </div>

 <div id="reglasPrecioContenido"></div>
 </div>
 `;

 main.appendChild(pantalla);
 return pantalla;
}

function listaNombresProveedoresDisponibles() {
 const vistos =
 new Map();

 const agregar = nombre => {
 const limpio =
 String(nombre || "").trim();

 if (!limpio) return;

 const clave =
 normalizarTexto(limpio);

 if (!vistos.has(clave)) vistos.set(clave, limpio);
 };

 (proveedores || []).forEach(p => agregar(p.nombre));

 if (typeof catalogosGuardados === "function") {
 catalogosGuardados().forEach(c => agregar(c.proveedor));
 }

 (todosProductos || []).forEach(p => agregar(p.proveedor));

 return [...vistos.values()].sort((a, b) => a.localeCompare(b, "es"));
}

async function mostrarReglasPrecios(proveedorInicial) {
 asegurarPantallaReglasPrecios();

 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();

 document.getElementById("pantallaReglasPrecios").style.display = "block";

 if (typeof actualizarModuloActivoPOS === "function") actualizarModuloActivoPOS("proveedores");

 if (typeof actualizarTopbarContexto === "function") {
 actualizarTopbarContexto(
 "Precios por proveedor",
 "Tu ganancia sobre el costo",
 "proveedores"
 );
 }

 if (!Array.isArray(proveedores) || !proveedores.length) {
 try {
 await cargarProveedores();
 } catch (error) {
 console.warn(error);
 }
 }

 const nombresProveedores =
 listaNombresProveedoresDisponibles();

 const select =
 document.getElementById("reglasPrecioProveedorSelect");

 select.innerHTML =
 `<option value="${REGLAS_GENERALES}">Cualquier proveedor (cuando solo sé el costo)</option>` +
 nombresProveedores.map(nombre => `
 <option value="${escaparPOS(nombre)}">${escaparPOS(nombre)}</option>
 `).join("");

 const proveedorDecodificado =
 proveedorInicial
 ? decodeURIComponent(proveedorInicial)
 : (nombresProveedores[0] || REGLAS_GENERALES);

 select.value = proveedorDecodificado;

 await seleccionarProveedorReglas(proveedorDecodificado);
}

async function mostrarReglasGenerales() {
 const contenedor = document.getElementById("reglasPrecioContenido");
 if (!contenedor) return;

 if (typeof cargarCategoriasNexo === "function" && !categoriasNexoArbol) {
  await cargarCategoriasNexo().catch(() => {});
 }

 try {
  const respuesta = await fetch("/margenes-categoria");
  const datos = await respuesta.json();
  estadoMargenesCategoria = { margenesCategoria: datos.margenesCategoria || {}, redondeo: datos.redondeo || "ninguno" };
 } catch (error) {
  estadoMargenesCategoria = { margenesCategoria: {}, redondeo: "ninguno" };
 }

 contenedor.innerHTML = `
 <p class="reglas-precio-ayuda">Cuando agregas un producto y solo sabes cuánto te costó, Nexo usa estas ganancias para sugerirte el precio, según su categoría. No importa de qué proveedor sea.</p>
 <div class="reglas-precio-seccion">
 <h3>Ganancia por categoría</h3>
 <p class="reglas-precio-ayuda">Si dejas una categoría vacía, no se sugiere precio para ella.</p>
 <div class="reglas-precio-categorias-tabla" id="margenCategoriaTabla"></div>
 </div>
 <div class="reglas-precio-seccion">
 <h3>Redondeo del precio</h3>
 <div class="reglas-precio-redondeo-opciones" id="margenCategoriaRedondeoOpciones"></div>
 </div>
 <div class="reglas-precio-acciones">
 <button type="button" class="btn-guardar-reglas-precio" onclick="guardarMargenesCategoria()">Guardar</button>
 </div>`;

 renderMargenesCategoria();
}

async function seleccionarProveedorReglas(proveedor) {
 if (!proveedor) return;

 estadoReglasPrecio.proveedorSeleccionado = proveedor;

 if (proveedor === REGLAS_GENERALES) {
  estadoReglasPrecio.reglas = null;
  await mostrarReglasGenerales();
  return;
 }

 const guardadas =
 await obtenerReglasPrecioProveedor(proveedor, true);

 estadoReglasPrecio.reglas =
 guardadas || {
 proveedor,
 margenGeneral: null,
 redondeo: "ninguno",
 margenesCategoria: {},
 margenesProducto: {},
 tramosDescuento: []
 };

 renderReglasPrecios();
}

function seleccionarMargenRapido(valor) {
 estadoReglasPrecio.reglas.margenGeneral = valor;
 renderReglasPrecios();
}

function actualizarMargenPersonalizado(valor) {
 estadoReglasPrecio.reglas.margenGeneral =
 valor === "" ? null : Number(valor);

 renderReglasPrecios();
}

function seleccionarRedondeoReglas(valor) {
 estadoReglasPrecio.reglas.redondeo = valor;
 renderReglasPrecios();
}

async function guardarReglasActuales() {
 try {
 await guardarReglasPrecioProveedor(estadoReglasPrecio.reglas);
 await alertaPOS("Reglas de precio guardadas.", "Precios por proveedor", "exito");
 } catch (error) {
 await alertaPOS("No se pudieron guardar las reglas de precio.", "Precios por proveedor", "peligro");
 }
}

function renderReglasPrecios() {
 const contenedor =
 document.getElementById("reglasPrecioContenido");

 if (!contenedor) return;

 const reglas =
 estadoReglasPrecio.reglas;

 if (!reglas) {
 contenedor.innerHTML = "";
 return;
 }

 contenedor.innerHTML = `
 <div class="reglas-precio-seccion">
 <h3>Mi ganancia sobre el costo</h3>
 <div class="reglas-precio-margenes-rapidos">
 ${MARGENES_RAPIDOS_PRECIO.map(valor => `
 <button type="button" class="${Number(reglas.margenGeneral) === valor ? "activo" : ""}" onclick="seleccionarMargenRapido(${valor})">
 ${valor}%
 </button>
 `).join("")}
 </div>
 <label class="reglas-precio-personalizado">
 Margen personalizado (%)
 <input type="number" step="0.01" min="0" value="${reglas.margenGeneral ?? ""}" oninput="actualizarMargenPersonalizado(this.value)" placeholder="Ej. 37.5">
 </label>
 </div>

 <div class="reglas-precio-seccion">
 <h3>Redondeo del precio</h3>
 <div class="reglas-precio-redondeo-opciones">
 ${OPCIONES_REDONDEO_PRECIO.map(opcion => `
 <button type="button" class="${reglas.redondeo === opcion.valor ? "activo" : ""}" onclick="seleccionarRedondeoReglas('${opcion.valor}')">
 ${opcion.etiqueta}
 </button>
 `).join("")}
 </div>
 </div>

 <div class="reglas-precio-ejemplo">${ejemploPrecioReglasHTML(reglas)}</div>

 <details class="reglas-precio-mas"${(Object.keys(reglas.margenesCategoria || {}).length || Object.keys(reglas.margenesProducto || {}).length || (reglas.tramosDescuento || []).length) ? " open" : ""}>
 <summary>Más opciones: ganancia distinta por categoría o producto, y descuentos por compra grande</summary>

 <div class="reglas-precio-seccion">
 <h3>Ganancia por categoría</h3>
 <p class="reglas-precio-ayuda">Si dejas una categoría vacía, usa la ganancia de arriba.</p>
 <div class="reglas-precio-categorias-tabla">
 ${nombresCategoriasProductos().map(nombre => {
 const clave = normalizarTexto(nombre);
 const valor = reglas.margenesCategoria?.[clave];
 return `
 <div class="reglas-precio-categoria-fila">
 <span>${escaparPOS(nombre)}</span>
 <input type="number" step="0.01" min="0" value="${valor ?? ""}" placeholder="General" onchange="actualizarMargenCategoria('${clave}', this.value)">
 </div>
 `;
 }).join("") || `<div class="reglas-precio-vacio">No hay categorias guardadas todavia.</div>`}
 </div>
 </div>

 <div class="reglas-precio-seccion">
 <h3>Ganancia por producto</h3>
 <p class="reglas-precio-ayuda">Gana sobre todo lo demás: ese producto siempre usa su propia ganancia.</p>
 <div class="reglas-precio-buscador-producto">
 <input type="text" id="buscarProductoMargenInput" placeholder="Buscar producto por nombre o codigo..." oninput="buscarProductoParaMargen(this.value)">
 <div id="resultadosBusquedaProductoMargen"></div>
 </div>
 <div class="reglas-precio-productos-tabla">
 ${filasMargenesProductoHTML(reglas)}
 </div>
 </div>

 <div class="reglas-precio-seccion">
 <h3>Descuento por compra grande</h3>
 <p class="reglas-precio-ayuda">Si el total de la factura entra en un rango, ese % se resta al costo antes de calcular tu precio de venta. Sin rangos, no hay descuento.</p>
 <div class="reglas-precio-tramos-tabla">
 ${(reglas.tramosDescuento || []).map((tramo, indice) => `
 <div class="reglas-precio-tramo-fila">
 <label>Desde $<input type="number" step="0.01" min="0" value="${tramo.desde ?? ""}" onchange="actualizarTramoDescuento(${indice}, 'desde', this.value)"></label>
 <label>Hasta $<input type="number" step="0.01" min="0" value="${tramo.hasta ?? ""}" placeholder="Sin tope" onchange="actualizarTramoDescuento(${indice}, 'hasta', this.value)"></label>
 <label>Descuento %<input type="number" step="0.01" min="0" value="${tramo.porcentaje ?? ""}" onchange="actualizarTramoDescuento(${indice}, 'porcentaje', this.value)"></label>
 <button type="button" onclick="quitarTramoDescuento(${indice})">Quitar</button>
 </div>
 `).join("") || `<div class="reglas-precio-vacio">Sin tramos configurados para este proveedor.</div>`}
 </div>
 <button type="button" class="reglas-precio-agregar-tramo" onclick="agregarTramoDescuento()">+ Agregar rango</button>
 </div>
 </details>

 <div class="reglas-precio-acciones">
 <button type="button" class="btn-guardar-reglas-precio" onclick="guardarReglasActuales()">
 Guardar reglas
 </button>
 </div>
 `;
}

// Ejemplo en vivo: con el margen y el redondeo elegidos, cuanto costaria vender algo que te cuesta $100.
function ejemploPrecioReglasHTML(reglas) {
 const margen = reglas.margenGeneral;
 if (margen === null || margen === undefined || margen === "" || isNaN(Number(margen))) {
  return "Elige una ganancia arriba y aquí verás un ejemplo.";
 }
 const bruto = 100 * (1 + Number(margen) / 100);
 const final = typeof aplicarRedondeo === "function" ? aplicarRedondeo(bruto, reglas.redondeo || "ninguno") : bruto;
 return `Ejemplo: algo que te cuesta <b>$100.00</b> lo venderías en <b>$${Number(final).toFixed(2)}</b>.`;
}

function agregarTramoDescuento() {
 if (!estadoReglasPrecio.reglas.tramosDescuento) estadoReglasPrecio.reglas.tramosDescuento = [];

 estadoReglasPrecio.reglas.tramosDescuento.push({ desde: 0, hasta: null, porcentaje: 0 });
 renderReglasPrecios();
}

function actualizarTramoDescuento(indice, campo, valor) {
 const tramo = estadoReglasPrecio.reglas.tramosDescuento?.[indice];
 if (!tramo) return;

 if (campo === "hasta" && valor === "") {
 tramo.hasta = null;
 } else {
 tramo[campo] = Number(valor) || 0;
 }
}

function quitarTramoDescuento(indice) {
 if (!estadoReglasPrecio.reglas.tramosDescuento) return;

 estadoReglasPrecio.reglas.tramosDescuento.splice(indice, 1);
 renderReglasPrecios();
}

function filasMargenesProductoHTML(reglas) {
 const entradas =
 Object.entries(reglas.margenesProducto || {});

 if (!entradas.length) {
 return `<div class="reglas-precio-vacio">Sin productos con margen personalizado.</div>`;
 }

 return entradas.map(([codigo, margen]) => {
 const producto =
 todosProductos.find(p => normalizarCodigo(p.codigo) === codigo);

 const nombre =
 producto?.nombre || codigo;

 return `
 <div class="reglas-precio-producto-fila">
 <span>${escaparPOS(nombre)} <small>${escaparPOS(codigo)}</small></span>
 <input type="number" step="0.01" min="0" value="${margen}" onchange="actualizarMargenProductoOverride('${codigo}', this.value)">
 <button type="button" onclick="quitarMargenProductoOverride('${codigo}')">Quitar</button>
 </div>
 `;
 }).join("");
}

function actualizarMargenCategoria(clave, valor) {
 if (!estadoReglasPrecio.reglas.margenesCategoria) estadoReglasPrecio.reglas.margenesCategoria = {};

 if (valor === "" || valor === null || valor === undefined) {
 delete estadoReglasPrecio.reglas.margenesCategoria[clave];
 } else {
 estadoReglasPrecio.reglas.margenesCategoria[clave] = Number(valor);
 }
}

function buscarProductoParaMargen(texto) {
 const contenedor =
 document.getElementById("resultadosBusquedaProductoMargen");

 if (!contenedor) return;

 const limpio =
 String(texto || "").trim();

 if (!limpio) {
 contenedor.innerHTML = "";
 return;
 }

 const textoNormalizado =
 normalizarTexto(limpio);

 const codigoNormalizado =
 normalizarCodigo(limpio);

 const resultados =
 (todosProductos || [])
 .filter(p =>
 normalizarTexto(p.nombre || "").includes(textoNormalizado) ||
 (codigoNormalizado && normalizarCodigo(p.codigo || "").includes(codigoNormalizado))
 )
 .slice(0, 8);

 if (!resultados.length) {
 contenedor.innerHTML = `<div class="reglas-precio-vacio">Sin resultados para "${escaparPOS(limpio)}"</div>`;
 return;
 }

 contenedor.innerHTML =
 resultados.map(p => `
 <div class="reglas-precio-producto-resultado">
 <span>${escaparPOS(p.nombre)} <small>${escaparPOS(p.codigo || "")}</small></span>
 <button type="button" onclick="agregarOverrideProducto('${normalizarCodigo(p.codigo || "")}')">
 Agregar
 </button>
 </div>
 `).join("");
}

function agregarOverrideProducto(codigo) {
 if (!codigo) return;

 if (!estadoReglasPrecio.reglas.margenesProducto) estadoReglasPrecio.reglas.margenesProducto = {};

 if (estadoReglasPrecio.reglas.margenesProducto[codigo] == null) {
 estadoReglasPrecio.reglas.margenesProducto[codigo] = 0;
 }

 const buscador =
 document.getElementById("buscarProductoMargenInput");

 if (buscador) buscador.value = "";

 document.getElementById("resultadosBusquedaProductoMargen").innerHTML = "";

 renderReglasPrecios();
}

function actualizarMargenProductoOverride(codigo, valor) {
 if (!estadoReglasPrecio.reglas.margenesProducto) estadoReglasPrecio.reglas.margenesProducto = {};

 estadoReglasPrecio.reglas.margenesProducto[codigo] =
 valor === "" ? 0 : Number(valor);
}

function quitarMargenProductoOverride(codigo) {
 if (estadoReglasPrecio.reglas.margenesProducto) {
 delete estadoReglasPrecio.reglas.margenesProducto[codigo];
 }

 renderReglasPrecios();
}
