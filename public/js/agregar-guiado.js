/* Agregar producto paso a paso (ferreterias): 1) en que catalogo, 2) buscar y escoger, 3) lo basico para guardar.
   No reemplaza el formulario: lo acomoda encima. El guardado sigue siendo el de siempre. */
(function () {
    const MODAL = () => document.getElementById("modalAgregar");
    const campo = id => document.getElementById(id);
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const activo = () => !(typeof perfilEsSimple === "function" && perfilEsSimple());
    const CATALOGOS = { truper: { nombre: "Truper", ayuda: "por nombre o código" }, gafi: { nombre: "Gafi", ayuda: "por nombre o clave" } };
    const BASICOS = ["nuevoCodigo", "nuevoNombre", "nuevoCodigoInterno", "precioDistribuidor", "precioMayoreo", "precioPublico", "nuevoStock", "stockMinimo", "nuevoStockMaximo", "nuevoProveedor", "permiteVentaPieza"];
    const SUELTO = ["unidadSuelta", "piezasPorBolsa", "precioPieza", "piezasSueltasIniciales"];
    let reglas = { margen: 30, sumaBarato: 15, sumaCaro: 10, corte: 100 };
    let catalogo = "truper", resultados = [], marcado = 0, gafiElegido = null, turno = 0;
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
        }
        return p;
    }

    function pie() {
        if (campo("aggPie")) return;
        const p = document.createElement("div");
        p.id = "aggPie";
        p.innerHTML = `<button type="button" data-agg="otra">← Buscar otro</button><span></span>
            <button type="button" data-agg="cancelar">Cancelar</button><button type="button" data-agg="seguir">Guardar y agregar otro</button><button type="button" class="agg-principal" data-agg="guardar">Guardar producto</button>`;
        p.addEventListener("click", clic);
        MODAL().querySelector(".producto-form-shell").appendChild(p);
    }

    function paso(n) {
        const m = MODAL();
        if (!m) return;
        if (!n) { delete m.dataset.agg; m.classList.remove("agg-compacto"); if (campo("aggPanel")) campo("aggPanel").innerHTML = ""; return; }
        m.dataset.agg = String(n);
        pie();
    }

    const logo = id => `<img src="img/catalogos/logos/${id}.png" alt="${CATALOGOS[id].nombre}">`;

    function pintarPaso1() {
        gafiElegido = null;
        panel().innerHTML = `<div class="agg-caja"><h3>¿En qué catálogo lo busco?</h3>
            <div class="agg-catalogos">${Object.keys(CATALOGOS).map(id => `<button type="button" class="agg-cat ${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}<small>${CATALOGOS[id].ayuda}</small></button>`).join("")}</div>
            <input id="aggEscaneo" type="text" autocomplete="off" placeholder="¿Tienes el código de barras? Escanéalo aquí">
            <p class="agg-aviso" id="aggAviso" hidden></p></div>
            <div class="agg-otros"><button type="button" data-agg="mano">No está en ninguno: lo escribo yo</button><button type="button" data-tipo="manual">Sin código</button><button type="button" data-tipo="granel">Granel</button><button type="button" data-tipo="servicio">Servicio</button><button type="button" data-agg="catalogo">Actualizar catálogo</button></div>`;
        paso(1);
        setTimeout(() => campo("aggEscaneo")?.focus(), 120);
    }

    function pintarPaso2(texto) {
        panel().innerHTML = `<div class="agg-pestanas">${Object.keys(CATALOGOS).map(id => `<button type="button" class="${id === catalogo ? "on" : ""}" data-cat="${id}">${logo(id)}</button>`).join("")}</div>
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
                await aplicarProductoCatalogoAlFormulario(elegido, "interno");
                campo("nuevoCodigo").value = codigo;
                return paso3(false);
            }
        } catch (error) { /* sin conexion: se sigue con la busqueda por nombre */ }
        campo("nuevoCodigo").value = codigo;
        if (aviso) { aviso.hidden = false; aviso.textContent = `El código ${codigo} es nuevo. Toca Truper o Gafi y búscalo por nombre: el código ya quedó puesto.`; }
    }

    async function escoger(i) {
        const p = resultados[i];
        if (!p) return;
        const barras = campo("nuevoCodigo").value.trim();
        await seleccionarProveedorCatalogoProducto(p.cat);
        if (p.cat === "gafi") {
            await aplicarProductoCatalogoAlFormulario({ nombre: p.nombre, marca: p.marca || "", codigoInterno: p.clave, distribuidor: p.precio || "" }, "barras");
            gafiElegido = p;
        } else {
            const d = await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(p.codigo)}&proveedor=truper`).catch(() => ({}));
            await aplicarProductoCatalogoAlFormulario(d.producto || { nombre: p.nombre, marca: p.marca || "", publico: p.publico || "" }, "barras");
            campo("nuevoCodigoInterno").value = p.codigo;
        }
        campo("nuevoCodigo").value = barras || p.codigoBarras || "";
        await paso3(false);
    }

    // Deja a la vista solo lo de todos los dias; lo demas queda en "Mas datos".
    function marcarBasicos() {
        const m = MODAL(), suelto = campo("permiteVentaPieza")?.checked;
        const basicos = suelto ? BASICOS.concat(SUELTO) : BASICOS;
        m.querySelectorAll(".producto-form-campos > *").forEach(el => el.classList.toggle("agg-extra", el.querySelector("#codigosRelacionados") && !el.querySelector("#nuevoCodigo") ? true : !basicos.some(id => el.id === id || el.querySelector("#" + id))));
        m.querySelectorAll(".producto-form-principal .producto-form-seccion").forEach(s => s.classList.toggle("agg-extra", !s.querySelector(".producto-form-campos > *:not(.agg-extra)")));
    }

    async function paso3(aMano) {
        panel().innerHTML = "";
        if (!aMano) ["stockMinimo", "nuevoStockMaximo", "nuevoStock"].forEach(id => { if (campo(id)) campo(id).value = ""; });
        else if (campo("stockMinimo")) campo("stockMinimo").value = "";
        MODAL().classList.add("agg-compacto");
        paso(3);
        marcarBasicos();
        let mas = campo("aggMas");
        if (!mas) {
            mas = document.createElement("button");
            mas.type = "button"; mas.id = "aggMas";
            mas.addEventListener("click", () => { const chico = MODAL().classList.toggle("agg-compacto"); mas.textContent = chico ? "Más datos (categoría, promoción, ubicación…) ▾" : "Menos datos ▴"; });
            MODAL().querySelector(".producto-form-principal").appendChild(mas);
        }
        mas.textContent = "Más datos (categoría, promoción, ubicación…) ▾";
        await pintarCalculadora();
        setTimeout(() => (aMano ? campo("nuevoNombre") : campo("nuevoStock"))?.focus(), 150);
    }

    // ---------- Calculadora de Gafi: la misma regla que en el celular, compartida por el negocio ----------

    const conMargen = (costo, pct) => Math.ceil(Math.round(costo * (100 + pct)) / 100);

    async function pintarCalculadora() {
        campo("aggGafi")?.remove();
        if (!gafiElegido) return;
        try { const g = (await pedir("/negocio-actual/ajustes")).ajustes?.precios?.gafi; if (g) reglas = { ...reglas, ...g }; } catch (e) { /* se usa la de siempre */ }
        const ancla = campo("precioPublico")?.closest(".producto-form-seccion");
        if (!ancla) return;
        const caja = document.createElement("div");
        caja.id = "aggGafi";
        const entrada = (id, texto, valor) => `<label>${texto}<input type="number" min="0" step="any" id="${id}" value="${valor}"></label>`;
        caja.innerHTML = `<h4>Precio de Gafi</h4><div class="agg-regla">${entrada("aggMargen", "Arriba del costo (%)", reglas.margen)}${entrada("aggCorte", "Barato si llega hasta ($)", reglas.corte)}${entrada("aggBarato", "Público: sumar a lo barato ($)", reglas.sumaBarato)}${entrada("aggCaro", "Público: sumar a lo caro ($)", reglas.sumaCaro)}</div><p id="aggCuenta"></p>`;
        ancla.appendChild(caja);
        caja.addEventListener("input", calcular);
        caja.addEventListener("change", guardarReglas);
        calcular();
    }

    function calcular() {
        const leer = (id, tope) => Math.min(tope, Math.max(0, Number(campo(id)?.value) || 0));
        if (!campo("aggMargen")) return;
        reglas = { margen: leer("aggMargen", 500), corte: leer("aggCorte", 100000), sumaBarato: leer("aggBarato", 100000), sumaCaro: leer("aggCaro", 100000) };
        const costo = Number(campo("precioDistribuidor").value) || 0;
        if (!(costo > 0)) { campo("aggCuenta").textContent = "Escribe el costo y calculo los precios."; return; }
        const medio = conMargen(costo, reglas.margen), suma = medio <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro, publico = medio + suma;
        campo("precioMayoreo").value = medio;
        campo("precioPublico").value = publico;
        campo("nuevoPrecio").value = medio;
        campo("aggCuenta").textContent = `Costo $${costo} + ${reglas.margen}% = medio mayoreo $${medio}. + $${suma} (${medio <= reglas.corte ? "barato" : "caro"}) = público $${publico}.`;
    }

    function guardarReglas() {
        fetch("/negocio-actual/ajustes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ajustes: { precios: { gafi: reglas } } }) }).catch(() => {});
    }

    document.addEventListener("input", e => { if (e.target.id === "precioDistribuidor" && gafiElegido) calcular(); });
    document.addEventListener("change", e => { if (e.target.id === "permiteVentaPieza" && MODAL()?.dataset.agg === "3") marcarBasicos(); });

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
        else if (d.tipo) { gafiElegido = null; seleccionarTipoProducto(d.tipo); paso(0); }
        else if (d.agg === "mano") { gafiElegido = null; paso3(true); }
        else if (d.agg === "buscar") buscar();
        else if (d.agg === "otra") { limpiarCampos(); pintarPaso1(); }
        else if (d.agg === "cancelar") cerrarFormularioAgregar();
        else if (d.agg === "catalogo") abrirActualizarCatalogo();
        else if (d.agg === "guardar") agregarProductoNuevo();
        else if (d.agg === "seguir") agregarProductoNuevo({ continuar: true });
    }

    function tecla(e) {
        if (e.target.id === "aggEscaneo" && e.key === "Enter") {
            e.preventDefault();
            const v = e.target.value.trim();
            if (/^\d{6,}$/.test(v)) escaneado(v); else if (v.length > 1) { pintarPaso2(v); buscar(); }
            return;
        }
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

    function limpiarCampos() {
        gafiElegido = null;
        ["nuevoCodigo", "nuevoNombre", "nuevoCodigoInterno", "nuevaMarca", "precioDistribuidor", "precioMayoreo", "precioPublico", "nuevoPrecio", "nuevoStock", "stockMinimo", "nuevoStockMaximo", "nuevoProveedor"].forEach(id => { if (campo(id)) campo(id).value = ""; });
    }

    // ---------- enganche con el formulario de siempre ----------

    function envolver() {
        if (window.__aggListo || typeof window.mostrarFormularioAgregar !== "function") return;
        window.__aggListo = true;

        const mostrar = window.mostrarFormularioAgregar;
        window.mostrarFormularioAgregar = function (...a) {
            const r = mostrar.apply(this, a);
            if (activo() && !productoEditandoId) { MODAL().classList.remove("agg-compacto"); pintarPaso1(); } else paso(0);
            return r;
        };

        // Quien llena el formulario desde fuera (escanear en Vender, catalogos) llega directo al paso 3.
        const llenar = window.llenarFormularioConProductoCatalogo;
        if (typeof llenar === "function") window.llenarFormularioConProductoCatalogo = async function (...a) {
            const r = await llenar.apply(this, a);
            if (activo()) { gafiElegido = null; await paso3(false); campo("nuevoStock").value = "1"; }
            return r;
        };

        const guardar = window.agregarProductoNuevo;
        window.agregarProductoNuevo = async function (...a) {
            const guiado = MODAL()?.dataset.agg === "3" && !productoEditandoId;
            if (guiado && (campo("stockMinimo").value === "" || campo("nuevoStockMaximo").value === "")) {
                alert("Pon el mínimo y el máximo.");
                campo(campo("stockMinimo").value === "" ? "stockMinimo" : "nuevoStockMaximo").focus();
                return;
            }
            if (guiado && Number(campo("nuevoStockMaximo").value) < Number(campo("stockMinimo").value)) { alert("El máximo no puede ser menor que el mínimo."); return; }
            const elegido = gafiElegido, barras = campo("nuevoCodigo")?.value.trim();
            const r = await guardar.apply(this, a);
            // Se guardo (el formulario se cerro o se limpio): el codigo queda en la lista de Gafi para la proxima.
            const guardado = MODAL().style.display === "none" || !campo("nuevoNombre").value;
            if (guardado && elegido && /^\d{8,14}$/.test(barras || "")) fetch(`/gafi-captura/${elegido.id}/codigo-barras`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigoBarras: barras }) }).catch(() => {});
            if (guardado && guiado) { gafiElegido = null; if (MODAL().style.display !== "none") pintarPaso1(); }
            return r;
        };
    }

    // Ya escogido el producto, escanear su codigo de barras no debe pisar los datos.
    window.aggCodigoNuevo = escaneado;

    window.aggYaEscogido = () => MODAL()?.dataset.agg === "3" && Boolean(campo("nuevoNombre")?.value);

    window.addEventListener("load", () => setTimeout(envolver, 400));
})();
