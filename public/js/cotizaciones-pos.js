/* Cotizaciones en la caja: guardar con folio, mandar por WhatsApp, imprimir, y la pantalla "Cotizaciones" para pasarlas a venta.
   Precio cotizado = precio normal del dia, apartado mientras la cotizacion siga vigente. Si hoy esta mas barato, se cobra el mas barato. */
(function () {
    const DIAS = [3, 7, 15, 30];
    let lista = [];
    let filtro = "pendiente";

    const esc = valor => escaparPOS(valor);
    const dinero = valor => "$" + (Number(valor) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fechaCorta = valor => new Date(valor).toLocaleDateString("es-MX", { day: "numeric", month: "short" });

    async function api(url, cuerpo) {
        const respuesta = await fetch(url, cuerpo === undefined ? {} : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(cuerpo)
        });
        const datos = await respuesta.json().catch(() => ({}));
        if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo conectar. Revisa tu internet.");
        return datos;
    }

    function cerrar() {
        document.getElementById("cotizacionModal")?.remove();
    }

    function abrirModal(html) {
        cerrar();
        const modal = document.createElement("div");
        modal.id = "cotizacionModal";
        modal.className = "cot-fondo";
        modal.innerHTML = `<div class="cot-caja" role="dialog" aria-modal="true">${html}</div>`;
        modal.addEventListener("mousedown", evento => { if (evento.target === modal) cerrar(); });
        // Las teclas de la venta (Enter para cobrar, etc.) no deben actuar mientras se escribe aqui.
        modal.addEventListener("keydown", evento => {
            evento.stopPropagation();
            if (evento.key === "Escape") cerrar();
        });
        document.body.appendChild(modal);
        return modal;
    }

    function mensajeWhatsApp(c) {
        const negocio = configuracionNegocio() || {};
        const nombre = c.clienteNombre === "Público general" ? "" : ` ${c.clienteNombre.split(" ")[0]}`;
        const lineas = c.items.slice(0, 15).map(i => `${i.cantidad} × ${i.nombre} — ${dinero(i.precioUnitario * i.cantidad)}`);
        if (c.items.length > 15) lineas.push(`y ${c.items.length - 15} productos más`);

        return [
            `Hola${nombre}, esta es tu cotización *${c.folio}* de *${negocio.ticketNombre || negocio.nombre || "la tienda"}*:`,
            "",
            ...lineas,
            "",
            ...(c.descuento > 0 ? [`Descuento: -${dinero(c.descuento)}`] : []),
            `*Total: ${dinero(c.total)}*`,
            `Precios válidos hasta el ${new Date(c.venceAt).toLocaleDateString("es-MX", { day: "numeric", month: "long" })}.`,
            "",
            "Verla completa:",
            c.enlace
        ].join("\n");
    }

    async function mandarWhatsApp(c) {
        const resultado = await window.nexoWA.enviar({ telefono: c.clienteTelefono, texto: mensajeWhatsApp(c) });
        if (resultado === "bloqueado") {
            await alertaPOS("El navegador no dejó abrir WhatsApp. Permite las ventanas emergentes e inténtalo desde Cotizaciones.", "WhatsApp", "alerta");
        }
    }

    async function imprimir(c) {
        const negocio = configuracionNegocio() || {};
        const renglones = c.items.map(i => `
            <div style="display:flex;justify-content:space-between;margin:6px 0;">
                <span>${esc(i.nombre)}<br><small>${formatearCantidad(i.cantidad, i.unidad)} x ${dinero(i.precioUnitario)}</small></span>
                <span>${dinero(i.precioUnitario * i.cantidad)}</span>
            </div>`).join("");

        const ticket = `
            <div style="width:300px;font-family:monospace;padding:20px;color:black;">
                <div style="text-align:center;margin-bottom:12px;">
                    <h2 style="margin:0;font-size:20px;">${esc(negocio.ticketNombre || negocio.nombre || "Mi negocio")}</h2>
                    <div style="font-weight:bold;margin-top:6px;">COTIZACION ${esc(c.folio || "")}</div>
                    <div style="font-size:11px;">No es un comprobante fiscal</div>
                    <div>${new Date(c.creadaAt || Date.now()).toLocaleString("es-MX")}</div>
                    <div>Cliente: ${esc(c.clienteNombre)}</div>
                </div>
                <hr>${renglones}<hr>
                ${c.descuento > 0 ? `<div style="display:flex;justify-content:space-between;"><span>DESCUENTO</span><span>-${dinero(c.descuento)}</span></div>` : ""}
                <div style="display:flex;justify-content:space-between;font-weight:bold;"><span>TOTAL</span><span>${dinero(c.total)}</span></div>
                <hr>
                <div style="text-align:center;margin-top:12px;font-size:12px;">
                    ${c.venceAt ? `Precios validos hasta el ${new Date(c.venceAt).toLocaleDateString("es-MX")}` : "Precios sujetos a cambio sin previo aviso"}
                </div>
            </div>`;

        const enviado = await imprimirTicketPOS(ticket, null, { abrirCajon: false, manual: true });
        if (!enviado) await alertaPOS("No se pudo enviar la cotización a la impresora.", "Cotización", "alerta");
    }

    function itemsDelCarrito() {
        return carrito.map(p => ({
            productoId: Number(p.id) > 0 ? Number(p.id) : null,
            codigo: p.codigo || "",
            nombre: p.nombre,
            precioUnitario: Math.round((typeof precioNetoPOS === "function" ? precioNetoPOS(p) : Number(p.precio || 0)) * 100) / 100,
            cantidad: Number(p.cantidad || 1),
            modoVenta: p.modoVenta || "bolsa",
            unidad: p.unidadVenta || "pieza"
        }));
    }

    // Boton "Cotizar" del carrito.
    window.cotizarVentaPOS = async function () {
        if (!carrito.length) {
            await alertaPOS("Agrega productos al carrito antes de cotizar.", "Carrito vacío", "alerta");
            return;
        }

        const resumen = resumenCarritoPOS();
        const cliente = clienteVentaActual || {};
        const eventId = `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let dias = 7;

        const modal = abrirModal(`
            <div class="cot-cab"><div><small>COTIZACIÓN</small><strong>${dinero(resumen.total)}</strong></div>
                <button type="button" class="cot-btn" data-a="cerrar">Cerrar</button></div>
            <label for="cotCliente">Cliente</label>
            <input id="cotCliente" maxlength="140" autocomplete="off" placeholder="Público general" value="${esc(cliente.nombre || "")}">
            <label for="cotTelefono">WhatsApp (opcional)</label>
            <input id="cotTelefono" maxlength="20" inputmode="tel" autocomplete="off" value="${esc(cliente.telefono || "")}">
            <label>Precios válidos por</label>
            <div class="cot-dias">${DIAS.map(d => `<button type="button" class="cot-btn${d === dias ? " activo" : ""}" data-dias="${d}">${d} días</button>`).join("")}</div>
            <label for="cotNota">Nota (opcional)</label>
            <input id="cotNota" maxlength="500" autocomplete="off" placeholder="Ej. Entrega a domicilio incluida">
            <p class="cot-error" hidden></p>
            <button type="button" class="cot-btn verde" data-a="whatsapp">Guardar y mandar por WhatsApp</button>
            <div class="cot-dos"><button type="button" class="cot-btn" data-a="imprimir">Guardar e imprimir</button>
                <button type="button" class="cot-btn" data-a="guardar">Solo guardar</button></div>
        `);

        modal.querySelector("#cotCliente").focus();

        modal.addEventListener("click", async evento => {
            const boton = evento.target.closest("button");
            if (!boton) return;

            if (boton.dataset.dias) {
                dias = Number(boton.dataset.dias);
                modal.querySelectorAll("[data-dias]").forEach(b => b.classList.toggle("activo", b === boton));
                return;
            }

            const accion = boton.dataset.a;
            if (accion === "cerrar") return cerrar();

            const botones = modal.querySelectorAll("button");
            botones.forEach(b => { b.disabled = true; });

            try {
                const { cotizacion } = await api("/cotizaciones", {
                    eventId,
                    dias,
                    clienteId: cliente.id || null,
                    clienteNombre: modal.querySelector("#cotCliente").value.trim(),
                    clienteTelefono: modal.querySelector("#cotTelefono").value.trim(),
                    notas: modal.querySelector("#cotNota").value.trim(),
                    items: itemsDelCarrito(),
                    descuento: resumen.descuento,
                    descuentoTipo: resumen.descuentoTipo,
                    descuentoValor: resumen.descuentoValor
                });

                // Si el cliente la acepta ahi mismo y se cobra este carrito, queda como vendida.
                carrito.forEach(p => { p.cotizacionId = cotizacion.id; });
                cerrar();

                if (accion === "whatsapp") await mandarWhatsApp(cotizacion);
                else if (accion === "imprimir") await imprimir(cotizacion);
                else await alertaPOS(`Quedó guardada como ${cotizacion.folio}.`, "Cotización guardada", "exito");
            } catch (error) {
                if (accion === "imprimir" && (error instanceof TypeError || !navigator.onLine)) {
                    cerrar();
                    await imprimir({
                        clienteNombre: cliente.nombre || "Público general",
                        items: itemsDelCarrito(),
                        descuento: resumen.descuento,
                        total: resumen.total
                    });
                    return;
                }
                const aviso = modal.querySelector(".cot-error");
                aviso.textContent = error.message;
                aviso.hidden = false;
                botones.forEach(b => { b.disabled = false; });
            }
        });
    };

    // Lo llaman cobrar() y cobrarCredito() antes de vaciar el carrito.
    window.marcarCotizacionesVendidasPOS = function (lineas, historialId) {
        const ids = new Set((lineas || []).map(p => p.cotizacionId).filter(Boolean));
        for (const id of ids) {
            api(`/cotizaciones/${id}/vendida`, { historialId: historialId || null })
                .catch(error => console.warn("No se pudo marcar la cotización como vendida", error));
        }
    };

    // ---------- pasar a venta ----------

    async function pasarAVenta(c) {
        if (carrito.length && !await confirmarPOS("El carrito tiene productos. Se van a reemplazar por los de la cotización.", "Reemplazar carrito")) return;

        const vigente = c.estado === "pendiente";
        const faltantes = [];

        carrito = [];
        descuentoCarrito = { tipo: "ninguno", valor: 0 };
        clienteVentaActual = (c.clienteId && clientesCredito.find(x => Number(x.id) === Number(c.clienteId))) || null;
        nivelPrecioActual = nivelPrecioPorDefectoDelNegocio();

        for (const item of c.items) {
            // Las lineas de promocion se vuelven a calcular solas al recotizar.
            if (!vigente && item.precioUnitario < 0) continue;

            const producto = item.productoId && todosProductos.find(p => Number(p.id) === Number(item.productoId));

            if (producto) {
                const antes = carrito.length;
                agregar(producto.id, producto.nombre, precioVentaProducto(producto), producto, { modoVenta: item.modoVenta, cantidadInicial: item.cantidad });
                if (carrito.length === antes) continue;

                const linea = carrito.filter(p => !p.promocionAuto && Number(p.id) === Number(producto.id)).pop();
                linea.cantidad = item.cantidad;

                if (vigente) {
                    const hoy = Number(linea.precio);
                    linea.precio = hoy > 0 ? Math.min(hoy, item.precioUnitario) : item.precioUnitario;
                    linea.precioCotizado = true;
                    linea.escalones = [];
                    linea.promocion = null;
                    delete linea.precioAntesEscalon;
                    delete linea.enEscalon;
                }
            } else {
                if (item.productoId) faltantes.push(item.nombre);
                carrito.push({
                    id: -(Date.now() + carrito.length),
                    nombre: item.nombre,
                    precio: item.precioUnitario,
                    cantidad: item.cantidad,
                    codigo: item.codigo,
                    codigoInterno: item.codigo,
                    unidadVenta: item.unidad,
                    modoVenta: "bolsa",
                    precioPublico: item.precioUnitario,
                    precioMayoreo: 0,
                    precioDistribuidor: 0,
                    stockDisponible: null,
                    articuloRapido: true,
                    precioCotizado: true,
                    costo: 0,
                    costoConocido: false,
                    imagenUrl: null
                });
            }
        }

        carrito.forEach(p => { p.cotizacionId = c.id; });
        if (vigente && c.descuentoTipo !== "ninguno") descuentoCarrito = { tipo: c.descuentoTipo, valor: c.descuentoValor };

        cerrar();
        mostrarPuntoVenta();
        actualizarCarrito();
        actualizarClientePOS();

        if (faltantes.length) {
            await alertaPOS(`Estos productos ya no están en tu inventario y entran sin descontar existencias: ${faltantes.join(", ")}.`, "Revisa la venta", "alerta");
        } else if (!vigente) {
            await alertaPOS("La cotización ya venció: se cargó con los precios de hoy.", "Precios actualizados", "alerta");
        }
    }

    // ---------- pantalla ----------

    function ver(c) {
        abrirModal(`
            <div class="cot-cab"><div><small>${esc(c.folio)} · ${esc(c.clienteNombre)}</small><strong>${dinero(c.total)}</strong></div>
                <button type="button" class="cot-btn" onclick="document.getElementById('cotizacionModal').remove()">Cerrar</button></div>
            <div class="cot-detalle">${c.items.map(i => `<div><span>${esc(i.cantidad)} × ${esc(i.nombre)}</span><b>${dinero(i.precioUnitario * i.cantidad)}</b></div>`).join("")}
                ${c.descuento > 0 ? `<div><span>Descuento</span><b>-${dinero(c.descuento)}</b></div>` : ""}</div>
            ${c.notas ? `<p>${esc(c.notas)}</p>` : ""}
            <div class="cot-dos"><button type="button" class="cot-btn" data-a="imprimir">Imprimir</button>
                ${c.estado === "vendida" ? "" : `<button type="button" class="cot-btn peligro" data-a="descartar">Borrar</button>`}</div>
        `).addEventListener("click", async evento => {
            const accion = evento.target.closest("button")?.dataset.a;

            if (accion === "imprimir") {
                cerrar();
                await imprimir(c);
            } else if (accion === "descartar") {
                cerrar();
                if (!await confirmarPOS(`¿Borrar la cotización ${c.folio}?`, "Borrar cotización", "alerta")) return;
                try {
                    await api(`/cotizaciones/${c.id}/descartar`, {});
                    await cargar();
                } catch (error) {
                    await alertaPOS(error.message, "Cotizaciones", "alerta");
                }
            }
        });
    }

    function vigencia(c) {
        if (c.estado === "vendida") return "";
        const dias = Math.ceil((new Date(c.venceAt) - Date.now()) / 86400000);
        if (c.estado === "vencida") return `venció el ${fechaCorta(c.venceAt)}`;
        return dias <= 1 ? "vence hoy o mañana" : `vence en ${dias} días`;
    }

    function pintarFilas() {
        const cuerpo = document.getElementById("cotFilas");
        if (!cuerpo) return;

        const busqueda = (document.getElementById("cotBuscar")?.value || "").trim().toLowerCase();
        const visibles = lista.filter(c => c.estado === filtro &&
            (!busqueda || `${c.folio} ${c.clienteNombre} ${c.clienteTelefono}`.toLowerCase().includes(busqueda)));
        const pendientes = lista.filter(c => c.estado === "pendiente");

        document.getElementById("cotResumen").textContent =
            `${pendientes.length} pendiente${pendientes.length === 1 ? "" : "s"} · ${dinero(pendientes.reduce((s, c) => s + c.total, 0))}`;

        cuerpo.innerHTML = visibles.map(c => `
            <tr data-id="${c.id}">
                <td><b>${esc(c.folio)}</b></td>
                <td>${esc(c.clienteNombre)}<small>${esc(c.clienteTelefono || "sin teléfono")}</small></td>
                <td>${fechaCorta(c.creadaAt)}<small>${vigencia(c)}</small></td>
                <td><b>${dinero(c.total)}</b></td>
                <td class="cot-acciones">
                    <button type="button" class="cot-btn" data-a="ver">Ver</button>
                    ${c.estado === "vendida" ? "" : `<button type="button" class="cot-btn" data-a="whatsapp"${c.estado === "vencida" ? " hidden" : ""}>WhatsApp</button>
                    <button type="button" class="cot-btn azul" data-a="vender">${c.estado === "vencida" ? "Cotizar de nuevo" : "Pasar a venta"}</button>`}
                </td>
            </tr>`).join("") || `<tr><td colspan="5" class="cot-vacio">No hay cotizaciones aquí.</td></tr>`;
    }

    async function cargar() {
        try {
            lista = (await api("/cotizaciones")).cotizaciones;
            pintarFilas();
        } catch (error) {
            const cuerpo = document.getElementById("cotFilas");
            if (cuerpo) cuerpo.innerHTML = `<tr><td colspan="5" class="cot-vacio">${esc(error.message)}</td></tr>`;
        }
    }

    window.mostrarCotizaciones = async function () {
        ocultarPantallasPrincipales();
        const pantalla = document.getElementById("pantallaCotizaciones");
        if (!pantalla) return;

        pantalla.style.display = "block";
        if (typeof actualizarTopbarContexto === "function") {
            actualizarTopbarContexto("Cotizaciones", "Lo que has cotizado y sigue por venderse", "cotizaciones");
        }

        filtro = "pendiente";
        pantalla.innerHTML = `
            <div class="cot-pantalla">
                <div class="cot-titulo"><h2>Cotizaciones</h2><span id="cotResumen"></span></div>
                <div class="cot-filtros">
                    <input id="cotBuscar" placeholder="Buscar por cliente o folio" autocomplete="off">
                    <button type="button" class="cot-btn activo" data-f="pendiente">Pendientes</button>
                    <button type="button" class="cot-btn" data-f="vendida">Vendidas</button>
                    <button type="button" class="cot-btn" data-f="vencida">Vencidas</button>
                </div>
                <div class="cot-tabla"><table>
                    <thead><tr><th>Folio</th><th>Cliente</th><th>Fecha</th><th>Total</th><th></th></tr></thead>
                    <tbody id="cotFilas"><tr><td colspan="5" class="cot-vacio">Cargando…</td></tr></tbody>
                </table></div>
            </div>`;

        pantalla.querySelector("#cotBuscar").addEventListener("input", pintarFilas);
        pantalla.querySelector(".cot-pantalla").addEventListener("click", async evento => {
            const boton = evento.target.closest("button");
            if (!boton) return;

            if (boton.dataset.f) {
                filtro = boton.dataset.f;
                pantalla.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("activo", b === boton));
                return pintarFilas();
            }

            const c = lista.find(x => String(x.id) === boton.closest("tr")?.dataset.id);
            if (!c) return;

            if (boton.dataset.a === "ver") ver(c);
            else if (boton.dataset.a === "whatsapp") await mandarWhatsApp(c);
            else if (boton.dataset.a === "vender") await pasarAVenta(c);
        });

        await cargar();
    };
})();
