async function cargarProveedores() {
 const respuesta =
 await fetch("/proveedores?estado=" + estadoProveedoresActual);

 if (!respuesta.ok) {
 throw new Error("No se pudieron cargar los proveedores");
 }

 const datos =
 await respuesta.json();

 proveedores =
 datos.proveedores || [];
}

async function mostrarProveedores() {
 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
 document.getElementById("pantallaProveedores").style.display = "block";
 estadoProveedoresActual = "activo";
 paginaProveedoresActual = 1;
 document.querySelectorAll("[data-proveedor-estado]").forEach(boton => {
  boton.classList.toggle("activo", boton.dataset.proveedorEstado === "activo");
 });
 const buscador = document.getElementById("buscarProveedores");
 if (buscador) buscador.value = "";

 try {
 await cargarProveedores();
 renderProveedores();
 } catch (error) {
 alert(error.message);
 }
}

function proveedoresFiltrados() {
 const texto =
 (document.getElementById("buscarProveedores")?.value || "")
 .toLowerCase()
 .trim();

 if (!texto) return proveedores;

 return proveedores.filter(proveedor =>
 String(proveedor.nombre || "").toLowerCase().includes(texto)
 ||
 String(proveedor.contacto || "").toLowerCase().includes(texto)
 ||
 String(proveedor.telefono || "").toLowerCase().includes(texto)
 ||
 String(proveedor.correo || "").toLowerCase().includes(texto)
 );
}

function buscarProveedores() {
 paginaProveedoresActual = 1;
 renderProveedores();
}

async function cambiarEstadoProveedores(estado) {
 estadoProveedoresActual = estado;
 paginaProveedoresActual = 1;
 document.querySelectorAll("[data-proveedor-estado]").forEach(boton => {
  boton.classList.toggle("activo", boton.dataset.proveedorEstado === estado);
 });
 await cargarProveedores();
 renderProveedores();
}

function cambiarPaginaProveedores(pagina) {
 paginaProveedoresActual = pagina;
 renderProveedores();
}

function renderProveedores() {
 const tabla =
 document.getElementById("tablaProveedores");

 if (!tabla) return;

 const filtrados =
 proveedoresFiltrados();

 document.getElementById("proveedoresTotal").textContent =
 proveedores.length;

 document.getElementById("proveedoresProductos").textContent =
 proveedores.reduce(
 (total, proveedor) =>
 total + Number(proveedor.productos || 0),
 0
 );

 document.getElementById("proveedoresSinContacto").textContent =
 proveedores.filter(
 proveedor =>
 !proveedor.telefono && !proveedor.correo
 ).length;

 if (filtrados.length === 0) {
 tabla.innerHTML = `
 <tr>
 <td colspan="6" class="proveedores-vacio">
 No hay proveedores para mostrar.
 </td>
 </tr>
 `;
 document.getElementById("proveedoresPaginacionTexto").textContent = "";
 renderPaginacion("paginacionProveedores", 0, 1, TAMANO_PAGINA_PROVEEDORES, "cambiarPaginaProveedores");
 return;
 }

 const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANO_PAGINA_PROVEEDORES));
 paginaProveedoresActual = Math.min(paginaProveedoresActual, totalPaginas);
 const inicio = (paginaProveedoresActual - 1) * TAMANO_PAGINA_PROVEEDORES;
 const pagina = filtrados.slice(inicio, inicio + TAMANO_PAGINA_PROVEEDORES);

 tabla.innerHTML =
 pagina.map(proveedor => `
 <tr>
 <td>
 <strong>${proveedor.nombre}</strong>
 <span>${proveedor.notas || "Sin notas"}</span>
 </td>
 <td>${proveedor.contacto || "-"}</td>
 <td>${proveedor.telefono || "-"}</td>
 <td>${proveedor.correo || "-"}</td>
 <td>
 <span class="proveedor-productos">
 ${Number(proveedor.productos || 0)}
 </span>
 </td>
 <td class="acciones-proveedores">
 ${estadoProveedoresActual === "activo" ? `
 <button onclick="verProductosProveedor('${encodeURIComponent(proveedor.nombre)}')">
 Productos
 </button>
 <button onclick="editarProveedor(${proveedor.id})">
 Editar
 </button>
 <button onclick="mostrarReglasPrecios('${encodeURIComponent(proveedor.nombre)}')">
 Precios
 </button>
 <button class="btn-proveedor-baja" onclick="desactivarProveedor(${proveedor.id})">
 Baja
 </button>
 ` : `
 <button class="btn-proveedor-reactivar" onclick="reactivarProveedor(${proveedor.id})">
 Reactivar
 </button>
 `}
 </td>
 </tr>
 `).join("");

 document.getElementById("proveedoresPaginacionTexto").textContent =
 "Mostrando " + (inicio + 1) + " a " + Math.min(inicio + TAMANO_PAGINA_PROVEEDORES, filtrados.length) + " de " + filtrados.length + " proveedores";
 renderPaginacion("paginacionProveedores", filtrados.length, paginaProveedoresActual, TAMANO_PAGINA_PROVEEDORES, "cambiarPaginaProveedores");
}

async function reactivarProveedor(id) {
 const proveedor = proveedores.find(item => Number(item.id) === Number(id));
 if (!proveedor) return;

 const confirmar = await confirmarPOS(`Reactivar a ${proveedor.nombre}?`, "Reactivar proveedor", "info");
 if (!confirmar) return;

 const respuesta = await fetch(`/proveedores/${id}/activar`, { method: "PUT" });
 if (!respuesta.ok) {
 alert("No se pudo reactivar el proveedor");
 return;
 }

 await cargarProveedores();
 renderProveedores();
}

async function abrirNuevoProveedor(prellenado = {}) {
 const datos =
 await abrirFormularioCredito({
 titulo: "Nuevo proveedor",
 subtitulo: prellenado.nombre ? "Nexo prellenó estos datos -- revisalos antes de guardar" : "Registra datos de contacto y surtido",
 campos: camposProveedor(prellenado)
 });

 if (!datos) return;

 const respuesta =
 await fetch(
 "/proveedores",
 {
 method: "POST",
 headers: {
 "Content-Type": "application/json"
 },
 body: JSON.stringify(datos)
 }
 );

 if (!respuesta.ok) {
 alert("No se pudo crear el proveedor");
 return;
 }

 await cargarProveedores();
 renderProveedores();
}

async function editarProveedor(id) {
 const proveedor =
 proveedores.find(
 item =>
 Number(item.id) === Number(id)
 );

 if (!proveedor) return;

 const datos =
 await abrirFormularioCredito({
 titulo: "Editar proveedor",
 subtitulo: "Actualiza los datos del proveedor",
 campos: camposProveedor(proveedor)
 });

 if (!datos) return;

 const respuesta =
 await fetch(
 `/proveedores/${id}`,
 {
 method: "PUT",
 headers: {
 "Content-Type": "application/json"
 },
 body: JSON.stringify(datos)
 }
 );

 if (!respuesta.ok) {
 alert("No se pudo editar el proveedor");
 return;
 }

 await cargarProveedores();
 renderProveedores();
}

async function desactivarProveedor(id) {
 const proveedor =
 proveedores.find(
 item =>
 Number(item.id) === Number(id)
 );

 if (!proveedor) return;

 const confirmar =
 await confirmarPOS(
 `Dar de baja a ${proveedor.nombre}?`,
 "Baja de proveedor",
 "peligro"
 );

 if (!confirmar) return;

 const respuesta =
 await fetch(
 `/proveedores/${id}`,
 {
 method: "DELETE"
 }
 );

 if (!respuesta.ok) {
 alert("No se pudo dar de baja el proveedor");
 return;
 }

 await cargarProveedores();
 renderProveedores();
}

function verProductosProveedor(nombreCodificado) {
 const nombre =
 decodeURIComponent(nombreCodificado);

 mostrarInventario();

 const buscador =
 document.getElementById("buscarInventario");

 if (buscador) {
 buscador.value = nombre;
 buscarInventario();
 }
}

function camposProveedor(proveedor = {}) {
 return [
 {
 nombre: "nombre",
 etiqueta: "Nombre del proveedor",
 placeholder: "Ej. Truper, Urrea, Fiero",
 valor: proveedor.nombre || "",
 requerido: true
 },
 {
 nombre: "contacto",
 etiqueta: "Contacto",
 placeholder: "Nombre del vendedor",
 valor: proveedor.contacto || ""
 },
 {
 nombre: "telefono",
 etiqueta: "Telefono",
 placeholder: "Numero de contacto",
 valor: proveedor.telefono || ""
 },
 {
 nombre: "correo",
 etiqueta: "Correo",
 tipo: "email",
 placeholder: "ventas@proveedor.com",
 valor: proveedor.correo || ""
 },
 {
 nombre: "notas",
 etiqueta: "Notas",
 placeholder: "Dias de surtido, condiciones, ruta",
 valor: proveedor.notas || ""
 },
 // Agenda de pagos: con los dias de credito Nexo sugiere la fecha limite de pago al recibir "a deber".
 ...(typeof funcionBeta === "function" && funcionBeta("agenda_pagos") ? [{
 nombre: "diasCredito",
 etiqueta: "Días de crédito",
 tipo: "number",
 placeholder: "Ej. 15 (vacío = pago de contado)",
 valor: proveedor.dias_credito ?? ""
 }] : []),
 // Llegada sin factura: proveedores que nunca dan factura (Gafi, la camioneta). Lo que se recibe de ellos se cierra al momento.
 ...(typeof funcionBeta === "function" && funcionBeta("llegada_sin_factura") ? [{
 nombre: "noDaFactura",
 etiqueta: "¿Da factura?",
 tipo: "select",
 valor: proveedor.no_da_factura ? "1" : "",
 opciones: [
  { valor: "", etiqueta: "Sí, da factura" },
  { valor: "1", etiqueta: "No da factura (lo que recibo se cierra al momento)" }
 ]
 }] : [])
 ];
}

