// Abarrotes: se escaneo un codigo que no esta en el inventario y hay un cliente esperando. Ventanita rapida con foto, nombre y precio
// sugerido (por los otros sabores del mismo tamano, o el del catalogo): se guarda el producto y se cobra en el mismo paso.
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const aviso = (m, tipo) => { if (typeof mostrarToastPOS === "function") mostrarToastPOS(m, tipo ? { tipo } : undefined); };
    const el = id => document.getElementById("aec_" + id);
    let actual = null;

    function sugerir() {
        const catalogo = actual.catalogo;
        const h = window.precioDeHermanos(el("nombre").value, catalogo?.marca, typeof todosProductos !== "undefined" ? todosProductos : []);
        const publico = Number(catalogo?.publico) || 0;
        const precio = el("precio");
        // Lo que el cajero ya tecleo no se pisa.
        if (!actual.tecleado) precio.value = h ? h.precio : (publico || "");
        el("porque").textContent = h
            ? `Sugerido: en $${h.precio.toFixed(2)} tienes “${h.ejemplo}”${h.iguales > 1 ? ` y ${h.iguales - 1} más` : ""}.`
            : publico ? "Precio de lista del catálogo. Revísalo." : "No tengo un precio para sugerirte: escribe el tuyo.";
    }

    window.cerrarAltaEnCaja = function () {
        if (actual?.enviando) return;
        document.getElementById("altaEnCaja")?.remove();
        actual?.resolver();
        actual = null;
        document.getElementById("codigoBarras")?.focus();
    };

    window.abrirAltaEnCaja = function (codigo, catalogo) {
        window.cerrarAltaEnCaja();
        return new Promise(resolver => {
            actual = { codigo, catalogo, resolver, tecleado: false, enviando: false };
            const modal = document.createElement("div");
            modal.id = "altaEnCaja";
            modal.className = "aec-fondo";
            modal.innerHTML = `<form class="aec-caja" role="dialog" aria-modal="true" aria-labelledby="aec_titulo">
                <h3 id="aec_titulo">${catalogo ? "Todavía no lo tienes" : "Producto nuevo"}</h3>
                <div class="aec-fila"><div class="aec-foto" id="aec_foto" aria-hidden="true">📦</div>
                    <label>Nombre<input id="aec_nombre" type="text" autocomplete="off" value="${esc(catalogo?.nombre || "")}" placeholder="Ej. Jugo Jumex durazno 335 ml"><small>Código ${esc(codigo)}</small></label></div>
                <label>Precio<input id="aec_precio" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="0.00"></label>
                <p id="aec_porque" class="aec-porque" aria-live="polite"></p>
                <div class="aec-botones"><button type="button" class="aec-no" onclick="cerrarAltaEnCaja()">Cancelar</button><button type="submit" class="aec-si" id="aec_guardar">Guardar y cobrar</button></div>
            </form>`;
            document.body.appendChild(modal);
            modal.querySelector("form").addEventListener("submit", e => { e.preventDefault(); guardar(); });
            modal.addEventListener("keydown", e => { if (e.key === "Escape") window.cerrarAltaEnCaja(); e.stopPropagation(); });
            el("precio").addEventListener("input", () => { actual.tecleado = true; });
            el("nombre").addEventListener("input", sugerir);
            sugerir();
            (el("nombre").value ? el("precio") : el("nombre")).focus();
            if (el("nombre").value) el("precio").select();
            ponerFoto(codigo);
        });
    };

    async function ponerFoto(codigo) {
        try {
            const d = await (await fetch(`/banco-imagenes-existe/${encodeURIComponent(codigo)}`)).json();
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

        const { codigo, catalogo } = actual;
        const boton = el("guardar");
        actual.enviando = true;
        boton.disabled = true;
        boton.textContent = "Guardando…";

        try {
            const r = await fetch("/agregar-producto", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    nombre, codigo, precio, precioPublico: precio, precioMayoreo: precio, precioDistribuidor: precio, stock: 1,
                    marca: catalogo?.marca || "", categoria: catalogo?.categoria || "", subcategoria: "", categoriaNexoId: catalogo?.categoriaNexoId || null,
                    catalogoMaestroId: catalogo?.catalogoMaestroId || null, unidadVenta: "pieza", tipoProducto: catalogo ? "catalogo" : "manual", visiblePos: true
                })
            });
            const datos = await r.json().catch(() => ({}));

            // Quien no puede dar de alta productos igual cobra: va como articulo rapido y no se guarda.
            if (r.status === 403) {
                agregarArticuloRapido(nombre, precio, 1);
                aviso("Cobrado como artículo rápido. Tu usuario no puede guardar productos.");
            } else {
                const id = Number(datos.productoId);
                if (!r.ok || datos.success === false || !(id > 0)) throw new Error(datos.error || "No se pudo guardar el producto.");
                const producto = { ...datos.producto, id, nombre, precio, stock: 1 };
                if (typeof todosProductos !== "undefined" && Array.isArray(todosProductos)) todosProductos.push(producto);
                agregar(id, nombre, precio, producto);
                aviso("Guardado y agregado a la venta.");
            }
            actual.enviando = false;
            window.cerrarAltaEnCaja();
        } catch (error) {
            actual.enviando = false;
            boton.disabled = false;
            boton.textContent = "Guardar y cobrar";
            aviso(error.message || "No se pudo guardar el producto.", "error");
        }
    }
})();
