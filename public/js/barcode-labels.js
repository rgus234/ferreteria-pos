// Editor de codigos de barras / etiquetas -- asistente guiado de 4
// etapas (Seleccionar productos / Disenar etiquetas / Vista previa /
// Imprimir). Reusa /listas-producto tal cual para guardar/cargar la
// lista de productos a imprimir, y /etiquetas-plantillas para guardar
// disenos reutilizables.
//
// Decision de arquitectura: itemsCodigosBarras solo guarda
// {productoId, cantidad} -- nunca nombre/marca/categoria/codigo/precio.
// Todo campo de presentacion se resuelve SIEMPRE contra el cache
// global todosProductos al momento de renderizar (productoParaEtiqueta).
// Esto evita que una lista cargada muestre datos viejos o vacios, y
// evita tener que mutar los items cuando algo cambia en el producto
// (ej. al generar su codigo interno).

let itemsCodigosBarras = [];
let disenoActualEtiquetas = null;
let tamanoPapelActual = null;
let plantillasEtiquetasGuardadas = [];
let listasGuardadasEtiquetasCache = [];
let vistaCategoriaEtiquetas = null;
let indiceArrastradoEtiqueta = null;

let etapaActualEtiquetas = 0;
let etapaMaximaAlcanzadaEtiquetas = 0;
let modoCatalogoEtiquetas = "vacio"; // "vacio" | "busqueda" | "categoria"
let busquedaEtiquetaTextoActual = "";
let etiquetaBusquedaTimeout = null;

// Secciones de la hoja (ver etiquetas-secciones.js): por que separar y si cada seccion va en hoja nueva.
let agrupacionEtiquetas = (() => {
 try {
 const guardada = JSON.parse(localStorage.getItem("nexo_etiquetas_secciones") || "null");
 if (guardada && typeof guardada.por === "string") return { por: guardada.por, hojaNueva: Boolean(guardada.hojaNueva) };
 } catch (error) { /* sin almacenamiento: se usa el valor por defecto */ }
 return { por: "ninguno", hojaNueva: false };
})();

let vistaPreviaEtiquetasPaginas = [];
let paginaVistaPreviaActual = 0;
let zoomVistaPreviaEtiquetas = 1;

const PLANTILLAS_ETIQUETAS_POR_DEFECTO = [
 { nombre: "Pequeña", anchoMm: 40, altoMm: 20, columnas: 4, margenMm: 5, espaciadoMm: 2, mostrarNombre: true, mostrarCodigoBarras: true, mostrarNumeroCodigo: false, mostrarPrecio: false, mostrarMarca: false, mostrarCategoria: false },
 { nombre: "Precio + código", anchoMm: 50, altoMm: 25, columnas: 3, margenMm: 5, espaciadoMm: 3, mostrarNombre: true, mostrarCodigoBarras: true, mostrarNumeroCodigo: true, mostrarPrecio: true, mostrarMarca: false, mostrarCategoria: false },
 { nombre: "Grande", anchoMm: 70, altoMm: 40, columnas: 2, margenMm: 8, espaciadoMm: 4, mostrarNombre: true, mostrarCodigoBarras: true, mostrarNumeroCodigo: true, mostrarPrecio: true, mostrarMarca: true, mostrarCategoria: true },
 { nombre: "Solo código", anchoMm: 40, altoMm: 20, columnas: 4, margenMm: 5, espaciadoMm: 2, mostrarNombre: false, mostrarCodigoBarras: true, mostrarNumeroCodigo: true, mostrarPrecio: false, mostrarMarca: false, mostrarCategoria: false },
 { nombre: "Anaquel", anchoMm: 60, altoMm: 30, columnas: 3, margenMm: 5, espaciadoMm: 3, mostrarNombre: true, mostrarCodigoBarras: true, mostrarNumeroCodigo: true, mostrarPrecio: true, mostrarMarca: false, mostrarCategoria: false }
];

const TAMANOS_PAPEL_ETIQUETAS = [
 { nombre: "A4", anchoMm: 210, altoMm: 297 },
 { nombre: "Carta", anchoMm: 216, altoMm: 279 },
 { nombre: "Rollo continuo", anchoMm: 58, altoMm: null },
 // Brother QL y parecidas con cinta continua: cada etiqueta es una pagina de su alto, para que corte al terminar y no gaste tira.
 { nombre: "Etiquetadora 62 mm", anchoMm: 62, altoMm: null }
];

const ETAPAS_ETIQUETAS = [
 { titulo: "Seleccionar" },
 { titulo: "Diseñar" },
 { titulo: "Vista previa" },
 { titulo: "Imprimir" }
];

const ETIQUETAS_TEXTO_SIGUIENTE = [
 "Continuar → Diseñar etiquetas",
 "Continuar → Vista previa",
 "Continuar → Imprimir"
];

// Campos "de aspecto" de una plantilla -- deliberadamente sin .nombre,
// para que comparar contra los presets no dependa de como se llame el
// diseno actual (ver renderPlantillasPredisenoEtiquetas).
const CAMPOS_DISENO_ETIQUETA = [
 "anchoMm", "altoMm", "columnas", "margenMm", "espaciadoMm",
 "mostrarNombre", "mostrarCodigoBarras", "mostrarNumeroCodigo",
 "mostrarPrecio", "mostrarMarca", "mostrarCategoria"
];

const ITEM_EJEMPLO_PLANTILLA_ETIQUETA = {
 nombre: "Producto de ejemplo", codigo: "7501234567890", precio: 99.5, marca: "Marca", categoria: "Categoría"
};

// 1mm = 96/25.4 px (conversion estandar del navegador para unidades CSS
// en mm). La mini-preview de cada plantilla debe caber en el mismo
// recuadro sin importar su tamano real -- Grande (70x40mm) y Pequeña
// (40x20mm) no pueden compartir una sola escala fija sin que la mas
// grande se desborde de su tarjeta.
const MM_A_PX_MINIATURA = 96 / 25.4;

function estiloMiniaturaEtiqueta(plantilla, anchoObjetivoPx = 92, altoObjetivoPx = 50) {
 const anchoRealPx = plantilla.anchoMm * MM_A_PX_MINIATURA;
 const altoRealPx = plantilla.altoMm * MM_A_PX_MINIATURA;
 const escala = Math.min(anchoObjetivoPx / anchoRealPx, altoObjetivoPx / altoRealPx, 1);

 return `transform:scale(${escala.toFixed(3)});`;
}

// --- Entrada ---

function crearItemEtiqueta(productoId, cantidad) {
 return { productoId: Number(productoId), cantidad: cantidad > 0 ? cantidad : 1 };
}

function productoParaEtiqueta(productoId) {
 if (productosForzadosEtiquetas) return productosForzadosEtiquetas.find(producto => producto.id === Number(productoId)) || null;
 return (typeof todosProductos !== "undefined" ? todosProductos : [])
 .find(producto => Number(producto.id) === Number(productoId)) || null;
}

function totalEtiquetasEnLista() {
 return itemsCodigosBarras.reduce((total, item) => total + (item.cantidad || 0), 0);
}

// Se llama despues de cualquier cambio a itemsCodigosBarras hecho desde
// la Etapa 1 -- refresca solo los sub-contenedores relevantes, nunca
// toda la etapa (perderia el foco del buscador mientras se escribe).
function refrescarSeleccionEtiquetas() {
 renderMiListaEtiquetas();
 renderCatalogoAreaEtiquetas();
}

async function mostrarCodigosBarras(opciones = {}) {
 if (typeof ocultarPantallasPrincipales === "function") {
 ocultarPantallasPrincipales();
 }

 const pantalla =
 document.getElementById("pantallaCodigosBarras");

 if (!pantalla) return;

 pantalla.style.display = "block";

 if (typeof actualizarTopbarContexto === "function") {
 actualizarTopbarContexto("Códigos de barras", "Arma tu lista y diseña la hoja de etiquetas", "codigos-barras");
 }

 const nuevos = (opciones.productosIniciales || [])
 .filter(producto => producto && producto.id != null)
 .map(producto => crearItemEtiqueta(producto.id, 1));
 const seguir = !nuevos.length && itemsCodigosBarras.some(item => productoParaEtiqueta(item.productoId));
 const etapaPrevia = seguir ? etapaActualEtiquetas : 0;

 if (!seguir) {
 itemsCodigosBarras = nuevos;
 const recordado = leerDisenoEtiquetasEquipo();
 disenoActualEtiquetas = recordado ? recordado.diseno : { ...PLANTILLAS_ETIQUETAS_POR_DEFECTO[1] };
 tamanoPapelActual = recordado ? recordado.papel : { ...(disenoEtiquetaSimple() ? TAMANOS_PAPEL_ETIQUETAS[3] : TAMANOS_PAPEL_ETIQUETAS[0]) };
 prepararLogoEtiqueta();
 }
 vistaCategoriaEtiquetas = null;
 modoCatalogoEtiquetas = "vacio";
 busquedaEtiquetaTextoActual = "";
 etapaActualEtiquetas = 0;
 etapaMaximaAlcanzadaEtiquetas = 0;
 plantillasEtiquetasGuardadas = [];
 listasGuardadasEtiquetasCache = [];
 vistaPreviaEtiquetasPaginas = [];
 paginaVistaPreviaActual = 0;
 zoomVistaPreviaEtiquetas = 1;

 pantalla.innerHTML = plantillaHtmlEsqueletoWizardEtiquetas();

 cargarListasGuardadasEtiquetas();
 cargarPlantillasEtiquetas();

 cambiarEtapaEtiquetas(etapaPrevia);
}

// La flecha "‹ Inventario" de arriba regresa un paso mientras no se este en el primero.
if (typeof document !== "undefined" && document.addEventListener) {
 document.addEventListener("click", evento => {
 const pantalla = document.getElementById("pantallaCodigosBarras");
 if (!evento.target.closest?.("#msVolver button") || !pantalla || pantalla.style.display === "none" || etapaActualEtiquetas === 0) return;
 evento.stopPropagation();
 retrocederEtapaEtiquetas();
 }, true);
}

// --- Esqueleto del wizard ---

function plantillaHtmlEsqueletoWizardEtiquetas() {
 return `
 <div class="etiqueta-wizard-shell">
 <div class="etiqueta-wizard-header">
 <div>
 <h2>Códigos de barras</h2>
 <p>Arma tu lista, diseña tus etiquetas e imprime en minutos.</p>
 </div>
 <button type="button" class="etl-entrada" onclick="abrirEtiquetaSoloLogo()">Solo logo</button>
 <div class="etiqueta-wizard-dots">
 ${ETAPAS_ETIQUETAS.map((etapa, indice) => `
 <button type="button" class="etiqueta-dot" data-etiqueta-dot="${indice}" onclick="irEtapaEtiquetasSiValida(${indice})">
 <span class="etiqueta-dot-num">${indice + 1}</span>
 <span class="etiqueta-dot-label">${escaparPOS(etapa.titulo)}</span>
 </button>
 `).join("")}
 </div>
 </div>

 <section data-etiqueta-etapa="0" class="etiqueta-etapa"></section>
 <section data-etiqueta-etapa="1" class="etiqueta-etapa" hidden></section>
 <section data-etiqueta-etapa="2" class="etiqueta-etapa" hidden></section>
 <section data-etiqueta-etapa="3" class="etiqueta-etapa" hidden></section>

 <div class="etiqueta-wizard-nav">
 <button type="button" id="etiquetaNavAtras" class="btn-encargo-secundario" onclick="retrocederEtapaEtiquetas()">&larr; Atrás</button>
 <button type="button" id="etiquetaNavSiguiente" class="btn-encargo-primario" onclick="avanzarEtapaEtiquetas()">Continuar</button>
 </div>
 </div>
 `;
}

// La barra Atras / Continuar se pega al borde de abajo de la pantalla: la pagina tiene un margen abajo y,
// sin esto, la barra se quedaba arriba de ese margen y parecia flotar con contenido debajo.
function ajustarBarraNavEtiquetas() {
 const nav = document.querySelector("#pantallaCodigosBarras .etiqueta-wizard-nav");
 if (!nav) return;

 let contenedor = nav.parentElement;
 while (contenedor && contenedor !== document.body) {
  if (/(auto|scroll)/.test(getComputedStyle(contenedor).overflowY)) break;
  contenedor = contenedor.parentElement;
 }
 if (!contenedor || contenedor === document.body) { nav.style.bottom = "0"; return; }

 const estilo = getComputedStyle(contenedor);
 const abajo = parseFloat(estilo.paddingBottom) || 0;
 const izquierda = parseFloat(estilo.paddingLeft) || 0;
 const derecha = parseFloat(estilo.paddingRight) || 0;

 nav.style.bottom = "-" + abajo + "px";
 nav.style.marginLeft = "-" + izquierda + "px";
 nav.style.marginRight = "-" + derecha + "px";
 nav.style.paddingLeft = izquierda + "px";
 nav.style.paddingRight = (derecha + 84) + "px"; // deja libre la mascota de Nexo
}

window.addEventListener("resize", ajustarBarraNavEtiquetas);

function cambiarEtapaEtiquetas(etapa) {
 const secciones =
 Array.from(document.querySelectorAll('#pantallaCodigosBarras [data-etiqueta-etapa]'));

 if (!secciones.length) return;

 etapaActualEtiquetas = Math.max(0, Math.min(etapa, secciones.length - 1));
 etapaMaximaAlcanzadaEtiquetas = Math.max(etapaMaximaAlcanzadaEtiquetas, etapaActualEtiquetas);

 secciones.forEach(seccion => {
 seccion.hidden = Number(seccion.dataset.etiquetaEtapa) !== etapaActualEtiquetas;
 });

 ajustarBarraNavEtiquetas();

 document.querySelectorAll('#pantallaCodigosBarras [data-etiqueta-dot]').forEach(boton => {
 const indice = Number(boton.dataset.etiquetaDot);
 boton.classList.toggle("activa", indice === etapaActualEtiquetas);
 boton.classList.toggle("completada", indice < etapaActualEtiquetas);
 });

 const botonAtras = document.getElementById("etiquetaNavAtras");
 const botonSiguiente = document.getElementById("etiquetaNavSiguiente");

 if (botonAtras) botonAtras.style.visibility = etapaActualEtiquetas === 0 ? "hidden" : "visible";

 if (botonSiguiente) {
 const esUltimaEtapa = etapaActualEtiquetas === secciones.length - 1;
 botonSiguiente.style.display = esUltimaEtapa ? "none" : "inline-flex";
 botonSiguiente.textContent = ETIQUETAS_TEXTO_SIGUIENTE[etapaActualEtiquetas] || "Continuar";
 }

 if (etapaActualEtiquetas === 0) renderEtapaSeleccionProductos();
 else if (etapaActualEtiquetas === 1) renderEtapaDisenoEtiquetas();
 else if (etapaActualEtiquetas === 2) renderEtapaVistaPreviaEtiquetas();
 else if (etapaActualEtiquetas === 3) renderEtapaImprimirEtiquetas();
}

function validarAvanceEtiquetas(etapaOrigen) {
 if (etapaOrigen === 0 && itemsCodigosBarras.length === 0) {
 alertaPOS("Agrega al menos un producto a tu lista antes de continuar.", "Lista vacía", "alerta");
 return false;
 }

 return true;
}

function avanzarEtapaEtiquetas() {
 if (!validarAvanceEtiquetas(etapaActualEtiquetas)) return;
 cambiarEtapaEtiquetas(etapaActualEtiquetas + 1);
}

function retrocederEtapaEtiquetas() {
 cambiarEtapaEtiquetas(etapaActualEtiquetas - 1);
}

