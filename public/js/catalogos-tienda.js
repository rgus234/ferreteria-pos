// Catalogos (pantalla completa): proveedor -> marcas -> productos, con lo disponible primero. La pintura se ve por color
// (bote + color) y se elige la medida. Desde aqui se agrega a la venta o se hace el encargo.
(function () {
    const PINTURA = "PintoLux";
    let datos = null;      // { proveedores, marcas }
    let pasos = [];        // migas: cada una es la vista a la que se puede volver
    let lista = null;      // estado de la lista de productos
    let pintura = null;    // { lineas, linea, q, solo }
    let elegido = null;    // lo que se muestra en el panel derecho
    let turno = 0;
    let espera = null;

    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plano = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    // El lector en teclado español manda 1010'.250 en lugar de 1010-.250.
    const limpiarBusqueda = v => String(v || "").replace(/(?<=[0-9A-Za-z.])['’´](?=[0-9A-Za-z.])/g, "-").trim();
    const raiz = () => document.getElementById("catalogosTienda");
    const zona = id => raiz().querySelector("#" + id);

    async function pedir(ruta, opciones) {
        try {
            const r = await fetch(ruta, { ...opciones, headers: { "Content-Type": "application/json" } });
            const j = await r.json();
            return r.ok && j.ok ? j : { ok: false, error: j.error || "No se pudo cargar." };
        } catch (error) {
            return { ok: false, error: "Sin conexión. Revisa tu internet." };
        }
    }

    function insignia(stock) {
        return Number(stock) > 0
            ? `<em class="cx-si">Disponible: ${Number(stock).toLocaleString("es-MX")}</em>`
            : `<em class="cx-no">Por encargo</em>`;
    }

    // ---------- Estructura ----------

    async function abrir() {
        cerrar();
        const div = document.createElement("div");
        div.id = "catalogosTienda";
        div.innerHTML = `<header class="cx-barra"><nav id="ctMigas"><b>Catálogos</b></nav><button type="button" id="ctCerrar">Cerrar ✕</button></header>
            <div class="cx-cuerpo"><section id="ctContenido">${cargando()}</section><aside id="ctPanel" hidden></aside></div>`;
        document.body.appendChild(div);
        div.querySelector("#ctCerrar").onclick = cerrar;
        div.addEventListener("click", alHacerClic);
        document.addEventListener("keydown", alTeclear);

        // Si ya se cargo antes, abre al instante y se pone al dia por detras.
        const guardado = datos;
        if (guardado) ir({ titulo: "Catálogos", ver: verInicio }, true);
        const r = await traerInicio();
        if (!raiz()) return;
        if (!r.ok) { if (!guardado) zona("ctContenido").innerHTML = `<div class="cx-aviso">${esc(r.error)}</div>`; return; }
        if (!guardado) ir({ titulo: "Catálogos", ver: verInicio }, true);
        else if (pasos.length === 1 && !zona("ctBuscarTodo")?.value && JSON.stringify(r) !== JSON.stringify(guardado)) verInicio();
    }

    const cargando = () => `<div class="cx-cargando"><span></span></div>`;

    let pidiendo = null;
    function traerInicio() {
        if (!pidiendo) pidiendo = pedir("/catalogos-tienda/inicio").then(r => { if (r.ok) datos = r; pidiendo = null; return r; });
        return pidiendo;
    }

    function cerrar() {
        raiz()?.remove();
        document.removeEventListener("keydown", alTeclear);
        pasos = []; elegido = null;
    }

    function alTeclear(e) {
        if (e.key !== "Escape" || !raiz()) return;
        e.preventDefault(); e.stopPropagation();
        if (!zona("ctPanel").hidden) cerrarPanel();
        else if (pasos.length > 1) volver(pasos.length - 2);
        else cerrar();
    }

    function ir(paso, reiniciar) {
        pasos = reiniciar ? [paso] : [...pasos, paso];
        pintarPaso();
    }

    function volver(indice) {
        pasos = pasos.slice(0, indice + 1);
        pintarPaso();
    }

    function pintarPaso() {
        cerrarPanel();
        turno++;
        clearTimeout(espera);
        zona("ctMigas").innerHTML = pasos.map((p, i) => i === pasos.length - 1
            ? `<b>${esc(p.titulo)}</b>`
            : `<button type="button" data-miga="${i}">${esc(p.titulo)}</button><span>›</span>`).join("");
        zona("ctContenido").scrollTop = 0;
        pasos[pasos.length - 1].ver();
    }

    function cerrarPanel() {
        const panel = raiz() && zona("ctPanel");
        if (!panel) return;
        panel.hidden = true; panel.innerHTML = ""; elegido = null;
        raiz().querySelectorAll(".cx-sel").forEach(x => x.classList.remove("cx-sel"));
    }

    // Logos en /img/catalogos/logos. Quien no tiene, sale con su inicial de color.
    const LOGOS = ["truper", "pretul", "foset", "volteck", "fiero", "hermex", "klintek", "pintolux", "diprofer", "gafi"];
    const logoDe = nombre => LOGOS.find(l => plano(nombre) === l || plano(nombre).startsWith(l + " "));
    const imagenLogo = (nombre, archivo) => `<img class="cx-logo" src="/img/catalogos/logos/${archivo}.png?v=1" alt="${esc(nombre)}">`;
    function cabeza(nombre) {
        const logo = logoDe(nombre);
        if (logo) return imagenLogo(nombre, logo);
        const tono = [...nombre].reduce((t, c) => (t * 31 + c.charCodeAt(0)) % 360, 7);
        return `<i class="cx-inicial" style="background:hsl(${tono},55%,42%)">${esc(nombre.trim().charAt(0).toUpperCase())}</i><b>${esc(nombre)}</b>`;
    }
    const slugLinea = nombre => nombre.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/-+$/g, "");

    const mosaico = (accion, valor, titulo, detalle, conLogo) =>
        `<button type="button" class="cx-mosaico" data-${accion}="${esc(valor)}">${conLogo ? cabeza(titulo) : `<b>${esc(titulo)}</b>`}<span>${esc(detalle)}</span></button>`;
    const totalDe = marca => datos.marcas.find(m => m.marca === marca)?.total || 0;
    const mosaicoMarca = marca => mosaico("marca", marca, marca, `${totalDe(marca).toLocaleString("es-MX")} ${marca === PINTURA ? "productos · por color" : "productos"}`, true);

    // ---------- Inicio y proveedor ----------

    function verInicio() {
        const ligadas = new Set(datos.proveedores.flatMap(p => p.marcas));
        const otras = datos.marcas.filter(m => !ligadas.has(m.marca));
        zona("ctContenido").innerHTML = `
            <input id="ctBuscarTodo" class="cx-busca" placeholder="Buscar en todos los catálogos: nombre o código…" autocomplete="off" spellcheck="false">
            <h4>Elige un proveedor</h4>
            <div class="cx-mosaicos">${datos.proveedores.map(p => mosaico("proveedor", p.id, p.nombre,
                p.marcas.length ? p.marcas.join(", ") : `${p.propios} productos tuyos`, true)).join("") || `<div class="cx-aviso">Todavía no hay proveedores.</div>`}</div>
            ${otras.length ? `<h4>Marcas sin proveedor asignado</h4><div class="cx-mosaicos cx-chicos">${otras.map(m => mosaicoMarca(m.marca)).join("")}</div>` : ""}`;
        zona("ctBuscarTodo").oninput = e => {
            clearTimeout(espera);
            const q = limpiarBusqueda(e.target.value);
            if (q.length < 2) return;
            espera = setTimeout(() => abrirLista({ titulo: "Búsqueda", q }), 280);
        };
        zona("ctBuscarTodo").focus();
    }

    function verProveedor(id) {
        const p = datos.proveedores.find(x => x.id === id);
        if (!p) return volver(0);
        zona("ctContenido").innerHTML = `
            <div class="cx-acciones"><h4>Marcas que te surte ${esc(p.nombre)}</h4><button type="button" class="cx-enlace" data-editar="${p.id}">Cambiar sus marcas</button></div>
            <div class="cx-mosaicos">${p.marcas.map(mosaicoMarca).join("")}
                ${p.marcas.length > 1 ? mosaico("todo", p.id, "Mostrar todo", "Todas sus marcas juntas") : ""}
                ${p.propios ? mosaico("propios", p.id, "Lo que ya tienes", `${p.propios} productos registrados`) : ""}</div>`;
    }

    function verMarcas(id) {
        const p = datos.proveedores.find(x => x.id === id);
        const marcadas = new Set(p.marcas);
        const duenos = new Map(datos.proveedores.filter(x => x.id !== id).flatMap(x => x.marcas.map(m => [m, x.nombre])));
        zona("ctContenido").innerHTML = `<h4>Marca lo que te surte ${esc(p.nombre)}</h4>
            <div class="cx-marcas">${datos.marcas.map(m => `<label><input type="checkbox" value="${esc(m.marca)}" ${marcadas.has(m.marca) ? "checked" : ""}>
                <span>${esc(m.marca)}${duenos.has(m.marca) ? `<small>ahora con ${esc(duenos.get(m.marca))}</small>` : ""}</span></label>`).join("")}</div>
            <button type="button" class="cx-principal" data-guardar="${p.id}">Guardar</button>`;
    }

    async function guardarMarcas(id) {
        const marcas = [...zona("ctContenido").querySelectorAll("input:checked")].map(x => x.value);
        const r = await pedir(`/catalogos-tienda/proveedor/${id}/marcas`, { method: "PUT", body: JSON.stringify({ marcas }) });
        if (!r.ok) { zona("ctContenido").insertAdjacentHTML("beforeend", `<div class="cx-aviso">${esc(r.error)}</div>`); return; }
        const nuevo = await pedir("/catalogos-tienda/inicio");
        if (nuevo.ok) datos = nuevo;
        volver(pasos.length - 2);
    }

    // ---------- Lista de productos ----------

    function abrirLista(filtros) {
        lista = { marca: "", proveedor: 0, propios: false, depto: "", q: "", pagina: 1, items: [], total: 0, departamentos: [], ...filtros };
        const estado = lista;
        ir({ titulo: filtros.titulo, ver: () => { lista = estado; verLista(); } });
    }

    function verLista() {
        zona("ctContenido").innerHTML = `
            <input id="ctBuscar" class="cx-busca" placeholder="Buscar por nombre o código…" autocomplete="off" spellcheck="false" value="${esc(lista.q)}">
            <div class="cx-chips" id="ctDeptos"></div>
            <div class="cx-cuantos"><span id="ctCuantos"></span><button type="button" class="cx-enlace" data-todas hidden></button></div>
            <div class="cx-rejilla" id="ctRejilla">${cargando()}</div>
            <button type="button" class="cx-mas" id="ctMas" hidden>Ver más</button>`;
        const campo = zona("ctBuscar");
        campo.oninput = () => {
            clearTimeout(espera);
            espera = setTimeout(() => { lista.q = limpiarBusqueda(campo.value); lista.pagina = 1; lista.depto = ""; cargarLista(); }, 120);
        };
        zona("ctMas").onclick = () => { lista.pagina++; cargarLista(); };
        campo.focus();
        campo.setSelectionRange(campo.value.length, campo.value.length);
        lista.pagina = 1;
        cargarLista();
    }

    async function cargarLista() {
        const mio = ++turno;
        const p = new URLSearchParams({ q: lista.q, pagina: lista.pagina });
        if (lista.marca) p.set("marca", lista.marca);
        if (lista.proveedor) p.set("proveedor", lista.proveedor);
        if (lista.propios) p.set("propios", "1");
        if (lista.depto) p.set("depto", lista.depto);
        const r = await pedir("/catalogos-tienda/productos?" + p);
        if (mio !== turno || !raiz()) return;
        if (!r.ok) { zona("ctRejilla").innerHTML = `<div class="cx-aviso">${esc(r.error)}</div>`; return; }

        const acotada = (lista.marca || lista.proveedor) && !lista.propios;
        let aviso = "";
        if (acotada && lista.q && !r.total) {
            const todo = await pedir("/catalogos-tienda/productos?" + new URLSearchParams({ q: lista.q, pagina: 1 }));
            if (mio !== turno || !raiz()) return;
            if (todo.ok && todo.total) { aviso = `No está en ${lista.marca || "este proveedor"}; esto hay en todos los catálogos: `; r.items = todo.items; r.total = todo.total; r.departamentos = []; }
        }
        const enlace = raiz().querySelector("[data-todas]");
        enlace.hidden = !(acotada && lista.q && !aviso);
        enlace.textContent = "Buscar en todos los catálogos";
        lista.items = lista.pagina === 1 ? r.items : [...lista.items, ...r.items];
        lista.total = r.total;
        lista.departamentos = r.departamentos;
        cerrarPanel();

        zona("ctDeptos").innerHTML = r.departamentos.length || lista.depto
            ? [{ nombre: "" }, ...r.departamentos].map(d => `<button type="button" class="${d.nombre === lista.depto ? "on" : ""}" data-depto="${esc(d.nombre)}">${esc(d.nombre || "Mostrar todo")}</button>`).join("")
            : "";
        zona("ctCuantos").textContent = `${aviso}${r.total.toLocaleString("es-MX")} productos`;
        zona("ctRejilla").innerHTML = lista.items.map((x, i) => `<button type="button" class="cx-tarjeta" data-producto="${i}">
            <span class="cx-foto">${x.foto ? `<img src="${esc(x.foto)}" alt="" loading="lazy">` : `<i>Sin foto</i>`}</span>
            <span class="cx-texto"><span class="cx-nombre">${esc(x.nombre)}</span><small>${lista.marca && !aviso ? "" : esc(x.marca) + " · "}Código ${esc(x.codigo || "—")}</small>${insignia(x.stock)}</span></button>`).join("")
            || `<div class="cx-aviso">No hay productos con esa búsqueda.</div>`;
        zona("ctMas").hidden = lista.items.length >= lista.total;
    }

    function verProducto(indice) {
        const x = lista.items[indice];
        if (!x) return;
        elegido = { productoId: x.productoId, codigo: x.codigo, nombre: x.nombre, marca: x.marca, stock: x.stock, precio: x.precio };
        const panel = zona("ctPanel");
        panel.hidden = false;
        panel.innerHTML = `<button type="button" class="cx-x" data-cerrar-panel>✕</button>
            <div class="cx-grande">${x.foto ? `<img src="${esc(x.foto.replace("mini=1&", ""))}" alt="">` : `<i>Sin foto</i>`}</div>
            <h2>${esc(x.nombre)}</h2>
            <p>${esc(x.marca)} · Código ${esc(x.codigo || "—")}</p>
            <div class="cx-estado">${insignia(x.stock)}<strong>${x.precio ? dinero(x.precio) : ""}</strong></div>
            ${botones()}`;
    }

    const botones = () => `<div class="cx-botones">
        ${elegido.productoId && elegido.stock > 0 ? `<button type="button" class="cx-principal" data-vender>Agregar a la venta</button>` : ""}
        <button type="button" class="${elegido.stock > 0 ? "cx-secundario" : "cx-principal"}" data-encargo>Hacer encargo</button></div>`;

    // ---------- Pintura ----------

    async function abrirPintura() {
        ir({ titulo: "PintoLux", ver: verPintura });
    }

    async function verPintura() {
        const mio = turno;
        if (!pintura) pintura = { lineas: null, linea: 0, q: "", solo: false };
        zona("ctContenido").innerHTML = cargando();
        const r = await pedir("/catalogos-tienda/pintura");
        if (mio !== turno || !raiz()) return;
        if (!r.ok) { zona("ctContenido").innerHTML = `<div class="cx-aviso">${esc(r.error)}</div>`; return; }
        pintura.lineas = r.lineas;
        zona("ctContenido").innerHTML = `
            <input id="ctBuscar" class="cx-busca" placeholder="Buscar por número o nombre del color…" autocomplete="off" spellcheck="false" value="${esc(pintura.q)}">
            <div class="cx-chips cx-lineas" id="ctLineas"></div><div class="cx-chips" id="ctSolo"></div>
            <div class="cx-rejilla" id="ctRejilla"></div>`;
        zona("ctBuscar").oninput = e => { pintura.q = limpiarBusqueda(e.target.value); pintarColores(); };
        zona("ctBuscar").focus();
        pintarColores();
    }

    const existencia = c => c.medidas.reduce((t, m) => t + Math.max(0, m.stock), 0);

    function coloresVisibles() {
        // Al buscar se revisan todas las lineas; sin busqueda, solo la elegida.
        const suena = t => plano(t).replace(/v/g, "b").replace(/z/g, "s").replace(/ll/g, "y").replace(/([a-z])\1+/g, "$1");
        const q = suena(pintura.q);
        const fuente = pintura.lineas.flatMap((l, li) => q || li === pintura.linea ? l.colores.map((c, ci) => ({ c, l, li, ci })) : []);
        return fuente
            .filter(x => !q || q.split(/\s+/).every(w => suena(`${x.c.clave} ${x.c.nombre} ${x.l.linea}`).includes(w)) || x.c.medidas.some(m => suena(m.codigo) === q))
            .filter(x => !pintura.solo || existencia(x.c) > 0)
            .sort((a, b) => (existencia(b.c) > 0) - (existencia(a.c) > 0));
    }

    function pintarColores() {
        cerrarPanel();
        zona("ctLineas").innerHTML = pintura.lineas.map((l, i) => `<button type="button" class="${!pintura.q && i === pintura.linea ? "on" : ""}" data-linea="${i}">${imagenLogo(l.linea, "linea-" + slugLinea(l.linea))}</button>`).join("");
        zona("ctSolo").innerHTML = [["", "Todos los colores"], ["1", "Solo disponibles"]].map(([v, t]) => `<button type="button" class="${Boolean(v) === pintura.solo ? "on" : ""}" data-solo="${v}">${t}</button>`).join("");
        zona("ctRejilla").innerHTML = coloresVisibles().map(({ c, l, li, ci }) => `<button type="button" class="cx-tarjeta cx-pintura" data-color="${li}:${ci}">
            <span class="cx-bote"><img src="${esc(l.foto)}" alt="" loading="lazy"><span style="background:${esc(c.hex)}"></span></span>
            <span class="cx-texto"><b>${esc(c.clave)}</b><span class="cx-nombre">${esc(c.nombre)}${c.acabado ? " · " + esc(c.acabado) : ""}</span>${pintura.q ? `<small>${esc(l.linea)}</small>` : ""}
            ${existencia(c) > 0 ? `<em class="cx-si">Disponible</em>` : `<em class="cx-no">Por encargo</em>`}</span></button>`).join("")
            || `<div class="cx-aviso">${pintura.solo ? "Ningún color disponible. Registra tus botes con su existencia para que aparezcan aquí." : "No hay colores con esa búsqueda."}</div>`;
    }

    function verColor(li, ci, mi) {
        const l = pintura.lineas[li], c = l.colores[ci];
        const elegida = mi ?? Math.max(0, c.medidas.findIndex(m => m.stock > 0));
        const m = c.medidas[elegida];
        elegido = {
            productoId: m.productoId, codigo: m.codigo, marca: PINTURA, stock: m.stock, precio: m.precio,
            nombre: `Pintura ${l.linea} ${c.nombre} ${c.clave}${c.acabado ? " " + c.acabado : ""}, ${m.medida}`
        };
        const panel = zona("ctPanel");
        panel.hidden = false;
        panel.innerHTML = `<button type="button" class="cx-x" data-cerrar-panel>✕</button>
            <div class="cx-bote cx-bote-grande"><img src="${esc(l.foto)}" alt=""><span style="background:${esc(c.hex)}"></span></div>
            <h2>${esc(c.clave)}</h2><p>${esc(c.nombre)} · ${esc(l.linea)}${c.acabado ? " · " + esc(c.acabado) : ""}</p>
            <div class="cx-medidas">${c.medidas.map((x, i) => `<button type="button" class="${i === elegida ? "on" : ""}" data-medida="${li}:${ci}:${i}">
                <b>${esc(x.medida)}</b>${x.stock > 0 ? `<em class="cx-si">Hay ${x.stock}</em>` : `<em class="cx-no">Por encargo</em>`}<strong>${x.precio ? dinero(x.precio) : ""}</strong></button>`).join("")}</div>
            ${botones()}`;
    }

    // ---------- Acciones ----------

    function vender() {
        const id = elegido.productoId;
        cerrar();
        if (typeof mostrarPuntoVenta === "function") mostrarPuntoVenta();
        if (typeof agregarProductoPorId === "function") agregarProductoPorId(id);
    }

    async function encargo() {
        const x = elegido;
        const proveedor = datos.proveedores.find(p => p.marcas.includes(x.marca))?.nombre || "";
        cerrar();
        if (typeof mostrarEncargos === "function") await mostrarEncargos();
        if (typeof itemsEncargoNuevo === "undefined") return;
        itemsEncargoNuevo.push({ productoId: x.productoId || null, codigo: x.codigo || "", nombre: x.nombre, proveedor, marca: x.marca || "", cantidad: 1, precioEstimado: Number(x.precio || 0) });
        if (typeof abrirNuevoEncargo === "function") abrirNuevoEncargo({ conservar: true });
    }

    function alHacerClic(e) {
        const b = e.target.closest("button");
        if (!b) return;
        const d = b.dataset;
        const proveedor = id => datos.proveedores.find(p => p.id === Number(id));

        if (d.miga !== undefined) return volver(Number(d.miga));
        if (d.todas !== undefined) return abrirLista({ titulo: "Búsqueda", q: lista.q });
        if (d.proveedor) {
            const p = proveedor(d.proveedor);
            return ir({ titulo: p.nombre, ver: () => verProveedor(p.id) });
        }
        if (d.editar) return ir({ titulo: "Sus marcas", ver: () => verMarcas(Number(d.editar)) });
        if (d.guardar) return guardarMarcas(Number(d.guardar));
        if (d.marca) return d.marca === PINTURA ? abrirPintura() : abrirLista({ titulo: d.marca, marca: d.marca });
        if (d.todo) return abrirLista({ titulo: "Todo", proveedor: Number(d.todo) });
        if (d.propios) return abrirLista({ titulo: "Lo que ya tienes", proveedor: Number(d.propios), propios: true });
        if (d.depto !== undefined) { lista.depto = d.depto; lista.pagina = 1; return cargarLista(); }
        if (d.producto !== undefined) {
            raiz().querySelectorAll(".cx-sel").forEach(x => x.classList.remove("cx-sel"));
            b.classList.add("cx-sel");
            return verProducto(Number(d.producto));
        }
        if (d.linea !== undefined) {
            pintura.linea = Number(d.linea); pintura.q = ""; zona("ctBuscar").value = "";
            return pintarColores();
        }
        if (d.solo !== undefined) { pintura.solo = Boolean(d.solo); return pintarColores(); }
        if (d.color) {
            raiz().querySelectorAll(".cx-sel").forEach(x => x.classList.remove("cx-sel"));
            b.classList.add("cx-sel");
            return verColor(...d.color.split(":").map(Number));
        }
        if (d.medida) return verColor(...d.medida.split(":").map(Number));
        if (d.cerrarPanel !== undefined) return cerrarPanel();
        if (d.vender !== undefined) return vender();
        if (d.encargo !== undefined) return encargo();
    }

    // Se adelanta la carga poco despues de abrir el programa, para que Catalogos ya este listo al tocarlo.
    setTimeout(() => { if (localStorage.getItem("nexoDispositivoToken") && !document.body.classList.contains("perfil-simple")) traerInicio(); }, 9000);

    window.abrirCatalogosTienda = abrir;
    window.cerrarCatalogosTienda = cerrar;
})();
