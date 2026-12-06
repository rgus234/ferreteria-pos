// Etiquetas de bascula: la bascula imprime un codigo de barras de 13 digitos que empieza con 2:
//   2 + codigo del producto (6 digitos) + PESO o IMPORTE (5 digitos) + digito de control.
// Hay basculas que guardan el peso (centesimas de kilo, p. ej. la Torrey: 00123 = 1.23 kg) y otras el importe (centavos: 19805 = $198.05).
// No se adivina el producto: la primera vez que se escanea un codigo se pregunta cual es y cual de los dos formatos coincide con lo impreso
// (queda guardado en el negocio, /bascula/etiquetas). Lo usan el Mostrador de la computadora y el del celular.
(function (raiz) {
    "use strict";

    const plano = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const kilos = n => `${Number(Number(n).toFixed(3))} kg`;

    function controlEan13(doce) {
        let suma = 0;
        for (let i = 0; i < 12; i++) suma += Number(doce[i]) * (i % 2 ? 3 : 1);
        return (10 - (suma % 10)) % 10;
    }

    // Devuelve { codigo, clave, valor } si el texto es una etiqueta de bascula valida; si no, null.
    function leer(texto) {
        const t = String(texto || "").trim();
        if (!/^2\d{12}$/.test(t)) return null;
        if (controlEan13(t.slice(0, 12)) !== Number(t[12])) return null;
        return { codigo: t, clave: t.slice(1, 7), valor: Number(t.slice(7, 12)) };
    }

    // kg e importe de la etiqueta. peso: el importe sale del precio por kilo; importe: el kilaje sale del precio por kilo (si hay).
    function calcular(formato, valor, precioKg) {
        const precio = Number(precioKg) || 0;
        if (formato === "peso") {
            const kg = valor / 100;
            return { kg, importe: Math.round(kg * precio * 100) / 100 };
        }
        const importe = valor / 100;
        return { kg: precio > 0 ? Math.round((importe / precio) * 1000) / 1000 : null, importe };
    }

    // ---- Lo aprendido (por negocio) ----
    let mapa = new Map(); // "peso:100101" -> { id, productoId }

    async function cargar(pedir) {
        try {
            const r = await pedir("/bascula/etiquetas");
            if (!r || !Array.isArray(r.etiquetas)) return;
            mapa = new Map(r.etiquetas.map(e => [`${e.formato}:${e.clave}`, { id: e.id, productoId: Number(e.producto_id) }]));
        } catch (error) { /* se queda con lo que ya tenia */ }
    }

    // { formato, productoId } si ya se conoce ese codigo.
    function buscar(lec) {
        for (const formato of ["peso", "importe"]) {
            const e = mapa.get(`${formato}:${lec.clave}`);
            if (e) return { formato, productoId: e.productoId };
        }
        return null;
    }

    async function guardar(pedir, formato, clave, productoId) {
        const r = await pedir("/bascula/etiquetas", { method: "POST", body: JSON.stringify({ formato, clave, productoId }) });
        if (!r || r.ok === false) throw new Error((r && r.error) || "No se pudo guardar la etiqueta.");
        mapa.set(`${formato}:${clave}`, { id: r.etiqueta && r.etiqueta.id, productoId });
    }

    // ---- Pregunta de la primera vez ----
    function estilos() {
        if (document.getElementById("ebEstilos")) return;
        const s = document.createElement("style");
        s.id = "ebEstilos";
        s.textContent = `.eb-fondo{position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.62);display:flex;align-items:center;justify-content:center;padding:16px}
.eb-caja{width:min(460px,100%);max-height:92vh;overflow:auto;background:#fff;color:#0f172a;border-radius:18px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:inherit}
.eb-caja h3{margin:0 0 6px;font-size:20px;color:#0f172a}
.eb-caja p{margin:0 0 12px;color:#475569;font-size:15px;line-height:1.4}
.eb-caja input{width:100%;box-sizing:border-box;padding:12px 14px;border:2px solid #cbd5e1;border-radius:12px;font:inherit;font-size:16px;color:#0f172a;background:#fff}
.eb-lista{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.eb-lista button,.eb-formatos button{display:flex;justify-content:space-between;align-items:center;gap:10px;text-align:left;padding:12px 14px;border:2px solid #cbd5e1;border-radius:12px;background:#fff;color:#0f172a;font:inherit;font-size:16px;font-weight:600;cursor:pointer}
.eb-lista button small{color:#475569;font-weight:700}
.eb-formatos{display:flex;flex-direction:column;gap:10px;margin-top:6px}
.eb-formatos button{flex-direction:column;align-items:flex-start}
.eb-formatos button b{font-size:19px}
.eb-formatos button span{font-size:14px;color:#475569;font-weight:500}
.eb-lista button:hover,.eb-formatos button:hover{border-color:#1d4ed8;background:#eff6ff}
.eb-cancelar{margin-top:14px;width:100%;padding:12px;border:0;border-radius:12px;background:#e2e8f0;color:#0f172a;font:inherit;font-size:15px;font-weight:700;cursor:pointer}
.eb-error{color:#b91c1c;font-weight:600;margin-top:8px}`;
        document.head.appendChild(s);
    }

    // Pregunta que producto es y que formato coincide con lo impreso. Devuelve { formato, producto } o null si se cancela.
    function preguntar({ lec, productos, precioDe, pedir }) {
        estilos();

        return new Promise(resolver => {
            const fondo = document.createElement("div");
            fondo.className = "eb-fondo";
            const caja = document.createElement("div");
            caja.className = "eb-caja";
            fondo.appendChild(caja);
            document.body.appendChild(fondo);
            const cerrar = valor => { fondo.remove(); resolver(valor); };
            let escogido = null;

            const buscarProductos = texto => {
                const tokens = plano(texto).split(/\s+/).filter(Boolean);
                if (!tokens.length) return [];
                return productos.filter(p => { const base = plano(`${p.nombre} ${p.marca || ""}`); return tokens.every(t => base.includes(t)); }).slice(0, 6);
            };

            const pantallaProducto = () => {
                caja.innerHTML = `<h3>Etiqueta de báscula nueva</h3>
                    <p>Todavía no conozco el código <b>${esc(lec.clave)}</b>. ¿Qué producto es? Solo te lo pregunto esta vez.</p>
                    <input type="text" autocomplete="off" placeholder="Escribe el nombre (ej. queso san lorenzo)" aria-label="Producto">
                    <div class="eb-lista"></div>
                    <button type="button" class="eb-cancelar">Cancelar</button>`;
                const campo = caja.querySelector("input");
                const lista = caja.querySelector(".eb-lista");
                campo.addEventListener("input", () => {
                    const r = buscarProductos(campo.value);
                    lista.innerHTML = r.map(p => `<button type="button" data-id="${esc(p.id)}"><span>${esc(p.nombre)}</span><small>${dinero(precioDe(p))}</small></button>`).join("");
                });
                lista.addEventListener("click", e => {
                    const b = e.target.closest("button[data-id]");
                    if (!b) return;
                    escogido = productos.find(p => String(p.id) === b.dataset.id);
                    if (escogido) pantallaFormato();
                });
                caja.querySelector(".eb-cancelar").addEventListener("click", () => cerrar(null));
                campo.focus();
            };

            const pantallaFormato = () => {
                const precio = precioDe(escogido);
                const opciones = [];
                if (precio > 0) {
                    const c = calcular("peso", lec.valor, precio);
                    opciones.push(["peso", `Pesa ${kilos(c.kg)}`, `${kilos(c.kg)} × ${dinero(precio)} el kilo = ${dinero(c.importe)}`]);
                }
                const ci = calcular("importe", lec.valor, precio);
                opciones.push(["importe", `Cuesta ${dinero(ci.importe)}`, "La etiqueta trae directamente el importe"]);

                caja.innerHTML = `<h3>${esc(escogido.nombre)}</h3>
                    <p>Mira el <b>TOTAL</b> que dice la etiqueta y toca el que coincide:</p>
                    <div class="eb-formatos">${opciones.map(([f, t, d]) => `<button type="button" data-f="${f}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("")}</div>
                    <div class="eb-error" hidden></div>
                    <button type="button" class="eb-cancelar">Atrás</button>`;
                caja.querySelector(".eb-cancelar").addEventListener("click", pantallaProducto);
                caja.querySelector(".eb-formatos").addEventListener("click", async e => {
                    const b = e.target.closest("button[data-f]");
                    if (!b) return;
                    try {
                        await guardar(pedir, b.dataset.f, lec.clave, Number(escogido.id));
                        cerrar({ formato: b.dataset.f, producto: escogido });
                    } catch (error) {
                        const m = caja.querySelector(".eb-error");
                        m.textContent = error.message;
                        m.hidden = false;
                    }
                });
            };

            pantallaProducto();
        });
    }

    const api = { leer, calcular, cargar, buscar, preguntar, controlEan13 };
    raiz.etiquetaBascula = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