function irEtapaEtiquetasSiValida(etapaDestino) {
 if (etapaDestino <= etapaMaximaAlcanzadaEtiquetas) {
 cambiarEtapaEtiquetas(etapaDestino);
 return;
 }

 if (etapaDestino === etapaActualEtiquetas + 1) {
 avanzarEtapaEtiquetas();
 }
}

// =====================================================================
// ETAPA 1 -- Seleccionar productos
// =====================================================================

function renderEtapaSeleccionProductos() {
 const seccion =
 document.querySelector('#pantallaCodigosBarras [data-etiqueta-etapa="0"]');

 if (!seccion) return;

 seccion.innerHTML = `
 ${barraRecibeEtiquetasHtml()}
 <div class="etiqueta-selector-grid">
 <div class="etiqueta-selector-catalogo">
 <div class="etiqueta-buscador-hero">
 <span class="etiqueta-buscador-icono">${iconoUISVG("search")}</span>
 <input type="text" id="etiquetaBuscadorInput" placeholder="Busca por nombre, código, SKU o marca..." oninput="programarBusquedaEtiqueta(this.value)">
 <button type="button" class="etiqueta-explorar-toggle" onclick="alternarCategoriasEtiquetas()">${iconoUISVG("grid")} Explorar por categoría</button>
 </div>
 <div id="etiquetaCatalogoArea" class="etiqueta-catalogo-area"></div>
 </div>

 <aside class="etiqueta-mi-lista-panel">
 <div class="etiqueta-mi-lista-header">
 <h3>Mi lista de impresión</h3>
 <p id="etiquetaMiListaResumen"></p>
 </div>
 <div id="etiquetaMiListaItems" class="etiqueta-mi-lista-items"></div>
 <div class="etiqueta-mi-lista-acciones">
 <button type="button" class="btn-encargo-secundario" onclick="document.getElementById('etiquetaBuscadorInput')?.focus()">+ Agregar más</button>
 <button type="button" class="etiqueta-btn-vaciar" onclick="vaciarListaEtiquetas()">Vaciar lista</button>
 </div>
 <div class="etiqueta-guardar-fila">
 <label>Guardar esta selección como lista
 <input id="etiquetaGuardarListaNombre" placeholder="Nombre (opcional)">
 </label>
 <button type="button" class="btn-encargo-secundario" onclick="guardarListaDesdeEtiquetas()">Guardar</button>
 </div>
 <div class="etiqueta-mis-listas-bloque">
 <h4>Mis listas</h4>
 <div id="etiquetaMisListasChips" class="etiqueta-mis-listas-chips">
 <p class="encargo-items-vacio">Cargando...</p>
 </div>
 </div>
 </aside>
 </div>
 `;

 renderCatalogoAreaEtiquetas();
 renderMiListaEtiquetas();
 renderChipsListasGuardadasEtiquetas();
}

// --- Buscador ---

function programarBusquedaEtiqueta(texto) {
 clearTimeout(etiquetaBusquedaTimeout);
 etiquetaBusquedaTimeout = setTimeout(() => ejecutarBusquedaEtiqueta(texto), 280);
}

function ejecutarBusquedaEtiqueta(texto) {
 busquedaEtiquetaTextoActual = String(texto || "").trim();
 modoCatalogoEtiquetas = busquedaEtiquetaTextoActual ? "busqueda" : "vacio";
 renderCatalogoAreaEtiquetas();
}

function productoCoincideConBusquedaEtiqueta(producto, texto) {
 if (!texto) return true;

 const buscado = texto.toLowerCase();

 if (String(producto.nombre || "").toLowerCase().includes(buscado)) return true;
 if (String(producto.codigo || "").toLowerCase().includes(buscado)) return true;
 if (String(producto.categoria || "").toLowerCase().includes(buscado)) return true;
 if (String(producto.marca || "").toLowerCase().includes(buscado)) return true;

 if (Array.isArray(producto.codigos_relacionados)) {
 return producto.codigos_relacionados.some(item =>
 String(item?.codigo || "").toLowerCase().includes(buscado)
 );
 }

 return false;
}

async function renderCatalogoAreaEtiquetas() {
 const area =
 document.getElementById("etiquetaCatalogoArea");

 if (!area) return;

 const botonExplorar =
 document.querySelector(".etiqueta-explorar-toggle");

 if (botonExplorar) botonExplorar.classList.toggle("activo", modoCatalogoEtiquetas === "categoria");

 if (modoCatalogoEtiquetas === "categoria") {
 area.innerHTML = `<div id="etiquetaCategoriasPanel"></div>`;
 await renderCategoriasEtiquetas();
 return;
 }

 if (modoCatalogoEtiquetas === "busqueda") {
 const resultados =
 (typeof todosProductos !== "undefined" ? todosProductos : [])
 .filter(producto => productoCoincideConBusquedaEtiqueta(producto, busquedaEtiquetaTextoActual))
 .slice(0, 60);

 area.innerHTML = resultados.length
 ? `<div class="etiqueta-productos-grid">${resultados.map(producto => tarjetaProductoEtiquetaHtml(producto, { ampliable: true })).join("")}</div>`
 : `<p class="encargo-items-vacio">No encontramos productos que coincidan con "${escaparPOS(busquedaEtiquetaTextoActual)}".</p>`;
 return;
 }

 area.innerHTML = `
 <div class="etiqueta-catalogo-vacio">
 <span class="etiqueta-catalogo-vacio-icono">${iconoUISVG("search")}</span>
 <p>Busca un producto arriba o explora por categoría para empezar a armar tu lista.</p>
 </div>
 `;
}

function tarjetaProductoEtiquetaHtml(producto, opciones = {}) {
 const item =
 itemsCodigosBarras.find(i => Number(i.productoId) === Number(producto.id));

 const cantidadEnLista =
 item?.cantidad || 0;

 const metaTexto =
 [producto.marca, producto.categoria].filter(Boolean).map(escaparPOS).join(" &middot; ");

 return `
 <div class="etiqueta-producto-card ${cantidadEnLista ? "en-lista" : ""}">
 <div class="etiqueta-producto-card-img">${miniaturaProducto(producto, "etiqueta-producto-card-img-el", { ampliable: Boolean(opciones.ampliable) })}</div>
 <div class="etiqueta-producto-card-cuerpo">
 <strong class="etiqueta-producto-card-nombre">${escaparPOS(producto.nombre || "")}</strong>
 ${metaTexto ? `<span class="etiqueta-producto-card-meta">${metaTexto}</span>` : ""}
 <span class="etiqueta-producto-card-codigo">${producto.codigo ? escaparPOS(producto.codigo) : "Sin código"}</span>
 <span class="etiqueta-producto-card-precio">${typeof dinero === "function" ? dinero(producto.precio || 0) : producto.precio}</span>
 </div>
 <div class="etiqueta-producto-card-accion">
 ${cantidadEnLista
 ? `<div class="etiqueta-stepper">
 <button type="button" onclick="restarCantidadProductoEtiqueta(${producto.id})">&minus;</button>
 <span>${cantidadEnLista}</span>
 <button type="button" onclick="sumarCantidadProductoEtiqueta(${producto.id})">+</button>
 </div>`
 : `<button type="button" class="btn-encargo-agregar etiqueta-btn-agregar-card" onclick="sumarCantidadProductoEtiqueta(${producto.id})">+ Agregar</button>`}
 </div>
 </div>
 `;
}

function sumarCantidadProductoEtiqueta(productoId) {
 const item =
 itemsCodigosBarras.find(i => Number(i.productoId) === Number(productoId));

 if (item) item.cantidad += 1;
 else itemsCodigosBarras.push(crearItemEtiqueta(productoId, 1));

 refrescarSeleccionEtiquetas();
}

function restarCantidadProductoEtiqueta(productoId) {
 const indice =
 itemsCodigosBarras.findIndex(i => Number(i.productoId) === Number(productoId));

 if (indice === -1) return;

 if (itemsCodigosBarras[indice].cantidad <= 1) {
 itemsCodigosBarras.splice(indice, 1);
 } else {
 itemsCodigosBarras[indice].cantidad -= 1;
 }

 refrescarSeleccionEtiquetas();
}

// --- Explorar por categoria (departamentos -> subcategorias -> productos) ---

function alternarCategoriasEtiquetas() {
 modoCatalogoEtiquetas =
 modoCatalogoEtiquetas === "categoria"
 ? (busquedaEtiquetaTextoActual ? "busqueda" : "vacio")
 : "categoria";

 if (modoCatalogoEtiquetas === "categoria") vistaCategoriaEtiquetas = null;

 renderCatalogoAreaEtiquetas();
}

async function renderCategoriasEtiquetas() {
 const panel =
 document.getElementById("etiquetaCategoriasPanel");

 if (!panel) return;

 if (typeof cargarGirosYCategoriasNexo === "function") {
 await cargarGirosYCategoriasNexo();
 }

 if (!vistaCategoriaEtiquetas) {
 renderCategoriasEtiquetasDepartamentos(panel);
 } else if (!vistaCategoriaEtiquetas.subcategoria) {
 renderCategoriasEtiquetasSubcategorias(panel);
 } else {
 renderCategoriasEtiquetasProductos(panel);
 }
}

function renderCategoriasEtiquetasDepartamentos(panel) {
 const nodos =
 typeof nodosCategoriasInventario === "function" ? nodosCategoriasInventario() : [];

 if (nodos.length === 0) {
 panel.innerHTML = `<p class="encargo-items-vacio">Este negocio todavía no tiene categorías con productos.</p>`;
 return;
 }

 panel._nodosCategoriasEtiquetas = nodos;

 panel.innerHTML = `
 <div class="etiqueta-categorias-grid">
 ${nodos.map((nodo, indice) => `
 <button type="button" class="categoria-card" onclick="abrirDepartamentoEtiquetas(${indice})">
 <span class="categoria-card-icono">${typeof iconoUISVG === "function" ? iconoUISVG(nodo.tipo === "departamento" ? "toolbox" : "tag") : ""}</span>
 <span class="categoria-card-texto"><strong>${escaparPOS(nodo.nombre)}</strong></span>
 </button>
 `).join("")}
 </div>
 `;
}

function abrirDepartamentoEtiquetas(indice) {
 const panel =
 document.getElementById("etiquetaCategoriasPanel");

 const nodo =
 panel?._nodosCategoriasEtiquetas?.[indice];

 if (!nodo) return;

 if (nodo.tipo === "departamento" && (nodo.subcategorias || []).length > 0) {
 vistaCategoriaEtiquetas = { departamento: nodo.nombre, subcategorias: nodo.subcategorias };
 } else {
 vistaCategoriaEtiquetas = { departamento: nodo.nombre, subcategoria: nodo.nombre };
 }

 renderCategoriasEtiquetas();
}

function renderCategoriasEtiquetasSubcategorias(panel) {
 const { departamento, subcategorias } = vistaCategoriaEtiquetas;

 panel.innerHTML = `
 <button type="button" class="btn-encargo-secundario" onclick="volverDepartamentosEtiquetas()">&larr; ${escaparPOS(departamento)}</button>
 <div class="etiqueta-categorias-grid">
 ${subcategorias.map(sub => `
 <button type="button" class="categoria-card" onclick="abrirSubcategoriaEtiquetas('${String(sub.nombre).replace(/'/g, "\\'")}')">
 <span class="categoria-card-texto"><strong>${escaparPOS(sub.nombre)}</strong></span>
 </button>
 `).join("")}
 </div>
 `;
}

function abrirSubcategoriaEtiquetas(nombreSubcategoria) {
 vistaCategoriaEtiquetas = {
 departamento: vistaCategoriaEtiquetas.departamento,
 subcategoria: nombreSubcategoria
 };

 renderCategoriasEtiquetas();
}

function volverDepartamentosEtiquetas() {
 vistaCategoriaEtiquetas = null;
 renderCategoriasEtiquetas();
}

function abrirDepartamentoDeVueltaEtiquetas() {
 vistaCategoriaEtiquetas = {
 departamento: vistaCategoriaEtiquetas.departamento,
 subcategorias: (typeof nodosCategoriasInventario === "function" ? nodosCategoriasInventario() : [])
 .find(n => n.nombre === vistaCategoriaEtiquetas.departamento)?.subcategorias || []
 };

 renderCategoriasEtiquetas();
}

function productosPorSubcategoriaNexo(nombreSubcategoria) {
 const normalizada =
 normalizarTexto(nombreSubcategoria);

 return (typeof todosProductos !== "undefined" ? todosProductos : [])
 .filter(p => normalizarTexto(p.subcategoria || "") === normalizada);
}

function renderCategoriasEtiquetasProductos(panel) {
 const { departamento, subcategoria } = vistaCategoriaEtiquetas;

 const productos =
 subcategoria === departamento
 ? (typeof productosPorCategoria === "function" ? productosPorCategoria(departamento) : [])
 : productosPorSubcategoriaNexo(subcategoria);

 panel._productosCategoriaEtiquetas = productos;

 panel.innerHTML = `
 <button type="button" class="btn-encargo-secundario" onclick="${subcategoria === departamento ? "volverDepartamentosEtiquetas()" : "abrirDepartamentoDeVueltaEtiquetas()"}">&larr; ${escaparPOS(subcategoria)}</button>
 ${productos.length === 0
 ? `<p class="encargo-items-vacio">No hay productos en esta categoría.</p>`
 : `
 <button type="button" class="btn-encargo-primario encargo-btn-full" onclick="agregarTodosCategoriaEtiquetas()">+ Agregar los ${productos.length} de esta categoría</button>
 <div class="etiqueta-productos-grid">${productos.map(producto => tarjetaProductoEtiquetaHtml(producto, { ampliable: false })).join("")}</div>
 `}
 `;
}

function agregarTodosCategoriaEtiquetas() {
 const panel =
 document.getElementById("etiquetaCategoriasPanel");

 const productos =
 panel?._productosCategoriaEtiquetas || [];

 productos.forEach(producto => {
 const item =
 itemsCodigosBarras.find(i => Number(i.productoId) === Number(producto.id));

 if (item) item.cantidad += 1;
 else itemsCodigosBarras.push(crearItemEtiqueta(producto.id, 1));
 });

 refrescarSeleccionEtiquetas();
 alertaPOS(`Se agregaron ${productos.length} producto(s) a tu lista.`, "Listo", "exito");
}

// --- Mi lista de impresion ---

function renderMiListaEtiquetas() {
 const resumen =
 document.getElementById("etiquetaMiListaResumen");

 const contenedor =
 document.getElementById("etiquetaMiListaItems");

 if (!resumen || !contenedor) return;

 resumen.textContent = itemsCodigosBarras.length
 ? `${itemsCodigosBarras.length} producto(s) · ${totalEtiquetasEnLista()} etiqueta(s) a imprimir`
 : "Todavía no agregas productos.";

 if (itemsCodigosBarras.length === 0) {
 contenedor.innerHTML = `<p class="encargo-items-vacio">Busca productos o explora por categoría para empezar.</p>`;
 return;
 }

 contenedor.innerHTML = itemsCodigosBarras.map((item, indice) => {
 const producto = productoParaEtiqueta(item.productoId);
 const arrastre = `draggable="true" ondragstart="onArrastrarInicioItemEtiqueta(event, ${indice})" ondragover="onArrastrarSobreItemEtiqueta(event)" ondrop="onSoltarItemEtiqueta(event, ${indice})"`;

 if (!producto) {
 return `
 <div class="etiqueta-mi-lista-fila etiqueta-mi-lista-fila-rota" ${arrastre}>
 <span class="etiqueta-fila-agarradera" title="Arrastra para reordenar">&#9776;</span>
 <span class="etiqueta-mi-lista-datos"><strong>Producto ya no disponible</strong></span>
 <button type="button" class="btn-encargo-quitar" onclick="quitarItemEtiqueta(${indice})">Quitar</button>
 </div>
 `;
 }

 return `
 <div class="etiqueta-mi-lista-fila" ${arrastre}>
 <span class="etiqueta-fila-agarradera" title="Arrastra para reordenar">&#9776;</span>
 <span class="etiqueta-mi-lista-img">${miniaturaProducto(producto, "etiqueta-mi-lista-img-el")}</span>
 <span class="etiqueta-mi-lista-datos">
 <strong>${escaparPOS(producto.nombre)}</strong>
 <small>${producto.codigo ? escaparPOS(producto.codigo) : `<a href="#" onclick="event.preventDefault();generarCodigoProductoEtiqueta(${item.productoId})">Generar código</a>`}</small>
 </span>
 <span class="etiqueta-stepper etiqueta-stepper-compacto">
 <button type="button" onclick="restarCantidadProductoEtiqueta(${item.productoId})">&minus;</button>
 <input type="number" step="1" min="1" value="${item.cantidad}" onchange="cambiarCantidadItemEtiqueta(${indice}, this.value)">
 <button type="button" onclick="sumarCantidadProductoEtiqueta(${item.productoId})">+</button>
 </span>
 <button type="button" class="btn-encargo-quitar" onclick="quitarItemEtiqueta(${indice})">Quitar</button>
 </div>
 `;
 }).join("");
}

