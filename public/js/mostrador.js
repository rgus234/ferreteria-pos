// Mostrador de precios: pantalla completa para un monitor junto a la caja. Se escanea un producto y sale su foto, nombre y precio en grande;
// con "+" se va armando una cuenta con su total. No cobra, no mueve inventario y no toca el punto de venta.
// Solo existe si el negocio tiene encendida la funcion "mostrador" (Nexo -> Funciones nuevas).
(function () {
    const CLAVE_MODO = "nexo_modo_mostrador";
    const CLAVE_AUTO = "nexo_mostrador_sumar_al_escanear";
    const REFRESCO_MS = 3 * 60 * 1000;

    let abierto = false;
    let productos = [];
    let porCodigo = new Map();
    let actual = null;
    let actualEtiqueta = null; // { kg, importe } cuando lo que se ve vino de una etiqueta de bascula
    let cuenta = [];
    let temporizador = null;
    let raiz = null;

    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const codigoNorm = c => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const plano = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const guardado = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
    const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };

    const precioDe = p => Number(p.precio_publico ?? p.precio ?? 0);
    const importeDe = c => c.importe ?? c.precio * c.cant;
    const kilos = n => `${Number(Number(n).toFixed(3))} kg`;
    const pedir = (ruta, opciones) => fetch(ruta, { headers: { "Content-Type": "application/json" }, ...(opciones || {}) }).then(r => r.json());

    async function cargarProductos() {
        try {
            const r = await fetch("/productos");
            if (!r.ok) return;
            const lista = await r.json();
            if (!Array.isArray(lista)) return;
            productos = lista;
            porCodigo = new Map();
            lista.forEach(p => {
                [p.codigo, ...(Array.isArray(p.codigos_relacionados) ? p.codigos_relacionados.map(c => c.codigo) : [])].forEach(c => {
                    const k = codigoNorm(c);
                    if (k && !porCodigo.has(k)) porCodigo.set(k, p);
                });
            });
            if (window.etiquetaBascula) window.etiquetaBascula.cargar(pedir);
            const n = raiz?.querySelector("#mosTotalProductos");
            if (n) n.textContent = `${lista.length} ${lista.length === 1 ? "producto" : "productos"}`;
        } catch (e) { /* se queda con lo que ya tenia */ }
    }

    function construir() {
        raiz = document.createElement("div");
        raiz.id = "mostrador";
        raiz.hidden = true;
        raiz.innerHTML = `
            <div class="mos-barra">
                <input id="mosEntrada" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Escanea un producto o escribe su nombre">
                <label class="mos-auto"><input id="mosAuto" type="checkbox"> Sumar al escanear</label>
                <span id="mosTotalProductos" class="mos-chico"></span>
                <button type="button" id="mosSalir" class="mos-salir" title="Salir del mostrador">Salir</button>
            </div>
            <div id="mosSugerencias" class="mos-sugerencias" hidden></div>
            <div id="mosEscena" class="mos-escena"></div>
            <button type="button" id="mosCarrito" class="mos-carrito" title="Ver la cuenta (F2)">
                <span class="mos-carrito-icono"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6"/><circle cx="9.5" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/></svg></span>
                <span id="mosCarritoCant">0</span>
                <strong id="mosCarritoTotal">$0.00</strong>
            </button>
            <aside id="mosPanel" class="mos-panel" hidden>
                <header><h2>Cuenta</h2><button type="button" id="mosCerrarPanel" aria-label="Cerrar">✕</button></header>
                <div id="mosLista" class="mos-lista"></div>
                <footer>
                    <div class="mos-total"><span>Total</span><strong id="mosPanelTotal">$0.00</strong></div>
                    <button type="button" id="mosNueva" class="mos-nueva">Nueva cuenta (F4)</button>
                </footer>
            </aside>`;
        document.body.appendChild(raiz);

        const entrada = raiz.querySelector("#mosEntrada");

        entrada.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); procesarEntrada(entrada.value); entrada.value = ""; ocultarSugerencias(); }
            else if (e.key === "Escape") { e.preventDefault(); entrada.value = ""; ocultarSugerencias(); limpiarActual(); }
            else if (e.key === "+" || (e.key === "Add")) { e.preventDefault(); if (!entrada.value) sumarActual(); }
        });
        entrada.addEventListener("keypress", e => e.stopPropagation());
        entrada.addEventListener("keyup", e => e.stopPropagation());
        entrada.addEventListener("input", () => sugerir(entrada.value));
        entrada.addEventListener("blur", () => setTimeout(() => { if (abierto && !document.querySelector(".eb-fondo, #altaEnCaja") && !raiz.querySelector("#mosPanel").contains(document.activeElement)) entrada.focus(); }, 120));

        raiz.querySelector("#mosAuto").checked = guardado(CLAVE_AUTO, "0") === "1";
        raiz.querySelector("#mosAuto").addEventListener("change", e => { guardar(CLAVE_AUTO, e.target.checked ? "1" : "0"); entrada.focus(); });
        raiz.querySelector("#mosSalir").addEventListener("click", () => cerrar(true));
        raiz.querySelector("#mosCarrito").addEventListener("click", () => alternarPanel());
        raiz.querySelector("#mosCerrarPanel").addEventListener("click", () => alternarPanel(false));
        raiz.querySelector("#mosNueva").addEventListener("click", nuevaCuenta);
        raiz.querySelector("#mosEscena").addEventListener("click", e => {
            if (e.target.closest("#mosSumar")) sumarActual();
            const agregar = e.target.closest("#mosAgregar");
            if (agregar) altaRapida(agregar.dataset.codigo);
        });
        raiz.querySelector("#mosLista").addEventListener("click", e => {
            const b = e.target.closest("button[data-acc]");
            if (!b) return;
            const i = Number(b.dataset.i);
            if (b.dataset.acc === "mas") cuenta[i].cant += 1;
            if (b.dataset.acc === "menos") cuenta[i].cant -= 1;
            if (b.dataset.acc === "quitar" || cuenta[i].cant <= 0) cuenta.splice(i, 1);
            pintarCuenta();
        });
        raiz.querySelector("#mosSugerencias").addEventListener("mousedown", e => {
            const b = e.target.closest("button[data-id]");
            if (!b) return;
            e.preventDefault();
            mostrar(productos.find(p => String(p.id) === b.dataset.id));
            entrada.value = "";
            ocultarSugerencias();
        });

        // Todo lo que se teclee aqui NO debe llegar al punto de venta que esta debajo.
        window.addEventListener("keydown", e => {
            if (!abierto || document.querySelector(".eb-fondo, #altaEnCaja")) return; // las ventanas de etiqueta y de alta rapida usan su propio teclado
            if (e.target !== entrada) {
                if (e.key === "F2") { e.preventDefault(); alternarPanel(); }
                else if (e.key === "F4") { e.preventDefault(); nuevaCuenta(); }
                else if (e.key === "+" || e.key === "Add") { e.preventDefault(); sumarActual(); }
                e.stopPropagation();
                if (e.key.length === 1) entrada.focus();
            } else if (e.key === "F2") { e.preventDefault(); alternarPanel(); }
            else if (e.key === "F4") { e.preventDefault(); nuevaCuenta(); }
        }, true);

        pintarEscena();
    }

    function procesarEntrada(texto) {
        const t = String(texto || "").trim();
        if (!t) return;
        const p = porCodigo.get(codigoNorm(t));

        if (p) {
            sonido(true);
            mostrar(p);
            if (raiz.querySelector("#mosAuto").checked) sumarActual();
            return;
        }

        // Etiqueta de la bascula (codigo de 13 digitos que empieza con 2): foto, monto y directo a la cuenta.
        const etiqueta = window.etiquetaBascula && window.etiquetaBascula.leer(t);
        if (etiqueta) { procesarEtiqueta(etiqueta); return; }

        if (/^\d{6,}$/.test(t)) { actual = { desconocido: t }; sonido(false); pintarEscena(); if (solo()) altaRapida(t); return; }

        const r = buscar(t);
        if (r.length) { sonido(true); mostrar(r[0]); } else { actual = { desconocido: t }; sonido(false); pintarEscena(); }
    }

    // "Solo lo necesario": el codigo que no esta abre la misma alta rapida de la caja (js/alta-en-caja.js), sin salir de esta pantalla.
    async function altaRapida(codigo) {
        if (!window.abrirAltaEnCaja || document.getElementById("altaEnCaja")) return;
        let catalogo = null;
        try { catalogo = (await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(codigo)}`)).producto || null; } catch (e) { /* sin ficha de catalogo */ }
        // Mientras se consultaba pudieron escanear otra cosa o salir.
        if (!abierto || actual?.desconocido !== codigo || document.getElementById("altaEnCaja")) return;

        const sumar = p => { mostrar(p); if (raiz.querySelector("#mosAuto").checked) sumarActual(); };
        await window.abrirAltaEnCaja(codigo, catalogo, {
            boton: "Guardar",
            listo: "Producto guardado.",
            productos: () => productos,
            async pedir(url, opciones) {
                const r = await fetch(url, opciones);
                return { status: r.status, datos: await r.json().catch(() => ({})) };
            },
            cobrar(p) {
                const nuevo = { ...p, codigo, precio_publico: p.precio };
                productos.push(nuevo);
                porCodigo.set(codigoNorm(codigo), nuevo);
                if (typeof todosProductos !== "undefined" && Array.isArray(todosProductos)) todosProductos.push(nuevo);
                sumar(nuevo);
            },
            rapido: (nombre, precio) => sumar({ id: -Date.now(), nombre, precio }),
            cerrar: () => raiz.querySelector("#mosEntrada").focus()
        });
    }

    async function procesarEtiqueta(lec) {
        const conocida = window.etiquetaBascula.buscar(lec);
        let producto = conocida ? productos.find(x => Number(x.id) === conocida.productoId) : null;
        let formato = conocida && producto ? conocida.formato : "";

        if (!producto) {
            const r = await window.etiquetaBascula.preguntar({ lec, productos, precioDe, pedir });
            raiz.querySelector("#mosEntrada").focus();
            if (!r) return;
            producto = r.producto;
            formato = r.formato;
        }

        const c = window.etiquetaBascula.calcular(formato, lec.valor, precioDe(producto));
        if (!(c.importe > 0)) { actual = { desconocido: lec.codigo }; sonido(false); pintarEscena(); return; }

        sonido(true);
        mostrar(producto, c);
        cuenta.push({ id: producto.id, nombre: producto.nombre, precio: precioDe(producto), cant: 1, kg: c.kg, importe: c.importe, etiqueta: true });
        pintarCuenta();
        const b = raiz.querySelector("#mosCarrito");
        b.classList.remove("mos-pulso"); void b.offsetWidth; b.classList.add("mos-pulso");
    }

    function buscar(texto) {
        const tokens = plano(texto).split(/\s+/).filter(Boolean);
        if (!tokens.length) return [];
        return productos.filter(p => { const base = plano(`${p.nombre} ${p.marca || ""}`); return tokens.every(t => base.includes(t)); }).slice(0, 6);
    }

    function sugerir(texto) {
        const caja = raiz.querySelector("#mosSugerencias");
        const t = String(texto || "").trim();
        if (t.length < 2 || /^\d+$/.test(t)) { ocultarSugerencias(); return; }
        const r = buscar(t);
        if (!r.length) { ocultarSugerencias(); return; }
        caja.innerHTML = r.map(p => `<button type="button" data-id="${esc(p.id)}"><span>${esc(p.nombre)}</span><strong>${dinero(precioDe(p))}</strong></button>`).join("");
        caja.hidden = false;
    }

    function ocultarSugerencias() { raiz.querySelector("#mosSugerencias").hidden = true; }

    function limpiarActual() { actual = null; actualEtiqueta = null; pintarEscena(); }

    async function mostrar(p, etiqueta) {
        if (!p) return;
        actual = p;
        actualEtiqueta = etiqueta || null;
        pintarEscena();
        if (!p.imagenUrl && p.codigo && !p.__fotoBuscada) {
            p.__fotoBuscada = true;
            try {
                const r = await fetch(`/explorar-nexo/foto/${encodeURIComponent(codigoNorm(p.codigo))}`);
                const d = r.ok ? await r.json() : null;
                if (d?.url) { p.imagenUrl = d.url; if (actual === p) pintarEscena(); }
            } catch (e) { /* sin foto */ }
        }
    }

    // En un negocio con "Solo lo necesario" lo que no se conoce se puede dar de alta ahi mismo.
    function solo() { return document.body.classList.contains("solo-mostrador"); }

    // Pitido corto: agudo al encontrar, grave si no existe. Solo en "Solo lo necesario" (no cambia el mostrador de los demas).
    function sonido(bien) {
        if (!solo()) return;
        try {
            const ctx = (sonido.ctx = sonido.ctx || new (window.AudioContext || window.webkitAudioContext)());
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = bien ? 880 : 220; o.type = "sine"; g.gain.value = .08;
            o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (bien ? .09 : .22));
        } catch (e) { /* sin audio */ }
    }

    function pintarEscena() {
        const e = raiz.querySelector("#mosEscena");

        if (!actual) {
            e.innerHTML = `<div class="mos-vacio"><div class="mos-vacio-icono"><svg viewBox="0 0 120 60" aria-hidden="true"><g class="mos-barras"><rect x="4" y="4" width="3" height="52" rx=".6"/><rect x="10" y="4" width="1.5" height="52" rx=".6"/><rect x="14" y="4" width="5" height="52" rx=".6"/><rect x="22" y="4" width="2" height="52" rx=".6"/><rect x="27" y="4" width="1.5" height="52" rx=".6"/><rect x="32" y="4" width="4" height="52" rx=".6"/><rect x="40" y="4" width="1.5" height="52" rx=".6"/><rect x="45" y="4" width="3" height="52" rx=".6"/><rect x="52" y="4" width="1.5" height="52" rx=".6"/><rect x="57" y="4" width="5" height="52" rx=".6"/><rect x="65" y="4" width="2" height="52" rx=".6"/><rect x="70" y="4" width="1.5" height="52" rx=".6"/><rect x="75" y="4" width="4" height="52" rx=".6"/><rect x="83" y="4" width="2" height="52" rx=".6"/><rect x="88" y="4" width="1.5" height="52" rx=".6"/><rect x="93" y="4" width="5" height="52" rx=".6"/><rect x="101" y="4" width="2" height="52" rx=".6"/><rect x="106" y="4" width="3" height="52" rx=".6"/><rect x="112" y="4" width="1.5" height="52" rx=".6"/></g><rect class="mos-laser" x="0" y="28" width="120" height="2.4" rx="1.2"/></svg></div><h1>Pasa el producto por el lector</h1><p>Verás su foto y su precio aquí.</p></div>`;
            return;
        }

        if (actual.desconocido) {
            e.innerHTML = `<div class="mos-vacio mos-desconocido"><h1>${solo() ? "No lo tengo registrado" : "Producto no registrado"}</h1><p>El código <strong>${esc(actual.desconocido)}</strong> no está en el inventario.</p>${solo() && window.nexoMiMercancia ? `<button type="button" id="mosAgregar" class="mos-agregar" data-codigo="${esc(actual.desconocido)}">Agregarlo ahora</button>` : "<p>Avisa al encargado.</p>"}</div>`;
            return;
        }

        const p = actual;
        const porKg = /kilo|kg|granel/i.test(String(p.unidad_venta || ""));
        const foto = p.imagenUrl ? `<img src="${esc(p.imagenUrl)}" alt="">` : `<div class="mos-sinfoto">${esc((p.nombre || "?").trim().charAt(0).toUpperCase())}</div>`;
        const dentro = cuenta.find(c => c.id === p.id);

        e.innerHTML = `
            <div class="mos-foto">${foto}</div>
            <div class="mos-datos">
                <div class="mos-nombre">${esc(p.nombre)}</div>
                ${p.marca || p.presentacion_compra ? `<div class="mos-sub">${esc([p.marca, p.presentacion_compra].filter(Boolean).join(" · "))}</div>` : ""}
                ${actualEtiqueta
                    ? `<div class="mos-precio">${dinero(actualEtiqueta.importe)}${actualEtiqueta.kg ? `<small> · ${kilos(actualEtiqueta.kg)}</small>` : ""}</div><div class="mos-sub mos-sumado">✓ Ya está en la cuenta</div>`
                    : `<div class="mos-precio">${dinero(precioDe(p))}${porKg ? `<small> / kg</small>` : ""}</div>
                <button type="button" id="mosSumar" class="mos-sumar">+ Sumar a la cuenta${dentro ? ` <span>(ya hay ${dentro.cant})</span>` : ""}</button>`}
            </div>`;
    }

    function sumarActual() {
        if (!actual || actual.desconocido) return;
        const ya = cuenta.find(c => c.id === actual.id);
        if (ya) ya.cant += 1; else cuenta.push({ id: actual.id, nombre: actual.nombre, precio: precioDe(actual), cant: 1 });
        pintarCuenta();
        pintarEscena();
        const b = raiz.querySelector("#mosCarrito");
        b.classList.remove("mos-pulso"); void b.offsetWidth; b.classList.add("mos-pulso");
    }

    function pintarCuenta() {
        const total = cuenta.reduce((s, c) => s + Math.round(importeDe(c) * 100), 0) / 100;
        const piezas = cuenta.reduce((s, c) => s + c.cant, 0);
        raiz.querySelector("#mosCarritoCant").textContent = piezas;
        raiz.querySelector("#mosCarrito").classList.toggle("mos-vacio-carrito", piezas === 0);
        raiz.querySelector("#mosCarritoTotal").textContent = dinero(total);
        raiz.querySelector("#mosPanelTotal").textContent = dinero(total);
        raiz.querySelector("#mosLista").innerHTML = cuenta.length
            ? cuenta.map((c, i) => `<div class="mos-fila"><div class="mos-fila-nombre">${esc(c.nombre)}<small>${c.etiqueta ? (c.kg ? `${kilos(c.kg)} × ${dinero(c.precio)} el kilo` : "Etiqueta de báscula") : `${dinero(c.precio)} c/u`}</small></div><div class="mos-fila-cant">${c.etiqueta ? "" : `<button type="button" data-acc="menos" data-i="${i}">−</button><b>${c.cant}</b><button type="button" data-acc="mas" data-i="${i}">+</button>`}</div><div class="mos-fila-importe">${dinero(importeDe(c))}</div><button type="button" class="mos-quitar" data-acc="quitar" data-i="${i}" aria-label="Quitar">✕</button></div>`).join("")
            : `<p class="mos-lista-vacia">Todavía no hay productos en la cuenta.</p>`;
    }

    function alternarPanel(forzar) {
        const p = raiz.querySelector("#mosPanel");
        p.hidden = typeof forzar === "boolean" ? !forzar : !p.hidden;
        // Con la cuenta abierta la escena se acomoda (foto arriba, precio abajo) para que el panel no tape el precio.
        raiz.classList.toggle("con-panel", !p.hidden);
        raiz.classList.remove("mos-reacomoda");
        void raiz.offsetWidth;
        raiz.classList.add("mos-reacomoda");
        clearTimeout(alternarPanel.t);
        alternarPanel.t = setTimeout(() => raiz.classList.remove("mos-reacomoda"), 450);
        raiz.querySelector("#mosEntrada").focus();
    }

    function nuevaCuenta() {
        cuenta = [];
        actual = null;
        actualEtiqueta = null;
        pintarCuenta();
        pintarEscena();
        raiz.querySelector("#mosEntrada").focus();
    }

    async function abrir() {
        if (abierto) return;
        if (!raiz) construir();
        abierto = true;
        guardar(CLAVE_MODO, "1");
        raiz.hidden = false;
        document.documentElement.classList.add("mostrador-abierto");
        pintarCuenta();
        await cargarProductos();
        temporizador = setInterval(cargarProductos, REFRESCO_MS);
        raiz.querySelector("#mosEntrada").focus();
        pintarChip();
    }

    function cerrar(salir) {
        if (!abierto) return;
        abierto = false;
        if (salir) guardar(CLAVE_MODO, "0");
        clearInterval(temporizador);
        raiz.hidden = true;
        document.documentElement.classList.remove("mostrador-abierto");
        pintarChip();
    }

    // Boton chico para entrar al modo (solo si la funcion esta encendida). Un equipo que ya quedo como mostrador abre solo al iniciar.
    function pintarChip() {
        let chip = document.getElementById("mosChip");
        const activa = typeof window.funcionBeta === "function" && window.funcionBeta("mostrador");

        if (!activa || abierto) { if (chip) chip.hidden = true; return; }

        if (!chip) {
            chip = document.createElement("button");
            chip.id = "mosChip";
            chip.type = "button";
            chip.className = "mos-chip";
            chip.textContent = "Mostrador de precios";
            chip.addEventListener("click", abrir);
            document.body.appendChild(chip);
        }

        chip.hidden = false;

        // Vive dentro del pie de la barra lateral (arriba de "Con la tecnologia de Nexo"), no flotando encima de el.
        const pie = document.querySelector(".sidebar-footer");
        if (pie && chip.parentElement !== pie) pie.insertBefore(chip, pie.firstChild);
    }

    // La computadora de un negocio con "Solo lo necesario" prende directo en el mostrador, listo para escanear.
    const conSesion = () => typeof usuarioActual !== "undefined" && Boolean(usuarioActual);
    const alPrender = setInterval(() => {
        if (window.innerWidth < 900 || !conSesion() || !window.funcionBeta?.("solo_mostrador") || !window.funcionBeta("mostrador")) return;
        clearInterval(alPrender);
        abrir();
    }, 300);

    function alCambiarFunciones() {
        pintarChip();
        if (typeof window.funcionBeta === "function" && window.funcionBeta("mostrador") && guardado(CLAVE_MODO, "0") === "1") abrir();
        else if (abierto && !window.funcionBeta?.("mostrador")) cerrar(true);
    }

    // Escanear desde otra pantalla (Recargas, Inicio...) brinca al mostrador con ese producto. Se sabe que fue el lector
    // porque "teclea" todo de corrido y termina con Enter; una persona no escribe tan rapido.
    let rafaga = "", ultimaTecla = 0, campo = null, valorAntes = "";

    // Donde el lector ya sirve para otra cosa no se brinca: Mi mercancia, ventanas abiertas y campos de codigo.
    function lectorOcupado() {
        if (document.getElementById("mmScan")?.offsetParent) return true;
        if ([...document.querySelectorAll('.eb-fondo, #altaEnCaja, [aria-modal="true"]')].some(v => v.getClientRects().length)) return true;
        const f = document.activeElement;
        return Boolean(f && f.matches("input, textarea") && /scan|escan|c[oó]digo/i.test(`${f.id} ${f.name} ${f.placeholder}`));
    }

    window.addEventListener("keydown", e => {
        if (abierto || !conSesion() || !solo() || !window.funcionBeta?.("mostrador")) return;
        const ahora = e.timeStamp;
        if (ahora - ultimaTecla > 60) rafaga = "";
        ultimaTecla = ahora;

        if (e.key === "Enter") {
            const codigo = rafaga;
            rafaga = "";
            // Solo codigos de producto: el de un recibo de luz o de telefono es mas largo y se queda en Recargas.
            const deProducto = porCodigo.has(codigoNorm(codigo)) || /^(\d{8}|\d{12,13}|NX-?\w+)$/i.test(codigo);
            if (codigo.length < 6 || !deProducto || lectorOcupado()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            if (campo) { campo.value = valorAntes; campo.dispatchEvent(new Event("input", { bubbles: true })); campo.blur(); }
            abrir().then(() => procesarEntrada(codigo));
            return;
        }

        if (e.key.length !== 1) return;
        if (!rafaga) {
            campo = e.target.matches?.("input, textarea") ? e.target : null;
            valorAntes = campo ? campo.value : "";
        }
        rafaga += e.key;
    }, true);

    // Para que el menu y el inicio sencillo (solo-mostrador.js) lo puedan abrir.
    // Un codigo que llega del celular usado como escaner (escaner-remoto.js) entra como si se hubiera escrito y dado Enter.
    window.nexoMostrador = { abrir, cerrar: () => cerrar(true), estaAbierto: () => abierto, recibirCodigo: codigo => { if (!abierto) return false; procesarEntrada(codigo); return true; } };

    document.addEventListener("nexo-funciones-beta", alCambiarFunciones);
    // La barra lateral se arma despues de cargar: se vuelve a acomodar el boton cuando ya existe su pie.
    window.addEventListener("load", () => { setTimeout(pintarChip, 800); setTimeout(pintarChip, 3000); });
    document.addEventListener("keydown", e => { if (e.ctrlKey && e.altKey && (e.key === "m" || e.key === "M") && window.funcionBeta?.("mostrador")) { e.preventDefault(); abierto ? cerrar(true) : abrir(); } });
})();
