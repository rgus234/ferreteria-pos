/* "Equipamiento para tu negocio": tarjetas, filtros y ficha de cada equipo.
   Todos los datos viven en /site/equipamiento.json (precios, especificaciones, fotos): se actualiza ahi, no aqui.
   Compatibilidad con Nexo: nunca se afirma sin verificar; se muestra "por confirmar". */

(function () {
    var raiz = document.getElementById("equipamiento");
    if (!raiz) return;

    var estado = { datos: null, categoria: "todos", conexion: "todas", texto: "", verTodasBasculas: false };
    var WHATSAPP = "https://wa.me/524424950495?text=";

    function esc(valor) {
        return String(valor == null ? "" : valor).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function dinero(n) {
        return "$" + Number(n).toLocaleString("es-MX", { maximumFractionDigits: 0 });
    }

    // El precio que se muestra: el de oferta si el equipo esta en oferta; si no, el de referencia (medio mayoreo).
    function precioVisible(p) {
        return p.oferta ? p.oferta.precio : p.precios.medioMayoreo;
    }

    // WhatsApp con el equipo ya cargado: modelo, clave, codigo y el precio que vio en la pagina.
    function enlaceWhatsapp(p) {
        var texto = "Hola, quiero información de este equipo: " + p.marca + " " + p.clave + " (" + p.nombre + "), código " + p.codigo +
            ". Vi " + (p.oferta ? "un precio de oferta de " : "un precio de referencia de ") + dinero(precioVisible(p)) + ". ¿Me ayudas con precio, disponibilidad y envío?";
        return WHATSAPP + encodeURIComponent(texto);
    }

    function enlaceWhatsappKit(k) {
        var lista = k.items.map(function (c) { var p = producto(c); return p ? p.clave + " (" + p.nombre + ")" : c; }).join(", ");
        var texto = "Hola, quiero el " + k.nombre + " que vi en la página por " + dinero(k.precio) + ": " + lista + (k.programa ? " y el programa Nexo POS" : "") +
            ". ¿Me ayudas con disponibilidad y envío?";
        return WHATSAPP + encodeURIComponent(texto);
    }

    function producto(codigo) {
        return estado.datos.productos.filter(function (p) { return p.codigo === codigo; })[0];
    }

    function icono(nombre) {
        return '<svg class="ic" aria-hidden="true" focusable="false"><use href="/site/iconos.svg#i-' + nombre + '"/></svg>';
    }

    function norm(t) {
        return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    }

    function foto(p, clase) {
        if (estado.datos.fotosAutorizadas && p.foto) {
            return '<img class="' + clase + '" src="' + esc(p.foto) + '" alt="' + esc(p.marca + " " + p.clave) + '" loading="lazy" width="320" height="320">';
        }

        return '<span class="' + clase + ' equipo-sin-foto" aria-hidden="true">' + icono(p.categoria === "impresoras" ? "impresora" : p.categoria === "basculas" ? "bascula" : p.categoria === "cajones" ? "cajon" : "lector") + "</span>";
    }

    // Las basculas son 18 modelos: se muestran las que cubren casi todos los negocios y el resto queda a un toque.
    function ocultaPorEsencial(p) {
        return p.categoria === "basculas" && !p.esencial && !estado.verTodasBasculas;
    }

    function basculasOcultas() {
        if (estado.categoria !== "todos" && estado.categoria !== "basculas") return 0;
        return estado.datos.productos.filter(function (p) { return p.categoria === "basculas" && !p.esencial; }).length;
    }

    function visibles() {
        var buscado = norm(estado.texto).trim();

        return estado.datos.productos.filter(function (p) {
            if (estado.categoria !== "todos" && p.categoria !== estado.categoria) return false;
            if (ocultaPorEsencial(p) && !buscado) return false;
            if (estado.conexion !== "todas" && p.conexiones.indexOf(estado.conexion) === -1) return false;
            if (!buscado) return true;

            return norm([p.nombre, p.clave, p.codigo, p.marca, p.conexiones.join(" ")].join(" ")).indexOf(buscado) !== -1;
        });
    }

    function tarjeta(p) {
        return '<article class="equipo-tarjeta">' +
            foto(p, "equipo-foto") +
            '<div class="equipo-cuerpo">' +
            (p.esencial ? '<span class="equipo-esencial">' + icono("estrella") + " Esencial</span>" : "") +
            '<p class="equipo-marca">' + esc(p.marca) + " · " + esc(p.clave) + "</p>" +
            "<h3>" + esc(p.nombre) + "</h3>" +
            (p.uso ? '<p class="equipo-uso">' + esc(p.uso) + "</p>" : "") +
            '<ul class="equipo-resumen">' + p.resumen.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" +
            (p.oferta
                ? '<p class="equipo-precio equipo-precio-oferta"><span class="equipo-oferta-etiqueta">Oferta</span><strong>' + dinero(p.oferta.precio) + '</strong><small>Antes <s>' + dinero(p.oferta.antes) + '</s> · confirma vigencia</small></p>'
                : '<p class="equipo-precio"><span>Precio</span><strong>' + dinero(p.precios.medioMayoreo) + '</strong><small>Referencia · confirma vigencia</small></p>') +
            '<div class="equipo-acciones">' +
            '<button type="button" class="nv-btn nv-claro" data-ficha="' + esc(p.id) + '">Ver ficha</button>' +
            '<a class="nv-btn" target="_blank" rel="noopener" href="' + enlaceWhatsapp(p) + '">WhatsApp</a>' +
            "</div></div></article>";
    }

    function pintarLista() {
        var lista = visibles();
        var caja = document.getElementById("equipoLista");

        document.getElementById("equipoConteo").textContent = lista.length + " equipo" + (lista.length === 1 ? "" : "s");
        caja.innerHTML = lista.length ? lista.map(tarjeta).join("") : '<p class="equipo-vacio">Ningún equipo coincide. Prueba con otra búsqueda o escríbenos y te ayudamos a elegir.</p>';

        var mas = document.getElementById("equipoMas");
        var ocultas = basculasOcultas();

        if (mas) {
            mas.hidden = !ocultas || Boolean(norm(estado.texto).trim());
            mas.textContent = estado.verTodasBasculas
                ? "Mostrar solo las básculas esenciales"
                : "Ver las " + ocultas + " básculas restantes (más capacidades y modelos)";
        }
    }

    function pintarBase() {
        var d = estado.datos;
        var conexiones = [];

        d.productos.forEach(function (p) {
            p.conexiones.forEach(function (c) { if (conexiones.indexOf(c) === -1) conexiones.push(c); });
        });

        raiz.querySelector("[data-equipo-filtros]").innerHTML =
            '<div class="equipo-chips" role="group" aria-label="Categoría">' +
            '<button type="button" class="activo" data-categoria="todos">Todos</button>' +
            d.categorias.map(function (c) { return '<button type="button" data-categoria="' + esc(c.id) + '">' + esc(c.nombre) + "</button>"; }).join("") +
            "</div>" +
            '<div class="equipo-controles">' +
            '<input id="equipoBuscar" type="search" placeholder="Buscar modelo, clave o conexión" aria-label="Buscar equipo">' +
            '<select id="equipoConexion" aria-label="Tipo de conexión"><option value="todas">Cualquier conexión</option>' +
            conexiones.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") + "</select>" +
            '<span id="equipoConteo" class="equipo-conteo"></span></div>';

        raiz.querySelector("[data-equipo-aviso]").textContent = d.avisoPrecios;

        var c = d.compra;
        var cuadro = raiz.querySelector("[data-equipo-compra]");

        if (c && cuadro) {
            var lista = function (items) { return "<ul>" + items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>"; };

            cuadro.innerHTML = "<h3>" + esc(c.titulo) + "</h3>" +
                '<ol class="equipo-pasos">' + c.pasos.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ol>" +
                '<div class="equipo-compra-cols"><div><h4>Entrega</h4>' + lista(c.entrega) + "</div><div><h4>Pago</h4>" + lista(c.pago) + "</div></div>";
        }
        pintarLista();
    }

    // ---------- Kits y ofertas ----------

    function piezasDe(k) {
        return k.items.map(producto).filter(Boolean);
    }

    function pintarKits() {
        var caja = document.getElementById("equipoKits");
        var d = estado.datos;
        if (!caja || !d.kits) return;

        caja.innerHTML = d.kits.map(function (k) {
            var fotos = piezasDe(k).map(function (p) { return foto(p, "equipo-kit-mini"); }).join("") +
                (k.programa ? '<span class="equipo-kit-mini equipo-sin-foto equipo-kit-programa-icono" aria-hidden="true">' + icono("compu") + "</span>" : "");

            return '<article class="equipo-kit' + (k.destacado ? " equipo-kit-destacado" : "") + '" data-kit="' + esc(k.id) + '" tabindex="0" role="button" aria-label="Ver detalles de ' + esc(k.nombre) + '">' +
                (k.destacado ? '<span class="equipo-kit-cinta">Más pedido</span>' : "") +
                "<h3>" + esc(k.nombre) + "</h3><p>" + esc(k.descripcion) + "</p>" +
                '<div class="equipo-kit-fotos">' + fotos + "</div>" +
                '<p class="equipo-kit-precio"><strong>' + dinero(k.precio) + '</strong><small>Precio normal <s>' + dinero(k.normal) + "</s> · ahorras " + dinero(k.normal - k.precio) + "</small></p>" +
                '<div class="equipo-acciones"><button type="button" class="nv-btn" data-kit="' + esc(k.id) + '">Ver detalles</button>' +
                '<a class="nv-btn nv-claro" target="_blank" rel="noopener" href="' + enlaceWhatsappKit(k) + '">WhatsApp</a></div></article>';
        }).join("");
    }

    function pintarOfertas() {
        var caja = document.getElementById("equipoOfertas");
        if (!caja) return;

        caja.innerHTML = estado.datos.productos.filter(function (p) { return p.oferta; }).map(tarjeta).join("");
    }

    // Pantalla completa del kit: todas sus piezas con foto, lo que incluye cada una y el boton para pedirlo.
    function cerrarPantalla() {
        var p = document.getElementById("equipoPantalla");
        if (p) p.remove();
        if (!document.getElementById("equipoFicha")) document.documentElement.classList.remove("equipo-abierta");
    }

    function formularioKit(atributo, boton) {
        return '<form class="equipo-form" id="equipoForm" ' + atributo + ">" +
            "<h4>Déjanos tus datos y te respondemos</h4>" +
            '<label>Tu nombre<input name="nombre" type="text" maxlength="140" required autocomplete="name"></label>' +
            '<label>Teléfono o WhatsApp<input name="telefono" type="tel" maxlength="40" autocomplete="tel" inputmode="tel"></label>' +
            '<label>Correo (opcional)<input name="correo" type="email" maxlength="140" autocomplete="email"></label>' +
            '<div class="equipo-form-fila"><label>Cantidad<input name="cantidad" type="number" min="1" max="999" value="1" inputmode="numeric"></label>' +
            '<label>Ciudad<input name="ciudad" type="text" maxlength="80" autocomplete="address-level2"></label></div>' +
            '<label>Comentario (opcional)<input name="mensaje" type="text" maxlength="150" placeholder="Ej. es para una tienda de abarrotes"></label>' +
            '<input class="equipo-trampa" name="empresaWeb" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">' +
            '<button class="nv-btn" type="submit">' + boton + "</button>" +
            '<div class="equipo-resultado" aria-live="polite"></div></form>';
    }

    function piezaPantalla(p) {
        return '<article class="equipo-pieza">' + foto(p, "equipo-pieza-foto") +
            '<div><p class="equipo-marca">' + esc(p.marca) + " · " + esc(p.clave) + "</p><h4>" + esc(p.nombre) + "</h4>" +
            '<ul class="equipo-resumen">' + p.resumen.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" +
            '<p class="equipo-pieza-precio">Suelto <s>' + dinero(p.precios.medioMayoreo) + '</s> · en el kit <b>' + dinero(p.precioKit) + '</b></p>' +
            '<button type="button" class="equipo-enlace" data-ficha="' + esc(p.id) + '">Ver ficha completa</button></div></article>';
    }

    function abrirPantallaKit(titulo, intro, piezas, programa, precio, normal, whatsapp, atributo) {
        cerrarPantalla();

        var capa = document.createElement("div");
        capa.id = "equipoPantalla";
        capa.className = "equipo-pantalla";
        capa.setAttribute("role", "dialog");
        capa.setAttribute("aria-modal", "true");
        capa.setAttribute("aria-label", titulo);

        capa.innerHTML =
            '<div class="equipo-pantalla-barra"><button type="button" class="equipo-volver" data-cerrar-pantalla>← Volver</button><span>' + esc(titulo) + "</span></div>" +
            '<div class="equipo-pantalla-cuerpo">' +
            '<div class="equipo-kit-hero"><h2>' + esc(titulo) + "</h2><p>" + esc(intro) + "</p>" +
            '<p class="equipo-kit-precio-grande"><strong>' + dinero(precio) + "</strong><small>Precio normal <s>" + dinero(normal) + "</s> · ahorras " + dinero(normal - precio) + "</small></p></div>" +
            "<h3>Qué incluye</h3>" +
            '<div class="equipo-piezas">' + piezas.map(piezaPantalla).join("") +
            (programa ? '<article class="equipo-pieza equipo-pieza-programa"><span class="equipo-pieza-foto equipo-sin-foto" aria-hidden="true">' + icono("compu") + "</span><div><p class=\"equipo-marca\">Nexo POS</p><h4>" +
                esc(programa.nombre) + '</h4><ul class="equipo-resumen">' + programa.incluye.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul></div></article>" : "") + "</div>" +
            '<p class="equipo-nota">' + esc(estado.datos.avisoPrecios) + "</p>" +
            '<div id="equipoPedido">' + formularioKit(atributo, "Pedir este kit") + "</div>" +
            "</div>" +
            '<div class="equipo-pantalla-pie"><div><small>Precio del kit</small><strong>' + dinero(precio) + '</strong></div>' +
            '<a class="nv-btn nv-claro" target="_blank" rel="noopener" href="' + whatsapp + '">WhatsApp</a>' +
            '<button type="button" class="nv-btn" data-ir-pedido>Pedir este kit</button></div>';

        document.documentElement.classList.add("equipo-abierta");
        document.body.appendChild(capa);
        capa.querySelector(".equipo-volver").focus();
    }

    function abrirKit(id) {
        var k = (estado.datos.kits || []).filter(function (x) { return x.id === id; })[0];
        if (!k) return;

        abrirPantallaKit(k.nombre, k.descripcion, piezasDe(k), k.programa ? estado.datos.programa : null, k.precio, k.normal, enlaceWhatsappKit(k), 'data-kit="' + esc(k.id) + '"');
        history.replaceState(null, "", "#" + k.id);
    }

    // ---------- Arma tu kit ----------

    var ARMA_PASOS = [["impresoras", "1. Impresora de tickets"], ["lectores", "2. Lector de códigos de barras"], ["cajones", "3. Cajón de dinero"], ["basculas", "4. Báscula (opcional)"]];
    var arma = { impresoras: "", lectores: "", cajones: "", basculas: "", programa: "" };

    function armaPrograma() {
        return (estado.datos.programas || []).filter(function (x) { return x.id === arma.programa; })[0] || null;
    }

    function armaPiezas() {
        return ARMA_PASOS.map(function (p) { return arma[p[0]] ? producto(arma[p[0]]) : null; }).filter(Boolean);
    }

    function armaTotales() {
        var piezas = armaPiezas();
        var prog = armaPrograma();
        var programa = prog && prog.pago === "unico" ? prog.precio : 0;

        return {
            piezas: piezas,
            programa: prog,
            mensual: prog && prog.pago === "mensual" ? prog.precio : 0,
            precio: piezas.reduce(function (t, p) { return t + p.precioKit; }, 0) + programa,
            normal: piezas.reduce(function (t, p) { return t + p.precios.medioMayoreo; }, 0) + programa
        };
    }

    function enlaceWhatsappArma() {
        var t = armaTotales();
        var texto = "Hola, quiero armar este kit: " + t.piezas.map(function (p) { return p.marca + " " + p.clave + " (" + p.nombre + ")"; }).join(", ") +
            (t.programa ? " y Nexo POS (" + t.programa.nombre + ")" : "") + ". Me salió en " + dinero(t.precio) + (t.mensual ? " más " + dinero(t.mensual) + " al mes del programa" : "") + ". ¿Me ayudas con disponibilidad y envío?";
        return WHATSAPP + encodeURIComponent(texto);
    }

    function pintarArma() {
        var caja = document.getElementById("equipoArma");
        if (!caja || !estado.datos.programas) return;

        var pasos = ARMA_PASOS.map(function (paso) {
            var opciones = estado.datos.productos.filter(function (p) { return p.categoria === paso[0] && (paso[0] !== "basculas" || p.esencial); });

            return '<div class="equipo-arma-paso"><h3>' + paso[1] + '</h3><div class="equipo-arma-opciones">' + opciones.map(function (p) {
                return '<button type="button" class="equipo-arma-opcion' + (arma[paso[0]] === p.codigo ? " activo" : "") + '" data-arma="' + paso[0] + '" data-codigo="' + esc(p.codigo) + '">' +
                    foto(p, "equipo-arma-foto") + "<strong>" + esc(p.clave) + "</strong><span>" + esc(p.nombre) + "</span>" +
                    "<em>" + dinero(p.precioKit) + " <s>" + dinero(p.precios.medioMayoreo) + "</s></em></button>";
            }).join("") + "</div></div>";
        }).join("") +
            '<div class="equipo-arma-paso"><h3>5. El programa (opcional)</h3><div class="equipo-arma-opciones">' + estado.datos.programas.map(function (x) {
                return '<button type="button" class="equipo-arma-opcion equipo-arma-programa' + (arma.programa === x.id ? " activo" : "") + '" data-arma-programa="' + esc(x.id) + '">' +
                    '<span class="equipo-arma-foto equipo-sin-foto" aria-hidden="true">' + icono("compu") + "</span><strong>Nexo POS</strong><span>" + esc(x.nombre) + "</span><em>" + dinero(x.precio) + (x.pago === "mensual" ? " al mes" : "") + "</em></button>";
            }).join("") + "</div></div>";

        var t = armaTotales();
        var listo = t.piezas.length >= 2;

        caja.innerHTML = '<div class="equipo-arma-pasos">' + pasos + "</div>" +
            '<aside class="equipo-arma-resumen"><h3>Tu kit</h3>' +
            (t.piezas.length ? '<ul>' + t.piezas.map(function (p) { return "<li><span>" + esc(p.clave) + "</span><b>" + dinero(p.precioKit) + "</b></li>"; }).join("") +
                (t.programa ? "<li><span>Nexo POS" + (t.mensual ? " (renta)" : "") + "</span><b>" + dinero(t.programa.precio) + (t.mensual ? "/mes" : "") + "</b></li>" : "") + "</ul>" : '<p class="equipo-arma-vacio">Toca los equipos que quieras.</p>') +
            '<p class="equipo-kit-precio"><strong>' + dinero(t.precio) + "</strong>" + (t.mensual ? "<small>Hoy, en equipos. Después " + dinero(t.mensual) + " al mes por el programa.</small>" : "") + (t.piezas.length && !t.mensual ? "<small>Precio normal <s>" + dinero(t.normal) + "</s> · ahorras " + dinero(t.normal - t.precio) + "</small>" : "") + "</p>" +
            (listo ? "" : '<p class="equipo-arma-aviso">Elige al menos 2 equipos para tener precio de kit.</p>') +
            '<button type="button" class="nv-btn" data-arma-pedir ' + (listo ? "" : "disabled") + '>Pedir mi kit</button>' +
            (listo ? '<a class="nv-btn nv-claro" target="_blank" rel="noopener" href="' + enlaceWhatsappArma() + '">Preguntar por WhatsApp</a>' : "") + "</aside>";
    }

    function pedirArma() {
        var t = armaTotales();
        if (t.piezas.length < 2) return;

        abrirPantallaKit("Tu kit armado", "Los equipos que elegiste, con precio de kit" + (t.programa ? (t.mensual ? ". El programa se renta aparte por " + dinero(t.mensual) + " al mes." : " y el programa incluido.") : "."), t.piezas, t.programa, t.precio, t.normal, enlaceWhatsappArma(), "data-arma");
    }

    // ---------- Ficha ----------

    function cerrarFicha() {
        var capa = document.getElementById("equipoFicha");
        if (capa) capa.remove();
        if (!document.getElementById("equipoPantalla")) document.documentElement.classList.remove("equipo-abierta");
    }

    function abrirFicha(id) {
        var p = estado.datos.productos.filter(function (x) { return x.id === id; })[0];
        if (!p) return;

        cerrarFicha();

        var capa = document.createElement("div");
        capa.id = "equipoFicha";
        capa.className = "equipo-ficha";
        capa.setAttribute("role", "dialog");
        capa.setAttribute("aria-modal", "true");
        capa.setAttribute("aria-label", "Ficha de " + p.clave);

        capa.innerHTML =
            '<div class="equipo-ficha-caja">' +
            '<button type="button" class="equipo-cerrar" data-cerrar aria-label="Cerrar">&times;</button>' +
            '<div class="equipo-ficha-cabecera">' + foto(p, "equipo-ficha-foto") +
            "<div><p class=\"equipo-marca\">" + esc(p.marca) + " (" + esc(p.fabricante) + ") · Clave " + esc(p.clave) + " · Código " + esc(p.codigo) + "</p>" +
            "<h3>" + esc(p.nombre) + "</h3>" +
            (p.garantia ? '<p class="equipo-garantia">Garantía: ' + esc(p.garantia) + "</p>" : '<p class="equipo-garantia">Garantía: por confirmar</p>') + "</div></div>" +

            '<div class="equipo-precios"><h4>Precio</h4><div class="equipo-precios-fila">' +
            (p.oferta
                ? '<div class="destacado"><span>Oferta</span><strong>' + dinero(p.oferta.precio) + '</strong></div><div><span>Precio normal</span><strong><s>' + dinero(p.oferta.antes) + "</s></strong></div></div>"
                : '<div class="destacado"><span>Medio mayoreo</span><strong>' + dinero(p.precios.medioMayoreo) + "</strong></div></div>") +
            '<p class="equipo-nota">' + esc(estado.datos.avisoPrecios) + "</p></div>" +

            "<h4>Características</h4>" +
            '<table class="equipo-tabla"><tbody>' + p.especificaciones.map(function (e) { return "<tr><th>" + esc(e[0]) + "</th><td>" + esc(e[1]) + "</td></tr>"; }).join("") + "</tbody></table>" +

            (p.incluye.length ? "<h4>Incluye</h4><ul class=\"equipo-incluye\">" + p.incluye.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</ul>" : "") +

            "<h4>Compatibilidad</h4>" +
            (p.compatibilidad.sistemas.length ? '<p>Sistemas que indica el fabricante: <strong>' + esc(p.compatibilidad.sistemas.join(", ")) + "</strong>.</p>" : "<p>Sistemas compatibles: por confirmar con el fabricante.</p>") +
            '<p class="equipo-pendiente"><b>Con Nexo POS: por confirmar.</b> Todavía no hemos probado este modelo dentro de Nexo; te lo confirmamos antes de que compres.</p>' +

            '<div class="equipo-acciones equipo-ficha-acciones">' +
            '<a class="nv-btn" target="_blank" rel="noopener" href="' + enlaceWhatsapp(p) + '">Preguntar por WhatsApp</a>' +
            "</div>" +

            '<form class="equipo-form" id="equipoForm" data-equipo="' + esc(p.id) + '">' +
            "<h4>O déjanos tus datos y te respondemos</h4>" +
            '<label>Tu nombre<input name="nombre" type="text" maxlength="140" required autocomplete="name"></label>' +
            '<label>Teléfono o WhatsApp<input name="telefono" type="tel" maxlength="40" autocomplete="tel" inputmode="tel"></label>' +
            '<label>Correo (opcional)<input name="correo" type="email" maxlength="140" autocomplete="email"></label>' +
            '<div class="equipo-form-fila"><label>Cantidad<input name="cantidad" type="number" min="1" max="999" value="1" inputmode="numeric"></label>' +
            '<label>Ciudad<input name="ciudad" type="text" maxlength="80" autocomplete="address-level2"></label></div>' +
            '<label>Comentario (opcional)<input name="mensaje" type="text" maxlength="300" placeholder="Ej. la necesito para una tienda de abarrotes"></label>' +
            '<input class="equipo-trampa" name="empresaWeb" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">' +
            '<button class="nv-btn" type="submit">Solicitar información</button>' +
            '<div class="equipo-resultado" aria-live="polite"></div></form>' +
            '<p class="equipo-fuente">' + esc(estado.datos.fuentes) + "</p>" +
            "</div>";

        capa.addEventListener("click", function (evento) {
            if (evento.target === capa || evento.target.closest("[data-cerrar]")) cerrarFicha();
        });

        document.documentElement.classList.add("equipo-abierta");
        document.body.appendChild(capa);
        capa.querySelector(".equipo-cerrar").focus();
    }

    // Solicitud propia del equipo (no es el formulario de pruebas de Nexo): se guarda y le llega un aviso al propietario.
    function enviarSolicitud(formulario) {
        var resultado = formulario.querySelector(".equipo-resultado");
        var boton = formulario.querySelector("button[type=submit]");
        var cuerpo = formulario.hasAttribute("data-arma")
            ? { armado: { items: armaPiezas().map(function (p) { return p.codigo; }), programa: arma.programa } }
            : formulario.getAttribute("data-kit") ? { kitId: formulario.getAttribute("data-kit") } : { equipoId: formulario.getAttribute("data-equipo") };

        new FormData(formulario).forEach(function (valor, clave) { cuerpo[clave] = valor; });
        if (cuerpo.armado) cuerpo.armado = { items: armaPiezas().map(function (p) { return p.codigo; }), programa: arma.programa };

        if (!String(cuerpo.telefono || "").trim() && !String(cuerpo.correo || "").trim()) {
            resultado.className = "equipo-resultado error";
            resultado.textContent = "Déjanos un teléfono o un correo para responderte.";
            return;
        }

        boton.disabled = true;
        resultado.className = "equipo-resultado";
        resultado.textContent = "Enviando...";

        fetch("/api/solicitud-equipo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) })
            .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, datos: d }; }); })
            .then(function (r) {
                if (!r.ok) throw new Error(r.datos.error || "No se pudo enviar. Intenta de nuevo o escríbenos por WhatsApp.");
                resultado.className = "equipo-resultado ok";
                resultado.textContent = "Listo, recibimos tu solicitud. Te respondemos pronto.";
                formulario.reset();
            })
            .catch(function (error) {
                resultado.className = "equipo-resultado error";
                resultado.textContent = error.message;
            })
            .then(function () { boton.disabled = false; });
    }

    // ---------- Eventos ----------

    raiz.addEventListener("click", function (evento) {
        var chip = evento.target.closest("[data-categoria]");

        if (chip) {
            estado.categoria = chip.getAttribute("data-categoria");
            raiz.querySelectorAll("[data-categoria]").forEach(function (b) { b.classList.toggle("activo", b === chip); });
            pintarLista();
        } else if (evento.target.closest("#equipoMas")) {
            estado.verTodasBasculas = !estado.verTodasBasculas;
            pintarLista();
        }
    });

    document.addEventListener("click", function (evento) {
        var ficha = evento.target.closest("[data-ficha]");
        var kit = evento.target.closest("[data-kit]");
        var opcion = evento.target.closest("[data-arma][data-codigo]");

        if (evento.target.closest("[data-cerrar-pantalla]")) { cerrarPantalla(); if (/^#kit-|^#combo-/.test(location.hash)) history.replaceState(null, "", location.pathname); }
        else if (evento.target.closest("[data-ir-pedido]")) { var f = document.getElementById("equipoPedido"); if (f) { f.scrollIntoView({ behavior: "smooth", block: "start" }); var n = f.querySelector("input[name=nombre]"); if (n) n.focus({ preventScroll: true }); } }
        else if (ficha) abrirFicha(ficha.getAttribute("data-ficha"));
        else if (opcion) { var cat = opcion.getAttribute("data-arma"); arma[cat] = arma[cat] === opcion.getAttribute("data-codigo") ? "" : opcion.getAttribute("data-codigo"); pintarArma(); }
        else if (evento.target.closest("[data-arma-programa]")) { var idp = evento.target.closest("[data-arma-programa]").getAttribute("data-arma-programa"); arma.programa = arma.programa === idp ? "" : idp; pintarArma(); }
        else if (evento.target.closest("[data-arma-pedir]")) pedirArma();
        else if (kit && !evento.target.closest("a, form")) abrirKit(kit.getAttribute("data-kit"));
    });

    raiz.addEventListener("input", function (evento) {
        if (evento.target.id === "equipoBuscar") { estado.texto = evento.target.value; pintarLista(); }
    });

    raiz.addEventListener("change", function (evento) {
        if (evento.target.id === "equipoConexion") { estado.conexion = evento.target.value; pintarLista(); }
    });

    document.addEventListener("submit", function (evento) {
        if (evento.target.id !== "equipoForm") return;
        evento.preventDefault();
        enviarSolicitud(evento.target);
    });

    document.addEventListener("keydown", function (evento) {
        if (evento.key === "Escape") { if (document.getElementById("equipoFicha")) cerrarFicha(); else cerrarPantalla(); }
        if ((evento.key === "Enter" || evento.key === " ") && evento.target.classList && evento.target.classList.contains("equipo-kit")) { evento.preventDefault(); abrirKit(evento.target.getAttribute("data-kit")); }
    });

    fetch("/site/equipamiento.json", { cache: "no-cache" })
        .then(function (r) { if (!r.ok) throw new Error("sin catalogo"); return r.json(); })
        .then(function (datos) {
            estado.datos = datos; pintarBase(); pintarKits(); pintarOfertas(); pintarArma();
            // Un enlace como /site/equipamiento.html#kit-tienda abre ese kit directamente.
            var enlace = decodeURIComponent(location.hash.replace("#", ""));
            if (enlace && (datos.kits || []).some(function (k) { return k.id === enlace; })) abrirKit(enlace);
        })
        .catch(function () {
            raiz.querySelector("[data-equipo-filtros]").innerHTML = "";
            document.getElementById("equipoLista").innerHTML = '<p class="equipo-vacio">No pudimos cargar el catálogo en este momento. Escríbenos por WhatsApp y te ayudamos a elegir.</p>';
            ["equipoKits", "equipoOfertas", "equipoArma"].forEach(function (id) { var c = document.getElementById(id); if (c) c.innerHTML = ""; });
        });
})();