function cambiarCantidadItemEtiqueta(indice, valor) {
 const cantidad = Number(valor);
 itemsCodigosBarras[indice].cantidad = cantidad > 0 ? cantidad : 1;
 refrescarSeleccionEtiquetas();
}

function quitarItemEtiqueta(indice) {
 itemsCodigosBarras.splice(indice, 1);
 refrescarSeleccionEtiquetas();
}

function vaciarListaEtiquetas() {
 if (itemsCodigosBarras.length === 0) return;

 confirmarPOS("Esto va a quitar todos los productos de tu lista de impresión. ¿Continuar?", "Vaciar lista", "alerta")
 .then(confirmado => {
 if (!confirmado) return;
 itemsCodigosBarras = [];
 refrescarSeleccionEtiquetas();
 });
}

async function generarCodigoProductoEtiqueta(productoId) {
 try {
 const respuesta =
 await fetch(`/productos/${productoId}/generar-codigo`, { method: "POST" });

 const datos =
 await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
 alertaPOS(datos.error || "No se pudo generar el código.", "Error", "peligro");
 return;
 }

 if (typeof todosProductos !== "undefined") {
 const productoCache =
 todosProductos.find(p => Number(p.id) === Number(productoId));

 if (productoCache) productoCache.codigo = datos.codigo;
 }

 refrescarSeleccionEtiquetas();
 } catch (error) {
 alertaPOS("No se pudo generar el código. Revisa tu conexión.", "Error", "peligro");
 }
}

// --- Reordenar arrastrando (unico patron de drag&drop del repo) ---

function onArrastrarInicioItemEtiqueta(evento, indice) {
 indiceArrastradoEtiqueta = indice;
 evento.dataTransfer.setData("text/plain", String(indice));
}

function onArrastrarSobreItemEtiqueta(evento) {
 evento.preventDefault();
}

function onSoltarItemEtiqueta(evento, indiceDestino) {
 evento.preventDefault();

 const indiceOrigen =
 indiceArrastradoEtiqueta !== null ? indiceArrastradoEtiqueta : Number(evento.dataTransfer.getData("text/plain"));

 indiceArrastradoEtiqueta = null;

 if (!Number.isInteger(indiceOrigen) || indiceOrigen === indiceDestino) return;

 const [item] = itemsCodigosBarras.splice(indiceOrigen, 1);
 itemsCodigosBarras.splice(indiceDestino, 0, item);

 refrescarSeleccionEtiquetas();
}

// --- Cargar / guardar como lista (reusa /listas-producto) ---

async function cargarListasGuardadasEtiquetas() {
 try {
 const respuesta =
 await fetch("/listas-producto");

 const datos =
 await respuesta.json().catch(() => ({}));

 listasGuardadasEtiquetasCache = (respuesta.ok && datos.ok) ? datos.listas : [];
 } catch (error) {
 listasGuardadasEtiquetasCache = [];
 }

 renderChipsListasGuardadasEtiquetas();
}

function renderChipsListasGuardadasEtiquetas() {
 const contenedor =
 document.getElementById("etiquetaMisListasChips");

 if (!contenedor) return;

 if (listasGuardadasEtiquetasCache.length === 0) {
 contenedor.innerHTML = `<p class="encargo-items-vacio">Todavía no tienes listas guardadas.</p>`;
 return;
 }

 contenedor.innerHTML = listasGuardadasEtiquetasCache.map(lista => `
 <button type="button" class="btn-encargo-secundario etiqueta-chip-lista" onclick="cargarListaGuardadaEnEtiquetas(${lista.id})">
 ${escaparPOS(lista.nombre)} <span class="etiqueta-chip-lista-conteo">${lista.totalItems}</span>
 </button>
 `).join("");
}

async function cargarListaGuardadaEnEtiquetas(listaId) {
 if (itemsCodigosBarras.length > 0) {
 const confirmado = await confirmarPOS("Esto va a reemplazar tu lista actual. ¿Continuar?", "Cargar lista", "alerta");
 if (!confirmado) return;
 }

 try {
 const respuesta =
 await fetch(`/listas-producto/${listaId}`);

 const datos =
 await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
 alertaPOS(datos.error || "No se pudo cargar la lista.", "Error", "peligro");
 return;
 }

 itemsCodigosBarras = datos.lista.items.map(item => crearItemEtiqueta(item.productoId, item.cantidad));

 refrescarSeleccionEtiquetas();
 } catch (error) {
 alertaPOS("No se pudo cargar la lista.", "Error", "peligro");
 }
}

async function guardarListaDesdeEtiquetas() {
 if (itemsCodigosBarras.length === 0) {
 alertaPOS("Agrega al menos un producto a la lista.", "Sin productos", "alerta");
 return;
 }

 const nombre =
 document.getElementById("etiquetaGuardarListaNombre")?.value.trim()
 || `Lista de etiquetas ${new Date().toLocaleDateString("es-MX")}`;

 try {
 const respuesta =
 await fetch("/listas-producto", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 nombre,
 items: itemsCodigosBarras.map(item => ({ productoId: item.productoId, cantidad: item.cantidad }))
 })
 });

 const datos =
 await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
 alertaPOS(datos.error || "No se pudo guardar la lista.", "Error", "peligro");
 return;
 }

 alertaPOS("Lista guardada. Ya la puedes reusar desde \"Mis listas\".", "Listo", "exito");

 const campoNombre = document.getElementById("etiquetaGuardarListaNombre");
 if (campoNombre) campoNombre.value = "";

 cargarListasGuardadasEtiquetas();
 } catch (error) {
 alertaPOS("No se pudo guardar la lista. Revisa tu conexión.", "Error", "peligro");
 }
}

// =====================================================================
// ETAPA 2 -- Disenar etiquetas
// =====================================================================

function renderEtapaDisenoEtiquetas() {
 const seccion =
 document.querySelector('#pantallaCodigosBarras [data-etiqueta-etapa="1"]');

 if (!seccion) return;

 seccion.innerHTML = `
 <div class="etiqueta-etapa2-layout">
 <div class="etiqueta-etapa2-izq">
 <div class="etiqueta-acordeon-grupo">
 <section class="etiqueta-seccion-colapsable" data-colapsado="0">
 <button type="button" class="etiqueta-seccion-header" onclick="alternarSeccionColapsableEtiqueta(this)">
 <span>Información de la etiqueta</span>
 <span class="etiqueta-seccion-chevron">&rsaquo;</span>
 </button>
 <div class="etiqueta-seccion-contenido">
 <div id="etiquetaPanelInformacion"></div>
 </div>
 </section>

 <section class="etiqueta-seccion-colapsable" data-colapsado="1">
 <button type="button" class="etiqueta-seccion-header" onclick="alternarSeccionColapsableEtiqueta(this)">
 <span>Formato</span>
 <span class="etiqueta-seccion-chevron">&rsaquo;</span>
 </button>
 <div class="etiqueta-seccion-contenido" hidden>
 <div id="etiquetaPanelFormato"></div>
 </div>
 </section>
 </div>
 <div class="etiqueta-plantillas-bloque">
 <h3>Plantillas</h3>
 <div id="etiquetaPlantillasPredisenoGrid" class="etiqueta-plantillas-grid"></div>

 <div class="etiqueta-mis-plantillas-bloque">
 <h4>Mis plantillas guardadas</h4>
 <div id="etiquetaMisPlantillasGrid" class="etiqueta-plantillas-grid">
 <p class="encargo-items-vacio">Cargando...</p>
 </div>
 <div class="etiqueta-guardar-fila">
 <label>Guardar diseño actual como
 <input id="etiquetaGuardarPlantillaNombre" placeholder="Nombre de la plantilla">
 </label>
 <button type="button" class="btn-encargo-agregar" onclick="guardarPlantillaEtiquetaActual()">Guardar plantilla</button>
 </div>
 </div>
 </div>

 </div>
 <aside class="etiqueta-vivo" aria-label="Así se va a ver">
 <h3>Así se va a ver</h3>
 <div class="etiqueta-vivo-escenario"><div class="etiqueta-vivo-marco" id="etiquetaVivoMarco"><div class="etiqueta-vivo-lienzo" id="etiquetaVivoLienzo"></div></div></div>
 <p class="etiqueta-vivo-medida" id="etiquetaVivoMedida"></p>
 <p class="etiqueta-vivo-nota">Se actualiza al momento. Así sale impresa.</p>
 </aside>
 </div>
 `;

 renderPlantillasPredisenoEtiquetas();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 cargarPlantillasEtiquetas();
 pintarVistaVivaEtiqueta();
}

function alternarSeccionColapsableEtiqueta(boton) {
 const seccion = boton.closest(".etiqueta-seccion-colapsable");
 const grupo = boton.closest(".etiqueta-acordeon-grupo");
 const contenido = seccion?.querySelector(".etiqueta-seccion-contenido");

 if (!seccion || !contenido) return;

 const vaAExpandirse = contenido.hidden;

 if (grupo) {
 grupo.querySelectorAll(".etiqueta-seccion-colapsable").forEach(otra => {
 otra.dataset.colapsado = "1";
 const otroContenido = otra.querySelector(".etiqueta-seccion-contenido");
 if (otroContenido) otroContenido.hidden = true;
 });
 }

 contenido.hidden = !vaAExpandirse;
 seccion.dataset.colapsado = vaAExpandirse ? "0" : "1";
}

// --- Plantillas prediseñadas (con mini-preview real) ---

function renderPlantillasPredisenoEtiquetas() {
 const grid =
 document.getElementById("etiquetaPlantillasPredisenoGrid");

 if (!grid || !disenoActualEtiquetas) return;

 const coincideConPreset =
 preset => CAMPOS_DISENO_ETIQUETA.every(campo => disenoActualEtiquetas[campo] === preset[campo]);

 const esPersonalizada =
 !PLANTILLAS_ETIQUETAS_POR_DEFECTO.some(coincideConPreset);

 grid.innerHTML = PLANTILLAS_ETIQUETAS_POR_DEFECTO.map((preset, indice) => `
 <button type="button" class="etiqueta-plantilla-card ${coincideConPreset(preset) ? "activa" : ""}" onclick="aplicarPlantillaPredisenoEtiqueta(${indice})">
 <span class="etiqueta-plantilla-card-preview" style="${estiloMiniaturaEtiqueta(preset)}">${construirUnaEtiquetaHtml(ITEM_EJEMPLO_PLANTILLA_ETIQUETA, preset)}</span>
 <strong>${escaparPOS(preset.nombre)}</strong>
 </button>
 `).join("") + `
 <button type="button" class="etiqueta-plantilla-card etiqueta-plantilla-card-personalizada ${esPersonalizada ? "activa" : ""}" onclick="document.querySelector('.etiqueta-seccion-colapsable .etiqueta-seccion-header')?.click()">
 <span class="etiqueta-plantilla-card-preview etiqueta-plantilla-card-preview-personalizada">${iconoUISVG("edit")}</span>
 <strong>Personalizada</strong>
 </button>
 <button type="button" class="etiqueta-plantilla-card" onclick="abrirEtiquetaSoloLogo()">
 <span class="etiqueta-plantilla-card-preview etiqueta-plantilla-card-preview-personalizada">${negocioParaEtiqueta().logo ? `<img src="${escaparPOS(negocioParaEtiqueta().logo)}" alt="" style="max-width:80px;max-height:44px;object-fit:contain;">` : "Logo"}</span>
 <strong>Solo logo</strong>
 </button>
 `;
}

function aplicarPlantillaPredisenoEtiqueta(indice) {
 const preset = PLANTILLAS_ETIQUETAS_POR_DEFECTO[indice];
 if (!preset) return;

 // El logo, el nombre y el texto propio son de la marca del negocio: cambiar de plantilla no los quita.
 const marca = disenoActualEtiquetas ? { mostrarLogo: disenoActualEtiquetas.mostrarLogo, mostrarNombreNegocio: disenoActualEtiquetas.mostrarNombreNegocio, textoExtra: disenoActualEtiquetas.textoExtra, logoAltoMm: disenoActualEtiquetas.logoAltoMm, codigoLargoMm: disenoActualEtiquetas.codigoLargoMm, codigoAltoMm: disenoActualEtiquetas.codigoAltoMm, nombreTamano: disenoActualEtiquetas.nombreTamano, altoAuto: disenoActualEtiquetas.altoAuto, orientacion: disenoActualEtiquetas.orientacion, etiquetaLargoMm: disenoActualEtiquetas.etiquetaLargoMm, logoAnchoMm: disenoActualEtiquetas.logoAnchoMm, textoExtraTamano: disenoActualEtiquetas.textoExtraTamano } : {};
 disenoActualEtiquetas = { ...preset, ...marca };
 // No toca tamanoPapelActual -- plantilla y papel son ejes
 // independientes cuando se trata de un preset predisenado.

 renderPlantillasPredisenoEtiquetas();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 pintarVistaVivaEtiqueta();
}

function aplicarPlantillaGuardadaEtiqueta(id) {
 const plantilla = plantillasEtiquetasGuardadas.find(p => p.id === id);
 if (!plantilla) return;

 disenoActualEtiquetas = {
 nombre: plantilla.nombre,
 anchoMm: plantilla.anchoMm, altoMm: plantilla.altoMm, columnas: plantilla.columnas,
 margenMm: plantilla.margenMm, espaciadoMm: plantilla.espaciadoMm,
 mostrarNombre: plantilla.mostrarNombre, mostrarCodigoBarras: plantilla.mostrarCodigoBarras,
 mostrarNumeroCodigo: plantilla.mostrarNumeroCodigo, mostrarPrecio: plantilla.mostrarPrecio,
 mostrarMarca: plantilla.mostrarMarca, mostrarCategoria: plantilla.mostrarCategoria,
 mostrarLogo: Boolean(plantilla.mostrarLogo), mostrarNombreNegocio: Boolean(plantilla.mostrarNombreNegocio), textoExtra: plantilla.textoExtra || "", logoAltoMm: plantilla.logoAltoMm || null, codigoLargoMm: plantilla.codigoLargoMm || null, codigoAltoMm: plantilla.codigoAltoMm || null, nombreTamano: plantilla.nombreTamano || null, altoAuto: plantilla.altoAuto !== false, orientacion: plantilla.orientacion || "vertical", etiquetaLargoMm: plantilla.etiquetaLargoMm || null, logoAnchoMm: plantilla.logoAnchoMm || null, textoExtraTamano: plantilla.textoExtraTamano || null
 };
 prepararLogoEtiqueta();

 // A diferencia de un preset predisenado, una plantilla guardada por
 // el usuario SI trae su propio tamano de papel -- lo que guardo es lo
 // que se vuelve a aplicar.
 tamanoPapelActual = { nombre: plantilla.papelNombre, anchoMm: plantilla.papelAnchoMm, altoMm: plantilla.papelAltoMm };

 renderPlantillasPredisenoEtiquetas();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 pintarVistaVivaEtiqueta();
}