window.mostrarCatalogo = async function() {
 if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();

 asegurarPantallaCatalogo();

 const pantalla = document.getElementById("pantallaCatalogo");
 if (pantalla) pantalla.style.display = "block";

 if (typeof actualizarTopbarContexto === "function") {
  actualizarTopbarContexto("Catálogo de proveedores", "Las listas de precios de tus proveedores", "catalogo");
 }

 migrarCatalogosLocalesAlServidorSiHaceFalta();
 renderCatalogosProveedor();
};

// Fase 5 del plan "Catalogo Maestro Nexo": el autocompletado de
// "Agregar producto" ya solo lee del motor server-side
// (GET /catalogo-proveedor/buscar-codigo) -- si este equipo tiene
// catalogos guardados desde antes SOLO en localStorage (nunca
// subidos), se suben solos aqui, reusando exactamente el mismo flujo
// de subida manual de siempre (subirCatalogoAlServidor). Nunca se
// toca ni se borra el localStorage -- si algo falla (sin internet,
// etc.), el catalogo local sigue intacto y esto se reintenta la
// proxima vez que se abra esta pantalla. La bandera en memoria solo
// evita repetir la subida varias veces dentro de la misma sesion de
// pagina, no persiste entre recargas.
let migracionCatalogosLocalesHecha = false;
async function migrarCatalogosLocalesAlServidorSiHaceFalta() {
 if (migracionCatalogosLocalesHecha) return;
 migracionCatalogosLocalesHecha = true;

 const locales =
  typeof catalogosGuardados === "function" ? catalogosGuardados() : [];

 if (locales.length === 0) return;

 try {
  const respuesta = await fetch("/catalogo-proveedor");
  const datos = await respuesta.json();
  const proveedoresServidor = new Set(
   (datos.ok ? datos.catalogos : []).map(c => String(c.proveedor || "").trim().toLowerCase())
  );

  for (const catalogo of locales) {
   const clave = String(catalogo.proveedor || "").trim().toLowerCase();
   if (!clave || proveedoresServidor.has(clave)) continue;
   await subirCatalogoAlServidor(catalogo);
  }
 } catch (error) {
  console.error("No se pudieron migrar catalogos locales al servidor", error);
 }
}

// Muestra cuantas fotos de producto hay guardadas de forma permanente
// (no solo el resultado de la ultima importacion en esta sesion) -- antes
// no habia ninguna confirmacion visible de que las fotos ya subidas
// siguieran ahi al volver a esta pantalla o recargar la pagina.
async function cargarResumenFotosProducto() {
 const contenedor =
 document.getElementById("resumenFotosProducto");

 const botonVer =
 document.getElementById("btnVerFotosImportadas");

 if (!contenedor) return;

 try {
 const respuesta =
 await fetch("/fotos-producto-resumen");

 const datos =
 await respuesta.json();

 if (!datos.ok) throw new Error(datos.error || "No se pudo consultar");

 if (!datos.total) {
 contenedor.textContent = "Todavia no has importado fotos de producto.";
 if (botonVer) botonVer.style.display = "none";
 return;
 }

 const fecha =
 datos.ultimaActualizacion
 ? new Date(datos.ultimaActualizacion).toLocaleString("es-MX")
 : "";

 contenedor.innerHTML = `<strong>${datos.total}</strong> foto(s) de producto guardada(s)${fecha ? ` · ultima actualizacion: ${fecha}` : ""}`;

 if (botonVer) {
 botonVer.style.display = "inline-flex";
 botonVer.textContent = `Ver fotos importadas (${datos.total})`;
 }

 // Si la tabla ya estaba abierta (ej. justo despues de importar un
 // lote nuevo), se refresca con los datos mas recientes.
 const tabla =
 document.getElementById("tablaFotosImportadas");

 if (tabla && tabla.style.display !== "none") {
 cargarTablaFotosImportadas();
 }
 } catch (error) {
 contenedor.textContent = "No se pudo consultar cuantas fotos hay guardadas.";
 if (botonVer) botonVer.style.display = "none";
 }
}

async function alternarTablaFotosImportadas() {
 const tabla =
 document.getElementById("tablaFotosImportadas");

 const boton =
 document.getElementById("btnVerFotosImportadas");

 const buscador =
 document.getElementById("buscarFotoImportadaInput");

 if (!tabla) return;

 const abrir =
 tabla.style.display === "none";

 tabla.style.display = abrir ? "block" : "none";

 if (buscador) {
 buscador.style.display = abrir ? "block" : "none";
 if (!abrir) buscador.value = "";
 }

 if (boton) {
 boton.textContent = boton.textContent.replace(
 abrir ? "Ver" : "Ocultar",
 abrir ? "Ocultar" : "Ver"
 );
 }

 if (abrir) await cargarTablaFotosImportadas();
}

// Se guarda la lista completa una vez traida del servidor para poder
// filtrarla por codigo al instante mientras el usuario escribe, sin
// tener que volver a pedirla al servidor en cada tecla.
let fotosImportadasCache = [];

async function cargarTablaFotosImportadas() {
 const tabla =
 document.getElementById("tablaFotosImportadas");

 if (!tabla) return;

 tabla.innerHTML = "Cargando fotos importadas...";

 try {
 const respuesta =
 await fetch("/fotos-producto-lista");

 const datos =
 await respuesta.json();

 if (!datos.ok) throw new Error(datos.error || "No se pudo consultar");

 fotosImportadasCache = datos.fotos;

 renderTablaFotosImportadas(fotosImportadasCache);
 } catch (error) {
 tabla.innerHTML = "No se pudo cargar la lista de fotos importadas.";
 }
}

function filtrarTablaFotosImportadas(texto) {
 const textoNormalizado =
 String(texto || "").trim().toLowerCase();

 if (!textoNormalizado) {
 renderTablaFotosImportadas(fotosImportadasCache);
 return;
 }

 const filtradas =
 fotosImportadasCache.filter(foto =>
 foto.codigo.toLowerCase().includes(textoNormalizado)
 );

 renderTablaFotosImportadas(filtradas, textoNormalizado);
}

function renderTablaFotosImportadas(fotos, textoBusqueda = "") {
 const tabla =
 document.getElementById("tablaFotosImportadas");

 if (!tabla) return;

 if (fotos.length === 0) {
 tabla.innerHTML =
 textoBusqueda
 ? `Ningun codigo coincide con "${escaparPOS(textoBusqueda)}".`
 : "Todavia no has importado fotos de producto.";
 return;
 }

 tabla.innerHTML = `
 <table class="tabla-fotos-importadas">
 <thead>
 <tr>
 <th>Foto</th>
 <th>Codigo</th>
 <th>Producto</th>
 <th>Actualizado</th>
 </tr>
 </thead>
 <tbody>
 ${fotos.map(foto => `
 <tr>
 <td><img src="${foto.imagenUrl}" alt="" loading="lazy" class="tabla-fotos-importadas-thumb"></td>
 <td>${escaparPOS(foto.codigo)}</td>
 <td>${foto.producto ? escaparPOS(foto.producto) : "<span class=\"tabla-fotos-importadas-sin\">Sin producto dado de alta</span>"}</td>
 <td>${new Date(foto.actualizadoAt).toLocaleString("es-MX")}</td>
 </tr>
 `).join("")}
 </tbody>
 </table>
 `;
}

