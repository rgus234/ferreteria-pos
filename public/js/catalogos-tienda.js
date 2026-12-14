// Catalogos (pantalla completa): proveedor -> marcas -> productos, con lo disponible primero. La pintura se ve por color
// (bote + color) y se elige la medida. Desde aqui se agrega a la venta o se hace el encargo.
(function () {
    const PINTURA = "PintoLux";
    let datos = null;      // { proveedores, marcas }
    let pasos = [];        // migas: cada una es la vista a la que se puede volver
    let lista = null;      // estado de la lista de productos
    let pintura = null;    // { lineas, linea, q, solo }
    let elegido = null;    // lo que se muestra en el panel derecho
    // Que precio se esta mostrando: el de arriba manda en todos; cada producto se puede cambiar aparte.
    const NIVELES = [["publico", "Público"], ["medio", "Medio mayoreo"], ["distribuidor", "Distribuidor"]];
    const LLAVE_NIVEL = "nexoCatalogosPrecio";
    let nivel = NIVELES.some(n => n[0] === localStorage.getItem(LLAVE_NIVEL)) ? localStorage.getItem(LLAVE_NIVEL) : "publico";
    let aparte = new Map();   // codigo o producto -> nivel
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

    const nombreNivel = n => NIVELES.find(x => x[0] === n)[1];
    const llaveDe = x => x.productoId ? "p" + x.productoId : "c" + x.codigo;
    // La pintura maneja un solo precio de venta.
    const unico = x => x.marca === PINTURA;
    // Si el producto no tiene ese precio se muestra el publico, diciendolo.
    function precioDe(x) {
        const pedido = unico(x) ? "publico" : aparte.get(llaveDe(x)) || nivel;
        const usado = x.precios?.[pedido] ? pedido : "publico";
        return { valor: x.precios?.[usado] || null, nivel: usado, pedido };
    }
    function etiquetaPrecio(x, detalle) {
        const p = precioDe(x);
        if (!p.valor) return `<span class="cx-precio cx-sin" data-precio>Sin precio</span>`;
        const notas = [detalle, !unico(x) && (p.nivel !== nivel || p.pedido !== p.nivel) ? nombreNivel(p.nivel) : "", x.deLista ? "de lista" : ""].filter(Boolean).join(" · ");
        return `<span class="cx-precio" data-precio ${unico(x) ? "" : 'title="Toca para cambiar de precio"'}><strong>${dinero(p.valor)}</strong>${notas ? `<small>${esc(notas)}</small>` : ""}</span>`;
    }
    const siguienteNivel = x => {
        if (unico(x)) return;
        const con = NIVELES.map(n => n[0]).filter(n => x.precios?.[n]);
        if (con.length < 2) return;
        aparte.set(llaveDe(x), con[(con.indexOf(precioDe(x).nivel) + 1) % con.length]);
    };

    function insignia(stock) {
        return Number(stock) > 0
            ? `<em class="cx-si">Disponible: ${Number(stock).toLocaleString("es-MX")}</em>`
            : `<em class="cx-no">Por encargo</em>`;
    }

    // ---------- Estructura ----------

    // ---------- Pantalla del cliente ----------
    // Lo que se ve aqui se manda a la pantalla del cliente: solo nombre, foto, el precio que se esta mostrando y si hay.
    let avisoCliente = null, enviado = "", vigia = null, controlando = false;
    // Un precio de distribuidor tomado de la lista del proveedor es lo que le cuesta a la tienda: ese no sale.
    function precioCliente(x) {
        const p = precioDe(x);
        return x.deLista && p.nivel === "distribuidor" ? x.precios?.publico || null : p.valor;
    }
    function colorCliente(li, ci, mi) {
        const l = pintura.lineas[li], c = l.colores[ci], m = mi === undefined ? medidaMuestra(c) : c.medidas[mi];
        return {
            nombre: c.nombre, marca: `PintoLux ${l.linea}`, clave: c.clave, color: c.hex, foto: l.foto,
            precio: m ? precioCliente(m) : null, medida: m?.medida || "", disponible: existencia(c) > 0,
            medidas: mi === undefined ? [] : c.medidas.map((x, i) => ({ medida: x.medida, precio: precioCliente(x), disponible: x.stock > 0, elegida: i === mi }))
        };
    }
    function productoCliente(x) {
        return { codigo: x.codigo, nombre: x.nombre, marca: x.marca, foto: x.foto ? x.foto.replace("mini=1&", "") : null, precio: precioCliente(x), disponible: Number(x.stock) > 0 };
    }
    function loQueSeVe() {
        if (elegido?.paraCliente && !zona("ctPanel").hidden) return { tipo: "uno", articulos: [elegido.paraCliente()] };
        const marco = zona("ctContenido").getBoundingClientRect();
        const visibles = [...zona("ctContenido").querySelectorAll("[data-producto], [data-color]")].filter(t => {
            const r = t.getBoundingClientRect(), medio = r.top + r.height / 2;
            return medio > marco.top && medio < marco.bottom;
        }).slice(0, 8);
        const articulos = visibles.map(t => {
            if (t.dataset.color) return colorCliente(...t.dataset.color.split(":").map(Number));
            const x = lista?.items[Number(t.dataset.producto)];
            return x && productoCliente(x);
        }).filter(Boolean);
        return articulos.length ? { tipo: "lista", articulos } : null;
    }
    function avisarCliente() {
        clearTimeout(avisoCliente);
        avisoCliente = setTimeout(() => {
            const catalogo = raiz() ? loQueSeVe() : null;
            const cuerpo = JSON.stringify(catalogo ? { catalogo, control: controlando } : { origen: "catalogos" });
            if (cuerpo === enviado) return;
            enviado = cuerpo;
            fetch("/pantalla-cliente/" + (catalogo ? "mostrar" : "limpiar"), { method: "POST", headers: { "Content-Type": "application/json" }, body: cuerpo }).catch(() => { enviado = ""; });
        }, 250);
    }

    async function abrir() {
        cerrar();
        enviado = ""; controlando = false;
        const div = document.createElement("div");
        div.id = "catalogosTienda";
        div.innerHTML = `<header class="cx-barra"><nav id="ctMigas"><b>Catálogos</b></nav><div class="cx-precios" id="ctNiveles">${botonesNivel()}</div><button type="button" id="ctControl" aria-pressed="false" title="Mientras está prendido, el cliente ve lo que tú ves y sus toques no mueven nada">Controlar su pantalla</button><button type="button" id="ctCliente">Pantalla del cliente</button><button type="button" id="ctCerrar">Cerrar ✕</button></header>
            <div class="cx-cuerpo"><section id="ctContenido">${cargando()}</section><aside id="ctPanel" hidden></aside></div>`;
        document.body.appendChild(div);
        div.querySelector("#ctCerrar").onclick = cerrar;
        div.querySelector("#ctControl").onclick = e => {
            controlando = !controlando;
            e.currentTarget.classList.toggle("on", controlando);
            e.currentTarget.setAttribute("aria-pressed", String(controlando));
            e.currentTarget.textContent = controlando ? "Devolver al cliente" : "Controlar su pantalla";
            enviado = "";
            // Al devolver se quita lo que se le mostraba y vuelve a su catalogo.
            if (!controlando) fetch("/pantalla-cliente/limpiar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origen: "catalogos" }) }).catch(() => {});
            else avisarCliente();
        };
        div.querySelector("#ctCliente").onclick = () => {
            enviado = ""; avisarCliente();
            if (typeof pantallaClienteAbrirProyeccion === "function") pantallaClienteAbrirProyeccion();
        };
        // Cada cambio en pantalla (buscar, abrir, desplazar, cambiar precio) se refleja en la del cliente.
        vigia = new MutationObserver(avisarCliente);
        vigia.observe(div, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
        div.querySelector("#ctContenido").addEventListener("scroll", avisarCliente, { passive: true });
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

    const botonesNivel = () => `<span>Precio:</span>` + NIVELES.map(([v, t]) => `<button type="button" class="${v === nivel ? "on" : ""}" data-nivel="${v}">${t}</button>`).join("");

    function cambiarNivel(nuevo) {
        nivel = nuevo;
        aparte = new Map();
        localStorage.setItem(LLAVE_NIVEL, nivel);
        zona("ctNiveles").innerHTML = botonesNivel();
        repintarPrecios();
    }

    // Cambia los precios en pantalla sin volver a pedir nada ni mover la lista.
    function repintarPrecios() {
        const rejilla = raiz().querySelector("#ctRejilla");
        rejilla?.querySelectorAll("[data-producto]").forEach(t => {
            const x = lista?.items[Number(t.dataset.producto)];
            const hueco = t.querySelector("[data-precio]");
            if (x && hueco) hueco.outerHTML = etiquetaPrecio(x);
        });
        rejilla?.querySelectorAll("[data-color]").forEach(t => {
            const [li, ci] = t.dataset.color.split(":").map(Number);
            const m = medidaMuestra(pintura.lineas[li].colores[ci]);
            const hueco = t.querySelector("[data-precio]");
            if (m && hueco) hueco.outerHTML = etiquetaPrecio(m, m.medida);
        });
        if (!zona("ctPanel").hidden && elegido?.otraVez) elegido.otraVez();
    }

    const cargando = () => `<div class="cx-cargando"><span></span></div>`;

    let pidiendo = null;
    function traerInicio() {
        if (!pidiendo) pidiendo = pedir("/catalogos-tienda/inicio").then(r => { if (r.ok) datos = r; pidiendo = null; return r; });
        return pidiendo;
    }

    function cerrar() {
        const estaba = Boolean(raiz());
        vigia?.disconnect();
        raiz()?.remove();
        if (estaba) avisarCliente();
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
        zona("ctNiveles").hidden = pasos[pasos.length - 1].ver === verPintura;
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
            <span class="cx-texto"><span class="cx-nombre">${esc(x.nombre)}</span><small>${lista.marca && !aviso ? "" : esc(x.marca) + " · "}Código ${esc(x.codigo || "—")}</small>${etiquetaPrecio(x)}${insignia(x.stock)}</span></button>`).join("")
            || `<div class="cx-aviso">No hay productos con esa búsqueda.</div>`;
        zona("ctMas").hidden = lista.items.length >= lista.total;
    }

    function verProducto(indice) {
        const x = lista.items[indice];
        if (!x) return;
        elegido = { productoId: x.productoId, codigo: x.codigo, nombre: x.nombre, marca: x.marca, stock: x.stock, precio: precioDe(x).valor, dato: x, otraVez: () => verProducto(indice), paraCliente: () => productoCliente(x) };
        const panel = zona("ctPanel");
        panel.hidden = false;
        panel.innerHTML = `<button type="button" class="cx-x" data-cerrar-panel>✕</button>
            <div class="cx-grande">${x.foto ? `<img src="${esc(x.foto.replace("mini=1&", ""))}" alt="">` : `<i>Sin foto</i>`}</div>
            <h2>${esc(x.nombre)}</h2>
            <p>${esc(x.marca)} · Código ${esc(x.codigo || "—")}</p>
            <div class="cx-estado">${insignia(x.stock)}</div>
            ${tresPrecios(x)}
            ${botones()}`;
    }

    function tresPrecios(x) {
        const actual = precioDe(x).nivel;
        const sinAlta = !x.productoId;
        const opciones = unico(elegido) ? "" : `<div class="cx-tres">${NIVELES.map(([v, t]) => `<button type="button" class="${x.precios?.[v] && v === actual ? "on" : ""}" data-este="${v}" ${x.precios?.[v] ? "" : "disabled"}><span>${t}</span><strong>${x.precios?.[v] ? dinero(x.precios[v]) : "—"}</strong></button>`).join("")}</div>`;
        const solo = unico(elegido) ? `<div class="cx-solo">${x.precios?.publico ? dinero(x.precios.publico) : "Sin precio"}</div>` : "";
        return `${solo}${opciones}
            ${sinAlta && x.deLista ? `<p class="cx-nota">Todavía no está en tu inventario; el precio sale de la lista de tu proveedor.</p>` : ""}
            <button type="button" class="cx-enlace" data-cambiar-precios>${sinAlta ? "Poner mi precio a este producto" : "Cambiar precios de este producto"}</button>`;
    }

    function formularioPrecios() {
        const x = elegido.dato;
        const hueco = zona("ctPanel").querySelector("[data-cambiar-precios]");
        const campos = unico(elegido) ? [["publico", "Precio"]] : x.productoId ? NIVELES : NIVELES.slice(0, 2);
        hueco.outerHTML = `<form class="cx-editar">${campos.map(([v, t]) => `<label>${t}<input name="${v}" type="number" step="0.01" min="0" inputmode="decimal" value="${x.precios?.[v] || ""}"></label>`).join("")}
            <button type="submit" class="cx-principal">Guardar precios</button><p class="cx-nota" data-error></p></form>`;
        const forma = zona("ctPanel").querySelector(".cx-editar");
        forma.onsubmit = async e => {
            e.preventDefault();
            const valor = n => forma.elements[n].value.trim();
            if (!x.productoId) {
                const r = await pedir("/catalogos-tienda/precios/producto", { method: "PUT", body: JSON.stringify({ marca: elegido.marca, codigo: elegido.codigo, publico: valor("publico"), medio: unico(elegido) ? "" : valor("medio") }) });
                if (!r.ok) { forma.querySelector("[data-error]").textContent = r.error; return; }
                return refrescar();
            }
            if (!(Number(valor("publico")) > 0)) { forma.querySelector("[data-error]").textContent = "El precio público no puede quedar vacío."; return; }
            // En pintura solo se manda el precio de venta: los demas del inventario no se tocan.
            const nuevos = unico(elegido) ? { precioPublico: Number(valor("publico")) }
                : { precioPublico: Number(valor("publico")), precioMayoreo: valor("medio"), precioDistribuidor: valor("distribuidor") };
            const r = await pedir(`/productos/${x.productoId}/edicion-rapida`, { method: "PATCH", body: JSON.stringify(nuevos) });
            if (!r.ok) { forma.querySelector("[data-error]").textContent = r.error; return; }
            x.precios = unico(elegido) ? { ...x.precios, publico: nuevos.precioPublico }
                : { publico: nuevos.precioPublico, medio: Number(nuevos.precioMayoreo) || null, distribuidor: Number(nuevos.precioDistribuidor) || null };
            x.precio = nuevos.precioPublico;
            repintarPrecios();
        };
        forma.elements[0].select();
    }

    const refrescar = () => zona("ctBuscar") && pintura && pasos[pasos.length - 1].ver === verPintura ? verPintura() : cargarLista();

    // La lista de pintura es precio de distribuidor: aqui se dice cuanto se le gana.
    function formaRegla(regla) {
        const campo = (llave, titulo) => `<label>${titulo} <input name="${llave}v" type="number" step="0.01" min="0" inputmode="decimal" value="${regla?.[llave]?.valor ?? ""}">
            <select name="${llave}t"><option value="porcentaje">%</option><option value="monto" ${regla?.[llave]?.tipo === "monto" ? "selected" : ""}>pesos</option></select></label>`;
        return `<form class="cx-regla" id="ctRegla"><span>Ganancia sobre distribuidor:</span>${campo("publico", "Precio de venta +")}
            <button type="submit">Guardar</button><em data-error></em></form>`;
    }
    function activarRegla() {
        const forma = zona("ctRegla");
        if (!forma) return;
        forma.onsubmit = async e => {
            e.preventDefault();
            const una = llave => ({ tipo: forma.elements[llave + "t"].value, valor: forma.elements[llave + "v"].value });
            const r = await pedir("/catalogos-tienda/precios/regla", { method: "PUT", body: JSON.stringify({ marca: PINTURA, publico: una("publico") }) });
            if (!r.ok) { forma.querySelector("[data-error]").textContent = r.error; return; }
            verPintura();
        };
    }

    async function mostrarAlCliente(boton) {
        const catalogo = { tipo: "uno", articulos: [elegido.paraCliente()] };
        const cuerpo = JSON.stringify({ catalogo, control: controlando, forzar: true });
        const r = await pedir("/pantalla-cliente/mostrar", { method: "POST", body: cuerpo });
        boton.textContent = r.ok ? "✓ Ya lo está viendo" : r.error;
    }

    // Desde la tarjeta "el cliente esta viendo": abrir ese mismo producto aqui.
    async function abrirProducto(codigo, nombre) {
        await abrir();
        if (!raiz()) return;
        abrirLista({ titulo: "Búsqueda", q: codigo || nombre });
        for (let i = 0; i < 40 && raiz() && !raiz().querySelector("[data-producto]"); i++) await new Promise(r => setTimeout(r, 100));
        raiz()?.querySelector("[data-producto]")?.click();
    }
    window.abrirProductoEnCatalogos = abrirProducto;

    const botones = () => `<div class="cx-botones">${elegido.paraCliente ? `<button type="button" class="cx-secundario" data-al-cliente>Mostrar al cliente</button>` : ""}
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
        r.lineas.forEach(l => l.colores.forEach(c => c.medidas.forEach(m => m.marca = PINTURA)));
        zona("ctContenido").innerHTML = `
            <input id="ctBuscar" class="cx-busca" placeholder="Buscar por número o nombre del color…" autocomplete="off" spellcheck="false" value="${esc(pintura.q)}">
            ${r.conLista ? formaRegla(r.regla) : ""}
            <div class="cx-chips cx-lineas" id="ctLineas"></div><div class="cx-chips" id="ctSolo"></div>
            <div class="cx-rejilla" id="ctRejilla"></div>`;
        zona("ctBuscar").oninput = e => { pintura.q = limpiarBusqueda(e.target.value); pintarColores(); };
        activarRegla();
        zona("ctBuscar").focus();
        pintarColores();
    }

    const existencia = c => c.medidas.reduce((t, m) => t + Math.max(0, m.stock), 0);

    const medidaMuestra = c => c.medidas.find(m => m.stock > 0 && m.precios) || c.medidas.find(m => m.precios && /^1\s*l/i.test(m.medida)) || c.medidas.find(m => m.precios);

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
            ${medidaMuestra(c) ? etiquetaPrecio(medidaMuestra(c), medidaMuestra(c).medida) : ""}
            ${existencia(c) > 0 ? `<em class="cx-si">Disponible</em>` : `<em class="cx-no">Por encargo</em>`}</span></button>`).join("")
            || `<div class="cx-aviso">${pintura.solo ? "Ningún color disponible. Registra tus botes con su existencia para que aparezcan aquí." : "No hay colores con esa búsqueda."}</div>`;
    }

    function verColor(li, ci, mi) {
        const l = pintura.lineas[li], c = l.colores[ci];
        const elegida = mi ?? Math.max(0, c.medidas.findIndex(m => m.stock > 0));
        const m = c.medidas[elegida];
        elegido = {
            productoId: m.productoId, codigo: m.codigo, marca: PINTURA, stock: m.stock, precio: precioDe(m).valor, dato: m, otraVez: () => verColor(li, ci, elegida), paraCliente: () => colorCliente(li, ci, elegida),
            nombre: `Pintura ${l.linea} ${c.nombre} ${c.clave}${c.acabado ? " " + c.acabado : ""}, ${m.medida}`
        };
        const panel = zona("ctPanel");
        panel.hidden = false;
        panel.innerHTML = `<button type="button" class="cx-x" data-cerrar-panel>✕</button>
            <div class="cx-bote cx-bote-grande"><img src="${esc(l.foto)}" alt=""><span style="background:${esc(c.hex)}"></span></div>
            <h2>${esc(c.clave)}</h2><p>${esc(c.nombre)} · ${esc(l.linea)}${c.acabado ? " · " + esc(c.acabado) : ""}</p>
            <div class="cx-medidas">${c.medidas.map((x, i) => `<button type="button" class="${i === elegida ? "on" : ""}" data-medida="${li}:${ci}:${i}">
                <b>${esc(x.medida)}</b>${x.stock > 0 ? `<em class="cx-si">Hay ${x.stock}</em>` : `<em class="cx-no">Por encargo</em>`}<strong>${precioDe(x).valor ? dinero(precioDe(x).valor) : ""}</strong></button>`).join("")}</div>
            ${tresPrecios(m)}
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
        // Tocar el precio de una tarjeta lo cambia solo en ese producto.
        const hueco = e.target.closest("[data-precio]");
        if (hueco && (d.producto !== undefined || d.color)) {
            const x = d.producto !== undefined ? lista.items[Number(d.producto)] : medidaMuestra(pintura.lineas[d.color.split(":")[0]].colores[d.color.split(":")[1]]);
            if (x?.precios && !unico(x)) { siguienteNivel(x); return repintarPrecios(); }
        }
        if (d.nivel) return cambiarNivel(d.nivel);
        if (d.este) { aparte.set(llaveDe(elegido.dato), d.este); return repintarPrecios(); }
        if (d.cambiarPrecios !== undefined) return formularioPrecios();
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
        if (d.alCliente !== undefined) return mostrarAlCliente(b);
        if (d.vender !== undefined) return vender();
        if (d.encargo !== undefined) return encargo();
    }

    // Se adelanta la carga poco despues de abrir el programa, para que Catalogos ya este listo al tocarlo.
    setTimeout(() => { if (localStorage.getItem("nexoDispositivoToken") && !document.body.classList.contains("perfil-simple")) traerInicio(); }, 9000);

    window.abrirCatalogosTienda = abrir;
    window.cerrarCatalogosTienda = cerrar;
})();
