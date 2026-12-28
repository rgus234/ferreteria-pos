/* Surtido por familias (ferreteria): tabla de pieza x medida con lo que hay y lo que falta.
   "Armar pedido" abre Crear pedido (computadora o celular) con las piezas y cantidades ya puestas.
   Servidor: surtido-server.js. */
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const numero = n => Number(n || 0).toLocaleString("es-MX", { maximumFractionDigits: 3 });
    const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let tabla = null;
    let pedir = new Map(); // "pieza|medida" -> cantidad

    const enCelular = () => typeof window.abrirRecibirMarcaDueno === "function";

    async function leer(ruta) {
        if (typeof fetchAutenticado === "function") return fetchAutenticado(ruta);
        const r = await fetch(ruta);
        const datos = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(datos.error || "No se pudo abrir.");
        return datos;
    }

    function capa() {
        let c = document.getElementById("surCapa");
        if (!c) {
            c = document.createElement("div");
            c.id = "surCapa";
            c.className = "sur-capa";
            c.addEventListener("click", alTocar);
            document.body.appendChild(c);
        }
        return c;
    }

    const casillaDe = llave => {
        const [pieza, medida] = llave.split("|");
        const fila = tabla.filas.find(f => f.clave === pieza);
        return { fila, casilla: fila.casillas.find(c => c.medida === medida), medida: tabla.medidas.find(m => m.clave === medida) };
    };

    function marco(cuerpo, pie = "") {
        return `<div class="sur-barra"><button type="button" class="sur-atras" data-sur="cerrar">‹ Atrás</button></div>
            <div class="sur-rollo"><div class="sur-hoja">
                <header class="sur-titulo"><h2>Surtido <span>${esc(tabla?.titulo || "PPR")}</span></h2>
                <p>${tabla ? (tabla.filas.some(f => f.casillas.some(c => c.fuente === "ventas"))
                    ? "El mínimo de cada pieza sale de lo que vendes. Donde todavía no hay ventas suficientes, es un mínimo inicial."
                    : "Todavía no hay ventas suficientes de estas piezas: por ahora son mínimos iniciales. Se ajustan solos conforme vendas.") : ""}</p></header>
                ${cuerpo}
            </div></div>${pie}<div id="surDetalle"></div>`;
    }

    function celda(fila, c) {
        const llave = `${fila.clave}|${c.medida}`;
        if (c.estado === "sin-alta") return `<td><span class="sur-casilla sur-sin"><b>–</b><small>no la tienes</small></span></td>`;
        const n = pedir.get(llave) || 0;
        return `<td><button type="button" class="sur-casilla sur-${c.estado}" data-sur="ver" data-llave="${llave}">
            <b>${numero(c.stock)}</b><small>mín. ${numero(c.minimo)}</small>${n ? `<em>pedir ${numero(n)}</em>` : ""}</button></td>`;
    }

    function pintar() {
        const c = capa();
        const antes = c.querySelector(".sur-rollo")?.scrollTop || 0;

        if (!tabla.filas.some(f => f.casillas.some(x => x.estado !== "sin-alta"))) {
            c.innerHTML = marco(`<p class="sur-vacio">No encontré productos de ${esc(tabla.titulo)} en tu catálogo.</p>`);
            return;
        }

        const filas = lista => lista.map(f => `<tr><th scope="row">${esc(f.titulo)}</th>${f.casillas.map(x => celda(f, x)).join("")}</tr>`).join("");
        const comunes = tabla.filas.filter(f => !f.rara);
        const raras = tabla.filas.filter(f => f.rara);
        const dobles = tabla.filas.flatMap(f => f.casillas.filter(x => x.productos.length > 1).map(x => ({ f, x })));
        const columnas = tabla.medidas.length + 1;

        let total = 0, piezas = 0;
        pedir.forEach((n, llave) => { total += n * (casillaDe(llave).casilla.costo || 0); piezas += n; });

        c.innerHTML = marco(`
            <div class="sur-leyenda"><span class="sur-bien">Bien</span><span class="sur-poco">Poco</span><span class="sur-agotado">Agotado</span><span class="sur-sin">No la tienes</span></div>
            <div class="sur-tarjeta sur-tabla-caja"><table class="sur-tabla">
                <thead><tr><th></th>${tabla.medidas.map(m => `<th scope="col">${esc(m.titulo)}<small>${m.mm} mm</small></th>`).join("")}</tr></thead>
                <tbody>${filas(comunes)}${raras.length ? `<tr class="sur-separa"><th colspan="${columnas}">Raras, pero conviene tener</th></tr>${filas(raras)}` : ""}</tbody>
            </table></div>
            ${dobles.length ? `<div class="sur-tarjeta sur-revisar"><h3>Por revisar: dadas de alta más de una vez</h3><ul>${dobles.map(({ f, x }) =>
                `<li><span>${esc(f.titulo)} ${esc(tabla.medidas.find(m => m.clave === x.medida).titulo)}</span><b>${x.productos.map(p => dinero(p.precio)).join(" y ")}</b></li>`).join("")}</ul></div>` : ""}`,
        `<footer class="sur-pie"><div><b>${pedir.size ? `${pedir.size} producto${pedir.size === 1 ? "" : "s"} por pedir · ${numero(piezas)} pieza${piezas === 1 ? "" : "s"}` : "No hay nada por pedir"}</b>
                <small>${total > 0 ? `aprox. ${dinero(total)}` : "Toca una casilla para cambiar la cantidad"}</small></div>
            <button type="button" class="sur-principal" data-sur="armar" ${pedir.size ? "" : "disabled"}>Armar pedido</button></footer>`);
        c.querySelector(".sur-rollo").scrollTop = antes;
    }

    function detalle(llave) {
        const { fila, casilla, medida } = casillaDe(llave);
        const porque = casilla.fuente === "ventas" ? `Vendes unas ${numero(casilla.porMes)} al mes.`
            : casilla.fuente === "tuyo" ? "Es el mínimo que tú le pusiste al producto."
            : "Mínimo inicial: todavía no hay ventas suficientes.";
        document.getElementById("surDetalle").innerHTML = `<div class="sur-velo" data-sur="cerrar-detalle"></div>
            <div class="sur-detalle" role="dialog" aria-label="${esc(fila.titulo)}">
                <h3>${esc(fila.titulo)} ${esc(medida.titulo)}</h3>
                <p>Hay <b>${numero(casilla.stock)}</b>. Está bien desde <b>${numero(casilla.minimo)}</b>. ${esc(porque)}</p>
                <ul>${casilla.productos.map(p => `<li><span>${esc(p.nombre)}</span><b>${numero(p.stock)} · ${dinero(p.precio)}</b></li>`).join("")}</ul>
                <label>Cuántas pedir<input id="surCantidad" type="number" inputmode="numeric" min="0" step="1" value="${pedir.get(llave) || 0}"></label>
                <div class="sur-botones"><button type="button" class="sur-secundario" data-sur="cerrar-detalle">Cerrar</button>
                <button type="button" class="sur-principal" data-sur="poner" data-llave="${llave}">Guardar</button></div>
            </div>`;
    }

    function armar() {
        const items = [...pedir].map(([llave, cantidad]) => ({ id: casillaDe(llave).casilla.pedirId, cantidad }));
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
        if (accion === "cerrar") cerrar();
        else if (accion === "ver") detalle(boton.dataset.llave);
        else if (accion === "cerrar-detalle") document.getElementById("surDetalle").innerHTML = "";
        else if (accion === "poner") {
            const n = Math.max(0, Math.round(Number(document.getElementById("surCantidad").value) || 0));
            if (n) pedir.set(boton.dataset.llave, n); else pedir.delete(boton.dataset.llave);
            pintar();
        } else if (accion === "armar") armar();
    }

    function cerrar() {
        document.getElementById("surCapa")?.classList.remove("abierta");
        document.body.classList.remove("sur-abierta");
    }

    window.abrirSurtido = async function () {
        const c = capa();
        tabla = null;
        c.innerHTML = marco(`<p class="sur-vacio">Cargando…</p>`);
        c.classList.add("abierta");
        document.body.classList.add("sur-abierta");

        try {
            tabla = await leer("/surtido?familia=ppr");
        } catch (error) {
            c.innerHTML = marco(`<p class="sur-vacio">${esc(error.message || "No se pudo abrir el surtido.")}</p>`);
            return;
        }

        pedir = new Map();
        tabla.filas.forEach(f => f.casillas.forEach(x => { if (x.sugerido > 0) pedir.set(`${f.clave}|${x.medida}`, x.sugerido); }));
        pintar();
    };

    // El boton solo es de ferreteria: en abarrotes se esconde.
    window.addEventListener("load", () => setTimeout(() => {
        if (typeof perfilEsSimple === "function" && perfilEsSimple()) document.querySelectorAll(".sur-entrada").forEach(b => { b.hidden = true; });
    }, 1500));
})();