function asegurarPantallaCatalogo() {
 const pantalla =
 document.getElementById("pantallaCatalogo");

 if (!pantalla || pantalla.dataset.catalogoUi === "ok") return;

 pantalla.innerHTML = `
 <div class="catalogo-shell">
 <div class="catalogo-header">
 <div>
 <h2>Catálogo de proveedores</h2>
 <p id="catalogoHeaderContextual">Las listas de precios de tus proveedores. De aquí salen los datos al agregar un producto y al recibir mercancía.</p>
 </div>
 <div class="catalogo-actions">
 <button type="button" class="btn-catalogo-subir" onclick="abrirCargaCatalogo('nuevo')">
 Subir lista del proveedor
 </button>
 <button type="button" class="btn-catalogo-actualizar" onclick="aplicarPrecioMedioMayoreoCatalogoActual()">
 Actualizar mis precios
 </button>
 <div class="catalogo-mas">
 <button type="button" class="catalogo-mas-boton" onclick="alternarMenuMasCatalogo(event)">Más opciones</button>
 <div id="catalogoMasMenu" class="catalogo-mas-menu" hidden>
 <button type="button" onclick="cerrarMenuMasCatalogo(); document.getElementById('archivoCatalogoPDF').click()">Importar una lista en PDF</button>
 <button type="button" onclick="cerrarMenuMasCatalogo(); reVincularCatalogoActual()">Volver a conectar con mi inventario</button>
 </div>
 </div>
 <input type="file" id="archivoCatalogoVista" multiple accept=".xlsx,.csv" hidden>
 <input type="file" id="archivoCatalogoPDF" accept="application/pdf" hidden>
 </div>
 </div>

 <div id="catalogoPdfProgreso" class="catalogo-fotos-progreso" style="display:none;">
 <div id="catalogoPdfProgresoBarra" class="catalogo-fotos-progreso-barra"></div>
 </div>
 <p id="catalogoPdfEstadoTexto" class="catalogo-insight" style="display:none;"></p>

 <div id="catalogoPdfResumen" class="catalogo-filtros" style="display:none;">
 <button type="button" data-extraccion="" class="activo" onclick="cambiarFiltroExtraccionCatalogo('')">Todos</button>
 <button type="button" data-extraccion="completo" onclick="cambiarFiltroExtraccionCatalogo('completo')">🟢 <span id="catalogoPdfCompletosTexto">0</span> completos</button>
 <button type="button" data-extraccion="revision" onclick="cambiarFiltroExtraccionCatalogo('revision')">🟡 <span id="catalogoPdfRevisionTexto">0</span> necesitan revision</button>
 <button type="button" data-extraccion="no_identificado" onclick="cambiarFiltroExtraccionCatalogo('no_identificado')">🔴 <span id="catalogoPdfNoIdTexto">0</span> no identificados</button>
 <button type="button" class="btn-catalogo-subir" onclick="confirmarImportacionPdfCompletos()">Confirmar importacion</button>
 </div>

 <div class="catalogo-resumen">
 <div>
 <span>Listas cargadas</span>
 <strong id="catalogosTotal">0</strong>
 </div>
 <div>
 <span>Productos en las listas</span>
 <strong id="catalogosProductos">0</strong>
 </div>
 <div>
 <span>Conectados a tu inventario</span>
 <strong id="catalogosVinculados">0</strong>
 </div>
 <div>
 <span>Por revisar</span>
 <strong id="catalogosConflicto">0</strong>
 </div>
 <div>
 <span>Ultima actualizacion</span>
 <strong id="catalogosUltima">Sin datos</strong>
 </div>
 </div>

 <p id="catalogoInsight" class="catalogo-insight" style="display:none;"></p>

 <!-- Reporte de la ultima importacion. Vive aqui y no en un dialogo
      porque es una tabla que se lee con calma, no un aviso. -->
 <div class="catalogo-panel" id="panelCambiosImportacion" style="display:none;">
  <div class="catalogo-panel-head">
   <h3 id="cambiosImportacionTitulo">Que cambio</h3>
   <button type="button" onclick="cerrarCambiosImportacion()">Cerrar</button>
  </div>
  <p class="catalogo-insight" id="cambiosImportacionResumen"></p>
  <div class="catalogo-filtros" id="cambiosImportacionFiltros"></div>
  <div id="listaCambiosImportacion"></div>
 </div>

 <div class="catalogo-grid3">
 <div class="catalogo-panel catalogo-panel-sidebar">
 <div class="catalogo-panel-head">
 <h3>Mis proveedores</h3>
 </div>
 <div id="listaCatalogosProveedor"></div>
 </div>

 <div class="catalogo-panel catalogo-panel-productos">
 <div class="catalogo-filtros" id="catalogoFiltros">
 <button type="button" class="activo" data-estado="" onclick="cambiarFiltroCatalogo('')">Todos</button>
 <button type="button" data-estado="vinculado" onclick="cambiarFiltroCatalogo('vinculado')">Conectados</button>
 <button type="button" data-estado="sin_vincular" onclick="cambiarFiltroCatalogo('sin_vincular')">Sin conectar</button>
 <button type="button" data-estado="coincidencia_parcial" onclick="cambiarFiltroCatalogo('coincidencia_parcial')">Parecidos</button>
 <button type="button" data-estado="conflicto" onclick="cambiarFiltroCatalogo('conflicto')">Por revisar</button>
 </div>
 <div class="catalogo-buscador">
 <input type="text" id="buscarProductoCatalogoInput" placeholder="Buscar por codigo o nombre del producto..." oninput="buscarProductosCatalogoServidor(this.value)">
 </div>
 <div id="catalogoListaProductos" class="catalogo-lista-productos">
 <div class="catalogo-diagnostico-vacio">
 <strong>Sin catalogo seleccionado</strong>
 <span>Sube un catalogo o selecciona un proveedor de la izquierda.</span>
 </div>
 </div>
 <div id="catalogoPaginacion" class="catalogo-paginacion"></div>
 </div>

 <div class="catalogo-panel catalogo-panel-previa" id="catalogoPanelPrevia">
 <div class="catalogo-diagnostico-vacio">
 <strong>Vista previa</strong>
 <span>Selecciona un producto para ver su informacion.</span>
 </div>
 </div>
 </div>

 </div>
 </div>
 `;

 pantalla.dataset.catalogoUi = "ok";

 document
 .getElementById("archivoCatalogoVista")
 .addEventListener("change", event => {
 procesarArchivosCatalogo(event.target.files);
 event.target.value = "";
 });

 document
 .getElementById("archivoCatalogoPDF")
 .addEventListener("change", event => {
 const archivo = event.target.files?.[0];
 event.target.value = "";
 if (archivo) iniciarImportacionCatalogoPDF(archivo);
 });
}

// Cancela la importacion de fotos en curso: aborta la subida que este
// en vuelo en ese momento (no solo evita seguir con la siguiente).
let cancelarImportacionFotosFlag = false;
let controladorImportacionFotos = null;

function cancelarImportacionFotosProducto() {
 cancelarImportacionFotosFlag = true;
 controladorImportacionFotos?.abort();
}

function actualizarProgresoImportarFotos(fraccion) {
 const barra =
 document.getElementById("progresoImportarFotosBarra");

 if (!barra) return;

 const porcentaje =
 Math.round(Math.min(1, Math.max(0, fraccion)) * 100);

 barra.style.width = `${porcentaje}%`;
}

function marcarProgresoImportarFotosIndeterminado(activo) {
 const contenedor =
 document.getElementById("progresoImportarFotos");

 contenedor?.classList.toggle("catalogo-fotos-progreso-indeterminado", activo);
}

// Sube un zip usando XMLHttpRequest (en vez de fetch) porque es la unica
// forma de escuchar el avance real de la subida (xhr.upload.progress) --
// con fetch la barra no tenia forma de saber si un archivo grande ya iba
// a la mitad o seguia en cero, y se sentia trabada con zips pesados.
function subirZipFotosProducto(archivo, alAvanzar) {
 return new Promise((resolve, reject) => {
 const xhr =
 new XMLHttpRequest();

 controladorImportacionFotos = xhr;

 xhr.upload.addEventListener("progress", event => {
 if (event.lengthComputable) {
 alAvanzar(event.loaded / event.total);
 }
 });

 xhr.addEventListener("load", () => {
 const contentType =
 xhr.getResponseHeader("content-type") || "";

 if (!contentType.includes("application/json")) {
 reject(new Error(`Respuesta invalida del servidor (status ${xhr.status}). El archivo puede ser demasiado pesado.`));
 return;
 }

 try {
 const datos =
 JSON.parse(xhr.responseText);

 if (!datos.ok) {
 reject(new Error(datos.error || "No se pudo importar este archivo"));
 return;
 }

 resolve(datos);
 } catch (error) {
 reject(new Error("Respuesta invalida del servidor."));
 }
 });

 xhr.addEventListener("error", () => {
 reject(new Error("Error de conexion al subir el archivo."));
 });

 xhr.addEventListener("abort", () => {
 const error = new Error("Importacion cancelada");
 error.name = "AbortError";
 reject(error);
 });

 const formData =
 new FormData();

 formData.append("zips", archivo);

 xhr.open("POST", "/fotos-producto/importar-lote");
 xhr.send(formData);
 });
}

async function importarFotosProductoLote() {
 const input =
 document.getElementById("archivoFotosProducto");

 const archivos =
 input?.files ? [...input.files] : [];

 const resultado =
 document.getElementById("resultadoImportarFotos");

 const botonImportar =
 document.getElementById("btnImportarFotos");

 const botonCancelar =
 document.getElementById("btnCancelarImportarFotos");

 const progreso =
 document.getElementById("progresoImportarFotos");

 if (archivos.length === 0) {
 await alertaPOS("Selecciona uno o varios archivos .zip primero.", "Sin archivos", "alerta");
 return;
 }

 cancelarImportacionFotosFlag = false;

 if (botonImportar) botonImportar.style.display = "none";
 if (botonCancelar) botonCancelar.style.display = "inline-flex";
 if (progreso) progreso.style.display = "block";
 actualizarProgresoImportarFotos(0);

 // Se sube un .zip por peticion (no todos juntos): un lote grande junto
 // pesa demasiado para una sola subida y el servidor/Render lo rechaza
 // sin avisar bien. Uno por uno tambien deja ver el avance real y poder
 // cancelar entre archivo y archivo.
 const totales = {
 zipsProcesados: 0,
 fotosGuardadas: 0,
 errores: []
 };

 let cancelado = false;

 for (let i = 0; i < archivos.length; i++) {
 if (cancelarImportacionFotosFlag) {
 cancelado = true;
 break;
 }

 const archivo =
 archivos[i];

 if (resultado) {
 resultado.textContent = `Subiendo ${i + 1} de ${archivos.length}: ${archivo.name}...`;
 }

 marcarProgresoImportarFotosIndeterminado(false);

 try {
 const datos =
 await subirZipFotosProducto(archivo, fraccionArchivo => {
 actualizarProgresoImportarFotos((i + fraccionArchivo) / archivos.length);

 if (fraccionArchivo >= 1 && resultado) {
 resultado.textContent = `${archivo.name} ya se subio, esperando que el servidor termine de procesarla (puede tardar si trae muchas fotos)...`;
 marcarProgresoImportarFotosIndeterminado(true);
 }
 });

 marcarProgresoImportarFotosIndeterminado(false);

 totales.zipsProcesados += datos.zipsProcesados;
 totales.fotosGuardadas += datos.fotosGuardadas;
 totales.errores.push(...datos.errores);
 } catch (error) {
 marcarProgresoImportarFotosIndeterminado(false);

 if (error.name === "AbortError") {
 cancelado = true;
 break;
 }

 totales.errores.push(`${archivo.name}: ${error.message || "No se pudo importar"}`);
 }

 actualizarProgresoImportarFotos((i + 1) / archivos.length);

 if (resultado) {
 resultado.innerHTML = `
 <strong>${totales.fotosGuardadas} foto(s) guardada(s)</strong> de ${totales.zipsProcesados} de ${archivos.length} archivo(s) procesados hasta ahora...
 `;
 }
 }

 controladorImportacionFotos = null;

 if (botonImportar) botonImportar.style.display = "inline-flex";
 if (botonCancelar) botonCancelar.style.display = "none";
 if (progreso) progreso.style.display = "none";

 if (resultado) {
 resultado.innerHTML = `
 <strong>${totales.fotosGuardadas} foto(s) guardada(s)</strong> de ${totales.zipsProcesados} de ${archivos.length} archivo(s) procesados${cancelado ? " (importacion cancelada)" : ""}.
 ${totales.errores.length ? `<br><small>${escaparPOS(totales.errores.join(" | "))}</small>` : ""}
 `;
 }

 input.value = "";

 await cargarResumenFotosProducto();

 if (typeof cargarProductos === "function") await cargarProductos();
 if (typeof cargarTablaInventario === "function") cargarTablaInventario();
}

