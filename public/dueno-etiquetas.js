/* Etiquetas en el celular (/dueno): el mismo editor de la computadora, adaptado al celular.
   - Productos: se buscan por nombre o codigo (o con la camara) y se les pone cuantas etiquetas.
   - Diseno: impresora, a lo largo / a lo ancho, tamano del nombre, logo, texto propio, codigo de barras; la vista previa se mueve al instante.
   - Mandar: la lista va a la "cola de impresion" (POST /etiquetas-cola) y la computadora del negocio, que tiene la etiquetadora, la imprime
     (ver js/barcode-labels.js: interruptor "Esta computadora imprime lo que mandes del celular").
   El dibujo de la etiqueta imita al de la computadora; lo que sale impreso lo arma la computadora con su propio editor, con este mismo diseno. */
(function () {
    const LLAVE_DISENO = "nexoDuenoEtiquetasDiseno";
    const MM_A_PX = 3.7795;
    const PAPEL = { nombre: "Etiquetadora 62 mm", anchoMm: 62 };

    const LIMITES = {
        etiquetaLargoMm: [60, 200],
        nombreTamano: [8, 30],
        logoAnchoMm: [15, 100],
        textoExtraTamano: [6, 24],
        codigoAltoMm: [8, 40],
        codigoLargoMm: [20, 150]
    };

    const POR_DEFECTO = {
        orientacion: "horizontal",
        etiquetaLargoMm: 100,
        mostrarNombre: true,
        nombreTamano: 20,
        mostrarLogo: true,
        logoAnchoMm: 40,
        textoExtra: "",
        textoExtraTamano: 12,
        mostrarCodigoBarras: true,
        mostrarNumeroCodigo: true,
        mostrarPrecio: true,
        codigoAltoMm: 20,
        codigoLargoMm: 0
    };

    const esc = valor => String(valor == null ? "" : valor).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = valor => "$" + Number(valor || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plano = texto => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const codigoNorm = codigo => String(codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const precioDe = p => Number(p.precio_publico != null && Number(p.precio_publico) > 0 ? p.precio_publico : p.precio || 0);
    const el = id => document.getElementById(id);

    const estado = {
        tab: 0,
        productos: [],
        cargado: false,
        lista: [], // { id, nombre, codigo, precio, cantidad }
        diseno: leerDiseno(),
        logo: "",
        negocio: "",
        busqueda: "",
        lector: null,
        enviando: false
    };

    function leerDiseno() {
        try { return { ...POR_DEFECTO, ...(JSON.parse(localStorage.getItem(LLAVE_DISENO) || "null") || {}) }; } catch (error) { return { ...POR_DEFECTO }; }
    }

    function guardarDiseno() {
        try { localStorage.setItem(LLAVE_DISENO, JSON.stringify(estado.diseno)); } catch (error) { /* sin almacenamiento */ }
    }

    const horizontal = () => estado.diseno.orientacion !== "vertical";
    const llamar = (ruta, opciones = {}) => fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });

    function aviso(texto) {
        if (typeof window.mostrarAvisoDueno === "function") { window.mostrarAvisoDueno(texto); return; }
        const caja = el("dteAviso");
        if (!caja) return;
        caja.textContent = texto;
        caja.classList.add("visible");
        clearTimeout(aviso.t);
        aviso.t = setTimeout(() => caja.classList.remove("visible"), 3200);
    }

    // ---------------------------------------------------------------- la etiqueta (imita a la de la computadora)
    function codigoSvg(codigo, d) {
        if (!d.mostrarCodigoBarras || !codigo || typeof JsBarcode !== "function") return "";
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        try {
            JsBarcode(svg, codigo, { format: "CODE128", width: 1.4, height: Math.max(20, d.codigoAltoMm * 3), fontSize: 10, margin: 2, displayValue: d.mostrarNumeroCodigo });
        } catch (error) { return ""; }
        svg.setAttribute("style", "display:block;width:100%;height:100%;");
        svg.setAttribute("shape-rendering", "crispEdges");
        svg.setAttribute("preserveAspectRatio", "none");
        return svg.outerHTML;
    }

    function precioTexto(item) { return dinero(item.precio || 0); }

    function etiquetaHtml(item, d) {
        const barras = codigoSvg(item.codigo, d);
        const largoCodigo = d.codigoLargoMm > 0 ? `${d.codigoLargoMm}mm;max-width:100%;` : "100%;";
        const cajaCodigo = barras
            ? `<div style="flex:none;height:${d.codigoAltoMm}mm;width:${largoCodigo}">${barras}</div>`
            : (d.mostrarCodigoBarras ? `<small style="font-size:11px;color:#b42318;">Sin código</small>` : "");
        const extra = d.textoExtra.trim()
            ? `<small style="flex:none;font-size:${d.textoExtraTamano}px;line-height:1.1;color:#344054;text-align:center;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${esc(d.textoExtra)}</small>` : "";

        if (horizontal()) {
            const alto = PAPEL.anchoMm - 4;
            const largo = d.etiquetaLargoMm;
            const anchoIzq = Math.round(Math.min(d.mostrarLogo && estado.logo ? d.logoAnchoMm : 0, largo * 0.45) || largo * 0.3);
            const logo = d.mostrarLogo && estado.logo
                ? `<img src="${esc(estado.logo)}" alt="" style="width:${d.logoAnchoMm}mm;max-width:100%;max-height:${alto - 6}mm;height:auto;object-fit:contain;flex:none;">` : "";
            const izquierda = logo || extra ? `<div style="flex:none;width:${anchoIzq}mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5mm;overflow:hidden;">${logo}${extra}</div>` : "";
            const precioPx = Math.max(14, Math.round(d.nombreTamano * 1.2));
            return `<div style="width:${largo}mm;height:${alto}mm;box-sizing:border-box;border:1px solid #d0d5dd;border-radius:6px;padding:2mm;text-align:center;overflow:hidden;display:flex;flex-direction:row;align-items:center;gap:2mm;background:#fff;color:#111827;font-family:Arial,sans-serif;">
                ${izquierda}
                <div style="flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5mm;">
                    ${d.mostrarNombre ? `<strong style="flex:none;font-size:${d.nombreTamano}px;line-height:1.15;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">${esc(item.nombre)}</strong>` : ""}
                    ${cajaCodigo}
                    ${d.mostrarPrecio ? `<span style="flex:none;font-size:${precioPx}px;line-height:1.15;font-weight:800;">${precioTexto(item)}</span>` : ""}
                </div></div>`;
        }

        const ancho = PAPEL.anchoMm - 4;
        const logo = d.mostrarLogo && estado.logo ? `<img src="${esc(estado.logo)}" alt="" style="height:${Math.round(d.logoAnchoMm / 3)}mm;width:auto;max-width:92%;object-fit:contain;flex:none;">` : "";
        return `<div style="width:${ancho}mm;box-sizing:border-box;border:1px solid #d0d5dd;border-radius:6px;padding:4px;text-align:center;overflow:hidden;display:flex;flex-direction:column;align-items:center;gap:2px;background:#fff;color:#111827;font-family:Arial,sans-serif;">
            ${logo}
            ${d.mostrarNombre ? `<strong style="flex:none;font-size:${Math.min(d.nombreTamano, 14)}px;line-height:1.15;max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">${esc(item.nombre)}</strong>` : ""}
            ${cajaCodigo.replace(`width:${largoCodigo}`, "width:100%;")}
            ${d.mostrarPrecio ? `<span style="flex:none;font-size:13px;line-height:1.15;font-weight:800;">${precioTexto(item)}</span>` : ""}
            ${extra}
        </div>`;
    }

    function itemMuestra() {
        const primero = estado.lista[0] || estado.productos.find(p => p.codigo) || estado.productos[0];
        if (!primero) return { nombre: "Queso San Lorenzo", codigo: "7501234567890", precio: 170 };
        return estado.lista[0] ? primero : { nombre: primero.nombre, codigo: primero.codigo || "", precio: precioDe(primero) };
    }

    function pintarVista() {
        const caja = el("dteVista");
        if (!caja) return;
        const d = estado.diseno;
        const anchoMm = horizontal() ? d.etiquetaLargoMm : PAPEL.anchoMm - 4;
        const disponible = Math.max(180, caja.clientWidth - 24);
        const k = Math.min(1.6, disponible / (anchoMm * MM_A_PX));
        const sostener = el("dteVistaEtiqueta");
        sostener.style.transform = `scale(${k})`;
        sostener.innerHTML = etiquetaHtml(itemMuestra(), d);
        const caja2 = el("dteVistaMarco");
        caja2.style.height = `${Math.ceil(sostener.firstElementChild.offsetHeight * k) + 4}px`;
        el("dteVistaMedida").textContent = horizontal()
            ? `${PAPEL.nombre} · a lo largo · ${d.etiquetaLargoMm} × ${PAPEL.anchoMm - 4} mm`
            : `${PAPEL.nombre} · a lo ancho · ${PAPEL.anchoMm - 4} mm de ancho`;
    }

    // ---------------------------------------------------------------- pantalla
    function armar() {
        if (el("dteCapa")) return;
        const capa = document.createElement("div");
        capa.id = "dteCapa";
        capa.className = "dte-capa";
        capa.innerHTML = `<div class="dte-marco">
            <header class="dte-cab"><button type="button" class="dte-atras" id="dteAtras" aria-label="Volver">‹</button><div class="dte-tit"><h2>Etiquetas</h2><small id="dteSub"></small></div><button type="button" class="etl-entrada" id="dteSoloLogo">Solo logo</button></header>
            <nav class="dte-tabs" id="dteTabs"><button type="button" data-t="0">1 · Productos</button><button type="button" data-t="1">2 · Diseño</button><button type="button" data-t="2">3 · Mandar</button></nav>
            <main class="dte-cuerpo" id="dteCuerpo"></main>
            <div class="dte-aviso" id="dteAviso"></div></div>`;
        document.body.appendChild(capa);
        el("dteAtras").addEventListener("click", cerrar);
        el("dteSoloLogo").addEventListener("click", async () => {
            if (!estado.logo) await cargarDatos();
            window.abrirEtiquetaSoloLogo({ logo: estado.logo, mandar: true, llamar });
        });
        el("dteTabs").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (b) irA(Number(b.dataset.t)); });
    }

    function cerrar() {
        detenerLector();
        el("dteCapa")?.classList.remove("abierta");
        document.documentElement.classList.remove("dte-abierta");
    }

    function irA(t) {
        detenerLector();
        estado.tab = t;
        document.querySelectorAll("#dteTabs button").forEach(b => b.classList.toggle("activa", Number(b.dataset.t) === t));
        const total = estado.lista.reduce((s, i) => s + i.cantidad, 0);
        el("dteSub").textContent = total ? `${total} etiqueta(s) en tu lista` : "Arma tu lista y mándala a imprimir";
        if (t === 0) pintarProductos();
        if (t === 1) pintarDiseno();
        if (t === 2) pintarMandar();
        el("dteCuerpo").scrollTop = 0;
    }

    // ---- 1 · Productos
    function resultados() {
        const q = plano(estado.busqueda).trim();
        if (!q) return [];
        const qn = codigoNorm(q);
        return estado.productos.filter(p => plano(p.nombre).includes(q) || plano(p.marca).includes(q) || (qn && codigoNorm(p.codigo).includes(qn))).slice(0, 30);
    }

    function pintarProductos() {
        const cuerpo = el("dteCuerpo");
        cuerpo.innerHTML = `
            <div class="dte-buscar"><input id="dteBuscar" type="search" placeholder="Busca por nombre o código…" value="${esc(estado.busqueda)}" autocomplete="off"><button type="button" id="dteEscanear" class="dte-btn-camara">Escanear</button></div>
            <div id="dteCamara" class="dte-camara" hidden><video id="dteVideo" playsinline muted></video></div>
            <button type="button" id="dteCerrarCamara" class="dte-cerrar-camara" hidden>Cerrar cámara</button>
            <div id="dteResultados"></div>
            <h3 class="dte-h">Mi lista <small id="dteTotal"></small></h3>
            <div id="dteLista"></div>
            <button type="button" class="dte-siguiente" id="dteSiguiente" ${estado.lista.length ? "" : "hidden"}>Continuar → Diseño</button>`;
        el("dteBuscar").addEventListener("input", e => { estado.busqueda = e.target.value; pintarResultados(); });
        el("dteEscanear").addEventListener("click", abrirLector);
        el("dteCerrarCamara").addEventListener("click", detenerLector);
        el("dteSiguiente")?.addEventListener("click", () => irA(1));
        pintarResultados();
        pintarLista();
    }

    function agregar(producto, cantidad = 1) {
        const existente = estado.lista.find(i => i.id === producto.id);
        if (existente) existente.cantidad = Math.min(200, existente.cantidad + cantidad);
        else estado.lista.push({ id: producto.id, nombre: producto.nombre, codigo: producto.codigo || "", precio: precioDe(producto), cantidad });
    }

    function pintarResultados() {
        const caja = el("dteResultados");
        if (!caja) return;
        if (!estado.cargado) { caja.innerHTML = `<p class="dte-nota">Cargando tus productos…</p>`; return; }
        const lista = resultados();
        if (!estado.busqueda.trim()) { caja.innerHTML = estado.productos.length ? "" : `<p class="dte-nota">Todavía no tienes productos. Mételos en "Mercancía" y vuelve aquí.</p>`; return; }
        caja.innerHTML = lista.length
            ? lista.map(p => `<div class="dte-fila"><div class="dte-fila-txt"><b>${esc(p.nombre)}</b><small>${esc(p.codigo || "sin código")} · ${dinero(precioDe(p))}</small></div><button type="button" class="dte-mas" data-id="${p.id}">+ Agregar</button></div>`).join("")
            : `<p class="dte-nota">No encontré "${esc(estado.busqueda)}".</p>`;
        caja.querySelectorAll(".dte-mas").forEach(b => b.addEventListener("click", () => {
            const p = estado.productos.find(x => String(x.id) === b.dataset.id);
            if (!p) return;
            agregar(p);
            pintarLista();
            b.textContent = "✓ En tu lista";
        }));
    }

    function pintarLista() {
        const caja = el("dteLista");
        if (!caja) return;
        const total = estado.lista.reduce((s, i) => s + i.cantidad, 0);
        el("dteTotal").textContent = total ? `· ${total} etiqueta(s)` : "";
        const seguir = el("dteSiguiente");
        if (seguir) seguir.hidden = !estado.lista.length;
        caja.innerHTML = estado.lista.length ? estado.lista.map(i => `<div class="dte-fila"><div class="dte-fila-txt"><b>${esc(i.nombre)}</b><small>${esc(i.codigo || "sin código")} · ${dinero(i.precio)}</small></div>
                <div class="dte-cant"><button type="button" data-a="menos" data-id="${i.id}">−</button><input class="dte-num" type="number" inputmode="numeric" min="1" max="200" value="${i.cantidad}" data-id="${i.id}" aria-label="Cuántas etiquetas"><button type="button" data-a="mas" data-id="${i.id}">+</button><button type="button" class="dte-quitar" data-a="quitar" data-id="${i.id}" aria-label="Quitar">✕</button></div></div>`).join("")
            : `<p class="dte-nota">Busca o escanea un producto y se agrega aquí.</p>`;
        caja.querySelectorAll(".dte-num").forEach(campo => {
            const i = estado.lista.find(x => String(x.id) === campo.dataset.id);
            campo.addEventListener("focus", () => campo.select());
            // Mientras escribe solo se actualiza el total (volver a pintar le quitaria el teclado).
            campo.addEventListener("input", () => {
                i.cantidad = Math.min(200, Math.max(1, parseInt(campo.value, 10) || 1));
                el("dteTotal").textContent = `· ${estado.lista.reduce((s, x) => s + x.cantidad, 0)} etiqueta(s)`;
            });
            campo.addEventListener("blur", () => { campo.value = i.cantidad; });
        });
        caja.querySelectorAll("button[data-a]").forEach(b => b.addEventListener("click", () => {
            const i = estado.lista.find(x => String(x.id) === b.dataset.id);
            if (!i) return;
            if (b.dataset.a === "mas") i.cantidad = Math.min(200, i.cantidad + 1);
            if (b.dataset.a === "menos") i.cantidad = Math.max(1, i.cantidad - 1);
            if (b.dataset.a === "quitar") estado.lista = estado.lista.filter(x => x !== i);
            pintarLista();
            if (!estado.lista.length || b.dataset.a === "quitar") pintarProductos();
        }));
    }

    async function abrirLector() {
        if (typeof window.iniciarLectorCodigosDueno !== "function") { aviso("La cámara no está disponible en este celular."); return; }
        el("dteCamara").hidden = false;
        el("dteCerrarCamara").hidden = false;
        try {
            estado.lector = await window.iniciarLectorCodigosDueno(el("dteVideo"), codigo => {
                const n = codigoNorm(codigo);
                const p = estado.productos.find(x => codigoNorm(x.codigo) === n);
                if (!p) { aviso(`No tengo el código ${codigo} en tu mercancía.`); return; }
                agregar(p);
                try { navigator.vibrate?.(40); } catch (error) { /* sin vibracion */ }
                aviso(`${p.nombre} agregado`);
                pintarLista();
            });
        } catch (error) {
            el("dteCamara").hidden = true;
            el("dteCerrarCamara").hidden = true;
            aviso("No pude abrir la cámara. Revisa el permiso.");
        }
    }

    function detenerLector() {
        try { estado.lector?.stop(); } catch (error) { /* ya estaba detenido */ }
        estado.lector = null;
        const caja = el("dteCamara");
        if (caja) caja.hidden = true;
        const cerrar = el("dteCerrarCamara");
        if (cerrar) cerrar.hidden = true;
    }

    // ---- 2 · Diseño
    function fila(campo, titulo, ayuda, unidad) {
        const [min, max] = LIMITES[campo];
        const valor = Math.round(estado.diseno[campo] || min);
        const texto = campo === "codigoLargoMm" && !(estado.diseno[campo] > 0) ? "Auto" : `${valor} ${unidad}`;
        return `<div class="dte-medida"><div class="dte-medida-cab"><div><b>${titulo}</b><small>${ayuda}</small></div><span class="dte-valor" data-v="${campo}" data-u="${unidad}">${texto}</span></div>
            <div class="dte-medida-ctl"><button type="button" data-m="${campo}" data-p="-1">−</button><input type="range" data-r="${campo}" min="${min}" max="${max}" value="${valor}"><button type="button" data-m="${campo}" data-p="1">+</button></div></div>`;
    }

    function interruptor(campo, titulo, ayuda) {
        return `<label class="dte-sw"><div class="dte-sw-txt"><b>${titulo}</b>${ayuda ? `<small>${ayuda}</small>` : ""}</div><input type="checkbox" data-c="${campo}" ${estado.diseno[campo] ? "checked" : ""}><i></i></label>`;
    }

    function pintarDiseno() {
        const d = estado.diseno;
        el("dteCuerpo").innerHTML = `
            <div class="dte-vista" id="dteVista"><h3>Así se va a ver</h3><div class="dte-vista-marco" id="dteVistaMarco"><div id="dteVistaEtiqueta" class="dte-vista-et"></div></div><div class="dte-vista-medida" id="dteVistaMedida"></div></div>
            <section class="dte-bloque"><h4>1 · Tu impresora</h4>
                <div class="dte-chips"><button type="button" class="activa">✓ Etiquetadora 62 mm</button></div>
                <div class="dte-chips"><button type="button" data-o="horizontal" class="${horizontal() ? "activa" : ""}">${horizontal() ? "✓ " : ""}A lo largo (más grande)</button><button type="button" data-o="vertical" class="${horizontal() ? "" : "activa"}">${horizontal() ? "" : "✓ "}A lo ancho</button></div>
                ${horizontal() ? fila("etiquetaLargoMm", "Largo de la etiqueta", "Más largo = más espacio, pero gasta más cinta", "mm") : ""}
            </section>
            <section class="dte-bloque"><h4>2 · Qué lleva la etiqueta</h4>
                ${interruptor("mostrarNombre", "Nombre del producto")}
                ${d.mostrarNombre ? fila("nombreTamano", "Tamaño del nombre", "Más grande se lee mejor, pero ocupa más", "pt") : ""}
                ${interruptor("mostrarCodigoBarras", "Código de barras")}
                ${d.mostrarCodigoBarras ? interruptor("mostrarNumeroCodigo", "Número del código") : ""}
                ${interruptor("mostrarPrecio", "Precio")}
            </section>
            <section class="dte-bloque"><h4>3 · Tu marca</h4>
                ${estado.logo ? interruptor("mostrarLogo", "Logo de mi negocio", "Sale en la etiqueta") : `<p class="dte-nota">Todavía no tienes logo. Súbelo en la computadora: Configuración → Mi negocio.</p>`}
                ${(estado.logo && d.mostrarLogo) ? fila("logoAnchoMm", "Tamaño del logo", "Más ancho se ve más grande", "mm") : ""}
                <label class="dte-texto"><b>Texto propio</b><small>Teléfono, lema o dirección (una línea)</small><input type="text" id="dteTextoExtra" maxlength="60" value="${esc(d.textoExtra)}" placeholder="Ej. Tel. 492 123 4567"></label>
                ${d.textoExtra.trim() ? fila("textoExtraTamano", "Tamaño del texto propio", "Para que el teléfono se lea mejor", "pt") : ""}
            </section>
            ${d.mostrarCodigoBarras ? `<section class="dte-bloque"><h4>4 · Código de barras</h4>
                ${fila("codigoAltoMm", "Alto de las barras", "Más alto = más fácil de apuntar", "mm")}
                ${fila("codigoLargoMm", "Largo", "Más largo lo lee más fácil el lector (0 = automático)", "mm")}
            </section>` : ""}
            <button type="button" class="dte-prueba">Imprimir prueba (1 etiqueta)</button>
            <button type="button" class="dte-siguiente" id="dteSiguiente2">Continuar → Mandar</button>`;
        el("dteCuerpo").querySelector(".dte-prueba").addEventListener("click", e => imprimirPrueba(e.currentTarget));
        enlazarDiseno();
        pintarVista();
    }

    function limitar(campo, valor) {
        const [min, max] = LIMITES[campo];
        if (campo === "codigoLargoMm" && Number(valor) < min) return 0;
        return Math.min(max, Math.max(min, Number(valor) || min));
    }

    let reloj = null;
    function cambiarMedida(campo, valor) {
        estado.diseno[campo] = limitar(campo, valor);
        const v = document.querySelector(`[data-v="${campo}"]`);
        if (v) v.textContent = campo === "codigoLargoMm" && !(estado.diseno[campo] > 0) ? "Auto" : `${Math.round(estado.diseno[campo] || 0)} ${v.dataset.u}`;
        const r = document.querySelector(`[data-r="${campo}"]`);
        if (r && Number(r.value) !== estado.diseno[campo]) r.value = estado.diseno[campo];
        pintarVista();
        clearTimeout(reloj);
        reloj = setTimeout(guardarDiseno, 300);
    }

    function enlazarDiseno() {
        const cuerpo = el("dteCuerpo");
        cuerpo.querySelectorAll("input[data-r]").forEach(r => r.addEventListener("input", () => cambiarMedida(r.dataset.r, r.value)));
        cuerpo.querySelectorAll("button[data-m]").forEach(b => b.addEventListener("click", () => cambiarMedida(b.dataset.m, (estado.diseno[b.dataset.m] || LIMITES[b.dataset.m][0]) + Number(b.dataset.p))));
        cuerpo.querySelectorAll("button[data-o]").forEach(b => b.addEventListener("click", () => { estado.diseno.orientacion = b.dataset.o; guardarDiseno(); pintarDiseno(); }));
        cuerpo.querySelectorAll("input[data-c]").forEach(c => c.addEventListener("change", () => { estado.diseno[c.dataset.c] = c.checked; guardarDiseno(); pintarDiseno(); }));
        el("dteTextoExtra").addEventListener("input", e => {
            const tenia = estado.diseno.textoExtra.trim() !== "";
            estado.diseno.textoExtra = e.target.value;
            guardarDiseno();
            if (tenia !== (e.target.value.trim() !== "")) { const pos = e.target.selectionStart; pintarDiseno(); const nuevo = el("dteTextoExtra"); nuevo.focus(); nuevo.setSelectionRange(pos, pos); } else pintarVista();
        });
        el("dteSiguiente2").addEventListener("click", () => irA(2));
    }

    // ---- 3 · Mandar
    function pintarMandar() {
        const total = estado.lista.reduce((s, i) => s + i.cantidad, 0);
        el("dteCuerpo").innerHTML = `
            <div class="dte-vista" id="dteVista"><h3>Esto se manda</h3><div class="dte-vista-marco" id="dteVistaMarco"><div id="dteVistaEtiqueta" class="dte-vista-et"></div></div><div class="dte-vista-medida" id="dteVistaMedida"></div></div>
            <div class="dte-resumen"><div><strong>${total}</strong><span>etiqueta(s)</span></div><div><strong>${estado.lista.length}</strong><span>producto(s)</span></div><div><strong>${horizontal() ? "A lo largo" : "A lo ancho"}</strong><span>${PAPEL.nombre}</span></div></div>
            <button type="button" class="dte-prueba">Imprimir prueba (1 etiqueta)</button>
            <button type="button" class="dte-enviar" id="dteEnviar" ${total ? "" : "disabled"}>Mandar a la computadora del negocio</button>
            ${total ? "" : `<p class="dte-nota">Primero agrega productos a tu lista.</p>`}
            <p class="dte-nota">La computadora del negocio, con Nexo abierto y el interruptor "Esta computadora imprime lo que mandes del celular" prendido, saca un aviso con el botón Imprimir.</p>`;
        el("dteEnviar").addEventListener("click", enviar);
        el("dteCuerpo").querySelector(".dte-prueba").addEventListener("click", e => imprimirPrueba(e.currentTarget));
        pintarVista();
    }

    function disenoParaMandar() {
        const d = estado.diseno;
        return {
            anchoMm: PAPEL.anchoMm - 4, altoMm: 42, columnas: 1, margenMm: 0, espaciadoMm: 0,
            orientacion: d.orientacion, etiquetaLargoMm: d.etiquetaLargoMm,
            mostrarNombre: d.mostrarNombre, nombreTamano: d.nombreTamano,
            mostrarMarca: false, mostrarCategoria: false, mostrarNombreNegocio: false,
            mostrarLogo: Boolean(d.mostrarLogo && estado.logo), logoAnchoMm: d.logoAnchoMm,
            textoExtra: d.textoExtra, textoExtraTamano: d.textoExtraTamano,
            mostrarCodigoBarras: d.mostrarCodigoBarras, mostrarNumeroCodigo: d.mostrarNumeroCodigo,
            codigoAltoMm: d.codigoAltoMm, codigoLargoMm: d.codigoLargoMm > 0 ? d.codigoLargoMm : null,
            mostrarPrecio: d.mostrarPrecio, altoAuto: true
        };
    }

    async function mandarALaCola(lista, enviadoPor) {
        const r = await llamar("/etiquetas-cola", {
            method: "POST",
            body: JSON.stringify({
                productos: lista.map(i => ({ nombre: i.nombre, codigo: i.codigo, precio: i.precio })),
                items: lista.map((i, indice) => ({ indice, cantidad: i.cantidad })),
                diseno: disenoParaMandar(), papelNombre: PAPEL.nombre, enviadoPor
            })
        });
        if (!r || r.ok === false) throw new Error((r && r.error) || "No se pudo mandar.");
        return r;
    }

    // Una sola etiqueta con el diseño actual, para revisarla antes de mandar todas. La lista no se toca.
    async function imprimirPrueba(boton) {
        boton.disabled = true;
        try {
            await mandarALaCola([{ ...itemMuestra(), cantidad: 1 }], "Celular (prueba)");
            aviso("Prueba mandada a la computadora.");
        } catch (error) {
            aviso(error.message || "No se pudo mandar. Revisa tu internet.");
        }
        setTimeout(() => { boton.disabled = false; }, 3000);
    }

    async function enviar() {
        if (estado.enviando || !estado.lista.length) return;
        estado.enviando = true;
        const boton = el("dteEnviar");
        boton.disabled = true;
        boton.textContent = "Mandando…";
        try {
            const r = await mandarALaCola(estado.lista, "Celular");
            aviso(`Listo: ${r.total} etiqueta(s) mandadas.`);
            estado.lista = [];
            boton.textContent = "✓ Mandado";
            setTimeout(() => irA(0), 1400);
        } catch (error) {
            aviso(error.message || "No se pudo mandar. Revisa tu internet.");
            boton.disabled = false;
            boton.textContent = "Mandar a la computadora del negocio";
        } finally {
            estado.enviando = false;
        }
    }

    // ---------------------------------------------------------------- datos
    async function cargarDatos() {
        try {
            const [lista, negocio] = await Promise.all([llamar("/productos"), llamar("/negocio-actual").catch(() => null)]);
            if (Array.isArray(lista)) { estado.productos = lista; estado.cargado = true; }
            estado.logo = (negocio && negocio.negocio && negocio.negocio.logo) || "";
            estado.negocio = (negocio && negocio.negocio && negocio.negocio.nombre) || "";
        } catch (error) {
            estado.cargado = true;
        }
        if (el("dteCapa")?.classList.contains("abierta") && estado.tab === 0) pintarResultados();
        if (el("dteCapa")?.classList.contains("abierta") && estado.tab === 1) pintarDiseno();
    }

    // opciones.sinCodigo: desde "Imprimir codigos" de Mi mercancia. Deja en la lista los productos sin codigo de fabrica
    // (los que Nexo codifico, NX-...) para que se vean, se ajusten las cantidades y se manden a la cola como cualquier etiqueta.
    window.abrirEtiquetasDueno = async function (opciones = {}) {
        armar();
        el("dteCapa").classList.add("abierta");
        document.documentElement.classList.add("dte-abierta");
        if (!opciones.sinCodigo) { cargarDatos(); irA(estado.lista.length ? 1 : 0); return; }
        irA(0);
        await cargarDatos();
        const propios = estado.productos.filter(p => /^NX-/i.test(String(p.codigo || "")));
        if (!propios.length) { aviso("Todavía no tienes productos sin código. Agrega el primero con “Producto sin código”."); return; }
        propios.forEach(p => { if (!estado.lista.some(i => i.id === p.id)) agregar(p); });
        pintarProductos();
        aviso(propios.length === 1 ? "Listo: tu producto sin código" : `Listos: tus ${propios.length} productos sin código`);
    };
})();
