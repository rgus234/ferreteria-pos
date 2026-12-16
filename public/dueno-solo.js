/* "Solo lo necesario" en el celular (/dueno): lo mismo que en la computadora (js/solo-mostrador.js + js/mi-mercancia.js) para un negocio
   chico como La Rinconada. Solo existe con la funcion beta "solo_mostrador": en cualquier otro negocio este archivo no hace nada.

   - Cambia la barra de abajo por una sencilla: Inicio, Mostrador, Mercancia, Recargas y Mas.
   - Mostrador de precios: se escanea con la camara (o se escribe) y sale la foto y el precio en grande.
   - Mi mercancia: escanear, ponerle precio y cuantas hay; lo que Nexo ya conoce trae nombre y foto.
   Usa las rutas de siempre (GET /productos, /explorar-nexo/buscar y /foto, POST /agregar-producto, PATCH /productos/:id/edicion-rapida,
   POST /ajustes-inventario). Las recargas son el modulo de siempre (dueno-recargas.js). */
(function () {
    const LLAVE_HOY = "nexoMiMercanciaHoy";
    // Que version le toca a esta sesion, para ponerla desde el primer instante al volver a abrir (dueno.html la lee en <head>).
    const LLAVE_MODO = "nexoDuenoModo";
    const LLAVE_NOMBRE = "nexoDuenoModoNombre";
    const MAXIMO_FILAS = 40;

    let activo = false;
    let modo = "solo"; // "solo" = Solo lo necesario; "vendedor" = Vender en Market
    // "Llevar conteo de existencias" (funcion conteo_existencias): sin ella, "Solo lo necesario" es foto, precio y suma: no pide, ni muestra ni avisa de cuantas piezas hay.
    let conteo = (() => { try { return localStorage.getItem("nexoSoloConteo") === "1"; } catch (error) { return false; } })();
    const sinConteo = () => modo === "solo" && !conteo;
    let vista = "inicio";
    let productos = [];
    let cargados = false; // todavia no llega la lista: no decir "0 productos"
    let porCodigo = new Map();
    let ficha = null; // { tipo: "existe" | "catalogo" | "nuevo", producto?, codigo, nombre, marca, catalogoMaestroId, foto }
    let guardando = false;
    let actual = null; // mostrador: producto mostrado o { desconocido }
    let sumando = false; // el "+" del mostrador: ir armando una cuenta con su total (no cobra ni mueve inventario)
    let cuenta = [];
    let noEncontrado = "";
    // Fotos del banco de Nexo para los productos sin foto propia. El enlace vence, por eso se vuelve a pedir pasados 10 minutos.
    const fotosBanco = new Map();
    const VIGENCIA_FOTO_MS = 10 * 60 * 1000;
    // Direcciones de fotos de la vez anterior: se pintan al instante (la imagen ya esta guardada en el celular) mientras se revisan.
    const LLAVE_FOTOS = "nexoDuenoSoloFotos";
    let fotosViejas = {};
    try { fotosViejas = JSON.parse(localStorage.getItem(LLAVE_FOTOS) || "{}") || {}; } catch (error) { fotosViejas = {}; }
    const sinToken = url => String(url || "").replace(/^https?:\/\/[^/]+/, "").replace(/[?&](token|mini)=[^&]*/g, "");
    let porGuardarFotos = null;
    function anotarFoto(codigo, url) {
        fotosBanco.set(codigo, { url, t: Date.now() });
        if (String(url).startsWith("/banco-imagenes/")) fotosViejas[codigo] = url; else delete fotosViejas[codigo];
        clearTimeout(porGuardarFotos);
        porGuardarFotos = setTimeout(() => { try { localStorage.setItem(LLAVE_FOTOS, JSON.stringify(fotosViejas)); } catch (error) { /* sin espacio */ } }, 400);
    }
    let camara = null;
    let audio = null;
    let nombreNegocio = "";

    const esc = valor => String(valor == null ? "" : valor).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = valor => "$" + Number(valor || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const codigoNorm = codigo => String(codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const plano = texto => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const precioDe = p => Number(p.precio_publico != null && Number(p.precio_publico) > 0 ? p.precio_publico : p.precio || 0);
    const el = id => document.getElementById(id);
    const hoyTexto = () => new Date().toISOString().slice(0, 10);

    const ICONOS = {
        inicio: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
        mostrador: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
        mercancia: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
        proveedores: '<path d="M2 6h11v10H2zM13 9h4l4 4v3h-8"/><circle cx="6" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>',
        recargas: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
        mas: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
        acabando: '<path d="M12 3 2 20h20z"/><path d="M12 10v5M12 18h.01"/>',
        camara: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.4"/>',
        equipo: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.8a3.4 3.4 0 0 1 0 6.4M18 14.4c2.2.8 3.5 2.8 3.5 5.6"/>',
        pedidos: '<path d="M6 7h12l1 13H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
        etiquetas: '<path d="M3 12V4h8l10 10-8 8z"/><path d="M7 8h2M5 20h14"/>',
        carrito: '<path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6"/><circle cx="9.5" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'
    };
    const icono = nombre => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONOS[nombre]}</svg>`;

    // ---------------------------------------------------------------------
    // Utilidades
    // ---------------------------------------------------------------------
    function leerHoy() {
        try {
            const dato = JSON.parse(localStorage.getItem(LLAVE_HOY) || "null");
            return dato && dato.dia === hoyTexto() ? Number(dato.n) || 0 : 0;
        } catch (error) { return 0; }
    }

    function sumarHoy() {
        try { localStorage.setItem(LLAVE_HOY, JSON.stringify({ dia: hoyTexto(), n: leerHoy() + 1 })); } catch (error) { /* sin almacenamiento */ }
    }

    function pitar(bien) {
        try {
            audio = audio || new (window.AudioContext || window.webkitAudioContext)();
            const o = audio.createOscillator(), g = audio.createGain();
            o.frequency.value = bien ? 988 : 240;
            g.gain.value = 0.07;
            o.connect(g); g.connect(audio.destination);
            o.start(); o.stop(audio.currentTime + (bien ? 0.09 : 0.2));
        } catch (error) { /* sin audio */ }
    }

    function llamar(ruta, opciones = {}) {
        return fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });
    }

    async function cargarProductos() {
        try {
            const lista = await llamar("/productos");
            if (!Array.isArray(lista)) return;

            productos = lista;
            cargados = true;
            if (window.etiquetaBascula) window.etiquetaBascula.cargar(llamar);
            porCodigo = new Map();
            lista.forEach(p => {
                [p.codigo, ...(Array.isArray(p.codigos_relacionados) ? p.codigos_relacionados.map(c => c.codigo) : [])].forEach(c => {
                    const clave = codigoNorm(c);
                    if (clave && !porCodigo.has(clave)) porCodigo.set(clave, p);
                });
            });
        } catch (error) { /* se queda con lo que ya tenia */ }
    }

    async function fotoDeCodigo(codigo) {
        try { const d = await llamar(`/explorar-nexo/foto/${encodeURIComponent(codigo)}`); return d && d.url ? d.url : ""; } catch (error) { return ""; }
    }

    const fotoGuardada = codigo => { const f = fotosBanco.get(codigoNorm(codigo)); return f && Date.now() - f.t < VIGENCIA_FOTO_MS ? f : null; };
    const fotoConocida = p => p.imagenUrl || (p.codigo && (fotoGuardada(p.codigo)?.url ?? fotosViejas[codigoNorm(p.codigo)])) || "";

    async function fotoDeProducto(p) {
        if (p.imagenUrl || !p.codigo) return p.imagenUrl || "";
        const ya = fotoGuardada(p.codigo);
        if (ya) return ya.url;
        const url = await fotoDeCodigo(codigoNorm(p.codigo));
        anotarFoto(codigoNorm(p.codigo), url);
        return url;
    }

    // Pone en cada renglon la foto que falta: primero todas las del Banco en una sola pregunta; las demas, de cuatro en cuatro.
    async function completarFotos(contenedor, lista) {
        let pendientes = lista.filter(p => !p.imagenUrl && p.codigo && !fotoGuardada(p.codigo));
        const poner = (p, url) => {
            const mini = url ? contenedor.querySelector(`[data-id="${p.id}"] .ds-mini`) : null; // sin foto, url es ""
            const ya = mini?.querySelector("img");
            // Si ya se ve esa misma foto no se vuelve a pintar (evita el parpadeo)
            if (mini && !(ya && sinToken(ya.getAttribute("src")) === sinToken(url))) mini.innerHTML = fotoHtml(url, p.nombre);
        };

        for (let i = 0; i < pendientes.length; i += 200) {
            const grupo = pendientes.slice(i, i + 200);
            let fotos = {};
            try { fotos = (await llamar(`/explorar-nexo/fotos?codigos=${encodeURIComponent(grupo.map(p => codigoNorm(p.codigo)).join(","))}`))?.fotos || {}; } catch (error) { /* se piden una por una */ }
            grupo.forEach(p => {
                const url = fotos[codigoNorm(p.codigo)];
                if (url) { anotarFoto(codigoNorm(p.codigo), url); poner(p, url); }
            });
        }

        pendientes = pendientes.filter(p => !fotoGuardada(p.codigo));
        const siguiente = async () => {
            const p = pendientes.shift();
            if (!p || !contenedor.isConnected) return;
            poner(p, await fotoDeProducto(p));
            return siguiente();
        };
        for (let i = 0; i < 4; i++) siguiente();
    }

    const porKilo = p => /kilo|kg|granel/i.test(String(p?.unidad_venta || ""));
    const sinCodigoDeFabrica = p => porKilo(p) || /^NX-/i.test(String(p.codigo || ""));
    const seAcaba = p => !sinConteo() && !porKilo(p) && Number(p.stock || 0) <= Number(p.stock_minimo == null ? 3 : p.stock_minimo);
    const kilos = n => `${Number(n.toFixed(3))} kg`;

    function fotoHtml(url, nombre) {
        const letra = esc(String(nombre || "?").charAt(0).toUpperCase());
        return url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('b'),{textContent:'${letra}'}))">` : `<b>${letra}</b>`;
    }

    // ---------------------------------------------------------------------
    // Camara (la misma que usan Vender e Inventario)
    // ---------------------------------------------------------------------
    function detenerCamara() {
        if (camara) { try { camara.stop(); } catch (error) { /* ya estaba detenida */ } camara = null; }
        const caja = el("dsCamara");
        if (caja) caja.hidden = true;
    }

    async function alternarCamara(alCodigo) {
        const caja = el("dsCamara");
        if (!caja) return;

        if (camara) { detenerCamara(); return; }

        if (typeof window.iniciarLectorCodigosDueno !== "function") { aviso("Este celular no puede abrir la cámara aquí."); return; }

        caja.hidden = false;
        try {
            camara = await window.iniciarLectorCodigosDueno(el("dsVideo"), codigo => { alCodigo(codigo); });
        } catch (error) {
            caja.hidden = true;
            aviso("No pude abrir la cámara. Revisa el permiso del navegador o escribe el código.");
        }
    }

    function aviso(texto) {
        if (typeof mostrarToastDueno === "function") mostrarToastDueno(texto);
    }

    // ---------------------------------------------------------------------
    // Estructura: pantalla completa + barra de abajo
    // ---------------------------------------------------------------------
    function asegurarEstructura() {
        if (el("dsRaiz")) return;

        const raiz = document.createElement("div");
        raiz.id = "dsRaiz";
        raiz.className = "ds-raiz";
        raiz.hidden = true;
        raiz.innerHTML = `<div id="dsPantalla" class="ds-pantalla"></div>
            <nav id="dsNav" class="ds-nav" aria-label="Menú"></nav>`;
        document.body.appendChild(raiz);

        raiz.querySelector("#dsNav").addEventListener("click", evento => {
            const boton = evento.target.closest("button[data-ds]");
            if (boton) ir(boton.dataset.ds);
        });
    }

    const BARRAS = {
        solo: [["inicio", "Inicio"], ["mostrador", "Mostrador"], ["mercancia", "Mercancía"], ["recargas", "Recargas"], ["mas", "Más"]],
        vendedor: [["inicio", "Inicio"], ["mercancia", "Mercancía"], ["pedidos", "Pedidos"], ["mas", "Más"]]
    };

    function pintarBarra() {
        el("dsNav").innerHTML = BARRAS[modo].map(([id, texto]) => `<button type="button" data-ds="${id}">${icono(id)}<span>${texto}</span></button>`).join("");
    }

    function ir(destino) {
        if (destino === "proveedores") {
            window.abrirProveedoresDueno?.();
            return;
        }
        if (destino === "equipo") {
            window.nexoEquipoUi?.abrirLista((ruta, opciones) => llamar(ruta, opciones));
            return;
        }
        // Empleado fuera de su horario: solo precios (el servidor tambien lo bloquea)
        if ((destino === "mercancia" || destino === "recargas") && window.nexoEquipoBloqueado?.()) {
            window.nexoEquipoPedirTiempo();
            return;
        }
        detenerCamara();

        if (destino === "etiquetas") {
            if (typeof window.abrirEtiquetasDueno === "function") window.abrirEtiquetasDueno();
            return;
        }

        if (destino === "recargas") {
            if (typeof window.abrirRecargasDueno === "function") window.abrirRecargasDueno();
            return;
        }

        if (destino === "mas" || destino === "pedidos") {
            // Se deja ver la pantalla de siempre (Mas: configuracion y cerrar sesion; Pedidos de Market) debajo de la barra sencilla.
            const hacia = haciaDonde(vista, destino);
            vista = destino;
            el("dsPantalla").hidden = true;
            marcarNav();
            if (typeof cambiarTabDueno === "function") cambiarTabDueno(destino);
            animarEntrada(el(destino === "mas" ? "duenoMas" : "duenoPedidos"), hacia);
            return;
        }

        const direccion = haciaDonde(vista, destino);
        vista = destino;
        el("dsPantalla").hidden = false;
        marcarNav();
        animarEntrada(el("dsPantalla"), direccion);

        if (destino === "inicio") { if (modo === "vendedor") pintarInicioVendedor(); else pintarInicio(); }
        if (destino === "mostrador") pintarMostrador();
        if (destino === "mercancia") { seccion = conLugares() ? (filtroAcabando ? "todos" : "lugares") : ""; pintarMercancia(); }
    }

    // Las secciones entran desde el lado hacia donde se mueve la barra de abajo.
    function haciaDonde(de, a) {
        const orden = BARRAS[modo].map(([id]) => id);
        return orden.indexOf(a) < orden.indexOf(de) ? "izq" : "der";
    }

    const relojesEntrada = new WeakMap();

    function animarEntrada(nodo, direccion) {
        if (!nodo || modo !== "solo") return;
        clearTimeout(relojesEntrada.get(nodo));
        nodo.classList.remove("ds-entra-der", "ds-entra-izq");
        void nodo.offsetWidth; // reinicia la animacion aunque se toque dos veces seguidas
        nodo.classList.add(`ds-entra-${direccion}`);
        // Se quita al terminar: asi escribir en un buscador no vuelve a animar la lista.
        relojesEntrada.set(nodo, setTimeout(() => nodo.classList.remove("ds-entra-der", "ds-entra-izq"), 700));
    }

    function marcarNav() {
        document.querySelectorAll("#dsNav button").forEach(b => b.classList.toggle("activo", b.dataset.ds === vista));
    }

    // ---------------------------------------------------------------------
    // Inicio
    // ---------------------------------------------------------------------
    async function pintarInicio() {
        const pantalla = el("dsPantalla");
        const acabando = productos.filter(seAcaba).length;
        const sinProductos = cargados && productos.length === 0;
        const hoy = leerHoy();
        const administra = modo === "solo" && window.nexoEquipoPuedeAdministrar?.();

        const tarjetas = [
            { id: "mostrador", titulo: "Mostrador de precios", texto: "Escaneas y ves el precio en grande." },
            { id: "mercancia", titulo: "Meter mi mercancía", texto: "Escaneas y solo le pones el precio." },
            { id: "recargas", titulo: "Recargas y servicios", texto: "Tiempo aire, luz y tarjetas de regalo." },
            ...(modo === "solo" && typeof window.abrirEtiquetasDueno === "function" ? [{ id: "etiquetas", titulo: "Etiquetas", texto: "Arma tus etiquetas y mándalas a imprimir." }] : []),
            ...(sinConteo() ? [] : [{ id: "acabando", titulo: "Se está acabando", texto: "Lo que conviene pedir.", etiqueta: acabando ? `${acabando} por pedir` : "" }]),
            ...(administra ? [{ id: "proveedores", titulo: "Mis proveedores", texto: "A quién le compras y cuánto le debes." }] : []),
            ...(administra ? [{ id: "equipo", titulo: "Mi equipo", texto: "Aprueba a quien pide entrar y sus horarios." }] : [])
        ];

        pantalla.innerHTML = `<div class="ds-hero"><h2>Hola, ${esc(nombreNegocio || "tu negocio")}</h2><p>Aquí tienes lo que necesitas, sin complicaciones.</p>
                <div class="ds-numeros">${cargados ? `<span>${productos.length} ${productos.length === 1 ? "producto" : "productos"}</span>` : ""}${hoy ? `<span>${hoy} ${hoy === 1 ? "metido" : "metidos"} hoy</span>` : ""}</div></div>
            ${sinProductos ? `<button type="button" class="ds-paso" data-ir="mercancia"><b>Empieza por aquí: mete tu mercancía</b><span>Pasa cada producto por la cámara y ponle su precio.</span></button>` : ""}
            <div class="ds-tarjetas">${tarjetas.map(t => `<button type="button" class="ds-tarjeta" data-ir="${t.id}"><span class="ds-icono">${icono(t.id === "acabando" ? "acabando" : t.id)}</span><span class="ds-t-cuerpo"><b>${esc(t.titulo)}</b><small>${esc(t.texto)}</small></span>${t.etiqueta ? `<em>${esc(t.etiqueta)}</em>` : ""}</button>`).join("")}</div>`;

        if (administra && !window.nexoEquipoSesion?.()) ponerFranjaPrueba(pantalla);

        pantalla.querySelectorAll("[data-ir]").forEach(b => b.addEventListener("click", () => {
            if (b.dataset.ir === "acabando") { filtroAcabando = true; ir("mercancia"); return; }
            ir(b.dataset.ir);
        }));
    }

    let filtroAcabando = false;

    // "Te quedan N días de prueba": solo el dueño de un negocio piloto; abre dueno-mi-negocio.js.
    async function ponerFranjaPrueba(pantalla) {
        const p = await window.estadoPruebaDueno?.();
        const hero = pantalla.querySelector(".ds-hero");
        if (!p || p.fase === "suscrito" || !hero || pantalla.querySelector(".ds-prueba")) return;

        const franja = document.createElement("button");
        franja.type = "button";
        franja.className = "ds-prueba";
        const vencida = p.fase === "gracia" || p.fase === "vencida";
        franja.innerHTML = `<b>${vencida ? "Tu prueba terminó" : `Te quedan ${Number(p.diasRestantes)} días de prueba`}</b><span>Ver ›</span>`;
        franja.addEventListener("click", () => window.abrirPruebaDueno());
        hero.insertAdjacentElement("afterend", franja);
    }

    // ---------------------------------------------------------------------
    // Inicio del vendedor de Market: los pasos para publicar la tienda
    // ---------------------------------------------------------------------
    let pasoAbierto = "";

    async function pintarInicioVendedor() {
        const pantalla = el("dsPantalla");
        pantalla.innerHTML = `<div class="ds-hero"><h2>Hola, ${esc(nombreNegocio || "tu tienda")}</h2><p>Estos son los pasos para vender en Nexo Market.</p></div><p class="ds-sin">Revisando tu tienda…</p>`;

        let p = null;
        try { p = await llamar("/negocio-actual/market-publicacion"); } catch (error) { p = null; }
        if (vista !== "inicio") return;

        if (!p || !p.aplica) {
            pantalla.innerHTML = `<div class="ds-vacio"><h3>No pude revisar tu tienda</h3><p>Revisa tu internet.</p><button type="button" class="ds-primario" id="dsReintentar">Intentar otra vez</button></div>`;
            el("dsReintentar").addEventListener("click", pintarInicioVendedor);
            return;
        }

        const r = p.requisitos;
        const pasos = [
            { id: "datos", titulo: "Datos de tu tienda", texto: "Nombre, teléfono y dirección.", hecho: r.datos },
            { id: "productos", titulo: "Sube tus productos", texto: `Llevas ${r.totalProductos} con precio. Necesitas al menos ${r.minimoProductos}.`, hecho: r.productos },
            { id: "tienda", titulo: "Prende tu tienda en línea", texto: "Elige cómo entregas.", hecho: r.tienda }
        ];
        const listos = pasos.filter(x => x.hecho).length;

        pantalla.innerHTML = `<div class="ds-hero"><h2>Hola, ${esc(nombreNegocio || "tu tienda")}</h2><p>Estos son los pasos para vender en Nexo Market.</p><div class="ds-numeros"><span>${listos} de ${pasos.length} pasos listos</span></div></div>
            <div class="ds-tarjetas">${pasos.map((x, i) => `<div class="ds-paso-vendedor ${x.hecho ? "hecho" : ""}">
                <button type="button" class="ds-paso-cab" data-paso="${x.id}"><span class="ds-marca-paso">${x.hecho ? "✓" : i + 1}</span><span class="ds-t-cuerpo"><b>${x.titulo}</b><small>${esc(x.texto)}</small></span></button>
                ${pasoAbierto === x.id ? formularioDePaso(x.id, p) : ""}
            </div>`).join("")}</div>
            ${publicacionHtml(p)}
            <p class="ds-sin">El cobro en línea con tarjeta (opcional) se activa desde la computadora, en app.nexoposoficial.com.</p>`;

        pantalla.querySelectorAll("[data-paso]").forEach(b => b.addEventListener("click", () => {
            if (b.dataset.paso === "productos") { ir("mercancia"); return; }
            pasoAbierto = pasoAbierto === b.dataset.paso ? "" : b.dataset.paso;
            pintarInicioVendedor();
        }));

        enlazarFormularios(p);
    }

    function formularioDePaso(id, p) {
        if (id === "datos") return `<div class="ds-form" id="dsFormDatos">
            <label><span>Nombre de la tienda</span><input id="dsDatoNombre" value="${esc(p.datos.nombre)}" autocomplete="off"></label>
            <label><span>Teléfono</span><input id="dsDatoTelefono" type="tel" inputmode="tel" value="${esc(p.datos.telefono)}" autocomplete="off"></label>
            <label><span>Dirección (calle, número, ciudad)</span><input id="dsDatoDireccion" value="${esc(p.datos.direccion)}" autocomplete="off"></label>
            <p class="ds-error" role="alert" hidden></p>
            <button type="button" class="ds-primario" id="dsGuardarDatos">Guardar datos</button></div>`;

        const t = p.tienda;
        const opcion = (valor, texto) => `<option value="${valor}" ${t.envioModo === valor ? "selected" : ""}>${texto}</option>`;
        return `<div class="ds-form" id="dsFormTienda">
            <label class="ds-interruptor"><input id="dsTiendaActiva" type="checkbox" ${t.activo || !p.requisitos.tienda ? "checked" : ""}><span>Mi tienda está prendida</span></label>
            <label><span>¿Cómo entregas?</span><select id="dsEnvioModo">${opcion("solo_recoleccion", "El cliente recoge en mi tienda")}${opcion("tarifa_fija", "También llevo, con costo fijo")}${opcion("a_coordinar", "Lo acordamos por teléfono")}</select></label>
            <label id="dsCampoTarifa"><span>¿Cuánto cobras por llevarlo?</span><input id="dsEnvioTarifa" type="text" inputmode="decimal" value="${t.envioTarifa === null ? "" : esc(t.envioTarifa)}" autocomplete="off"></label>
            <label><span>Notas de entrega (opcional)</span><input id="dsEnvioNotas" value="${esc(t.envioNotas)}" placeholder="Ej. Solo en el centro, de 10 a 6" autocomplete="off"></label>
            <p class="ds-error" role="alert" hidden></p>
            <button type="button" class="ds-primario" id="dsGuardarTienda">Guardar</button></div>`;
    }

    function publicacionHtml(p) {
        if (p.estado === "en_revision") return `<div class="ds-publicar en-revision"><b>Tu tienda está en revisión</b><span>Nexo la revisa y te avisa por correo.</span></div>`;
        if (p.estado === "aprobado") return `<div class="ds-publicar aprobada"><b>¡Tu tienda ya está en Market!</b><a class="ds-primario" href="/market/tienda/${encodeURIComponent(p.slug || "")}" target="_blank" rel="noopener">Ver mi tienda</a></div>`;
        return `<div class="ds-publicar"><b>Publica tu tienda en Market</b>
            <span>${p.estado === "rechazado" ? `Nexo la revisó y falta esto: ${esc(p.nota || "revisa tus productos y tus datos")}` : "Cuando termines los pasos, Nexo revisa tu tienda una sola vez."}</span>
            <p class="ds-error" id="dsPublicarError" role="alert" hidden></p>
            <button type="button" class="ds-primario" id="dsPublicar" ${p.puedeSolicitar ? "" : "disabled"}>Pedir que publiquen mi tienda</button></div>`;
    }

    // Guarda y vuelve a pintar; si falla, dice por que junto al boton.
    async function guardarPaso(boton, caja, accion) {
        const error = caja.querySelector(".ds-error");
        boton.disabled = true;
        if (error) error.hidden = true;
        try {
            await accion();
            pasoAbierto = "";
            aviso("Guardado");
            await pintarInicioVendedor();
        } catch (e) {
            if (error) { error.textContent = e.message || "No se pudo guardar."; error.hidden = false; }
            boton.disabled = false;
        }
    }

    function enlazarFormularios() {
        const datos = el("dsGuardarDatos");
        if (datos) datos.addEventListener("click", () => guardarPaso(datos, el("dsFormDatos"), async () => {
            const nombre = el("dsDatoNombre").value.trim();
            const telefono = el("dsDatoTelefono").value.trim();
            const direccion = el("dsDatoDireccion").value.trim();
            if (!nombre || !telefono || !direccion) throw new Error("Llena los tres datos.");
            await llamar("/negocio-actual/onboarding", { method: "PUT", body: JSON.stringify({ datos: { nombre, telefono, direccion } }) });
            nombreNegocio = nombre;
        }));

        const modoEnvio = el("dsEnvioModo");
        if (modoEnvio) {
            const verTarifa = () => { el("dsCampoTarifa").hidden = modoEnvio.value !== "tarifa_fija"; };
            modoEnvio.addEventListener("change", verTarifa);
            verTarifa();

            const guardarTienda = el("dsGuardarTienda");
            guardarTienda.addEventListener("click", () => guardarPaso(guardarTienda, el("dsFormTienda"), async () => {
                await llamar("/negocio-actual/market-publicacion/tienda", { method: "PUT", body: JSON.stringify({
                    activo: el("dsTiendaActiva").checked, envioModo: modoEnvio.value,
                    envioTarifa: el("dsEnvioTarifa").value.replace(",", ".").trim(), envioNotas: el("dsEnvioNotas").value
                }) });
            }));
        }

        const publicar = el("dsPublicar");
        if (publicar) publicar.addEventListener("click", async () => {
            publicar.disabled = true;
            try {
                await llamar("/negocio-actual/market-publicacion/solicitar", { method: "POST" });
                await pintarInicioVendedor();
            } catch (e) {
                const error = el("dsPublicarError");
                if (error) { error.textContent = e.message || "No se pudo pedir."; error.hidden = false; }
                publicar.disabled = false;
            }
        });
    }

    // ---------------------------------------------------------------------
    // Mostrador de precios
    // ---------------------------------------------------------------------
    function cajaEscaner(placeholder, idEntrada) {
        return `<div class="ds-barra">
                <input id="${idEntrada}" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(placeholder)}">
                <button type="button" id="dsBtnCamara" class="ds-btn-camara" aria-label="Escanear con la cámara">${icono("camara")}</button>
            </div>
            <div id="dsCamara" class="ds-camara" hidden><video id="dsVideo" playsinline muted></video><button type="button" id="dsCerrarCamara" aria-label="Cerrar cámara">Cerrar cámara</button></div>`;
    }

    function enlazarCamara(alCodigo) {
        el("dsBtnCamara").addEventListener("click", () => alternarCamara(alCodigo));
        el("dsCerrarCamara").addEventListener("click", detenerCamara);
    }

    async function pintarMostrador() {
        actual = null;
        el("dsPantalla").innerHTML = `<header class="ds-cab ds-cab-mostrador"><div><h2 id="dsTituloMostrador"></h2><p id="dsSubMostrador"></p></div>
                <button type="button" id="dsSalirSuma" class="ds-secundario" hidden>Salir</button></header>
            ${cajaEscaner("Escanea o escribe el nombre", "dsEntrada")}
            <div id="dsSugerencias" class="ds-sugerencias" hidden></div>
            <div id="dsEscena" class="ds-escena"></div>
            <div id="dsCuenta"></div>
            <section id="dsPropios"></section>
            <button type="button" id="dsMas" class="ds-mas-boton" aria-label="Sumar productos">+<em hidden></em></button>`;
        el("dsMas").addEventListener("click", () => cambiarSuma(true));
        el("dsSalirSuma").addEventListener("click", () => cambiarSuma(false));

        const entrada = el("dsEntrada");
        enlazarCamara(codigo => { entrada.value = ""; if (lecturaNuevaDeCamara(codigo)) procesarMostrador(codigo); });
        entrada.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const t = entrada.value; entrada.value = ""; ocultarSugerencias(); procesarMostrador(t); } });
        entrada.addEventListener("input", () => sugerirMostrador(entrada.value));

        pintarEscena();
        pintarModoMostrador();
        if (!productos.length) { await cargarProductos(); pintarPropios(); }
    }

    // Tarjetas de lo que no trae codigo (queso, requeson, lo que preparan): se venden con un toque.
    function pintarPropios() {
        const zona = el("dsPropios");
        if (!zona) return;
        const lista = modo === "solo" ? productos.filter(sinCodigoDeFabrica).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es")).slice(0, 60) : [];
        zona.innerHTML = lista.length ? `<h3 class="ds-propios-titulo">Sin código de barras<small>${lista.length}</small></h3><div class="ds-propios">${lista.map((p, i) => `<button type="button" data-id="${esc(p.id)}" style="--i:${Math.min(i, 11)}"><span class="ds-mini">${fotoHtml(fotoConocida(p), p.nombre)}</span>${porKilo(p) ? "<em>kg</em>" : ""}<b>${esc(p.nombre)}</b><small>${dinero(precioDe(p))}</small></button>`).join("")}</div>` : "";
        completarFotos(zona, lista);
        zona.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => String(p.id) === b.dataset.id);
            if (!producto) return;
            elegirMostrador(producto);
            if (!sumando) el("dsPantalla").scrollTo({ top: 0, behavior: "smooth" });
        }));
    }

    // Lo que va por kilo: cuanto pesa, o cuanto dinero quiere el cliente.
    function pedirKilos(p) {
        detenerCamara();
        el("dsPantalla").querySelector(".ds-kilos")?.remove();
        const precio = precioDe(p);
        let porPesos = false;
        const capa = document.createElement("div");
        capa.className = "ds-final ds-kilos";
        capa.innerHTML = `<span class="ds-k-foto">${fotoHtml(fotoConocida(p), p.nombre)}</span>
            <h3>${esc(p.nombre)}</h3><p class="ds-chip">${dinero(precio)} el kilo</p>
            <div class="ds-segmentos"><button type="button" data-modo="kilos" class="activo">Kilos</button><button type="button" data-modo="pesos">Pesos</button></div>
            <label class="ds-k-campo"><i>$</i><input type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="Cantidad"><em>kg</em></label>
            <div class="ds-atajos"></div>
            <div class="ds-k-total"><span></span><strong class="ds-resultado"></strong></div>
            <button type="button" class="ds-primario" data-listo>Sumar a la cuenta</button>
            <button type="button" class="ds-secundario" data-no>Cancelar</button>`;
        el("dsPantalla").appendChild(capa);

        const campo = capa.querySelector("input");
        const calcular = () => {
            const v = Number(campo.value) || 0;
            const importe = porPesos ? Math.round(v * 100) / 100 : Math.round(v * precio * 100) / 100;
            const kg = porPesos ? (precio > 0 ? v / precio : 0) : v;
            return { kg, importe };
        };
        const refrescar = () => {
            const { kg, importe } = calcular();
            capa.querySelector(".ds-resultado").textContent = porPesos ? kilos(kg) : dinero(importe);
            capa.querySelector(".ds-k-total span").textContent = porPesos ? "Hay que pesar" : "Importe";
            capa.querySelector(".ds-k-campo").classList.toggle("pesos", porPesos);
        };
        const atajos = () => {
            const opciones = porPesos ? [["$20", 20], ["$50", 50], ["$100", 100]] : [["1/4", 0.25], ["1/2", 0.5], ["3/4", 0.75], ["1 kg", 1]];
            const zona = capa.querySelector(".ds-atajos");
            zona.innerHTML = opciones.map(([t, v]) => `<button type="button" data-v="${v}">${t}</button>`).join("");
            zona.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { campo.value = b.dataset.v; refrescar(); }));
        };
        const listo = () => {
            const { kg, importe } = calcular();
            if (!(kg > 0 && importe > 0)) { campo.focus(); return; }
            sumando = true;
            cuenta.unshift({ id: p.id, nombre: p.nombre, precio, cant: 1, kg, importe });
            noEncontrado = "";
            capa.remove();
            pintarModoMostrador();
            aviso(`${p.nombre} · ${dinero(importe)}`);
        };

        capa.querySelectorAll("[data-modo]").forEach(b => b.addEventListener("click", () => {
            porPesos = b.dataset.modo === "pesos";
            capa.querySelectorAll("[data-modo]").forEach(x => x.classList.toggle("activo", x === b));
            campo.value = "";
            atajos();
            refrescar();
            campo.focus();
        }));
        campo.addEventListener("input", () => { campo.value = campo.value.replace(",", ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"); refrescar(); });
        campo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); listo(); } });
        capa.querySelector("[data-listo]").addEventListener("click", listo);
        capa.querySelector("[data-no]").addEventListener("click", () => capa.remove());
        atajos();
        refrescar();
        campo.focus();
    }

    function cambiarSuma(prender) {
        sumando = prender;
        noEncontrado = "";
        // Lo que ya se estaba viendo entra a la cuenta nueva
        const pendiente = prender && !cuenta.length && actual && !actual.desconocido ? actual : null;
        if (pendiente && !porKilo(pendiente)) agregarACuenta(pendiente);
        pintarModoMostrador();
        if (pendiente && porKilo(pendiente)) pedirKilos(pendiente);
    }

    function pintarModoMostrador() {
        if (!el("dsCuenta")) return;
        el("dsTituloMostrador").textContent = sumando ? "Sumando la cuenta" : "Mostrador de precios";
        el("dsSubMostrador").textContent = sumando ? "Escanea todo lo que lleva." : "Escanea un producto para ver su precio.";
        el("dsSalirSuma").hidden = !sumando;
        el("dsEscena").hidden = sumando;
        el("dsMas").hidden = sumando;
        const piezas = cuenta.reduce((s, x) => s + x.cant, 0);
        const insignia = el("dsMas").querySelector("em");
        insignia.textContent = piezas;
        insignia.hidden = !piezas;
        el("dsPantalla").classList.toggle("ds-con-total", sumando && cuenta.length > 0);
        pintarCuenta();
        pintarPropios();
    }

    const importeDe = x => x.importe ?? x.precio * x.cant;
    const totalCuenta = () => cuenta.reduce((s, x) => s + Math.round(importeDe(x) * 100), 0) / 100;

    function agregarACuenta(p) {
        const ya = cuenta.find(x => x.id === p.id && !x.kg);
        if (ya) { ya.cant += 1; cuenta = [ya, ...cuenta.filter(x => x !== ya)]; }
        else cuenta.unshift({ id: p.id, nombre: p.nombre, precio: precioDe(p), cant: 1 });
        noEncontrado = "";
        pintarModoMostrador();
    }

    const gruposAbiertos = new Set(); // productos cuyas etiquetas estan desplegadas

    function renglonSimple(x, i) {
        return `<div class="ds-renglon">
                    <span class="ds-mini">${fotoHtml(fotoConocida(productos.find(p => p.id === x.id) || {}), x.nombre)}</span>
                    <div class="ds-fila-info"><b>${esc(x.nombre)}</b><small>${x.kg ? `${kilos(x.kg)} × ${dinero(x.precio)}` : x.etiqueta ? "Etiqueta de báscula" : `${dinero(x.precio)} c/u`}</small></div>
                    <div class="ds-cantidad">${x.kg || x.etiqueta ? `<button type="button" data-menos="${i}" aria-label="Quitar">✕</button>` : `<button type="button" data-menos="${i}" aria-label="Quitar uno">−</button><strong>${x.cant}</strong><button type="button" data-sumar="${i}" aria-label="Poner uno más">+</button>`}</div>
                    <strong class="ds-importe">${dinero(importeDe(x))}</strong></div>`;
    }

    function renglonesCuenta() {
        const hechos = new Set();
        let html = "";

        cuenta.forEach((x, i) => {
            if (hechos.has(i)) return;
            const mismos = x.etiqueta ? cuenta.map((y, j) => (y.etiqueta && y.id === x.id ? j : -1)).filter(j => j >= 0) : [i];
            mismos.forEach(j => hechos.add(j));

            if (mismos.length < 2) { html += renglonSimple(x, i); return; }

            const total = mismos.reduce((s, j) => s + Math.round(importeDe(cuenta[j]) * 100), 0) / 100;
            const kg = mismos.reduce((s, j) => s + (cuenta[j].kg || 0), 0);
            const abierto = gruposAbiertos.has(String(x.id));
            html += `<div class="ds-grupo${abierto ? " abierto" : ""}"><div class="ds-renglon ds-grupo-cab" data-grupo="${esc(x.id)}" role="button" tabindex="0">
                    <span class="ds-mini">${fotoHtml(fotoConocida(productos.find(p => p.id === x.id) || {}), x.nombre)}</span>
                    <div class="ds-fila-info"><b>${esc(x.nombre)}</b><small>${mismos.length} etiquetas${kg ? ` · ${kilos(kg)}` : ""} · toca para ver</small></div>
                    <div class="ds-cantidad"><button type="button" data-menos="${mismos[0]}" aria-label="Quitar la última etiqueta">−</button></div>
                    <strong class="ds-importe">${dinero(total)}</strong></div>
                ${abierto ? `<div class="ds-grupo-det">${mismos.map(j => `<div class="ds-sub"><span>${cuenta[j].kg ? kilos(cuenta[j].kg) : "Etiqueta"}</span><b>${dinero(importeDe(cuenta[j]))}</b><button type="button" data-menos="${j}" aria-label="Quitar esta">✕</button></div>`).join("")}</div>` : ""}</div>`;
        });

        return html;
    }

    function pintarCuenta() {
        const zona = el("dsCuenta");
        if (!sumando) { zona.innerHTML = ""; return; }

        const piezas = cuenta.reduce((s, x) => s + x.cant, 0);
        zona.innerHTML = `${noEncontrado ? `<div class="ds-no-esta"><span>No tengo registrado <b>${esc(noEncontrado)}</b></span><button type="button" id="dsAgregarNuevo" class="ds-secundario">Agregarlo</button></div>` : ""}
            ${cuenta.length ? renglonesCuenta() : `<p class="ds-sin">Aquí se van sumando los productos.</p>`}
            ${cuenta.length ? `<div class="ds-total"><div><span>${piezas} ${piezas === 1 ? "pieza" : "piezas"}</span><strong>${dinero(totalCuenta())}</strong></div><button type="button" id="dsTerminar" class="ds-primario">Terminar</button></div>` : ""}`;

        // Varias etiquetas del mismo producto van juntas en un solo renglon; al tocarlo se ven una por una.
        zona.querySelectorAll("[data-grupo]").forEach(cab => cab.addEventListener("click", evento => {
            if (evento.target.closest("button")) return;
            const id = cab.dataset.grupo;
            if (gruposAbiertos.has(id)) gruposAbiertos.delete(id); else gruposAbiertos.add(id);
            pintarCuenta();
        }));

        zona.querySelectorAll("[data-menos]").forEach(b => b.addEventListener("click", () => {
            const i = Number(b.dataset.menos);
            cuenta[i].cant -= 1;
            if (cuenta[i].cant <= 0) cuenta.splice(i, 1);
            pintarModoMostrador();
        }));
        zona.querySelectorAll("[data-sumar]").forEach(b => b.addEventListener("click", () => { cuenta[Number(b.dataset.sumar)].cant += 1; pintarModoMostrador(); }));
        el("dsAgregarNuevo")?.addEventListener("click", () => { const codigo = noEncontrado; noEncontrado = ""; ir("mercancia"); alEscanear(codigo); });
        el("dsTerminar")?.addEventListener("click", mostrarTotal);
    }

    function mostrarTotal() {
        detenerCamara();
        const piezas = cuenta.reduce((s, x) => s + x.cant, 0);
        const capa = document.createElement("div");
        capa.className = "ds-final";
        capa.innerHTML = `<i class="ds-final-palomita"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></i>
            <span>Total a pagar</span><strong>${dinero(totalCuenta())}</strong><p>${piezas} ${piezas === 1 ? "pieza" : "piezas"}</p>
            <div class="ds-feria">
                <label><span>¿Cuánto te dio?</span><div><i>$</i><input type="text" inputmode="decimal" autocomplete="off" placeholder="0"></div></label>
                <div class="ds-billetes">${[["Exacto", totalCuenta()], ...[20, 50, 100, 200, 500, 1000].filter(b => b > totalCuenta()).slice(0, 4).map(b => [`$${b}`, b])].map(([t, v]) => `<button type="button" data-billete="${Math.round(v * 100) / 100}">${t}</button>`).join("")}</div>
                <div class="ds-cambio" hidden><span></span><strong></strong></div>
            </div>
            <ul>${cuenta.map(x => `<li><span>${x.kg ? kilos(x.kg) : `${x.cant} ×`} ${esc(x.nombre)}</span><b>${dinero(importeDe(x))}</b></li>`).join("")}</ul>
            <button type="button" class="ds-primario" data-nueva>Nueva cuenta</button>
            <button type="button" class="ds-secundario" data-seguir>Seguir agregando</button>
            <small>Solo suma: no registra la venta ni descuenta existencias.</small>`;
        el("dsPantalla").appendChild(capa);
        // Feria: lo que dio el cliente menos el total (en centavos, para que no salgan decimales raros)
        const campo = capa.querySelector(".ds-feria input"), cambio = capa.querySelector(".ds-cambio");
        const calcularFeria = () => {
            const dio = Number(campo.value) || 0;
            const diferencia = (Math.round(dio * 100) - Math.round(totalCuenta() * 100)) / 100;
            cambio.hidden = !campo.value;
            cambio.classList.toggle("falta", diferencia < 0);
            cambio.querySelector("span").textContent = diferencia < 0 ? "Faltan" : "Feria";
            cambio.querySelector("strong").textContent = dinero(Math.abs(diferencia));
        };
        campo.addEventListener("input", () => { campo.value = campo.value.replace(",", ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"); calcularFeria(); });
        campo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); campo.blur(); } });
        capa.querySelectorAll("[data-billete]").forEach(b => b.addEventListener("click", () => { campo.value = b.dataset.billete; campo.blur(); calcularFeria(); }));
        capa.querySelector("[data-seguir]").addEventListener("click", () => capa.remove());
        capa.querySelector("[data-nueva]").addEventListener("click", () => { cuenta = []; capa.remove(); pintarModoMostrador(); });
    }

    // Lo escaneado o escogido: se suma a la cuenta, o solo se muestra su precio.
    function elegirMostrador(p) {
        pitar(true);
        if (sumando && porKilo(p)) { pedirKilos(p); return; }
        if (sumando) { agregarACuenta(p); aviso(`${p.nombre} · ${dinero(precioDe(p))}`); } else mostrarProducto(p);
    }

    function noLoTengo(texto) {
        pitar(false);
        if (sumando) { noEncontrado = texto; pintarModoMostrador(); return; }
        actual = { desconocido: texto };
        pintarEscena();
    }

    // La camara lee el mismo codigo muchas veces seguidas mientras siga a la vista (aunque se mueva poquito): solo cuenta la primera.
    // Se vuelve a aceptar cuando el codigo dejo de verse un momento (se retiro la etiqueta o llego otra).
    let ultimaLecturaCamara = { codigo: "", visto: 0 };

    function lecturaNuevaDeCamara(codigo) {
        const t = String(codigo || "").trim();
        const ahora = Date.now();
        const repetida = t === ultimaLecturaCamara.codigo && ahora - ultimaLecturaCamara.visto < 1500;
        ultimaLecturaCamara = { codigo: t, visto: ahora };
        return !repetida;
    }

    // Etiqueta de la bascula (13 digitos que empiezan con 2): foto y monto directo a la cuenta.
    async function procesarEtiqueta(lec) {
        const conocida = window.etiquetaBascula.buscar(lec);
        let producto = conocida ? productos.find(x => Number(x.id) === conocida.productoId) : null;
        let formato = conocida && producto ? conocida.formato : "";

        if (!producto) {
            detenerCamara();
            const r = await window.etiquetaBascula.preguntar({ lec, productos, precioDe, pedir: llamar });
            if (!r) return;
            producto = r.producto;
            formato = r.formato;
        }

        const c = window.etiquetaBascula.calcular(formato, lec.valor, precioDe(producto));
        if (!(c.importe > 0)) { noLoTengo(lec.codigo); return; }

        pitar(true);
        sumando = true;
        noEncontrado = "";
        cuenta.unshift({ id: producto.id, nombre: producto.nombre, precio: precioDe(producto), cant: 1, kg: c.kg || 0, importe: c.importe, etiqueta: true });
        pintarModoMostrador();
        aviso(`${producto.nombre} · ${dinero(c.importe)}`);
    }

    function procesarMostrador(texto) {
        const t = String(texto || "").trim();
        if (!t) return;

        const p = porCodigo.get(codigoNorm(t));
        if (p) { elegirMostrador(p); return; }

        const etiqueta = window.etiquetaBascula && window.etiquetaBascula.leer(t);
        if (etiqueta) { procesarEtiqueta(etiqueta); return; }

        if (/^\d{6,}$/.test(t)) { noLoTengo(t); return; }

        const r = buscarPorNombre(t);
        if (r.length) elegirMostrador(r[0]); else noLoTengo(t);
    }

    function buscarPorNombre(texto) {
        const tokens = plano(texto).split(/\s+/).filter(Boolean);
        if (!tokens.length) return [];
        return productos.filter(p => { const base = plano(`${p.nombre} ${p.marca || ""}`); return tokens.every(t => base.includes(t)); }).slice(0, 6);
    }

    function sugerirMostrador(texto) {
        const caja = el("dsSugerencias");
        const t = String(texto || "").trim();
        if (!caja) return;
        if (t.length < 2 || /^\d+$/.test(t)) { caja.hidden = true; return; }

        const r = buscarPorNombre(t);
        if (!r.length) { caja.hidden = true; return; }

        caja.innerHTML = r.map(p => `<button type="button" data-id="${esc(p.id)}"><span>${esc(p.nombre)}</span><strong>${dinero(precioDe(p))}</strong></button>`).join("");
        caja.hidden = false;
        caja.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => String(p.id) === b.dataset.id);
            el("dsEntrada").value = "";
            caja.hidden = true;
            if (producto) elegirMostrador(producto);
        }));
    }

    function ocultarSugerencias() { const c = el("dsSugerencias"); if (c) c.hidden = true; }

    async function mostrarProducto(p) {
        actual = p;
        pintarEscena();

        if (!fotoConocida(p) && await fotoDeProducto(p) && actual === p) pintarEscena();
    }

    function pintarEscena() {
        const e = el("dsEscena");
        if (!e) return;

        if (!actual) {
            e.innerHTML = `<div class="ds-vacio"><div class="ds-barras" aria-hidden="true"><svg viewBox="0 0 120 60"><g>${[[4, 3], [10, 1.5], [14, 5], [22, 2], [27, 1.5], [32, 4], [40, 1.5], [45, 3], [52, 1.5], [57, 5], [65, 2], [70, 1.5], [75, 4], [83, 2], [88, 1.5], [93, 5], [101, 2], [106, 3], [112, 1.5]].map(([x, w]) => `<rect x="${x}" y="4" width="${w}" height="52" rx=".6"/>`).join("")}</g><rect class="ds-laser" x="0" y="28" width="120" height="2.4" rx="1.2"/></svg></div><h3>Pasa el producto por la cámara</h3><p>Verás su foto y su precio aquí.</p></div>`;
            return;
        }

        if (actual.desconocido) {
            e.innerHTML = `<div class="ds-vacio ds-desconocido"><h3>No lo tengo registrado</h3><p>El código <b>${esc(actual.desconocido)}</b> no está en tu inventario.</p><button type="button" id="dsAgregar" class="ds-primario">Agregarlo ahora</button></div>`;
            el("dsAgregar").addEventListener("click", () => { const codigo = actual.desconocido; ir("mercancia"); alEscanear(codigo); });
            return;
        }

        const p = actual;
        const porKg = porKilo(p);
        e.innerHTML = `<div class="ds-producto"><div class="ds-foto">${fotoHtml(fotoConocida(p), p.nombre)}</div>
            <div class="ds-nombre">${esc(p.nombre)}</div>
            ${p.marca ? `<div class="ds-marca">${esc(p.marca)}</div>` : ""}
            <div class="ds-precio">${dinero(precioDe(p))}${porKg ? "<small> / kg</small>" : ""}</div></div>`;
    }

    // ---------------------------------------------------------------------
    // Mi mercancia
    // ---------------------------------------------------------------------
    // En "solo lo necesario" Mercancia tiene tres pantallas: los lugares, un lugar (escanear) y todos los productos.
    // El vendedor de Market no usa lugares: conserva la pantalla de siempre (seccion "").
    let seccion = "";
    let codigoPendiente = "";

    // Apagado: en La Rinconada no les sirvio (todo quedaba repartido). Los lugares guardados no se borran.
    const USAR_LUGARES = false;
    const conLugares = () => USAR_LUGARES && modo === "solo" && Boolean(window.nexoLugares);

    function abrirSeccion(nueva) {
        detenerCamara();
        seccion = nueva;
        if (nueva !== "todos") filtroAcabando = false;
        pintarMercancia();
        el("dsPantalla").scrollTop = 0;
        window.scrollTo(0, 0);
    }

    // Al leer un codigo se apaga la camara (para que no lea otra cosa mientras se llena) y al guardar vuelve a prenderse.
    let desdeCamara = false;
    let recienLeido = { codigo: "", hasta: 0 };

    function leerEnMercancia(codigo) {
        if (ficha) return;
        // El producto recien guardado suele seguir frente a la camara: no se vuelve a abrir hasta que se retire
        if (codigo === recienLeido.codigo && Date.now() < recienLeido.hasta) { recienLeido.hasta = Date.now() + 4000; return; }
        recienLeido = { codigo, hasta: Date.now() + 4000 };
        const entrada = el("dsEntrada");
        if (entrada) entrada.value = "";
        detenerCamara();
        desdeCamara = true;
        alEscanear(codigo);
    }

    // Cierra el formulario; si venia de la camara, regresa a escanear.
    function seguirEscaneando() {
        const seguir = desdeCamara;
        desdeCamara = false;
        if (!seguir || !el("dsCamara") || camara) return;
        recienLeido.hasta = Date.now() + 4000;
        el("dsPantalla").scrollTop = 0;
        alternarCamara(leerEnMercancia);
    }

    const textoGuardar = () => {
        const existe = ficha && ficha.tipo === "existe";
        if (desdeCamara) return existe ? "Guardar y seguir escaneando" : "Agregar y seguir escaneando";
        return existe ? "Guardar cambios" : "Agregar a mi mercancía";
    };

    async function pintarMercancia() {
        ficha = null;
        desdeCamara = false;
        if (!conLugares()) seccion = "";
        else if (seccion === "lugar" && !window.nexoLugares.actual()) seccion = "lugares";
        else if (!seccion) seccion = "lugares";

        if (seccion === "lugares") { await pintarLugares(); return; }

        const enLugar = seccion === "lugar";
        const regresar = seccion ? `<button type="button" class="dlu-volver" id="dsVolver">‹ Lugares</button>` : "";
        const titulo = enLugar ? window.nexoLugares.actual().nombre : seccion === "todos" ? "Todos mis productos" : "Mi mercancía";
        const texto = enLugar ? "Escanea lo que hay aquí. Si Nexo ya lo conoce, solo pones el precio." : seccion === "todos" ? "Toca un producto para corregirlo." : "Escanea cada producto. Si Nexo ya lo conoce, solo pones el precio.";
        const escaner = seccion === "todos" ? "" : `${cajaEscaner("Escanea o escribe el nombre", "dsEntrada")}
            <div id="dsSugerencias" class="ds-sugerencias" hidden></div>
            ${modo === "solo" ? `<div class="ds-sin-codigo">
                <button type="button" id="dsNuevoPropio" class="ds-accion ds-accion-nuevo"><i><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></i><b>Producto sin código</b><small>Queso, a granel, lo que preparan</small></button>
                <button type="button" id="dsEtiquetas" class="ds-accion"><i><svg viewBox="0 0 24 24"><path d="M4 6v12M7.5 6v12M11 6v12M13.5 6v12M17 6v12M20 6v12"/></svg></i><b>Imprimir códigos</b><small>Para la báscula</small></button></div>` : ""}`;

        el("dsPantalla").innerHTML = `<header class="ds-cab">${regresar}<h2>${esc(titulo)}</h2><p>${texto}</p><div class="ds-numeros ds-claro" id="dsContadores"></div>${enLugar ? `<div id="dsLugarOpciones"></div>` : ""}</header>
            ${escaner}
            <section id="dsFicha"></section>
            <section class="ds-lista">
                <div class="ds-lista-cab"><h3>${enLugar ? "Aquí llevas" : "Lo que ya tienes"} <small id="dsTotal"></small></h3>
                    ${enLugar ? "" : `<input id="dsBuscar" type="search" autocomplete="off" placeholder="Buscar en mis productos" aria-label="Buscar en mis productos">
                    ${sinConteo() ? "" : `<div class="ds-filtros"><button type="button" data-f="todo">Todo</button><button type="button" data-f="acabando">Se está acabando</button></div>`}`}</div>
                <div id="dsGrupos"></div>
                <div id="dsFilas" class="ds-filas"></div>
            </section>
            ${enLugar ? `<button type="button" class="dlu-termine" id="dsTermine">Terminé este lugar</button>` : ""}`;

        const entrada = el("dsEntrada");
        if (entrada) {
            enlazarCamara(leerEnMercancia);
            entrada.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const t = entrada.value; entrada.value = ""; alEscanear(t); } });
        }
        if (enLugar) window.nexoLugares.pintarOpciones(el("dsLugarOpciones"), { renombrado: () => abrirSeccion("lugar"), borrado: () => abrirSeccion("lugares") });
        el("dsVolver")?.addEventListener("click", () => abrirSeccion("lugares"));
        el("dsTermine")?.addEventListener("click", () => {
            const n = window.nexoLugares.productos().length;
            aviso(`${window.nexoLugares.actual().nombre}: ${n} ${n === 1 ? "producto" : "productos"}`);
            abrirSeccion("lugares");
        });
        el("dsBuscar")?.addEventListener("input", pintarLista);
        el("dsNuevoPropio")?.addEventListener("click", () => { detenerCamara(); mostrarError(""); ficha = { tipo: "propio", unidad: "kilo", codigo: "", nombre: "", marca: "", catalogoMaestroId: null, foto: "" }; pintarFicha(); });
        el("dsEtiquetas")?.addEventListener("click", mostrarEtiquetas);
        document.querySelectorAll(".ds-filtros button").forEach(b => b.addEventListener("click", () => { filtroAcabando = b.dataset.f === "acabando"; pintarFiltros(); pintarLista(); }));

        pintarFiltros();
        pintarContadores();
        pintarFicha();
        pintarLista();
        if (seccion === "todos") window.nexoLugares.preparar((ruta, opciones) => llamar(ruta, opciones));
        await cargarProductos();
        pintarContadores();
        pintarLista();

        // El codigo que venia del Mostrador ("Agregarlo ahora") se atiende ya con el lugar elegido
        if (enLugar && codigoPendiente) { const codigo = codigoPendiente; codigoPendiente = ""; alEscanear(codigo); }
    }

    async function pintarLugares() {
        el("dsPantalla").innerHTML = `<header class="ds-cab"><h2>Mi mercancía</h2><p>Elige el mueble donde vas a trabajar.</p><div class="ds-numeros ds-claro" id="dsContadores"></div></header>
            <section id="dsLugar"></section>
            <button type="button" class="dlu-todos" id="dsTodos"><b>Todos mis productos</b><small>Buscar o corregir cualquiera</small></button>`;
        el("dsTodos").addEventListener("click", () => abrirSeccion("todos"));
        window.nexoLugares.montar(el("dsLugar"), (ruta, opciones) => llamar(ruta, opciones), () => abrirSeccion("lugar"));
        pintarContadores();
        await cargarProductos();
        pintarContadores();
    }

    // Todo lo que ya tienen, ordenado solo: por grupo (abarrotes, bebidas, botanas...) y dentro, por marca.
    let grupoSel = "";
    let marcaSel = "";
    const conGrupos = () => modo === "solo" && Boolean(window.gruposTienda);
    const marcaDe = p => String(p.marca || "").trim();

    function filtrarPorGrupo(base) {
        if (!conGrupos()) return base;
        if (grupoSel) base = base.filter(p => window.gruposTienda.grupoDe(p) === grupoSel);
        if (marcaSel) base = base.filter(p => marcaDe(p).toLowerCase() === marcaSel);
        return base;
    }

    function pintarGrupos() {
        const zona = el("dsGrupos");
        if (!zona) return;
        if (!conGrupos() || !productos.length) { zona.innerHTML = ""; return; }

        const cuantos = new Map();
        productos.forEach(p => { const g = window.gruposTienda.grupoDe(p); cuantos.set(g, (cuantos.get(g) || 0) + 1); });
        if (grupoSel && !cuantos.has(grupoSel)) grupoSel = "";

        const marcas = new Map();
        productos.filter(p => marcaDe(p) && (!grupoSel || window.gruposTienda.grupoDe(p) === grupoSel)).forEach(p => {
            const llave = marcaDe(p).toLowerCase();
            const m = marcas.get(llave) || { nombre: marcaDe(p), n: 0 };
            m.n++;
            marcas.set(llave, m);
        });
        if (marcaSel && !marcas.has(marcaSel)) marcaSel = "";
        const porCuantos = [...marcas.entries()].sort((a, b) => b[1].n - a[1].n || a[1].nombre.localeCompare(b[1].nombre, "es"));

        const chip = (tipo, valor, texto, n, activo) => `<button type="button" data-${tipo}="${esc(valor)}" class="${activo ? "activo" : ""}">${esc(texto)}${n ? ` <small>${n}</small>` : ""}</button>`;
        const corridas = [...zona.querySelectorAll(".ds-chips")].map(c => c.scrollLeft);
        zona.innerHTML = `<div class="ds-chips ds-chips-grupo">${chip("grupo", "", "Todo", 0, !grupoSel)}${window.gruposTienda.GRUPOS.filter(([k]) => cuantos.has(k)).map(([k, nombre]) => chip("grupo", k, nombre, cuantos.get(k), grupoSel === k)).join("")}</div>
            ${porCuantos.length > 1 ? `<div class="ds-chips ds-chips-marca">${porCuantos.map(([k, m]) => chip("marca", k, m.nombre, m.n, marcaSel === k)).join("")}</div>` : ""}`;
        zona.querySelectorAll(".ds-chips").forEach((c, i) => { c.scrollLeft = corridas[i] || 0; });

        zona.querySelectorAll("[data-grupo]").forEach(b => b.addEventListener("click", () => { grupoSel = b.dataset.grupo; marcaSel = ""; pintarLista(); }));
        zona.querySelectorAll("[data-marca]").forEach(b => b.addEventListener("click", () => { marcaSel = marcaSel === b.dataset.marca ? "" : b.dataset.marca; pintarLista(); }));
    }

    // En la ficha: el grupo que Nexo escogio, y se puede cambiar
    function campoGrupo() {
        if (!conGrupos()) return "";
        const puesto = window.gruposTienda.claveDeCategoria(ficha.producto?.categoria);
        const solo = window.gruposTienda.nombreDe(window.gruposTienda.adivinar({ nombre: ficha.nombre, marca: ficha.marca }));
        return `<label><span>Grupo</span><select id="dsGrupo"><option value="">${ficha.nombre ? `Automático (${esc(solo)})` : "Automático"}</option>${window.gruposTienda.GRUPOS.map(([k, nombre]) => `<option value="${k}" ${k === puesto ? "selected" : ""}>${esc(nombre)}</option>`).join("")}</select></label>`;
    }

    function pintarFiltros() {
        const cual = filtroAcabando ? "acabando" : "todo";
        document.querySelectorAll(".ds-filtros button").forEach(b => b.classList.toggle("activo", b.dataset.f === cual));
    }

    function pintarContadores() {
        const c = el("dsContadores");
        if (!c) return;
        const aqui = seccion === "lugar" ? window.nexoLugares.productos().length : null;
        c.innerHTML = aqui === null
            ? `<span>${productos.length} ${productos.length === 1 ? "producto" : "productos"}</span><span>${leerHoy()} ${leerHoy() === 1 ? "metido" : "metidos"} hoy</span>`
            : `<span>${aqui} ${aqui === 1 ? "producto" : "productos"} aquí</span>`;
    }

    function pintarFicha() {
        const zona = el("dsFicha");
        if (!zona) return;

        if (!ficha) {
            zona.innerHTML = productos.length || seccion === "lugar" ? "" : `<div class="ds-vacio ds-inicial"><h3>Empecemos con tu primer producto</h3><p>Toma cualquier producto de tu tienda y pásalo por la cámara. Nexo busca su nombre y su foto; tú solo le pones el precio.</p></div>`;
            return;
        }

        const titulos = { existe: "Ya lo tienes", catalogo: "Nexo lo reconoce", nuevo: "Producto nuevo", propio: "Producto sin código" };
        const esPropio = ficha.tipo === "propio";
        const kg = esPropio ? ficha.unidad === "kilo" : porKilo(ficha.producto);
        const p = ficha.producto;
        const precio = p ? precioDe(p) : "";
        const stock = p ? Number(p.stock || 0) : "";

        zona.innerHTML = `<div class="ds-ficha ds-ficha-${ficha.tipo}">
            <div class="ds-ficha-top"><div class="ds-mini ds-mini-grande">${fotoHtml(ficha.foto, ficha.nombre)}</div>
                <div><span class="ds-etiqueta ds-etiqueta-${ficha.tipo}">${titulos[ficha.tipo]}</span>
                <small class="ds-codigo">${esc([ficha.marca, ficha.codigo].filter(Boolean).join(" · ") || "Sin código: Nexo le pondrá uno")}</small></div></div>
            <div class="ds-foto-fila">
                <button type="button" id="dsFotoBoton" class="ds-secundario ds-foto-boton">${icono("camara")}<span id="dsFotoTexto">${ficha.fotoNueva ? "Cambiar foto" : (ficha.foto ? "Poner mi propia foto" : "Tomar o elegir foto")}</span></button>
                <input type="file" id="dsFotoArchivo" accept="image/*" hidden>
            </div>
            ${p ? `<div id="dsEnLugares" class="dlu-en"></div>` : ""}
            <label><span>Nombre</span><input id="dsNombre" value="${esc(ficha.nombre)}" placeholder="¿Cómo se llama?" autocomplete="off"></label>
            ${esPropio ? `<div class="ds-segmentos"><button type="button" data-unidad="kilo" class="${kg ? "activo" : ""}">Por kilo</button><button type="button" data-unidad="pieza" class="${kg ? "" : "activo"}">Por pieza</button></div>` : ""}
            <div class="ds-campos">
                <label><span id="dsPrecioTitulo">${kg ? "Precio por kilo" : "Precio de venta"}</span><div class="ds-caja"><i>$</i><input id="dsPrecio" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${precio === "" ? "" : esc(precio)}"></div></label>
                <label id="dsStockCampo" ${kg || sinConteo() ? "hidden" : ""}><span>Cuántas tienes (opcional)</span><div class="ds-caja"><input id="dsStock" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="${stock === "" ? "" : esc(stock)}"></div></label>
            </div>
            ${campoGrupo()}
            ${esPropio ? `<label><span>Proveedor (si quieres)</span><input id="dsProveedor" autocomplete="off" placeholder="¿Quién te lo trae?"></label>` : ""}
            <p class="ds-error" id="dsError" role="alert" hidden></p>
            <div class="ds-acciones"><button type="button" class="ds-primario" id="dsGuardar">${textoGuardar()}</button><button type="button" class="ds-secundario" id="dsCancelar">Cancelar</button></div>
        </div>`;

        if (p && conLugares() && el("dsEnLugares")) window.nexoLugares.pintarEnFicha(el("dsEnLugares"), p.id);
        el("dsGuardar").addEventListener("click", guardar);
        el("dsCancelar").addEventListener("click", cancelar);
        zona.querySelectorAll("[data-unidad]").forEach(b => b.addEventListener("click", () => {
            ficha.unidad = b.dataset.unidad;
            zona.querySelectorAll("[data-unidad]").forEach(x => x.classList.toggle("activo", x === b));
            el("dsPrecioTitulo").textContent = ficha.unidad === "kilo" ? "Precio por kilo" : "Precio de venta";
            el("dsStockCampo").hidden = ficha.unidad === "kilo" || sinConteo();
        }));
        el("dsFotoBoton").addEventListener("click", () => el("dsFotoArchivo").click());
        el("dsFotoArchivo").addEventListener("change", async evento => {
            const archivo = evento.target.files && evento.target.files[0];
            if (!archivo || !ficha) return;

            try {
                if (typeof redimensionarImagenCanvasDueno !== "function") throw new Error("Este celular no puede preparar la foto.");
                ficha.fotoNueva = await redimensionarImagenCanvasDueno(archivo, 1024);
                const mini = document.querySelector(".ds-mini-grande");
                if (mini) mini.innerHTML = `<img src="${ficha.fotoNueva}" alt="Tu foto">`;
                const texto = el("dsFotoTexto");
                if (texto) texto.textContent = "Cambiar foto";
            } catch (error) { mostrarError(error.message || "No se pudo leer la foto."); }
        });
        el("dsPrecio").addEventListener("input", e => { e.target.value = e.target.value.replace(",", ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"); });
        el("dsStock").addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, ""); });
        ["dsNombre", "dsPrecio", "dsStock"].forEach(id => el(id).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); guardar(); } }));

        zona.scrollIntoView({ block: "nearest", behavior: "smooth" });
        setTimeout(() => { const campo = !ficha.nombre ? el("dsNombre") : el("dsPrecio"); if (campo) { campo.focus(); campo.select(); } }, 60);
    }

    function pintarLista() {
        const filas = el("dsFilas");
        if (!filas) return;

        const q = plano(el("dsBuscar")?.value || "");
        const enLugar = seccion === "lugar";
        let base = q ? productos.filter(p => plano(`${p.nombre} ${p.marca || ""} ${p.codigo || ""}`).includes(q)) : [...productos].sort((a, b) => Number(b.id) - Number(a.id));
        if (filtroAcabando) base = base.filter(seAcaba);
        if (!enLugar) { pintarGrupos(); base = filtrarPorGrupo(base); }
        const filtrado = Boolean(grupoSel || marcaSel);
        // En un lugar: solo lo de ahi, lo ultimo escaneado arriba
        if (enLugar) base = window.nexoLugares.productos().map(id => productos.find(p => Number(p.id) === id)).filter(Boolean);
        const lista = base.slice(0, enLugar || filtrado ? 300 : MAXIMO_FILAS);

        const total = el("dsTotal");
        if (total) total.textContent = enLugar ? `${base.length}` : q || filtroAcabando || filtrado ? `${base.length} encontrados` : `${productos.length}`;

        if (!lista.length) { filas.innerHTML = `<p class="ds-sin">${enLugar ? "Aquí irán apareciendo los productos que escanees." : filtroAcabando ? "No se está acabando nada." : q ? "No encontré ese producto." : "Aquí irán apareciendo los productos que metas."}</p>`; return; }

        filas.innerHTML = lista.map(p => {
            const stock = Number(p.stock || 0);
            const bajo = seAcaba(p);
            return `<button type="button" class="ds-fila" data-id="${esc(p.id)}"><span class="ds-mini">${fotoHtml(fotoConocida(p), p.nombre)}</span>
                <span class="ds-fila-info"><b>${esc(p.nombre)}</b><small>${esc(p.codigo || "sin código")}</small></span>
                <span class="ds-fila-precio">${dinero(precioDe(p))}<small class="${bajo ? "ds-bajo" : ""}">${porKilo(p) ? "por kilo" : sinConteo() || (enLugar && !stock) ? "" : `${stock} pzas`}</small></span></button>`;
        }).join("") + (base.length > lista.length ? `<p class="ds-sin">Mostrando ${lista.length} de ${base.length}. Usa el buscador para encontrar otro.</p>` : "");

        completarFotos(filas, lista);

        filas.querySelectorAll(".ds-fila").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => String(p.id) === b.dataset.id);
            if (producto) abrirTarjeta(producto);
        }));
    }

    // Tarjeta de informacion de un producto: solo se ve. Cambiarlo queda detras de los tres puntos, para no tocar nada sin querer.
    function abrirTarjeta(producto) {
        document.querySelector(".ds-hoja-fondo")?.remove();
        const stock = Number(producto.stock || 0);
        const kg = porKilo(producto);
        const enEsteLugar = seccion === "lugar" && window.nexoLugares.productos().includes(Number(producto.id));
        const lugares = window.nexoLugares?.donde(producto.id) || [];
        const fondo = document.createElement("div");
        fondo.className = "ds-hoja-fondo";
        fondo.innerHTML = `<div class="ds-hoja" role="dialog" aria-modal="true" aria-label="Información del producto">
            <div class="ds-hoja-top"><span class="ds-mini ds-mini-grande">${fotoHtml(fotoConocida(producto), producto.nombre)}</span>
                <div class="ds-hoja-titulo"><b>${esc(producto.nombre)}</b><small>${esc([producto.marca, producto.codigo].filter(Boolean).join(" · ") || "Sin código de barras")}</small></div>
                <button type="button" class="ds-puntos" aria-label="Más opciones" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg></button>
                <div class="ds-hoja-menu" role="menu" hidden>
                    <button type="button" role="menuitem" data-editar>Editar producto</button>
                    ${enEsteLugar ? `<button type="button" role="menuitem" data-quitar>Quitar de este lugar</button>` : ""}
                </div></div>
            <div class="ds-hoja-precio"><strong>${dinero(precioDe(producto))}</strong><span>${kg ? "por kilo" : "cada uno"}</span></div>
            <div class="ds-hoja-datos">
                ${sinConteo() ? "" : `<div><small>${kg ? "Se vende" : "Cuántas hay"}</small><b>${kg ? "Por kilo" : stock ? `${stock} ${stock === 1 ? "pieza" : "piezas"}` : "Sin cantidad anotada"}</b></div>`}
                ${!kg && stock && seAcaba(producto) ? `<div><small>Aviso</small><b class="ds-bajo">Se está acabando</b></div>` : ""}
            </div>
            ${lugares.length ? `<div class="ds-hoja-lugares"><small>Está en</small>${lugares.map(l => `<span>${esc(l.nombre)}</span>`).join("")}</div>` : ""}
            <button type="button" class="ds-secundario ds-hoja-cerrar" data-cerrar>Cerrar</button></div>`;
        document.body.appendChild(fondo);

        const cerrar = () => fondo.remove();
        const menu = fondo.querySelector(".ds-hoja-menu"), puntos = fondo.querySelector(".ds-puntos");
        fondo.addEventListener("click", e => {
            if (e.target === fondo || e.target.closest("[data-cerrar]")) { cerrar(); return; }
            if (!e.target.closest(".ds-hoja-menu, .ds-puntos")) menu.hidden = true;
        });
        puntos.addEventListener("click", () => { menu.hidden = !menu.hidden; puntos.setAttribute("aria-expanded", String(!menu.hidden)); });
        fondo.querySelector("[data-editar]").addEventListener("click", () => { cerrar(); abrirFichaExistente(producto); });
        const quitar = fondo.querySelector("[data-quitar]");
        quitar?.addEventListener("click", async () => {
            if (quitar.dataset.seguro !== "si") { quitar.dataset.seguro = "si"; quitar.textContent = "¿Quitar? Toca otra vez"; return; }
            try {
                await window.nexoLugares.quitar(window.nexoLugares.actual().id, producto.id);
                cerrar();
                pintarLista();
            } catch (error) { quitar.textContent = error.message || "No se pudo. Revisa tu internet."; }
        });
        if (!fotoConocida(producto)) fotoDeProducto(producto).then(url => { const mini = fondo.querySelector(".ds-mini-grande"); if (url && mini && fondo.isConnected) mini.innerHTML = fotoHtml(url, producto.nombre); });
    }

    function mostrarError(texto) { const c = el("dsError"); if (c) { c.textContent = texto || ""; c.hidden = !texto; } }

    // Hoja con los codigos de lo que no trae: se comparte como imagen para imprimirla o mandarla a quien imprima.
    async function mostrarEtiquetas() {
        detenerCamara();
        const capa = document.createElement("div");
        capa.className = "ds-final ds-etiquetas";
        capa.innerHTML = `<h3>Códigos para imprimir</h3><p>Armando la hoja…</p><button type="button" class="ds-secundario" data-no>Cerrar</button>`;
        el("dsPantalla").appendChild(capa);
        const cerrar = () => capa.querySelector("[data-no]").addEventListener("click", () => capa.remove());
        cerrar();

        try {
            const { etiquetas } = await llamar("/etiquetas-codigos-propios");
            if (!etiquetas.length) { capa.querySelector("p").textContent = "Todavía no tienes productos sin código. Agrega el primero con “+ Producto sin código”."; return; }

            const lienzo = await dibujarHoja(etiquetas);
            const archivo = await new Promise(ok => lienzo.toBlob(ok, "image/png"));
            const url = lienzo.toDataURL("image/png");
            capa.innerHTML = `<h3>Códigos para imprimir</h3><p class="ds-chip">${etiquetas.length} ${etiquetas.length === 1 ? "código listo" : "códigos listos"}</p><img src="${url}" alt="Hoja de códigos">
                <button type="button" class="ds-primario" data-compartir>Imprimir o compartir</button>
                <button type="button" class="ds-secundario" data-no>Cerrar</button>`;
            cerrar();
            capa.querySelector("[data-compartir]").addEventListener("click", async () => {
                const file = new File([archivo], "codigos.png", { type: "image/png" });
                if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (error) { /* se cerro el menu */ } return; }
                const enlace = document.createElement("a");
                enlace.href = url;
                enlace.download = "codigos.png";
                enlace.click();
            });
        } catch (error) {
            const p = capa.querySelector("p");
            if (p) p.textContent = "No se pudo armar la hoja. Revisa tu internet e intenta otra vez.";
        }
    }

    async function dibujarHoja(etiquetas) {
        const ancho = 520, alto = 290, columnas = 2;
        const lienzo = document.createElement("canvas");
        lienzo.width = ancho * columnas;
        lienzo.height = alto * Math.ceil(etiquetas.length / columnas);
        const g = lienzo.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, lienzo.width, lienzo.height);
        g.textAlign = "center";

        for (let i = 0; i < etiquetas.length; i++) {
            const e = etiquetas[i];
            const x = (i % columnas) * ancho, y = Math.floor(i / columnas) * alto;
            const barras = new Image();
            barras.src = e.imagen;
            await barras.decode();
            g.strokeStyle = "#999";
            g.setLineDash([8, 8]);
            g.strokeRect(x, y, ancho, alto);
            g.fillStyle = "#000";
            g.font = "bold 32px sans-serif";
            g.fillText(e.nombre, x + ancho / 2, y + 50, ancho - 36);
            g.font = "bold 28px sans-serif";
            g.fillText(`${dinero(e.precio)}${/kilo/i.test(e.unidad || "") ? " / kg" : ""}`, x + ancho / 2, y + 90);
            const escala = Math.min((ancho - 50) / barras.width, 170 / barras.height);
            g.drawImage(barras, x + (ancho - barras.width * escala) / 2, y + 105, barras.width * escala, barras.height * escala);
        }
        return lienzo;
    }

    function abrirFichaExistente(producto) {
        ficha = { tipo: "existe", producto, codigo: producto.codigo || "", nombre: producto.nombre || "", marca: producto.marca || "", catalogoMaestroId: producto.catalogo_maestro_id || null, foto: fotoConocida(producto) };
        const sug = el("dsSugerencias"); if (sug) sug.hidden = true;
        pintarFicha();
        if (!ficha.foto) {
            const abierta = ficha;
            fotoDeProducto(producto).then(url => { const mini = document.querySelector(".ds-mini-grande"); if (url && ficha === abierta && !abierta.fotoNueva && mini) { abierta.foto = url; mini.innerHTML = fotoHtml(url, abierta.nombre); } });
        }
    }

    async function alEscanear(texto) {
        const valor = String(texto || "").trim();
        if (!valor) return;

        if (vista !== "mercancia") return;
        if (seccion === "lugares") { codigoPendiente = valor; aviso("Elige primero el lugar y lo agrego ahí."); return; }

        mostrarError("");
        const sug = el("dsSugerencias"); if (sug) sug.hidden = true;

        const propio = porCodigo.get(codigoNorm(valor));
        if (propio) { pitar(true); abrirFichaExistente(propio); return; }

        const pareceCodigo = !/\s/.test(valor) && /\d{5,}/.test(valor);
        if (!pareceCodigo) { sugerirPorNombre(valor); return; }

        const zona = el("dsFicha");
        if (zona) zona.innerHTML = `<div class="ds-vacio ds-buscando"><h3>Buscando…</h3><p>${esc(valor)}</p></div>`;

        let coincidencia = null;
        try {
            const datos = await llamar(`/explorar-nexo/buscar?q=${encodeURIComponent(valor)}`);
            coincidencia = datos && datos.coincidenciaPorCodigo && datos.coincidenciaPorCodigo.nombre ? datos.coincidenciaPorCodigo : null;
        } catch (error) { coincidencia = null; }

        if (coincidencia) {
            const codigo = coincidencia.ean || coincidencia.codigo || valor;
            ficha = { tipo: "catalogo", codigo, nombre: coincidencia.nombre, marca: coincidencia.marca || "", catalogoMaestroId: coincidencia.catalogoMaestroId || null, foto: "" };
            pitar(true);
            pintarFicha();
            fotoDeCodigo(codigo).then(url => { if (ficha && ficha.codigo === codigo && url) { ficha.foto = url; const foto = document.querySelector(".ds-mini-grande"); if (foto) foto.innerHTML = fotoHtml(url, ficha.nombre); } });
            return;
        }

        ficha = { tipo: "nuevo", codigo: valor, nombre: "", marca: "", catalogoMaestroId: null, foto: "" };
        pitar(false);
        pintarFicha();
    }

    function sugerirPorNombre(texto) {
        const encontrados = buscarPorNombre(texto);
        const caja = el("dsSugerencias");
        if (!caja) return;

        caja.innerHTML = `${encontrados.length ? "<small>Ya tienes estos. Toca uno para corregirlo:</small>" : ""}
            ${encontrados.map(p => `<button type="button" data-id="${esc(p.id)}"><span>${esc(p.nombre)}</span><strong>${dinero(precioDe(p))}</strong></button>`).join("")}
            <button type="button" data-nuevo="1" class="ds-sug-nuevo">+ Agregar “${esc(texto)}” como producto nuevo</button>`;
        caja.hidden = false;

        caja.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
            if (b.dataset.nuevo) { ficha = { tipo: "nuevo", codigo: "", nombre: texto, marca: "", catalogoMaestroId: null, foto: "" }; caja.hidden = true; pintarFicha(); return; }
            const producto = productos.find(p => String(p.id) === b.dataset.id);
            if (producto) abrirFichaExistente(producto);
        }));
    }

    function cancelar() { ficha = null; mostrarError(""); pintarFicha(); seguirEscaneando(); }

    // Foto propia del producto (la que ve el cliente en Market): misma ruta que el inventario del celular. Si falla, el producto ya quedo guardado.
    async function subirFotoDeFicha(codigo, productoId) {
        try {
            let codigoFoto = codigo;
            if (!codigoFoto && productoId) { const generado = await llamar(`/productos/${productoId}/generar-codigo`, { method: "POST" }); codigoFoto = generado && generado.codigo; }
            if (!codigoFoto) throw new Error("sin codigo");
            await llamar(`/fotos-producto/${encodeURIComponent(codigoFoto)}/principal`, { method: "POST", body: JSON.stringify({ imagenBase64: ficha.fotoNueva }) });
        } catch (error) {
            aviso("Se guardó el producto, pero no se pudo subir la foto. Intenta ponerla otra vez.");
        }
    }

    async function guardar() {
        if (!ficha || guardando) return;

        const nombre = String(el("dsNombre")?.value || "").trim();
        const precio = Number(el("dsPrecio")?.value);
        const kg = ficha.tipo === "propio" ? ficha.unidad === "kilo" : porKilo(ficha.producto);
        const stockTexto = kg || sinConteo() ? "" : String(el("dsStock")?.value || "").trim();

        if (!nombre) { mostrarError("Escribe cómo se llama el producto."); el("dsNombre")?.focus(); return; }
        if (!(precio > 0)) { mostrarError("Escribe el precio de venta."); el("dsPrecio")?.focus(); return; }

        guardando = true;
        mostrarError("");
        const boton = el("dsGuardar");
        if (boton) { boton.disabled = true; boton.textContent = "Guardando…"; }

        try {
            let guardadoId = 0;
            if (ficha.tipo === "existe") {
                const p = ficha.producto;
                guardadoId = p.id;
                const cambios = {};
                if (nombre !== p.nombre) cambios.nombre = nombre;
                if (Math.abs(precio - precioDe(p)) > 0.0001) cambios.precioPublico = precio;
                const grupo = el("dsGrupo")?.value;
                if (grupo && grupo !== window.gruposTienda.claveDeCategoria(p.categoria)) cambios.categoria = window.gruposTienda.categoriaDe(grupo);
                const antes = { ...p };
                if (Object.keys(cambios).length) await llamar(`/productos/${p.id}/edicion-rapida`, { method: "PATCH", body: JSON.stringify(cambios) });
                if (cambios.precioPublico !== undefined && typeof ofrecerSaboresDueno === "function") await ofrecerSaboresDueno(antes, { nombre, marca: antes.marca, precio });
                if (ficha.fotoNueva) await subirFotoDeFicha(p.codigo, p.id);
                if (stockTexto !== "" && Number(stockTexto) !== Number(p.stock || 0)) {
                    await llamar("/ajustes-inventario", { method: "POST", body: JSON.stringify({ productoId: p.id, tipo: "conteo", cantidad: Number(stockTexto), motivo: "Conteo desde Mi mercancía" }) });
                }
            } else {
                const cuerpo = { nombre, precio, precioPublico: precio, stock: stockTexto === "" ? 0 : Number(stockTexto), stockMinimo: 3, codigo: ficha.codigo || "", unidadVenta: kg ? "kilo" : "pieza" };
                const proveedor = String(el("dsProveedor")?.value || "").trim();
                if (proveedor) cuerpo.proveedor = proveedor;
                const grupo = el("dsGrupo")?.value;
                if (grupo) cuerpo.categoria = window.gruposTienda.categoriaDe(grupo);
                if (ficha.marca) cuerpo.marca = ficha.marca;
                if (ficha.catalogoMaestroId) cuerpo.catalogoMaestroId = ficha.catalogoMaestroId;

                const creado = await llamar("/agregar-producto", { method: "POST", body: JSON.stringify(cuerpo) });
                guardadoId = creado && creado.productoId;
                let codigoFinal = (creado && creado.producto && creado.producto.codigo) || ficha.codigo || "";
                if (!codigoFinal && creado && creado.productoId) {
                    try { const generado = await llamar(`/productos/${creado.productoId}/generar-codigo`, { method: "POST" }); codigoFinal = (generado && generado.codigo) || ""; } catch (error) { /* se puede generar despues */ }
                }
                if (ficha.fotoNueva && codigoFinal) await subirFotoDeFicha(codigoFinal, creado && creado.productoId);
                sumarHoy();
            }

            pitar(true);
            aviso(ficha.tipo === "existe" ? "Cambios guardados" : `${nombre} agregado`);
            if (seccion === "lugar") {
                try { await window.nexoLugares.asignar(guardadoId); }
                catch (error) { aviso("Se guardó el producto, pero no se anotó el lugar. Vuelve a escanearlo."); }
            }
            ficha = null;
            await cargarProductos();
            pintarContadores();
            pintarFicha();
            pintarLista();
            seguirEscaneando();
        } catch (error) {
            mostrarError(error.message || "No se pudo guardar. Intenta otra vez.");
            const b2 = el("dsGuardar");
            if (b2) { b2.disabled = false; b2.textContent = textoGuardar(); }
        } finally {
            guardando = false;
        }
    }

    // ---------------------------------------------------------------------
    // Arranque: solo si hay sesion y el negocio tiene la funcion encendida
    // ---------------------------------------------------------------------
    async function revisarFuncion() {
        try {
            const r = await fetchAutenticado("/funciones-beta");
            const f = (r && r.funciones) || {};
            conteo = f.conteo_existencias === true;
            try { localStorage.setItem("nexoSoloConteo", conteo ? "1" : "0"); } catch (error) { /* sin almacenamiento */ }
            return f.solo_mostrador === true ? "solo" : f.vendedor_market === true ? "vendedor" : "";
        } catch (error) { return null; }
    }

    async function nombreDelNegocio() {
        try {
            const r = await fetchAutenticado("/negocio-actual");
            return (r && (r.nombre || (r.negocio && r.negocio.nombre))) || "";
        } catch (error) { return ""; }
    }

    function recordar(llave, valor) {
        try { if (valor) localStorage.setItem(llave, valor); else localStorage.removeItem(llave); } catch (error) { /* sin almacenamiento */ }
    }

    function recordado(llave) {
        try { return localStorage.getItem(llave) || ""; } catch (error) { return ""; }
    }

    // Quita lo que tapa la app de siempre mientras se averigua cual toca.
    function soltarPantalla() {
        document.documentElement.classList.remove("dueno-decidiendo");
    }

    function activar(modoNuevo) {
        if (activo) return;
        activo = true;
        modo = modoNuevo === "vendedor" ? "vendedor" : "solo";

        asegurarEstructura();
        pintarBarra();
        document.documentElement.classList.add("dueno-solo");
        document.documentElement.classList.toggle("dueno-solo-minimo", modo === "solo");
        document.documentElement.classList.toggle("dueno-solo-conteo", modo === "solo" && conteo); // Nexo Mostrador + Inventario: la pantalla Inventario si se deja ver
        el("dsRaiz").hidden = false;
        recordar(LLAVE_MODO, modo);

        // Se pinta de inmediato; el nombre y los productos llegan despues y solo refrescan el Inicio.
        nombreNegocio = recordado(LLAVE_NOMBRE);
        ir("inicio");
        soltarPantalla();

        Promise.all([nombreDelNegocio(), cargarProductos()]).then(([nombre]) => {
            if (!activo) return;
            if (nombre) { nombreNegocio = nombre; recordar(LLAVE_NOMBRE, nombre); }
            if (vista === "inicio") { if (modo === "vendedor") pintarInicioVendedor(); else pintarInicio(); }
        });
    }

    function desactivar() {
        recordar(LLAVE_MODO, "");
        recordar(LLAVE_NOMBRE, "");
        document.documentElement.classList.remove("dueno-solo", "dueno-solo-minimo", "dueno-solo-conteo", "dueno-decidiendo");
        if (!activo) return;
        activo = false;
        detenerCamara();
        const raiz = el("dsRaiz");
        if (raiz) raiz.hidden = true;
        productos = []; cargados = false; porCodigo = new Map(); ficha = null; actual = null; nombreNegocio = "";
        sumando = false; cuenta = []; noEncontrado = ""; fotosBanco.clear();
    }

    let revisando = false;
    let confirmado = false; // ya contesto el servidor para esta sesion

    async function vigilar() {
        if (revisando) return;
        revisando = true;

        try {
            const hay = typeof haySesionActivaDueno === "function" && haySesionActivaDueno();

            if (!hay) {
                if (activo || recordado(LLAVE_MODO)) desactivar();
                confirmado = false;
            } else if (!activo || !confirmado) {
                const encontrado = await revisarFuncion();
                if (encontrado === null) return;
                confirmado = true;
                if (encontrado && activo && encontrado !== modo) desactivar();
                if (encontrado) activar(encontrado);
                else desactivar();
            }
        } finally { revisando = false; soltarPantalla(); }
    }

    function taparMientrasSeDecide() {
        document.documentElement.classList.add("dueno-decidiendo");
        setTimeout(soltarPantalla, 2500); // sin internet no se queda en blanco
    }

    // Al entrar (correo o PIN) se decide en ese momento, con la app de siempre tapada, en vez de esperar al siguiente repaso.
    const mostrarAppDeSiempre = window.mostrarAppDueno;
    if (typeof mostrarAppDeSiempre === "function") {
        window.mostrarAppDueno = function (...args) {
            const resultado = mostrarAppDeSiempre.apply(this, args);
            confirmado = false; // puede ser otra cuenta: se vuelve a preguntar
            if (!activo) taparMientrasSeDecide();
            vigilar();
            return resultado;
        };
    }

    // Si la vez pasada era la version sencilla y la sesion sigue, se pone sin esperar al servidor.
    if (typeof haySesionActivaDueno === "function" && haySesionActivaDueno() && recordado(LLAVE_MODO)) activar(recordado(LLAVE_MODO));
    else if (recordado(LLAVE_MODO)) desactivar();
    else if (typeof haySesionActivaDueno === "function" && haySesionActivaDueno()) { taparMientrasSeDecide(); vigilar(); }

    window.nexoDuenoSolo = { activo: () => activo, minimo: () => activo && modo === "solo", conteo: () => activo && modo === "solo" && conteo, ir };

    // Se revisa cada pocos segundos (el login y el PIN no avisan): barato, y solo hace una consulta mientras no este activo.
    let intentos = 0;
    const reloj = setInterval(() => {
        intentos++;
        vigilar();
        // Si despues de ~2 minutos con sesion no hay funcion, se baja la frecuencia.
        if (intentos === 40) { clearInterval(reloj); setInterval(vigilar, 15000); }
    }, 3000);
    setTimeout(vigilar, 800); // por si la sesion queda lista despues

    // Cuando se cambia de tab "normal" desde la pestana Mas, la barra de abajo sencilla se queda; Inicio de la barra vuelve a nuestro Inicio.
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") vigilar(); });
})();