function abrirCargaCatalogo(modo = "nuevo") {
 const input =
 document.getElementById("archivoCatalogoVista") ||
 document.getElementById("archivoCatalogo");

 if (!input) return;

 input.dataset.modoCatalogo =
 modo;

 input.click();
}

// Se conserva el nombre (procesarArchivosCatalogo la llama tal cual)
// pero ahora delega al sidebar real -- el conteo de "vinculados" solo
// existe en el servidor (catalog-server.js), asi que las tarjetas KPI
// y la lista de proveedores se llenan desde ahi, no de localStorage.
function renderCatalogosProveedor() {
 cargarCatalogosServidor();
}

/* ---------- Rediseno: motor de vinculacion real (Fase CAT4/CAT5) ---------- */

let catalogoActivoId = null;
let catalogoActivoProveedor = "";
let filtroEstadoCatalogo = "";
let filtroExtraccionCatalogo = "";
let busquedaCatalogoServidor = "";
let paginaCatalogoActual = 1;
let productoCatalogoSeleccionadoId = null;
let temporizadorBusquedaCatalogo = null;

const ETIQUETA_ESTADO_CATALOGO = {
 vinculado: "Vinculado",
 coincidencia_parcial: "Coincidencia parcial",
 sin_vincular: "Sin vincular",
 conflicto: "Con conflicto"
};

function badgeEstadoCatalogoHTML(estado) {
 const etiqueta = ETIQUETA_ESTADO_CATALOGO[estado] || "Sin vincular";
 return `<span class="catalogo-badge catalogo-badge-${estado || "sin_vincular"}">${etiqueta}</span>`;
}

// Parsea el CSV completo de un catalogo usando el mismo parser por
// proveedor que ya usa la busqueda por codigo de barras
// (catalog-parsers.js) -- no se reinventa la extraccion de columnas,
// solo se corre para TODAS las filas en vez de una sola.
function productosCompletosDesdeCatalogo(catalogo) {
 const lineas = String(catalogo.csv || "").split("\n").map(l => l.trim()).filter(Boolean);
 if (lineas.length === 0) return [];

 const mapaColumnas = detectarColumnasCatalogo(lineas);
 const columnas = mapaColumnas.columnas || {};
 const mapeoCatalogo = catalogo.mapeo || {};
 const parser = typeof parserCatalogoProveedor === "function"
  ? parserCatalogoProveedor(catalogo)
  : { extraerProducto: extraerProductoGenericoCatalogo };

 const indiceCodigoProducto = columnas.codigo ?? 0;

 return lineas
  .filter((linea, indice) => indice !== mapaColumnas.indice)
  .map(linea => {
   const datos = separarFilaCatalogo(linea);
   const codigoNormalizado = normalizarCodigo(
    valorColumnaCatalogo(datos, columnas, "codigo") ||
    valorMapeoCatalogo(datos, mapeoCatalogo, "codigoBarras") ||
    valorMapeoCatalogo(datos, mapeoCatalogo, "codigoInterno") ||
    datos[indiceCodigoProducto]
   );
   const codigosAlternos = String(valorMapeoCatalogo(datos, mapeoCatalogo, "codigosAlternos") || "")
    .split("|").map(normalizarCodigo).filter(Boolean);

   try {
    return parser.extraerProducto({
     datos, columnas, mapeoCatalogo, indiceCodigoProducto,
     codigoNormalizado, codigosAlternos, catalogoProveedor: catalogo
    });
   } catch (error) {
    return null;
   }
  })
  .filter(producto => producto && producto.codigo && producto.nombre);
}

async function subirCatalogoAlServidor(catalogo) {
 const productos = productosCompletosDesdeCatalogo(catalogo);

 if (productos.length === 0) {
  console.error("productosCompletosDesdeCatalogo() no extrajo ningun producto valido de", catalogo.proveedor, catalogo);
  alertaPOS(
   `No se pudo leer ningun producto del catalogo de "${catalogo.proveedor}" para vincularlo -- revisa que el archivo tenga las columnas de codigo y nombre bien detectadas (puedes verlo en "Lectura del catalogo" mas abajo si sigue disponible).`,
   "Catalogo proveedor",
   "alerta"
  );
  return;
 }

 try {
  const respuesta = await fetch(`/catalogo-proveedor/${encodeURIComponent(catalogo.proveedor)}/subir`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ productos })
  });
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) {
   console.error("No se pudo subir el catalogo al servidor", datos);
   alertaPOS(datos.error || `No se pudo subir el catalogo de "${catalogo.proveedor}" al servidor.`, "Catalogo proveedor", "alerta");
   return;
  }
  mostrarInsightCatalogo(datos.insight);
  cargarCatalogosServidor();
 } catch (error) {
  console.error("No se pudo subir el catalogo al servidor", error);
  alertaPOS(`No se pudo subir el catalogo de "${catalogo.proveedor}" al servidor: ${error.message}`, "Catalogo proveedor", "alerta");
 }
}

function mostrarInsightCatalogo(insight) {
 const el = document.getElementById("catalogoInsight");
 if (!el || !insight) return;
 const partes = [];
 if (insight.coincidenciasAutomaticas) partes.push(`${insight.coincidenciasAutomaticas} coincidencias automaticas`);
 if (insight.cambiosPrecio) partes.push(`${insight.cambiosPrecio} productos con cambio de precio`);
 if (insight.nuevos) partes.push(`${insight.nuevos} productos nuevos`);
 if (insight.descontinuados) partes.push(`${insight.descontinuados} que el proveedor dejo de listar`);

 // Sin cambios TAMBIEN se dice. Un mensaje que solo aparece cuando hay
 // novedades deja al dueno sin saber si la importacion corrio o no.
 if (partes.length === 0) {
  el.textContent = insight.sinCambio
   ? `Nada cambio: los ${insight.sinCambio} productos llegaron iguales.`
   : "La importacion termino.";
 } else {
  el.textContent = `Nexo encontro ${partes.join(", ")}.`;
 }

 // Y el detalle queda a un clic. Antes esta linea era todo lo que habia,
 // y se perdia al recargar la pagina.
 if (insight.importacionId) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "secondary";
  boton.style.marginLeft = "10px";
  boton.textContent = "Ver que cambio";
  boton.onclick = () => verCambiosImportacion(insight.importacionId);
  el.appendChild(document.createTextNode(" "));
  el.appendChild(boton);
 }

 el.style.display = "block";
}

// Reporte de una importacion. El catalogo de un proveedor se actualiza una
// o dos veces al año, y "que cambio" es la pregunta que uno se hace
// despues de subirlo, no en el momento.
let importacionAbierta = null;

async function verCambiosImportacion(importacionId, tipo) {
 const panel = document.getElementById("panelCambiosImportacion");
 const lista = document.getElementById("listaCambiosImportacion");
 if (!panel || !lista) return;

 importacionAbierta = importacionId;
 panel.style.display = "";
 lista.innerHTML = '<div class="empty">Cargando...</div>';

 try {
  const url = `/catalogo-proveedor/importaciones/${importacionId}` + (tipo ? `?tipo=${tipo}` : "");
  const datos = await (await fetch(url)).json();
  if (!datos.ok) throw new Error(datos.error || "No se pudo leer el reporte");

  const i = datos.importacion;
  const fecha = new Date(i.creado_en).toLocaleString("es-MX", {
   day: "numeric", month: "short", hour: "numeric", minute: "2-digit"
  });

  document.getElementById("cambiosImportacionTitulo").textContent = `Que cambio en ${i.proveedor}`;
  document.getElementById("cambiosImportacionResumen").textContent =
   `${fecha} · ${i.filas_recibidas} productos en el archivo: ${i.nuevos} nuevos, ` +
   `${i.modificados} con cambios, ${i.descontinuados} que dejaron de listar, ${i.sin_cambio} iguales.`;

  // Los filtros solo ofrecen lo que de verdad hay: un boton que siempre
  // devuelve una lista vacia solo estorba.
  const opciones = [
   ["", "Todos"],
   ["modificado", `Cambios (${i.modificados})`],
   ["nuevo", `Nuevos (${i.nuevos})`],
   ["descontinuado", `Ya no los listan (${i.descontinuados})`]
  ].filter(([valor]) => valor === "" || Number(i[valor === "modificado" ? "modificados" : valor === "nuevo" ? "nuevos" : "descontinuados"]) > 0);

  document.getElementById("cambiosImportacionFiltros").innerHTML = opciones.map(
   ([valor, texto]) =>
    `<button type="button" class="${(tipo || "") === valor ? "activo" : ""}" ` +
    `onclick="verCambiosImportacion(${Number(importacionId)}, '${valor}')">${texto}</button>`
  ).join("");

  const ETIQUETA = { nuevo: "Nuevo", modificado: "Cambio", descontinuado: "Ya no lo listan" };

  lista.innerHTML = datos.cambios.length === 0
   ? '<div class="empty">Sin cambios de este tipo.</div>'
   : `<table class="tabla-pos">
       <thead><tr><th>Codigo</th><th>Producto</th><th>Que paso</th><th>Antes</th><th>Ahora</th></tr></thead>
       <tbody>${datos.cambios.map(c => `
        <tr>
         <td>${escaparHtmlCatalogo(c.codigo_proveedor)}</td>
         <td>${escaparHtmlCatalogo(c.nombre)}</td>
         <td>${ETIQUETA[c.tipo] || escaparHtmlCatalogo(c.tipo)}${c.campo ? " · " + escaparHtmlCatalogo(c.campo) : ""}</td>
         <td>${escaparHtmlCatalogo(c.valor_anterior || "—")}</td>
         <td><strong>${escaparHtmlCatalogo(c.valor_nuevo || "—")}</strong></td>
        </tr>`).join("")}</tbody>
      </table>
      ${datos.cambios.length >= 500 ? '<p class="catalogo-insight">Se muestran los primeros 500.</p>' : ""}`;

  panel.scrollIntoView({ behavior: "smooth", block: "start" });
 } catch (error) {
  lista.innerHTML = `<div class="empty">${escaparHtmlCatalogo(error.message)}</div>`;
 }
}