async function cargarPlantillasEtiquetas() {
 try {
 const respuesta =
 await fetch("/etiquetas-plantillas");

 const datos =
 await respuesta.json().catch(() => ({}));

 plantillasEtiquetasGuardadas = (respuesta.ok && datos.ok) ? datos.plantillas : [];
 } catch (error) {
 plantillasEtiquetasGuardadas = [];
 }

 renderMisPlantillasGuardadas();
}

function renderMisPlantillasGuardadas() {
 const grid =
 document.getElementById("etiquetaMisPlantillasGrid");

 if (!grid) return;

 if (plantillasEtiquetasGuardadas.length === 0) {
 grid.innerHTML = `<p class="encargo-items-vacio">Aún no guardas ninguna plantilla propia.</p>`;
 return;
 }

 grid.innerHTML = plantillasEtiquetasGuardadas.map(plantilla => `
 <div class="etiqueta-plantilla-card etiqueta-plantilla-card-guardada">
 <button type="button" class="etiqueta-plantilla-card-quitar" onclick="borrarPlantillaGuardadaEtiqueta(${plantilla.id})" title="Borrar plantilla">&times;</button>
 <button type="button" class="etiqueta-plantilla-card-cuerpo" onclick="aplicarPlantillaGuardadaEtiqueta(${plantilla.id})">
 <span class="etiqueta-plantilla-card-preview" style="${estiloMiniaturaEtiqueta(plantilla)}">${construirUnaEtiquetaHtml(ITEM_EJEMPLO_PLANTILLA_ETIQUETA, plantilla)}</span>
 <strong>${escaparPOS(plantilla.nombre)}</strong>
 <small>${escaparPOS(plantilla.papelNombre || "A4")}</small>
 </button>
 </div>
 `).join("");
}

async function borrarPlantillaGuardadaEtiqueta(id) {
 const confirmado = await confirmarPOS("Esta plantilla se va a borrar. ¿Continuar?", "Borrar plantilla", "peligro");
 if (!confirmado) return;

 try {
 const respuesta =
 await fetch(`/etiquetas-plantillas/${id}`, { method: "DELETE" });

 const datos =
 await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
 alertaPOS(datos.error || "No se pudo borrar la plantilla.", "Error", "peligro");
 return;
 }

 cargarPlantillasEtiquetas();
 } catch (error) {
 alertaPOS("No se pudo borrar la plantilla. Revisa tu conexión.", "Error", "peligro");
 }
}

async function guardarPlantillaEtiquetaActual() {
 const nombre =
 document.getElementById("etiquetaGuardarPlantillaNombre")?.value.trim();

 if (!nombre) {
 alertaPOS("Escribe el nombre de la plantilla.", "Falta el nombre", "alerta");
 return;
 }

 try {
 const respuesta =
 await fetch("/etiquetas-plantillas", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 nombre,
 diseno: {
 ...disenoActualEtiquetas,
 papelNombre: tamanoPapelActual.nombre,
 papelAnchoMm: tamanoPapelActual.anchoMm,
 papelAltoMm: tamanoPapelActual.altoMm
 }
 })
 });

 const datos =
 await respuesta.json().catch(() => ({}));

 if (!respuesta.ok || !datos.ok) {
 alertaPOS(datos.error || "No se pudo guardar la plantilla.", "Error", "peligro");
 return;
 }

 alertaPOS("Plantilla guardada.", "Listo", "exito");

 const campoNombre = document.getElementById("etiquetaGuardarPlantillaNombre");
 if (campoNombre) campoNombre.value = "";

 cargarPlantillasEtiquetas();
 } catch (error) {
 alertaPOS("No se pudo guardar la plantilla. Revisa tu conexión.", "Error", "peligro");
 }
}

// --- Informacion de la etiqueta / Formato ---

// "Solo lo necesario" (La Rinconada): solo lo que ocupa. Marca, categoria y nombre del negocio (el logo ya lo dice) no se ofrecen.
function disenoEtiquetaSimple() {
 return document.body.classList.contains("solo-mostrador");
}

function filaMedidaEtiqueta(campo, titulo, ayuda, min, max, valor, auto) {
 const unidad = UNIDAD_MEDIDA_ETIQUETA[campo] || "mm";
 return `<div class="etq-fila">
 <div class="etq-fila-txt"><b>${titulo}</b><small>${ayuda}</small></div>
 <div class="etq-ctl">
 <button type="button" class="etq-paso" aria-label="Menos ${titulo}" onpointerdown="empezarPasoEtiqueta('${campo}', -1, event)" onpointerup="detenerPasoEtiqueta()" onpointerleave="detenerPasoEtiqueta()" onpointercancel="detenerPasoEtiqueta()" onclick="if(event.detail===0)cambiarMedidaEtiqueta('${campo}', medidaEtiqueta('${campo}') - 1)">&minus;</button>
 <input type="range" data-medida="${campo}" min="${min}" max="${max}" step="1" value="${valor}" aria-label="${titulo}" oninput="cambiarMedidaEtiqueta('${campo}', this.value)">
 <button type="button" class="etq-paso" aria-label="Más ${titulo}" onpointerdown="empezarPasoEtiqueta('${campo}', 1, event)" onpointerup="detenerPasoEtiqueta()" onpointerleave="detenerPasoEtiqueta()" onpointercancel="detenerPasoEtiqueta()" onclick="if(event.detail===0)cambiarMedidaEtiqueta('${campo}', medidaEtiqueta('${campo}') + 1)">+</button>
 </div>
 <span class="etq-val" data-medida-texto="${campo}">${auto ? "Auto" : valor + " " + unidad}</span>
 </div>`;
}

function chipEtiqueta(campo, texto, activo) {
 return `<label class="etq-chip"><input type="checkbox" ${activo ? "checked" : ""} onchange="actualizarDisenoEtiqueta('${campo}', this.checked)"><span>${texto}</span></label>`;
}

function renderPanelInformacionEtiqueta() {
 const panel =
 document.getElementById("etiquetaPanelInformacion");

 if (!panel || !disenoActualEtiquetas) return;

 const d = disenoActualEtiquetas;
 const simple = disenoEtiquetaSimple();

 if (simple) { d.mostrarMarca = false; d.mostrarCategoria = false; d.mostrarNombreNegocio = false; }

 const logo = negocioParaEtiqueta().logo;

 panel.innerHTML = `
 <div class="etq-bloque">
 <h5>1 · Tu impresora</h5>
 <div class="etq-chips">
 ${TAMANOS_PAPEL_ETIQUETAS.map(p => `<label class="etq-chip"><input type="radio" name="etqPapel" ${tamanoPapelActual?.nombre === p.nombre ? "checked" : ""} onchange="actualizarPapelEtiqueta('${p.nombre}')"><span>${escaparPOS(p.nombre)}</span></label>`).join("")}
 </div>
 ${esEtiquetadora() ? `<div class="etq-chips etq-chips-chico">
 <label class="etq-chip"><input type="radio" name="etqOrientacion" ${esHorizontalEtiqueta() ? "checked" : ""} onchange="cambiarOrientacionEtiqueta('horizontal')"><span>A lo largo (más grande)</span></label>
 <label class="etq-chip"><input type="radio" name="etqOrientacion" ${esHorizontalEtiqueta() ? "" : "checked"} onchange="cambiarOrientacionEtiqueta('vertical')"><span>A lo ancho</span></label>
 </div>` : ""}
 ${esHorizontalEtiqueta() ? `<p class="etq-nota">La etiqueta se imprime girada: ${tamanoPapelActual.anchoMm - 4} mm de alto (la cinta) y el largo que elijas. Así todo se ve mucho más grande.</p>
 ${filaMedidaEtiqueta("etiquetaLargoMm", "Largo de la etiqueta", "Más largo = más espacio, pero gasta más cinta", 60, 200, Math.round(largoEtiquetaMm()), false)}` : ""}
 ${esEtiquetadora() && !esHorizontalEtiqueta() ? `<p class="etq-nota">Tu etiquetadora imprime hasta ${tamanoPapelActual.anchoMm} mm de ancho. Cada etiqueta sale de ${anchoMaxEtiquetaMm()} mm de ancho.</p>
 <div class="etq-logo"><div class="etq-fila-txt"><b>Ajustar el alto al contenido</b><small>La etiqueta mide justo lo que ocupa: sin espacio vacío y con menos papel</small></div><label class="etq-sw"><input type="checkbox" ${disenoActualEtiquetas.altoAuto !== false ? "checked" : ""} onchange="cambiarAltoAutoEtiqueta(this.checked)"><i></i></label></div>` : ""}
 </div>
 <div class="etq-bloque">
 <h5>2 · Qué lleva la etiqueta</h5>
 <div class="etq-chips">
 ${chipEtiqueta("mostrarNombre", "Nombre del producto", d.mostrarNombre)}
 ${chipEtiqueta("mostrarCodigoBarras", "Código de barras", d.mostrarCodigoBarras)}
 ${chipEtiqueta("mostrarNumeroCodigo", "Número del código", d.mostrarNumeroCodigo)}
 ${chipEtiqueta("mostrarPrecio", "Precio", d.mostrarPrecio)}
 ${simple ? "" : chipEtiqueta("mostrarMarca", "Marca", d.mostrarMarca) + chipEtiqueta("mostrarCategoria", "Categoría", d.mostrarCategoria)}
 </div>
 ${d.mostrarNombre ? filaMedidaEtiqueta("nombreTamano", "Tamaño del nombre", "Más grande se lee mejor, pero ocupa más", 7, 24, Math.round(medidaEtiqueta("nombreTamano")), false) : ""}
 </div>
 <div class="etq-bloque">
 <h5>3 · Tu marca</h5>
 <div class="etq-logo">
 ${logo ? `<img src="${logo}" alt="">` : `<span class="etq-logo-vacio">Sin logo</span>`}
 <div class="etq-fila-txt"><b>Logo de mi negocio</b><small>Sale arriba de la etiqueta</small></div>
 <label class="etq-sw"><input type="checkbox" ${d.mostrarLogo ? "checked" : ""} onchange="actualizarDisenoEtiqueta('mostrarLogo', this.checked); renderPanelInformacionEtiqueta()"><i></i></label>
 </div>
 ${d.mostrarLogo ? (esHorizontalEtiqueta() ? filaMedidaEtiqueta("logoAnchoMm", "Tamaño del logo", "Más ancho se ve más grande; deja menos lugar al resto", 15, 100, Math.round(medidaEtiqueta("logoAnchoMm")), false) : filaMedidaEtiqueta("logoAltoMm", "Tamaño del logo", "Más grande = etiqueta más alta", 4, 40, Math.round(logoAltoActualEtiqueta(d)), false)) : ""}
 ${(d.mostrarLogo && !logo) ? `<p class="etiqueta-aviso-logo">Todavía no tienes logo. Súbelo en Configuración → Mi negocio y aparece aquí.</p>` : ""}
 ${simple ? "" : `<div class="etq-chips etq-chips-chico">${chipEtiqueta("mostrarNombreNegocio", "Nombre de mi negocio", d.mostrarNombreNegocio)}</div>`}
 <label class="etiqueta-texto-extra"><b>Texto propio</b><small>Teléfono, lema o dirección (una línea)</small>
 <input type="text" maxlength="60" value="${escaparPOS(d.textoExtra || "")}" placeholder="Ej. Tel. 492 123 4567" oninput="actualizarTextoExtraEtiqueta(this.value)"></label>
 ${String(d.textoExtra || "").trim() ? filaMedidaEtiqueta("textoExtraTamano", "Tamaño del texto propio", "Para que el teléfono se lea mejor", 6, 24, Math.round(medidaEtiqueta("textoExtraTamano")), false) : ""}
 </div>
 ${d.mostrarCodigoBarras ? `<div class="etq-bloque">
 <h5>4 · Código de barras</h5>
 ${filaMedidaEtiqueta("codigoLargoMm", "Largo", "Más largo lo lee más fácil el lector. Máximo " + largoMaxCodigoMm() + " mm en tu papel", 20, largoMaxCodigoMm(), Math.round(medidaEtiqueta("codigoLargoMm")), !(Number(d.codigoLargoMm) > 0))}
 ${filaMedidaEtiqueta("codigoAltoMm", "Alto de las barras", "Más alto = más fácil de apuntar", 6, 40, Math.round(medidaEtiqueta("codigoAltoMm")), !(Number(d.codigoAltoMm) > 0))}
 <button type="button" class="etiqueta-codigo-auto" onclick="restablecerCodigoTamanoEtiqueta()">↺ Volver a automático</button>
 </div>` : ""}
 `;
}

// Fuente unica de verdad de cuantas filas caben en una pagina --
// compartida con la Etapa 3 (paginacion real de la vista previa).
function filasPorPaginaEtiqueta(diseno, papel) {
 if (papel.altoMm == null) return Infinity; // Rollo continuo

 const altoUtil = Math.max(0, papel.altoMm - diseno.margenMm * 2);
 const filas = Math.floor((altoUtil + diseno.espaciadoMm) / (diseno.altoMm + diseno.espaciadoMm));

 return Math.max(1, filas);
}

function renderPanelFormatoEtiqueta() {
 const panel =
 document.getElementById("etiquetaPanelFormato");

 if (!panel || !disenoActualEtiquetas || !tamanoPapelActual) return;

 recordarDisenoEtiquetasEquipo();

 const d = disenoActualEtiquetas;
 const papel = tamanoPapelActual;
 const filas = filasPorPaginaEtiqueta(d, papel);
 const esRollo = filas === Infinity;
 const porPagina = esRollo ? d.columnas : filas * d.columnas;

 panel.innerHTML = `
 <div class="encargo-form-fila">
 <label>Ancho de etiqueta (mm)<input type="number" min="10" step="1" value="${d.anchoMm}" onchange="actualizarDisenoEtiqueta('anchoMm', this.value, true)"></label>
 <label>Alto de etiqueta (mm)<input type="number" min="10" step="1" value="${d.altoMm}" onchange="actualizarDisenoEtiqueta('altoMm', this.value, true)"></label>
 </div>
 <div class="encargo-form-fila">
 <label>Columnas<input type="number" min="1" max="8" step="1" value="${d.columnas}" onchange="actualizarDisenoEtiqueta('columnas', this.value, true)"></label>
 <label>Margen (mm)<input type="number" min="0" step="1" value="${d.margenMm}" onchange="actualizarDisenoEtiqueta('margenMm', this.value, true)"></label>
 <label>Espaciado (mm)<input type="number" min="0" step="1" value="${d.espaciadoMm}" onchange="actualizarDisenoEtiqueta('espaciadoMm', this.value, true)"></label>
 </div>

 <h4>Secciones</h4>
 <div class="encargo-form-fila">
 <label>Separar la hoja en secciones por
 <select onchange="actualizarAgrupacionEtiquetas('por', this.value)">
 ${AGRUPAR_ETIQUETAS_OPCIONES.map(([valor, texto]) => `<option value="${valor}" ${agrupacionEtiquetas.por === valor ? "selected" : ""}>${escaparPOS(texto)}</option>`).join("")}
 </select>
 </label>
 </div>
 ${agrupacionEtiquetas.por !== "ninguno" ? `
 <label class="etiqueta-seccion-opcion"><input type="checkbox" ${agrupacionEtiquetas.hojaNueva ? "checked" : ""} onchange="actualizarAgrupacionEtiquetas('hojaNueva', this.checked)"> Cada sección empieza en hoja nueva</label>
 <p class="etiqueta-filas-indicador">Cada sección lleva un título grande y un color. Se separa en el orden de tu lista; ordénala primero (por ejemplo por medida).</p>` : ""}

 <h4>Papel</h4>
 <div class="etiqueta-papel-opciones">
 ${TAMANOS_PAPEL_ETIQUETAS.map(opcion => `
 <button type="button" class="etiqueta-papel-boton ${papel.nombre === opcion.nombre ? "activo" : ""}" onclick="actualizarPapelEtiqueta('${opcion.nombre}')">${escaparPOS(opcion.nombre)}</button>
 `).join("")}
 </div>
 ${esRollo ? `
 <div class="encargo-form-fila">
 <label>Ancho del rollo (mm)<input type="number" min="20" step="1" value="${papel.anchoMm}" onchange="actualizarPapelPersonalizadoEtiqueta('anchoMm', this.value)"></label>
 </div>
 ` : ""}

 <p class="etiqueta-filas-indicador">
 ${esRollo
 ? `Rollo continuo — ${d.columnas} columna(s), sin límite de largo.`
 : `≈ ${filas} fila(s) × ${d.columnas} columna(s) = ${porPagina} etiquetas por hoja ${escaparPOS(papel.nombre)}.`}
 </p>
 `;
}

