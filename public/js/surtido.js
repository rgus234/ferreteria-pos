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
    let elegidas = new Set();      // "f|familia|sub" o "p|proveedor"
    let cantidades = new Map();    // llave -> cantidad por pedir
    let quitadas = new Set();      // llaves desmarcadas
    let conDetalle = null;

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
        return marco(nombre, "Marca los que quieras juntar, o toca uno para verlo.", filas, pieSeleccion());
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

    const hayPPR = lineas => lineas.some(l => l.sub === "PPR" && (l.familia === "conexiones" || l.familia === "tuberia"));

    function lista(pantalla) {
        const lineas = lineasDeLista(pantalla);
        const todas = pantalla.todo ? datos.lineas : datos.lineas.filter(pantalla.clave ? l => clavesDe(l).includes(pantalla.clave) : elegida);
        const titulo = pantalla.todo ? "Todo lo que falta" : pantalla.clave ? pantalla.clave.split("|").pop() : "Lo que elegiste";
        const tabla = hayPPR(todas) ? fila({ titulo: "Ver PPR como tabla", texto: "Pieza por medida", accion: "tabla", destacada: true }) : "";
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

    // PPR como tabla de pieza por medida (mismas cantidades que la lista).
    function vistaTabla() {
        const t = datos.tabla;
        const celda = (f, c) => {
            if (c.estado === "sin-alta") return `<td><span class="sur-casilla sur-sin"><b>–</b><small>no la tienes</small></span></td>`;
            const llave = `ppr:${f.clave}|${c.medida}`;
            const n = quitadas.has(llave) ? 0 : cantidades.get(llave) || 0;
            return `<td><button type="button" class="sur-casilla sur-${c.estado}" data-sur="ver" data-valor="${esc(llave)}">
                <b>${numero(c.stock)}</b><small>${c.estado === "no" ? "no se pide" : `mín. ${numero(c.minimo)}`}</small>${n ? `<em>pedir ${numero(n)}</em>` : ""}</button></td>`;
        };
        const filas = l => l.map(f => `<tr><th scope="row">${esc(f.titulo)}</th>${f.casillas.map(c => celda(f, c)).join("")}</tr>`).join("");
        const comunes = t.filas.filter(f => !f.rara);
        const raras = t.filas.filter(f => f.rara);
        const dobles = t.filas.flatMap(f => f.casillas.filter(x => x.productos.length > 1).map(x => ({ f, x })));
        const titulo = m => t.medidas.find(x => x.clave === m).titulo;

        return marco("PPR", "Toca una casilla para ver el producto o cambiar la cantidad.", `
            <div class="sur-leyenda"><span class="sur-bien">Bien</span><span class="sur-poco">Poco</span><span class="sur-agotado">Agotado</span><span class="sur-sin">No la tienes</span></div>
            <div class="sur-tarjeta sur-tabla-caja"><table class="sur-tabla">
                <thead><tr><th></th>${t.medidas.map(m => `<th scope="col">${esc(m.titulo)}<small>${m.mm} mm</small></th>`).join("")}</tr></thead>
                <tbody>${filas(comunes)}${raras.length ? `<tr class="sur-separa"><th colspan="${t.medidas.length + 1}">Raras, pero conviene tener</th></tr>${filas(raras)}` : ""}</tbody>
            </table></div>
            ${dobles.length ? `<div class="sur-tarjeta sur-revisar"><h3>Por revisar: dadas de alta más de una vez</h3><ul>${dobles.map(({ f, x }) =>
                `<li><span>${esc(f.titulo)} ${esc(titulo(x.medida))}</span><b>${x.productos.map(p => dinero(p.precio)).join(" y ")}</b></li>`).join("")}</ul></div>` : ""}`,
        pieLista(datos.lineas.filter(l => l.llave.startsWith("ppr:"))));
    }

    function detalle(llave) {
        const [pieza, medida] = llave.slice(4).split("|");
        const f = datos.tabla.filas.find(x => x.clave === pieza);
        const c = f.casillas.find(x => x.medida === medida);
        const porque = c.fuente === "ventas" ? `Vendes unas ${numero(c.porMes)} al mes.`
            : c.fuente === "no" ? "Marcado para no volver a pedir."
            : c.fuente === "tuyo" ? "Es el mínimo que tú le pusiste al producto."
            : "Mínimo inicial: todavía no hay ventas suficientes.";
        conDetalle = llave;
        document.getElementById("surDetalle").innerHTML = `<div class="sur-velo" data-sur="cerrar-detalle"></div>
            <div class="sur-detalle" role="dialog" aria-label="${esc(f.titulo)}">
                <h3>${esc(f.titulo)} ${esc(datos.tabla.medidas.find(m => m.clave === medida).titulo)}</h3>
                <p>Hay <b>${numero(c.stock)}</b>. Está bien desde <b>${numero(c.minimo)}</b>. ${esc(porque)}</p>
                <ul>${c.productos.map(p => `<li><span>${esc(p.nombre)}</span><b>${numero(p.stock)} · ${dinero(p.precio)}</b></li>`).join("")}</ul>
                <label>Cuántas pedir<input id="surCantidad" type="number" inputmode="numeric" min="0" step="1" value="${quitadas.has(llave) ? 0 : cantidades.get(llave) || 0}"></label>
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
            : p.v === "tabla" ? vistaTabla()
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
        const lineas = p.v === "tabla" ? datos.lineas.filter(l => l.llave.startsWith("ppr:")) : lineasDeLista(p);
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
        else if (accion === "otras" || accion === "proveedores" || accion === "tabla") ir({ v: accion });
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
        else if (accion === "poner") { ponerCantidad(conDetalle, document.getElementById("surCantidad").value); pintar(); }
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