function cerrarCambiosImportacion() {
 const panel = document.getElementById("panelCambiosImportacion");
 if (panel) panel.style.display = "none";
 importacionAbierta = null;
}

function escaparHtmlCatalogo(texto) {
 return String(texto == null ? "" : texto)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function cargarCatalogosServidor() {
 try {
  const respuesta = await fetch("/catalogo-proveedor");
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) return;
  renderResumenCatalogos(datos.catalogos);
  renderSidebarCatalogos(datos.catalogos);
 } catch (error) {
  console.error("No se pudieron cargar los catalogos", error);
 }
}

async function renderResumenCatalogos(catalogos) {
 const totalProductos = catalogos.reduce((t, c) => t + Number(c.total_productos || 0), 0);
 const vinculados = catalogos.reduce((t, c) => t + Number(c.productos_vinculados || 0), 0);
 const conflictos = catalogos.reduce((t, c) => t + Number(c.productos_conflicto || 0), 0);
 const ultima = catalogos.map(c => c.updated_at).filter(Boolean).sort().at(-1);

 document.getElementById("catalogosTotal").textContent = catalogos.length;
 document.getElementById("catalogosProductos").textContent = totalProductos;
 document.getElementById("catalogosVinculados").textContent = vinculados;
 document.getElementById("catalogosConflicto").textContent = conflictos;
 document.getElementById("catalogosUltima").textContent = ultima ? tiempoRelativoPOS(ultima) : "Sin datos";

 try {
  const respuestaFotos = await fetch("/fotos-producto-resumen");
  const datosFotos = await respuestaFotos.json();
  if (respuestaFotos.ok && datosFotos.ok) {
   const tarjetaFotos = document.getElementById("catalogosFotos");
   if (tarjetaFotos) tarjetaFotos.textContent = datosFotos.total || 0;
  }
 } catch (error) { /* la tarjeta se queda en 0, no es critico */ }
}

function renderSidebarCatalogos(catalogos) {
 const lista = document.getElementById("listaCatalogosProveedor");
 if (!lista) return;

 if (catalogos.length === 0) {
  lista.innerHTML = `<div class="catalogo-vacio">Todavia no hay catalogos cargados.</div>`;
  return;
 }

 lista.innerHTML = catalogos.map(catalogo => `
  <div class="catalogo-proveedor-item${catalogo.id === catalogoActivoId ? " activo" : ""}" onclick="seleccionarCatalogoProveedor(${catalogo.id}, '${escaparAtributoCatalogo(catalogo.proveedor)}', ${catalogo.tiene_origen_pdf ? "true" : "false"})">
   <span class="catalogo-proveedor-punto ${Number(catalogo.productos_conflicto) > 0 ? "ambar" : "verde"}"></span>
   <div class="catalogo-proveedor-info">
    <strong>${catalogo.proveedor}</strong>
    <span>${catalogo.total_productos} productos · ${tiempoRelativoPOS(catalogo.updated_at)}</span>
   </div>
   <button type="button" class="catalogo-proveedor-precios" onclick="event.stopPropagation(); mostrarReglasPrecios(encodeURIComponent('${escaparAtributoCatalogo(catalogo.proveedor)}'))" title="Margen, redondeo y descuentos de este proveedor">Precios</button>
   <button type="button" class="catalogo-proveedor-baja" onclick="event.stopPropagation(); bajaCatalogoServidor(${catalogo.id})" title="Quitar esta lista">×</button>
  </div>
 `).join("");

 if (!catalogoActivoId && catalogos.length > 0) {
  seleccionarCatalogoProveedor(catalogos[0].id, catalogos[0].proveedor, catalogos[0].tiene_origen_pdf);
 }
}

function escaparAtributoCatalogo(texto) {
 return String(texto || "").replace(/'/g, "\\'");
}

function seleccionarCatalogoProveedor(id, proveedor, tieneOrigenPdf) {
 catalogoActivoId = id;
 catalogoActivoProveedor = proveedor;
 filtroEstadoCatalogo = "";
 filtroExtraccionCatalogo = "";
 paginaCatalogoActual = 1;
 productoCatalogoSeleccionadoId = null;

 const resumenPdf = document.getElementById("catalogoPdfResumen");
 if (resumenPdf) resumenPdf.style.display = tieneOrigenPdf ? "flex" : "none";
 if (tieneOrigenPdf) actualizarConteosExtraccionCatalogo(id);

 document.querySelectorAll(".catalogo-proveedor-item").forEach(el => el.classList.remove("activo"));
 document.querySelectorAll(`#catalogoFiltros button`).forEach(b => b.classList.toggle("activo", b.dataset.estado === ""));

 const header = document.getElementById("catalogoHeaderContextual");
 if (header) header.textContent = `${proveedor} · cargando...`;

 cargarCatalogosServidor().then(() => {
  const item = [...document.querySelectorAll(".catalogo-proveedor-item")].find(el => el.querySelector("strong")?.textContent === proveedor);
  item?.classList.add("activo");
 });

 cargarProductosCatalogoServidor();

 fetch("/catalogo-proveedor").then(r => r.json()).then(datos => {
  const catalogo = datos.catalogos?.find(c => c.id === id);
  if (catalogo && header) {
   header.textContent = `${catalogo.proveedor} · ${catalogo.total_productos} productos · ${catalogo.productos_vinculados} conectados a tu inventario · Actualizada ${tiempoRelativoPOS(catalogo.updated_at)}`;
  }
 }).catch(() => {});
}

function cambiarFiltroCatalogo(estado) {
 filtroEstadoCatalogo = estado;
 paginaCatalogoActual = 1;
 document.querySelectorAll("#catalogoFiltros button").forEach(b => b.classList.toggle("activo", b.dataset.estado === estado));
 cargarProductosCatalogoServidor();
}

// Filtro por calidad de extraccion (🟢🟡🔴) -- solo aplica a catalogos
// importados de PDF, distinto del filtro de vinculacion de arriba (ese
// responde "¿ya coincide con algo que tengo en Nexo?", este responde
// "¿que tan bien se extrajo del PDF?").
function cambiarFiltroExtraccionCatalogo(estadoExtraccion) {
 filtroExtraccionCatalogo = estadoExtraccion;
 paginaCatalogoActual = 1;
 document.querySelectorAll("#catalogoPdfResumen button[data-extraccion]").forEach(b => b.classList.toggle("activo", b.dataset.extraccion === estadoExtraccion));
 cargarProductosCatalogoServidor();
}

async function actualizarConteosExtraccionCatalogo(catalogoId) {
 try {
  const [completos, revision, noId] = await Promise.all([
   fetch(`/catalogo-proveedor/${catalogoId}/productos?estadoExtraccion=completo&pagina=1`).then(r => r.json()),
   fetch(`/catalogo-proveedor/${catalogoId}/productos?estadoExtraccion=revision&pagina=1`).then(r => r.json()),
   fetch(`/catalogo-proveedor/${catalogoId}/productos?estadoExtraccion=no_identificado&pagina=1`).then(r => r.json())
  ]);
  document.getElementById("catalogoPdfCompletosTexto").textContent = completos.total ?? 0;
  document.getElementById("catalogoPdfRevisionTexto").textContent = revision.total ?? 0;
  document.getElementById("catalogoPdfNoIdTexto").textContent = noId.total ?? 0;
 } catch (error) { /* los contadores se quedan en 0, no es critico */ }
}

function buscarProductosCatalogoServidor(texto) {
 busquedaCatalogoServidor = texto;
 paginaCatalogoActual = 1;
 clearTimeout(temporizadorBusquedaCatalogo);
 temporizadorBusquedaCatalogo = setTimeout(() => cargarProductosCatalogoServidor(), 250);
}

async function cargarProductosCatalogoServidor() {
 const contenedor = document.getElementById("catalogoListaProductos");
 if (!contenedor || !catalogoActivoId) return;

 const parametros = new URLSearchParams({ pagina: String(paginaCatalogoActual) });
 if (filtroEstadoCatalogo) parametros.set("estado", filtroEstadoCatalogo);
 if (filtroExtraccionCatalogo) parametros.set("estadoExtraccion", filtroExtraccionCatalogo);
 if (busquedaCatalogoServidor) parametros.set("buscar", busquedaCatalogoServidor);

 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/productos?${parametros}`);
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) return;
  renderListaProductosCatalogo(datos);
 } catch (error) {
  console.error("No se pudieron cargar los productos del catalogo", error);
 }
}

function renderListaProductosCatalogo(datos) {
 const contenedor = document.getElementById("catalogoListaProductos");
 if (!contenedor) return;

 if (datos.productos.length === 0) {
  contenedor.innerHTML = `<div class="catalogo-diagnostico-vacio"><strong>Sin resultados</strong><span>Prueba con otro filtro o busqueda.</span></div>`;
  document.getElementById("catalogoPaginacion").innerHTML = "";
  return;
 }

 const ETIQUETA_EXTRACCION = { completo: "🟢", revision: "🟡", no_identificado: "🔴" };

 contenedor.innerHTML = datos.productos.map(p => `
  <div class="catalogo-fila-producto${p.id === productoCatalogoSeleccionadoId ? " activo" : ""}" onclick="seleccionarProductoCatalogo(${p.id})">
   ${p.imagenPropuestaUrl
    ? `<img class="catalogo-fila-miniatura" src="${p.imagenPropuestaUrl}" alt="" loading="lazy">`
    : (p.origen === "pdf" ? `<div class="catalogo-fila-miniatura catalogo-fila-miniatura-vacia">Sin foto</div>` : "")}
   <div class="catalogo-fila-codigo">${p.codigo_proveedor}</div>
   <div class="catalogo-fila-nombre">
    <strong>${p.nombre_proveedor}</strong>
    <span>${p.producto_nombre ? "→ " + p.producto_nombre : "Sin vincular en Nexo"}</span>
   </div>
   ${p.origen === "pdf" ? `<span class="catalogo-badge-extraccion" title="Calidad de extraccion del PDF">${ETIQUETA_EXTRACCION[p.estado_extraccion] || ""}</span>` : ""}
   ${badgeEstadoCatalogoHTML(p.estado)}
  </div>
 `).join("");

 const totalPaginas = Math.max(1, Math.ceil(datos.total / datos.porPagina));
 const paginacion = document.getElementById("catalogoPaginacion");
 if (paginacion) {
  paginacion.innerHTML = totalPaginas > 1
   ? `<button ${paginaCatalogoActual <= 1 ? "disabled" : ""} onclick="irPaginaCatalogo(${paginaCatalogoActual - 1})">Anterior</button>
      <span>Pagina ${paginaCatalogoActual} de ${totalPaginas}</span>
      <button ${paginaCatalogoActual >= totalPaginas ? "disabled" : ""} onclick="irPaginaCatalogo(${paginaCatalogoActual + 1})">Siguiente</button>`
   : "";
 }
}

function irPaginaCatalogo(pagina) {
 paginaCatalogoActual = pagina;
 cargarProductosCatalogoServidor();
}

async function bajaCatalogoServidor(id) {
 const confirmar = await dialogoPOS({ titulo: "Dar de baja catalogo", mensaje: "Se eliminaran todos sus productos y vinculaciones. Esta accion no se puede deshacer.", mostrarCancelar: true, textoAceptar: "Dar de baja" });
 if (!confirmar) return;
 await fetch(`/catalogo-proveedor/${id}`, { method: "DELETE" });
 if (catalogoActivoId === id) { catalogoActivoId = null; }
 cargarCatalogosServidor();
}

async function reVincularCatalogoActual() {
 if (!catalogoActivoId) { alertaPOS("Selecciona un proveedor primero.", "Catalogo proveedor", "info"); return; }
 try {
  const r = await fetch(`/catalogo-proveedor/${catalogoActivoId}/re-vincular`, { method: "POST" });
  const d = await r.json();
  if (d.ok && d.resumen && typeof mostrarToastPOS === "function") mostrarToastPOS(`Listo: ${d.resumen.productos_vinculados} productos de ${catalogoActivoProveedor} conectados a tu inventario.`);
 } catch (error) {
  if (typeof mostrarToastPOS === "function") mostrarToastPOS("No se pudo volver a conectar. Intenta de nuevo.");
 }
 cargarCatalogosServidor();
 cargarProductosCatalogoServidor();
 if (productoCatalogoSeleccionadoId) seleccionarProductoCatalogo(productoCatalogoSeleccionadoId);
}

// Un cambio de la vista previa describe un producto -- arma el texto
// campo por campo (solo los que de verdad cambian) para la fila del
// dialogo de confirmacion.
function describirCambioCatalogo(c) {
 const partes = [];
 if (c.campos.includes("precio")) partes.push(`precio ${formatoMonedaCatalogo(c.precioActual)} -> ${formatoMonedaCatalogo(c.precioNuevo)}`);
 if (c.campos.includes("nombre")) partes.push(`nombre "${c.nombre}" -> "${c.nombreNuevo}"`);
 if (c.campos.includes("categoria")) partes.push(`categoria "${c.categoriaActual || "(sin categoria)"}" -> "${c.categoriaNuevo}"`);
 if (c.campos.includes("marca")) partes.push(`marca "${c.marcaActual || "(sin marca)"}" -> "${c.marcaNuevo}"`);
 return `${c.nombre}: ${partes.join(", ")}`;
}

// Regla del negocio: se vende siempre al precio medio mayoreo del
// proveedor de este catalogo, y el nombre/categoria/marca del
// catalogo se reflejan en el inventario cuando el proveedor trae un
// valor (confirmado con el usuario, con el riesgo explicito de pisar
// ajustes manuales que el dueno ya hizo). Solo toca productos ya
// vinculados a ESTE catalogo, nunca los de otro proveedor. Siempre
// pide confirmacion mostrando que cambiaria antes de escribir nada.
let cambiosActualizarPrecios = [];

async function aplicarPrecioMedioMayoreoCatalogoActual() {
 if (!catalogoActivoId) { alertaPOS("Elige un proveedor de la lista primero.", "Actualizar mis precios", "info"); return; }

 let vistaPrevia;
 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/vista-previa-precio-mayoreo`);
  vistaPrevia = await respuesta.json();
  if (!respuesta.ok || !vistaPrevia.ok) throw new Error(vistaPrevia.error || "");
 } catch (error) {
  alertaPOS("No se pudo revisar la lista. Intenta de nuevo.", "Actualizar mis precios", "alerta");
  return;
 }

 cambiosActualizarPrecios = vistaPrevia.cambios || [];
 if (cambiosActualizarPrecios.length === 0) {
  alertaPOS(`Tus precios ya coinciden con la lista de ${catalogoActivoProveedor}. No hay nada que cambiar.`, "Actualizar mis precios", "info");
  return;
 }

 abrirModalActualizarPrecios();
}