function actualizarDisenoEtiqueta(campo, valor, esNumero) {
 disenoActualEtiquetas[campo] = esNumero ? Math.max(1, Number(valor) || 1) : Boolean(valor);
 disenoActualEtiquetas.nombre = "Personalizada";
 if (campo === "anchoMm") disenoActualEtiquetas.anchoBaseMm = disenoActualEtiquetas.anchoMm;
 if (campo === "altoMm") disenoActualEtiquetas.altoBaseMm = disenoActualEtiquetas.altoMm;
 if (!esNumero) crecerEtiquetaParaContenido();

 pintarVistaVivaEtiqueta();
 renderPlantillasPredisenoEtiquetas();
 renderPanelFormatoEtiqueta();
}

function actualizarAgrupacionEtiquetas(campo, valor) {
 agrupacionEtiquetas = { ...agrupacionEtiquetas, [campo]: campo === "hojaNueva" ? Boolean(valor) : String(valor) };

 try { localStorage.setItem("nexo_etiquetas_secciones", JSON.stringify(agrupacionEtiquetas)); } catch (error) { /* sin almacenamiento */ }

 renderPanelFormatoEtiqueta();
}

function actualizarPapelEtiqueta(nombrePapel) {
 const preset = TAMANOS_PAPEL_ETIQUETAS.find(p => p.nombre === nombrePapel);
 if (!preset) return;

 tamanoPapelActual = { ...preset };
 if (Number(disenoActualEtiquetas.codigoLargoMm) > largoMaxCodigoMm()) disenoActualEtiquetas.codigoLargoMm = largoMaxCodigoMm();
 crecerEtiquetaParaContenido();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 pintarVistaVivaEtiqueta();
}

function actualizarPapelPersonalizadoEtiqueta(campo, valor) {
 tamanoPapelActual[campo] = Math.max(1, Number(valor) || 1);
 renderPanelFormatoEtiqueta();
}

// =====================================================================
// ETAPA 3 -- Vista previa (paginada, con zoom)
// =====================================================================

function instanciasEtiquetasAImprimir() {
 const instancias = [];

 itemsCodigosBarras.forEach(item => {
 const producto = productoParaEtiqueta(item.productoId);
 if (!producto) return; // producto borrado desde que se guardo la lista -- se omite, no truena

 for (let copia = 0; copia < (item.cantidad || 0); copia++) {
 instancias.push(producto);
 }
 });

 return instancias;
}

function construirPaginasVistaPreviaEtiquetas() {
 const instancias = instanciasEtiquetasAImprimir();
 const diseno = disenoActualEtiquetas;
 const papel = tamanoPapelActual;

 if (agrupacionEtiquetas.por !== "ninguno") {
 return paginarCeldasEtiquetas(insertarSeccionesEtiquetas(instancias, agrupacionEtiquetas.por), diseno, papel, agrupacionEtiquetas.hojaNueva);
 }

 const filas = filasPorPaginaEtiqueta(diseno, papel);

 if (filas === Infinity) {
 return instancias.length ? [instancias] : [];
 }

 const porPagina = Math.max(1, filas * diseno.columnas);
 const paginas = [];

 for (let inicio = 0; inicio < instancias.length; inicio += porPagina) {
 paginas.push(instancias.slice(inicio, inicio + porPagina));
 }

 return paginas;
}

function renderEtapaVistaPreviaEtiquetas() {
 const seccion =
 document.querySelector('#pantallaCodigosBarras [data-etiqueta-etapa="2"]');

 if (!seccion) return;

 vistaPreviaEtiquetasPaginas = construirPaginasVistaPreviaEtiquetas();
 paginaVistaPreviaActual = 0;

 seccion.innerHTML = `
 <div class="etiqueta-preview-toolbar">
 <div class="etiqueta-preview-paginacion">
 <button type="button" id="etiquetaPreviaAnterior" onclick="irPaginaAnteriorEtiquetas()">${iconoUISVG("chevronLeft")}</button>
 <span id="etiquetaPreviaPaginaTexto"></span>
 <button type="button" id="etiquetaPreviaSiguiente" onclick="irPaginaSiguienteEtiquetas()">${iconoUISVG("chevronRight")}</button>
 </div>
 <div class="etiqueta-preview-zoom">
 <button type="button" onclick="cambiarZoomVistaPreviaEtiquetas(-0.1)">${iconoUISVG("zoomOut")}</button>
 <input type="range" id="etiquetaZoomSlider" min="0.5" max="2" step="0.1" value="${zoomVistaPreviaEtiquetas}" oninput="actualizarZoomVistaPreviaEtiquetas(this.value)">
 <button type="button" onclick="cambiarZoomVistaPreviaEtiquetas(0.1)">${iconoUISVG("zoomIn")}</button>
 <span id="etiquetaZoomTexto"></span>
 </div>
 <span class="etiqueta-preview-papel-badge">${escaparPOS(tamanoPapelActual.nombre)}</span>
 </div>
 <div class="etiqueta-preview-scroll">
 <div id="etiquetaPreviaHojaContenedor"></div>
 </div>
 `;

 renderPaginaVistaPreviaEtiquetas();
}

// En la etiquetadora cada etiqueta es una pagina y la impresora corta despues de cada una.
// Etiquetadora: el alto se puede ajustar solo al contenido (se mide la etiqueta mas alta de la lista) para no gastar cinta.
const altoAutoEtiquetaActivo = () => esEtiquetadora() && !esHorizontalEtiqueta() && disenoActualEtiquetas.altoAuto !== false;
let medidaAltoAutoEtiqueta = { clave: "", mm: 0 };

function disenoBaseEtiquetadora() {
 const d = disenoActualEtiquetas;
 // Sin alto fijo el codigo no tiene de donde "estirarse": se le da su alto (el elegido o 12 mm).
 // El logo se fija en mm (si no, su tamano dependeria del alto de la etiqueta, que es justo lo que se esta calculando).
 return { ...d, anchoMm: tamanoPapelActual.anchoMm - 4, codigoAltoMm: Number(d.codigoAltoMm) > 0 ? Number(d.codigoAltoMm) : 12, logoAltoMm: logoAltoActualEtiqueta(d) };
}

function medirAltoAutoEtiquetaMm() {
 const base = disenoBaseEtiquetadora();
 const productos = itemsCodigosBarras.map(item => productoParaEtiqueta(item.productoId)).filter(Boolean);
 const masLargo = productos.reduce((mayor, p) => (!mayor || String(p.nombre || "").length > String(mayor.nombre || "").length ? p : mayor), null) || ITEM_EJEMPLO_PLANTILLA_ETIQUETA;
 const clave = JSON.stringify([base, masLargo.nombre, masLargo.precio, masLargo.codigo, Boolean(logoEtiquetaChico)]);
 if (medidaAltoAutoEtiqueta.clave === clave) return medidaAltoAutoEtiqueta.mm;

 const caja = document.createElement("div");
 caja.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden;";
 caja.innerHTML = construirUnaEtiquetaHtml(masLargo, { ...base, altoMm: "auto" });
 document.body.appendChild(caja);
 const px = caja.firstElementChild ? caja.firstElementChild.offsetHeight : 0;
 caja.remove();

 const mm = px > 0 ? Math.ceil(px / MM_A_PX_MINIATURA + 1.5) : Math.max(20, d_altoRespaldo());
 medidaAltoAutoEtiqueta = { clave, mm };
 return mm;
}

const d_altoRespaldo = () => disenoActualEtiquetas.altoMm;
const altoEtiquetadoraMm = () => esHorizontalEtiqueta() ? largoEtiquetaMm() : altoAutoEtiquetaActivo() ? medirAltoAutoEtiquetaMm() + 1 : Math.max(20, disenoActualEtiquetas.altoMm);
const htmlEtiquetaSuelta = producto => esHorizontalEtiqueta()
 ? construirUnaEtiquetaHtml(producto, disenoHorizontalEtiqueta())
 : construirUnaEtiquetaHtml(producto, { ...disenoBaseEtiquetadora(), altoMm: altoEtiquetadoraMm() - 1 });

function cambiarOrientacionEtiqueta(orientacion) {
 disenoActualEtiquetas.orientacion = orientacion === "vertical" ? "vertical" : "horizontal";
 if (Number(disenoActualEtiquetas.codigoLargoMm) > largoMaxCodigoMm()) disenoActualEtiquetas.codigoLargoMm = largoMaxCodigoMm();
 recordarDisenoEtiquetasEquipo();
 renderPlantillasPredisenoEtiquetas();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 pintarVistaVivaEtiqueta();
}

function cambiarAltoAutoEtiqueta(activo) {
 disenoActualEtiquetas.altoAuto = Boolean(activo);
 recordarDisenoEtiquetasEquipo();
 pintarVistaVivaEtiqueta();
}

function renderPaginaVistaPreviaEtiquetas() {
 const contenedor = document.getElementById("etiquetaPreviaHojaContenedor");
 const textoPagina = document.getElementById("etiquetaPreviaPaginaTexto");
 const textoZoom = document.getElementById("etiquetaZoomTexto");
 const botonAnterior = document.getElementById("etiquetaPreviaAnterior");
 const botonSiguiente = document.getElementById("etiquetaPreviaSiguiente");

 if (!contenedor) return;

 const totalPaginas = vistaPreviaEtiquetasPaginas.length;

 if (textoPagina) textoPagina.textContent = totalPaginas ? `Página ${paginaVistaPreviaActual + 1} de ${totalPaginas}` : "Sin etiquetas";
 if (textoZoom) textoZoom.textContent = `${Math.round(zoomVistaPreviaEtiquetas * 100)}%`;
 if (botonAnterior) botonAnterior.disabled = paginaVistaPreviaActual === 0;
 if (botonSiguiente) botonSiguiente.disabled = paginaVistaPreviaActual >= totalPaginas - 1;

 if (totalPaginas === 0) {
 contenedor.innerHTML = `<p class="encargo-items-vacio">Agrega productos en la Etapa 1 para ver la vista previa.</p>`;
 return;
 }

 const papel = tamanoPapelActual;
 const pagina = vistaPreviaEtiquetasPaginas[paginaVistaPreviaActual];
 const esRollo = papel.altoMm == null;

 if (papel.nombre === "Etiquetadora 62 mm") {
 const todas = instanciasEtiquetasAImprimir();
 const centimetros = Math.ceil(todas.length * altoEtiquetadoraMm() / 10);
 if (textoPagina) textoPagina.textContent = `${todas.length} etiqueta${todas.length === 1 ? "" : "s"}, cortadas una por una · unos ${centimetros} cm de cinta${esHorizontalEtiqueta() ? " · salen giradas, a lo largo de la cinta" : ""}`;
 if (botonAnterior) botonAnterior.disabled = true;
 if (botonSiguiente) botonSiguiente.disabled = true;
 contenedor.innerHTML = `
 <div class="etiqueta-preview-tira" style="width:${esHorizontalEtiqueta() ? altoEtiquetadoraMm() : papel.anchoMm}mm;margin:0 auto;transform:scale(${zoomVistaPreviaEtiquetas});transform-origin:top center;">
 ${todas.slice(0, 60).map(producto => `<div style="background:#fff;padding:0.5mm 2mm;border-bottom:2px dashed #94a3b8;">${htmlEtiquetaSuelta(producto)}</div>`).join("")}
 ${todas.length > 60 ? `<p style="text-align:center;font-size:12px;">… y ${todas.length - 60} más</p>` : ""}
 </div>
 `;
 return;
 }

 contenedor.innerHTML = `
 <div class="etiqueta-preview-hoja" style="width:${papel.anchoMm}mm;${esRollo ? "" : `height:${papel.altoMm}mm;`}transform:scale(${zoomVistaPreviaEtiquetas});">
 ${construirHtmlGridEtiquetas(pagina, disenoActualEtiquetas)}
 </div>
 `;
}

function irPaginaAnteriorEtiquetas() {
 if (paginaVistaPreviaActual <= 0) return;
 paginaVistaPreviaActual -= 1;
 renderPaginaVistaPreviaEtiquetas();
}

function irPaginaSiguienteEtiquetas() {
 if (paginaVistaPreviaActual >= vistaPreviaEtiquetasPaginas.length - 1) return;
 paginaVistaPreviaActual += 1;
 renderPaginaVistaPreviaEtiquetas();
}

function cambiarZoomVistaPreviaEtiquetas(delta) {
 actualizarZoomVistaPreviaEtiquetas(zoomVistaPreviaEtiquetas + delta);
}

function actualizarZoomVistaPreviaEtiquetas(valor) {
 zoomVistaPreviaEtiquetas = Math.max(0.5, Math.min(2, Number(valor) || 1));

 const slider = document.getElementById("etiquetaZoomSlider");
 if (slider) slider.value = zoomVistaPreviaEtiquetas;

 renderPaginaVistaPreviaEtiquetas();
}

// =====================================================================
// ETAPA 4 -- Imprimir
// =====================================================================

function renderEtapaImprimirEtiquetas() {
 const seccion =
 document.querySelector('#pantallaCodigosBarras [data-etiqueta-etapa="3"]');

 if (!seccion) return;

 const totalEtiquetas = totalEtiquetasEnLista();
 const totalProductos = itemsCodigosBarras.length;

 const sinCodigo = itemsCodigosBarras.filter(item => {
 const producto = productoParaEtiqueta(item.productoId);
 return producto && !producto.codigo;
 }).length;

 seccion.innerHTML = `
 <div class="etiqueta-resumen-final">
 <h3>Todo listo para imprimir</h3>
 <div class="etiqueta-resumen-tarjetas">
 <div class="etiqueta-resumen-tarjeta"><strong>${totalEtiquetas}</strong><span>etiqueta(s)</span></div>
 <div class="etiqueta-resumen-tarjeta"><strong>${totalProductos}</strong><span>producto(s)</span></div>
 <div class="etiqueta-resumen-tarjeta"><strong>${escaparPOS(disenoActualEtiquetas.nombre || "Personalizada")}</strong><span>plantilla</span></div>
 <div class="etiqueta-resumen-tarjeta"><strong>${escaparPOS(tamanoPapelActual.nombre)}</strong><span>papel</span></div>
 </div>
 ${sinCodigo > 0 ? `<p class="etiqueta-resumen-aviso">${sinCodigo} producto(s) sin código se van a imprimir sin barras.</p>` : ""}
 <button type="button" class="etiqueta-btn-imprimir-final" onclick="imprimirEtiquetas()">${iconoUISVG("printer")} Imprimir etiquetas</button>
<button type="button" class="etiqueta-btn-pdf" onclick="imprimirPruebaEtiqueta()" title="Una sola etiqueta, para revisar cómo sale">Imprimir prueba (1)</button>
 <button type="button" class="etiqueta-btn-pdf" onclick="descargarPdfEtiquetas(this)" title="Para mandarla por WhatsApp o correo, o imprimirla en otro lado">Descargar PDF</button>
 <button type="button" class="etiqueta-btn-pdf" onclick="mandarEtiquetasALaCola(this)" title="Se imprime en la computadora del negocio que tiene la impresora">Mandar a la computadora del negocio</button>
 <p class="etiqueta-filas-indicador">¿No tienes impresora cerca? Descarga el PDF o mándalo a la computadora del negocio para que lo imprima.</p>
 ${barraRecibeEtiquetasHtml()}
 </div>
 `;
}

