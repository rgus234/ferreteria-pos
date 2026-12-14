// En la caja: lo que el cliente esta viendo en su pantalla y lo que marco con "Me interesa". Sale en una esquina,
// en cualquier pantalla de Nexo. Si no hay pantalla de cliente encendida casi no pregunta.
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = v => "$" + Number(v).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const datosDe = new Map();   // codigo o nombre -> lo que sabe la caja (existencia y precios)
    let ultimo = null, oculto = "", vistos = null, pintado = "";
    const raiz = () => document.getElementById("clienteViendo");
    const llave = x => `${x.codigo || x.nombre}|${x.medida || ""}`;

    async function pedir(ruta, cuerpo) {
        try {
            const r = await fetch(ruta, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {});
            const j = await r.json();
            return r.ok && j.ok ? j : null;
        } catch (error) { return null; }
    }

    // La pantalla del cliente no se avisa a si misma.
    const soyLaPantalla = () => document.body.classList.contains("modo-proyeccion") || document.getElementById("catalogoCliente")
        || document.getElementById("pantallaClienteDisplay")?.offsetParent;

    async function datos(x) {
        const k = x.codigo || x.nombre;
        const guardado = datosDe.get(k);
        if (guardado && Date.now() - guardado.en < 20000) return guardado.item;
        const r = await pedir("/catalogos-tienda/productos?q=" + encodeURIComponent(k));
        const item = r?.items.find(i => x.codigo ? i.codigo === x.codigo : i.nombre === x.nombre) || null;
        datosDe.set(k, { item, en: Date.now() });
        return item;
    }

    function campanita() {
        try {
            const audio = new (window.AudioContext || window.webkitAudioContext)();
            [880, 1175].forEach((hz, i) => {
                const o = audio.createOscillator(), g = audio.createGain();
                o.frequency.value = hz; g.gain.value = 0.15;
                o.connect(g); g.connect(audio.destination);
                o.start(audio.currentTime + i * 0.18); o.stop(audio.currentTime + i * 0.18 + 0.16);
            });
            setTimeout(() => audio.close(), 800);
        } catch (error) { /* sin sonido */ }
    }

    async function pintar() {
        const { viendo, intereses } = ultimo;
        const ver = viendo && llave(viendo) !== oculto ? viendo : null;
        const item = ver ? await datos(ver) : null;
        const html = `${ver ? `<section>
                <header><b>El cliente está viendo</b><button type="button" data-ocultar>✕</button></header>
                <div class="cv-producto">${ver.foto ? `<img src="${esc(ver.foto)}" alt="">` : ""}<span>${esc(ver.nombre)}${ver.medida ? ", " + esc(ver.medida) : ""}
                    <small>Él ve: ${ver.precio ? dinero(ver.precio) : "sin precio"}${item ? ` · Tienes ${Number(item.stock || 0)}` : ""}</small>
                    ${item?.precios ? `<small>${[["Público", "publico"], ["M. mayoreo", "medio"], ["Distrib.", "distribuidor"]].filter(n => item.precios[n[1]]).map(n => `${n[0]} ${dinero(item.precios[n[1]])}`).join(" · ")}</small>` : ""}</span></div>
                <div class="cv-botones"><button type="button" data-abrir>Abrir</button>${item?.productoId && item.stock > 0 ? `<button type="button" class="cv-principal" data-vender="${item.productoId}">Agregar a la venta</button>` : ""}</div></section>` : ""}
            ${intereses.length ? `<section>
                <header><b>Le interesa (${intereses.length})</b><button type="button" data-todos>Quitar todo</button></header>
                <ul>${intereses.map(x => `<li><span>${esc(x.nombre)}${x.medida ? ", " + esc(x.medida) : ""}<small>${x.precio ? dinero(x.precio) : "sin precio"}</small></span><button type="button" data-atender="${x.id}">✓</button></li>`).join("")}</ul>
                <div class="cv-botones"><button type="button" class="cv-principal" data-pasar>Pasar a la venta</button></div></section>` : ""}`;
        if (!html.trim()) { raiz()?.remove(); pintado = ""; return; }
        let caja = raiz();
        if (!caja) {
            caja = document.createElement("aside");
            caja.id = "clienteViendo";
            document.body.appendChild(caja);
            caja.addEventListener("click", alTocar);
            pintado = "";
        }
        if (html !== pintado) { caja.innerHTML = html; pintado = html; }
    }

    function aLaVenta(ids) {
        window.cerrarCatalogosTienda?.();
        if (typeof mostrarPuntoVenta === "function") mostrarPuntoVenta();
        if (typeof agregarProductoPorId === "function") ids.forEach(id => agregarProductoPorId(id));
    }

    async function alTocar(e) {
        const b = e.target.closest("button");
        if (!b) return;
        const d = b.dataset;
        if (d.ocultar !== undefined) { oculto = llave(ultimo.viendo); return pintar(); }
        if (d.abrir !== undefined) return window.abrirProductoEnCatalogos?.(ultimo.viendo.codigo, ultimo.viendo.nombre);
        if (d.vender) return aLaVenta([Number(d.vender)]);
        if (d.atender) {
            ultimo.intereses = ultimo.intereses.filter(x => x.id !== Number(d.atender));
            await pedir("/pantalla-cliente/atendido", { id: Number(d.atender) });
            return pintar();
        }
        if (d.todos !== undefined) {
            ultimo.intereses = [];
            await pedir("/pantalla-cliente/atendido", { todos: true });
            return pintar();
        }
        if (d.pasar !== undefined) {
            const pasan = [], quedan = [];
            for (const x of ultimo.intereses) {
                const item = await datos(x);
                if (item?.productoId && item.stock > 0) pasan.push({ x, id: item.productoId }); else quedan.push(x);
            }
            for (const p of pasan) await pedir("/pantalla-cliente/atendido", { id: p.x.id });
            ultimo.intereses = quedan;   // lo que no hay se queda en la lista para encargarlo
            if (pasan.length) aLaVenta(pasan.map(p => p.id));
            return pintar();
        }
    }

    async function revisar() {
        let espera = 30000;
        if (localStorage.getItem("nexoDispositivoToken") && !soyLaPantalla() && !document.body.classList.contains("perfil-simple")) {
            const r = await pedir("/pantalla-cliente/cliente");
            if (r) {
                ultimo = r;
                const ids = r.intereses.map(x => x.id);
                if (vistos && ids.some(id => !vistos.has(id))) campanita();
                vistos = new Set(ids);
                await pintar();
                if (r.hayPantalla || r.intereses.length) espera = 2000;
            }
        } else { raiz()?.remove(); pintado = ""; }
        setTimeout(revisar, espera);
    }
    setTimeout(revisar, 6000);
})();