function cerrarModalActualizarPrecios() {
 document.getElementById("catalogoActualizarModal")?.remove();
}

function abrirModalActualizarPrecios() {
 cerrarModalActualizarPrecios();
 const cambios = cambiosActualizarPrecios;
 const conPrecio = cambios.filter(c => c.campos.includes("precio"));
 const sinPrecio = cambios.length - conPrecio.length;
 const fondo = document.createElement("div");
 fondo.id = "catalogoActualizarModal";
 fondo.className = "cat-act-fondo";
 fondo.innerHTML = `
  <div class="cat-act-card" role="dialog" aria-modal="true">
   <div class="cat-act-cabeza">
    <div>
     <h3>Actualizar mis precios</h3>
     <p>La lista de ${escaparPOS(catalogoActivoProveedor)} trae precios distintos a los tuyos en <b>${conPrecio.length}</b> producto(s). Palomea los que quieras cambiar.</p>
    </div>
    <button type="button" class="cat-act-cerrar" onclick="cerrarModalActualizarPrecios()" aria-label="Cerrar">×</button>
   </div>
   <div class="cat-act-tabla">
    <div class="cat-act-fila cat-act-encabezado">
     <label><input type="checkbox" id="catActTodos" checked onchange="alternarTodosActualizarPrecios(this.checked)"></label>
     <span>Producto</span><span class="cat-act-num">Tu precio</span><span class="cat-act-num">Precio de la lista</span>
    </div>
    <div class="cat-act-cuerpo">
     ${conPrecio.map(c => `
      <label class="cat-act-fila">
       <span><input type="checkbox" class="cat-act-check" value="${c.productoId}" checked onchange="actualizarResumenActualizarPrecios()"></span>
       <span class="cat-act-nombre">${escaparPOS(c.nombre)}</span>
       <span class="cat-act-num">${formatoMonedaCatalogo(c.precioActual)}</span>
       <span class="cat-act-num cat-act-nuevo ${c.precioNuevo > c.precioActual ? "sube" : "baja"}">${formatoMonedaCatalogo(c.precioNuevo)}</span>
      </label>`).join("")}
    </div>
   </div>
   ${sinPrecio ? `<p class="cat-act-nota">Otros ${sinPrecio} producto(s) solo tienen diferencias de nombre, categoría o marca. No se tocan.</p>` : ""}
   <p class="cat-act-nota">Solo se cambia el precio. Tus nombres, categorías y marcas se quedan como están. Esto no se puede deshacer.</p>
   <div class="cat-act-pie">
    <button type="button" class="cat-act-cancelar" onclick="cerrarModalActualizarPrecios()">Cancelar</button>
    <button type="button" id="catActAplicar" class="cat-act-aplicar" onclick="confirmarActualizarPrecios()">Cambiar precios</button>
   </div>
  </div>`;
 document.body.appendChild(fondo);
 fondo.addEventListener("click", ev => { if (ev.target === fondo) cerrarModalActualizarPrecios(); });
 actualizarResumenActualizarPrecios();
}

function alternarTodosActualizarPrecios(marcado) {
 document.querySelectorAll("#catalogoActualizarModal .cat-act-check").forEach(c => { c.checked = marcado; });
 actualizarResumenActualizarPrecios();
}

function actualizarResumenActualizarPrecios() {
 const marcados = document.querySelectorAll("#catalogoActualizarModal .cat-act-check:checked").length;
 const total = document.querySelectorAll("#catalogoActualizarModal .cat-act-check").length;
 const boton = document.getElementById("catActAplicar");
 if (boton) {
  boton.disabled = marcados === 0;
  boton.textContent = marcados ? `Cambiar ${marcados} precio${marcados === 1 ? "" : "s"}` : "Elige al menos uno";
 }
 const todos = document.getElementById("catActTodos");
 if (todos) todos.checked = marcados === total;
}

async function confirmarActualizarPrecios() {
 const ids = [...document.querySelectorAll("#catalogoActualizarModal .cat-act-check:checked")].map(c => Number(c.value));
 if (!ids.length) return;
 const boton = document.getElementById("catActAplicar");
 if (boton) { boton.disabled = true; boton.textContent = "Cambiando..."; }
 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/aplicar-precio-mayoreo`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ productoIds: ids, soloPrecio: true })
  });
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "");
  cerrarModalActualizarPrecios();
  if (typeof mostrarToastPOS === "function") mostrarToastPOS(`Listo: ${datos.actualizados} precio(s) actualizado(s).`);
  cargarCatalogosServidor();
  cargarProductosCatalogoServidor();
  if (productoCatalogoSeleccionadoId) seleccionarProductoCatalogo(productoCatalogoSeleccionadoId);
 } catch (error) {
  alertaPOS("No se pudieron cambiar los precios.", "Actualizar mis precios", "alerta");
  actualizarResumenActualizarPrecios();
 }
}

function alternarMenuMasCatalogo(ev) {
 ev?.stopPropagation();
 const menu = document.getElementById("catalogoMasMenu");
 if (menu) menu.hidden = !menu.hidden;
}

function cerrarMenuMasCatalogo() {
 const menu = document.getElementById("catalogoMasMenu");
 if (menu) menu.hidden = true;
}

document.addEventListener("click", ev => {
 if (!ev.target.closest || !ev.target.closest(".catalogo-mas")) cerrarMenuMasCatalogo();
});

/* ---------- Panel de vista previa (columna derecha) ---------- */

async function seleccionarProductoCatalogo(catalogoProductoId) {
 productoCatalogoSeleccionadoId = catalogoProductoId;
 document.querySelectorAll(".catalogo-fila-producto").forEach(el => el.classList.remove("activo"));

 const panel = document.getElementById("catalogoPanelPrevia");
 if (panel) panel.innerHTML = `<div class="catalogo-diagnostico-vacio"><strong>Cargando...</strong></div>`;

 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/productos/${catalogoProductoId}`);
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) return;
  renderPanelPreviaCatalogo(datos.producto);
  cargarProductosCatalogoServidor();
 } catch (error) {
  console.error("No se pudo cargar el producto del catalogo", error);
 }
}

