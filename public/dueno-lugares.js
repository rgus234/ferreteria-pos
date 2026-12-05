/* En que lugar de la tienda estas metiendo mercancia. Primero se elige (o se crea) el lugar; lo que se guarda queda anotado ahi.
   Lo usa "Mi mercancia" de dueno-solo.js. */
(function () {
    const LLAVE = "nexoLugarActual";
    const TIPOS = [["exhibidor", "Exhibidor"], ["estante", "Estante"], ["refri", "Refri"], ["vitrina", "Vitrina"], ["bodega", "Bodega"]];
    const EJEMPLOS = { exhibidor: "Exhibidor Sabritas", estante: "Estante 1", refri: "Refri refrescos", vitrina: "Vitrina de quesos", bodega: "Bodega" };
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    let lugares = [], zona = null, pedir = null, alCambiar = () => {}, eligiendo = false;

    const guardado = () => { try { return Number(localStorage.getItem(LLAVE)) || 0; } catch (error) { return 0; } };
    const elegir = id => { try { id ? localStorage.setItem(LLAVE, String(id)) : localStorage.removeItem(LLAVE); } catch (error) { /* sin almacenamiento */ } };
    const actual = () => lugares.find(l => l.id === guardado()) || null;
    const nombreTipo = t => (TIPOS.find(([id]) => id === t) || ["", ""])[1];

    async function cargar() {
        const d = await pedir("/lugares");
        lugares = Array.isArray(d?.lugares) ? d.lugares : [];
    }

    function pintar() {
        if (!zona || !zona.isConnected) return;
        const l = actual();

        if (l && !eligiendo) {
            zona.innerHTML = `<div class="dlu-estas"><span><small>Estás en</small><b>${esc(l.nombre)}</b><small>${l.productos.length} ${l.productos.length === 1 ? "producto" : "productos"} aquí</small></span><button type="button" data-cambiar>Cambiar</button></div>`;
            zona.querySelector("[data-cambiar]").addEventListener("click", () => { eligiendo = true; pintar(); alCambiar(); });
            return;
        }

        zona.innerHTML = `<div class="dlu-elegir"><h3>¿Dónde vas a meter mercancía?</h3>
            ${lugares.length ? `<div class="dlu-lista">${lugares.map(x => `<button type="button" data-lugar="${x.id}"><b>${esc(x.nombre)}</b><small>${esc(nombreTipo(x.tipo))} · ${x.productos.length} ${x.productos.length === 1 ? "producto" : "productos"}${x.creadoPor ? ` · ${esc(x.creadoPor)}` : ""}</small></button>`).join("")}</div><p>O crea uno nuevo:</p>` : "<p>Ponle nombre al mueble donde vas a empezar.</p>"}
            <div class="dlu-tipos">${TIPOS.map(([id, t], i) => `<button type="button" data-tipo="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
            <input data-nombre autocomplete="off" maxlength="60" placeholder="${EJEMPLOS.exhibidor}" aria-label="Nombre del lugar">
            <p class="dlu-error" hidden></p>
            <button type="button" class="dlu-crear">Empezar aquí</button></div>`;

        const campo = zona.querySelector("[data-nombre]"), error = zona.querySelector(".dlu-error"), crear = zona.querySelector(".dlu-crear");
        const entrar = id => { elegir(id); eligiendo = false; pintar(); alCambiar(); };
        zona.querySelectorAll("[data-lugar]").forEach(b => b.addEventListener("click", () => entrar(Number(b.dataset.lugar))));
        zona.querySelectorAll("[data-tipo]").forEach(b => b.addEventListener("click", () => {
            zona.querySelectorAll("[data-tipo]").forEach(x => x.classList.toggle("activo", x === b));
            campo.placeholder = EJEMPLOS[b.dataset.tipo];
        }));
        const enviar = async () => {
            const nombre = campo.value.trim();
            error.hidden = true;
            if (!nombre) { error.textContent = "Escribe el nombre del lugar."; error.hidden = false; campo.focus(); return; }
            crear.disabled = true;
            try {
                const d = await pedir("/lugares", { method: "POST", body: JSON.stringify({ nombre, tipo: zona.querySelector("[data-tipo].activo").dataset.tipo }) });
                await cargar();
                entrar(d.lugar.id);
            } catch (x) { error.textContent = x.message || "No se pudo crear. Revisa tu internet."; error.hidden = false; crear.disabled = false; }
        };
        crear.addEventListener("click", enviar);
        campo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); enviar(); } });
    }

    window.nexoLugares = {
        // Con lugar elegido se puede escanear; sin el, primero se pregunta.
        listo: () => Boolean(actual()) && !eligiendo,
        productos: () => new Set(actual()?.productos || []),

        async montar(nodo, llamar, cambio) {
            zona = nodo; pedir = llamar; alCambiar = cambio; eligiendo = false;
            zona.innerHTML = `<p class="dlu-cargando">Cargando lugares…</p>`;
            try { await cargar(); pintar(); }
            catch (error) {
                zona.innerHTML = `<div class="dlu-elegir"><p>No pude cargar los lugares. Revisa tu internet.</p><button type="button" class="dlu-crear">Reintentar</button></div>`;
                zona.querySelector("button").addEventListener("click", () => this.montar(nodo, llamar, cambio));
            }
            cambio();
        },

        async asignar(productoId) {
            const l = actual();
            if (!l || !productoId) return;
            await pedir(`/lugares/${l.id}/productos`, { method: "POST", body: JSON.stringify({ productoId: Number(productoId) }) });
            await cargar();
            pintar();
        },

        // En la ficha de un producto que ya tienes: donde esta, y quitarlo de un lugar si se anoto mal.
        pintarEnFicha(nodo, productoId) {
            const donde = lugares.filter(l => l.productos.includes(Number(productoId)));
            nodo.innerHTML = donde.length ? `<small>Está en</small>${donde.map(l => `<button type="button" data-quitar="${l.id}" aria-label="Quitar de ${esc(l.nombre)}">${esc(l.nombre)} ✕</button>`).join("")}` : "";
            nodo.querySelectorAll("[data-quitar]").forEach(b => b.addEventListener("click", async () => {
                if (b.dataset.seguro !== "si") { b.dataset.seguro = "si"; b.textContent = "¿Quitar? Toca otra vez"; return; }
                try {
                    await pedir(`/lugares/${b.dataset.quitar}/productos/${Number(productoId)}`, { method: "DELETE" });
                    await cargar();
                    pintar();
                    this.pintarEnFicha(nodo, productoId);
                    alCambiar();
                } catch (error) { b.textContent = error.message || "No se pudo"; }
            }));
        }
    };

    const estilo = document.createElement("style");
    estilo.textContent = `.dlu-estas,.dlu-elegir{margin:12px 0;border:1px solid var(--line,#e6eaf1);border-radius:20px;background:var(--surface,#fff);color:var(--text,#0f172a)}
.dlu-estas{display:flex;align-items:center;gap:10px;padding:12px 14px;border-left:5px solid #14b8a6}
.dlu-estas span{flex:1;min-width:0}
.dlu-estas b{display:block;font-size:19px;line-height:1.25}
.dlu-estas small{display:block;opacity:.65;font-size:12.5px}
.dlu-estas button{flex:none;width:auto;margin:0;padding:10px 14px;border:0;border-radius:12px;background:rgba(37,99,255,.14);color:#2f74ff;font-weight:800}
.dlu-elegir{padding:16px}
.dlu-elegir h3{margin:0 0 10px;font-size:18px}
.dlu-elegir p{margin:8px 0;opacity:.7;font-size:13.5px}
.dlu-lista{display:grid;gap:8px;max-height:260px;overflow-y:auto}
.dlu-lista button{display:block;width:100%;margin:0;padding:12px 14px;border:1px solid var(--line,#e6eaf1);border-radius:14px;background:transparent;color:inherit;text-align:left}
.dlu-lista b{display:block;font-size:15.5px}
.dlu-lista small{display:block;opacity:.65;font-size:12.5px}
.dlu-tipos{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.dlu-tipos button{flex:1 0 auto;width:auto;margin:0;padding:10px 12px;border:1px solid var(--line,#e6eaf1);border-radius:12px;background:transparent;color:inherit;font-weight:700}
.dlu-tipos button.activo{border-color:transparent;background:#2563ff;color:#fff}
.dlu-elegir input{box-sizing:border-box;width:100%;margin:0;padding:14px;border:1px solid var(--line,#cbd5e1);border-radius:14px;background:transparent;color:inherit;font-size:16px}
.dlu-elegir .dlu-crear{width:100%;margin:10px 0 0;padding:14px;border:0;border-radius:15px;background:linear-gradient(135deg,#2563ff,#14b8a6);color:#fff;font-size:16px;font-weight:800}
.dlu-elegir .dlu-error{color:#dc2626;opacity:1;font-weight:700}
.dlu-en{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.dlu-en:empty{display:none}
.dlu-en small{opacity:.65}
.dlu-en button{width:auto;margin:0;padding:6px 11px;border:0;border-radius:999px;background:rgba(20,184,166,.16);color:inherit;font-size:12.5px;font-weight:700}`;
    document.head.appendChild(estilo);
})();
