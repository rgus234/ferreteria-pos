// Abarrotes: se escaneo un codigo que no esta en el inventario y hay un cliente esperando. Ventanita rapida con foto, nombre y precio
// sugerido (por los otros sabores del mismo tamano, o el del catalogo): se guarda el producto y se cobra en el mismo paso.
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const aviso = (m, tipo) => { if (typeof mostrarToastPOS === "function") mostrarToastPOS(m, tipo ? { tipo } : undefined); };
    const el = id => document.getElementById("aec_" + id);
    let actual = null;

    // Computadora (por defecto). El celular manda el suyo.
    const medioPC = () => ({
        productos: () => (typeof todosProductos !== "undefined" ? todosProductos : []),
        async pedir(url, opciones) {
            const r = await fetch(url, opciones);
            return { status: r.status, datos: await r.json().catch(() => ({})) };
        },
        cobrar(producto) {
            if (typeof todosProductos !== "undefined" && Array.isArray(todosProductos)) todosProductos.push(producto);
            agregar(producto.id, producto.nombre, producto.precio, producto);
        },
        rapido: (nombre, precio) => agregarArticuloRapido(nombre, precio, 1),
        cerrar: () => document.getElementById("codigoBarras")?.focus()
    });

    function sugerir() {
        const catalogo = actual.catalogo;
        const elegido = actual.elegido;
        const h = window.precioDeHermanos(el("nombre").value, catalogo?.marca || elegido?.marca, actual.productos);
        const publico = Number(catalogo?.publico) || 0;
        const marca = elegido ? { precio: elegido.precio, marca: elegido.marca } : window.precioSugerido?.(el("nombre").value, catalogo?.marca);
        const precio = el("precio");
        // Lo que el cajero ya tecleo no se pisa.
        if (!actual.tecleado) {
            precio.value = h ? h.precio : (marca?.precio || publico || "");
            // Se vuelve a marcar: si no, lo que teclee el cajero se pega al sugerido (18 + 19 = 1819).
            if (document.activeElement === precio) precio.select();
        }
        el("porque").textContent = h
            ? `Sugerido: en $${h.precio.toFixed(2)} tienes “${h.ejemplo}”${h.iguales > 1 ? ` y ${h.iguales - 1} más` : ""}.${marca && marca.precio !== h.precio ? ` ${marca.marca} sugiere $${marca.precio}.` : ""}`
            : marca ? `Precio que sugiere ${marca.marca}.`
            : publico ? "Precio de lista del catálogo. Revísalo." : "No tengo un precio para sugerirte: escribe el tuyo.";
    }

    // "¿Es alguno de estos?": si el codigo no esta en ningun catalogo, lo que el cajero teclea busca en las listas del proveedor.
    function mostrarOpciones() {
        const caja = el("opciones");
        if (!caja) return;
        const hallados = !actual.catalogo && !actual.elegido ? window.buscarEnLista?.(el("nombre").value) || [] : [];
        caja.hidden = !hallados.length;
        caja.innerHTML = hallados.length ? `<strong>¿Es alguno de estos?</strong>` + hallados.map(p =>
            `<button type="button" class="aec-opcion" data-n="${p.n}">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : `<span class="aec-sin" aria-hidden="true">📦</span>`}<span>${esc(p.nombre)}</span><b>$${p.precio}</b></button>`).join("") : "";
    }

    function elegir(numero) {
        const item = (window.LISTA_BIMBO || []).find(p => p.n === Number(numero));
        if (!item || !actual || actual.enviando) return;
        actual.elegido = item;
        el("nombre").value = item.nombre;
        if (item.foto) el("foto").innerHTML = `<img src="${esc(item.foto)}" alt="">`;
        mostrarOpciones();
        sugerir();
        el("precio").focus();
        el("precio").select();
    }

    window.cerrarAltaEnCaja = function (guardado) {
        if (actual?.enviando) return;
        document.getElementById("altaEnCaja")?.remove();
        const antes = actual;
        actual = null;
        antes?.resolver(guardado === true);
        antes?.medio.cerrar?.();
    };

    window.abrirAltaEnCaja = function (codigo, catalogo, medio = medioPC()) {
        window.cerrarAltaEnCaja();
        return new Promise(resolver => {
            actual = { codigo, catalogo, resolver, medio, productos: [], tecleado: false, enviando: false };
            const abierta = actual;
            const modal = document.createElement("div");
            modal.id = "altaEnCaja";
            modal.className = "aec-fondo";
            modal.innerHTML = `<form class="aec-caja" role="dialog" aria-modal="true" aria-labelledby="aec_titulo">
                <h3 id="aec_titulo">${catalogo ? "Todavía no lo tienes" : "Producto nuevo"}</h3>
                <div class="aec-fila"><div class="aec-foto" id="aec_foto" aria-hidden="true">📦</div>
                    <label>Nombre<input id="aec_nombre" type="text" autocomplete="off" value="${esc(catalogo?.nombre || "")}" placeholder="${catalogo ? "Ej. Jugo Jumex durazno 335 ml" : "Escribe qué es: nito, pan, tostadas…"}"><small>Código ${esc(codigo)}</small></label></div>
                <div class="aec-opciones" id="aec_opciones" hidden></div>
                <label>Precio<input id="aec_precio" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="0.00"></label>
                <p id="aec_porque" class="aec-porque" aria-live="polite"></p>
                <div class="aec-botones"><button type="button" class="aec-no" onclick="cerrarAltaEnCaja()">Cancelar</button><button type="submit" class="aec-si" id="aec_guardar">${esc(medio.boton || "Guardar y cobrar")}</button></div>
            </form>`;
            document.body.appendChild(modal);
            modal.querySelector("form").addEventListener("submit", e => { e.preventDefault(); guardar(); });
            modal.addEventListener("keydown", e => { if (e.key === "Escape") window.cerrarAltaEnCaja(); e.stopPropagation(); });
            el("precio").addEventListener("input", () => { actual.tecleado = true; });
            // Si cambia el nombre a mano ya no es el que eligio de la lista.
            el("nombre").addEventListener("input", () => {
                if (actual.elegido) { actual.elegido = null; el("foto").textContent = "📦"; }
                mostrarOpciones();
                sugerir();
            });
            el("opciones").addEventListener("click", e => { const b = e.target.closest(".aec-opcion"); if (b) elegir(b.dataset.n); });
            sugerir();
            // La lista puede tardar en el celular: la ventana abre ya y el precio aparece en cuanto llega.
            Promise.resolve(medio.productos()).then(lista => {
                if (actual !== abierta) return;
                abierta.productos = lista || [];
                sugerir();
            }).catch(() => {});
            (el("nombre").value ? el("precio") : el("nombre")).focus();
            if (el("nombre").value) el("precio").select();
            ponerFoto(codigo);
        });
    };

    async function ponerFoto(codigo) {
        try {
            const d = (await actual.medio.pedir(`/banco-imagenes-existe/${encodeURIComponent(codigo)}`)).datos;
            const marco = el("foto");
            if (d.ok && d.existe && d.imagenUrl && marco) marco.innerHTML = `<img src="${esc(d.imagenUrl)}" alt="">`;
        } catch (error) { /* sin foto se queda el icono */ }
    }

    async function guardar() {
        if (!actual || actual.enviando) return;
        const nombre = el("nombre").value.trim();
        const precio = Number(el("precio").value);
        if (!nombre) { el("nombre").focus(); return aviso("Escribe el nombre.", "error"); }
        // Un precio de 6 cifras o mas es un codigo de barras que cayo en la casilla del precio.
        if (!(precio > 0) || precio >= 100000) { el("precio").value = ""; el("precio").focus(); return aviso("Escribe el precio.", "error"); }

        const { codigo, catalogo, medio, elegido } = actual;
        const boton = el("guardar");
        actual.enviando = true;
        boton.disabled = true;
        boton.textContent = "Guardando…";

        try {
            const { status, datos } = await medio.pedir("/agregar-producto", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    nombre, codigo, precio, precioPublico: precio, precioMayoreo: precio, precioDistribuidor: precio, stock: 1,
                    marca: catalogo?.marca || elegido?.marca || "", categoria: catalogo?.categoria || "", subcategoria: "", categoriaNexoId: catalogo?.categoriaNexoId || null,
                    catalogoMaestroId: catalogo?.catalogoMaestroId || null, unidadVenta: "pieza", tipoProducto: catalogo ? "catalogo" : "manual", visiblePos: true
                })
            });
            // Quien no puede dar de alta productos igual cobra: va como articulo rapido y no se guarda.
            if (status === 403) {
                medio.rapido(nombre, precio);
                aviso("Cobrado como artículo rápido. Tu usuario no puede guardar productos.");
            } else {
                const id = Number(datos.productoId);
                if (status >= 400 || datos.success === false || !(id > 0)) throw new Error(datos.error || "No se pudo guardar el producto.");
                const producto = { ...datos.producto, id, nombre, precio, stock: 1 };
                // Nexo aprende el codigo para todas las tiendas. Va aparte: si falla, el cobro no se detiene.
                if (elegido) Promise.resolve(medio.pedir("/listas-proveedor/aprender", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigo, numero: elegido.n }) })).catch(() => {});
                medio.cobrar(producto);
                aviso(medio.listo || "Guardado y agregado a la venta.");
            }
            actual.enviando = false;
            window.cerrarAltaEnCaja(true);
        } catch (error) {
            actual.enviando = false;
            boton.disabled = false;
            boton.textContent = medio.boton || "Guardar y cobrar";
            aviso(error.message || "No se pudo guardar el producto.", "error");
        }
    }
})();
