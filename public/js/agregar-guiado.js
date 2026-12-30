/* Producto nuevo (ferreterias): pantalla propia con 4 tipos (con codigo, sin codigo, granel, servicio).
   Los campos de aqui escriben en el formulario de siempre, que queda escondido: el guardado no cambia. */
(function () {
    const MODAL = () => document.getElementById("modalAgregar");
    const campo = id => document.getElementById(id);
    const valor = id => String(campo(id)?.value || "").trim();
    const num = id => Number(valor(id)) || 0;
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const activo = () => !(typeof perfilEsSimple === "function" && perfilEsSimple());
    const CATALOGOS = { truper: { nombre: "Truper", ayuda: "por nombre o código" }, gafi: { nombre: "Gafi", ayuda: "por nombre o clave" } };
    const TIPOS = { catalogo: "Con código", manual: "Sin código", granel: "Granel", servicio: "Servicio" };
    const POR = { kg: "kilo", metro: "metro", litro: "litro", pieza: "pieza", bolsa: "bolsa", caja: "caja" };
    let reglas = { margen: 30, sumaBarato: 15, sumaCaro: 10, corte: 100 };
    let catalogo = "truper", tipo = "catalogo", resultados = [], marcado = 0, gafiElegido = null, origen = null, verRegla = false, turno = 0;
    // Editando: el producto tal como esta guardado.
    let editando = null;
    const edita = () => Boolean(editando && productoEditandoId);
    let precioDeTuLista = false;
    // Solo el codigo que de verdad se escaneo pasa de una pantalla a otra; el de un producto ya escogido, no.
    let codigoLeido = "";
    let fotoElegida = false;
    let masAbierto = false, ultimaBusqueda = "", vinoDeBusqueda = false;
    try { catalogo = localStorage.getItem("nexoCatalogoAlta") === "gafi" ? "gafi" : "truper"; } catch (e) { /* sin almacenamiento */ }

    const pedir = async (url, opciones) => {
        const r = await fetch(url, opciones);
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.ok === false) throw new Error(d.error || "No se pudo consultar.");
        return d;
    };

    function panel() {
        let p = campo("aggPanel");
        if (!p) {
            p = document.createElement("div");
            p.id = "aggPanel";
            MODAL().querySelector(".producto-form-shell").prepend(p);
            p.addEventListener("click", clic);
            p.addEventListener("keydown", tecla);
            p.addEventListener("input", escrito);
        }
        return p;
    }

    function paso(n) {
        const m = MODAL();
        if (!m) return;
        if (!n) { delete m.dataset.agg; if (campo("aggPanel")) campo("aggPanel").innerHTML = ""; return; }
        m.dataset.agg = String(n);
    }

    const logo = id => `<img src="img/catalogos/logos/${id}.png" alt="${CATALOGOS[id].nombre}">`;
    const cabecera = atras => `<div class="agg-cabeza">${atras ? '<button type="button" class="agg-liga agg-atras" data-agg="atras">‹ Atrás</button>' : ""}<h2>${edita() ? "Editar producto" : "Producto nuevo"}</h2><div class="agg-tipos">${Object.keys(TIPOS).map(t => `<button type="button" class="${t === tipo ? "on" : ""}" data-tipo="${t}">${TIPOS[t]}</button>`).join("")}</div></div>`;

    // ---------- paso 1: en que catalogo ----------

    function pintarPaso1() {
        tipo = "catalogo"; gafiElegido = null; origen = null; codigoLeido = "";
        panel().innerHTML = `${cabecera()}<div class="agg-caja"><h3>¿En qué catálogo lo busco?</h3>
            <div class="agg-catalogos">${Object.keys(CATALOGOS).map(id => `<button type="button" class="agg-cat ${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}<small>${CATALOGOS[id].ayuda}</small></button>`).join("")}</div>
            <input id="aggEscaneo" type="text" autocomplete="off" placeholder="¿Tienes el código de barras? Escanéalo aquí">
            <p class="agg-aviso" id="aggAviso" hidden></p></div>
            <div class="agg-otros"><button type="button" data-agg="mano">No está en ninguno: lo escribo yo</button><button type="button" data-agg="catalogo">Actualizar catálogo</button></div>`;
        paso(1);
        setTimeout(() => campo("aggEscaneo")?.focus(), 120);
    }

    // ---------- paso 2: buscar y escoger ----------

    function pintarPaso2(texto) {
        panel().innerHTML = `${cabecera(true)}<div class="agg-pestanas">${Object.keys(CATALOGOS).map(id => `<button type="button" class="${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}</button>`).join("")}</div>
            <div class="agg-busca"><input id="aggTexto" type="text" autocomplete="off" placeholder="Nombre o ${catalogo === "gafi" ? "clave" : "código"}, y Enter" value="${esc(texto || "")}"><button type="button" class="agg-principal" data-agg="buscar">Buscar ↵</button></div>
            <p class="agg-ayuda">Busca cuando das Enter. Flechas para moverte, Enter para escoger.</p>
            <div id="aggAvisoOtro"></div><div id="aggLista"></div>
            <div class="agg-otros"><button type="button" data-agg="mano">No está: lo escribo yo</button></div>`;
        resultados = [];
        paso(2);
        setTimeout(() => { const i = campo("aggTexto"); if (i) { i.focus(); i.select(); } }, 60);
    }

    async function buscarEn(cat, texto) {
        if (cat === "gafi") return (await pedir(`/gafi-captura/buscar?q=${encodeURIComponent(texto)}`)).productos.map(p => ({ ...p, cat, clave: p.clave || p.codigo, muestra: p.precio }));
        return (await pedir(`/catalogo-proveedor/buscar-nombre?q=${encodeURIComponent(texto)}`)).productos.map(p => ({ ...p, cat, clave: p.codigo, muestra: p.publico }));
    }

    function pintarLista() {
        const zona = campo("aggLista");
        if (!zona) return;
        zona.innerHTML = resultados.length ? `<p class="agg-ayuda">${resultados.length === 40 ? "Más de 40 resultados: escribe algo más." : `${resultados.length} ${resultados.length === 1 ? "resultado" : "resultados"}`}</p>`
            + resultados.map((p, i) => `<button type="button" class="agg-res ${i === marcado ? "on" : ""}" data-res="${i}"><span><b>${esc(p.nombre)}</b><small>${p.cat === "gafi" ? "Clave" : "Código"} ${esc(p.clave)}${p.marca ? " · " + esc(p.marca) : ""}</small></span><em>${Number(p.muestra) > 0 ? "$" + Number(p.muestra) : ""}</em></button>`).join("") : "";
        zona.querySelector(".agg-res.on")?.scrollIntoView({ block: "nearest" });
    }

    async function buscar() {
        const texto = String(campo("aggTexto")?.value || "").trim();
        const zona = campo("aggLista"), aviso = campo("aggAvisoOtro");
        if (texto.length < 2 || !zona) return;
        const mio = ++turno, otro = catalogo === "gafi" ? "truper" : "gafi";
        zona.innerHTML = `<p class="agg-ayuda">Buscando…</p>`; aviso.innerHTML = "";
        try {
            resultados = await buscarEn(catalogo, texto); marcado = 0;
            if (mio !== turno) return;
            pintarLista();
            if (resultados.length) return;
            // No esta en el elegido: se revisa el otro y se le pregunta.
            const otros = await buscarEn(otro, texto).catch(() => []);
            if (mio !== turno) return;
            aviso.innerHTML = otros.length
                ? `<div class="agg-otro"><b>No está en ${CATALOGOS[catalogo].nombre}. Está en el catálogo de ${CATALOGOS[otro].nombre}:</b><p>${esc(otros[0].nombre)}${otros.length > 1 ? ` y ${otros.length - 1} más` : ""}</p><button type="button" class="agg-principal" data-cambiar="${otro}">Buscar en ${CATALOGOS[otro].nombre}</button></div>`
                : `<div class="agg-otro"><b>No lo encontré en Truper ni en Gafi.</b><p>Prueba con menos palabras, o escríbelo tú.</p></div>`;
        } catch (error) { if (mio === turno) zona.innerHTML = `<p class="agg-aviso">${esc(error.message)}</p>`; }
    }

    // Un codigo de barras se busca en todo lo que el negocio tenga, sin tener que escoger catalogo.
    async function escaneado(codigo) {
        const aviso = campo("aggAviso");
        try {
            const d = await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(codigo)}`);
            if (d.producto) {
                const elegido = typeof elegirProductoDeCatalogo === "function" ? await elegirProductoDeCatalogo(d.producto) : d.producto;
                if (!elegido) return;
                limpiar();
                await aplicarProductoCatalogoAlFormulario(elegido, "interno");
                campo("nuevoCodigo").value = codigo;
                return formulario("catalogo", { nuevo: true, detectar: true });
            }
        } catch (error) { /* sin conexion: se sigue con la busqueda por nombre */ }
        campo("nuevoCodigo").value = codigo;
        codigoLeido = codigo;
        if (aviso) { aviso.hidden = false; aviso.textContent = `El código ${codigo} es nuevo. Toca Truper o Gafi y búscalo por nombre: el código ya quedó puesto.`; }
    }

    async function escoger(i) {
        const p = resultados[i];
        if (!p) return;
        const barras = codigoLeido;
        ultimaBusqueda = String(campo("aggTexto")?.value || "");
        limpiar();
        vinoDeBusqueda = true;
        await seleccionarProveedorCatalogoProducto(p.cat);
        if (p.cat === "gafi") {
            await aplicarProductoCatalogoAlFormulario({ nombre: p.nombre, marca: p.marca || "", codigoInterno: p.clave, distribuidor: p.precio || "" }, "barras");
            gafiElegido = p;
        } else {
            const d = await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(p.codigo)}&proveedor=truper`).catch(() => ({}));
            let producto = d.producto || { nombre: p.nombre, marca: p.marca || "", publico: p.publico || "" }, deTuLista = false;
            // A Truper le faltan precios de venta en cientos de productos: se toman de la lista propia del negocio, con la misma clave.
            if (!Number(producto.medioMayoreo) && !Number(producto.publico)) {
                const propio = (await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(p.codigo)}&proveedor=diprofer`).catch(() => ({}))).producto;
                if (propio && (Number(propio.medioMayoreo) || Number(propio.publico))) {
                    producto = { ...producto, distribuidor: propio.distribuidor || producto.distribuidor, medioMayoreo: propio.medioMayoreo, publico: propio.publico };
                    deTuLista = true;
                }
            }
            await aplicarProductoCatalogoAlFormulario(producto, "barras");
            precioDeTuLista = deTuLista;
            campo("nuevoCodigoInterno").value = p.codigo;
        }
        campo("nuevoCodigo").value = barras || p.codigoBarras || "";
        await formulario("catalogo", { nuevo: true, detectar: true });
    }

    // ---------- paso 3: los datos ----------

    // Deja el formulario escondido como recien abierto, sin lo del producto anterior.
    function limpiar() {
        // La foto del anterior tampoco se queda.
        if (campo("nuevaImagenProducto")) campo("nuevaImagenProducto").value = "";
        if (typeof limpiarImagenYVinculoDelCatalogo === "function") limpiarImagenYVinculoDelCatalogo();
        fotoElegida = false; precioDeTuLista = false; editando = null; gafiElegido = null; origen = null; verRegla = false; vinoDeBusqueda = false; masAbierto = false;
        [1, 2, 3].forEach(i => ["pcDesde", "pcPrecio"].forEach(p => { if (campo(p + i)) campo(p + i).value = ""; }));
        ["pmLleva", "pmPaga", "pmDesde", "pmHasta", "nuevoGarantiaDetalle", "nuevaFechaCaducidad", "nuevaCategoria", "categoriaNexoId"].forEach(id => { if (campo(id)) campo(id).value = ""; });
        if (campo("nuevaTieneGarantia")) campo("nuevaTieneGarantia").checked = false;
        if (typeof reiniciarCategoriaNexoCampo === "function") reiniciarCategoriaNexoCampo();
        ["nuevoCodigo", "nuevoNombre", "nuevoCodigoInterno", "codigosRelacionados", "nuevaMarca", "nuevaDescripcion", "nuevaUbicacion", "precioDistribuidor", "precioMayor", "precioMayoreo", "precioPublico", "nuevoPrecio", "nuevoStock", "stockMinimo", "nuevoStockMaximo", "nuevoProveedor", "presentacionCompra", "factorConversion", "piezasPorBolsa", "precioPieza", "piezasSueltasIniciales"].forEach(id => { if (campo(id)) campo(id).value = ""; });
        if (campo("unidadVenta")) campo("unidadVenta").value = "pieza";
        if (campo("unidadSuelta")) campo("unidadSuelta").value = "pieza";
        if (campo("permiteVentaPieza")) campo("permiteVentaPieza").checked = false;
        if (typeof catalogoMaestroIdDelFormulario !== "undefined") catalogoMaestroIdDelFormulario = null;
    }

    // "Kilo de clavo ... en caja de 10 kg" o "Bolsa con 100 pijas": se acomoda solo.
    function detectarPresentacion() {
        const nombre = valor("nuevoNombre");
        const caja = nombre.match(/caja de (\d+) ?kg/i), bolsa = nombre.match(/^(bolsa|caja) (?:con|c\/) ?(\d+)/i);
        if (/^kilo de /i.test(nombre)) {
            tipo = "granel";
            campo("unidadVenta").value = "kg";
            campo("nuevoNombre").value = nombre.replace(/^kilo de /i, "").replace(/\s*(en )?caja de \d+ ?kg/i, "").replace(/^./, c => c.toUpperCase());
            if (caja) { campo("presentacionCompra").value = "caja"; campo("factorConversion").value = caja[1]; }
        } else if (bolsa) {
            campo("unidadVenta").value = bolsa[1].toLowerCase();
            campo("piezasPorBolsa").value = bolsa[2];
        }
    }

    async function formulario(nuevoTipo, opciones = {}) {
        tipo = nuevoTipo;
        if (opciones.nuevo) {
            ["nuevoStock", "stockMinimo", "nuevoStockMaximo"].forEach(id => { campo(id).value = ""; });
            const proveedor = gafiElegido ? "gafi" : /truper/i.test(valor("nuevoProveedor")) ? "truper" : null;
            origen = proveedor ? { proveedor, clave: valor("nuevoCodigoInterno") } : null;
        }
        if (opciones.detectar) detectarPresentacion();
        if (gafiElegido) {
            try { const g = (await pedir("/negocio-actual/ajustes")).ajustes?.precios?.gafi; if (g) reglas = { ...reglas, ...g }; } catch (e) { /* se usa la de siempre */ }
            if (opciones.nuevo) calcularGafi();
        }
        pintarFormulario();
    }

    // Cual de los tres cobra la caja, segun lo configurado en el negocio.
    const campoQueCobra = () => ({ publico: "precioPublico", distribuidor: "precioMayor" }[typeof nivelPrecioPorDefectoDelNegocio === "function" ? nivelPrecioPorDefectoDelNegocio() : "mayoreo"] || "precioMayoreo");
    const precioDeCaja = () => num(campoQueCobra()) || num("precioPublico") || num("precioMayoreo") || num("precioMayor");
    // Distribuidor (lo que te cuesta) y los tres que se pueden dar.
    const precios = () => fila(...[["Distribuidor (te cuesta)", "precioDistribuidor"], ["Mayoreo", "precioMayor"], ["Medio mayoreo", "precioMayoreo"], ["Público", "precioPublico"]]
        .map(([etiqueta, id]) => numero(id === campoQueCobra() ? `${etiqueta} <i class="agg-cobra">● la caja cobra este</i>` : etiqueta, id)));

    const entrada = (etiqueta, id, extra = "") => `<label class="agg-c"><span>${etiqueta}</span><input data-f="${id}" autocomplete="off" value="${esc(campo(id)?.value)}" ${extra}></label>`;
    const numero = (etiqueta, id) => entrada(etiqueta, id, `type="number" min="0" step="any" inputmode="decimal"`);
    const fila = (...x) => `<div class="agg-fila">${x.join("")}</div>`;
    const opciones = (dato, actual, lista) => `<div class="agg-op">${Object.keys(lista).map(k => `<button type="button" class="${k === actual ? "on" : ""}" data-${dato}="${k}">${lista[k]}</button>`).join("")}</div>`;

    function bloqueSueltas() {
        const unidad = valor("unidadVenta") || "pieza";
        // Lo que ya se vende suelto se sigue viendo, sea cual sea su unidad.
        if (!["bolsa", "caja"].includes(unidad) && !(edita() && campo("permiteVentaPieza").checked)) return "";
        const si = campo("permiteVentaPieza").checked;
        if (edita()) {
            const sueltas = Number(editando.piezas_sueltas_stock) || 0;
            return `<h4>¿También se vende suelto?</h4>${opciones("suelta", si ? "si" : "no", { si: "Sí", no: "No" })}`
                + (si ? fila(lista("Suelto por", "unidadSuelta"), numero(`Cuánto trae cada ${unidad}`, "piezasPorBolsa"), numero("Precio suelto", "precioPieza")) + (sueltas ? `<p class="agg-ayuda">Ya hay ${sueltas} sueltas.</p>` : "") : "");
        }
        return `<h4>¿También la vendes suelta?</h4>${opciones("suelta", si ? "si" : "no", { si: "Sí", no: "No" })}`
            + (si ? fila(lista("Suelta por", "unidadSuelta"), numero(`Cuánto trae cada ${unidad}`, "piezasPorBolsa"), numero(`Precio por ${POR[valor("unidadSuelta")] || valor("unidadSuelta") || "pieza"}`, "precioPieza"), numero("Sueltas que ya tienes", "piezasSueltasIniciales")) + `<p class="agg-ayuda" id="aggSaca"></p>` : "");
    }

    // Lista desplegable que copia las opciones del campo escondido.
    const lista = (etiqueta, id) => `<label class="agg-c"><span>${etiqueta}</span><select data-f="${id}" ${campo(id).disabled ? "disabled" : ""}>${[...campo(id).options].map(o => `<option value="${esc(o.value)}" ${o.value === campo(id).value ? "selected" : ""}>${esc(o.textContent)}</option>`).join("")}</select></label>`;

    function bloqueMas() {
        const nexo = campo("categoriaNexoCampo") && !campo("categoriaNexoCampo").hidden;
        const servicio = tipo === "servicio";
        return `<details class="agg-mas" ${masAbierto ? "open" : ""}><summary>Más datos: categoría, ofertas, garantía…</summary>
            <h4>Categoría</h4>${nexo ? fila(lista("Categoría", "categoriaNexoDepartamento"), lista("Subcategoría", "categoriaNexoSubcategoria")) : fila(entrada("Categoría", "nuevaCategoria"))}
            ${servicio ? "" : `<h4>Precio por cantidad (mayoreo)</h4>${[1, 2, 3].map(i => fila(numero("Desde cuántas", "pcDesde" + i), numero("Precio de cada una", "pcPrecio" + i))).join("")}`}
            <h4>Oferta (ejemplo: lleva 3, paga 2)</h4>${fila(numero("Lleva", "pmLleva"), numero("Paga", "pmPaga"), entrada("Desde", "pmDesde", 'type="date"'), entrada("Hasta", "pmHasta", 'type="date"'))}
            <h4>Garantía</h4><label class="agg-si"><input type="checkbox" data-marca="nuevaTieneGarantia" ${campo("nuevaTieneGarantia")?.checked ? "checked" : ""}> Tiene garantía</label>${fila(entrada("Detalle", "nuevoGarantiaDetalle", 'placeholder="ej. 3 meses contra defectos"'))}
            <h4>Otros datos</h4>${fila(entrada("Marca", "nuevaMarca"), entrada("Ubicación", "nuevaUbicacion"), entrada("Proveedor", "nuevoProveedor"))}${fila(entrada("Notas", "nuevaDescripcion"), entrada("Caducidad", "nuevaFechaCaducidad", 'type="date"'))}${edita() ? fila(entrada("Otros códigos", "codigosRelacionados")) : ""}</details>`;
    }

    function pintarFormulario() {
        const unidad = valor("unidadVenta") || "pieza";
        const conCatalogo = origen && (tipo === "catalogo" || tipo === "granel");
        const marca = conCatalogo ? `<div class="agg-marca">${logo(origen.proveedor)}<span>Tomado ${origen.proveedor === "gafi" ? "de la lista de Gafi" : "del catálogo de Truper"}${origen.clave ? " · clave " + esc(origen.clave) : ""}</span><button type="button" data-agg="otra">Buscar otro</button></div>`
            : tipo === "catalogo" ? `<div class="agg-marca"><span></span><button type="button" data-agg="otra">Buscar en catálogo</button></div>` : "";
        const nombre = fila(entrada("Nombre", "nuevoNombre"));
        const existencias = titulo => `<h4>${titulo}</h4>` + fila(numero(unidad === "caja" ? "Cajas cerradas" : unidad === "bolsa" ? "Bolsas cerradas" : "Tienes", "nuevoStock"), numero("Mínimo", "stockMinimo"), numero("Máximo", "nuevoStockMaximo"));
        const regla = gafiElegido ? `<p class="agg-ayuda"><span id="aggCuenta"></span> <button type="button" class="agg-liga" data-agg="regla">Cambiar regla</button></p>`
            + (verRegla ? `<div class="agg-fila">${[["margen", "Arriba del costo (%)"], ["corte", "Barato si llega hasta ($)"], ["sumaBarato", "Sumar a lo barato ($)"], ["sumaCaro", "Sumar a lo caro ($)"]].map(([k, t]) => `<label class="agg-c"><span>${t}</span><input type="number" min="0" step="any" data-regla="${k}" value="${reglas[k]}"></label>`).join("")}</div>` : "") : "";

        const faltaPrecio = precioDeTuLista ? '<p class="agg-ayuda">Precios tomados de tu lista de precios.</p>'
            : conCatalogo && origen.proveedor === "truper" && !num("precioMayoreo") && !num("precioPublico") ? '<p class="agg-ayuda agg-falta">El catálogo de Truper no trae precio de venta de este. Escríbelo.</p>' : "";
        let cuerpo;
        if (edita() && tipo !== "servicio") {
            const unidades = Object.fromEntries([...campo("unidadVenta").options].map(o => [o.value, o.textContent]).filter(([v]) => ["pieza", "bolsa", "caja", "kg", "metro", "litro", unidad].includes(v)));
            const varias = unidad === "kg" ? "kilos" : unidad === "pieza" ? "piezas" : unidad + "s";
            cuerpo = `${nombre}${fila(entrada("Clave", "nuevoCodigoInterno"), entrada("Código de barras", "nuevoCodigo"))}
                <h4>Precios</h4>${precios()}
                <h4>Se vende por</h4>${opciones("unidad", unidad, unidades)}${bloqueSueltas()}
                <h4>Cuánto hay, en ${varias}</h4>${fila(numero("Tienes", "nuevoStock"), numero("Mínimo", "stockMinimo"), numero("Máximo", "nuevoStockMaximo"))}`;
        } else if (tipo === "servicio") {
            cuerpo = `<h4>Qué haces</h4>${nombre}<h4>Cuánto cobras</h4>${fila(numero("Precio", "precioPublico"), numero("Te cuesta (opcional)", "precioDistribuidor"))}<p class="agg-ayuda">No lleva existencias, mínimo ni máximo.</p>`;
        } else if (tipo === "manual") {
            cuerpo = `<h4>Qué es</h4>${nombre}<h4>Cómo se vende</h4>${opciones("unidad", unidad, { pieza: "Pieza", bolsa: "Bolsa", caja: "Caja", metro: "Metro" })}
                <h4>Precios</h4>${precios()}<p class="agg-ayuda" id="aggGanas"></p>${bloqueSueltas()}${existencias("Cuánto hay")}`;
        } else if (tipo === "granel") {
            const varios = unidad === "kg" ? "kilos" : unidad + "s";
            cuerpo = `${marca}<h4>Qué es</h4>${nombre}<h4>Se vende por</h4>${opciones("unidad", unidad, { kg: "Kilo", metro: "Metro", litro: "Litro" })}
                <h4>Precios por ${POR[unidad] || "kilo"}</h4>${precios()}
                <h4>Cómo te llega (opcional)</h4>${fila(entrada("Viene en", "presentacionCompra", `placeholder="caja, saco, rollo"`), numero(`Cuántos ${varios} trae`, "factorConversion"))}
                ${existencias(`Cuánto hay, en ${varios}`)}`;
        } else {
            cuerpo = `${marca}${nombre}${fila(entrada("Clave", "nuevoCodigoInterno"), entrada("Código de barras", "nuevoCodigo", `placeholder="Escanéalo para que salga solo"`))}
                <h4>${["bolsa", "caja"].includes(unidad) ? `La ${unidad} completa` : "Precios"}</h4>${precios()}${regla}${faltaPrecio}
                <h4>Se vende por</h4>${opciones("unidad", unidad, { pieza: "Pieza", bolsa: "Bolsa", caja: "Caja" })}${bloqueSueltas()}${existencias("Cuánto hay")}`;
        }

        panel().innerHTML = `${cabecera(true)}<div class="agg-cuerpo"><div class="agg-caja agg-datos">${cuerpo}
                ${bloqueMas()}</div>
            <div class="agg-lado"><div class="agg-caja"><h4>Así queda en la caja</h4><button type="button" class="agg-foto" data-agg="foto" id="aggFoto">+ Poner foto</button><b id="aggNombreCaja"></b><div id="aggPrecioCaja"></div><p class="agg-ayuda" id="aggNotaCaja"></p></div>
                <button type="button" class="agg-principal" data-agg="guardar">${edita() ? "Guardar cambios" : "Guardar"}</button>${edita() ? "" : '<button type="button" data-agg="seguir">Guardar y agregar otro</button>'}<button type="button" data-agg="cancelar">Cancelar</button></div></div>`;
        paso(3);
        panel().querySelector(".agg-mas").addEventListener("toggle", e => { masAbierto = e.target.open; });
        refrescar();
        ponerFoto();
        if (!edita()) setTimeout(() => panel().querySelector(valor("nuevoNombre") ? '[data-f="nuevoStock"],[data-f="precioPublico"]' : '[data-f="nuevoNombre"]')?.focus(), 80);
    }

    // Lo que se ve a la derecha y las cuentas, sin repintar (no se pierde el cursor).
    function refrescar() {
        const unidad = valor("unidadVenta"), precio = precioDeCaja();
        const poner = (id, texto) => { const e = campo(id); if (e) e.textContent = texto; };
        const suelta = ["bolsa", "caja"].includes(unidad);
        poner("aggNombreCaja", valor("nuevoNombre") || "Sin nombre todavía");
        poner("aggPrecioCaja", `$${precio}${tipo === "granel" ? " / " + (unidad === "kg" ? "kg" : POR[unidad]) : suelta && tipo !== "servicio" ? " " + unidad : ""}`);
        poner("aggNotaCaja", tipo === "granel" && precio ? `Si piden $20, la caja calcula ${(20 / precio).toFixed(3)} ${unidad === "kg" ? "kg" : POR[unidad]}.`
            : campo("permiteVentaPieza")?.checked && num("precioPieza") ? `$${num("precioPieza")} suelto.` : "");
        poner("aggSaca", num("piezasPorBolsa") && num("precioPieza") ? `Vendida suelta sacas $${Math.round(num("piezasPorBolsa") * num("precioPieza") * 100) / 100} por ${unidad}.` : "");
        const ganas = campo("aggGanas");
        if (ganas) ganas.textContent = num("precioDistribuidor") && precio ? `Ganas $${Math.round((precio - num("precioDistribuidor")) * 100) / 100} por cada uno.` : "";
        if (gafiElegido) {
            const costo = num("precioDistribuidor"), medio = num("precioMayoreo"), suma = medio <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro;
            poner("aggCuenta", costo ? `Costo + ${reglas.margen}% = $${medio} · +$${suma} = $${num("precioPublico")}.` : "Escribe el costo y calculo los precios.");
        }
    }

    function calcularGafi() {
        const costo = num("precioDistribuidor");
        if (!gafiElegido || !(costo > 0)) return;
        const medio = Math.ceil(Math.round(costo * (100 + reglas.margen)) / 100);
        campo("precioMayoreo").value = medio;
        campo("precioPublico").value = medio + (medio <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro);
        for (const id of ["precioMayoreo", "precioPublico"]) { const e = campo("aggPanel")?.querySelector(`[data-f="${id}"]`); if (e) e.value = campo(id).value; }
    }

    async function ponerFoto() {
        const archivo = campo("nuevaImagenProducto")?.files?.[0];
        if (!archivo && edita() && editando.imagenUrl) { if (campo("aggFoto")) campo("aggFoto").innerHTML = `<img src="${esc(editando.imagenUrl)}" alt="">`; return; }
        if (archivo) { if (campo("aggFoto")) campo("aggFoto").innerHTML = `<img src="${URL.createObjectURL(archivo)}" alt="">`; return; }
        for (const c of [origen?.clave, valor("nuevoCodigo")].filter(Boolean)) {
            const d = await pedir(`/explorar-nexo/foto/${encodeURIComponent(c)}`).catch(() => null);
            if (d?.url && campo("aggFoto")) { campo("aggFoto").innerHTML = `<img src="${esc(d.url)}" alt="">`; return; }
        }
    }

    // Lo escrito aqui pasa al formulario escondido.
    function escrito(e) {
        const id = e.target.dataset.f;
        if (id) {
            // Editando, el precio guardado sigue al que cobra la caja (o al que ya copiaba); si no se tocan precios, no cambia.
            const seguia = edita() && ["precioMayor", "precioMayoreo", "precioPublico"].includes(id) && (id === campoQueCobra() || (campo(id).value !== "" && num("nuevoPrecio") === num(id)));
            campo(id).value = e.target.value;
            if (seguia && Number(e.target.value) > 0) campo("nuevoPrecio").value = e.target.value;
            // 100 pijas no son 100 kilos: al cambiar en que se suelta, la cantidad se vuelve a poner.
            if (id === "unidadSuelta" && !edita()) campo("piezasPorBolsa").value = e.target.value === "pieza" ? (valor("nuevoNombre").match(/^(?:bolsa|caja) (?:con|c\/) ?(\d+)/i)?.[1] || "") : "";
            if (e.target.tagName === "SELECT") {
                // La subcategoria depende de la categoria: el campo escondido la llena y se vuelve a copiar.
                campo(id).dispatchEvent(new Event("change"));
                setTimeout(pintarFormulario, 60);
                return;
            }
            if (id === "precioDistribuidor" && gafiElegido) calcularGafi();
            refrescar();
        } else if (e.target.dataset.marca) {
            campo(e.target.dataset.marca).checked = e.target.checked;
        } else if (e.target.dataset.regla) {
            reglas[e.target.dataset.regla] = Math.max(0, Number(e.target.value) || 0);
            calcularGafi(); refrescar();
            fetch("/negocio-actual/ajustes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ajustes: { precios: { gafi: reglas } } }) }).catch(() => {});
        }
    }

    // Un paso atras: de los datos a la busqueda, de la busqueda a escoger catalogo.
    function atras() {
        if (edita()) { limpiar(); cerrarFormularioAgregar(); return; }
        if (MODAL().dataset.agg === "3" && vinoDeBusqueda) { const texto = ultimaBusqueda; pintarPaso2(texto); buscar(); return; }
        abrirFormularioAgregarProductoNuevo();
    }

    function cambiarTipo(t) {
        const enDatos = MODAL().dataset.agg === "3";
        if (t === tipo && enDatos) return;
        if (edita()) { campo("tipoProductoInventario").value = t; formulario(t); return; }
        if (t === "catalogo") { abrirFormularioAgregarProductoNuevo(); return; }
        // Entre tipos se conserva el nombre; lo del catalogo se suelta, salvo al pasar a granel.
        if (!(t === "granel" && origen)) { const nombre = enDatos ? valor("nuevoNombre") : ""; limpiar(); campo("nuevoNombre").value = nombre; }
        campo("unidadVenta").value = t === "granel" ? "kg" : "pieza";
        campo("permiteVentaPieza").checked = false;
        formulario(t);
    }

    // Lo que el guardado de siempre necesita segun el tipo.
    async function guardar(continuar) {
        const unidad = valor("unidadVenta") || "pieza", servicio = tipo === "servicio", tipoGuardado = tipo;
        const ir = id => { campo("aggPanel")?.querySelector(`[data-f="${id}"]`)?.focus(); };
        if (!valor("nuevoNombre")) { alert("Escribe el nombre."); return ir("nuevoNombre"); }
        // Editando se guarda lo que esta en pantalla, sin acomodar unidad, precio ni venta suelta por su cuenta.
        if (edita()) {
            if (servicio && !valor("nuevoPrecio")) campo("nuevoPrecio").value = valor("precioPublico");
            campo("tipoProductoInventario").value = tipo;
            await window.agregarProductoNuevo();
            return;
        }
        if (!precioDeCaja()) { alert("Escribe el precio de venta."); return ir("precioPublico"); }
        if (!servicio) {
            for (const [id, texto] of [["nuevoStock", "cuántos tienes"], ["stockMinimo", "el mínimo"], ["nuevoStockMaximo", "el máximo"]]) {
                if (valor(id) === "") { alert(`Escribe ${texto}.`); return ir(id); }
            }
            if (num("nuevoStockMaximo") < num("stockMinimo")) { alert("El máximo no puede ser menor que el mínimo."); return ir("nuevoStockMaximo"); }
        } else {
            campo("nuevoStock").value = "0"; campo("stockMinimo").value = "0"; campo("nuevoStockMaximo").value = "";
        }
        seleccionarTipoProducto(tipo);
        campo("unidadVenta").value = servicio ? "pieza" : unidad;
        if (tipo === "granel" || servicio || !["bolsa", "caja"].includes(unidad)) campo("permiteVentaPieza").checked = false;
        campo("nuevoPrecio").value = precioDeCaja();
        await window.agregarProductoNuevo({ continuar });
        // Guardado y seguimos: el formulario quedo en blanco.
        if (MODAL().style.display !== "none" && !valor("nuevoNombre")) {
            limpiar();
            if (tipoGuardado === "catalogo") pintarPaso1();
            else { campo("unidadVenta").value = tipoGuardado === "granel" ? "kg" : "pieza"; formulario(tipoGuardado); }
        }
    }

    // ---------- toques y teclas ----------

    function clic(e) {
        const b = e.target.closest("button");
        if (!b) return;
        const d = b.dataset;
        if (d.cat) {
            catalogo = d.cat;
            try { localStorage.setItem("nexoCatalogoAlta", catalogo); } catch (x) { /* sin almacenamiento */ }
            const texto = campo("aggTexto")?.value;
            pintarPaso2(texto);
            if (texto) buscar();
        } else if (d.cambiar) { const texto = campo("aggTexto").value; catalogo = d.cambiar; pintarPaso2(texto); buscar(); }
        else if (d.res !== undefined) escoger(Number(d.res));
        else if (d.tipo) cambiarTipo(d.tipo);
        else if (d.unidad) { campo("unidadVenta").value = d.unidad; if (!edita() && !["bolsa", "caja"].includes(d.unidad)) campo("permiteVentaPieza").checked = false; pintarFormulario(); }
        else if (d.suelta) { campo("permiteVentaPieza").checked = d.suelta === "si"; pintarFormulario(); }
        else if (d.agg === "mano") { const barras = codigoLeido; limpiar(); campo("nuevoCodigo").value = barras; formulario("catalogo"); }
        else if (d.agg === "buscar") buscar();
        else if (d.agg === "otra") abrirFormularioAgregarProductoNuevo();
        else if (d.agg === "regla") { verRegla = !verRegla; pintarFormulario(); }
        else if (d.agg === "atras") atras();
        else if (d.agg === "catalogo") abrirActualizarCatalogo();
        else if (d.agg === "foto") {
            const archivo = campo("nuevaImagenProducto");
            if (!archivo) return;
            // La foto se guarda por codigo: sin codigo todavia, primero se asigna el interno.
            if (!valor("nuevoCodigo") && tipo !== "catalogo") seleccionarTipoProducto(tipo);
            archivo.addEventListener("change", () => { fotoElegida = true; setTimeout(ponerFoto, 100); }, { once: true });
            archivo.click();
        }
        else if (d.agg === "cancelar") { limpiar(); cerrarFormularioAgregar(); }
        else if (d.agg === "guardar") guardar(false);
        else if (d.agg === "seguir") guardar(true);
    }

    function tecla(e) {
        if (e.target.id === "aggEscaneo" && e.key === "Enter") {
            e.preventDefault();
            const v = e.target.value.trim();
            if (/^\d{6,}$/.test(v)) escaneado(v); else if (v.length > 1) { pintarPaso2(v); buscar(); }
            return;
        }
        // El lector manda Enter: en los datos no debe picar ningun boton.
        if (e.target.dataset.f && e.key === "Enter") { e.preventDefault(); return; }
        if (e.target.id !== "aggTexto") return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            marcado = Math.max(0, Math.min(resultados.length - 1, marcado + (e.key === "ArrowDown" ? 1 : -1)));
            pintarLista();
        } else if (e.key === "Enter") {
            e.preventDefault();
            // Enter sobre una busqueda ya hecha escoge el marcado.
            if (resultados.length && e.target.value === e.target.dataset.buscado) escoger(marcado);
            else { e.target.dataset.buscado = e.target.value; buscar(); }
        }
    }

    // ---------- enganche con el formulario de siempre ----------

    function envolver() {
        if (window.__aggListo || typeof window.mostrarFormularioAgregar !== "function") return;
        window.__aggListo = true;

        const mostrar = window.mostrarFormularioAgregar;
        window.mostrarFormularioAgregar = function (...a) {
            const r = mostrar.apply(this, a);
            if (activo() && !productoEditandoId) { limpiar(); pintarPaso1(); } else paso(0);
            return r;
        };

        const editar = window.editarProducto;
        if (typeof editar === "function") window.editarProducto = function (id, ...resto) {
            const r = editar.apply(this, [id, ...resto]);
            const producto = todosProductos.find(p => Number(p.id) === Number(id));
            if (activo() && producto) (async () => {
                gafiElegido = null; origen = null; verRegla = false; masAbierto = false; vinoDeBusqueda = false;
                editando = producto;
                // Las categorias llegan despues: se espera para que la lista salga ya escogida.
                try { await cargarCategoriasNexo(); await preseleccionarCategoriaNexoProducto(producto); } catch (e) { /* sin conexion */ }
                if (Number(productoEditandoId) === Number(id)) await formulario(producto.tipo_producto || "catalogo");
            })();
            return r;
        };

        // Quien llena el formulario desde fuera (escanear en Vender, catalogos) llega directo a los datos.
        const llenar = window.llenarFormularioConProductoCatalogo;
        if (typeof llenar === "function") window.llenarFormularioConProductoCatalogo = async function (...a) {
            const r = await llenar.apply(this, a);
            if (activo()) { gafiElegido = null; await formulario("catalogo", { nuevo: true, detectar: true }); }
            return r;
        };

        const guardarDeSiempre = window.agregarProductoNuevo;
        window.agregarProductoNuevo = async function (...a) {
            const elegido = gafiElegido, barras = valor("nuevoCodigo");
            const idEditado = productoEditandoId, conFoto = fotoElegida;
            const r = await guardarDeSiempre.apply(this, a);
            // Se guardo: el codigo queda en la lista de Gafi para la proxima.
            const guardado = MODAL().style.display === "none" || !valor("nuevoNombre");
            if (guardado && elegido && /^\d{8,14}$/.test(barras)) fetch(`/gafi-captura/${elegido.id}/codigo-barras`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigoBarras: barras }) }).catch(() => {});
            // Lo capturado completo pasa al catalogo de Nexo (el servidor solo lo acepta de los negocios del propietario).
            // La foto va solo si se escogio un archivo aqui.
            const id = idEditado || (guardado && todosProductos.find(p => String(p.codigo) === barras)?.id);
            if (guardado && id && /^(\d{8}|\d{12}|\d{13})$/.test(barras)) fetch("/inventario-guiado/al-maestro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productoId: id, fotoDeEstudio: conFoto }) }).catch(() => {});
            return r;
        };
    }

    window.aggCodigoNuevo = escaneado;
    // En la pantalla nueva el formulario escondido no busca por su cuenta.
    window.aggYaEscogido = () => Boolean(MODAL()?.dataset.agg);

    window.addEventListener("load", () => setTimeout(envolver, 400));
})();
