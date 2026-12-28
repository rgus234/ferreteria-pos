/* Minimo y maximo al hacer inventario: obligatorios. Si hay ventas, Nexo los trae llenos; si no, salen en blanco.
   Servidor: surtido-server.js. */
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const numero = n => Number(n || 0).toLocaleString("es-MX", { maximumFractionDigits: 1 });
    const llamar = (ruta, opciones = {}) => fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });
    const RAPIDOS = [[1, 2], [3, 6], [6, 12], [12, 24]];
    const guardar = items => llamar("/minimos", { method: "PUT", body: JSON.stringify({ items }) });

    function estilos() {
        if (document.getElementById("mmEstilos")) return;
        const e = document.createElement("style");
        e.id = "mmEstilos";
        e.textContent = `
.mm{margin-top:16px;padding:14px;border:1px solid var(--line,#d6dae2);border-radius:14px;background:var(--surface,#fff)}
.mm .mm-par{display:flex;gap:10px}.mm .mm-par label{flex:1;margin:0}
.mm .mm-par input{width:100%;box-sizing:border-box;margin:4px 0 0;text-align:center;font-size:20px;font-weight:800}
.mm .mm-nota{margin:0 0 10px;font-size:13px;opacity:.7}
.mm .mm-rapidos{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.mm button{width:auto;min-height:0;margin:0;box-shadow:none;padding:9px 12px;border:1px solid var(--line,#d6dae2);border-radius:10px;background:transparent;color:inherit;font-weight:700;font-size:13px}
.mm button.activo{border-color:#1f62c4;background:#1f62c4;color:#fff}
.mm.fuera .mm-par{opacity:.4}
.mm-fila{margin-top:10px}.mm-fila>b{display:block;font-size:14px}.mm-fila>small{display:block;opacity:.65}.mm-fila .mm{margin-top:6px;padding:10px}`;
        document.head.appendChild(e);
    }

    // Pinta el cuadro dentro de "zona". datos = { puesto, noResurtir, sugerido } (null = producto nuevo, sin ventas).
    function cuadro(zona, datos, unidad) {
        estilos();
        const valores = datos?.puesto || datos?.sugerido || null;
        const nota = datos?.noResurtir ? "Marcado para no volver a pedir."
            : datos?.puesto ? "Lo que ya tenías puesto. Cámbialo si quieres."
            : datos?.sugerido ? `Sugerido por Nexo: vendes unas ${numero(datos.sugerido.porMes)} al mes.`
            : "Sin ventas suficientes para sugerir: ponlo tú.";
        zona.innerHTML = `<div class="mm"><p class="mm-nota">${esc(nota)}</p>
            <div class="mm-par"><label>Mínimo${unidad ? ` (${esc(unidad)})` : ""}<input data-mm="minimo" type="number" inputmode="numeric" min="0" step="1"></label>
            <label>Máximo<input data-mm="maximo" type="number" inputmode="numeric" min="0" step="1"></label></div>
            <div class="mm-rapidos">${RAPIDOS.map(([a, b]) => `<button type="button" data-mm-par="${a},${b}">${a} y ${b}</button>`).join("")}<button type="button" data-mm-no>No volver a pedir</button></div></div>`;
        const caja = zona.firstElementChild;
        const min = caja.querySelector('[data-mm="minimo"]'), max = caja.querySelector('[data-mm="maximo"]'), no = caja.querySelector("[data-mm-no]");
        const marcarNo = si => { no.classList.toggle("activo", si); caja.classList.toggle("fuera", si); };
        if (valores) { min.value = valores.minimo; max.value = valores.maximo; }
        marcarNo(Boolean(datos?.noResurtir));
        caja.querySelectorAll("[data-mm-par]").forEach(b => b.addEventListener("click", () => { [min.value, max.value] = b.dataset.mmPar.split(","); marcarNo(false); }));
        no.addEventListener("click", () => {
            const si = !no.classList.contains("activo");
            marcarNo(si);
            min.value = max.value = si ? 0 : "";
        });
        [min, max].forEach(c => c.addEventListener("input", () => marcarNo(false)));

        return {
            vacio: () => min.value === "" && max.value === "",
            // Regresa { minimo, maximo } o avisa que falta.
            leer() {
                const minimo = Number(min.value), maximo = Number(max.value);
                if (min.value === "" || max.value === "") throw new Error("Pon el mínimo y el máximo.");
                if (!Number.isInteger(minimo) || !Number.isInteger(maximo) || minimo < 0) throw new Error("El mínimo y el máximo van en números enteros.");
                if (maximo === 0 && !no.classList.contains("activo")) throw new Error("Si ya no lo quieres pedir, toca “No volver a pedir”.");
                if (maximo < minimo) throw new Error("El máximo no puede ser menor que el mínimo.");
                return { minimo, maximo };
            }
        };
    }

    // Para la pantalla de contar: trae lo del producto y deja listo leer() y guardar().
    function poner(zona, productoId, unidad) {
        let listo = null;
        const carga = (productoId ? llamar(`/minimos/producto/${productoId}`).catch(() => null) : Promise.resolve(null))
            .then(datos => { if (zona.isConnected) listo = cuadro(zona, datos, unidad); });
        return {
            carga,
            leer() {
                if (!listo) throw new Error("Espera un momento: cargando el mínimo y el máximo.");
                return listo.leer();
            },
            guardar: (id, limites) => guardar([{ id, ...limites }])
        };
    }

    // Lo ya contado que todavia no tiene minimo y maximo. Se guardan solo los que se llenen.
    function faltantes(zona, productos, alGuardar) {
        estilos();
        zona.innerHTML = productos.map(p => `<div class="mm-fila"><b>${esc(p.nombre)}</b><div data-mm-id="${p.id}"></div></div>`).join("")
            + `<p class="ig-error" hidden></p><button type="button" class="ig-principal" data-mm-guardar>Guardar los que llené</button>`;
        const cuadros = productos.map(p => ({ id: p.id, c: cuadro(zona.querySelector(`[data-mm-id="${p.id}"]`), { sugerido: p.sugerido }) }));
        const boton = zona.querySelector("[data-mm-guardar]"), error = zona.querySelector(".ig-error");
        boton.addEventListener("click", async () => {
            boton.disabled = true;
            error.hidden = true;
            try {
                const items = cuadros.filter(x => !x.c.vacio()).map(x => ({ id: x.id, ...x.c.leer() }));
                if (!items.length) throw new Error("Llena al menos uno.");
                for (let i = 0; i < items.length; i += 500) await guardar(items.slice(i, i + 500));
                await alGuardar(items.length);
            } catch (x) {
                error.textContent = x.message || "No se pudo guardar.";
                error.hidden = false;
                boton.disabled = false;
            }
        });
    }

    window.minimosInventario = { poner, faltantes };
})();
