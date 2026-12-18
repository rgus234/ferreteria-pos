/* Movimientos de un producto en el celular (kardex): ventas, cambios, recepciones, ajustes y conteos.
   Se abre desde el detalle de un producto en Inventario ("Ver movimientos"). Solo lectura; usa GET /productos/:id/kardex. */
(function () {
    const ETIQUETAS = { venta: "Venta", devolucion: "Devolución", cambio: "Cambio", recepcion: "Recepción", ajuste: "Ajuste", conteo: "Conteo" };
    const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const num = n => Number(n).toLocaleString("es-MX", { maximumFractionDigits: 3 });
    const fecha = f => { const d = new Date(f); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); };

    window.abrirKardexProductoDueno = async function (id, dias) {
        const detalle = typeof duenoProductoDetalleActual !== "undefined" ? duenoProductoDetalleActual : null;
        const productoId = id || detalle?.id;
        if (!productoId) return;

        if (typeof cerrarDetalleProductoDueno === "function") cerrarDetalleProductoDueno();
        const contenido = document.getElementById("duenoProductoFormContenido");
        const overlay = document.getElementById("duenoProductoFormOverlay");
        if (!contenido || !overlay) return;

        const volver = () => { if (typeof cerrarFormularioProductoDueno === "function") cerrarFormularioProductoDueno(); abrirDetalleProductoInventarioDueno(productoId); };
        window.volverDeKardexDueno = volver;
        contenido.innerHTML = `<h2>Movimientos</h2><p class="dueno-estado">Cargando...</p>`;
        overlay.style.display = "flex";

        let datos;
        try {
            datos = await fetchAutenticado(`/productos/${encodeURIComponent(productoId)}/kardex?dias=${dias || 90}`);
            if (!datos || !datos.ok) throw new Error("sin datos");
        } catch (error) {
            contenido.innerHTML = `<h2>Movimientos</h2><p class="dueno-estado">No se pudieron cargar. Revisa tu internet.</p><button type="button" class="dueno-boton-secundario" onclick="volverDeKardexDueno()">Volver</button>`;
            return;
        }

        const p = datos.producto;
        const lista = datos.movimientos.map(m => {
            const mueve = m.entrada > 0 ? `<b class="dkx-entra">+${num(m.entrada)}</b>` : `<b class="dkx-sale">-${num(m.salida)}</b>`;
            const antes = m.antes !== undefined ? `<small>de ${num(m.antes)} a ${num(m.despues)}</small>` : "";
            return `<li><div class="dkx-fila"><span class="dkx-tipo dkx-${esc(m.tipo)}">${esc(ETIQUETAS[m.tipo] || m.tipo)}</span>${mueve}</div>
                <div class="dkx-detalle">${esc(m.detalle)}</div>
                <small>${esc(fecha(m.fecha))}${m.usuario ? " · " + esc(m.usuario) : ""}${antes ? " · " : ""}${antes}</small></li>`;
        }).join("");

        contenido.innerHTML = `
            <h2>Movimientos</h2>
            <p class="dueno-estado"><strong>${esc(p.nombre)}</strong></p>
            <div class="dkx-resumen">
                <div><span>Hoy hay</span><strong>${num(p.existencia)}</strong></div>
                <div><span>Entró</span><strong class="dkx-entra">+${num(datos.totales.entradas)}</strong></div>
                <div><span>Salió</span><strong class="dkx-sale">-${num(datos.totales.salidas)}</strong></div>
            </div>
            <div class="dkx-rango">${[30, 90, 365].map(d => `<button type="button" class="${d === datos.dias ? "activo" : ""}" onclick="abrirKardexProductoDueno(${Number(productoId)}, ${d})">${d === 365 ? "1 año" : d + " días"}</button>`).join("")}</div>
            ${datos.movimientos.length ? `<ul class="dkx-lista">${lista}</ul>` : `<p class="dueno-estado">No hay movimientos en este tiempo.</p>`}
            <p class="dueno-estado dkx-nota">${datos.recortado ? "Se muestran los más recientes. " : ""}Aquí aparecen ventas, cambios, recepciones, ajustes y conteos.</p>
            <button type="button" class="dueno-boton-secundario" onclick="volverDeKardexDueno()">Volver al producto</button>`;
    };
})();
