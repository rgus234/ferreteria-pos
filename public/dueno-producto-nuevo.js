/* Producto nuevo en el celular, igual que en la computadora (public/js/agregar-guiado.js): primero el catalogo, luego buscar y escoger,
   y los datos con 4 tipos, 4 precios, venta suelta y "Guardar y agregar otro". Solo para negocios con ferreteria; los demas siguen igual. */
(function () {
    const CATALOGOS = { truper: { nombre: "Truper", ayuda: "por nombre o código" }, gafi: { nombre: "Gafi", ayuda: "por nombre o clave" } };
    const TIPOS = { catalogo: "Con código", manual: "Sin código", granel: "Granel", servicio: "Servicio" };
    const POR = { kg: "kilo", metro: "metro", litro: "litro", pieza: "pieza", bolsa: "bolsa", caja: "caja" };
    const UNIDADES = [["pieza", "Pieza"], ["bolsa", "Bolsa"], ["caja", "Caja"], ["metro", "Metro"], ["kg", "Kilo"], ["litro", "Litro"]];
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const json = (url, cuerpo, metodo = "POST") => fetchAutenticado(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });

    let capa = null, v = {}, tipo = "catalogo", paso = 1, catalogo = "truper", resultados = [], gafi = null, origen = null, verRegla = false;
    let codigoLeido = "", precioDeTuLista = false, vinoDeBusqueda = false, ultimaBusqueda = "", masAbierto = false, turno = 0, guardando = false;
    let foto = null, turnoFoto = 0, fotoElegida = false, fotoCatalogo = "", maestroId = null, categorias = [], alGuardar = null;
    // El estante o bodega se conserva al "agregar otro": se suele acomodar varios en el mismo lugar.
    let lugar = null;
    let reglas = { margen: 30, sumaBarato: 15, sumaCaro: 10, corte: 100 };
    try { catalogo = localStorage.getItem("nexoCatalogoAlta") === "gafi" ? "gafi" : "truper"; } catch (e) { /* sin almacenamiento */ }

    const valor = id => String(v[id] ?? "").trim();
    const num = id => Number(valor(id)) || 0;
    const q = s => capa.querySelector(s);

    // Los datos en blanco: nada del producto anterior se queda.
    function limpiar() {
        v = { unidadVenta: "pieza", unidadSuelta: "pieza" };
        foto = null; fotoElegida = false; fotoCatalogo = ""; maestroId = null;
        gafi = null; origen = null; precioDeTuLista = false; vinoDeBusqueda = false; verRegla = false; masAbierto = false;
    }

    function abrir(opciones = {}) {
        cerrar();
        estilos();
        capa = document.createElement("div");
        capa.className = "pn-capa";
        capa.addEventListener("click", clic);
        capa.addEventListener("input", escrito);
        capa.addEventListener("change", cambiado);
        capa.addEventListener("keydown", tecla);
        document.body.appendChild(capa);
        limpiar(); lugar = null; tipo = "catalogo"; alGuardar = opciones.alGuardar || null; codigoLeido = "";
        pintarPaso1();
        fetchAutenticado("/categorias-nexo").then(d => { categorias = d.departamentos || []; if (paso === 3) pintarFormulario(); }).catch(() => { categorias = []; });
        fetchAutenticado("/negocio-actual/ajustes").then(d => { const g = d.ajustes?.precios?.gafi; if (g) reglas = { ...reglas, ...g }; }).catch(() => {});
        if (opciones.codigo) escaneado(String(opciones.codigo).trim());
    }

    function cerrar() { capa?.remove(); capa = null; }

    const pantalla = (cuerpo, atras) => {
        capa.innerHTML = `<header><button type="button" class="pn-atras" data-pn="atras">${atras ? "‹ Atrás" : "‹ Salir"}</button><h2>Producto nuevo</h2></header>
            <div class="pn-tipos">${Object.keys(TIPOS).map(t => `<button type="button" class="${t === tipo ? "on" : ""}" data-tipo="${t}">${TIPOS[t]}</button>`).join("")}</div>
            <div class="pn-cuerpo">${cuerpo}</div>`;
        capa.scrollTop = 0;
    };
    const logo = id => `<img src="img/catalogos/logos/${id}.png" alt="${CATALOGOS[id].nombre}">`;

    // ---------- paso 1: en que catalogo ----------

    function pintarPaso1() {
        paso = 1; tipo = "catalogo"; limpiar(); codigoLeido = "";
        pantalla(`<div class="pn-caja"><h3>¿En qué catálogo lo busco?</h3>
            <div class="pn-catalogos">${Object.keys(CATALOGOS).map(id => `<button type="button" class="pn-cat ${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}<small>${CATALOGOS[id].ayuda}</small></button>`).join("")}</div>
            <button type="button" class="pn-principal" data-pn="camara">📷 Escanear código de barras</button>
            <div class="pn-busca"><input id="pnEscaneo" autocomplete="off" inputmode="numeric" enterkeyhint="search" placeholder="o escribe el código"><button type="button" class="pn-principal" data-pn="codigo">Buscar</button></div>
            <p class="pn-aviso" id="pnAviso" hidden></p></div>
            <button type="button" data-pn="mano">No está en ninguno: lo escribo yo</button>`);
    }

    // Un codigo de barras se busca en todo lo que el negocio tenga, sin tener que escoger catalogo.
    async function escaneado(codigo) {
        if (!codigo || !capa) return;
        const ya = typeof buscarProductoPorCodigoDueno === "function" ? await buscarProductoPorCodigoDueno(codigo).catch(() => null) : null;
        if (ya && await nexoConfirmar(`"${ya.nombre}" ya está en tu inventario con ese código.`, { titulo: "Ya tienes este producto", aceptar: "Editarlo", cancelar: "Cancelar" })) { cerrar(); abrirDetalleProductoInventarioDueno(ya.id); return; }
        try {
            const d = await fetchAutenticado(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(codigo)}`);
            if (d.producto) {
                limpiar();
                aplicar(d.producto);
                v.nuevoCodigo = codigo; codigoLeido = codigo;
                return formulario("catalogo");
            }
        } catch (error) { /* sin conexion: se sigue con la busqueda por nombre */ }
        codigoLeido = codigo; v.nuevoCodigo = codigo;
        const aviso = capa && q("#pnAviso");
        if (aviso) { aviso.hidden = false; aviso.textContent = `El código ${codigo} es nuevo. Toca Truper o Gafi y búscalo por nombre: el código ya quedó puesto.`; }
    }

    // ---------- paso 2: buscar y escoger ----------

    function pintarPaso2(texto) {
        paso = 2;
        pantalla(`<div class="pn-pestanas">${Object.keys(CATALOGOS).map(id => `<button type="button" class="${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}</button>`).join("")}</div>
            <div class="pn-busca"><input id="pnTexto" type="search" enterkeyhint="search" autocomplete="off" placeholder="Nombre o ${catalogo === "gafi" ? "clave" : "código"}" value="${esc(texto || "")}"><button type="button" class="pn-principal" data-pn="buscar">Buscar</button></div>
            <div id="pnOtro"></div><div id="pnLista"></div>
            <button type="button" data-pn="mano">No está: lo escribo yo</button>`, true);
        resultados = [];
        setTimeout(() => q("#pnTexto")?.focus(), 60);
    }

    async function buscarEn(cat, texto) {
        if (cat === "gafi") return (await fetchAutenticado(`/gafi-captura/buscar?q=${encodeURIComponent(texto)}`)).productos.map(p => ({ ...p, cat, clave: p.clave || p.codigo, muestra: p.precio }));
        return (await fetchAutenticado(`/catalogo-proveedor/buscar-nombre?q=${encodeURIComponent(texto)}`)).productos.map(p => ({ ...p, cat, clave: p.codigo, muestra: p.publico }));
    }

    function pintarLista() {
        const zona = q("#pnLista");
        if (!zona) return;
        zona.innerHTML = resultados.length ? `<p class="pn-ayuda">${resultados.length === 40 ? "Más de 40 resultados: escribe algo más." : `${resultados.length} ${resultados.length === 1 ? "resultado" : "resultados"}`}</p>`
            + resultados.map((p, i) => `<button type="button" class="pn-res" data-res="${i}"><span><b>${esc(p.nombre)}</b><small>${p.cat === "gafi" ? "Clave" : "Código"} ${esc(p.clave)}${p.marca ? " · " + esc(p.marca) : ""}</small></span><em>${Number(p.muestra) ? "$" + p.muestra : ""}</em></button>`).join("") : "";
    }

    async function buscar() {
        const texto = String(q("#pnTexto")?.value || "").trim();
        const zona = q("#pnLista"), aviso = q("#pnOtro");
        if (texto.length < 2 || !zona) return;
        const mio = ++turno, otro = catalogo === "gafi" ? "truper" : "gafi";
        zona.innerHTML = `<p class="pn-ayuda">Buscando…</p>`; aviso.innerHTML = "";
        try {
            resultados = await buscarEn(catalogo, texto);
            if (mio !== turno) return;
            pintarLista();
            if (resultados.length) return;
            // No esta en el elegido: se revisa el otro y se le pregunta.
            const otros = await buscarEn(otro, texto).catch(() => []);
            if (mio !== turno) return;
            aviso.innerHTML = otros.length
                ? `<div class="pn-aviso"><b>No está en ${CATALOGOS[catalogo].nombre}. Está en el catálogo de ${CATALOGOS[otro].nombre}:</b><p>${esc(otros[0].nombre)}${otros.length > 1 ? ` y ${otros.length - 1} más` : ""}</p><button type="button" class="pn-principal" data-cat="${otro}">Ver en ${CATALOGOS[otro].nombre}</button></div>`
                : `<div class="pn-aviso"><b>No lo encontré en Truper ni en Gafi.</b><p>Prueba con menos palabras, o escríbelo tú.</p></div>`;
        } catch (error) { if (mio === turno) zona.innerHTML = `<p class="pn-aviso">${esc(error.message)}</p>`; }
    }

    // Pasa a los datos lo que trae un producto de catalogo.
    function aplicar(p) {
        Object.assign(v, {
            nuevoNombre: p.nombre || "", nuevaMarca: p.marca || "", nuevoCodigoInterno: p.codigoInterno || p.codigoFabricante || "",
            precioDistribuidor: p.distribuidor || "", precioMayoreo: p.medioMayoreo || "", precioPublico: p.publico || "", precioMayor: p.mayoreo || ""
        });
        maestroId = p.catalogoMaestroId || null;
        if (p.categoriaNexoId) v.categoriaNexoId = String(p.categoriaNexoId);
        if (p.proveedor) v.nuevoProveedor = p.proveedor;
    }

    async function escoger(i) {
        const p = resultados[i];
        if (!p) return;
        const barras = codigoLeido;
        ultimaBusqueda = String(q("#pnTexto")?.value || "");
        limpiar();
        vinoDeBusqueda = true;
        if (p.cat === "gafi") {
            gafi = p;
            aplicar({ nombre: p.nombre, marca: p.marca, codigoInterno: p.clave, distribuidor: p.precio });
            v.nuevoProveedor = "Gafi";
        } else {
            const d = await fetchAutenticado(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(p.codigo)}&proveedor=truper`).catch(() => ({}));
            let producto = d.producto || { nombre: p.nombre, marca: p.marca, publico: p.publico };
            // A Truper le faltan precios de venta en cientos de productos: se toman de la lista propia del negocio, con la misma clave.
            if (!Number(producto.medioMayoreo) && !Number(producto.publico)) {
                const propio = (await fetchAutenticado(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(p.codigo)}&proveedor=diprofer`).catch(() => ({}))).producto;
                if (propio && (Number(propio.medioMayoreo) || Number(propio.publico))) {
                    producto = { ...producto, distribuidor: propio.distribuidor || producto.distribuidor, medioMayoreo: propio.medioMayoreo, publico: propio.publico };
                    precioDeTuLista = true;
                }
            }
            aplicar(producto);
            v.nuevoCodigoInterno = p.codigo;
            v.nuevoProveedor = "Truper";
        }
        v.nuevoCodigo = barras || p.codigoBarras || "";
        formulario("catalogo");
    }

    // ---------- paso 3: los datos ----------

    // "Kilo de clavo ... en caja de 10 kg" o "Bolsa con 100 pijas": se acomoda solo.
    function detectarPresentacion() {
        const nombre = valor("nuevoNombre");
        const caja = nombre.match(/caja de (\d+) ?kg/i), bolsa = nombre.match(/^(bolsa|caja) (?:con|c\/) ?(\d+)/i);
        if (/^kilo de /i.test(nombre)) {
            tipo = "granel"; v.unidadVenta = "kg";
            v.nuevoNombre = nombre.replace(/^kilo de /i, "").replace(/\s*(en )?caja de \d+ ?kg/i, "").replace(/^./, c => c.toUpperCase());
            if (caja) { v.presentacionCompra = "caja"; v.factorConversion = caja[1]; }
        } else if (bolsa) {
            v.unidadVenta = bolsa[1].toLowerCase(); v.piezasPorBolsa = bolsa[2];
        }
    }

    function formulario(nuevoTipo, detectar = true) {
        tipo = nuevoTipo; paso = 3;
        const proveedor = gafi ? "gafi" : /truper/i.test(valor("nuevoProveedor")) ? "truper" : null;
        origen = proveedor ? { proveedor, clave: valor("nuevoCodigoInterno") } : null;
        if (detectar) { detectarPresentacion(); calcularGafi(); }
        pintarFormulario();
    }

    // Cual de los tres cobra la caja, segun lo configurado en el negocio.
    const campoQueCobra = () => ({ publico: "precioPublico", distribuidor: "precioMayor" }[window.duenoNivelPrecio] || "precioMayoreo");
    const precioDeCaja = () => num(campoQueCobra()) || num("precioPublico") || num("precioMayoreo") || num("precioMayor");

    const entrada = (etiqueta, id, extra = "") => `<label class="pn-c"><span>${etiqueta}</span><input data-f="${id}" autocomplete="off" value="${esc(v[id])}" ${extra}></label>`;
    const numero = (etiqueta, id) => entrada(etiqueta, id, `type="number" min="0" step="any" inputmode="decimal"`);
    const fila = (...x) => `<div class="pn-fila">${x.join("")}</div>`;
    const opciones = (dato, actual, lista) => `<div class="pn-op">${Object.keys(lista).map(k => `<button type="button" class="${k === actual ? "on" : ""}" data-${dato}="${k}">${lista[k]}</button>`).join("")}</div>`;
    const lista = (etiqueta, id, pares) => `<label class="pn-c"><span>${etiqueta}</span><select data-f="${id}">${pares.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(v[id] ?? "") ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const precios = () => {
        const c = [["Distribuidor (te cuesta)", "precioDistribuidor"], ["Mayoreo", "precioMayor"], ["Medio mayoreo", "precioMayoreo"], ["Público", "precioPublico"]]
            .map(([etiqueta, id]) => numero(id === campoQueCobra() ? `${etiqueta} <i class="pn-cobra">● la caja cobra este</i>` : etiqueta, id));
        return fila(c[0], c[1]) + fila(c[2], c[3]);
    };

    function bloqueSueltas() {
        const unidad = valor("unidadVenta") || "pieza";
        if (!["bolsa", "caja"].includes(unidad)) return "";
        const si = Boolean(v.permiteVentaPieza);
        return `<h4>¿También la vendes suelta?</h4>${opciones("suelta", si ? "si" : "no", { si: "Sí", no: "No" })}`
            + (si ? fila(lista("Suelta por", "unidadSuelta", UNIDADES), numero(`Cuánto trae cada ${unidad}`, "piezasPorBolsa"))
                + fila(numero(`Precio por ${POR[valor("unidadSuelta")] || "pieza"}`, "precioPieza"), numero("Sueltas que ya tienes", "piezasSueltasIniciales")) + `<p class="pn-ayuda" id="pnSaca"></p>` : "");
    }

    const departamentoActual = () => categorias.find(d => d.subcategorias.some(s => String(s.id) === valor("categoriaNexoId")))?.departamento || valor("departamento");

    function bloqueMas() {
        const departamento = departamentoActual();
        v.departamento = departamento;
        const subs = categorias.find(d => d.departamento === departamento)?.subcategorias || [];
        return `<details class="pn-mas" ${masAbierto ? "open" : ""}><summary>Más datos: categoría, ofertas, garantía…</summary>
            ${categorias.length ? `<h4>Categoría</h4>${fila(lista("Categoría", "departamento", [["", "Sin categoría"], ...categorias.map(d => [d.departamento, d.departamento])]))}${fila(lista("Subcategoría", "categoriaNexoId", [["", "—"], ...subs.map(s => [s.id, s.nombre])]))}` : ""}
            ${tipo === "servicio" ? "" : `<h4>Precio por cantidad (mayoreo)</h4>${[1, 2, 3].map(i => fila(numero("Desde cuántas", "pcDesde" + i), numero("Precio de cada una", "pcPrecio" + i))).join("")}`}
            <h4>Oferta (ejemplo: lleva 3, paga 2)</h4>${fila(numero("Lleva", "pmLleva"), numero("Paga", "pmPaga"))}${fila(entrada("Desde", "pmDesde", 'type="date"'), entrada("Hasta", "pmHasta", 'type="date"'))}
            <h4>Garantía</h4><label class="pn-si"><input type="checkbox" data-marca="tieneGarantia" ${v.tieneGarantia ? "checked" : ""}> Tiene garantía</label>${fila(entrada("Detalle", "garantiaDetalle", 'placeholder="ej. 3 meses contra defectos"'))}
            <h4>Otros datos</h4>${fila(entrada("Marca", "nuevaMarca"), entrada("Ubicación", "nuevaUbicacion"))}${fila(entrada("Proveedor", "nuevoProveedor"), entrada("Caducidad", "nuevaFechaCaducidad", 'type="date"'))}${fila(entrada("Notas", "nuevaDescripcion"))}</details>`;
    }

    function pintarFormulario() {
        const unidad = valor("unidadVenta") || "pieza";
        const marca = origen && (tipo === "catalogo" || tipo === "granel")
            ? `<div class="pn-marca">${logo(origen.proveedor)}<span>Tomado ${origen.proveedor === "gafi" ? "de la lista de Gafi" : "del catálogo de Truper"}${origen.clave ? " · clave " + esc(origen.clave) : ""}</span><button type="button" data-pn="otra">Buscar otro</button></div>`
            : tipo === "catalogo" ? `<div class="pn-marca"><span></span><button type="button" data-pn="otra">Buscar en catálogo</button></div>` : "";
        const nombre = fila(entrada("Nombre", "nuevoNombre"));
        const existencias = titulo => `<h4>${titulo}</h4><div class="pn-fila pn-tres">${numero(unidad === "caja" ? "Cajas cerradas" : unidad === "bolsa" ? "Bolsas cerradas" : "Tienes", "nuevoStock")}${numero("Mínimo", "stockMinimo")}${numero("Máximo", "nuevoStockMaximo")}</div>`;
        const regla = gafi ? `<p class="pn-ayuda"><span id="pnCuenta"></span> <button type="button" class="pn-liga" data-pn="regla">Cambiar regla</button></p>`
            + (verRegla ? [["margen", "Arriba del costo (%)"], ["corte", "Barato si llega hasta ($)"], ["sumaBarato", "Sumar a lo barato ($)"], ["sumaCaro", "Sumar a lo caro ($)"]].map(([k, t]) => fila(`<label class="pn-c"><span>${t}</span><input type="number" min="0" step="any" inputmode="decimal" data-regla="${k}" value="${reglas[k]}"></label>`)).join("") : "") : "";
        const faltaPrecio = precioDeTuLista ? '<p class="pn-ayuda">Precios tomados de tu lista de precios.</p>'
            : origen?.proveedor === "truper" && !num("precioMayoreo") && !num("precioPublico") ? '<p class="pn-ayuda pn-falta">El catálogo de Truper no trae precio de venta de este. Escríbelo.</p>' : "";
        const codigoBarras = `<div class="pn-fila pn-codigo">${entrada("Código de barras", "nuevoCodigo", 'placeholder="Escanéalo"')}<button type="button" data-pn="escanearCampo">📷 Escanear</button></div>`;
        let cuerpo;
        if (tipo === "servicio") {
            cuerpo = `<h4>Qué haces</h4>${nombre}<h4>Cuánto cobras</h4>${fila(numero("Precio", "precioPublico"), numero("Te cuesta (opcional)", "precioDistribuidor"))}<p class="pn-ayuda">No lleva existencias, mínimo ni máximo.</p>`;
        } else if (tipo === "manual") {
            cuerpo = `<h4>Qué es</h4>${nombre}<h4>Cómo se vende</h4>${opciones("unidad", unidad, { pieza: "Pieza", bolsa: "Bolsa", caja: "Caja", metro: "Metro" })}
                <h4>Precios</h4>${precios()}<p class="pn-ayuda" id="pnGanas"></p>${bloqueSueltas()}${existencias("Cuánto hay")}`;
        } else if (tipo === "granel") {
            const varios = unidad === "kg" ? "kilos" : unidad + "s";
            cuerpo = `${marca}<h4>Qué es</h4>${nombre}<h4>Se vende por</h4>${opciones("unidad", unidad, { kg: "Kilo", metro: "Metro", litro: "Litro" })}
                <h4>Precios por ${POR[unidad] || "kilo"}</h4>${precios()}
                <h4>Cómo te llega (opcional)</h4>${fila(entrada("Viene en", "presentacionCompra", `placeholder="caja, saco, rollo"`), numero(`Cuántos ${varios} trae`, "factorConversion"))}
                ${existencias(`Cuánto hay, en ${varios}`)}`;
        } else {
            cuerpo = `${marca}${nombre}${fila(entrada("Clave", "nuevoCodigoInterno"))}${codigoBarras}
                <h4>${["bolsa", "caja"].includes(unidad) ? `La ${unidad} completa` : "Precios"}</h4>${precios()}${regla}${faltaPrecio}
                <h4>Se vende por</h4>${opciones("unidad", unidad, { pieza: "Pieza", bolsa: "Bolsa", caja: "Caja" })}${bloqueSueltas()}${existencias("Cuánto hay")}`;
        }
        const arriba = capa.scrollTop, mismaPantalla = Boolean(q("#pnDatos"));
        const donde = window.NexoMovil?.elegirLugar && tipo !== "servicio" ? `<h4>¿Dónde lo vas a poner?</h4><button type="button" data-pn="lugar">${lugar ? esc(lugar.ruta || lugar.nombre) : "Elegir o escanear lugar (opcional)"}</button>` : "";
        pantalla(`<div class="pn-caja"><h4>Foto</h4><div class="pn-foto" id="pnFoto">Buscando foto…</div>
                <div class="pn-fila"><label class="pn-boton">📷 Tomar foto<input type="file" accept="image/*" capture="environment" data-foto hidden></label><label class="pn-boton">🖼️ Galería<input type="file" accept="image/*" data-foto hidden></label></div></div>
            <div class="pn-caja" id="pnDatos">${cuerpo}${donde}${bloqueMas()}</div>
            <div class="pn-caja"><h4>Así queda en la caja</h4><b id="pnNombreCaja"></b><div id="pnPrecioCaja"></div><p class="pn-ayuda" id="pnNotaCaja"></p></div>
            <button type="button" class="pn-principal" data-pn="guardar">Guardar</button><button type="button" data-pn="seguir">Guardar y agregar otro</button><button type="button" data-pn="cancelar">Cancelar</button>`, true);
        if (mismaPantalla) capa.scrollTop = arriba;
        q(".pn-mas").addEventListener("toggle", e => { masAbierto = e.target.open; });
        refrescar();
        ponerFoto();
    }

    // Lo que se ve abajo y las cuentas, sin repintar (no se pierde el cursor).
    function refrescar() {
        const unidad = valor("unidadVenta"), precio = precioDeCaja();
        const poner = (id, texto) => { const e = q("#" + id); if (e) e.textContent = texto; };
        const suelta = ["bolsa", "caja"].includes(unidad);
        poner("pnNombreCaja", valor("nuevoNombre") || "Sin nombre todavía");
        poner("pnPrecioCaja", `$${precio}${tipo === "granel" ? " / " + (unidad === "kg" ? "kg" : POR[unidad]) : suelta && tipo !== "servicio" ? " " + unidad : ""}`);
        poner("pnNotaCaja", tipo === "granel" && precio ? `Si piden $20, la caja calcula ${(20 / precio).toFixed(3)} ${unidad === "kg" ? "kg" : POR[unidad]}.`
            : v.permiteVentaPieza && num("precioPieza") ? `$${num("precioPieza")} suelto.` : "");
        poner("pnSaca", num("piezasPorBolsa") && num("precioPieza") ? `Vendida suelta sacas $${Math.round(num("piezasPorBolsa") * num("precioPieza") * 100) / 100} por ${unidad}.` : "");
        poner("pnGanas", num("precioDistribuidor") && precio ? `Ganas $${Math.round((precio - num("precioDistribuidor")) * 100) / 100} por cada uno.` : "");
        if (gafi) {
            const costo = num("precioDistribuidor"), medio = num("precioMayoreo"), suma = medio <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro;
            poner("pnCuenta", costo ? `Costo + ${reglas.margen}% = $${medio} · +$${suma} = $${num("precioPublico")}.` : "Escribe el costo y calculo los precios.");
        }
    }

    function calcularGafi() {
        const costo = num("precioDistribuidor");
        if (!gafi || !(costo > 0)) return;
        const medio = Math.ceil(Math.round(costo * (100 + reglas.margen)) / 100);
        v.precioMayoreo = medio;
        v.precioPublico = medio + (medio <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro);
        for (const id of ["precioMayoreo", "precioPublico"]) { const e = capa?.querySelector(`[data-f="${id}"]`); if (e) e.value = v[id]; }
    }

    // Donde puede haber foto: el Banco de Nexo y el fabricante, las del negocio y la del catalogo del proveedor.
    async function buscarFoto(codigo) {
        const c = encodeURIComponent(codigo);
        for (const [ruta, campo] of [["/explorar-nexo/foto/", "url"], ["/fotos-producto-existe/", "imagenUrl"], ["/catalogo-proveedor-foto-existe/", "imagenUrl"]]) {
            const d = await fetchAutenticado(ruta + c).catch(() => null);
            if (d?.[campo]) return d[campo];
        }
        return "";
    }

    async function ponerFoto() {
        const zona = () => capa && q("#pnFoto");
        fotoCatalogo = "";
        if (foto) { if (zona()) zona().innerHTML = `<img src="${foto}" alt="">`; return; }
        const mia = ++turnoFoto;
        for (const c of [valor("nuevoCodigo"), origen?.clave].filter(Boolean)) {
            const url = await buscarFoto(c);
            if (mia !== turnoFoto || foto) return;
            if (url && zona()) {
                fotoCatalogo = url;
                zona().innerHTML = `<img src="${esc(url)}" alt="">`;
                return;
            }
        }
        if (zona() && mia === turnoFoto) zona().textContent = "Sin foto. Tómale una o elígela de la galería.";
    }

    // ---------- toques y teclas ----------

    function escrito(e) {
        const id = e.target.dataset.f;
        if (id) {
            if (e.target.tagName === "SELECT") return; // lo atiende "change"
            v[id] = e.target.value;
            if (id === "precioDistribuidor" && gafi) calcularGafi();
            refrescar();
        } else if (e.target.dataset.marca) {
            v[e.target.dataset.marca] = e.target.checked;
        } else if (e.target.dataset.regla) {
            reglas[e.target.dataset.regla] = Math.max(0, Number(e.target.value) || 0);
            calcularGafi(); refrescar();
            json("/negocio-actual/ajustes", { ajustes: { precios: { gafi: reglas } } }, "PUT").catch(() => {});
        }
    }

    async function cambiado(e) {
        if (e.target.matches("[data-foto]")) {
            const archivo = e.target.files?.[0];
            if (!archivo) return;
            try { foto = await redimensionarImagenCanvasDueno(archivo, 1024); fotoElegida = true; ponerFoto(); }
            catch (error) { alert("No se pudo leer la foto."); }
            return;
        }
        const id = e.target.dataset.f;
        if (!id || e.target.tagName !== "SELECT") return;
        v[id] = e.target.value;
        if (id === "departamento") v.categoriaNexoId = "";
        // 100 pijas no son 100 kilos: al cambiar en que se suelta, la cantidad se vuelve a poner.
        if (id === "unidadSuelta") v.piezasPorBolsa = e.target.value === "pieza" ? (valor("nuevoNombre").match(/^(?:bolsa|caja) (?:con|c\/) ?(\d+)/i)?.[1] || "") : "";
        pintarFormulario();
    }

    function cambiarTipo(t) {
        if (t === tipo && paso === 3) return;
        if (t === "catalogo") return pintarPaso1();
        // Entre tipos se conserva el nombre; lo del catalogo se suelta, salvo al pasar a granel.
        if (!(t === "granel" && origen)) { const nombre = paso === 3 ? valor("nuevoNombre") : ""; limpiar(); v.nuevoNombre = nombre; codigoLeido = ""; }
        v.unidadVenta = t === "granel" ? "kg" : "pieza";
        v.permiteVentaPieza = false;
        formulario(t, false);
    }

    function atras() {
        if (paso === 3 && vinoDeBusqueda) { const texto = ultimaBusqueda; pintarPaso2(texto); buscar(); return; }
        if (paso === 1) return cerrar();
        pintarPaso1();
    }

    const escanear = alCodigo => abrirEscanerCodigoDueno({ titulo: "Escanear código", alCodigo });

    function clic(e) {
        const b = e.target.closest("button");
        if (!b) return;
        const d = b.dataset;
        if (d.tipo) return cambiarTipo(d.tipo);
        if (d.cat) {
            catalogo = d.cat;
            try { localStorage.setItem("nexoCatalogoAlta", catalogo); } catch (error) { /* sin almacenamiento */ }
            const texto = paso === 2 ? q("#pnTexto")?.value : "";
            pintarPaso2(texto);
            if (texto) buscar();
            return;
        }
        if (d.res !== undefined) return escoger(Number(d.res));
        if (d.unidad) { v.unidadVenta = d.unidad; if (!["bolsa", "caja"].includes(d.unidad)) v.permiteVentaPieza = false; return pintarFormulario(); }
        if (d.suelta) { v.permiteVentaPieza = d.suelta === "si"; return pintarFormulario(); }
        if (d.pn === "atras") return atras();
        if (d.pn === "lugar") return window.NexoMovil.elegirLugar({ titulo: "¿Dónde lo vas a poner?" }).then(elegido => { if (elegido && capa) { lugar = elegido; pintarFormulario(); } });
        if (d.pn === "cancelar") return cerrar();
        if (d.pn === "buscar") return buscar();
        if (d.pn === "codigo") { const codigo = q("#pnEscaneo")?.value.trim(); return codigo ? escaneado(codigo) : q("#pnEscaneo")?.focus(); }
        if (d.pn === "camara") return escanear(escaneado);
        if (d.pn === "escanearCampo") return escanear(codigo => { v.nuevoCodigo = codigo; pintarFormulario(); });
        if (d.pn === "mano") { const codigo = codigoLeido; limpiar(); v.nuevoCodigo = codigo; return formulario("manual", false); }
        if (d.pn === "otra") return pintarPaso1();
        if (d.pn === "regla") { verRegla = !verRegla; return pintarFormulario(); }
        if (d.pn === "guardar") return guardar(false);
        if (d.pn === "seguir") return guardar(true);
    }

    function tecla(e) {
        if (e.key !== "Enter") return;
        if (e.target.id === "pnEscaneo") { e.preventDefault(); escaneado(e.target.value.trim()); }
        if (e.target.id === "pnTexto") { e.preventDefault(); e.target.blur(); buscar(); }
    }

    // ---------- guardar ----------

    async function guardar(continuar) {
        if (guardando) return;
        const unidad = valor("unidadVenta") || "pieza", servicio = tipo === "servicio", tipoGuardado = tipo;
        const falta = (texto, id) => { alert(texto); const e = q(`[data-f="${id}"]`); e?.focus(); };
        if (!valor("nuevoNombre")) return falta("Escribe el nombre.", "nuevoNombre");
        if (!precioDeCaja()) return falta("Escribe el precio de venta.", "precioPublico");
        if (!servicio) {
            for (const [id, texto] of [["nuevoStock", "cuántos tienes"], ["stockMinimo", "el mínimo"], ["nuevoStockMaximo", "el máximo"]]) {
                if (valor(id) === "") return falta(`Escribe ${texto}.`, id);
            }
            if (num("nuevoStockMaximo") < num("stockMinimo")) return falta("El máximo no puede ser menor que el mínimo.", "nuevoStockMaximo");
        }
        const sueltas = !servicio && tipo !== "granel" && ["bolsa", "caja"].includes(unidad) && Boolean(v.permiteVentaPieza);
        if (sueltas && !(num("piezasPorBolsa") > 0 && valor("precioPieza") !== "")) return falta("Para vender suelto, escribe cuánto trae y el precio suelto.", "piezasPorBolsa");

        const barras = valor("nuevoCodigo"), clave = valor("nuevoCodigoInterno");
        const codigo = barras || (tipo === "catalogo" ? clave : "");
        const sub = categorias.flatMap(d => d.subcategorias.map(s => ({ ...s, departamento: d.departamento }))).find(s => String(s.id) === valor("categoriaNexoId"));
        const cuerpo = {
            nombre: valor("nuevoNombre"), codigo, precio: precioDeCaja(), stock: servicio ? 0 : num("nuevoStock"),
            precioDistribuidor: valor("precioDistribuidor"), precioMayoreo: valor("precioMayoreo"), precioMayor: valor("precioMayor"), precioPublico: valor("precioPublico"),
            stockMinimo: servicio ? 0 : num("stockMinimo"), stockMaximo: servicio ? "" : valor("nuevoStockMaximo"),
            unidadVenta: servicio ? "pieza" : unidad, tipoProducto: tipo,
            permiteVentaPieza: sueltas, unidadSuelta: valor("unidadSuelta") || "pieza", piezasPorBolsa: sueltas ? valor("piezasPorBolsa") : "",
            precioPieza: sueltas ? valor("precioPieza") : "", piezasSueltasIniciales: sueltas ? valor("piezasSueltasIniciales") : "",
            presentacionCompra: valor("presentacionCompra"), factorConversion: valor("factorConversion"),
            proveedor: valor("nuevoProveedor"), ubicacion: valor("nuevaUbicacion"), marca: valor("nuevaMarca"), descripcion: valor("nuevaDescripcion"),
            fechaCaducidad: valor("nuevaFechaCaducidad"), tieneGarantia: Boolean(v.tieneGarantia), garantiaDetalle: valor("garantiaDetalle"),
            codigosRelacionados: clave ? [clave] : [], catalogoMaestroId: maestroId
        };
        if (sub) Object.assign(cuerpo, { categoriaNexoId: sub.id, categoria: sub.categoria || sub.departamento, subcategoria: sub.nombre });

        guardando = true;
        capa.querySelectorAll('[data-pn="guardar"], [data-pn="seguir"]').forEach(b => { b.disabled = true; });
        try {
            if (codigo) {
                const ya = await buscarProductoPorCodigoDueno(codigo);
                if (ya) throw new Error(`Ya existe "${ya.nombre}" con ese código. Búscalo en Inventario para editarlo.`);
            }
            const creado = await json("/agregar-producto", cuerpo);
            const id = creado.productoId, avisos = [];
            let codigoFinal = creado.producto?.codigo || codigo;
            if (!codigoFinal) {
                try { codigoFinal = (await fetchAutenticado(`/productos/${id}/generar-codigo`, { method: "POST" })).codigo || ""; }
                catch (error) { avisos.push("su código"); }
            }
            // Los escalones y la oferta se guardan con el producto ya creado; un fallo ahi no tumba el alta.
            const escalones = [1, 2, 3].map(i => ({ desde: num("pcDesde" + i), precio: num("pcPrecio" + i) })).filter(x => x.desde > 0 && x.precio > 0);
            if (!servicio && escalones.length) await json(`/productos/${id}/precios-cantidad`, { escalones }, "PUT").catch(() => avisos.push("el precio por cantidad"));
            if (num("pmLleva") >= 2 && num("pmPaga") >= 1) {
                const promocion = { lleva: num("pmLleva"), paga: num("pmPaga") };
                if (valor("pmDesde")) promocion.desde = valor("pmDesde");
                if (valor("pmHasta")) promocion.hasta = valor("pmHasta");
                await json(`/productos/${id}/promocion`, { promocion }, "PUT").catch(() => avisos.push("la oferta"));
            }
            let imagen = foto;
            if (!imagen && fotoCatalogo) imagen = await fotoDelCatalogo(fotoCatalogo);
            if (imagen && codigoFinal) await json(`/fotos-producto/${encodeURIComponent(codigoFinal)}/principal`, { imagenBase64: imagen }).catch(() => avisos.push("la foto"));
            if (!servicio && lugar) {
                try {
                    const a = await window.NexoMovil.llamar(`/ubicaciones/${lugar.id}/asignar`, { method: "POST", body: { productoIds: [id] } });
                    if (!a.ok) throw new Error();
                    if (lugar.zona === "bodega" && cuerpo.stock > 0) await window.NexoMovil.llamar(`/ubicaciones/${lugar.id}/bodega`, { method: "POST", body: { productoId: id, cantidad: cuerpo.stock } });
                } catch (error) { avisos.push("el lugar"); }
            }
            // Se guardo: el codigo queda en la lista de Gafi para la proxima, y lo completo pasa al catalogo de Nexo.
            if (gafi && /^\d{8,14}$/.test(barras)) json(`/gafi-captura/${gafi.id}/codigo-barras`, { codigoBarras: barras }).catch(() => {});
            if (/^(\d{8}|\d{12}|\d{13})$/.test(barras)) json("/inventario-guiado/al-maestro", { productoId: id, fotoDeEstudio: fotoElegida }).catch(() => {});

            mostrarToastDueno(avisos.length ? `Producto guardado, pero no se pudo guardar ${avisos.join(" ni ")}.` : `"${cuerpo.nombre}" guardado.`);
            const despues = alGuardar;
            if (continuar) {
                limpiar(); codigoLeido = "";
                if (tipoGuardado === "catalogo") pintarPaso1();
                else { v.unidadVenta = tipoGuardado === "granel" ? "kg" : "pieza"; formulario(tipoGuardado, false); }
            } else cerrar();
            await refrescarCatalogoLocalDueno();
            if (typeof filtrarInventarioDueno === "function") filtrarInventarioDueno();
            if (despues) despues({ id, nombre: cuerpo.nombre, codigo: codigoFinal, precio: cuerpo.precio, stock: cuerpo.stock });
        } catch (error) {
            alert(error.message || "No se pudo guardar.");
        } finally {
            guardando = false;
            capa?.querySelectorAll('[data-pn="guardar"], [data-pn="seguir"]').forEach(b => { b.disabled = false; });
        }
    }

    async function fotoDelCatalogo(url) {
        try {
            const respuesta = await fetch(url);
            if (!respuesta.ok) return null;
            const blob = await respuesta.blob();
            return await redimensionarImagenCanvasDueno(new File([blob], "catalogo.jpg", { type: blob.type || "image/jpeg" }), 1024);
        } catch (error) { return null; }
    }

    function estilos() {
        if (document.getElementById("pnEstilos")) return;
        const e = document.createElement("style");
        e.id = "pnEstilos";
        e.textContent = `.pn-capa{position:fixed;inset:0;z-index:44;overflow-y:auto;background:#f4f6fa;color:#16202c;padding:0 0 40px}
.pn-capa header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;background:#fff;border-bottom:1px solid #dbe2ec;padding:calc(10px + env(safe-area-inset-top)) 14px 10px}
.pn-capa h2{margin:0;font-size:19px}
.pn-capa button,.pn-capa .pn-boton{font:inherit;border:1px solid #cdd5e0;background:#fff;color:#16202c;border-radius:12px;padding:12px 14px;font-weight:600;min-height:44px}
.pn-capa header button{border:0;color:#1f62c4;font-weight:700;padding:8px 4px}
.pn-capa button.pn-principal{background:#1f62c4;border-color:#1f62c4;color:#fff;font-weight:700}
.pn-capa button:disabled{opacity:.55}
.pn-capa button.pn-liga{border:0;background:none;color:#1f62c4;font-weight:700;padding:0 4px;min-height:0}
.pn-cuerpo{display:flex;flex-direction:column;gap:10px;padding:0 12px;max-width:560px;margin:0 auto}
.pn-tipos{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;background:#e6eaf1;border-radius:12px;padding:4px;margin:10px 12px}
.pn-capa .pn-tipos button{border:0;background:none;color:#5b6675;font-weight:700;padding:8px 2px;font-size:13px;min-height:38px}
.pn-capa .pn-tipos button.on{background:#1f62c4;color:#fff}
.pn-caja{background:#fff;border:1px solid #dbe2ec;border-radius:16px;padding:14px}
.pn-caja h3{margin:0 0 12px;font-size:18px}
.pn-capa h4{margin:12px 0 5px;font-size:12px;color:#6b7787;text-transform:uppercase;letter-spacing:.06em}
.pn-caja h4:first-child{margin-top:0}
.pn-fila{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px;margin-bottom:6px;align-items:end}
.pn-codigo{grid-template-columns:minmax(0,1fr) auto;grid-auto-flow:row}
.pn-c span{display:block;font-size:12px;font-weight:700;color:#4b5666;margin-bottom:2px}
.pn-capa .pn-c input,.pn-capa .pn-c select,.pn-capa #pnEscaneo,.pn-capa #pnTexto{width:100%;box-sizing:border-box;margin:0;height:44px;padding:4px 12px;font-size:16px;border:1.5px solid #cdd5e0;border-radius:10px;background:#fff;color:#16202c}
.pn-caja>.pn-busca{margin-top:10px}
.pn-op{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:4px}
.pn-capa .pn-op button{border:1.5px solid #cdd5e0;border-radius:99px;padding:6px 18px;font-weight:700;min-height:40px}
.pn-capa .pn-op button.on{background:#eaf2fd;border-color:#1f62c4;color:#1f62c4}
.pn-marca{display:flex;align-items:center;gap:10px;background:#f1f6fe;border-radius:12px;padding:8px 12px;margin-bottom:10px;font-size:13px}
.pn-marca img{height:22px;max-width:80px;object-fit:contain}.pn-marca span{flex:1}
.pn-capa .pn-marca button{border:0;background:none;color:#1f62c4;font-weight:700;padding:4px}
.pn-mas summary{cursor:pointer;color:#1f62c4;font-weight:700;margin:12px 0 4px}
.pn-si{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;margin-bottom:6px}.pn-si input{width:20px;height:20px;margin:0}
.pn-foto{height:150px;display:grid;place-items:center;text-align:center;padding:0 10px;background:#eef1f6;border-radius:12px;color:#8893a3;margin-bottom:8px}
.pn-foto img{max-width:100%;max-height:142px;object-fit:contain}
.pn-capa .pn-boton{display:grid;place-items:center;font-size:14px}
#pnNombreCaja{display:block;font-size:17px;margin-top:6px}#pnPrecioCaja{font-size:30px;font-weight:800;color:#1f62c4}
.pn-catalogos{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.pn-capa .pn-cat{display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px 8px;border:2px solid #dbe2ec}
.pn-capa .pn-cat.on{border-color:#1f62c4;background:#f1f6fe}
.pn-cat img{height:38px;max-width:90%;object-fit:contain}.pn-cat small{color:#6b7787;font-weight:400}
.pn-caja>.pn-principal{width:100%}
.pn-pestanas{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pn-capa .pn-pestanas button{border:2px solid #dbe2ec}.pn-capa .pn-pestanas button.on{border-color:#1f62c4;background:#f1f6fe}
.pn-pestanas img{height:22px;width:80px;object-fit:contain;display:block;margin:0 auto}
.pn-busca{display:flex;gap:8px}
.pn-capa .pn-res{display:flex;width:100%;align-items:center;justify-content:space-between;gap:12px;text-align:left;margin-bottom:8px}
.pn-res small{display:block;color:#6b7787;font-weight:400}.pn-res em{font-style:normal;font-weight:700}
.pn-aviso{background:#fff6e0;border:1px solid #f0c96a;border-radius:12px;padding:12px;margin:10px 0}
.pn-ayuda{color:#6b7787;font-size:13px;margin:6px 0}
.pn-capa .pn-falta{color:#9a6700;font-weight:700}
.pn-cobra{display:block;font-style:normal;font-size:11px;color:#13795b}`;
        document.head.appendChild(e);
    }

    // Se usa en lugar del formulario de antes solo para dar de alta, en negocios con ferreteria y con internet.
    const deFerreteria = () => Boolean(window.duenoGiro?.listo) && !window.duenoGiro.abarrotesSolo;
    function enganchar() {
        const deSiempre = window.abrirFormularioProductoDueno;
        if (typeof deSiempre !== "function") return;
        window.abrirFormularioProductoDueno = function (producto, opciones = {}) {
            if (producto || !deFerreteria() || !navigator.onLine) return deSiempre.apply(this, arguments);
            if (typeof cerrarDetalleProductoDueno === "function") cerrarDetalleProductoDueno();
            abrir(opciones);
        };
    }
    enganchar();
})();
