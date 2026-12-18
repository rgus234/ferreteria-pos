/* Agregar productos: el boton de Inventario conserva su toque de siempre (abre el formulario de uno por uno) y gana una
   flechita con el menu de todas las formas de agregar. Cada opcion abre la pantalla que ya existe; no se reescribe nada. */
(function () {
 const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

 function opciones() {
  const lista = [
   { icono: "✍️", titulo: "Uno por uno", texto: "El formulario completo, para un producto con todos sus detalles.", accion: () => abrirFormularioAgregarProductoNuevo() },
   { icono: "⚡", titulo: "Carga rápida", texto: "Escribe el nombre o escanea el código y di cuántos tienes. Nexo ya trae miles de productos con su precio.", marca: "Recomendado para empezar", accion: () => mostrarCargaInventario("rapida") },
   { icono: "📋", titulo: "Pegar o subir mi lista", texto: "Copia tu Excel o sube un CSV. Nexo entiende qué columna es cuál.", accion: () => mostrarCargaInventario("lista") },
   { icono: "🏷️", titulo: "Del catálogo de mi proveedor", texto: "Truper, Diprofer, Gafi… crea los productos desde su lista.", accion: () => mostrarCatalogo() },
   { icono: "🧾", titulo: "Con la factura de mi proveedor", texto: "Sube el XML o la foto y Nexo suma la mercancía.", accion: () => mostrarRecepcionInteligente() }
  ];

  const hayFrutas = typeof abrirPaqueteFrutasVerduras === "function" && typeof perfilEsSimple === "function" && perfilEsSimple();
  if (hayFrutas) lista.push({ separador: true }, { icono: "🥬", titulo: "Frutas y verduras", texto: "Elige de la lista con foto y dalas de alta de un jalón, por kilo.", accion: () => abrirPaqueteFrutasVerduras() });

  return lista.filter(o => o.separador || typeof o.accion === "function");
 }

 function cerrar() {
  const menu = document.getElementById("menuAgregarProductos");
  const flecha = document.getElementById("btnAgregarFlecha");
  if (menu) menu.hidden = true;
  if (flecha) flecha.setAttribute("aria-expanded", "false");
 }

 function abrir() {
  const menu = document.getElementById("menuAgregarProductos");
  const flecha = document.getElementById("btnAgregarFlecha");
  if (!menu || !flecha) return;

  const lista = opciones();
  menu.innerHTML = lista.map((o, i) => o.separador
   ? `<hr>`
   : `<button type="button" role="menuitem" class="menu-agregar-item" data-i="${i}"><span class="menu-agregar-icono">${o.icono}</span><span><b>${esc(o.titulo)}${o.marca ? `<em>${esc(o.marca)}</em>` : ""}</b><small>${esc(o.texto)}</small></span></button>`
  ).join("");
  menu.querySelectorAll(".menu-agregar-item").forEach(boton => {
   boton.onclick = () => { const o = lista[Number(boton.dataset.i)]; cerrar(); if (o && o.accion) o.accion(); };
  });
  menu.hidden = false;
  // Se abre hacia el lado donde hay espacio: si el boton esta pegado a la izquierda, el menu crece hacia la derecha.
  const grupo = document.getElementById("agregarProductosGrupo");
  const caja = grupo.getBoundingClientRect();
  const ancho = menu.offsetWidth || 400;
  const limite = (grupo.closest(".caja") || document.body).getBoundingClientRect().left;
  menu.classList.toggle("hacia-derecha", caja.right - ancho < limite + 8);
  flecha.setAttribute("aria-expanded", "true");
 }

 window.alternarMenuAgregarProductos = function () {
  const menu = document.getElementById("menuAgregarProductos");
  if (menu && !menu.hidden) cerrar(); else abrir();
 };


 document.addEventListener("click", evento => {
  if (!evento.target.closest("#agregarProductosGrupo")) cerrar();
 });
 document.addEventListener("keydown", evento => { if (evento.key === "Escape") cerrar(); });
})();