function formatoMonedaCatalogo(valor) {
 return valor === null || valor === undefined ? "No disponible" : `$${Number(valor).toFixed(2)}`;
}

function renderPanelPreviaCatalogo(p) {
 const panel = document.getElementById("catalogoPanelPrevia");
 if (!panel) return;

 // Existencia e imagen del proveedor: ningun catalogo los manda hoy
 // -- se muestran como estado vacio explicito, nunca inventados
 // (decision tomada con el usuario).
 // Un <img src> no manda el header Authorization -- el backend ya
 // regresa la URL con un token firmado incluido (imagenUrl) cuando
 // el producto vinculado tiene foto, mismo patron que el resto de la
 // app (server.js, firmarTokenImagen). Sin imagenUrl, no hay foto que
 // mostrar -- estado vacio explicito, no se inventa.
 // Si el producto ya esta vinculado, se muestra SU foto real
 // (imagenUrl). Si no, y la fila viene de un PDF con una imagen
 // candidata ya recortada por el extractor (imagenPropuestaUrl), se
 // muestra esa como propuesta -- nunca se inventa una si ninguna de
 // las dos existe.
 const fotoHTML = p.imagenUrl
  ? `<img class="catalogo-previa-foto" src="${p.imagenUrl}" alt="${p.nombre_proveedor}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'catalogo-previa-foto-vacia',textContent:'Sin foto'}))">`
  : p.imagenPropuestaUrl
  ? `<img class="catalogo-previa-foto" src="${p.imagenPropuestaUrl}" alt="${p.nombre_proveedor}" title="Imagen encontrada en el PDF (candidata, sin confirmar)" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'catalogo-previa-foto-vacia',textContent:'Sin foto'}))">`
  : `<div class="catalogo-previa-foto-vacia">Sin foto</div>`;

 const ETIQUETA_EXTRACCION_LARGA = { completo: "🟢 Completo", revision: "🟡 Necesita revision", no_identificado: "🔴 No identificado" };
 const extraccionHTML = p.origen === "pdf"
  ? `<p class="catalogo-insight" style="display:block;">Extraido de PDF (pagina ${p.pagina_pdf ?? "?"}) -- ${ETIQUETA_EXTRACCION_LARGA[p.estado_extraccion] || ""}</p>`
  : "";

 const coincidenciaHTML = p.producto_id
  ? `
   <div class="catalogo-previa-match">
    <span class="catalogo-previa-match-ok">Producto encontrado</span>
    <span>${p.porcentaje_coincidencia ?? 100}% de coincidencia</span>
   </div>
   <dl class="catalogo-previa-datos">
    <dt>Producto en Nexo</dt><dd>${p.producto_nombre}</dd>
    <dt>Precio actual</dt><dd>${formatoMonedaCatalogo(p.producto_precio)}</dd>
    <dt>Existencia</dt><dd>${p.producto_stock ?? 0} pzas</dd>
   </dl>
   <button type="button" class="btn-catalogo-subir" onclick="verProductoDesdeCatalogo(${p.producto_id})">Ver producto en Nexo</button>
  `
  : `
   <div class="catalogo-previa-match catalogo-previa-match-pendiente">Sin vincular todavia</div>
   <button type="button" class="btn-catalogo-subir" onclick="abrirVinculacionManualCatalogo(${p.id})">Vincular con un producto existente</button>
   <button type="button" class="btn-catalogo-actualizar" onclick="crearProductoDesdeCatalogoActual(${p.id})">Crear producto nuevo</button>
  `;

 panel.innerHTML = `
  ${fotoHTML}
  ${extraccionHTML}
  <h4 class="catalogo-previa-titulo">Informacion del proveedor</h4>
  <dl class="catalogo-previa-datos">
   <dt>Codigo proveedor</dt><dd>${p.codigo_proveedor}</dd>
   <dt>Producto</dt><dd>${p.nombre_proveedor}</dd>
   <dt>Marca</dt><dd>${p.marca || "No disponible"}</dd>
   <dt>Precio publico</dt><dd>${formatoMonedaCatalogo(p.precio_publico)}</dd>
   <dt>Existencia del proveedor</dt><dd>No disponible</dd>
  </dl>
  <h4 class="catalogo-previa-titulo">Coincidencia en Nexo</h4>
  ${coincidenciaHTML}
 `;
}

function verProductoDesdeCatalogo(productoId) {
 if (typeof verDetalleProducto === "function") verDetalleProducto(productoId);
}

async function abrirVinculacionManualCatalogo(catalogoProductoId) {
 const codigo = await dialogoPOS({
  titulo: "Vincular manualmente",
  mensaje: "Escribe el codigo del producto de Nexo con el que quieres vincular esta fila del catalogo.",
  entrada: true,
  mostrarCancelar: true,
  textoAceptar: "Buscar"
 });
 if (!codigo) return;

 try {
  const respuesta = await fetch(`/productos?codigo=${encodeURIComponent(codigo)}`);
  const datos = await respuesta.json();
  const producto = Array.isArray(datos) ? datos.find(x => x.codigo === codigo) : null;
  if (!producto) { alertaPOS("No se encontro ningun producto con ese codigo.", "Catalogo proveedor", "alerta"); return; }

  await fetch(`/catalogo-proveedor/${catalogoActivoId}/productos/${catalogoProductoId}/vincular`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ productoId: producto.id })
  });

  seleccionarProductoCatalogo(catalogoProductoId);
  cargarCatalogosServidor();
 } catch (error) {
  alertaPOS("No se pudo vincular el producto.", "Catalogo proveedor", "alerta");
 }
}

