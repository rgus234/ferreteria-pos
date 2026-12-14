// Catalogo tactil para el cliente, sobre la pantalla del cliente. El servidor (?cliente=1) solo le manda nombre,
// marca, foto, precio al publico y si hay: nada de costos, proveedores ni cuantas piezas quedan.
(function () {
    const LOGOS = ["truper", "pretul", "foset", "volteck", "fiero", "hermex", "klintek", "pintolux"];
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = v => "$" + Number(v).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plano = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const slug = v => plano(v).replace(/[^a-z0-9]+/g, "-").replace(/-+$/g, "");

    let viendo = null;
    function avisar(interes) {
        fetch("/pantalla-cliente/viendo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ articulo: viendo, interes: interes === true }) }).catch(() => {});
    }
    const meInteresa = `<button type="button" class="cc-interesa" data-interesa>Me interesa</button>`;
    let inicio = null, lista = null, pintura = null, turno = 0, espera = null, ultimo = 0, sostener = null;
    const raiz = () => document.getElementById("catalogoCliente");
    const zona = id => raiz().querySelector("#" + id);

    async function pedir(ruta) {
        try {
            const r = await fetch(ruta);
            const j = await r.json();
            return r.ok && j.ok ? j : null;
        } catch (error) { return null; }
    }

    const precio = v => v ? `<strong>${dinero(v)}</strong>` : `<strong class="cc-pregunta">Pregunta el precio</strong>`;
    const hay = si => `<em class="${si ? "cc-si" : "cc-no"}">${si ? "Disponible" : "Sobre pedido"}</em>`;
    const imagen = (marca, extra) => {
        const logo = LOGOS.find(l => plano(marca) === l);
        return logo ? `<img src="/img/catalogos/logos/${logo}.png?v=1" alt="${esc(marca)}">` : `<b>${esc(marca)}</b>${extra || ""}`;
    };

    async function abrir(alSalir) {
        if (raiz()) return true;
        if (!inicio) inicio = await pedir("/catalogos-tienda/inicio?cliente=1");
        if (!inicio?.marcas?.length) return false;   // sin catalogo (otro giro): la pantalla se queda como estaba
        if (raiz()) return true;
        const div = document.createElement("div");
        div.id = "catalogoCliente";
        div.innerHTML = `<header><button type="button" data-inicio>${esc(inicio.negocio || "Catálogo")}</button><span>Toca para ver los productos</span><button type="button" id="ccSalir" aria-label="Salir (mantén presionado)">✕</button></header>
            <main id="ccContenido"></main><div id="ccFicha" hidden></div>`;
        document.body.appendChild(div);
        div.addEventListener("click", alTocar);
        for (const evento of ["pointerdown", "touchstart", "wheel", "keydown"]) div.addEventListener(evento, () => { ultimo = Date.now(); }, { passive: true });
        // Para salir hay que dejar presionado: un cliente no lo cierra sin querer.
        const salir = div.querySelector("#ccSalir");
        salir.onpointerdown = () => { sostener = setTimeout(() => { cerrar(); alSalir?.(); }, 1500); };
        salir.onpointerup = salir.onpointerleave = salir.onpointercancel = () => clearTimeout(sostener);
        ultimo = Date.now();
        verInicio();
        return true;
    }

    function cerrar() { clearTimeout(espera); turno++; raiz()?.remove(); lista = null; if (viendo) { viendo = null; avisar(); } }

    function cerrarFicha() {
        const f = zona("ccFicha");
        f.hidden = true; f.innerHTML = "";
    }

    function verInicio() {
        turno++; lista = null; cerrarFicha();
        zona("ccContenido").innerHTML = `
            <input id="ccBusca" class="cc-busca" placeholder="¿Qué estás buscando?" autocomplete="off" spellcheck="false" inputmode="search">
            <div id="ccZona"><div class="cc-marcas">${inicio.marcas.map(m => `<button type="button" data-marca="${esc(m.marca)}">${imagen(m.marca)}${m.marca === "PintoLux" ? "<span>Ver colores</span>" : ""}</button>`).join("")}</div></div>`;
        zona("ccContenido").scrollTop = 0;
        zona("ccBusca").oninput = e => {
            clearTimeout(espera);
            const q = e.target.value.trim();
            espera = setTimeout(() => {
                if (q.length < 2) return q ? null : verInicio();
                lista = { marca: "", q, depto: "", pagina: 1, items: [] };
                cargar();
            }, 250);
        };
    }

    function abrirMarca(marca) {
        lista = { marca, q: "", depto: "", pagina: 1, items: [] };
        zona("ccContenido").innerHTML = `<div class="cc-migas"><button type="button" data-inicio>‹ Regresar</button><h2>${esc(marca)}</h2></div><div id="ccZona"></div>`;
        zona("ccContenido").scrollTop = 0;
        cargar();
    }

    async function cargar() {
        const mio = ++turno;
        const p = new URLSearchParams({ cliente: 1, q: lista.q, marca: lista.marca, depto: lista.depto, pagina: lista.pagina });
        const r = await pedir("/catalogos-tienda/productos?" + p);
        if (mio !== turno || !raiz() || !r) return;
        lista.items = lista.pagina === 1 ? r.items : [...lista.items, ...r.items];
        cerrarFicha();
        const deptos = r.departamentos.length ? [{ nombre: "" }, ...r.departamentos] : [];
        zona("ccZona").innerHTML = `
            <div class="cc-chips">${deptos.map(d => `<button type="button" class="${d.nombre === lista.depto ? "on" : ""}" data-depto="${esc(d.nombre)}">${esc(d.nombre || "Todo")}</button>`).join("")}</div>
            <div class="cc-rejilla">${lista.items.map((x, i) => `<button type="button" class="cc-tarjeta" data-producto="${i}">
                <span class="cc-foto">${x.foto ? `<img src="${esc(x.foto)}" alt="" loading="lazy">` : "<i>📦</i>"}</span>
                <span class="cc-nombre">${esc(x.nombre)}</span><small>${esc(x.marca)}</small>${precio(x.precio)}${hay(x.disponible)}</button>`).join("")
                || `<p class="cc-nada">No encontramos eso. Pregunta en el mostrador.</p>`}</div>
            ${lista.items.length < r.total ? `<button type="button" class="cc-mas" data-mas>Ver más</button>` : ""}`;
    }

    function ficha(html) {
        const f = zona("ccFicha");
        f.hidden = false;
        f.innerHTML = `<article><button type="button" class="cc-x" data-cerrar-ficha>✕</button>${html}</article>`;
    }

    function verProducto(i) {
        const x = lista.items[i];
        ficha(`<div class="cc-grande">${x.foto ? `<img src="${esc(x.foto.replace("mini=1&", ""))}" alt="">` : "<i>📦</i>"}</div>
            <div class="cc-datos"><h1>${esc(x.nombre)}</h1><span>${esc(x.marca)}${x.codigo ? " · Código " + esc(x.codigo) : ""}</span>${precio(x.precio)}${hay(x.disponible)}${meInteresa}</div>`);
        viendo = { codigo: x.codigo, nombre: x.nombre, marca: x.marca, foto: x.foto, precio: x.precio, disponible: x.disponible };
        avisar();
    }

    async function abrirPintura() {
        const mio = ++turno;
        lista = null;
        zona("ccContenido").innerHTML = `<div class="cc-migas"><button type="button" data-inicio>‹ Regresar</button><h2>Pintura PintoLux</h2></div><div id="ccZona"></div>`;
        zona("ccContenido").scrollTop = 0;
        const r = await pedir("/catalogos-tienda/pintura?cliente=1");
        if (mio !== turno || !raiz() || !r) return;
        pintura = { lineas: r.lineas, linea: 0 };
        verColores();
    }

    function verColores() {
        const l = pintura.lineas[pintura.linea];
        zona("ccZona").innerHTML = `
            <div class="cc-chips cc-lineas">${pintura.lineas.map((x, i) => `<button type="button" class="${i === pintura.linea ? "on" : ""}" data-linea="${i}"><img src="/img/catalogos/logos/linea-${slug(x.linea)}.png?v=1" alt="${esc(x.linea)}"></button>`).join("")}</div>
            <div class="cc-rejilla">${l.colores.map((c, i) => `<button type="button" class="cc-tarjeta" data-color="${i}">
                <span class="cc-bote"><img src="${esc(l.foto)}" alt="" loading="lazy"><i style="background:${esc(c.hex)}"></i></span>
                <b>${esc(c.clave)}</b><span class="cc-nombre">${esc(c.nombre)}${c.acabado ? " · " + esc(c.acabado) : ""}</span>${hay(c.medidas.some(m => m.disponible))}</button>`).join("")}</div>`;
    }

    function medidaElegida(l, c, m) {
        viendo = { codigo: m.codigo, nombre: `Pintura ${l.linea} ${c.nombre} ${c.clave}`, marca: "PintoLux", foto: l.foto, color: c.hex, clave: c.clave,
            medida: m.medida, precio: m.precio, disponible: m.disponible };
        avisar();
    }

    function verColor(i) {
        const l = pintura.lineas[pintura.linea], c = l.colores[i];
        const primera = Math.max(0, c.medidas.findIndex(m => m.disponible));
        ficha(`<div class="cc-grande cc-bote"><img src="${esc(l.foto)}" alt=""><i style="background:${esc(c.hex)}"></i></div>
            <div class="cc-datos"><h1>${esc(c.clave)}</h1><span>${esc(c.nombre)} · ${esc(l.linea)}${c.acabado ? " · " + esc(c.acabado) : ""}</span>
            <ul>${c.medidas.map((m, j) => `<li class="${j === primera ? "on" : ""}" data-medida="${i}:${j}"><b>${esc(m.medida)}</b>${hay(m.disponible)}${precio(m.precio)}</li>`).join("")}</ul>${meInteresa}</div>`);
        medidaElegida(l, c, c.medidas[primera]);
    }

    function alTocar(e) {
        ultimo = Date.now();
        if (e.target.id === "ccFicha") return cerrarFicha();
        const renglon = e.target.closest("[data-medida]");
        if (renglon) {
            const [i, j] = renglon.dataset.medida.split(":").map(Number);
            renglon.parentElement.querySelectorAll("li").forEach(x => x.classList.toggle("on", x === renglon));
            const boton = raiz().querySelector("[data-interesa]");
            boton.disabled = false; boton.textContent = "Me interesa";
            const l = pintura.lineas[pintura.linea];
            return medidaElegida(l, l.colores[i], l.colores[i].medidas[j]);
        }
        const b = e.target.closest("button");
        if (!b) return;
        const d = b.dataset;
        if (d.interesa !== undefined) { avisar(true); b.disabled = true; b.textContent = "✓ Ya avisamos en el mostrador"; return; }
        if (d.inicio !== undefined) return verInicio();
        if (d.cerrarFicha !== undefined) return cerrarFicha();
        if (d.marca) return d.marca === "PintoLux" ? abrirPintura() : abrirMarca(d.marca);
        if (d.depto !== undefined) { lista.depto = d.depto; lista.pagina = 1; return cargar(); }
        if (d.mas !== undefined) { lista.pagina++; return cargar(); }
        if (d.producto !== undefined) return verProducto(Number(d.producto));
        if (d.linea !== undefined) { pintura.linea = Number(d.linea); return verColores(); }
        if (d.color !== undefined) return verColor(Number(d.color));
    }

    window.catalogoCliente = {
        abrir, cerrar,
        abierto: () => Boolean(raiz()),
        // Cuanto lleva el cliente sin tocar la pantalla.
        quieto: ms => Date.now() - ultimo > ms,
        regresar: () => { if (raiz()) { verInicio(); ultimo = Date.now(); } }
    };
})();
