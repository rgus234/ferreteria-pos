// Pantalla para la tele: el negocio decide que proyectar (lista de precios, oferta, recargas, avisos), lo diseña
// (titulos, letra, colores, textos y fotos que se arrastran) y lo pone en una ventana aparte para la tele,
// mientras la caja sigue vendiendo. El diseño se guarda en el servidor (/pantalla-tele); precios de /productos.
(function () {
    "use strict";

    const TIPOS = { precios: ["🏷️", "Lista de precios"], oferta: ["⭐", "Oferta"], recargas: ["📱", "Recargas"], aviso: ["📣", "Aviso o anuncio"] };
    const TEMAS = { clasico: ["Clásico", "#fffaf2", "#2a1d17", "#8e1b1b"], pizarra: ["Pizarrón", "#17201d", "#f4f1e8", "#f2c14e"], limpio: ["Limpio", "#ffffff", "#14181f", "#1853b3"], noche: ["Noche", "#0e1116", "#ffffff", "#ffb703"], campo: ["Campo", "#0f3d27", "#f3fbf5", "#ffd166"] };
    const LETRAS = { moderna: ["'Segoe UI',system-ui,sans-serif", "Moderna"], elegante: ["Georgia,'Times New Roman',serif", "Elegante"], fuerte: ["Impact,'Arial Narrow Bold',sans-serif", "Fuerte"], mano: ["'Segoe Print','Comic Sans MS',cursive", "A mano"] };
    const COMPANIAS = [["Telcel", "T", "#0a6dd8", "#fff"], ["Movistar", "M", "#0b9b3a", "#fff"], ["AT&T", "A", "#00a3e0", "#fff"], ["Unefon", "U", "#f2c200", "#1f1700"], ["Bait", "B", "#ffb800", "#1f1700"], ["Virgin", "V", "#d4112a", "#fff"]];
    const POR_HOJA = 20; // renglones (productos y categorias) que caben en una hoja de precios

    let diseno = null, productos = [], hojaSel = 0, elSel = -1, reloj = null, turno = null, refresco = null, ventana = null, busca = "";

    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
    const negocio = () => (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};
    const avisar = (texto, tipo) => { if (typeof alertaPOS === "function") alertaPOS(texto, "Pantalla", tipo || "alerta"); else alert(texto); };
    const precioDe = p => Number(p.precio_publico) > 0 ? Number(p.precio_publico) : Number(p.precio) || 0;
    const porKilo = p => /^(kg|kilo)/i.test(p.unidad_venta || "");
    const producto = id => productos.find(p => p.id === id);
    const hoja = () => diseno.hojas[hojaSel];

    const nueva = tipo => ({
        id: Date.now() + Math.floor(Math.random() * 1000), tipo, ver: true, seg: 10, tema: "clasico", letra: "elegante", fondo: "",
        titulo: { precios: "Precios de hoy", oferta: "Oferta de hoy", recargas: "Haz tu recarga aquí", aviso: "Tu anuncio aquí" }[tipo],
        sub: tipo === "aviso" ? "Escribe lo que quieras" : "", elementos: [], productos: [], productoId: 0, precio: ""
    });
    const inicial = () => ({ cinta: "Aceptamos tarjeta  •  Pregunta por nuestras ofertas", verCinta: true, verLogo: true, hojas: [nueva("precios")] });

    // ---------- datos ----------
    async function cargarProductos() {
        const respuesta = await fetch("/productos");
        const datos = await respuesta.json();
        if (!respuesta.ok) throw new Error(datos.error || "No se pudieron leer los productos");
        const lista = Array.isArray(datos) ? datos : datos.productos || [];
        productos = lista.filter(p => p.visible_pos !== false && precioDe(p) > 0)
            .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    }

    function guardar() {
        clearTimeout(reloj);
        estadoGuardado("Guardando…");
        reloj = setTimeout(async () => {
            reloj = null;
            try {
                const r = await fetch("/pantalla-tele", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ diseno }) });
                const d = await r.json().catch(() => ({}));
                if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo guardar.");
                estadoGuardado("Guardado");
            } catch (error) {
                estadoGuardado("Sin guardar: " + error.message);
            }
        }, 900);
    }
    function estadoGuardado(texto) { const e = $("tvEstado"); if (e) e.textContent = texto; }

    // ---------- dibujo de una hoja ----------
    function renglonesDePrecios(h) {
        const elegidos = h.productos.map(producto).filter(Boolean);
        const grupos = new Map();
        elegidos.forEach(p => { const g = p.categoria || "Otros"; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(p); });
        const renglones = [];
        [...grupos.entries()].forEach(([nombre, lista]) => { if (grupos.size > 1 || nombre !== "Otros") renglones.push({ titulo: nombre }); lista.forEach(p => renglones.push({ p })); });
        return renglones;
    }
    function paginas(h) {
        if (h.tipo !== "precios") return [null];
        const todos = renglonesDePrecios(h), partes = [];
        for (let i = 0; i < todos.length; i += POR_HOJA) partes.push(todos.slice(i, i + POR_HOJA));
        return partes.length ? partes : [[]];
    }

    function cuerpo(h, parte) {
        const titulo = `<h1 class="tv-titulo">${esc(h.titulo)}</h1>${h.sub ? `<p class="tv-sub">${esc(h.sub)}</p>` : ""}`;
        if (h.tipo === "precios") {
            if (!parte.length) return `<div class="tv-centro">${titulo}<div class="tv-sub">Escoge los productos que quieres mostrar</div></div>`;
            const columnas = parte.length <= 10 ? 1 : 2;
            const alto = Math.ceil(parte.length / columnas);
            return `${titulo}<div class="tv-cols" style="--col:${columnas};--alto:${alto};--letra:${Math.min(2.6, 24 / Math.max(alto, 8)).toFixed(2)}cqw">${parte.map(r => r.p
                ? `<div class="tv-r"><span>${esc(r.p.nombre)}</span><i></i><b>${dinero(precioDe(r.p))}</b></div>`
                : `<h2>${esc(r.titulo)}</h2>`).join("")}</div>`;
        }
        if (h.tipo === "oferta") {
            const p = producto(h.productoId);
            if (!p) return `<div class="tv-centro">${titulo}<div class="tv-sub">Escoge el producto de la oferta</div></div>`;
            const oferta = Number(h.precio) > 0 ? Number(h.precio) : precioDe(p);
            return `<div class="tv-centro">${titulo}<div class="tv-nom">${esc(p.nombre)}</div>${oferta < precioDe(p) ? `<s>${dinero(precioDe(p))}</s>` : ""}<div class="tv-precio">${dinero(oferta)}</div>${porKilo(p) ? `<div class="tv-sub">el kilo</div>` : ""}</div>`;
        }
        if (h.tipo === "recargas") {
            return `<div class="tv-centro">${titulo}<div class="tv-cias">${COMPANIAS.map(([n, s, c, t]) => `<div><i style="background:${c};color:${t}">${s}</i>${n}</div>`).join("")}</div><div class="tv-montos">${[20, 30, 50, 100, 200, 500].map(m => `<span>$${m}</span>`).join("")}</div></div>`;
        }
        return `<div class="tv-centro">${titulo}</div>`;
    }

    function dibujar(h, parte, editar) {
        const [, fondo, tinta, acento] = TEMAS[h.tema] || TEMAS.clasico;
        const n = negocio();
        const sueltos = h.elementos.map((e, i) => {
            const marca = editar ? `data-tv-el="${i}"` : "", clase = "tv-el" + (editar && i === elSel ? " sel" : "");
            return e.tipo === "foto"
                ? `<img ${marca} class="${clase}" src="${esc(e.src)}" alt="" draggable="false" style="left:${+e.x}%;top:${+e.y}%;width:${+e.tam}cqw">`
                : `<div ${marca} class="${clase}" style="left:${+e.x}%;top:${+e.y}%;font-size:${+e.tam}cqw;color:${esc(e.color)};font-family:${(LETRAS[e.letra] || LETRAS.moderna)[0]}">${esc(e.texto)}</div>`;
        }).join("");
        const marca = diseno.verLogo ? `<div class="tv-marca">${n.logo ? `<img src="${esc(n.logo)}" alt="">` : ""}<span>${esc(n.nombre || "")}</span></div>` : "";
        return `<div class="tv-marco" style="--fondo:${esc(h.fondo || fondo)};--tinta:${tinta};--acento:${acento};--titulos:${(LETRAS[h.letra] || LETRAS.elegante)[0]}">${marca}<div class="tv-cuerpo">${cuerpo(h, parte)}</div>${diseno.verCinta && diseno.cinta ? `<div class="tv-cinta"><span>${esc(diseno.cinta)}</span></div>` : ""}${sueltos}</div>`;
    }

    // ---------- editor ----------
    const opcion = (activa, accion, dentro, extra = "") => `<button type="button" class="tv-op${activa ? " on" : ""}" data-tv="${accion}" ${extra}>${dentro}</button>`;
    const campo = (etiqueta, nombre, valor) => `<label class="tv-campo"><span>${etiqueta}</span><input type="text" data-tv-campo="${nombre}" value="${esc(valor)}" maxlength="160"></label>`;

    function lienzo() {
        const v = $("tvLienzo");
        if (!v) return;
        const h = hoja(), partes = paginas(h);
        v.innerHTML = dibujar(h, partes[0], true);
        $("tvPaginas").textContent = partes.length > 1 ? `Son ${partes.length} páginas; en la tele se van turnando.` : "Arrastra tus textos y fotos para acomodarlos.";
    }

    function resultados() {
        const caja = $("tvResultados");
        if (!caja) return;
        const h = hoja(), q = busca.trim().toLowerCase();
        const lista = productos.filter(p => !q || String(p.nombre).toLowerCase().includes(q) || String(p.categoria || "").toLowerCase().includes(q)).slice(0, 40);
        const puesto = p => h.tipo === "oferta" ? h.productoId === p.id : h.productos.includes(p.id);
        caja.innerHTML = lista.map(p => `<button type="button" class="tv-prod${puesto(p) ? " on" : ""}" data-tv="prod:${p.id}"><span>${esc(p.nombre)}</span><b>${dinero(precioDe(p))}</b></button>`).join("")
            || `<p class="tv-nota">${productos.length ? "No hay productos con ese nombre." : "Todavía no tienes productos con precio."}</p>`;
    }

    function pintar() {
        const pantalla = $("pantallaTele");
        if (!pantalla) return;
        hojaSel = Math.max(0, Math.min(hojaSel, diseno.hojas.length - 1));
        const h = hoja(), e = h.elementos[elSel];

        const lista = diseno.hojas.map((x, i) => `<div class="tv-item${i === hojaSel ? " on" : ""}">
            <button type="button" class="tv-abrir" data-tv="ver:${i}"><i>${TIPOS[x.tipo][0]}</i><span><b>${TIPOS[x.tipo][1]}</b><small>${esc(x.titulo)} · ${x.seg} s</small></span></button>
            <label class="tv-switch" title="Proyectar"><input type="checkbox" data-tv-ver="${i}" ${x.ver ? "checked" : ""}><span></span></label>
            <div class="tv-orden"><button type="button" data-tv="sube:${i}" title="Subir">▲</button><button type="button" data-tv="baja:${i}" title="Bajar">▼</button><button type="button" data-tv="borra:${i}" title="Borrar">🗑</button></div></div>`).join("");

        const seleccionado = e ? `<div class="tv-sel"><b>${e.tipo === "foto" ? "Foto seleccionada" : "Texto seleccionado"}</b>
            ${e.tipo === "texto" ? `${campo("Texto", "el.texto", e.texto)}<div class="tv-ops">${Object.entries(LETRAS).map(([k, [f, n]]) => opcion(e.letra === k, "elletra:" + k, n, `style="font-family:${f}"`)).join("")}</div><label class="tv-color"><span>Color</span><input type="color" data-tv-campo="el.color" value="${esc(e.color)}"></label>` : ""}
            <label class="tv-campo"><span>Tamaño</span><input type="range" data-tv-campo="el.tam" min="${e.tipo === "foto" ? 8 : 1.5}" max="${e.tipo === "foto" ? 100 : 16}" step="0.5" value="${+e.tam}"></label>
            <button type="button" class="tv-btn borrar" data-tv="quitar">Quitar</button></div>` : "";

        const escoger = h.tipo === "precios" || h.tipo === "oferta" ? `<h4>${h.tipo === "precios" ? `Productos (${h.productos.filter(producto).length})` : "Producto en oferta"}</h4>
            <input type="search" class="tv-buscar" id="tvBuscar" placeholder="Busca por nombre o categoría" value="${esc(busca)}">
            ${h.tipo === "precios" ? `<div class="tv-ops"><button type="button" class="tv-op" data-tv="todos">Poner los que salen</button><button type="button" class="tv-op" data-tv="ninguno">Quitar todos</button></div>` : ""}
            <div id="tvResultados" class="tv-resultados"></div>
            ${h.tipo === "oferta" ? `<label class="tv-campo"><span>Precio de oferta</span><input type="number" min="0" step="0.01" data-tv-campo="precio" value="${esc(h.precio)}"></label><p class="tv-nota aviso">Este precio solo se muestra en la tele. La caja sigue cobrando el precio normal: cámbialo tú en el producto o al cobrar.</p>` : ""}` : "";

        pantalla.innerHTML = `<div class="tv-shell">
            <div class="tv-cabeza"><p class="tv-nota" id="tvEstado">Los cambios se guardan solos.</p>
                <div class="tv-acciones">${h.tipo === "precios" ? `<button type="button" class="tv-btn" data-tv="imprimir">🖨 Imprimir estos precios</button>` : ""}<button type="button" class="tv-btn principal" data-tv="tele">📺 Poner en la tele</button></div></div>
            <div class="tv-editor">
                <div class="tv-panel"><h4>Qué proyectar</h4>${lista}<h4>Agregar otra</h4><div class="tv-ops">${Object.entries(TIPOS).map(([k, [ic, n]]) => `<button type="button" class="tv-op" data-tv="nueva:${k}">${ic} ${n}</button>`).join("")}</div></div>
                <div class="tv-centro-ed"><div class="tv-panel"><div class="tv-escala" id="tvLienzo"></div>
                    <div class="tv-herr"><button type="button" class="tv-btn" data-tv="texto">Agregar texto</button><label class="tv-btn">Agregar foto<input type="file" accept="image/*" id="tvFoto" hidden></label><span class="tv-nota" id="tvPaginas"></span></div></div>
                    ${escoger ? `<div class="tv-panel">${escoger}</div>` : ""}</div>
                <div class="tv-panel tv-ajustes">${seleccionado}<h4>Esta pantalla</h4>${campo("Título", "titulo", h.titulo)}${campo("Texto de abajo", "sub", h.sub)}
                    <h4>Letra</h4><div class="tv-ops">${Object.entries(LETRAS).map(([k, [f, n]]) => opcion(h.letra === k, "letra:" + k, n, `style="font-family:${f}"`)).join("")}</div>
                    <h4>Colores</h4><div class="tv-temas">${Object.entries(TEMAS).map(([k, [n, a, , c]]) => opcion(h.tema === k && !h.fondo, "tema:" + k, `<span style="background:linear-gradient(135deg,${a} 55%,${c} 55%)"></span>${n}`)).join("")}</div>
                    <label class="tv-color"><span>Otro fondo</span><input type="color" data-tv-campo="fondo" value="${esc(h.fondo || (TEMAS[h.tema] || TEMAS.clasico)[1])}"></label>
                    <h4>Segundos en pantalla</h4><div class="tv-ops">${[5, 10, 15, 30].map(s => opcion(h.seg === s, "seg:" + s, s + " s")).join("")}</div>
                    <h4>En todas las pantallas</h4>
                    <label class="tv-check"><input type="checkbox" data-tv-todas="verLogo" ${diseno.verLogo ? "checked" : ""}> Logo y nombre</label>
                    <label class="tv-check"><input type="checkbox" data-tv-todas="verCinta" ${diseno.verCinta ? "checked" : ""}> Cinta que corre abajo</label>
                    ${campo("Texto de la cinta", "cinta", diseno.cinta)}
                </div>
            </div></div>`;
        lienzo();
        resultados();
    }

    const cambio = () => { guardar(); pintar(); };

    function accion(texto) {
        const [que, dato] = texto.split(":");
        const h = hoja(), i = Number(dato);
        if (que === "ver") { hojaSel = i; elSel = -1; busca = ""; return pintar(); }
        if (que === "nueva") { diseno.hojas.push(nueva(dato)); hojaSel = diseno.hojas.length - 1; elSel = -1; busca = ""; }
        else if (que === "sube" || que === "baja") {
            const j = i + (que === "sube" ? -1 : 1);
            if (j < 0 || j >= diseno.hojas.length) return;
            [diseno.hojas[i], diseno.hojas[j]] = [diseno.hojas[j], diseno.hojas[i]];
            hojaSel = j; elSel = -1;
        } else if (que === "borra") {
            if (diseno.hojas.length < 2) return avisar("Debe quedar al menos una pantalla.");
            diseno.hojas.splice(i, 1); elSel = -1;
        } else if (que === "letra") h.letra = dato;
        else if (que === "tema") { h.tema = dato; h.fondo = ""; }
        else if (que === "seg") h.seg = i;
        else if (que === "elletra") h.elementos[elSel].letra = dato;
        else if (que === "quitar") { h.elementos.splice(elSel, 1); elSel = -1; }
        else if (que === "texto") {
            h.elementos.push({ tipo: "texto", texto: "Tu texto", x: 35, y: 72, tam: 4, color: (TEMAS[h.tema] || TEMAS.clasico)[2], letra: h.letra });
            elSel = h.elementos.length - 1;
        } else if (que === "prod") {
            if (h.tipo === "oferta") { h.productoId = i; h.precio = ""; }
            else h.productos = h.productos.includes(i) ? h.productos.filter(x => x !== i) : [...h.productos, i];
        } else if (que === "todos") {
            const ids = [...document.querySelectorAll("#tvResultados [data-tv]")].map(b => Number(b.dataset.tv.split(":")[1]));
            h.productos = [...new Set([...h.productos, ...ids])];
        } else if (que === "ninguno") h.productos = [];
        else if (que === "tele") return proyectar();
        else if (que === "imprimir") return imprimir();
        cambio();
    }

    function alEscribir(input) {
        if (input.id === "tvBuscar") { busca = input.value; return resultados(); }
        const nombre = input.dataset.tvCampo;
        if (!nombre) return;
        const h = hoja();
        if (nombre.startsWith("el.")) {
            const e = h.elementos[elSel];
            if (!e) return;
            const clave = nombre.slice(3);
            e[clave] = clave === "tam" ? Number(input.value) : input.value;
        } else if (nombre === "cinta") diseno.cinta = input.value;
        else h[nombre] = input.value;
        lienzo();
        guardar();
    }

    function agregarFoto(input) {
        const archivo = input.files[0];
        if (!archivo) return;
        const url = URL.createObjectURL(archivo), img = new Image();
        img.onload = () => {
            const k = Math.min(1, 900 / Math.max(img.width, img.height));
            const c = document.createElement("canvas");
            c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
            c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
            URL.revokeObjectURL(url);
            const h = hoja();
            h.elementos.push({ tipo: "foto", src: c.toDataURL("image/webp", 0.82), x: 37, y: 60, tam: 24 });
            elSel = h.elementos.length - 1;
            cambio();
        };
        img.onerror = () => { URL.revokeObjectURL(url); avisar("No se pudo abrir esa imagen."); };
        img.src = url;
    }

    function arrastrar(ev) {
        const el = ev.target.closest("#tvLienzo [data-tv-el]");
        if (!el) return;
        ev.preventDefault();
        const i = Number(el.dataset.tvEl), e = hoja().elementos[i], marco = el.parentElement.getBoundingClientRect();
        const x0 = ev.clientX, y0 = ev.clientY, ex = e.x, ey = e.y;
        let movio = false;
        const limitar = (v, max) => Math.round(Math.min(max, Math.max(0, v)) * 10) / 10;
        const mover = m => {
            movio = true;
            e.x = limitar(ex + (m.clientX - x0) / marco.width * 100, 95);
            e.y = limitar(ey + (m.clientY - y0) / marco.height * 100, 92);
            el.style.left = e.x + "%"; el.style.top = e.y + "%";
        };
        const soltar = () => {
            removeEventListener("pointermove", mover); removeEventListener("pointerup", soltar);
            if (movio) guardar();
            if (elSel !== i) { elSel = i; pintar(); }
        };
        addEventListener("pointermove", mover); addEventListener("pointerup", soltar);
    }

    // ---------- en la tele: ventana aparte que esta pantalla va pintando ----------
    const hojaDeEstilos = () => document.querySelector('link[href*="pantalla-tele.css"]')?.href || new URL("css/components/pantalla-tele.css", location.href).href;

    function abrirVentana(nombre, cuerpoHtml, clase) {
        const w = window.open("", nombre, "width=1100,height=680");
        if (!w) { avisar("El navegador bloqueó la ventana. Permite las ventanas emergentes para Nexo e inténtalo de nuevo."); return null; }
        w.document.open();
        w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pantalla · ${esc(negocio().nombre || "Nexo")}</title><link rel="stylesheet" href="${esc(hojaDeEstilos())}"></head><body class="${clase}">${cuerpoHtml}</body></html>`);
        w.document.close();
        return w;
    }

    function proyectar() {
        const visibles = () => diseno.hojas.filter(h => h.ver).flatMap(h => paginas(h).map(parte => ({ h, parte })));
        if (!visibles().length) return avisar("Prende al menos una pantalla para proyectar.");
        detener();
        ventana = abrirVentana("nexoTele", `<div class="tv-escala" id="raiz"></div><button type="button" id="completa">Pantalla completa</button>`, "tv-proyeccion");
        if (!ventana) return;
        ventana.document.getElementById("completa").onclick = () => ventana.document.documentElement.requestFullscreen?.();
        let n = 0;
        const siguiente = () => {
            if (!ventana || ventana.closed) return detener();
            const todas = visibles();
            if (!todas.length) return detener();
            const { h, parte } = todas[n++ % todas.length];
            ventana.document.getElementById("raiz").innerHTML = dibujar(h, parte, false);
            turno = setTimeout(siguiente, (h.seg || 10) * 1000);
        };
        siguiente();
        // Precios y productos al dia mientras la tele esta prendida
        refresco = setInterval(() => cargarProductos().catch(() => {}), 60000);
        avisar("Arrastra la ventana nueva a la tele y toca “Pantalla completa”. Deja Nexo abierto: la caja sigue funcionando.", "info");
    }
    function detener() { clearTimeout(turno); clearInterval(refresco); }

    function imprimir() {
        const h = hoja(), renglones = renglonesDePrecios(h);
        if (!renglones.length) return avisar("Escoge primero los productos.");
        const n = negocio();
        const w = abrirVentana("nexoPrecios", `<div class="tv-papel"><header>${n.logo ? `<img src="${esc(n.logo)}" alt="">` : ""}<h1>${esc(n.nombre || "")}</h1></header><h2>${esc(h.titulo)}</h2><div class="tv-papel-lista">${renglones.map(r => r.p
            ? `<div class="tv-r"><span>${esc(r.p.nombre)}</span><i></i><b>${dinero(precioDe(r.p))}</b></div>`
            : `<h3>${esc(r.titulo)}</h3>`).join("")}</div>${h.sub ? `<p>${esc(h.sub)}</p>` : ""}</div>`, "tv-impresion");
        if (w) setTimeout(() => { w.focus(); w.print(); }, 700);
    }

    function instalarEventos(pantalla) {
        if (pantalla.dataset.listo) return;
        pantalla.dataset.listo = "1";
        pantalla.addEventListener("click", ev => { const b = ev.target.closest("[data-tv]"); if (b && diseno) accion(b.dataset.tv); });
        pantalla.addEventListener("input", ev => { if (diseno) alEscribir(ev.target); });
        pantalla.addEventListener("change", ev => {
            if (!diseno) return;
            const t = ev.target;
            if (t.id === "tvFoto") return agregarFoto(t);
            if (t.dataset.tvVer !== undefined) { diseno.hojas[Number(t.dataset.tvVer)].ver = t.checked; return guardar(); }
            if (t.dataset.tvTodas) { diseno[t.dataset.tvTodas] = t.checked; lienzo(); guardar(); }
        });
        pantalla.addEventListener("pointerdown", ev => { if (diseno) arrastrar(ev); });
    }

    window.mostrarPantallaTele = async function () {
        if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
        const pantalla = $("pantallaTele");
        if (!pantalla) return;
        pantalla.style.display = "block";
        if (typeof actualizarTopbarContexto === "function") actualizarTopbarContexto("Pantalla", "Lo que ven tus clientes en la tele", "pantalla-tele");
        instalarEventos(pantalla);
        if (!diseno) pantalla.innerHTML = `<div class="tv-shell"><p class="tv-nota">Cargando…</p></div>`;
        try {
            const [respuesta] = await Promise.all([fetch("/pantalla-tele"), cargarProductos()]);
            const datos = await respuesta.json();
            if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo leer la pantalla.");
            // Si hay cambios por guardar o es el mismo negocio ya cargado, no se pisa lo que se esta editando
            if (!reloj) diseno = datos.diseno && datos.diseno.hojas?.length ? datos.diseno : inicial();
            diseno.hojas.forEach(h => { h.elementos = h.elementos || []; h.productos = h.productos || []; });
            pintar();
        } catch (error) {
            diseno = null;
            pantalla.innerHTML = `<div class="tv-shell"><p class="tv-nota">${esc(error.message)}</p></div>`;
        }
    };
})();
