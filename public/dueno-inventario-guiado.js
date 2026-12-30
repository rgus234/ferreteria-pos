/* "Hacer mi inventario" en el celular: espacios (como carpetas), escanear, contar y aplicar. Rutas en inventario-guiado-server.js. */
(function () {
    const TIPOS = [["estante", "Estante"], ["panel", "Panel"], ["gabinete", "Gabinete"], ["vitrina", "Vitrina"], ["bodega", "Bodega"], ["mostrador", "Mostrador"]];
    const VENTAS = [["pieza", "Por pieza"], ["kg", "Por kilo"], ["metro", "Por metro"], ["litro", "Por litro"], ["bolsa", "Bolsa y suelto"]];
    const LLAVE_PROVEEDOR = "nexoInvProveedor";
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const norm = v => String(v ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
    // Los codigos se comparan sin guiones ni espacios, como los guarda el servidor.
    const codigoNorm = v => String(v ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
    // Marcas de la familia Truper: se suelen surtir con el mismo proveedor.
    const FAMILIA_TRUPER = ["truper", "truper expert", "expert", "truper pro", "pretul", "volteck", "foset", "hermex", "fiero", "klintek"];
    const cuantos = v => String(Math.round((Number(v) || 0) * 1000) / 1000);
    const esPorKilo = p => Boolean(p?.permite_venta_pieza) && String(p.unidad_suelta || "").toLowerCase() === "kg";
    // Lo suelto por kilo se guarda en kilos y se escribe en gramos.
    const sueltoTexto = (productoId, v) => (esPorKilo(productos.find(p => p.id === productoId)) ? `${cuantos(Number(v) * 1000)} g sueltos` : `${cuantos(v)} sueltas`);
    const llamar = (ruta, opciones = {}) => fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });
    const mandar = (ruta, metodo, cuerpo) => llamar(ruta, { method: metodo, body: JSON.stringify(cuerpo || {}) });

    let capa = null, lector = null, productos = [], porCodigo = new Map(), proveedores = [], estado = null, espacio = null, lineas = [], turno = 0;

    let hayGafi = false;
    // La regla del negocio (se guarda en el servidor): que precio se cobra en caja y como se calculan los de Gafi, que solo da un precio.
    let reglas = { margen: 30, sumaBarato: 15, sumaCaro: 10, corte: 100 };
    // Lo que se le suma al medio mayoreo para el publico: en pesos, mas a lo barato que a lo caro.
    const sumaDe = mm => (mm <= reglas.corte ? reglas.sumaBarato : reglas.sumaCaro);
    const guardarReglas = () => mandar("/negocio-actual/ajustes", "PUT", { ajustes: { precios: { gafi: { ...reglas } } } }).catch(() => {});
    // La caja cobra segun el nivel de precio del negocio (se elige al configurarlo): el precio guardado va igual.
    const cobra = () => (window.duenoNivelPrecio === "publico" ? "publico" : "mayoreo");
    const LISTAS = { gafi: "Gafi", diprofer: "Diprofer" };
    const buscarEnProveedor = async (lista, texto) => { try { return (await llamar(`/gafi-captura/buscar?proveedor=${lista}&q=${encodeURIComponent(texto)}`))?.productos || []; } catch (x) { return []; } };
    // Lo que cuesta y lo que se sugiere cobrar. Diprofer: se vende a medio mayoreo. Gafi: costo mas un porcentaje, redondeado al peso de arriba.
    const costoDe = (lista, g) => Number(lista === "diprofer" ? g.precioDistribuidor || g.precio : g.precio) || 0;
    const conMargen = (costo, pct) => Math.ceil(Math.round(costo * (100 + pct)) / 100);
    // Medio mayoreo sugerido y, arriba de el, el publico.
    const mayoreoDe = (lista, g) => (lista === "diprofer" ? Number(g.precioMedioMayoreo) || 0 : costoDe(lista, g) > 0 ? conMargen(costoDe(lista, g), reglas.margen) : 0);
    const publicoDe = (lista, g) => (lista === "diprofer" ? Number(g.precio) || mayoreoDe(lista, g) : mayoreoDe(lista, g) > 0 ? mayoreoDe(lista, g) + sumaDe(mayoreoDe(lista, g)) : 0);
    // La lista de Gafi trae clave y precio pero no codigo de barras: se busca por nombre y el codigo se le queda guardado.
    const buscarGafi = async texto => { try { return (await llamar(`/gafi-captura/buscar?q=${encodeURIComponent(texto)}`))?.productos || []; } catch (x) { return []; } };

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

    // ---- Foto chiquita junto a cada producto; al tocarla se ve en grande con sus datos ----
    const fotos = new Map();
    const porId = id => productos.find(p => p.id === Number(id));
    const mini = id => `<span class="ig-mini" data-foto="${id}">📦</span>`;

    function fotoDe(p) {
        if (p.imagenUrl) return Promise.resolve(p.imagenUrl);
        if (!fotos.has(p.id)) fotos.set(p.id, (async () => {
            for (const codigo of [...new Set([p.codigo, ...(p.codigos_relacionados || []).map(c => c.codigo)].filter(Boolean))]) {
                const d = await llamar(`/explorar-nexo/foto/${encodeURIComponent(codigo)}`);
                if (d?.url) return d.url;
            }
            return "";
        })().catch(() => { fotos.delete(p.id); return ""; }));
        return fotos.get(p.id);
    }

    // Solo se pide la foto de lo que se alcanza a ver.
    function ponerMinis(zona) {
        const cargar = async hueco => {
            const p = porId(hueco.dataset.foto);
            const url = p && await fotoDe(p);
            if (!url) return;
            const img = new Image();
            img.alt = "";
            img.onload = () => { if (hueco.isConnected) hueco.replaceChildren(img); };
            img.src = url;
        };
        const vista = "IntersectionObserver" in window ? new IntersectionObserver(entradas => entradas.forEach(e => { if (e.isIntersecting) { vista.unobserve(e.target); cargar(e.target); } })) : null;
        zona.querySelectorAll(".ig-mini").forEach(hueco => {
            if (vista) vista.observe(hueco); else cargar(hueco);
            // Tocar la foto la agranda, sin abrir el renglon.
            hueco.addEventListener("click", ev => { ev.stopPropagation(); verProducto(porId(hueco.dataset.foto)); });
        });
    }

    async function verProducto(p) {
        if (!p) return;
        const dato = (titulo, valor) => (valor ? `<div><span>${titulo}</span><b>${esc(valor)}</b></div>` : "");
        const dinero = v => (Number(v) > 0 ? "$" + cuantos(v) : "");
        const ver = document.createElement("div");
        ver.className = "ig-ver";
        ver.innerHTML = `<div class="ig-ver-caja"><div class="ig-ver-foto">📦</div><h3>${esc(p.nombre)}</h3>
            ${dato("Código", p.codigo)}${dato("Marca", p.marca)}${dato("Precio público", dinero(p.precio_publico || p.precio))}${dato("Medio mayoreo", dinero(p.precio_mayoreo))}
            ${dato("Proveedor", p.proveedor)}${dato("Ubicación", p.ubicacion)}
            <button type="button" class="ig-principal">Cerrar</button></div>`;
        ver.addEventListener("click", ev => { if (ev.target === ver || ev.target.closest("button")) ver.remove(); });
        capa.appendChild(ver);
        const url = await fotoDe(p);
        if (url) ver.querySelector(".ig-ver-foto").innerHTML = `<img src="${esc(url)}" alt="">`;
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
            const clave = codigoNorm(c);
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
            <button type="button" class="ig-secundario" id="igFaltanMinimos" hidden></button>
            <button type="button" class="ig-texto" id="igPorRevisar" hidden></button>
            <button type="button" class="ig-texto" id="igCancelar">Cancelar este inventario</button>`);
        const sinMinimo = q("#igFaltanMinimos");
        llamar("/minimos/faltantes").then(d => {
            const lista = d?.productos || [];
            if (!lista.length || !sinMinimo.isConnected) return;
            sinMinimo.hidden = false; sinMinimo.textContent = `Te faltan mínimos (${lista.length})`;
            sinMinimo.addEventListener("click", () => {
                pantalla("Te faltan mínimos", () => inicio(), `<p class="ig-gris">Ya los contaste. Solo falta decir cuántos quieres tener.</p><div id="igListaMinimos"></div>`);
                minimosInventario.faltantes(q("#igListaMinimos"), lista, () => inicio());
            });
        }).catch(() => {});
        const apartados = q("#igPorRevisar");
        apartados.addEventListener("click", porRevisar);
        llamar("/inventario-guiado/por-revisar").then(d => {
            const n = d?.productos?.length || 0;
            apartados.hidden = !n; apartados.textContent = `Por revisar (${n})`;
        }).catch(() => {});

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
            ${lineas.map(l => `<button type="button" class="ig-fila" data-linea="${l.productoId}">${mini(l.productoId)}<span><b>${esc(l.nombre)}</b>${l.sueltas ? `<small>+ ${sueltoTexto(l.productoId, l.sueltas)}</small>` : ""}</span><em>${cuantos(l.cantidad)}</em></button>`).join("") || `<p class="ig-gris">Todavía nada.</p>`}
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
            lista.innerHTML = hallados.map(p => `<button type="button" class="ig-fila" data-producto="${p.id}">${mini(p.id)}<span><b>${esc(p.nombre)}</b></span></button>`).join("")
                + `<button type="button" class="ig-secundario" data-nuevo>No está: agregarlo</button>`;
            ponerMinis(lista);
            lista.querySelectorAll("[data-producto]").forEach(b => b.addEventListener("click", () => contar(productos.find(p => p.id === Number(b.dataset.producto)))));
            lista.querySelector("[data-nuevo]").addEventListener("click", () => {
                const texto = buscar.value.trim();
                // Si escribieron un codigo, se busca en el catalogo como si se hubiera escaneado.
                if (/^(?=.*\d)[\w-]{4,}$/.test(texto)) codigoLeido(texto); else nuevoProducto("", texto);
            });
        });
        buscar.addEventListener("keydown", ev => {
            // Lector de mostrador conectado al celular: manda el codigo y Enter.
            if (ev.key !== "Enter") return;
            ev.preventDefault();
            const codigo = buscar.value.trim();
            if (/^\S{4,}$/.test(codigo)) codigoLeido(codigo);
        });

        ponerMinis(capa);
        capa.querySelectorAll("[data-linea]").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => p.id === Number(b.dataset.linea));
            if (producto) contar(producto);
        }));
        alTocar(q("#igTermine"), async () => { await mandar(`/inventario-guiado/espacios/${espacio.id}`, "PATCH", { terminado: true }); await inicio(); });
    }

    async function codigoLeido(codigo) {
        const iguales = productos.filter(p => [p.codigo, ...(p.codigos_relacionados || []).map(c => c.codigo)].some(c => c && codigoNorm(c) === codigoNorm(codigo)));
        if (iguales.length > 1) return elegirRepetido(iguales, codigo);
        const producto = porCodigo.get(codigoNorm(codigo));
        if (producto) return revisarNombre(producto, codigo);

        pantalla(espacio.nombre, () => escanear(), `<p class="ig-gris">Buscando ${esc(codigo)} en el catálogo…</p>`);
        const mio = turno;
        let cat = null;
        try {
            const d = await llamar(`/explorar-nexo/buscar?q=${encodeURIComponent(codigo)}`);
            if (d?.coincidenciaPorCodigo?.nombre) cat = d.coincidenciaPorCodigo;
        } catch (x) { /* sin catalogo: se llena a mano */ }
        if (mio !== turno) return;

        // El codigo de barras y el codigo del fabricante son el mismo producto: si ya lo tienes con el otro, no se duplica.
        const ya = cat && ([cat.codigo, cat.codigoFabricante, cat.ean].map(c => porCodigo.get(codigoNorm(c))).find(Boolean)
            || productos.find(p => cat.catalogoMaestroId && Number(p.catalogo_maestro_id) === Number(cat.catalogoMaestroId)));
        if (ya) return revisarNombre(ya, codigo);
        let gafi = null;
        if (!cat && hayGafi) {
            gafi = (await buscarGafi(codigo)).find(g => codigoNorm(g.codigoBarras) === codigoNorm(codigo)) || null;
            if (mio !== turno) return;
        }
        nuevoProducto(codigo, "", cat, gafi);
    }

    // Dos o mas productos guardados con el mismo codigo: se elige cual se esta contando (no se cambia nada).
    function elegirRepetido(iguales, codigo) {
        pantalla("¿Cuál es?", () => escanear(), `<p>Tienes ${iguales.length} productos con el código ${esc(codigo)}. Toca el que estás contando.</p>
            ${iguales.map(p => `<button type="button" class="ig-fila" data-repetido="${p.id}">${mini(p.id)}<span><b>${esc(p.nombre)}</b><small>$${cuantos(p.precio_publico || p.precio)}${p.codigo ? " · " + esc(p.codigo) : ""}</small></span></button>`).join("")}`);
        ponerMinis(capa);
        capa.querySelectorAll("[data-repetido]").forEach(b => b.addEventListener("click", () => contar(porId(b.dataset.repetido))));
    }

    // Si ese codigo de barras es de otro producto segun la lista del fabricante, se pregunta cual se tiene en la mano.
    async function revisarNombre(producto, codigo) {
        if (!/^\d{12,14}$/.test(String(codigo).trim())) return contar(producto);
        pantalla(espacio.nombre, () => escanear(), `<p class="ig-gris">Revisando…</p>`);
        const mio = turno;
        let duda = null;
        try { duda = (await llamar(`/inventario-guiado/duda?productoId=${producto.id}&codigo=${encodeURIComponent(String(codigo).trim())}`))?.duda; }
        catch (x) { /* sin respuesta: se cuenta como siempre */ }
        if (mio !== turno) return;
        if (!duda) return contar(producto);

        // Un precio de lista muy distinto al tuyo es señal de que NO es ese producto.
        const tuyo = Number(producto.precio_publico || producto.precio) || 0;
        const lejos = lista => lista > 0 && tuyo > 0 && (lista > tuyo * 2 || lista < tuyo / 2);
        const tarjeta = (id, foto, nombre, lista) => `<button type="button" class="ig-opcion" data-eleccion="${id}"><span class="ig-imagen" id="${foto}" hidden></span>
            <b>${esc(nombre)}</b><small>${lista > 0 ? "Precio de lista $" + cuantos(lista) : "Sin precio de lista"}</small>${lejos(lista) ? `<small class="ig-ojo">Muy distinto a tu precio: revisa bien antes de elegirlo</small>` : ""}</button>`;
        pantalla("¿Cuál tienes en la mano?", () => escanear(), `<p>Este código de barras no coincide con el nombre que tienes guardado. Toca el que sí es.</p>
            <p class="ig-gris">Tu precio: $${cuantos(producto.precio_publico || producto.precio)}</p>
            ${tarjeta("otro", "igFotoOtro", duda.otro.nombre, duda.otro.precio)}
            ${tarjeta("mio", "igFotoMio", producto.nombre, duda.mio.precio)}
            <p class="ig-error" hidden></p><button type="button" class="ig-secundario" id="igNose">No estoy seguro: solo contar</button>`);
        pintarFoto(q("#igFotoOtro"), "", [duda.otro.codigo]);
        if (duda.mio.codigo) pintarFoto(q("#igFotoMio"), "", [duda.mio.codigo]);
        q("#igNose").addEventListener("click", () => contar(producto));
        capa.querySelectorAll("[data-eleccion]").forEach(b => alTocar(b, async () => {
            const d = await mandar("/inventario-guiado/duda", "POST", { productoId: producto.id, codigo: String(codigo).trim(), eleccion: b.dataset.eleccion });
            if (d.producto) {
                Object.assign(producto, d.producto, { imagenUrl: "" });
                lineas.forEach(l => { if (l.productoId === producto.id) l.nombre = producto.nombre; });
            }
            contar(producto);
        }));
    }

    // El proveedor que mas usas para esa marca (y si no hay, el de la familia Truper); al final, el ultimo que elegiste.
    function sugerirProveedor(marca) {
        const masUsado = esDeLaMarca => {
            const votos = new Map();
            productos.forEach(p => { if (p.proveedor_id && esDeLaMarca(norm(p.marca))) votos.set(Number(p.proveedor_id), (votos.get(Number(p.proveedor_id)) || 0) + 1); });
            return [...votos].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
        };
        const m = norm(marca);
        if (!m) return recordado();
        return masUsado(x => x === m) || (FAMILIA_TRUPER.includes(m) && masUsado(x => FAMILIA_TRUPER.includes(x))) || recordado();
    }

    // Proveedor: lista desplegable, nunca texto suelto. "Otro" crea uno (o reutiliza el que ya exista con ese nombre).
    function pintarProveedores(zona, elegido) {
        const orden = [...proveedores].sort((a, b) => Number(b.productos) - Number(a.productos));
        const sinFijo = proveedores.some(p => norm(p.nombre) === "sin proveedor fijo");
        zona.innerHTML = `<label>Proveedor</label><select id="igProveedor"><option value="">Elige el proveedor…</option>
            ${orden.map(p => `<option value="${p.id}" ${p.id === elegido ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}
            ${sinFijo ? "" : `<option value="sinfijo">Sin proveedor fijo</option>`}<option value="otro">+ Otro proveedor…</option></select>
            <div class="ig-otro" hidden><input maxlength="80" placeholder="Nombre del proveedor"><button type="button">Agregar</button></div>`;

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

        const lista = zona.querySelector("select"), otro = zona.querySelector(".ig-otro"), agregar = otro.querySelector("button");
        lista.addEventListener("change", async () => {
            otro.hidden = lista.value !== "otro";
            if (lista.value === "otro") otro.querySelector("input").focus();
            if (lista.value === "sinfijo") { try { await crear("Sin proveedor fijo"); } catch (x) { aviso(falla(x)); } }
        });
        agregar.addEventListener("click", async () => {
            const nombre = otro.querySelector("input").value.trim();
            if (!nombre) return;
            agregar.disabled = true;
            try { await crear(nombre); } catch (x) { aviso(falla(x)); agregar.disabled = false; }
        });
    }

    const proveedorElegido = () => Number(q("#igProveedor")?.value) || 0;

    // La foto del producto: la propia o la del banco, buscando con cualquiera de sus codigos.
    async function pintarFoto(zona, propia, codigos) {
        const poner = url => { if (zona.dataset.propia) return; zona.innerHTML = `<img src="${esc(url)}" alt="">`; zona.hidden = false; zona.querySelector("img").addEventListener("error", () => { zona.hidden = true; }); };
        if (propia) return poner(propia);
        for (const codigo of [...new Set(codigos.filter(Boolean))]) {
            try {
                const d = await llamar(`/explorar-nexo/foto/${encodeURIComponent(codigo)}`);
                if (!zona.isConnected) return;
                if (d?.url) return poner(d.url);
            } catch (x) { return; }
        }
    }

    function guardado(mensaje, antes, ahora) {
        escanear(mensaje + (Number(antes) !== Number(ahora) ? ` Nexo tenía ${cuantos(antes)}.` : ""));
    }

    // ---- Contar un producto que ya existe ----
    async function contar(producto) {
        const enBolsa = Boolean(producto.permite_venta_pieza), porKilo = esPorKilo(producto);
        const sinProveedor = !producto.proveedor_id && !String(producto.proveedor || "").trim();
        const unidad = enBolsa ? "Bolsas o cajas cerradas" : { kg: "Kilos", metro: "Metros", litro: "Litros" }[producto.unidad_venta] || "Cuántos hay aquí";

        pantalla(espacio.nombre, () => escanear(), `<div class="ig-imagen" id="igImagen" hidden></div><h3>${esc(producto.nombre)}</h3>
            <p class="ig-gris">${producto.codigo ? esc(producto.codigo) + " · " : ""}$${cuantos(producto.precio_publico || producto.precio)}</p>
            <p class="ig-gris" id="igOtros"></p>
            <label>${unidad}</label>
            <div class="ig-cant"><button type="button" data-paso="-1">−</button><input id="igCantidad" type="number" inputmode="decimal" min="0" step="any"><button type="button" data-paso="1">+</button></div>
            ${enBolsa ? `<label>${porKilo ? "Cuánto hay suelto aquí (gramos)" : "Piezas sueltas"}</label><input id="igSueltas" type="number" inputmode="${porKilo ? "decimal" : "numeric"}" min="0" step="${porKilo ? "any" : "1"}">` : ""}
            ${!enBolsa && (producto.unidad_venta || "pieza") === "pieza" ? `<button type="button" class="ig-texto" id="igTambienSuelto">¿También lo vendes suelto?</button>
            <div id="igSuelto" hidden><div class="ig-chips"><button type="button" data-como="pieza" class="activo">Por pieza</button><button type="button" data-como="kg">Por kilo</button></div>
                <label id="igTraeTexto">Piezas que trae cada paquete, bolsa o blíster</label><input id="igTrae" type="number" inputmode="decimal" min="0" step="any">
                <p class="ig-gris" id="igPesoAyuda" hidden>Pesa solo lo de adentro, sin la bolsa: pon un bote vacío en la báscula, márcalo en cero y vacíala.</p>
                <label id="igPrecioSueltoTexto">Precio por pieza suelta</label><input id="igPiezaPrecio" type="number" inputmode="decimal" min="0" step="any">
                <label>Precio del paquete completo</label><input id="igPaquetePrecio" type="number" inputmode="decimal" min="0" step="any" value="${Number(producto.precio_mayoreo) || Number(producto.precio) || ""}">
                <label id="igSueltasTexto">Piezas sueltas que hay aquí</label><input id="igSueltasNuevas" type="number" inputmode="decimal" min="0" step="any"></div>` : ""}
            ${sinProveedor ? `<div id="igProveedores"></div>` : ""}
            <div id="igMinimos"></div>
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igGuardar">Guardar y seguir</button>
            ${hayGafi ? `<button type="button" class="${sinProveedor || !producto.marca || !producto.imagenUrl ? "ig-secundario" : "ig-texto"}" id="igCompletar">Completar datos</button>` : ""}
            ${lineas.some(l => l.productoId === producto.id) ? `<button type="button" class="ig-texto" id="igQuitar">Quitar de este espacio</button>` : ""}`);

        pintarFoto(q("#igImagen"), producto.imagenUrl, [producto.codigo, ...(producto.codigos_relacionados || []).map(c => c.codigo)]);
        if (sinProveedor) pintarProveedores(q("#igProveedores"), sugerirProveedor(producto.marca));
        const minimos = minimosInventario.poner(q("#igMinimos"), producto.id, enBolsa ? "paquetes" : "");
        const campo = q("#igCantidad");
        const aqui = lineas.find(l => l.productoId === producto.id);
        if (aqui) { campo.value = aqui.cantidad; if (enBolsa) q("#igSueltas").value = porKilo ? cuantos(aqui.sueltas * 1000) : aqui.sueltas; }
        capa.querySelectorAll("[data-paso]").forEach(b => b.addEventListener("click", () => { campo.value = cuantos(Math.max(0, (Number(campo.value) || 0) + Number(b.dataset.paso))); }));

        // Activarlo aqui mismo: se cuentan los paquetes cerrados (pueden ser 0) y aparte las piezas sueltas.
        let suelto = false, como = "pieza";
        capa.querySelectorAll("[data-como]").forEach(b => b.addEventListener("click", () => {
            como = b.dataset.como;
            capa.querySelectorAll("[data-como]").forEach(x => x.classList.toggle("activo", x === b));
            const kilo = como === "kg";
            q("#igTraeTexto").textContent = kilo ? "¿Cuánto pesa lo de una bolsa, sin la bolsa? (gramos)" : "Piezas que trae cada paquete, bolsa o blíster";
            q("#igPrecioSueltoTexto").textContent = kilo ? "¿A cómo el kilo?" : "Precio por pieza suelta";
            q("#igSueltasTexto").textContent = kilo ? "Cuánto hay suelto aquí (gramos)" : "Piezas sueltas que hay aquí";
            q("#igPesoAyuda").hidden = !kilo;
        }));
        const activar = q("#igTambienSuelto");
        if (activar) activar.addEventListener("click", () => {
            suelto = !suelto;
            q("#igSuelto").hidden = !suelto;
            activar.textContent = suelto ? "No, no lo vendo suelto" : "¿También lo vendes suelto?";
            campo.closest(".ig-cant").previousElementSibling.textContent = suelto ? "Paquetes cerrados (completos)" : unidad;
        });

        alTocar(q("#igGuardar"), async () => {
            const escrito = enBolsa ? q("#igSueltas").value : suelto ? q("#igSueltasNuevas").value : "";
            const enGramos = porKilo || (suelto && como === "kg");
            const sueltas = enGramos && escrito !== "" ? String((Number(escrito) || 0) / 1000) : escrito;
            if (campo.value === "" && !sueltas) throw new Error("Escribe cuántos hay.");
            const limites = minimos.leer();
            if (suelto) {
                const escritoTrae = Number(q("#igTrae").value) || 0;
                const trae = como === "kg" ? Math.round(escritoTrae) / 1000 : Math.floor(escritoTrae), pieza = Number(q("#igPiezaPrecio").value) || 0, paquete = Number(q("#igPaquetePrecio").value) || 0;
                if (como === "kg" ? !(trae > 0) : !(trae > 1)) throw new Error(como === "kg" ? "Escribe cuántos gramos pesa." : "Escribe cuántas piezas trae el paquete.");
                if (!(pieza > 0)) throw new Error(como === "kg" ? "Escribe el precio del kilo." : "Escribe el precio por pieza.");
                if (!(paquete > 0)) throw new Error("Escribe el precio del paquete completo.");
                const cambio = { permiteVentaPieza: true, piezasPorBolsa: trae, factorConversion: trae, precioPieza: pieza, unidadSuelta: como };
                if (paquete !== (Number(producto.precio_mayoreo) || Number(producto.precio))) Object.assign(cambio, Number(producto.precio_mayoreo) > 0 ? { precioMayoreo: paquete } : { precioPublico: paquete });
                await mandar(`/productos/${producto.id}/edicion-rapida`, "PATCH", cambio);
                producto.permite_venta_pieza = true; producto.unidad_suelta = como;
            }
            const proveedorId = sinProveedor ? proveedorElegido() : 0;
            if (sinProveedor && !proveedorId) throw new Error("Elige el proveedor.");
            const d = await mandar(`/inventario-guiado/espacios/${espacio.id}/productos/${producto.id}`, "PUT", { cantidad: Number(campo.value) || 0, sueltas: Number(sueltas) || 0, proveedorId });
            if (proveedorId) { producto.proveedor_id = proveedorId; recordar(proveedorId); }
            await minimos.guardar(producto.id, limites);
            const cantidad = Number(campo.value) || 0;
            lineas = [{ productoId: producto.id, nombre: producto.nombre, cantidad, sueltas: Number(sueltas) || 0 }, ...lineas.filter(l => l.productoId !== producto.id)];
            const enOtros = q("#igOtros").dataset.total;
            // La diferencia solo tiene sentido si no se ha contado en otro espacio.
            guardado(`Guardado: ${producto.nombre}.`, enOtros ? cantidad : d.antes, cantidad);
        });
        q("#igCompletar")?.addEventListener("click", () => completar(producto, () => contar(producto)));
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

    // Lo completado desde la lista pasa al catalogo de Nexo; si falla, el producto ya quedo guardado.
    const alMaestro = (productoId, fotoDeEstudio) => mandar("/inventario-guiado/al-maestro", "POST", { productoId, fotoDeEstudio }).catch(() => {});

    // ---- Completar un producto agregado a la rapida ----
    function completar(producto, volver) {
        let lista = "gafi", elegido = null, usarSugerido = false, foto = "", deEstudio = false;
        const mio = Number(producto.precio_mayoreo) || Number(producto.precio) || 0;
        pantalla("Completar datos", volver, `<div class="ig-imagen" id="igImagen" hidden></div><h3>${esc(producto.nombre)}</h3>
            <p class="ig-gris">${producto.codigo ? esc(producto.codigo) + " · " : ""}hoy: $${cuantos(mio)}</p>
            <label>¿En qué lista lo busco?</label><div class="ig-chips">${Object.entries(LISTAS).map(([id, t], i) => `<button type="button" data-lista="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
            <input id="igGafi" type="search" autocomplete="off" value="${esc(producto.nombre)}"><div id="igGafiLista"></div>
            <div id="igFicha" hidden><label>Nombre</label><input id="igNombreProducto" autocomplete="off">
                <div id="igProveedores"></div>
                <label>Precio</label><div class="ig-chips"><button type="button" data-precio="mio" class="activo">Dejar el mío</button><button type="button" data-precio="sugerido" id="igPonerSugerido">Usar sugerido</button></div>
                <p class="ig-aviso" id="igCuenta"></p></div>
            <div class="ig-fotos"><label class="ig-foto">📷 Tomar foto<input type="file" accept="image/*" capture="environment" hidden></label><label class="ig-foto">🖼️ Elegir de la galería<input type="file" accept="image/*" hidden></label></div>
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igGuardar">Guardar datos</button>
            <button type="button" class="ig-texto" id="igRevisarDespues">No está en la lista: dejarlo por revisar</button>`);
        pintarFoto(q("#igImagen"), producto.imagenUrl, [producto.codigo, ...(producto.codigos_relacionados || []).map(c => c.codigo)]);

        let espera = null, consulta = 0;
        const buscar = async () => {
            const texto = q("#igGafi")?.value.trim() || "", mia = ++consulta, enLista = lista;
            if (texto.length < 3) return;
            const hallados = (await buscarEnProveedor(enLista, texto)).slice(0, 8);
            const zona = q("#igGafiLista");
            if (mia !== consulta || !zona) return;
            zona.innerHTML = hallados.map((g, i) => `<button type="button" class="ig-fila" data-gafi="${i}"><span><b>${esc(g.nombre)}</b><small>Clave ${esc(g.clave || g.codigo)}${mayoreoDe(enLista, g) ? " · medio mayoreo $" + cuantos(mayoreoDe(enLista, g)) : ""}</small></span></button>`).join("") || `<p class="ig-gris">No lo encontré en ${LISTAS[enLista]}. Prueba con menos palabras.</p>`;
            zona.querySelectorAll("[data-gafi]").forEach(b => b.addEventListener("click", () => {
                elegido = { ...hallados[Number(b.dataset.gafi)], lista: enLista };
                const mm = mayoreoDe(enLista, elegido), pub = publicoDe(enLista, elegido);
                q("#igNombreProducto").value = elegido.nombre;
                q("#igFicha").hidden = false;
                const delProveedor = proveedores.find(p => new RegExp(enLista, "i").test(p.nombre));
                pintarProveedores(q("#igProveedores"), Number(delProveedor?.id) || Number(producto.proveedor_id) || 0);
                q("#igPonerSugerido").disabled = !pub;
                q("#igCuenta").textContent = pub ? `Tuyo: $${cuantos(mio)}. Sugerido: medio mayoreo $${cuantos(mm || pub)} y público $${cuantos(pub)}.` : "La lista no trae precio: se queda el tuyo.";
                zona.innerHTML = `<p class="ig-ok">Tomado de ${LISTAS[enLista]} (clave ${esc(elegido.clave || elegido.codigo)}).</p>`;
            }));
        };
        q("#igGafi").addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(buscar, 350); });
        capa.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => {
            lista = b.dataset.lista;
            capa.querySelectorAll("[data-lista]").forEach(x => x.classList.toggle("activo", x === b));
            q("#igGafiLista").innerHTML = ""; buscar();
        }));
        capa.querySelectorAll("[data-precio]").forEach(b => b.addEventListener("click", () => {
            usarSugerido = b.dataset.precio === "sugerido";
            capa.querySelectorAll("[data-precio]").forEach(x => x.classList.toggle("activo", x === b));
        }));
        capa.querySelectorAll(".ig-foto input").forEach(entrada => entrada.addEventListener("change", async ev => {
            const archivo = ev.target.files[0];
            if (!archivo) return;
            try {
                foto = await redimensionarImagenCanvasDueno(archivo);
                deEstudio = !entrada.hasAttribute("capture");
                const zona = q("#igImagen");
                zona.innerHTML = `<img src="${foto}" alt="Tu foto">`; zona.hidden = false; zona.dataset.propia = "si";
            } catch (x) { aviso(falla(x)); }
        }));
        buscar();

        alTocar(q("#igRevisarDespues"), async () => {
            await mandar("/inventario-guiado/completar", "POST", { productoId: producto.id, porRevisar: true });
            volver();
        });
        alTocar(q("#igGuardar"), async () => {
            if (!elegido && !foto) throw new Error("Elige el producto de la lista o ponle una foto.");
            if (elegido) {
                const cuerpo = { productoId: producto.id, nombre: q("#igNombreProducto").value.replace(/\s+/g, " ").trim(), marca: elegido.marca || "", proveedorId: proveedorElegido() };
                if (!cuerpo.proveedorId) throw new Error("Elige el proveedor.");
                const mm = mayoreoDe(elegido.lista, elegido), pub = publicoDe(elegido.lista, elegido), costo = costoDe(elegido.lista, elegido);
                if (usarSugerido && pub) Object.assign(cuerpo, { precio: cobra() === "mayoreo" && mm ? mm : pub, precioPublico: pub, precioMayoreo: mm || undefined, precioDistribuidor: costo || undefined });
                else if (!(Number(producto.precio_distribuidor) > 0)) cuerpo.precioDistribuidor = costo || undefined;
                const d = await mandar("/inventario-guiado/completar", "POST", cuerpo);
                Object.assign(producto, d.producto); indexar();
                // El codigo de barras se le queda a la lista de Gafi: la proxima vez se llena solo.
                if (elegido.lista === "gafi" && /^\d{8,14}$/.test(producto.codigo || "")) { try { await mandar(`/gafi-captura/${elegido.id}/codigo-barras`, "POST", { codigoBarras: producto.codigo }); } catch (x) { /* ya es de otro: no importa */ } }
            }
            if (foto) {
                const codigo = producto.codigo || (await mandar(`/productos/${producto.id}/generar-codigo`, "POST"))?.codigo;
                await mandar(`/fotos-producto/${encodeURIComponent(codigo)}/principal`, "POST", { imagenBase64: foto });
                producto.codigo = codigo; producto.imagenUrl = foto;
            }
            if (elegido) await alMaestro(producto.id, deEstudio);
            volver();
        });
    }

    async function porRevisar() {
        let pendientes = [];
        try { pendientes = (await llamar("/inventario-guiado/por-revisar")).productos; }
        catch (x) { return aviso(falla(x)); }
        pantalla("Por revisar", inicio, pendientes.map(p => `<button type="button" class="ig-fila" data-pendiente="${p.id}"><span><b>${esc(p.nombre)}</b><small>${esc(p.codigo || "sin código")}</small></span></button>`).join("") || `<p class="ig-gris">No hay productos por revisar.</p>`);
        capa.querySelectorAll("[data-pendiente]").forEach(b => b.addEventListener("click", () => {
            const producto = productos.find(p => Number(p.id) === Number(b.dataset.pendiente));
            if (producto) completar(producto, porRevisar);
        }));
    }

    // ---- Producto nuevo ----
    function nuevoProducto(codigo, nombre, cat, gafiLeido) {
        let foto = "", deEstudio = false, venta = "pieza", gafi = null, deLista = null;
        const precioDe = v => (Number(v) > 0 ? Number(v) : "");
        pantalla("Producto nuevo", () => escanear(), `${cat ? `<p class="ig-ok">Está en el catálogo de Nexo. Revisa los precios (son de lista) y pon cuántos hay.</p>` : ""}
            <div class="ig-imagen" id="igImagen" hidden></div>
            ${codigo ? `<p class="ig-gris">Código ${esc(codigo)}${cat?.marca ? " · " + esc(cat.marca) : ""}</p>` : ""}
            <div class="ig-fotos"><label class="ig-foto">📷 Tomar foto<input type="file" accept="image/*" capture="environment" hidden></label><label class="ig-foto">🖼️ Elegir de la galería<input type="file" accept="image/*" hidden></label></div>
            ${!cat && hayGafi ? `<button type="button" class="ig-secundario" id="igPorFoto">📷 No sé cuál es: identificarlo con fotos</button><div id="igFotosIA" hidden><p class="ig-gris">Que se vea bien la marca, la medida y la clave.</p>
            <div class="ig-fotos"><label class="ig-foto" data-cara="0">1. Enfrente<input type="file" accept="image/*" capture="environment" hidden></label><label class="ig-foto" data-cara="1">2. Atrás (si trae datos)<input type="file" accept="image/*" capture="environment" hidden></label></div>
            <button type="button" class="ig-principal" id="igBuscarFoto" disabled>Buscar con las fotos</button><p class="ig-gris" id="igFotoEstado"></p><div id="igOpciones"></div></div>
            <label>¿En qué lista lo busco?</label><div class="ig-chips">${Object.entries(LISTAS).map(([id, t]) => `<button type="button" data-lista="${id}">${t}</button>`).join("")}</div>
            <input id="igGafi" type="search" autocomplete="off" placeholder="Ej. acrilastic 140 blanco" hidden><div id="igGafiLista"></div><div id="igSugerido" hidden></div>` : ""}
            <label>Nombre</label><input id="igNombreProducto" maxlength="160" autocomplete="off" value="${esc(cat?.nombre || nombre)}">
            <div id="igProveedores"></div>
            <label>Precio público</label><input id="igPrecio" type="number" inputmode="decimal" min="0" step="any" value="${precioDe(cat?.precioListaPublico)}">
            <label>Medio mayoreo (si lo manejas)</label><input id="igMayoreo" type="number" inputmode="decimal" min="0" step="any" value="${precioDe(cat?.precioListaMedioMayoreo)}">
            <label>¿Cómo se vende?</label><div class="ig-chips">${VENTAS.map(([id, t], i) => `<button type="button" data-venta="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
            <div id="igBolsa" hidden><label>Piezas por bolsa o caja</label><input id="igPorBolsa" type="number" inputmode="numeric" min="1"><label>Precio por pieza suelta</label><input id="igPrecioPieza" type="number" inputmode="decimal" min="0" step="any"></div>
            <label id="igEtiquetaCuantos">Cuántos hay aquí</label><input id="igCuantos" type="number" inputmode="decimal" min="0" step="any">
            <div id="igSueltasNuevo" hidden><label>Piezas sueltas aquí</label><input id="igSueltas" type="number" inputmode="numeric" min="0"></div>
            <div id="igMinimos"></div>
            <details><summary>Más datos</summary><label>Precio distribuidor</label><input id="igDistribuidor" type="number" inputmode="decimal" min="0" step="any" value="${precioDe(cat?.precioListaDistribuidor)}"></details>
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igGuardar">Guardar y seguir</button>`);

        pintarProveedores(q("#igProveedores"), sugerirProveedor(cat?.marca));
        const minimos = minimosInventario.poner(q("#igMinimos"), 0);
        if (cat) pintarFoto(q("#igImagen"), "", [codigo, cat.codigoFabricante, cat.codigo, cat.ean]);
        let lista = "gafi";
        const tomarGafi = g => {
            // Si ya lo tienes dado de alta con la clave de Gafi, se cuenta ese en vez de duplicarlo.
            const ya = porCodigo.get(codigoNorm(g.codigo));
            if (ya) return contar(ya);
            gafi = lista === "gafi" ? g : null;
            const elegida = lista, costo = costoDe(elegida, g), mayoreo = mayoreoDe(elegida, g), publico = publicoDe(elegida, g);
            deLista = { lista: elegida, codigo: g.codigo, marca: g.marca || "" };
            q("#igNombreProducto").value = g.nombre;
            q("#igDistribuidor").value = costo || "";
            q("#igDistribuidor").closest("details").open = costo > 0;
            q("#igMayoreo").value = mayoreo || "";
            q("#igPrecio").value = publico || "";
            const delProveedor = proveedores.find(p => new RegExp(elegida, "i").test(p.nombre));
            if (delProveedor && q("#igProveedor")) q("#igProveedor").value = String(delProveedor.id);
            const zona = q("#igGafiLista");
            if (zona) zona.innerHTML = `<p class="ig-ok">Tomado de la lista de ${LISTAS[elegida]} (clave ${esc(g.clave || g.codigo)}).</p>`;
            const caja = q("#igSugerido");
            if (!caja) return;
            caja.hidden = !publico;
            if (!publico) return;
            if (elegida === "diprofer") { caja.innerHTML = `<p class="ig-aviso">Precios de la lista de Diprofer${costo ? ". Te cuesta $" + cuantos(costo) : ""}. Revísalos.</p>`; return; }
            caja.innerHTML = `<label>Regla de Gafi: medio mayoreo, arriba de lo que da Gafi (%)</label><input id="igMargen" type="number" inputmode="decimal" min="0" max="500" step="any" value="${reglas.margen}">
                <label>Público: pesos que se suman si el medio mayoreo llega hasta</label><input id="igCorte" type="number" inputmode="decimal" min="0" step="any" value="${reglas.corte}">
                <label>Sumar a lo barato ($)</label><input id="igBarato" type="number" inputmode="decimal" min="0" step="any" value="${reglas.sumaBarato}">
                <label>Sumar a lo caro ($)</label><input id="igCaro" type="number" inputmode="decimal" min="0" step="any" value="${reglas.sumaCaro}"><p class="ig-aviso" id="igCuenta"></p>`;
            const cuenta = () => {
                reglas.margen = Math.min(500, Math.max(0, Number(q("#igMargen").value) || 0));
                const leer = id => Math.min(100000, Math.max(0, Number(q(id).value) || 0));
                reglas.corte = leer("#igCorte"); reglas.sumaBarato = leer("#igBarato"); reglas.sumaCaro = leer("#igCaro");
                const mm = mayoreoDe("gafi", g), pub = publicoDe("gafi", g);
                q("#igMayoreo").value = mm; q("#igPrecio").value = pub;
                q("#igCuenta").textContent = `Gafi $${cuantos(costo)} + ${cuantos(reglas.margen)}% = medio mayoreo $${cuantos(mm)}. + $${cuantos(sumaDe(mm))} (${mm <= reglas.corte ? "barato" : "caro"}) = público $${cuantos(pub)}. La regla se guarda para los siguientes.`;
            };
            ["#igMargen", "#igCorte", "#igBarato", "#igCaro"].forEach(id => { q(id).addEventListener("input", cuenta); q(id).addEventListener("change", guardarReglas); });
            cuenta();
        };
        capa.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => {
            lista = b.dataset.lista;
            capa.querySelectorAll("[data-lista]").forEach(x => x.classList.toggle("activo", x === b));
            const campo = q("#igGafi");
            campo.hidden = false; campo.value = ""; q("#igGafiLista").innerHTML = ""; campo.focus();
        }));
        const buscaGafi = q("#igGafi");
        if (buscaGafi) {
            let espera = null, consulta = 0;
            buscaGafi.addEventListener("input", () => {
                clearTimeout(espera);
                const texto = buscaGafi.value.trim(), mia = ++consulta;
                if (texto.length < 3) { q("#igGafiLista").innerHTML = ""; return; }
                espera = setTimeout(async () => {
                    const enLista = lista, hallados = (await buscarEnProveedor(enLista, texto)).slice(0, 8);
                    const zona = q("#igGafiLista");
                    if (mia !== consulta || enLista !== lista || !zona) return;
                    zona.innerHTML = hallados.map((g, i) => `<button type="button" class="ig-fila" data-gafi="${i}"><span><b>${esc(g.nombre)}</b><small>Clave ${esc(g.clave || g.codigo)}${costoDe(enLista, g) ? " · cuesta $" + cuantos(costoDe(enLista, g)) : ""}${publicoDe(enLista, g) ? " · público $" + cuantos(publicoDe(enLista, g)) : ""}</small></span></button>`).join("") || `<p class="ig-gris">No lo encontré en ${LISTAS[enLista]}. Prueba con menos palabras.</p>`;
                    zona.querySelectorAll("[data-gafi]").forEach(b => b.addEventListener("click", () => tomarGafi(hallados[Number(b.dataset.gafi)])));
                }, 350);
            });
        }
        if (gafiLeido) { capa.querySelector('[data-lista="gafi"]')?.classList.add("activo"); tomarGafi(gafiLeido); }

        // Identificar con fotos: la IA lee el empaque, Nexo ofrece 4 de la lista de Gafi y la persona escoge. Estas fotos no se guardan.
        const caras = [];
        q("#igPorFoto")?.addEventListener("click", () => { q("#igFotosIA").hidden = false; q("#igPorFoto").hidden = true; });
        capa.querySelectorAll("[data-cara] input").forEach(entrada => entrada.addEventListener("change", async ev => {
            const archivo = ev.target.files[0], etiqueta = entrada.parentElement;
            if (!archivo) return;
            try {
                caras[Number(etiqueta.dataset.cara)] = await redimensionarImagenCanvasDueno(archivo);
                etiqueta.firstChild.textContent = `✓ ${Number(etiqueta.dataset.cara) ? "Atrás" : "Enfrente"} lista`;
                q("#igBuscarFoto").disabled = false;
            } catch (x) { aviso(falla(x)); }
        }));
        q("#igBuscarFoto")?.addEventListener("click", async () => {
            const boton = q("#igBuscarFoto"), estadoFoto = q("#igFotoEstado"), zona = q("#igOpciones");
            boton.disabled = true; estadoFoto.textContent = "Leyendo las fotos…"; zona.innerHTML = "";
            try {
                const d = await mandar("/gafi-captura/identificar", "POST", { fotos: caras.filter(Boolean) });
                if (!zona.isConnected) return;
                const hallados = d.productos || [];
                estadoFoto.textContent = hallados.length ? "¿Cuál es? Fíjate en la medida." : "No lo reconocí en la lista de Gafi. Búscalo por nombre aquí abajo.";
                zona.innerHTML = hallados.map((g, i) => `<button type="button" class="ig-fila" data-opcion="${i}"${i ? "" : ' style="border:2px solid #13795b;background:#e9f7f0;color:#0f172a"'}><span class="ig-mini" data-opcionfoto="${i}">📦</span><span><b>${esc(g.nombre)}</b><small>${g.marca ? esc(g.marca) + " · " : ""}Clave ${esc(g.clave || g.codigo)}</small>${i && !g.seguro ? "" : `<small style="color:#13795b;opacity:1;font-weight:800">${g.seguro ? "✓ Es este" : "El más parecido"}${g.coincide?.length ? " · coincide " + esc(g.coincide.join(", ")) : " · revísalo bien"}</small>`}</span></button>`).join("");
                zona.querySelectorAll("[data-opcion]").forEach(b => b.addEventListener("click", () => {
                    lista = "gafi";
                    capa.querySelectorAll("[data-lista]").forEach(x => x.classList.toggle("activo", x.dataset.lista === "gafi"));
                    q("#igFotosIA").hidden = true; q("#igPorFoto").hidden = false;
                    tomarGafi(hallados[Number(b.dataset.opcion)]);
                }));
                hallados.forEach(async (g, i) => {
                    for (const c of [g.codigoBarras, g.codigo].filter(Boolean)) {
                        const foto = await llamar(`/explorar-nexo/foto/${encodeURIComponent(c)}`).catch(() => null);
                        const hueco = zona.querySelector(`[data-opcionfoto="${i}"]`);
                        if (foto?.url && hueco) { hueco.innerHTML = `<img src="${esc(foto.url)}" alt="" style="width:100%;height:100%;object-fit:contain">`; return; }
                    }
                });
            } catch (x) { estadoFoto.textContent = falla(x); }
            boton.disabled = false;
        });

        capa.querySelectorAll("[data-venta]").forEach(b => b.addEventListener("click", () => {
            venta = b.dataset.venta;
            capa.querySelectorAll("[data-venta]").forEach(x => x.classList.toggle("activo", x === b));
            q("#igBolsa").hidden = q("#igSueltasNuevo").hidden = venta !== "bolsa";
            q("#igEtiquetaCuantos").textContent = { kg: "Kilos aquí", metro: "Metros aquí", litro: "Litros aquí", bolsa: "Bolsas o cajas cerradas aquí" }[venta] || "Cuántos hay aquí";
        }));
        // La foto elegida se ve arriba (y manda sobre la del catalogo).
        capa.querySelectorAll(".ig-foto:not([data-cara]) input").forEach(entrada => entrada.addEventListener("change", async ev => {
            const archivo = ev.target.files[0];
            if (!archivo) return;
            try {
                foto = await redimensionarImagenCanvasDueno(archivo);
                deEstudio = !entrada.hasAttribute("capture");
                const zona = q("#igImagen");
                zona.innerHTML = `<img src="${foto}" alt="Tu foto">`; zona.hidden = false; zona.dataset.propia = "si";
            } catch (x) { aviso(falla(x)); }
        }));

        alTocar(q("#igGuardar"), async () => {
            const nom = q("#igNombreProducto").value.replace(/\s+/g, " ").trim();
            const publico = Number(q("#igPrecio").value), mayoreo = Number(q("#igMayoreo").value) || 0, proveedorId = proveedorElegido();
            // Lo que se cobra en caja: el que use el negocio (si no hay medio mayoreo, el publico).
            const precio = cobra() === "mayoreo" && mayoreo > 0 ? mayoreo : publico;
            const cantidad = q("#igCuantos").value, sueltas = Number(q("#igSueltas").value) || 0;
            const porBolsa = Number(q("#igPorBolsa").value) || 0;
            if (!nom) throw new Error("Escribe el nombre.");
            if (!proveedorId) throw new Error("Elige el proveedor.");
            if (!(precio > 0)) throw new Error("Escribe el precio.");
            if (venta === "bolsa" && !(porBolsa > 0)) throw new Error("Escribe cuántas piezas trae la bolsa.");
            if (cantidad === "" && !sueltas) throw new Error("Escribe cuántos hay.");
            const limites = minimos.leer();

            // Se da de alta en cero: la cantidad entra al aplicar el inventario, como todo lo demas.
            const cuerpo = {
                nombre: nom, codigo, proveedorId, proveedor: proveedores.find(p => p.id === proveedorId)?.nombre || "",
                precio, precioPublico: publico || precio, stock: 0, unidadVenta: venta,
                ...(cat ? {
                    marca: cat.marca || "", catalogoMaestroId: cat.catalogoMaestroId || undefined,
                    codigosRelacionados: [cat.codigoFabricante, cat.ean].filter(c => c && codigoNorm(c) !== codigoNorm(codigo))
                } : {}),
                ...(deLista ? { marca: deLista.marca, codigosRelacionados: [deLista.codigo].filter(c => c && !/\s/.test(c) && codigoNorm(c) !== codigoNorm(codigo)) } : {}),
                precioMayoreo: Number(q("#igMayoreo").value) || undefined,
                precioDistribuidor: Number(q("#igDistribuidor").value) || undefined,
                ...(venta === "bolsa" ? { permiteVentaPieza: true, piezasPorBolsa: porBolsa, factorConversion: porBolsa, unidadSuelta: "pieza", precioPieza: Number(q("#igPrecioPieza").value) || undefined, precioPiezaPublico: Number(q("#igPrecioPieza").value) || undefined } : {})
            };
            const d = await mandar("/agregar-producto", "POST", cuerpo);
            const producto = { ...d.producto, marca: cuerpo.marca || "", catalogo_maestro_id: cuerpo.catalogoMaestroId, id: d.productoId, precio, precio_publico: publico || precio, precio_mayoreo: cuerpo.precioMayoreo, unidad_venta: venta, permite_venta_pieza: venta === "bolsa", proveedor_id: proveedorId, codigos_relacionados: (cuerpo.codigosRelacionados || []).map(c => ({ codigo: c })) };
            productos.push(producto); indexar(); recordar(proveedorId);
            await minimos.guardar(producto.id, limites);

            await mandar(`/inventario-guiado/espacios/${espacio.id}/productos/${producto.id}`, "PUT", { cantidad: Number(cantidad) || 0, sueltas, proveedorId });
            lineas = [{ productoId: producto.id, nombre: nom, cantidad: Number(cantidad) || 0, sueltas }, ...lineas];

            let nota = "";
            // El codigo de barras se le queda a la lista de Gafi: la proxima vez se llena solo.
            if (gafi && /^\d{8,14}$/.test(codigo)) { try { await mandar(`/gafi-captura/${gafi.id}/codigo-barras`, "POST", { codigoBarras: codigo }); } catch (x) { /* sin permiso o ya es de otro: el producto se guarda igual */ } }
            if (foto) {
                try {
                    const codigoFoto = producto.codigo || (await mandar(`/productos/${producto.id}/generar-codigo`, "POST"))?.codigo;
                    if (!codigoFoto) throw new Error("sin codigo");
                    await mandar(`/fotos-producto/${encodeURIComponent(codigoFoto)}/principal`, "POST", { imagenBase64: foto });
                } catch (x) { nota = " La foto no se pudo subir."; }
            }
            if (deLista) await alMaestro(producto.id, deEstudio && !nota);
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
            ${cambian.slice(0, 150).map(f => `<div class="ig-fila">${mini(f.productoId)}<span><b>${esc(f.nombre)}</b><small>Nexo tenía ${cuantos(f.antes)}${f.sueltas || f.antesSueltas ? ` · suelto: ${sueltoTexto(f.productoId, f.antesSueltas)} → ${sueltoTexto(f.productoId, f.sueltas)}` : ""}</small></span><em>${cuantos(f.contado)}</em></div>`).join("")}
            <p class="ig-error" hidden></p><button type="button" class="ig-principal" id="igAplicar">Terminar y aplicar</button>`);

        ponerMinis(capa);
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
        llamar("/negocio-actual/ajustes").then(async d => {
            const p = d?.ajustes?.precios || {};
            if (p.gafi) { reglas = { ...reglas, ...p.gafi }; return; }
            const m = Number((await llamar("/reglas-precios/Gafi"))?.regla?.margen_general);
            if (m > 0) reglas.margen = m;
        }).catch(() => {});
        llamar("/gafi-captura/resumen").then(d => { hayGafi = Number(d?.total) > 0; }).catch(() => { hayGafi = false; });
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
.ig .ig-fotos{display:flex;gap:8px}.ig .ig-fotos label{flex:1;margin:0 0 4px}
.ig .ig-foto{padding:15px 8px;border:2px dashed rgba(31,98,196,.45);border-radius:13px;text-align:center;opacity:1;cursor:pointer}
.ig details{margin-top:14px}.ig summary{font-weight:700;cursor:pointer}
.ig .ig-imagen{display:grid;place-items:center;height:170px;margin:4px 0 12px;padding:10px;box-sizing:border-box;border:1px solid var(--line,#e3e6ec);border-radius:14px;background:#fff}
.ig .ig-imagen img{max-width:100%;max-height:148px;object-fit:contain}
.ig select{box-sizing:border-box;width:100%;margin:0 0 8px;padding:13px;border:1px solid var(--line,#cbd5e1);border-radius:12px;background:var(--surface,#fff);color:inherit;font-size:16px}
.ig .ig-opcion{display:block;width:100%;box-sizing:border-box;margin-top:12px;padding:14px;border:2px solid var(--line,#d6dae2);border-radius:15px;background:var(--surface,#fff);color:inherit;text-align:left;box-shadow:none}
.ig .ig-opcion .ig-imagen{height:140px}.ig .ig-opcion .ig-imagen img{max-height:118px}.ig .ig-opcion b{display:block;font-size:16px}.ig .ig-opcion small{display:block;margin-top:4px;opacity:.65}
.ig .ig-mini{flex:none;display:grid;place-items:center;width:46px;height:46px;overflow:hidden;border:1px solid var(--line,#e3e6ec);border-radius:10px;background:#fff;font-size:20px}
.ig .ig-fila .ig-mini{flex:none}.ig .ig-mini img{max-width:100%;max-height:100%;object-fit:contain}
.ig .ig-ver{position:fixed;inset:0;z-index:10;display:grid;place-items:center;padding:18px;background:rgba(8,10,16,.6)}
.ig .ig-ver-caja{box-sizing:border-box;width:100%;max-width:420px;max-height:92vh;overflow-y:auto;padding:16px;border-radius:18px;background:var(--surface,#fff);color:var(--text,#111827)}
.ig .ig-ver-foto{display:grid;place-items:center;height:250px;border-radius:13px;background:#fff;font-size:48px}.ig .ig-ver-foto img{max-width:100%;max-height:240px;object-fit:contain}
.ig .ig-ver-caja div:not(.ig-ver-foto){display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line,#e3e6ec)}
.ig .ig-ver-caja div span{opacity:.65}.ig .ig-ver-caja div b{text-align:right}
.ig .ig-opcion .ig-ojo{color:#dc2626;opacity:1;font-weight:700}
.ig .ig-aviso{padding:11px 13px;border-radius:12px;background:rgba(217,119,6,.14);font-weight:700}
.ig .ig-ok{padding:11px 13px;border-radius:12px;background:rgba(4,120,87,.13);color:#047857;font-weight:700}
.ig .ig-error{color:#dc2626;font-weight:700}.ig .ig-gris{opacity:.65}`;
    document.head.appendChild(estilo);
})();