// =====================================================================
// Render de etiqueta individual -- compartido por Etapa 2 (miniaturas),
// Etapa 3 (vista previa) y la impresion final. Siempre estilos inline
// (nunca clases CSS): la ventana de impresion no carga el stylesheet
// de la app.
// =====================================================================

// Logo / nombre / texto propio de la etiqueta. El logo se achica una sola vez (prepararLogoEtiqueta) para que cien etiquetas no pesen cien veces la imagen original.
let logoEtiquetaChico = "";

function negocioParaEtiqueta() {
 try { return (typeof configuracionNegocio === "function" ? configuracionNegocio() : {}) || {}; } catch (error) { return {}; }
}

function prepararLogoEtiqueta() {
 const origen = negocioParaEtiqueta().logo;
 logoEtiquetaChico = "";
 if (!origen) return;

 const imagen = new Image();
 imagen.onload = () => {
  try {
   const escala = Math.min(1, 360 / Math.max(imagen.width, imagen.height, 1));
   const lienzo = document.createElement("canvas");
   lienzo.width = Math.max(1, Math.round(imagen.width * escala));
   lienzo.height = Math.max(1, Math.round(imagen.height * escala));
   const contexto = lienzo.getContext("2d");
   contexto.fillStyle = "#fff";
   contexto.fillRect(0, 0, lienzo.width, lienzo.height);
   contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
   logoEtiquetaChico = lienzo.toDataURL("image/png");
  } catch (error) { logoEtiquetaChico = ""; }
  if (typeof renderPlantillasPredisenoEtiquetas === "function") renderPlantillasPredisenoEtiquetas();
 };
 imagen.src = origen;
}

function cabeceraNegocioEtiqueta(diseno) {
 const negocio = negocioParaEtiqueta();
 const alto = Number(diseno.logoAltoMm) > 0 ? Number(diseno.logoAltoMm) : Math.min(12, Math.max(5, (diseno.altoMm || 25) * 0.2));
 const origenLogo = logoEtiquetaChico || negocio.logo;
 const logo = diseno.mostrarLogo && origenLogo
  ? (diseno.horizontal
   ? `<img src="${escaparPOS(origenLogo)}" alt="" style="width:${Number(diseno.logoAnchoMm) > 0 ? Number(diseno.logoAnchoMm) : 40}mm;max-width:100%;max-height:${Math.max(10, (diseno.altoMm || 58) - 6)}mm;height:auto;object-fit:contain;flex:none;">`
   : `<img src="${escaparPOS(origenLogo)}" alt="" style="height:${alto}mm;width:auto;max-width:92%;object-fit:contain;flex:none;">`)
  : "";
 const nombre = diseno.mostrarNombreNegocio && negocio.nombre ? `<strong style="font-size:9px;line-height:1.1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${escaparPOS(negocio.nombre)}</strong>` : "";
 return logo || nombre ? `<div class="etiqueta-cabecera-negocio" style="flex:none;display:flex;align-items:center;justify-content:center;gap:1.5mm;max-width:100%;overflow:hidden;">${logo}${nombre}</div>` : "";
}

function textoExtraEtiqueta(diseno) {
 const texto = String(diseno.textoExtra || "").trim();
 const px = Number(diseno.textoExtraTamano) > 0 ? Number(diseno.textoExtraTamano) : (diseno.horizontal ? 12 : 8);
 return texto ? `<small style="flex:none;font-size:${px}px;line-height:1.1;color:#344054;text-align:center;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${escaparPOS(texto)}</small>` : "";
}

function logoAltoActualEtiqueta(diseno) {
 if (!(Number(diseno.logoAltoMm) > 0) && esHorizontalEtiqueta()) return 22;
 return Number(diseno.logoAltoMm) > 0 ? Number(diseno.logoAltoMm) : Math.min(12, Math.max(5, (diseno.altoMm || 25) * 0.2));
}

function codigoLargoActualEtiqueta(diseno) {
 return Number(diseno.codigoLargoMm) > 0 ? Number(diseno.codigoLargoMm) : 0;
}

// Suma lo que ocupa cada parte (logo, nombre, codigo, numero, precio, texto) y agranda la etiqueta si no cabe.
function crecerEtiquetaParaContenido() {
 const d = disenoActualEtiquetas;
 if (esHorizontalEtiqueta()) return; // a lo largo el alto es el de la cinta y el largo lo eliges tu
 let mm = 6;
 if (d.mostrarLogo) mm += logoAltoActualEtiqueta(d) + 2;
 if (d.mostrarNombreNegocio && !d.mostrarLogo) mm += 5;
 if (d.mostrarNombre) mm += Math.round((Number(d.nombreTamano) > 0 ? Number(d.nombreTamano) : 11) * 0.62 + 2);
 if (d.mostrarMarca) mm += 4;
 if (d.mostrarCategoria) mm += 4;
 if (d.mostrarCodigoBarras) mm += (Number(d.codigoAltoMm) > 0 ? Number(d.codigoAltoMm) : 12) + (d.mostrarNumeroCodigo ? 4 : 0);
 if (d.mostrarPrecio) mm += 6;
 if (d.textoExtra) mm += 4;
 // La etiqueta crece solo lo necesario sobre su tamano de base (el de la plantilla o el que escribiste) y vuelve a achicarse al quitar cosas.
 if (!(d.altoBaseMm > 0)) d.altoBaseMm = d.altoMm;
 if (!(d.anchoBaseMm > 0)) d.anchoBaseMm = d.anchoMm;
 d.altoMm = Math.max(d.altoBaseMm, Math.min(120, Math.ceil(mm)));
 const largo = codigoLargoActualEtiqueta(d);
 d.anchoMm = Math.max(d.anchoBaseMm, largo ? Math.min(anchoMaxEtiquetaMm(), largo + 8) : 0);
}

const esEtiquetadora = () => tamanoPapelActual?.nombre === "Etiquetadora 62 mm";

// En la etiquetadora la etiqueta puede salir "a lo largo" (girada): la cinta de 62 mm es el alto y el largo se elige. Es lo normal (letras mas grandes).
const esHorizontalEtiqueta = () => esEtiquetadora() && disenoActualEtiquetas.orientacion !== "vertical";
const largoEtiquetaMm = () => Math.min(200, Math.max(60, Number(disenoActualEtiquetas.etiquetaLargoMm) || 100));

function disenoHorizontalEtiqueta() {
 const d = disenoActualEtiquetas;
 return {
  ...d,
  horizontal: true,
  anchoMm: largoEtiquetaMm(),
  altoMm: tamanoPapelActual.anchoMm - 4,
  codigoAltoMm: Number(d.codigoAltoMm) > 0 ? Number(d.codigoAltoMm) : 20,
  logoAnchoMm: Number(d.logoAnchoMm) > 0 ? Number(d.logoAnchoMm) : 40
 };
}

// Lo mas ancho que puede salir una etiqueta en el papel elegido (la etiquetadora imprime hasta 62 mm: la etiqueta sale de 58).
function anchoMaxEtiquetaMm() {
 const p = tamanoPapelActual;
 if (!p) return 200;
 if (esEtiquetadora()) return p.anchoMm - 4;
 return Math.max(20, p.anchoMm - 2 * ((disenoActualEtiquetas && disenoActualEtiquetas.margenMm) || 0));
}

function largoMaxCodigoMm() {
 if (esHorizontalEtiqueta()) {
  const d = disenoActualEtiquetas;
  const hayIzquierda = d.mostrarLogo || d.mostrarNombreNegocio || String(d.textoExtra || "").trim();
  return Math.max(20, Math.min(160, Math.floor(largoEtiquetaMm() - (hayIzquierda ? largoEtiquetaMm() * 0.3 + 2 : 0) - 8)));
 }
 return Math.max(20, Math.min(120, Math.floor(anchoMaxEtiquetaMm() - 8)));
}

const LIMITES_MEDIDA_ETIQUETA = { logoAltoMm: [4, 40], codigoLargoMm: [20, 120], codigoAltoMm: [6, 40], nombreTamano: [7, 30], etiquetaLargoMm: [60, 200], logoAnchoMm: [15, 100], textoExtraTamano: [6, 24] };
const UNIDAD_MEDIDA_ETIQUETA = { nombreTamano: "pt", textoExtraTamano: "pt" };

function limitesMedidaEtiqueta(campo) {
 const base = LIMITES_MEDIDA_ETIQUETA[campo];
 return campo === "codigoLargoMm" && base ? [base[0], largoMaxCodigoMm()] : base;
}

// Medida que se esta usando ahora (la guardada o, en automatico, la que sale sola).
function medidaEtiqueta(campo) {
 const d = disenoActualEtiquetas;
 if (campo === "logoAnchoMm") return Number(d.logoAnchoMm) > 0 ? Number(d.logoAnchoMm) : 40;
 if (campo === "textoExtraTamano") return Number(d.textoExtraTamano) > 0 ? Number(d.textoExtraTamano) : (esHorizontalEtiqueta() ? 12 : 8);
 if (campo === "logoAltoMm") return logoAltoActualEtiqueta(d);
 if (campo === "codigoLargoMm") return Math.min(largoMaxCodigoMm(), codigoLargoActualEtiqueta(d) || Math.max(20, d.anchoMm - 8));
 if (campo === "etiquetaLargoMm") return largoEtiquetaMm();
 if (campo === "nombreTamano") return Number(d.nombreTamano) > 0 ? Number(d.nombreTamano) : (esHorizontalEtiqueta() ? 20 : 11);
 if (campo === "codigoAltoMm" && esHorizontalEtiqueta()) return Number(d.codigoAltoMm) > 0 ? Number(d.codigoAltoMm) : 20;
 return Number(d.codigoAltoMm) > 0 ? Number(d.codigoAltoMm) : 12;
}

// Un cambio se ve al instante en "Así se va a ver" (una sola etiqueta, un cuadro por pantalla).
// Lo pesado (miniaturas de plantillas, panel de formato, guardar) espera a que dejes de mover.
let cuadroVivoEtiqueta = 0;
let esperaPesadaEtiqueta = 0;

function programarRefrescoEtiqueta() {
 if (!cuadroVivoEtiqueta) {
  cuadroVivoEtiqueta = requestAnimationFrame(() => { cuadroVivoEtiqueta = 0; pintarVistaVivaEtiqueta(); });
 }

 clearTimeout(esperaPesadaEtiqueta);
 esperaPesadaEtiqueta = setTimeout(() => {
  renderPlantillasPredisenoEtiquetas();
  renderPanelFormatoEtiqueta();
  sincronizarMedidasEtiqueta();
 }, 350);
}

function sincronizarMedidasEtiqueta() {
 const d = disenoActualEtiquetas;
 if (!d) return;
 document.querySelectorAll("[data-medida]").forEach(rango => {
  if (rango.dataset.medida === "codigoLargoMm") rango.max = String(largoMaxCodigoMm());
  const valor = Math.round(medidaEtiqueta(rango.dataset.medida));
  if (Number(rango.value) !== valor) rango.value = valor;
 });
 document.querySelectorAll("[data-medida-texto]").forEach(texto => {
  const campo = texto.dataset.medidaTexto;
  const auto = (campo === "codigoLargoMm" || campo === "codigoAltoMm") && !(Number(d[campo]) > 0);
  texto.textContent = auto ? "Auto" : Math.round(medidaEtiqueta(campo)) + " " + (UNIDAD_MEDIDA_ETIQUETA[campo] || "mm");
 });
}

function cambiarMedidaEtiqueta(campo, valor) {
 const limites = limitesMedidaEtiqueta(campo);
 const d = disenoActualEtiquetas;
 const n = Number(valor);
 if (!limites || !d || !Number.isFinite(n)) return;

 const medida = Math.min(limites[1], Math.max(limites[0], Math.round(n)));
 d[campo] = medida;
 if (campo === "etiquetaLargoMm" && Number(d.codigoLargoMm) > largoMaxCodigoMm()) d.codigoLargoMm = largoMaxCodigoMm();
 crecerEtiquetaParaContenido();
 d.nombre = "Personalizada";

 sincronizarMedidasEtiqueta();
 programarRefrescoEtiqueta();
}

// Mantener apretado "+" o "−" sigue cambiando la medida.
let esperaPasoEtiqueta = 0;
let repetirPasoEtiqueta = 0;

function empezarPasoEtiqueta(campo, paso, evento) {
 if (evento) evento.preventDefault();
 detenerPasoEtiqueta();
 const dar = () => cambiarMedidaEtiqueta(campo, medidaEtiqueta(campo) + paso);
 dar();
 esperaPasoEtiqueta = setTimeout(() => { repetirPasoEtiqueta = setInterval(dar, 70); }, 380);
}

function detenerPasoEtiqueta() {
 clearTimeout(esperaPasoEtiqueta);
 clearInterval(repetirPasoEtiqueta);
}

function restablecerCodigoTamanoEtiqueta() {
 disenoActualEtiquetas.codigoLargoMm = null;
 disenoActualEtiquetas.codigoAltoMm = null;
 crecerEtiquetaParaContenido();
 renderPlantillasPredisenoEtiquetas();
 renderPanelInformacionEtiqueta();
 renderPanelFormatoEtiqueta();
 pintarVistaVivaEtiqueta();
}

// La etiqueta de "Así se va a ver": con tu primer producto de la lista (o uno de ejemplo), a escala para que quepa.
function pintarVistaVivaEtiqueta() {
 const lienzo = document.getElementById("etiquetaVivoLienzo");
 const marco = document.getElementById("etiquetaVivoMarco");
 const d = disenoActualEtiquetas;
 if (!lienzo || !marco || !d) return;

 const primero = itemsCodigosBarras.length ? productoParaEtiqueta(itemsCodigosBarras[0].productoId) : null;
 // En la etiquetadora cada etiqueta sale del ancho de la cinta (58 mm) y el alto del diseno: la vista previa muestra eso mismo.
 const dis = esHorizontalEtiqueta() ? disenoHorizontalEtiqueta() : esEtiquetadora() ? { ...disenoBaseEtiquetadora(), altoMm: altoEtiquetadoraMm() - 1 } : d;
 lienzo.innerHTML = construirUnaEtiquetaHtml(primero || ITEM_EJEMPLO_PLANTILLA_ETIQUETA, dis);

 const anchoPx = dis.anchoMm * MM_A_PX_MINIATURA;
 const altoPx = dis.altoMm * MM_A_PX_MINIATURA;
 const disponible = Math.max(180, (marco.parentElement?.clientWidth || 320) - 8);
 const escala = Math.min(disponible / anchoPx, 420 / altoPx, 2.4);

 lienzo.style.width = anchoPx + "px";
 lienzo.style.height = altoPx + "px";
 lienzo.style.transform = "scale(" + escala.toFixed(3) + ")";
 marco.style.width = Math.round(anchoPx * escala) + "px";
 marco.style.height = Math.round(altoPx * escala) + "px";

 const medida = document.getElementById("etiquetaVivoMedida");
 if (medida) medida.textContent = (tamanoPapelActual?.nombre ? tamanoPapelActual.nombre + " · " : "") + (esHorizontalEtiqueta() ? "a lo largo · " : "") + dis.anchoMm + " × " + dis.altoMm + " mm";
}

