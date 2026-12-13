// Abarrotes: al cambiar el precio de un producto se ofrece ponerlo tambien a sus otros sabores (mismo tamano y marca).
// Se palomean los que tenian el mismo precio que este; nada se cambia sin que el dueno lo confirme. Usa /precios-lote/aplicar,
// asi queda en el historial de precios y se puede deshacer.
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const aviso = (m, tipo) => { if (typeof mostrarToastPOS === "function") mostrarToastPOS(m, tipo ? { tipo } : undefined); };
    const dinero = v => "$" + Number(v || 0).toFixed(2);
    const publico = p => Number(p.precio_publico || p.precio) || 0;

    // Los cambios de un producto: el precio al publico y los otros dos solo si iban igual que el.
    function cambiosDe(p, nuevo) {
        const antes = publico(p);
        const cambios = [{ productoId: Number(p.id), campo: "precio_publico", anterior: Number(p.precio_publico) || null, nuevo }];
        ["precio_mayoreo", "precio_distribuidor"].forEach(campo => {
            if (Number(p[campo]) === antes) cambios.push({ productoId: Number(p.id), campo, anterior: antes, nuevo });
        });
        return cambios;
    }

    const medioPC = () => ({
        esAbarrotes: () => typeof perfilEsSimple === "function" && perfilEsSimple(),
        productos: () => todosProductos,
        async pedir(url, opciones) {
            const r = await fetch(url, opciones);
            return { status: r.status, datos: await r.json().catch(() => ({})) };
        },
        refrescar: () => cargarProductos()
    });

    window.ofrecerCambiarSabores = async function (antes, despues, medio = medioPC()) {
        const nuevo = Number(despues.precio) || 0;
        const viejo = publico(antes);
        if (!medio.esAbarrotes() || !(nuevo > 0) || Math.abs(nuevo - viejo) < 0.005) return;

        let lista = [];
        try { lista = await medio.productos(); } catch (error) { return; } // sin senal no se ofrece; el producto ya quedo guardado
        const otros = window.hermanosDe(despues.nombre, despues.marca, lista)
            .filter(p => Number(p.id) !== Number(antes.id) && Math.abs(publico(p) - nuevo) >= 0.005);
        if (!otros.length) return;

        return new Promise(resolver => {
            const modal = document.createElement("div");
            modal.id = "preciosSabores";
            modal.className = "aec-fondo";
            modal.innerHTML = `<form class="aec-caja" role="dialog" aria-modal="true" aria-labelledby="ps_titulo">
                <h3 id="ps_titulo">¿Cambiar también estos a ${dinero(nuevo)}?</h3>
                <p class="aec-porque">Se parecen a “${esc(despues.nombre)}”. Quita la palomita a los que no.</p>
                <div class="ps-lista">${otros.map(p => `<label class="ps-fila"><input type="checkbox" value="${Number(p.id)}"${Math.abs(publico(p) - viejo) < 0.005 ? " checked" : ""}><span>${esc(p.nombre)}</span><b>${dinero(publico(p))}</b></label>`).join("")}</div>
                <div class="aec-botones"><button type="button" class="aec-no">No, solo este</button><button type="submit" class="aec-si">Cambiar</button></div>
            </form>`;
            document.body.appendChild(modal);

            const cerrar = () => { modal.remove(); resolver(); };
            modal.querySelector(".aec-no").addEventListener("click", cerrar);
            modal.addEventListener("keydown", e => { if (e.key === "Escape") cerrar(); e.stopPropagation(); });
            modal.querySelector("form").addEventListener("submit", async e => {
                e.preventDefault();
                const ids = new Set([...modal.querySelectorAll("input:checked")].map(c => Number(c.value)));
                if (!ids.size) return cerrar();
                const boton = modal.querySelector(".aec-si");
                boton.disabled = true;
                boton.textContent = "Cambiando…";
                try {
                    const { datos } = await medio.pedir("/precios-lote/aplicar", {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ motivo: `Mismo precio que ${despues.nombre}`, cambios: otros.filter(p => ids.has(Number(p.id))).flatMap(p => cambiosDe(p, nuevo)) })
                    });
                    if (!datos.ok) throw new Error(datos.error || "No se pudieron cambiar los precios.");
                    await medio.refrescar();
                    aviso(`Listo: ${ids.size} producto${ids.size === 1 ? "" : "s"} a ${dinero(nuevo)}.`);
                    cerrar();
                } catch (error) {
                    boton.disabled = false;
                    boton.textContent = "Cambiar";
                    aviso(error.message, "error");
                }
            });
            modal.querySelector(".aec-si").focus();
        });
    };
})();
