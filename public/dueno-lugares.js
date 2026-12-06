/* En que lugar de la tienda estas metiendo mercancia. Primero se elige (o se crea) el lugar; lo que se guarda queda anotado ahi.
   Lo usa "Mi mercancia" de dueno-solo.js. */
(function () {
    const LLAVE = "nexoLugarActual";
    const TIPOS = [["exhibidor", "Exhibidor"], ["estante", "Estante"], ["refri", "Refri"], ["vitrina", "Vitrina"], ["bodega", "Bodega"]];
    const EJEMPLOS = { exhibidor: "Exhibidor Sabritas", estante: "Estante 1", refri: "Refri refrescos", vitrina: "Vitrina de quesos", bodega: "Bodega" };
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    let lugares = [], zona = null, pedir = null, alEntrar = () => {}, creando = false;

    const guardado = () => { try { return Number(localStorage.getItem(LLAVE)) || 0; } catch (error) { return 0; } };
    const elegir = id => { try { id ? localStorage.setItem(LLAVE, String(id)) : localStorage.removeItem(LLAVE); } catch (error) { /* sin almacenamiento */ } };
    const actual = () => lugares.find(l => l.id === guardado()) || null;
    const nombreTipo = t => (TIPOS.find(([id]) => id === t) || ["", ""])[1];

    async function cargar() {
        const d = await pedir("/lugares");
        lugares = Array.isArray(d?.lugares) ? d.lugares : [];
    }

    // La lista de lugares como tarjetas; tocar una abre su propia pantalla.
    function pintar() {
        if (!zona || !zona.isConnected) return;
        const formulario = creando || !lugares.length;

        zona.innerHTML = `${lugares.length ? `<div class="dlu-lista">${lugares.map(x => `<button type="button" data-lugar="${x.id}"><span><b>${esc(x.nombre)}</b><small>${esc(nombreTipo(x.tipo))}${x.creadoPor ? ` · ${esc(x.creadoPor)}` : ""}</small></span><em>${x.productos.length}</em></button>`).join("")}</div>` : ""}
            ${formulario ? `<div class="dlu-elegir"><h3>${lugares.length ? "Nuevo lugar" : "¿Dónde vas a meter mercancía?"}</h3>
                <div class="dlu-tipos">${TIPOS.map(([id, t], i) => `<button type="button" data-tipo="${id}" class="${i ? "" : "activo"}">${t}</button>`).join("")}</div>
                <input data-nombre autocomplete="off" maxlength="60" placeholder="${EJEMPLOS.exhibidor}" aria-label="Nombre del lugar">
                <p class="dlu-error" hidden></p>
                <button type="button" class="dlu-crear">Empezar aquí</button></div>` : `<button type="button" class="dlu-nuevo">+ Nuevo lugar</button>`}`;

        const entrar = id => { elegir(id); creando = false; alEntrar(); };
        zona.querySelectorAll("[data-lugar]").forEach(b => b.addEventListener("click", () => entrar(Number(b.dataset.lugar))));
        zona.querySelector(".dlu-nuevo")?.addEventListener("click", () => { creando = true; pintar(); zona.querySelector("[data-nombre]").focus(); });
        if (!formulario) return;

        const campo = zona.querySelector("[data-nombre]"), error = zona.querySelector(".dlu-error"), crear = zona.querySelector(".dlu-crear");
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
        actual,
        // Ids de lo que hay en el lugar abierto, lo ultimo escaneado primero
        productos: () => actual()?.productos || [],

        async montar(nodo, llamar, entrar) {
            zona = nodo; pedir = llamar; alEntrar = entrar; creando = false;
            zona.innerHTML = `<p class="dlu-cargando">Cargando lugares…</p>`;
            try { await cargar(); pintar(); }
            catch (error) {
                zona.innerHTML = `<div class="dlu-elegir"><p>No pude cargar los lugares. Revisa tu internet.</p><button type="button" class="dlu-crear">Reintentar</button></div>`;
                zona.querySelector("button").addEventListener("click", () => this.montar(nodo, llamar, entrar));
            }
        },

        async preparar(llamar) {
            pedir = llamar;
            try { await cargar(); } catch (error) { /* la ficha sale sin "Esta en" */ }
        },

        async asignar(productoId) {
            const l = actual();
            if (!l || !productoId) return;
            await pedir(`/lugares/${l.id}/productos`, { method: "POST", body: JSON.stringify({ productoId: Number(productoId) }) });
            await cargar();
        },

        // Dentro del lugar: corregir su nombre o borrarlo (los productos no se borran)
        pintarOpciones(nodo, { renombrado, borrado }) {
            const l = actual();
            if (!l) return;
            nodo.innerHTML = `<div class="dlu-opciones"><button type="button" data-nombre-cambiar>Cambiar nombre</button><button type="button" class="dlu-borrar" data-borrar>Borrar lugar</button></div><p class="dlu-error" hidden></p>`;
            const error = nodo.querySelector(".dlu-error");
            const fallo = x => { error.textContent = x.message || "No se pudo. Revisa tu internet."; error.hidden = false; };

            nodo.querySelector("[data-nombre-cambiar]").addEventListener("click", () => {
                nodo.innerHTML = `<div class="dlu-renombrar"><input autocomplete="off" maxlength="60" value="${esc(l.nombre)}" aria-label="Nombre del lugar"><button type="button">Guardar</button></div><p class="dlu-error" hidden></p>`;
                const campo = nodo.querySelector("input"), aviso = nodo.querySelector(".dlu-error");
                const guardar = async () => {
                    try {
                        await pedir(`/lugares/${l.id}`, { method: "PATCH", body: JSON.stringify({ nombre: campo.value }) });
                        await cargar();
                        renombrado();
                    } catch (x) { aviso.textContent = x.message || "No se pudo. Revisa tu internet."; aviso.hidden = false; }
                };
                nodo.querySelector("button").addEventListener("click", guardar);
                campo.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); guardar(); } });
                campo.focus();
            });

            const borrar = nodo.querySelector("[data-borrar]");
            borrar.addEventListener("click", async () => {
                if (borrar.dataset.seguro !== "si") { borrar.dataset.seguro = "si"; borrar.textContent = "¿Borrar? Toca otra vez"; return; }
                try {
                    await pedir(`/lugares/${l.id}`, { method: "DELETE" });
                    elegir(0);
                    await cargar();
                    borrado();
                } catch (x) { fallo(x); }
            });
        },

        // Para la tarjeta de informacion: en que lugares esta un producto, y quitarlo de uno.
        donde: productoId => lugares.filter(l => l.productos.includes(Number(productoId))).map(l => ({ id: l.id, nombre: l.nombre })),
        async quitar(lugarId, productoId) {
            await pedir(`/lugares/${Number(lugarId)}/productos/${Number(productoId)}`, { method: "DELETE" });
            await cargar();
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
                    this.pintarEnFicha(nodo, productoId);
                } catch (error) { b.textContent = error.message || "No se pudo"; }
            }));
        }
    };

    const estilo = document.createElement("style");
    estilo.textContent = `.dlu-elegir{margin:12px 0;border:1px solid var(--line,#e6eaf1);border-radius:20px;background:var(--surface,#fff);color:var(--text,#0f172a)}
.dlu-elegir{padding:16px}
.dlu-elegir h3{margin:0 0 10px;font-size:18px}
.dlu-elegir p{margin:8px 0;opacity:.7;font-size:13.5px}
.dlu-lista{display:grid;gap:10px;margin:12px 0}
.dlu-lista button,.dlu-todos{display:flex;align-items:center;gap:12px;width:100%;margin:0;padding:15px 16px;border:1px solid var(--line,#e6eaf1);border-radius:20px;background:var(--surface,#fff);color:var(--text,#0f172a);text-align:left}
.dlu-lista button{border-left:5px solid #14b8a6}
.dlu-lista span{flex:1;min-width:0}
.dlu-lista b{display:block;font-size:17px}
.dlu-lista small,.dlu-todos small{display:block;opacity:.65;font-size:12.5px}
.dlu-lista em{flex:none;min-width:34px;padding:6px 9px;border-radius:999px;background:rgba(20,184,166,.16);font-size:14px;font-style:normal;font-weight:800;text-align:center}
.dlu-nuevo{width:100%;margin:0;padding:15px;border:2px dashed rgba(47,116,255,.55);border-radius:20px;background:transparent;color:#2f74ff;font-size:16px;font-weight:800}
.dlu-todos{display:block;margin-top:22px}
.dlu-todos b{display:block;font-size:15.5px}
.dlu-volver{width:auto;margin:0 0 8px;padding:8px 14px;border:0;border-radius:999px;background:rgba(47,116,255,.16);color:#2f74ff;font-size:14px;font-weight:800}
.dlu-termine{width:100%;margin:16px 0 8px;padding:16px;border:0;border-radius:18px;background:linear-gradient(135deg,#2563ff,#14b8a6);color:#fff;font-size:17px;font-weight:800}
.dlu-cargando{opacity:.65}
.dlu-opciones,.dlu-renombrar{display:flex;gap:8px;margin:10px 0 0}
.dlu-opciones button{width:auto;margin:0;padding:8px 13px;border:1px solid var(--line,#e6eaf1);border-radius:999px;background:transparent;color:inherit;font-size:13px;font-weight:700;opacity:.85}
.dlu-opciones .dlu-borrar{color:#ef4444}
.dlu-renombrar input{flex:1;min-width:0;margin:0;padding:11px 13px;border:1px solid var(--line,#cbd5e1);border-radius:13px;background:transparent;color:inherit;font-size:16px}
.dlu-renombrar button{flex:none;width:auto;margin:0;padding:11px 15px;border:0;border-radius:13px;background:#2563ff;color:#fff;font-weight:800}
.dlu-error{color:#ef4444;font-weight:700;font-size:13px}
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