function actualizarTextoExtraEtiqueta(valor) {
 disenoActualEtiquetas.textoExtra = String(valor || "").slice(0, 60);
 crecerEtiquetaParaContenido();
 programarRefrescoEtiqueta();
 recordarDisenoEtiquetasEquipo();
}

// Esta computadora recuerda el ultimo diseno y papel (la impresora de etiquetas es de cada computadora): no hay que elegirlos otra vez.
const CLAVE_DISENO_ETIQUETAS_EQUIPO = "nexo_etiquetas_diseno_equipo";

function recordarDisenoEtiquetasEquipo() {
 if (!disenoActualEtiquetas || !tamanoPapelActual) return;
 try { localStorage.setItem(CLAVE_DISENO_ETIQUETAS_EQUIPO, JSON.stringify({ diseno: disenoActualEtiquetas, papel: tamanoPapelActual })); } catch (error) { /* sin almacenamiento */ }
}

function leerDisenoEtiquetasEquipo() {
 try {
  const guardado = JSON.parse(localStorage.getItem(CLAVE_DISENO_ETIQUETAS_EQUIPO) || "null");
  const d = guardado?.diseno;
  const p = guardado?.papel;
  const numeros = [d?.anchoMm, d?.altoMm, d?.columnas, d?.margenMm, d?.espaciadoMm, p?.anchoMm];
  if (!d || !p || !numeros.every(n => Number.isFinite(Number(n)) && Number(n) > 0 || n === 0)) return null;
  if (p.altoMm !== null && !Number.isFinite(Number(p.altoMm))) return null;
  return { diseno: { ...d }, papel: { ...p } };
 } catch (error) { return null; }
}

function construirUnaEtiquetaHtml(item, diseno) {
 let barcodeHtml = "";

 if (diseno.mostrarCodigoBarras && item.codigo && typeof JsBarcode === "function") {
 const svg =
 document.createElementNS("http://www.w3.org/2000/svg", "svg");

 try {
 JsBarcode(svg, item.codigo, {
 format: "CODE128",
 width: 1.4,
 height: Math.max(20, (Number(diseno.codigoAltoMm) > 0 ? Number(diseno.codigoAltoMm) * 3 : diseno.altoMm * 1.2)),
 fontSize: 10,
 margin: 2,
 displayValue: diseno.mostrarNumeroCodigo
 });

 svg.setAttribute("style", "display:block;width:100%;height:100%;");
 // Barras con bordes nitidos (sin suavizado): en una etiquetadora termica el suavizado las vuelve grises y borrosas.
 svg.setAttribute("shape-rendering", "crispEdges");
 if (Number(diseno.codigoLargoMm) > 0 || Number(diseno.codigoAltoMm) > 0) svg.setAttribute("preserveAspectRatio", "none");
 barcodeHtml = svg.outerHTML;
 } catch (error) {
 console.warn("No se pudo generar codigo de barras para", item.codigo, error);
 }
 }

 if (diseno.horizontal) return construirEtiquetaHorizontalHtml(item, diseno, barcodeHtml);

 return `
 <div class="etiqueta-producto" style="width:${diseno.anchoMm}mm;height:${diseno.altoMm}mm;border:1px solid ${item.__color || "#d0d5dd"};${item.__color ? `border-top:3px solid ${item.__color};` : ""}border-radius:6px;padding:4px;text-align:center;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;">
 ${cabeceraNegocioEtiqueta(diseno)}
 ${diseno.mostrarNombre ? `<strong style="flex:none;font-size:${Number(diseno.nombreTamano) > 0 ? Number(diseno.nombreTamano) : 11}px;line-height:1.15;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">${escaparPOS(item.nombre)}</strong>` : ""}
 ${diseno.mostrarMarca && item.marca ? `<small style="flex:none;font-size:9px;line-height:1.1;color:#475467;">${escaparPOS(item.marca)}</small>` : ""}
 ${diseno.mostrarCategoria && item.categoria ? `<small style="flex:none;font-size:9px;line-height:1.1;color:#475467;">${escaparPOS(item.categoria)}</small>` : ""}
 ${barcodeHtml ? `<div class="etiqueta-barcode" style="${Number(diseno.codigoAltoMm) > 0 ? `flex:none;height:${Number(diseno.codigoAltoMm)}mm;` : "flex:1 1 0;min-height:24px;"}width:${Number(diseno.codigoLargoMm) > 0 ? `${Number(diseno.codigoLargoMm)}mm;max-width:100%;` : "100%;"}">${barcodeHtml}</div>` : (diseno.mostrarCodigoBarras ? `<small style="font-size:9px;color:#b42318;">Sin código</small>` : "")}
 ${diseno.mostrarPrecio ? `<span style="flex:none;font-size:12px;line-height:1.15;font-weight:700;">${typeof dinero === "function" ? dinero(item.precio || 0) : item.precio}</span>` : ""}
 ${textoExtraEtiqueta(diseno)}
 </div>
 `;
}

// Etiqueta "a lo largo": la cinta de 62 mm es el ALTO de la etiqueta y el largo lo eliges tu. Logo a la izquierda, lo demas a la derecha, todo mas grande.
function construirEtiquetaHorizontalHtml(item, d, barcodeHtml) {
 const nombrePx = Number(d.nombreTamano) > 0 ? Number(d.nombreTamano) : 20;
 const precioPx = Math.max(14, Math.round(nombrePx * 1.2));
 const marca = cabeceraNegocioEtiqueta(d);
 const extra = textoExtraEtiqueta(d);
 const anchoLogo = Number(d.logoAnchoMm) > 0 ? Number(d.logoAnchoMm) : 40;
 const anchoIzq = Math.round(Math.min(d.mostrarLogo ? anchoLogo : 0, d.anchoMm * 0.45) || d.anchoMm * 0.3);
 const izquierda = marca || extra
  ? `<div style="flex:none;width:${anchoIzq}mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5mm;overflow:hidden;">${marca}${extra}</div>`
  : "";
 const codigo = barcodeHtml
  ? `<div class="etiqueta-barcode" style="flex:none;height:${Number(d.codigoAltoMm)}mm;width:${Number(d.codigoLargoMm) > 0 ? `${Number(d.codigoLargoMm)}mm;max-width:100%;` : "100%;"}">${barcodeHtml}</div>`
  : (d.mostrarCodigoBarras ? `<small style="font-size:11px;color:#b42318;">Sin código</small>` : "");

 return `
 <div class="etiqueta-producto etiqueta-horizontal" style="width:${d.anchoMm}mm;height:${d.altoMm}mm;box-sizing:border-box;border:1px solid #d0d5dd;border-radius:6px;padding:2mm;text-align:center;overflow:hidden;display:flex;flex-direction:row;align-items:center;gap:2mm;">
 ${izquierda}
 <div style="flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5mm;">
 ${d.mostrarNombre ? `<strong style="flex:none;font-size:${nombrePx}px;line-height:1.15;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">${escaparPOS(item.nombre)}</strong>` : ""}
 ${d.mostrarMarca && item.marca ? `<small style="flex:none;font-size:11px;line-height:1.1;color:#475467;">${escaparPOS(item.marca)}</small>` : ""}
 ${d.mostrarCategoria && item.categoria ? `<small style="flex:none;font-size:11px;line-height:1.1;color:#475467;">${escaparPOS(item.categoria)}</small>` : ""}
 ${codigo}
 ${d.mostrarPrecio ? `<span style="flex:none;font-size:${precioPx}px;line-height:1.15;font-weight:800;">${typeof dinero === "function" ? dinero(item.precio || 0) : item.precio}</span>` : ""}
 </div>
 </div>
 `;
}

function construirTituloSeccionEtiqueta(celda) {
 return `<div class="etiqueta-seccion" style="grid-column:1 / -1;height:${SECCION_ALTO_MM}mm;background:${celda.color};color:#fff;font-weight:800;font-size:15px;line-height:${SECCION_ALTO_MM}mm;padding:0 3mm;border-radius:4px;box-sizing:border-box;overflow:hidden;white-space:nowrap;-webkit-print-color-adjust:exact;print-color-adjust:exact;">${escaparPOS(celda.texto)}</div>`;
}

function construirHtmlGridEtiquetas(productos, diseno) {
 const etiquetas =
 productos.map(producto => producto.__titulo ? construirTituloSeccionEtiqueta(producto) : construirUnaEtiquetaHtml(producto, diseno)).join("");

 return `<div class="hoja-etiquetas" style="display:grid;grid-template-columns:repeat(${diseno.columnas},1fr);gap:${diseno.espaciadoMm}mm;padding:${diseno.margenMm}mm;">${etiquetas}</div>`;
}

// Barras Code128 en ceros y unos (las mismas que dibuja la vista previa) para que el servidor las trace en el PDF.
function barrasBinariasEtiqueta(codigo, cache) {
 if (!codigo || typeof JsBarcode !== "function") return "";
 if (cache.has(codigo)) return cache.get(codigo);

 let binario = "";

 try {
 const salida = {};
 JsBarcode(salida, String(codigo), { format: "CODE128" });
 binario = (salida.encodings || []).map(e => e.data).join("");
 } catch (error) { /* codigo que no se puede codificar: la etiqueta sale sin barras */ }

 cache.set(codigo, binario);
 return binario;
}

async function descargarPdfEtiquetas(boton) {
 const paginas = construirPaginasVistaPreviaEtiquetas();

 if (!paginas.length) {
 alertaPOS("Agrega al menos un producto a tu lista.", "Sin productos", "alerta");
 return;
 }

 const cache = new Map();
 const textoOriginal = boton ? boton.textContent : "";

 if (boton) { boton.disabled = true; boton.textContent = "Preparando PDF..."; }

 try {
 const respuesta = await fetch("/etiquetas/pdf", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify({
 nombre: "etiquetas",
 diseno: { ...disenoActualEtiquetas, nombreNegocio: negocioParaEtiqueta().nombre || "" },
 papel: tamanoPapelActual,
 paginas: paginas.map(pagina => pagina.map(celda => celda.__titulo
 ? { __titulo: true, texto: celda.texto, color: celda.color }
 : { nombre: celda.nombre, marca: celda.marca, categoria: celda.categoria, precio: celda.precio, codigo: celda.codigo, __color: celda.__color, barras: barrasBinariasEtiqueta(celda.codigo, cache) }))
 })
 });

 if (!respuesta.ok) {
 const datos = await respuesta.json().catch(() => ({}));
 throw new Error(datos.error || "No se pudo armar el PDF.");
 }

 const archivo = await respuesta.blob();
 const enlace = document.createElement("a");
 enlace.href = URL.createObjectURL(archivo);
 enlace.download = "etiquetas-nexo.pdf";
 document.body.appendChild(enlace);
 enlace.click();
 enlace.remove();
 setTimeout(() => URL.revokeObjectURL(enlace.href), 10000);
 } catch (error) {
 alertaPOS(error.message || "No se pudo armar el PDF.", "Error", "alerta");
 } finally {
 if (boton) { boton.disabled = false; boton.textContent = textoOriginal; }
 }
}

// Una sola etiqueta del primer producto, para revisarla antes de imprimir todas. La lista no cambia.
function imprimirPruebaEtiqueta() {
 const lista = itemsCodigosBarras;
 const primero = lista.find(item => item.cantidad > 0 && productoParaEtiqueta(item.productoId));
 itemsCodigosBarras = primero ? [{ ...primero, cantidad: 1 }] : [];
 try { imprimirEtiquetas(); } finally { itemsCodigosBarras = lista; }
}

function imprimirEtiquetas() {
 if (itemsCodigosBarras.length === 0) {
 alertaPOS("Agrega al menos un producto a tu lista.", "Sin productos", "alerta");
 return;
 }

 const paginas = construirPaginasVistaPreviaEtiquetas();

 if (paginas.length === 0) {
 alertaPOS("No hay etiquetas para imprimir.", "Sin productos", "alerta");
 return;
 }

 const sinCodigo = itemsCodigosBarras.filter(item => {
 const producto = productoParaEtiqueta(item.productoId);
 return producto && !producto.codigo;
 }).length;

 const negocio =
 (typeof configuracionNegocio === "function" ? configuracionNegocio() : {}) || {};

 const papel = tamanoPapelActual;

 const porEtiqueta = papel.nombre === "Etiquetadora 62 mm";
 const altoEtiqueta = altoEtiquetadoraMm();

 const paginasHtml = porEtiqueta
 ? instanciasEtiquetasAImprimir().map(producto => esHorizontalEtiqueta()
 ? `<div class="hoja-etiquetas-pagina rollo" style="position:relative;width:${papel.anchoMm}mm;height:${altoEtiqueta}mm;overflow:hidden;"><div style="position:absolute;left:0;top:0;width:${altoEtiqueta}mm;height:${papel.anchoMm - 4}mm;transform-origin:0 0;transform:translateX(${papel.anchoMm - 2}mm) rotate(90deg);">${htmlEtiquetaSuelta(producto)}</div></div>`
 : `<div class="hoja-etiquetas-pagina rollo">${htmlEtiquetaSuelta(producto)}</div>`).join("")
 : paginas.map(pagina => `<div class="hoja-etiquetas-pagina">${construirHtmlGridEtiquetas(pagina, disenoActualEtiquetas)}</div>`).join("");

 const ventana =
 window.open("", "_blank", "width=900,height=720");

 if (!ventana) {
 alertaPOS("Tu navegador bloqueó la ventana de impresión. Permite ventanas emergentes para Nexo POS e intenta de nuevo.", "Ventana bloqueada", "alerta");
 return;
 }

 ventana.document.write(`
 <html>
 <head>
 <title>Etiquetas - ${escaparPOS(negocio.nombre || "")}</title>
 <style>
 body{font-family:Arial,sans-serif;color:#111827;padding:0;margin:0;}
 .encabezado-impresion{padding:14px 20px 0;font-size:11px;color:#475467;}
 .etiqueta-producto{page-break-inside:avoid;}
 .hoja-etiquetas-pagina{page-break-after:always;}
 .hoja-etiquetas-pagina:last-child{page-break-after:auto;}
 @page{size:${papel.anchoMm}mm${porEtiqueta ? ` ${altoEtiqueta}mm` : papel.altoMm != null ? ` ${papel.altoMm}mm` : ""};margin:0;}
 .rollo .etiqueta-producto{box-sizing:border-box;margin:0 auto;border:0 !important;padding:1mm !important;}
 .rollo svg{max-width:100%;height:auto;}
 @media print{
 .encabezado-impresion{display:none;}
 .etiqueta-producto{break-inside:avoid;}
 }
 </style>
 </head>
 <body>
 <p class="encabezado-impresion">Imprime a escala 100% (sin "ajustar a página") para que el tamaño real coincida con lo elegido.${sinCodigo ? ` ${sinCodigo} producto(s) sin código se imprimen sin barras.` : ""}</p>
 ${paginasHtml}
 <script>window.print();</script>
 </body>
 </html>
 `);
 ventana.document.close();
}