async function crearProductoDesdeCatalogoActual(catalogoProductoId) {
 const confirmar = await dialogoPOS({
  titulo: "Crear producto nuevo",
  mensaje: "Se creara un producto en tu inventario con los datos de esta fila del catalogo (sin existencia -- la agregas despues).",
  mostrarCancelar: true,
  textoAceptar: "Crear"
 });
 if (!confirmar) return;

 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/productos/${catalogoProductoId}/crear-producto`, { method: "POST" });
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) { alertaPOS(datos.error || "No se pudo crear el producto.", "Catalogo proveedor", "alerta"); return; }

  seleccionarProductoCatalogo(catalogoProductoId);
  cargarCatalogosServidor();
 } catch (error) {
  alertaPOS("No se pudo crear el producto.", "Catalogo proveedor", "alerta");
 }
}

/* ---------- Importar catalogo PDF (codigo, descripcion, imagen, precio) ---------- */

function mostrarEstadoPdfCatalogo(texto) {
 const el = document.getElementById("catalogoPdfEstadoTexto");
 if (!el) return;
 el.textContent = texto;
 el.style.display = texto ? "block" : "none";
}

function actualizarProgresoPdfCatalogo(fraccion) {
 const barra = document.getElementById("catalogoPdfProgresoBarra");
 const contenedor = document.getElementById("catalogoPdfProgreso");
 if (!barra || !contenedor) return;
 contenedor.style.display = "block";
 barra.style.width = `${Math.round(Math.min(1, Math.max(0, fraccion)) * 100)}%`;
}

function ocultarProgresoPdfCatalogo() {
 const contenedor = document.getElementById("catalogoPdfProgreso");
 if (contenedor) contenedor.style.display = "none";
}

async function iniciarImportacionCatalogoPDF(archivo) {
 const proveedorSugerido = nombreProveedorDesdeArchivo(archivo.name);
 const proveedor = await pedirTextoPOS(
  "Nombre del proveedor de este catalogo PDF:",
  proveedorSugerido,
  "Importar catalogo PDF"
 ) || proveedorSugerido;
 if (!proveedor) return;

 const proveedorNormalizado = normalizarEncabezadoCatalogo(proveedor);

 mostrarEstadoPdfCatalogo(`Subiendo ${archivo.name}...`);
 actualizarProgresoPdfCatalogo(0);

 let trabajoId;
 try {
  const datos = await subirPdfCatalogoConProgreso(archivo, proveedor, proveedorNormalizado, actualizarProgresoPdfCatalogo);
  trabajoId = datos.trabajoId;
 } catch (error) {
  ocultarProgresoPdfCatalogo();
  mostrarEstadoPdfCatalogo("");
  alertaPOS(error.message || "No se pudo subir el catalogo PDF.", "Importar catalogo PDF", "alerta");
  return;
 }

 mostrarEstadoPdfCatalogo("Analizando el PDF... esto puede tardar segun el numero de paginas.");
 await sondearTrabajoPdfCatalogo(trabajoId, proveedor, proveedorNormalizado);
}

// Sube el PDF con XMLHttpRequest (para poder mostrar el avance real de
// la subida) al mismo patron ya usado para los zips de fotos de
// producto (subirZipFotosProducto).
function subirPdfCatalogoConProgreso(archivo, proveedor, proveedorNormalizado, alAvanzar) {
 return new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();

  xhr.upload.addEventListener("progress", event => {
   if (event.lengthComputable) alAvanzar(event.loaded / event.total);
  });

  xhr.addEventListener("load", () => {
   const contentType = xhr.getResponseHeader("content-type") || "";
   if (!contentType.includes("application/json")) {
    reject(new Error(`Respuesta invalida del servidor (status ${xhr.status}). El archivo puede ser demasiado pesado.`));
    return;
   }
   try {
    const datos = JSON.parse(xhr.responseText);
    if (!datos.ok) { reject(new Error(datos.error || "No se pudo subir el catalogo PDF")); return; }
    resolve(datos);
   } catch (error) {
    reject(new Error("Respuesta invalida del servidor."));
   }
  });

  xhr.addEventListener("error", () => reject(new Error("Error de conexion al subir el archivo.")));

  const formData = new FormData();
  formData.append("pdf", archivo);
  formData.append("proveedorNormalizado", proveedorNormalizado);

  xhr.open("POST", `/catalogo-proveedor-pdf/${encodeURIComponent(proveedor)}/subir`);
  xhr.send(formData);
 });
}

// Sondeo cada 2.5s hasta que el trabajo en segundo plano quede listo o
// falle -- el worker real (catalog-pdf-server.js) revisa cada 4s, asi
// que 2.5s del lado del cliente ya alcanza a reflejar cada avance sin
// saturar de peticiones.
async function sondearTrabajoPdfCatalogo(trabajoId, proveedor, proveedorNormalizado) {
 for (;;) {
  await new Promise(resolve => setTimeout(resolve, 2500));

  let trabajo;
  try {
   const respuesta = await fetch(`/catalogo-proveedor-pdf/trabajos/${trabajoId}`);
   const datos = await respuesta.json();
   if (!respuesta.ok || !datos.ok) continue;
   trabajo = datos.trabajo;
  } catch (error) { continue; }

  if (trabajo.estado === "procesando" || trabajo.estado === "pendiente") {
   const totalPaginas = trabajo.total_paginas;
   mostrarEstadoPdfCatalogo(
    totalPaginas ? `Analizando pagina ${trabajo.pagina_actual} de ${totalPaginas}...` : "Preparando el analisis del PDF..."
   );
   if (totalPaginas) actualizarProgresoPdfCatalogo(trabajo.pagina_actual / totalPaginas);
   continue;
  }

  ocultarProgresoPdfCatalogo();

  if (trabajo.estado === "error") {
   mostrarEstadoPdfCatalogo("");
   alertaPOS(trabajo.mensaje_error || "No se pudo procesar el catalogo PDF.", "Importar catalogo PDF", "alerta");
   return;
  }

  // listo
  const resumenResp = await fetch(`/catalogo-proveedor-pdf/trabajos/${trabajoId}/resumen`);
  const resumenJson = await resumenResp.json();
  const r = resumenJson.resumen || {};

  mostrarEstadoPdfCatalogo(
   `Catalogo analizado: ${r.total ?? 0} productos encontrados -- 🟢 ${r.completos ?? 0} completos, 🟡 ${r.revision ?? 0} necesitan revision, 🔴 ${r.noIdentificados ?? 0} no pudieron identificarse.`
  );

  catalogoProveedorNormalizadoActual = proveedorNormalizado;
  await cargarCatalogosServidor();
  seleccionarCatalogoProveedor(resumenJson.catalogoId, proveedor, true);
  return;
 }
}

// Se guarda para mandarlo de vuelta al confirmar la importacion --
// asi el servidor puede guardar/actualizar el aprendizaje de layout
// PDF del proveedor (plantillas_catalogo, formato='pdf') bajo la misma
// clave con la que se subio.
let catalogoProveedorNormalizadoActual = "";

// Confirma en un solo lote todos los productos 🟢 completos que
// todavia no estan vinculados a ningun producto -- las filas 🔴 nunca
// se crean solas, se quedan en staging para que el dueno las complete
// despues (recorre paginas de 50 en 50 porque asi responde el listado).
async function confirmarImportacionPdfCompletos() {
 if (!catalogoActivoId) return;

 const idsACrear = [];
 let pagina = 1;
 for (;;) {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/productos?estadoExtraccion=completo&pagina=${pagina}`);
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok || datos.productos.length === 0) break;
  idsACrear.push(...datos.productos.filter(p => !p.producto_id).map(p => p.id));
  if (idsACrear.length + (pagina - 1) * 50 >= datos.total) break;
  pagina++;
 }

 if (idsACrear.length === 0) {
  alertaPOS("No hay productos completos pendientes de importar.", "Importar catalogo PDF", "info");
  return;
 }

 const confirmar = await dialogoPOS({
  titulo: "Confirmar importacion",
  mensaje: `Se crearan ${idsACrear.length} producto(s) nuevo(s) en tu inventario (los marcados 🟢 completo, que todavia no estan vinculados). Los que necesitan revision o no se identificaron se quedan pendientes para que los completes tu.`,
  mostrarCancelar: true,
  textoAceptar: "Confirmar e importar"
 });
 if (!confirmar) return;

 try {
  const respuesta = await fetch(`/catalogo-proveedor/${catalogoActivoId}/crear-productos-lote`, {
   method: "POST",
   headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ catalogoProductoIds: idsACrear, proveedorNormalizado: catalogoProveedorNormalizadoActual })
  });
  const datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) { alertaPOS(datos.error || "No se pudo confirmar la importacion.", "Importar catalogo PDF", "alerta"); return; }

  alertaPOS(`Se crearon ${datos.creados} producto(s) nuevo(s).`, "Importar catalogo PDF", "exito");
  cargarCatalogosServidor();
  cargarProductosCatalogoServidor();
  actualizarConteosExtraccionCatalogo(catalogoActivoId);
 } catch (error) {
  alertaPOS("No se pudo confirmar la importacion.", "Importar catalogo PDF", "alerta");
 }
}

// productosDesdeCsvCatalogo/nombreColumnaCatalogo/diagnosticoCatalogo
// (usadas por una vista de diagnostico de CSV vieja) y
// catalogoSeleccionadoIndice se retiraron en Fase 5 del plan "Catalogo
// Maestro Nexo" -- confirmado sin ningun otro punto de entrada
// (renderizaban sobre #vistaCatalogoProveedor/#resultadosBusquedaCatalogo,
// contenedores que ya no existen en ningun HTML actual). buscarProductosEnCatalogoGuardado
// SIGUE VIVA (pos-busqueda-ia.js la usa para sugerencias de busqueda) --
// se queda intacta.
function buscarProductosEnCatalogoGuardado(indice, texto, limite = 30) {
 const catalogos =
 catalogosGuardados();

 const catalogo =
 catalogos[indice];

 if (!catalogo) return [];

 const textoNormalizado =
 normalizarTexto(texto || "");

 if (!textoNormalizado) return [];

 const lineas =
 dividirLineasCatalogo(catalogo.csv || "")
 .map(linea => linea.trim())
 .filter(Boolean);

 const mapaColumnas =
 detectarColumnasCatalogo(lineas);

 const columnas =
 mapaColumnas.columnas || {};

 const mapeoCatalogo =
 catalogo.mapeo || {};

 const resultados = [];

 lineas.forEach((linea, indiceLinea) => {
 if (indiceLinea === mapaColumnas.indice) return;
 if (resultados.length >= limite) return;

 const datos =
 separarFilaCatalogo(linea);

 const nombre =
 valorMapeoCatalogo(datos, mapeoCatalogo, "nombre") ||
 valorColumnaCatalogo(datos, columnas, "nombre") ||
 nombreProductoDesdeFilaCatalogo(datos, columnas.codigo ?? 0);

 if (!normalizarTexto(nombre).includes(textoNormalizado)) return;

 const codigo =
 normalizarCodigo(
 valorMapeoCatalogo(datos, mapeoCatalogo, "codigoBarras") ||
 valorMapeoCatalogo(datos, mapeoCatalogo, "claveProveedor") ||
 valorMapeoCatalogo(datos, mapeoCatalogo, "codigoInterno") ||
 valorColumnaCatalogo(datos, columnas, "codigo") ||
 datos[0]
 );

 const marca =
 valorMapeoCatalogo(datos, mapeoCatalogo, "marca") ||
 valorColumnaCatalogo(datos, columnas, "marca") ||
 detectarMarcaDesdeFilaCatalogo(datos);

 const publico =
 numeroCatalogo(
 valorMapeoCatalogo(datos, mapeoCatalogo, "publico") ||
 valorColumnaCatalogo(datos, columnas, "publico")
 ) || "";

 resultados.push({ codigo, nombre, marca, publico });
 });

 return resultados;
}

// buscarYRenderizarProductosCatalogo/renderVistaCatalogo/
// eliminarCatalogoProveedor se retiraron en Fase 5 del plan "Catalogo
// Maestro Nexo" -- renderizaban sobre #vistaCatalogoProveedor/
// #resultadosBusquedaCatalogo/#buscarProductoCatalogoInput, ninguno
// presente en el HTML actual, y sin ningun otro punto de entrada.
async function limpiarCatalogosProveedor() {
 const confirmar =
 await confirmarPOS(
 "Eliminar todos los catalogos guardados?",
 "Limpiar catalogos",
 "peligro"
 );

 if (!confirmar) return;

 guardarCatalogosProveedor([]);
 renderCatalogosProveedor();
}

function abrirActualizarCatalogo() {
 cerrarFormularioAgregar();
 mostrarCatalogo();

 setTimeout(() => {
 abrirCargaCatalogo("actualizar");
 }, 80);
}

function limpiarTextoUI(texto) { return String(texto || '').replace(/[\uFFFD]/g, '').replace(/\u00c3\u00a1/g, 'a').replace(/\u00c3\u00a9/g, 'e').replace(/\u00c3\u00ad/g, 'i').replace(/\u00c3\u00b3/g, 'o').replace(/\u00c3\u00ba/g, 'u').replace(/\u00c3\u00b1/g, 'n').replace(/\u00c3\u0161/g, 'U').replace(/\u00c3\u201a&middot;|\u00c3\u201a\u00c2\u00b7|\u00c2\u00b7|&middot;/g, '-').replace(/[\u00f0][^\s]*/g, '').replace(/\s+/g, ' ').trim(); }
