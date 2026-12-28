/* "Que pedir" (ferreteria): escoges familia, despues material o tipo, revisas y armas el pedido.
   "Armar pedido" abre Crear pedido (computadora o celular) con los productos y cantidades ya puestos.
   Servidor: surtido-server.js. */
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const numero = n => Number(n || 0).toLocaleString("es-MX", { maximumFractionDigits: 3 });
    const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plural = (n, uno, varios) => `${numero(n)} ${n === 1 ? uno : varios}`;

    const FAMILIAS = [["conexiones", "Conexiones"], ["tuberia", "Tubería"], ["pijas", "Pijas y tornillos"]];

    let datos = null;
    let pila = [];                 // pantallas: { v: "inicio" | "familia" | "otras" | "proveedores" | "lista" | "tabla", ... }
    const GRUPOS_CON_COLUMNAS = ["conexiones", "tuberia", "pijas"];
    const RARAS_PPR = ["Curva de sobrepaso", "Codo con orejas", "Tee con rosca"];
    let elegidas = new Set();      // "f|familia|sub" o "p|proveedor"
    let cantidades = new Map();    // llave -> cantidad por pedir
    let quitadas = new Set();      // llaves desmarcadas

    const enCelular = () => typeof window.abrirRecibirMarcaDueno === "function";

    // Ferreteria (sola o con abarrotes). En el celular lo dice duenoGiro; en la computadora, el perfil.
    function esFerreteria() {
        if (window.duenoGiro) return Boolean(window.duenoGiro.listo) && !window.duenoGiro.abarrotesSolo;
        return !(typeof perfilEsSimple === "function" && perfilEsSimple());
    }

    async function leer(ruta) {
        if (typeof fetchAutenticado === "function") return fetchAutenticado(ruta);
        const r = await fetch(ruta);
        const cuerpo = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(cuerpo.error || "No se pudo abrir.");
        return cuerpo;
    }

    function capa() {
        let c = document.getElementById("surCapa");
        if (!c) {
            c = document.createElement("div");
            c.id = "surCapa";
            c.className = "sur-capa";
            c.addEventListener("click", alTocar);
            c.addEventListener("change", alCambiar);
            document.body.appendChild(c);
        }
        return c;
    }

    // ---------- que lineas entran en cada seleccion ----------

    const clavesDe = l => [`f|${l.familia}|${l.sub}`, `p|${l.proveedor}`];
    const elegida = l => clavesDe(l).some(k => elegidas.has(k));
    const porPedir = lista => lista.filter(l => (cantidades.get(l.llave) || 0) > 0 && !quitadas.has(l.llave));
    const deFamilia = familia => datos.lineas.filter(l => l.familia === familia);

    function subsDe(lineas, campo) {
        const mapa = new Map();
        lineas.forEach(l => mapa.set(l[campo], (mapa.get(l[campo]) || []).concat(l)));
        // Las "Otras" al final; lo demas por cantidad de productos.
        return [...mapa].sort((a, b) => Number(/^(otr|sin )/i.test(a[0])) - Number(/^(otr|sin )/i.test(b[0])) || b[1].length - a[1].length);
    }

    const resumen = lineas => {
        const cero = lineas.filter(l => l.stock <= 0).length;
        const pide = porPedir(lineas).length;
        return `${plural(lineas.length, "producto", "productos")}${cero ? ` · ${numero(cero)} en cero` : ""}${pide ? ` · ${numero(pide)} por pedir` : " · nada por pedir"}`;
    };

    // ---------- piezas de pantalla ----------

    function marco(titulo, subtitulo, cuerpo, pie = "") {
        return `<div class="sur-barra"><button type="button" class="sur-atras" data-sur="atras">‹ Atrás</button></div>
            <div class="sur-rollo"><div class="sur-hoja">
                <header class="sur-titulo"><h2>${esc(titulo)}</h2>${subtitulo ? `<p>${esc(subtitulo)}</p>` : ""}</header>
                ${cuerpo}
            </div></div>${pie}<div id="surDetalle"></div>`;
    }

    function fila({ titulo, texto, accion, valor = "", marcada = null, clave = "", destacada = false }) {
        const check = marcada === null ? "" : `<button type="button" class="sur-check${marcada ? " si" : ""}" data-sur="marcar" data-valor="${esc(clave)}" aria-pressed="${marcada}" aria-label="Elegir ${esc(titulo)}">${marcada ? "✓" : ""}</button>`;
        return `<div class="sur-fila${destacada || marcada ? " on" : ""}">${check}<button type="button" class="sur-ir" data-sur="${accion}" data-valor="${esc(valor)}">
            <span><b>${esc(titulo)}</b><small>${esc(texto)}</small></span><em>›</em></button></div>`;
    }

    function pieSeleccion() {
        if (!elegidas.size) return "";
        const n = porPedir(datos.lineas.filter(elegida)).length;
        return `<footer class="sur-pie"><div><b>${plural(n, "producto", "productos")} por pedir</b><small>Puedes juntar varias familias</small></div>
            <button type="button" class="sur-principal" data-sur="ver-elegidas" ${n ? "" : "disabled"}>Revisar</button></footer>`;
    }

    // ---------- pantallas ----------

    function inicio() {
        const familias = FAMILIAS.map(([id, nombre]) => {
            const lineas = deFamilia(id);
            if (!lineas.length) return "";
            const claves = [...new Set(lineas.map(l => `f|${id}|${l.sub}`))];
            return fila({ titulo: nombre, texto: resumen(lineas), accion: "familia", valor: id, marcada: claves.every(k => elegidas.has(k)), clave: `familia:${id}` });
        }).join("");
        const otras = deFamilia("otras");

        return marco("Qué pedir", "Escoge todo, o ve por familia.",
            fila({ titulo: "Todo lo que falta", texto: `De toda la tienda · ${plural(porPedir(datos.lineas).length, "producto", "productos")}`, accion: "todo", destacada: true })
            + familias
            + (otras.length ? fila({ titulo: "Otras familias", texto: "Electricidad, pintura, herramienta…", accion: "otras" }) : "")
            + fila({ titulo: "Por proveedor", texto: "Lo que le toca a cada uno", accion: "proveedores" }),
            pieSeleccion());
    }

    function familia(id) {
        const nombre = FAMILIAS.find(f => f[0] === id)?.[1] || "Familia";
        const filas = subsDe(deFamilia(id), "sub").map(([sub, lineas]) =>
            fila({ titulo: sub, texto: resumen(lineas), accion: "sub", valor: `f|${id}|${sub}`, marcada: elegidas.has(`f|${id}|${sub}`), clave: `f|${id}|${sub}` })).join("");
        return marco(nombre, "Marca los que quieras juntar, o toca uno para verlo.",
            fila({ titulo: "Ver como tabla", texto: `Toda la familia ${nombre}`, accion: "tabla", valor: `familia:${id}`, destacada: true }) + filas, pieSeleccion());
    }

    function grupos(titulo, prefijo, lineas, campo) {
        const filas = subsDe(lineas, campo).map(([sub, l]) => {
            const clave = prefijo === "p" ? `p|${sub}` : `f|otras|${sub}`;
            return fila({ titulo: sub, texto: resumen(l), accion: "sub", valor: clave, marcada: elegidas.has(clave), clave });
        }).join("");
        return marco(titulo, "Marca los que quieras juntar, o toca uno para verlo.", filas, pieSeleccion());
    }

    const pieLista = lineas => {
        const pide = porPedir(lineas);
        const piezas = pide.reduce((s, l) => s + cantidades.get(l.llave), 0);
        const total = pide.reduce((s, l) => s + cantidades.get(l.llave) * l.costo, 0);
        const sinCosto = pide.filter(l => !(l.costo > 0)).length;
        return `<footer class="sur-pie"><div><b id="surCuantos">${plural(pide.length, "producto", "productos")} · ${plural(piezas, "pieza", "piezas")}</b>
            <small id="surTotal">${total > 0 ? `aprox. ${dinero(total)}${sinCosto ? ` (faltan ${numero(sinCosto)} sin costo)` : ""}` : pide.length ? "Sin costo guardado" : "Nada por pedir"}</small></div>
            <button type="button" class="sur-principal" data-sur="armar" ${pide.length ? "" : "disabled"}>Armar pedido</button></footer>`;
    };

    const lineasDeLista = pantalla => (pantalla.todo ? datos.lineas : datos.lineas.filter(pantalla.clave ? l => clavesDe(l).includes(pantalla.clave) : elegida))
        .filter(l => (cantidades.get(l.llave) || 0) > 0 || l.sugerido > 0);

    function lista(pantalla) {
        const lineas = lineasDeLista(pantalla);
        const titulo = pantalla.todo ? "Todo lo que falta" : pantalla.clave ? pantalla.clave.split("|").pop() : "Lo que elegiste";
        const tabla = fila({ titulo: "Ver como tabla", texto: "Con lo que hay de cada medida", accion: "tabla", destacada: true });
        const conVentas = lineas.some(l => l.fuente === "ventas");

        const cuerpo = subsDe(lineas, "sub").map(([sub, l]) => `<h3 class="sur-grupo">${esc(sub)} <small>${numero(l.length)}</small></h3><div class="sur-tarjeta sur-lista">${l.map(x => {
            const n = cantidades.get(x.llave) || 0;
            const quitada = quitadas.has(x.llave);
            return `<div class="sur-item${quitada ? " fuera" : ""}">
                <button type="button" class="sur-check${quitada || !n ? "" : " si"}" data-sur="quitar" data-valor="${esc(x.llave)}" aria-pressed="${!quitada && n > 0}" aria-label="Incluir ${esc(x.nombre)}">${quitada || !n ? "" : "✓"}</button>
                <span><b>${esc(x.nombre)}</b><small>Hay ${numero(x.stock)} · mín. ${numero(x.minimo)}${x.fuente === "ventas" ? ` · vendes ${numero(x.porMes)} al mes` : ""}</small></span>
                <input type="number" inputmode="numeric" min="0" step="1" value="${n}" data-llave="${esc(x.llave)}" aria-label="Cuántas pedir de ${esc(x.nombre)}"></div>`;
        }).join("")}</div>`).join("");

        return marco(titulo,
            lineas.length ? (conVentas ? "Las cantidades salen de lo que vendes; donde no hay ventas suficientes, de un mínimo inicial." : "Todavía no hay ventas suficientes: son mínimos iniciales. Revisa las cantidades.") : "",
            tabla + (cuerpo || `<p class="sur-vacio">No falta nada aquí.</p>`), pieLista(lineas));
    }

    // ---------- tabla: piezas en renglones, medidas en columnas ----------

    // Las lineas que muestra la tabla: las de la pantalla de la que se vino (tambien lo que esta bien).
    function lineasDeTabla(p) {
        if (p.familia) return deFamilia(p.familia);
        if (p.todo) return datos.lineas;
        return datos.lineas.filter(p.clave ? l => clavesDe(l).includes(p.clave) : elegida);
    }

    const pedirDe = l => (quitadas.has(l.llave) ? 0 : cantidades.get(l.llave) || 0);

    function casilla(lineas, etiqueta) {
        const stock = lineas.reduce((s, l) => s + l.stock, 0);
        const pide = lineas.reduce((s, l) => s + pedirDe(l), 0);
        const estado = lineas.every(l => l.fuente === "no") ? "no" : stock <= 0 ? "agotado" : lineas.some(l => l.stock < l.minimo) ? "poco" : "bien";
        const minimo = lineas.reduce((s, l) => s + l.minimo, 0);
        return `<button type="button" class="sur-casilla sur-${estado}" data-sur="ver" data-valor="${esc(lineas.map(l => l.llave).join(" "))}">
            ${etiqueta ? `<i>${esc(etiqueta)}</i>` : ""}<b>${numero(stock)}</b><small>${estado === "no" ? "no se pide" : `mín. ${numero(minimo)}`}</small>${pide ? `<em>pedir ${numero(pide)}</em>` : ""}</button>`;
    }

    // Una seccion (un material, un tipo de pija, una categoria).
    function seccion(familia, sub, lineas) {
        const filas = new Map();
        const columnas = new Map();
        lineas.forEach(l => {
            if (!filas.has(l.fila)) filas.set(l.fila, new Map());
            const f = filas.get(l.fila);
            f.set(l.col, (f.get(l.col) || []).concat(l));
            columnas.set(l.col, l.orden);
        });

        const esPPR = familia === "conexiones" && sub === "PPR";
        if (esPPR) {
            [['½"', 0.5], ['¾"', 0.75], ['1"', 1]].forEach(([c, o]) => { if (!columnas.has(c)) columnas.set(c, o); });
            RARAS_PPR.forEach(r => { if (!filas.has(r)) filas.set(r, new Map()); });
        }

        const orden = [...columnas].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(c => c[0]);
        const nombres = [...filas.keys()].sort((a, b) => Number(RARAS_PPR.includes(a)) - Number(RARAS_PPR.includes(b)) || a.localeCompare(b, "es", { numeric: true }));
        const titulo = `<h3 class="sur-grupo">${esc(sub)} <small>${numero(lineas.length)}</small></h3>`;

        if (GRUPOS_CON_COLUMNAS.includes(familia) && orden.length <= 14) {
            return `${titulo}<div class="sur-tarjeta sur-tabla-caja"><table class="sur-tabla">
                <thead><tr><th></th>${orden.map(c => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead>
                <tbody>${nombres.map(n => `<tr><th scope="row">${esc(n)}</th>${orden.map(c => {
                    const l = filas.get(n).get(c);
                    return `<td>${l ? casilla(l) : `<span class="sur-casilla sur-sin"><b>–</b><small>no la tienes</small></span>`}</td>`;
                }).join("")}</tr>`).join("")}</tbody></table></div>`;
        }

        // Medidas distintas en cada renglon: cada quien enseña las suyas.
        return `${titulo}<div class="sur-tarjeta sur-renglones">${nombres.map(n => {
            const f = [...filas.get(n)].sort((a, b) => columnas.get(a[0]) - columnas.get(b[0]));
            return `<div class="sur-renglon"><b>${esc(n)}</b><div>${f.map(([col, l]) => casilla(l, col)).join("")}</div></div>`;
        }).join("")}</div>`;
    }

    function vistaTabla(pantalla) {
        const lineas = lineasDeTabla(pantalla);
        const secciones = new Map();
        lineas.forEach(l => {
            const k = `${l.familia}|${l.sub}`;
            secciones.set(k, (secciones.get(k) || []).concat(l));
        });
        const cuerpo = [...secciones].sort((a, b) => Number(/\|(otr|sin )/i.test(a[0])) - Number(/\|(otr|sin )/i.test(b[0])) || b[1].length - a[1].length).map(([k, l]) => seccion(l[0].familia, l[0].sub, l)).join("");
        const dobles = lineas.filter(l => l.registros > 1 && new Set(l.productos.map(p => p.precio)).size > 1);

        return marco("Tabla", "Toca una casilla para ver el producto o cambiar la cantidad.", `
            <div class="sur-leyenda"><span class="sur-bien">Bien</span><span class="sur-poco">Poco</span><span class="sur-agotado">Agotado</span><span class="sur-sin">No la tienes</span></div>
            ${cuerpo || `<p class="sur-vacio">No hay productos aquí.</p>`}
            ${dobles.length ? `<div class="sur-tarjeta sur-revisar"><h3>Por revisar: mismo producto con precios distintos</h3><ul>${dobles.map(l =>
                `<li><span>${esc(l.nombre)}</span><b>${l.productos.map(p => dinero(p.precio)).join(" y ")}</b></li>`).join("")}</ul></div>` : ""}`,
        pieLista(lineas));
    }

    function detalle(llaves) {
        const lineas = llaves.split(" ").map(k => datos.lineas.find(l => l.llave === k)).filter(Boolean);
        const porque = l => l.fuente === "ventas" ? `Vendes unas ${numero(l.porMes)} al mes.`
            : l.fuente === "no" ? "Marcado para no volver a pedir."
            : l.fuente === "tuyo" ? "Es el mínimo que tú le pusiste."
            : "Mínimo inicial: todavía no hay ventas suficientes.";
        document.getElementById("surDetalle").innerHTML = `<div class="sur-velo" data-sur="cerrar-detalle"></div>
            <div class="sur-detalle" role="dialog">
                <h3>${esc(lineas[0].fila)} ${esc(lineas[0].col === "Única" ? "" : lineas[0].col)}</h3>
                ${lineas.map(l => `<div class="sur-producto"><b>${esc(l.nombre)}</b>
                    <p>Hay <b>${numero(l.stock)}</b> · mín. ${numero(l.minimo)}. ${esc(porque(l))}</p>
                    ${l.productos.length > 1 ? `<ul>${l.productos.map(p => `<li><span>${esc(p.nombre)}</span><b>${numero(p.stock)} · ${dinero(p.precio)}</b></li>`).join("")}</ul>` : ""}
                    <label>Cuántas pedir<input type="number" inputmode="numeric" min="0" step="1" data-poner="${esc(l.llave)}" value="${pedirDe(l)}"></label></div>`).join("")}
                <div class="sur-botones"><button type="button" class="sur-secundario" data-sur="cerrar-detalle">Cerrar</button>
                <button type="button" class="sur-principal" data-sur="poner">Guardar</button></div>
            </div>`;
    }

    function pintar(arriba) {
        const c = capa();
        const antes = arriba ? 0 : c.querySelector(".sur-rollo")?.scrollTop || 0;
        const p = pila[pila.length - 1];
        c.innerHTML = p.v === "familia" ? familia(p.id)
            : p.v === "otras" ? grupos("Otras familias", "f", deFamilia("otras"), "sub")
            : p.v === "proveedores" ? grupos("Por proveedor", "p", datos.lineas, "proveedor")
            : p.v === "lista" ? lista(p)
            : p.v === "tabla" ? vistaTabla(p)
            : inicio();
        c.querySelector(".sur-rollo").scrollTop = antes;
    }

    const ir = pantalla => { pila.push(pantalla); pintar(true); };

    // ---------- acciones ----------

    function ponerCantidad(llave, valor) {
        const n = Math.max(0, Math.round(Number(valor) || 0));
        cantidades.set(llave, n);
        quitadas.delete(llave);
    }

    function marcar(clave) {
        if (clave.startsWith("familia:")) {
            const id = clave.slice(8);
            const claves = [...new Set(deFamilia(id).map(l => `f|${id}|${l.sub}`))];
            const todas = claves.every(k => elegidas.has(k));
            claves.forEach(k => (todas ? elegidas.delete(k) : elegidas.add(k)));
        } else if (elegidas.has(clave)) elegidas.delete(clave);
        else elegidas.add(clave);
    }

    function armar() {
        const p = pila[pila.length - 1];
        const lineas = p.v === "tabla" ? lineasDeTabla(p) : lineasDeLista(p);
        const items = porPedir(lineas).map(l => ({ id: l.id, cantidad: cantidades.get(l.llave) }));
        if (!items.length) return;
        cerrar();
        if (enCelular()) {
            window.__drmPrecarga = items;
            window.__drmModo = "pedido";
            window.abrirRecibirMarcaDueno();
        } else if (typeof window.mostrarRecibirMarca === "function") {
            window.__rmPrecarga = items;
            window.__rmModo = "pedido";
            window.mostrarRecibirMarca();
        }
    }

    function alTocar(evento) {
        const boton = evento.target.closest("[data-sur]");
        if (!boton) return;
        const accion = boton.dataset.sur;
        const valor = boton.dataset.valor;

        if (accion === "atras") {
            pila.pop();
            if (!pila.length || !datos) cerrar(); else pintar(true);
        } else if (accion === "familia") ir({ v: "familia", id: valor });
        else if (accion === "otras" || accion === "proveedores") ir({ v: accion });
        else if (accion === "tabla") {
            const actual = pila[pila.length - 1];
            ir(valor.startsWith("familia:") ? { v: "tabla", familia: valor.slice(8) } : { v: "tabla", todo: actual.todo, clave: actual.clave });
        }
        else if (accion === "todo") ir({ v: "lista", todo: true });
        else if (accion === "sub") ir({ v: "lista", clave: valor });
        else if (accion === "ver-elegidas") ir({ v: "lista" });
        else if (accion === "marcar") { marcar(valor); pintar(); }
        else if (accion === "quitar") {
            if (quitadas.has(valor)) quitadas.delete(valor);
            else if (cantidades.get(valor) > 0) quitadas.add(valor);
            pintar();
        } else if (accion === "ver") detalle(valor);
        else if (accion === "cerrar-detalle") document.getElementById("surDetalle").innerHTML = "";
        else if (accion === "poner") { document.querySelectorAll("#surDetalle [data-poner]").forEach(i => ponerCantidad(i.dataset.poner, i.value)); pintar(); }
        else if (accion === "armar") armar();
    }

    // Cambiar una cantidad en la lista actualiza el renglon y el pie sin volver a dibujar todo (no se pierde el toque siguiente).
    function alCambiar(evento) {
        const campo = evento.target.closest("input[data-llave]");
        if (!campo) return;
        ponerCantidad(campo.dataset.llave, campo.value);
        const item = campo.closest(".sur-item");
        const check = item.querySelector(".sur-check");
        const dentro = cantidades.get(campo.dataset.llave) > 0;
        item.classList.remove("fuera");
        check.classList.toggle("si", dentro);
        check.textContent = dentro ? "✓" : "";
        const c = capa();
        const molde = document.createElement("div");
        molde.innerHTML = pieLista(lineasDeLista(pila[pila.length - 1]));
        const pie = c.querySelector(".sur-pie");
        ["#surCuantos", "#surTotal"].forEach(s => { pie.querySelector(s).textContent = molde.querySelector(s).textContent; });
        pie.querySelector(".sur-principal").disabled = molde.querySelector(".sur-principal").disabled;
    }

    function cerrar() {
        document.getElementById("surCapa")?.classList.remove("abierta");
        document.body.classList.remove("sur-abierta");
    }

    window.abrirQuePedir = async function () {
        const c = capa();
        datos = null;
        pila = [{ v: "inicio" }];
        c.innerHTML = marco("Qué pedir", "", `<p class="sur-vacio">Cargando…</p>`);
        c.classList.add("abierta");
        document.body.classList.add("sur-abierta");

        try {
            datos = await leer("/que-pedir");
        } catch (error) {
            c.innerHTML = marco("Qué pedir", "", `<p class="sur-vacio">${esc(error.message || "No se pudo abrir.")}</p>`);
            return;
        }

        elegidas = new Set();
        quitadas = new Set();
        cantidades = new Map(datos.lineas.filter(l => l.sugerido > 0).map(l => [l.llave, l.sugerido]));
        pintar(true);
    };

    // El "Sugerir pedido" de Se esta acabando: en ferreteria abre Que pedir; en abarrotes sigue como estaba.
    window.sugerirPedidoUnico = function () {
        if (typeof cerrarModalInventarioBajo === "function") cerrarModalInventarioBajo();
        if (esFerreteria()) window.abrirQuePedir();
        else if (typeof generarSugerenciaPedido === "function") generarSugerenciaPedido();
    };

    window.quePedirEsFerreteria = esFerreteria;

    // Los botones de entrada: solo en ferreteria. En el celular nacen escondidos hasta saber el giro.
    const revisarEntradas = () => document.querySelectorAll(".sur-entrada").forEach(b => { b.hidden = !esFerreteria(); });
    document.addEventListener("nexo-giro-listo", revisarEntradas);
    window.addEventListener("load", () => { revisarEntradas(); setTimeout(revisarEntradas, 1500); });
})();
