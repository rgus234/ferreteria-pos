/* "Hacer mi inventario" en el celular: espacios (como carpetas), escanear, contar y aplicar. Rutas en inventario-guiado-server.js. */
(function () {
    const TIPOS = [["estante", "Estante"], ["panel", "Panel"], ["gabinete", "Gabinete"], ["vitrina", "Vitrina"], ["bodega", "Bodega"], ["mostrador", "Mostrador"]];
    const VENTAS = [["pieza", "Por pieza"], ["kg", "Por kilo"], ["metro", "Por metro"], ["litro", "Por litro"], ["bolsa", "Bolsa y suelto"]];
    const LLAVE_PROVEEDOR = "nexoInvProveedor";
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const norm = v => String(v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
    const cuantos = v => String(Math.round((Number(v) || 0) * 1000) / 1000);
    const llamar = (ruta, opciones = {}) => fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });
    const mandar = (ruta, metodo, cuerpo) => llamar(ruta, { method: metodo, body: JSON.stringify(cuerpo || {}) });

    let capa = null, lector = null, productos = [], porCodigo = new Map(), proveedores = [], estado = null, espacio = null, lineas = [], turno = 0;

    const q = s => capa.querySelector(s);
    const recordado = () => { try { return Number(localStorage.getItem(LLAVE_PROVEEDOR)) || 0; } catch (e) { return 0; } };
    const recordar = id => { try { localStorage.setItem(LLAVE_PROVEEDOR, String(id)); } catch (e) { /* sin almacenamiento */ } };

    function apagarCamara() {
        turno++;
        if (lector) { try { lector.stop(); } catch (e) { /* ya estaba apagada */ } lector = null; }
    }

    function cerrar() { apagarCamara(); if (capa) capa.remove(); capa = null; }

    function pantalla(titulo, atras, html) {
        apagarCamara();
        capa.innerHTML = `<header><button type="button" class="ig-atras">‹ ${atras ? "Atrás" : "Salir"}</button><h2>${esc(titulo)}</h2></header><div class="ig-cuerpo">${html}</div>`;
        q(".ig-atras").addEventListener("click", atras || cerrar);
        capa.scrollTop = 0;
    }

    const aviso = mensaje => { const p = q(".ig-error"); if (p) { p.textContent = mensaje; p.hidden = false; p.scrollIntoView({ block: "nearest" }); } };
    const falla = x => (x && x.message) || "No se pudo. Revisa tu internet.";

    // Un boton que no se puede tocar dos veces mientras guarda.
    function alTocar(boton, hacer) {
        boton.addEventListener("click", async () => {
            boton.disabled = true;
            const p = q(".ig-error"); if (p) p.hidden = true;
            try { await hacer(); } catch (x) { aviso(falla(x)); }
            boton.disabled = false;
        });
    }

    function indexar() {
        porCodigo = new Map();
        productos.forEach(p => [p.codigo, ...(p.codigos_relacionados || []).map(c => c.codigo)].forEach(c => {
            const clave = norm(c);
            if (clave && !porCodigo.has(clave)) porCodigo.set(clave, p);
        }));
    }

    async function cargarProductos() {
        const lista = await llamar("/productos");
        if (Array.isArray(lista)) { productos = lista; indexar(); }
    }

    async function cargarProveedores() {
        const d = await llamar("/proveedores");
        proveedores = Array.isArray(d?.proveedores) ? d.proveedores : [];
    }

    // ---- Espacios ----
    async function inicio() {
        pantalla("Mi inventario", null, `<p class="ig-gris">Cargando…</p>`);
        try { estado = await llamar("/inventario-guiado"); }
        catch (x) { return pantalla("Mi inventario", null, `<p class="ig-error">${esc(falla(x))}</p>`); }

        if (!estado.jornada) {
            pantalla("Mi inventario", null, `<h3>Cuenta tu mercancía por espacios</h3>
                <ol><li>Creas un espacio: un estante, un panel, la bodega…</li><li>Escaneas lo que hay ahí y pones cuántos son.</li><li>Al final revisas y aplicas.</li></ol>
                <p class="ig-gris">Tus existencias no cambian hasta que apliques. Puedes salir y seguir otro día.</p>
                <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igComenzar">Comenzar inventario</button>`);
            alTocar(q("#igComenzar"), async () => { await mandar("/inventario-guiado", "POST"); await inicio(); });
            return;
        }

        const hay = estado.espacios.length;
        pantalla("Mi inventario", null, `<p class="ig-gris">${estado.productos} ${estado.productos === 1 ? "producto contado" : "productos contados"}</p>
            ${estado.espacios.map(e => `<button type="button" class="ig-fila" data-espacio="${e.id}"><span><b>${esc(e.nombre)}</b><small>${e.terminado ? "✓ Terminado" : "Contando"}</small></span><em>${e.productos}</em></button>`).join("")}
            <h3>${hay ? "Otro espacio" : "Crea tu primer espacio"}</h3>
            <div class="ig-chips">${TIPOS.map(([id, t], i) => `<button type="button" data-tipo="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
            <input id="igNombre" maxlength="60" autocomplete="off" aria-label="Nombre del espacio">
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igCrear">Crear y entrar</button>
            ${estado.productos ? `<button type="button" class="ig-secundario" id="igRevisar">Revisar y terminar</button>` : ""}
            <button type="button" class="ig-texto" id="igCancelar">Cancelar este inventario</button>`);

        const campo = q("#igNombre");
        const sugerir = tipo => { campo.value = `${TIPOS.find(t => t[0] === tipo)[1]} ${estado.espacios.filter(e => e.tipo === tipo).length + 1}`; };
        sugerir(TIPOS[0][0]);
        capa.querySelectorAll("[data-tipo]").forEach(b => b.addEventListener("click", () => {
            capa.querySelectorAll("[data-tipo]").forEach(x => x.classList.toggle("activo", x === b));
            sugerir(b.dataset.tipo);
        }));
        capa.querySelectorAll("[data-espacio]").forEach(b => b.addEventListener("click", () => entrar(estado.espacios.find(e => e.id === Number(b.dataset.espacio)))));
        alTocar(q("#igCrear"), async () => {
            const d = await mandar("/inventario-guiado/espacios", "POST", { nombre: campo.value, tipo: q("[data-tipo].activo").dataset.tipo });
            await entrar(d.espacio);
        });
        q("#igRevisar")?.addEventListener("click", revisar);
        const cancelar = q("#igCancelar");
        alTocar(cancelar, async () => {
            if (cancelar.dataset.seguro !== "si") { cancelar.dataset.seguro = "si"; cancelar.textContent = "¿Borrar lo contado? Toca otra vez"; return; }
            await mandar("/inventario-guiado/cancelar", "POST");
            await inicio();
        });
    }

    // ---- Dentro de un espacio ----
    async function entrar(e) {
        espacio = e;
        try { lineas = (await llamar(`/inventario-guiado/espacios/${espacio.id}`)).lineas; }
        catch (x) { return aviso(falla(x)); }
        escanear();
    }

    function escanear(mensaje) {
        pantalla(espacio.nombre, inicio, `${mensaje ? `<p class="ig-ok">${esc(mensaje)}</p>` : ""}
            <div class="ig-camara"><video playsinline muted></video><button type="button" id="igCamara">Encender cámara</button></div>
            <input id="igBuscar" type="search" autocomplete="off" placeholder="Sin código: busca por nombre">
            <div id="igResultados"></div>
            <p class="ig-error" hidden></p>
            <h3>Contado aquí (${lineas.length})</h3>
            ${lineas.map(l => `<button type="button" class="ig-fila" data-linea="${l.productoId}"><span><b>${esc(l.nombre)}</b>${l.sueltas ? `<small>+ ${cuantos(l.sueltas)} sueltas</small>` : ""}</span><em>${cuantos(l.cantidad)}</em></button>`).join("") || `<p class="ig-gris">Todavía nada.</p>`}
            <button type="button" class="ig-secundario" id="igTermine">Terminé este espacio</button>`);

        const video = q("video"), encender = q("#igCamara");
        const prender = async () => {
            const mio = turno;
            encender.hidden = true;
            try {
                const nuevo = await window.iniciarLectorCodigosDueno(video, codigoLeido);
                // Si ya se salio de esta pantalla mientras abria la camara, se apaga.
                if (mio !== turno) nuevo.stop(); else lector = nuevo;
            } catch (x) { if (mio === turno) { encender.hidden = false; aviso("No pude abrir la cámara. Puedes buscar por nombre."); } }
        };
        encender.addEventListener("click", prender);
        prender();

        const buscar = q("#igBuscar"), lista = q("#igResultados");
        buscar.addEventListener("input", () => {
            const palabras = norm(buscar.value).split(" ").filter(Boolean);
            if (!palabras.length) { lista.innerHTML = ""; return; }
            const hallados = productos.filter(p => { const t = norm(`${p.nombre} ${p.codigo} ${p.marca}`); return palabras.every(w => t.includes(w)); }).slice(0, 8);
            lista.innerHTML = hallados.map(p => `<button type="button" class="ig-fila" data-producto="${p.id}"><span><b>${esc(p.nombre)}</b></span></button>`).join("")
                + `<button type="button" class="ig-secundario" data-nuevo>No está: agregarlo</button>`;
            lista.querySelectorAll("[data-producto]").forEach(b => b.addEventListener("click", () => contar(productos.find(p => p.id === Number(b.dataset.producto)))));
            lista.querySelector("[data-nuevo]").addEventListener("click", () => nuevoProducto("", buscar.value.trim()));
        });
        buscar.addEventListener("keydown", ev => {
            // Lector de mostrador conectado al celular: manda el codigo y Enter.
            if (ev.key !== "Enter") return;
            ev.preventDefault();
            const codigo = buscar.value.trim();
            if (/^\S{4,}$/.test(codigo)) codigoLeido(codigo);
        });

        capa.querySelectorAll("[data-linea]").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => p.id === Number(b.dataset.linea));
            if (producto) contar(producto);
        }));
        alTocar(q("#igTermine"), async () => { await mandar(`/inventario-guiado/espacios/${espacio.id}`, "PATCH", { terminado: true }); await inicio(); });
    }

    function codigoLeido(codigo) {
        const producto = porCodigo.get(norm(codigo));
        if (producto) contar(producto); else nuevoProducto(codigo, "");
    }

    // Proveedor: se elige tocando, nunca se escribe suelto. "Otro" crea uno (o reutiliza el que ya exista con ese nombre).
    function pintarProveedores(zona, elegido) {
        const orden = [...proveedores].sort((a, b) => (b.id === elegido) - (a.id === elegido) || Number(b.productos) - Number(a.productos));
        const sinFijo = proveedores.some(p => norm(p.nombre) === "sin proveedor fijo");
        zona.innerHTML = `<label>Proveedor</label><div class="ig-chips">${orden.map(p => `<button type="button" data-proveedor="${p.id}" class="${p.id === elegido ? "activo" : ""}">${esc(p.nombre)}</button>`).join("")}
            ${sinFijo ? "" : `<button type="button" data-sinfijo>Sin proveedor fijo</button>`}<button type="button" data-otro>Otro…</button></div>
            <div class="ig-otro" hidden><input maxlength="80" placeholder="Nombre del proveedor"><button type="button">Agregar</button></div>`;

        const marcar = id => zona.querySelectorAll("[data-proveedor]").forEach(b => b.classList.toggle("activo", Number(b.dataset.proveedor) === id));
        const crear = async nombre => {
            let id;
            try {
                const d = await mandar("/proveedores", "POST", { nombre });
                id = d?.proveedor?.id || d?.id;
            } catch (x) {
                await cargarProveedores();
                const ya = proveedores.find(p => norm(p.nombre) === norm(nombre));
                if (!ya) throw x;
                id = ya.id;
            }
            await cargarProveedores();
            if (!id) id = proveedores.find(p => norm(p.nombre) === norm(nombre))?.id;
            pintarProveedores(zona, id);
        };

        zona.querySelectorAll("[data-proveedor]").forEach(b => b.addEventListener("click", () => marcar(Number(b.dataset.proveedor))));
        zona.querySelector("[data-otro]").addEventListener("click", () => { zona.querySelector(".ig-otro").hidden = false; zona.querySelector(".ig-otro input").focus(); });
        zona.querySelector("[data-sinfijo]")?.addEventListener("click", ev => alguno(ev.target, () => crear("Sin proveedor fijo")));
        const agregar = zona.querySelector(".ig-otro button");
        agregar.addEventListener("click", () => { const nombre = zona.querySelector(".ig-otro input").value.trim(); if (nombre) alguno(agregar, () => crear(nombre)); });

        async function alguno(boton, hacer) {
            boton.disabled = true;
            try { await hacer(); } catch (x) { aviso(falla(x)); boton.disabled = false; }
        }
    }

    const proveedorElegido = () => Number(q("[data-proveedor].activo")?.dataset.proveedor) || 0;

    function guardado(mensaje, antes, ahora) {
        escanear(mensaje + (Number(antes) !== Number(ahora) ? ` Nexo tenía ${cuantos(antes)}.` : ""));
    }

    // ---- Contar un producto que ya existe ----
    async function contar(producto) {
        const enBolsa = Boolean(producto.permite_venta_pieza);
        const sinProveedor = !producto.proveedor_id && !String(producto.proveedor || "").trim();
        const unidad = enBolsa ? "Bolsas o cajas cerradas" : { kg: "Kilos", metro: "Metros", litro: "Litros" }[producto.unidad_venta] || "Cuántos hay aquí";

        pantalla(espacio.nombre, () => escanear(), `<h3>${esc(producto.nombre)}</h3>
            <p class="ig-gris">${producto.codigo ? esc(producto.codigo) + " · " : ""}$${cuantos(producto.precio_publico || producto.precio)}</p>
            <p class="ig-gris" id="igOtros"></p>
            <label>${unidad}</label>
            <div class="ig-cant"><button type="button" data-paso="-1">−</button><input id="igCantidad" type="number" inputmode="decimal" min="0" step="any"><button type="button" data-paso="1">+</button></div>
            ${enBolsa ? `<label>Piezas sueltas</label><input id="igSueltas" type="number" inputmode="numeric" min="0" step="1">` : ""}
            ${sinProveedor ? `<div id="igProveedores"></div>` : ""}
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igGuardar">Guardar y seguir</button>
            ${lineas.some(l => l.productoId === producto.id) ? `<button type="button" class="ig-texto" id="igQuitar">Quitar de este espacio</button>` : ""}`);

        if (sinProveedor) pintarProveedores(q("#igProveedores"), recordado());
        const campo = q("#igCantidad");
        const aqui = lineas.find(l => l.productoId === producto.id);
        if (aqui) { campo.value = aqui.cantidad; if (enBolsa) q("#igSueltas").value = aqui.sueltas; }
        capa.querySelectorAll("[data-paso]").forEach(b => b.addEventListener("click", () => { campo.value = cuantos(Math.max(0, (Number(campo.value) || 0) + Number(b.dataset.paso))); }));

        alTocar(q("#igGuardar"), async () => {
            const sueltas = enBolsa ? q("#igSueltas").value : "";
            if (campo.value === "" && !sueltas) throw new Error("Escribe cuántos hay.");
            const proveedorId = sinProveedor ? proveedorElegido() : 0;
            if (sinProveedor && !proveedorId) throw new Error("Elige el proveedor.");
            const d = await mandar(`/inventario-guiado/espacios/${espacio.id}/productos/${producto.id}`, "PUT", { cantidad: Number(campo.value) || 0, sueltas: Number(sueltas) || 0, proveedorId });
            if (proveedorId) { producto.proveedor_id = proveedorId; recordar(proveedorId); }
            const cantidad = Number(campo.value) || 0;
            lineas = [{ productoId: producto.id, nombre: producto.nombre, cantidad, sueltas: Number(sueltas) || 0 }, ...lineas.filter(l => l.productoId !== producto.id)];
            const enOtros = q("#igOtros").dataset.total;
            // La diferencia solo tiene sentido si no se ha contado en otro espacio.
            guardado(`Guardado: ${producto.nombre}.`, enOtros ? cantidad : d.antes, cantidad);
        });
        const quitar = q("#igQuitar");
        if (quitar) alTocar(quitar, async () => {
            await mandar(`/inventario-guiado/espacios/${espacio.id}/productos/${producto.id}`, "DELETE");
            lineas = lineas.filter(l => l.productoId !== producto.id);
            escanear(`Quitado: ${producto.nombre}.`);
        });

        const otros = q("#igOtros");
        try {
            const d = await llamar(`/inventario-guiado/productos/${producto.id}`);
            const demas = d.contado.filter(c => c.espacioId !== espacio.id);
            if (demas.length && otros.isConnected) {
                otros.textContent = "Además ya se contó en: " + demas.map(c => `${c.espacio} (${cuantos(c.cantidad)})`).join(", ") + ". Aquí pon solo lo de este espacio.";
                otros.dataset.total = "si";
            }
        } catch (x) { /* solo es informativo */ }
    }

    // ---- Producto nuevo ----
    function nuevoProducto(codigo, nombre) {
        let foto = "", venta = "pieza";
        pantalla("Producto nuevo", () => escanear(), `${codigo ? `<p class="ig-gris">Código ${esc(codigo)}</p>` : ""}
            <label class="ig-foto">📷 <span>Tomar foto</span><input type="file" accept="image/*" capture="environment" hidden></label>
            <label>Nombre</label><input id="igNombreProducto" maxlength="160" autocomplete="off" value="${esc(nombre)}">
            <div id="igProveedores"></div>
            <label>Precio público</label><input id="igPrecio" type="number" inputmode="decimal" min="0" step="any">
            <label>Medio mayoreo (si lo manejas)</label><input id="igMayoreo" type="number" inputmode="decimal" min="0" step="any">
            <label>¿Cómo se vende?</label><div class="ig-chips">${VENTAS.map(([id, t], i) => `<button type="button" data-venta="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
            <div id="igBolsa" hidden><label>Piezas por bolsa o caja</label><input id="igPorBolsa" type="number" inputmode="numeric" min="1"><label>Precio por pieza suelta</label><input id="igPrecioPieza" type="number" inputmode="decimal" min="0" step="any"></div>
            <label id="igEtiquetaCuantos">Cuántos hay aquí</label><input id="igCuantos" type="number" inputmode="decimal" min="0" step="any">
            <div id="igSueltasNuevo" hidden><label>Piezas sueltas aquí</label><input id="igSueltas" type="number" inputmode="numeric" min="0"></div>
            <details><summary>Más datos</summary><label>Precio distribuidor</label><input id="igDistribuidor" type="number" inputmode="decimal" min="0" step="any"></details>
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igGuardar">Guardar y seguir</button>`);

        pintarProveedores(q("#igProveedores"), recordado());
        capa.querySelectorAll("[data-venta]").forEach(b => b.addEventListener("click", () => {
            venta = b.dataset.venta;
            capa.querySelectorAll("[data-venta]").forEach(x => x.classList.toggle("activo", x === b));
            q("#igBolsa").hidden = q("#igSueltasNuevo").hidden = venta !== "bolsa";
            q("#igEtiquetaCuantos").textContent = { kg: "Kilos aquí", metro: "Metros aquí", litro: "Litros aquí", bolsa: "Bolsas o cajas cerradas aquí" }[venta] || "Cuántos hay aquí";
        }));
        q(".ig-foto input").addEventListener("change", async ev => {
            const archivo = ev.target.files[0];
            if (!archivo) return;
            try { foto = await redimensionarImagenCanvasDueno(archivo); q(".ig-foto span").textContent = "Foto lista ✓"; }
            catch (x) { aviso(falla(x)); }
        });

        alTocar(q("#igGuardar"), async () => {
            const nom = q("#igNombreProducto").value.replace(/\s+/g, " ").trim();
            const precio = Number(q("#igPrecio").value), proveedorId = proveedorElegido();
            const cantidad = q("#igCuantos").value, sueltas = Number(q("#igSueltas").value) || 0;
            const porBolsa = Number(q("#igPorBolsa").value) || 0;
            if (!nom) throw new Error("Escribe el nombre.");
            if (!proveedorId) throw new Error("Elige el proveedor.");
            if (!(precio > 0)) throw new Error("Escribe el precio.");
            if (venta === "bolsa" && !(porBolsa > 0)) throw new Error("Escribe cuántas piezas trae la bolsa.");
            if (cantidad === "" && !sueltas) throw new Error("Escribe cuántos hay.");

            // Se da de alta en cero: la cantidad entra al aplicar el inventario, como todo lo demas.
            const cuerpo = {
                nombre: nom, codigo, proveedorId, proveedor: proveedores.find(p => p.id === proveedorId)?.nombre || "",
                precio, precioPublico: precio, stock: 0, unidadVenta: venta,
                precioMayoreo: Number(q("#igMayoreo").value) || undefined,
                precioDistribuidor: Number(q("#igDistribuidor").value) || undefined,
                ...(venta === "bolsa" ? { permiteVentaPieza: true, piezasPorBolsa: porBolsa, factorConversion: porBolsa, unidadSuelta: "pieza", precioPieza: Number(q("#igPrecioPieza").value) || undefined, precioPiezaPublico: Number(q("#igPrecioPieza").value) || undefined } : {})
            };
            const d = await mandar("/agregar-producto", "POST", cuerpo);
            const producto = { ...d.producto, id: d.productoId, precio_publico: precio, unidad_venta: venta, permite_venta_pieza: venta === "bolsa", proveedor_id: proveedorId, codigos_relacionados: [] };
            productos.push(producto); indexar(); recordar(proveedorId);

            await mandar(`/inventario-guiado/espacios/${espacio.id}/productos/${producto.id}`, "PUT", { cantidad: Number(cantidad) || 0, sueltas, proveedorId });
            lineas = [{ productoId: producto.id, nombre: nom, cantidad: Number(cantidad) || 0, sueltas }, ...lineas];

            let nota = "";
            if (foto) {
                try {
                    const codigoFoto = producto.codigo || (await mandar(`/productos/${producto.id}/generar-codigo`, "POST"))?.codigo;
                    if (!codigoFoto) throw new Error("sin codigo");
                    await mandar(`/fotos-producto/${encodeURIComponent(codigoFoto)}/principal`, "POST", { imagenBase64: foto });
                } catch (x) { nota = " La foto no se pudo subir."; }
            }
            escanear(`Agregado: ${nom}.${nota}`);
        });
    }

    // ---- Revisar y aplicar ----
    async function revisar() {
        pantalla("Revisar", inicio, `<p class="ig-gris">Cargando…</p>`);
        let filas;
        try { filas = (await llamar("/inventario-guiado/revision")).filas; }
        catch (x) { return pantalla("Revisar", inicio, `<p class="ig-error">${esc(falla(x))}</p>`); }
        const cambian = filas.filter(f => f.contado !== f.antes || f.sueltas !== f.antesSueltas);

        pantalla("Revisar", inicio, `<p><b>${filas.length}</b> contados · <b>${cambian.length}</b> cambian de cantidad</p>
            <p class="ig-gris">Lo que no contaste se queda como está. Revisa los de arriba: son las diferencias más grandes.</p>
            ${cambian.slice(0, 150).map(f => `<div class="ig-fila"><span><b>${esc(f.nombre)}</b><small>Nexo tenía ${cuantos(f.antes)}${f.sueltas || f.antesSueltas ? ` · sueltas ${cuantos(f.antesSueltas)} → ${cuantos(f.sueltas)}` : ""}</small></span><em>${cuantos(f.contado)}</em></div>`).join("")}
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igAplicar">Terminar y aplicar</button>`);

        const aplicar = q("#igAplicar");
        alTocar(aplicar, async () => {
            if (aplicar.dataset.seguro !== "si") { aplicar.dataset.seguro = "si"; aplicar.textContent = "¿Cambiar las existencias? Toca otra vez"; return; }
            const d = await mandar("/inventario-guiado/aplicar", "POST");
            await cargarProductos().catch(() => {});
            pantalla("Listo", null, `<p class="ig-ok">Se actualizaron ${d.aplicados} de ${d.contados} productos contados.</p><button type="button" class="ig-principal" id="igSalir">Salir</button>`);
            q("#igSalir").addEventListener("click", cerrar);
        });
    }

    window.abrirInventarioGuiado = async function () {
        cerrar();
        capa = document.createElement("div");
        capa.className = "ig";
        document.body.appendChild(capa);
        pantalla("Mi inventario", null, `<p class="ig-gris">Cargando…</p>`);
        try { await Promise.all([cargarProductos(), cargarProveedores()]); }
        catch (x) { return pantalla("Mi inventario", null, `<p class="ig-error">${esc(falla(x))}</p>`); }
        await inicio();
    };

    const estilo = document.createElement("style");
    estilo.textContent = `.ig{position:fixed;inset:0;z-index:2000;overflow-y:auto;background:var(--bg,#f2f3f6);color:var(--text,#111827)}
.ig header{position:sticky;top:0;z-index:4;display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top,0px) + 12px) 16px 12px;background:var(--surface,#fff);border-bottom:1px solid var(--line,#e3e6ec)}
.ig h2{margin:0;font-size:18px}.ig h3{margin:18px 0 8px;font-size:17px}.ig ol{padding-left:20px;line-height:1.7}
.ig .ig-cuerpo{max-width:560px;margin:0 auto;padding:14px 16px 60px}
.ig button{width:auto;margin:0;font:inherit;cursor:pointer}
.ig .ig-atras{padding:6px 0;border:0;background:none;color:#1f62c4;font-weight:800;box-shadow:none}
.ig label{display:block;margin:14px 0 6px;font-size:13px;font-weight:700;opacity:.75}
.ig input:not([type=file]){box-sizing:border-box;width:100%;margin:0;padding:13px;border:1px solid var(--line,#cbd5e1);border-radius:12px;background:var(--surface,#fff);color:inherit;font-size:16px}
.ig .ig-principal,.ig .ig-secundario{display:block;width:100%;margin-top:14px;padding:15px;border-radius:13px;font-weight:800;font-size:16px}
.ig .ig-principal{border:0;background:#1f62c4;color:#fff}
.ig .ig-secundario{border:1px solid var(--line,#d6dae2);background:var(--surface,#fff);color:inherit}
.ig .ig-texto{display:block;margin:18px auto 0;border:0;background:none;color:#dc2626;font-weight:700;box-shadow:none}
.ig .ig-fila{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;margin-top:8px;padding:13px 14px;border:1px solid var(--line,#e3e6ec);border-radius:14px;background:var(--surface,#fff);color:inherit;text-align:left;box-shadow:none}
.ig .ig-fila span{flex:1;min-width:0}.ig .ig-fila b{display:block}.ig .ig-fila small{display:block;opacity:.65}
.ig .ig-fila em{font-style:normal;font-weight:800;font-size:18px}
.ig .ig-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}
.ig .ig-chips button{padding:10px 14px;border:1px solid var(--line,#d6dae2);border-radius:11px;background:var(--surface,#fff);color:inherit;font-weight:700;box-shadow:none}
.ig .ig-chips button.activo{border-color:#1f62c4;background:#1f62c4;color:#fff}
.ig .ig-otro{display:flex;gap:8px}.ig .ig-otro[hidden],.ig [hidden]{display:none!important}
.ig .ig-otro button{flex:none;padding:0 16px;border:0;border-radius:12px;background:#1f62c4;color:#fff;font-weight:800}
.ig .ig-camara{position:relative;height:190px;margin-bottom:12px;overflow:hidden;border-radius:14px;background:#0b0d12;display:grid;place-items:center}
.ig .ig-camara video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ig .ig-camara #igCamara{position:relative;padding:11px 18px;border:0;border-radius:11px;background:#1f62c4;color:#fff;font-weight:800}
.ig .ig-cant{display:flex;gap:10px}.ig .ig-cant button{flex:none;width:60px;border:0;border-radius:12px;background:rgba(31,98,196,.14);color:inherit;font-size:28px}
.ig .ig-cant input{text-align:center;font-size:30px!important;font-weight:800}
.ig .ig-foto{padding:15px;border:2px dashed rgba(31,98,196,.45);border-radius:13px;text-align:center;opacity:1;cursor:pointer}
.ig details{margin-top:14px}.ig summary{font-weight:700;cursor:pointer}
.ig .ig-ok{padding:11px 13px;border-radius:12px;background:rgba(4,120,87,.13);color:#047857;font-weight:700}
.ig .ig-error{color:#dc2626;font-weight:700}.ig .ig-gris{opacity:.65}`;
    document.head.appendChild(estilo);
})();