// ---- Cola de impresion: se arma en el celular y la imprime la computadora del negocio ----
const CLAVE_RECIBE_ETIQUETAS = "nexo_etiquetas_recibe";
let productosForzadosEtiquetas = null;
let trabajosColaEtiquetas = [];
let temporizadorColaEtiquetas = null;
let ultimoTrabajoAvisadoEtiquetas = 0;
let relojEstadoColaEtiquetas = null;
let estadoColaEtiquetas = { ultima: 0, error: "", pendientes: 0 };

function textoEstadoColaEtiquetas() {
 if (!recibeEtiquetasEnEsteEquipo()) return "";
 if (!estadoColaEtiquetas.ultima) return "Revisando por primera vez…";
 const segundos = Math.max(0, Math.round((Date.now() - estadoColaEtiquetas.ultima) / 1000));
 const cuando = segundos < 5 ? "ahora" : `hace ${segundos} s`;
 if (estadoColaEtiquetas.error) return `⚠ ${estadoColaEtiquetas.error} (última revisión ${cuando})`;
 return `✓ Escuchando · última revisión ${cuando} · ${estadoColaEtiquetas.pendientes} pendiente(s)`;
}

function pintarEstadoColaEtiquetas() {
 document.querySelectorAll(".etq-recibe-estado").forEach(nodo => {
  nodo.textContent = textoEstadoColaEtiquetas();
  nodo.classList.toggle("etq-recibe-error", Boolean(estadoColaEtiquetas.error));
 });
}

const recibeEtiquetasEnEsteEquipo = () => localStorage.getItem(CLAVE_RECIBE_ETIQUETAS) === "1";
const nombreEquipoEtiquetas = () => (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? "Celular" : "Computadora");

function barraRecibeEtiquetasHtml() {
 return `<div class="etq-recibe">
 <div class="etq-fila-txt"><b>Esta computadora imprime lo que mandes del celular</b><small>Déjala con Nexo abierto. Cuando llegue una etiqueta te sale un aviso con el botón Imprimir.</small><small class="etq-recibe-estado">${escaparPOS(textoEstadoColaEtiquetas())}</small></div>
 <label class="etq-sw"><input type="checkbox" ${recibeEtiquetasEnEsteEquipo() ? "checked" : ""} onchange="cambiarRecibeEtiquetas(this.checked)"><i></i></label>
 </div>${puedeImprimirSola() && recibeEtiquetasEnEsteEquipo() ? selectorImpresoraEtiquetasHtml() : ""}`;
}

function selectorImpresoraEtiquetasHtml() {
 setTimeout(llenarImpresorasEtiquetas, 0);
 return `<label class="etq-recibe"><div class="etq-fila-txt"><b>Que salgan solas</b><small>Sin aviso ni ventana: van directo a la impresora de etiquetas.</small></div><select class="etq-impresora" onchange="cambiarImpresoraEtiquetas(this.value)"></select></label>`;
}

function cambiarRecibeEtiquetas(activo) {
 localStorage.setItem(CLAVE_RECIBE_ETIQUETAS, activo ? "1" : "0");
 iniciarColaEtiquetas();
 if (!activo) pintarAvisoColaEtiquetas();
}

async function mandarEtiquetasALaCola(boton) {
 const items = itemsCodigosBarras.filter(item => item.cantidad > 0 && productoParaEtiqueta(item.productoId));
 if (!items.length) {
  alertaPOS("Agrega al menos un producto a tu lista.", "Sin productos", "alerta");
  return;
 }

 const productos = items.map(item => {
  const p = productoParaEtiqueta(item.productoId);
  return { nombre: p.nombre, codigo: p.codigo || "", precio: p.precio || 0, marca: p.marca || "", categoria: p.categoria || "" };
 });

 if (boton) boton.disabled = true;
 try {
  const respuesta = await fetch("/etiquetas-cola", {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({
    productos,
    items: items.map((item, indice) => ({ indice, cantidad: item.cantidad })),
    diseno: disenoActualEtiquetas,
    papelNombre: tamanoPapelActual.nombre,
    enviadoPor: nombreEquipoEtiquetas()
   })
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo mandar.");
  mostrarToastPOS(`Listo: ${datos.total} etiqueta(s) mandadas. En la computadora del negocio sale el aviso para imprimir.`, { titulo: "Mandado", tipo: "exito" });
 } catch (error) {
  alertaPOS(error.message || "No se pudo mandar. Revisa tu internet e intenta otra vez.", "No se mandó", "alerta");
 } finally {
  if (boton) boton.disabled = false;
 }
}

function pitidoColaEtiquetas() {
 try {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const ctx = new Audio();
  const osc = ctx.createOscillator();
  osc.frequency.value = 880;
  osc.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.18);
 } catch (error) { /* sin sonido, no pasa nada */ }
}

async function revisarColaEtiquetas() {
 if (!recibeEtiquetasEnEsteEquipo()) return; // tambien con la pestana tapada: el aviso queda esperando
 if (!document.querySelector(".sidebar")?.offsetParent) return; // todavia sin sesion

 try {
  const respuesta = await fetch("/etiquetas-cola");
  if (!respuesta.ok) {
   estadoColaEtiquetas = { ultima: Date.now(), error: respuesta.status === 401 || respuesta.status === 403 ? "Esta cuenta no tiene permiso para recibir etiquetas" : `El servidor no contestó bien (${respuesta.status})`, pendientes: 0 };
   pintarEstadoColaEtiquetas();
   return;
  }
  const datos = await respuesta.json().catch(() => ({}));
  trabajosColaEtiquetas = datos.ok ? (datos.trabajos || []) : [];
  estadoColaEtiquetas = { ultima: Date.now(), error: "", pendientes: trabajosColaEtiquetas.length };
 } catch (error) {
  estadoColaEtiquetas = { ultima: Date.now(), error: "Sin internet un momento, se reintenta solo", pendientes: 0 };
  pintarEstadoColaEtiquetas();
  return;
 }
 pintarEstadoColaEtiquetas();

 const masNuevo = trabajosColaEtiquetas.reduce((mayor, t) => Math.max(mayor, t.id), 0);
 if (masNuevo > ultimoTrabajoAvisadoEtiquetas) {
  ultimoTrabajoAvisadoEtiquetas = masNuevo;
  pitidoColaEtiquetas();
  if (typeof prepararLogoEtiqueta === "function") prepararLogoEtiqueta();
 }

 pintarAvisoColaEtiquetas();
 imprimirSolasColaEtiquetas();
}

function iniciarColaEtiquetas() {
 if (temporizadorColaEtiquetas) clearInterval(temporizadorColaEtiquetas);
 temporizadorColaEtiquetas = null;
 if (!recibeEtiquetasEnEsteEquipo()) return;
 temporizadorColaEtiquetas = setInterval(revisarColaEtiquetas, impresoraEtiquetas() ? 5000 : 15000);
 if (!relojEstadoColaEtiquetas) relojEstadoColaEtiquetas = setInterval(pintarEstadoColaEtiquetas, 5000);
 revisarColaEtiquetas();
}

function pintarAvisoColaEtiquetas() {
 let aviso = document.getElementById("etqColaAviso");

 if (!recibeEtiquetasEnEsteEquipo() || !trabajosColaEtiquetas.length) {
  if (aviso) aviso.remove();
  return;
 }

 if (!aviso) {
  aviso = document.createElement("div");
  aviso.id = "etqColaAviso";
  aviso.className = "etq-cola-aviso";
  document.body.appendChild(aviso);
 }

 const t = trabajosColaEtiquetas[0];
 const mas = trabajosColaEtiquetas.length - 1;
 aviso.innerHTML = `
 <div class="etq-cola-texto"><b>${escaparPOS(t.enviadoPor || "Otro equipo")} mandó ${t.totalEtiquetas} etiqueta(s)</b><small>${escaparPOS(t.resumen || "")}${mas > 0 ? ` · y ${mas} envío(s) más esperando` : ""}</small></div>
 <button type="button" class="etq-cola-imprimir" onclick="imprimirTrabajoColaEtiquetas(${t.id})">${iconoUISVG("printer")} Imprimir</button>
 <button type="button" class="etq-cola-quitar" onclick="quitarTrabajoColaEtiquetas(${t.id})" title="Quitar este envío sin imprimir">Quitar</button>`;
}

async function quitarTrabajoColaEtiquetas(id) {
 try { await fetch(`/etiquetas-cola/${id}`, { method: "DELETE" }); } catch (error) { /* se reintenta en el siguiente repaso */ }
 trabajosColaEtiquetas = trabajosColaEtiquetas.filter(t => t.id !== id);
 pintarAvisoColaEtiquetas();
}

// Impresora para que lo del celular salga solo (se guarda en esta computadora). Vacia = se avisa y se imprime con el boton.
const CLAVE_IMPRESORA_ETIQUETAS = "nexo_impresora_etiquetas";
const puedeImprimirSola = () => typeof window.nexoDesktop?.printTicket === "function" && typeof window.nexoDesktop?.listPrinters === "function";
const impresoraEtiquetas = () => (puedeImprimirSola() ? localStorage.getItem(CLAVE_IMPRESORA_ETIQUETAS) || "" : "");
const fallidosColaEtiquetas = new Set();
let imprimiendoSolaEtiquetas = false;

async function llenarImpresorasEtiquetas() {
 const select = document.querySelector(".etq-impresora");
 if (!select) return;
 const actual = impresoraEtiquetas();
 const lista = (await window.nexoDesktop.listPrinters().catch(() => null))?.printers || [];
 const nombres = lista.map(p => String(p.name || "")).filter(Boolean);
 if (actual && !nombres.includes(actual)) nombres.push(actual);
 select.innerHTML = '<option value="">No, avísame y yo le doy Imprimir</option>' +
  nombres.map(n => `<option value="${escaparPOS(n)}" ${n === actual ? "selected" : ""}>Sí, sola en ${escaparPOS(n)}</option>`).join("");
}

function cambiarImpresoraEtiquetas(nombre) {
 localStorage.setItem(CLAVE_IMPRESORA_ETIQUETAS, nombre);
 fallidosColaEtiquetas.clear();
 iniciarColaEtiquetas();
}

// La app recibe la pagina como una sola direccion (tope de 2 MB): las imagenes repetidas van una sola vez.
function compactarImagenesEtiquetas(html) {
 const imagenes = [];
 const sinRepetir = html.replace(/<script>window\.print\(\);<\/script>/g, "").replace(/ src="(data:image[^"]+)"/g, (todo, src) => {
  let i = imagenes.indexOf(src);
  if (i < 0) i = imagenes.push(src) - 1;
  return ` data-img="${i}"`;
 });
 if (!imagenes.length) return sinRepetir;
 return sinRepetir.replace("</body>", () => `<script>const L=${JSON.stringify(imagenes)};document.querySelectorAll("[data-img]").forEach(e=>e.src=L[e.dataset.img]);<\/script></body>`);
}

async function mandarDirectoEtiquetas(pagina) {
 // Son muchas: se parten en tandas, porque la app no recibe mas de 2 MB de una.
 const corte = /(?=<div class="(?:hoja-etiquetas-pagina|p)[ "])/;
 const [cabeza, ...hojas] = pagina.split(corte);
 if (hojas.length <= 80) return imprimirTandaEtiquetas(pagina);
 const fin = hojas[hojas.length - 1].indexOf("</body>");
 const pie = hojas[hojas.length - 1].slice(fin);
 hojas[hojas.length - 1] = hojas[hojas.length - 1].slice(0, fin);
 for (let i = 0; i < hojas.length; i += 80) await imprimirTandaEtiquetas(cabeza + hojas.slice(i, i + 80).join("") + pie);
}

async function imprimirTandaEtiquetas(pagina) {
 const html = compactarImagenesEtiquetas(pagina);
 if (encodeURIComponent(html).length > 1900000) throw new Error("Son demasiadas etiquetas para que salgan solas.");
 const medida = html.match(/@page\s*\{\s*size:\s*([\d.]+)mm(?:\s+([\d.]+)mm)?/);
 await window.nexoDesktop.printTicket({
  html, printerName: impresoraEtiquetas(), silent: true, copies: 1, openCashDrawer: false, cutPaper: false,
  ...(medida?.[2] ? { anchoMm: Number(medida[1]), altoMm: Number(medida[2]) } : {})
 });
}

async function imprimirTrabajoColaEtiquetas(id, sola = false) {
 const trabajo = trabajosColaEtiquetas.find(t => t.id === id);
 if (!trabajo) return false;
 const p = trabajo.payload || {};
 const abrirOriginal = window.open;
 let seAbrio = false;
 let pagina = "";

 // Sola: en lugar de abrir una ventana se junta la pagina y se manda directo a la impresora.
 window.open = (...args) => {
  const ventana = sola
   ? { document: { write: texto => { pagina += texto; }, close() {}, images: [] }, focus() {}, print() {} }
   : abrirOriginal.apply(window, args);
  seAbrio = Boolean(ventana);
  return ventana;
 };

 const guardado = { items: itemsCodigosBarras, diseno: disenoActualEtiquetas, papel: tamanoPapelActual, forzados: productosForzadosEtiquetas, agrupacion: agrupacionEtiquetas };
 try {
  if (p.soloLogo) {
   window.imprimirEtiquetaSoloLogo(p.soloLogo);
  } else {
   productosForzadosEtiquetas = (p.productos || []).map((producto, i) => ({ ...producto, id: -(i + 1) }));
   itemsCodigosBarras = (p.items || []).map(item => ({ productoId: -(Number(item.indice) + 1), cantidad: Number(item.cantidad) || 1 }));
   disenoActualEtiquetas = { ...guardado.diseno, ...(p.diseno || {}) };
   tamanoPapelActual = TAMANOS_PAPEL_ETIQUETAS.find(papel => papel.nombre === p.papelNombre) || tamanoPapelActual || TAMANOS_PAPEL_ETIQUETAS[0];
   agrupacionEtiquetas = { por: "ninguno", hojaNueva: false };
   imprimirEtiquetas();
  }
 } finally {
  window.open = abrirOriginal;
  itemsCodigosBarras = guardado.items;
  disenoActualEtiquetas = guardado.diseno;
  tamanoPapelActual = guardado.papel;
  productosForzadosEtiquetas = guardado.forzados;
  agrupacionEtiquetas = guardado.agrupacion;
 }

 if (!seAbrio) return false; // la ventana se bloqueo: queda pendiente para intentarlo otra vez
 if (sola) {
  try {
   await mandarDirectoEtiquetas(pagina);
  } catch (error) {
   mostrarToastPOS(`${error.message || "No se pudo imprimir."} Dale Imprimir en el aviso.`, { titulo: "Etiquetas", tipo: "alerta" });
   return false;
  }
 }
 try { await fetch(`/etiquetas-cola/${id}/impreso`, { method: "POST" }); } catch (error) { /* si falla, vuelve a salir el aviso */ }
 trabajosColaEtiquetas = trabajosColaEtiquetas.filter(t => t.id !== id);
 pintarAvisoColaEtiquetas();
 return true;
}

async function imprimirSolasColaEtiquetas() {
 if (imprimiendoSolaEtiquetas || !impresoraEtiquetas()) return;
 imprimiendoSolaEtiquetas = true;
 try {
  for (const t of [...trabajosColaEtiquetas]) {
   if (fallidosColaEtiquetas.has(t.id)) continue;
   await new Promise(listo => setTimeout(listo, 800)); // que termine de cargar el logo
   if (!(await imprimirTrabajoColaEtiquetas(t.id, true))) fallidosColaEtiquetas.add(t.id);
  }
 } finally {
  imprimiendoSolaEtiquetas = false;
 }
}

// Al volver a la pestana se revisa al instante (los navegadores frenan los relojes de las pestanas tapadas).
document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarColaEtiquetas(); });

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarColaEtiquetas);
else iniciarColaEtiquetas();
