/* Administrar Nexo en la app del celular (/dueno): resumen, saldo de recargas por negocio y lista de clientes.
   Solo lo ve el dueño de Nexo: el servidor dice si este negocio puede (/dueno/admin/acceso) y, aunque lo vea, los datos piden la
   clave de administrador, que se escribe una vez y se guarda solo en este celular. */

(function () {
    const LLAVE = "nexoAdminKeyApp";
    const esc = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = valor => "$" + Number(valor || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const clave = () => localStorage.getItem(LLAVE) || "";
    let pestana = "resumen";
    let negocios = [];
    let filtro = "";

    async function api(ruta, opciones = {}) {
        const respuesta = await fetch(ruta, { ...opciones, headers: { "content-type": "application/json", "x-admin-key": clave(), ...(opciones.headers || {}) } });
        const datos = await respuesta.json().catch(() => ({}));

        if (respuesta.status === 401) {
            localStorage.removeItem(LLAVE);
            throw Object.assign(new Error("La clave no es correcta."), { clave: true });
        }

        if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo completar.");
        return datos;
    }

    // ---- Entrada en "Mas" (solo si el servidor lo permite) ----
    async function insertarEntrada() {
        if (document.getElementById("daEntrada")) return;

        let permitido = false;

        try { permitido = Boolean((await fetchAutenticado("/dueno/admin/acceso"))?.permitido); } catch (error) { permitido = false; }

        const destino = document.getElementById("duenoMasStatusCard");
        if (!permitido || !destino || document.getElementById("daEntrada")) return;

        const boton = document.createElement("button");
        boton.type = "button";
        boton.id = "daEntrada";
        boton.className = "da-entrada";
        boton.innerHTML = `<b>Administrar Nexo</b><small>Pasar saldo de recargas, ver clientes y números</small>`;
        boton.addEventListener("click", abrir);
        destino.insertAdjacentElement("afterend", boton);
    }

    const original = window.cargarPanelMasDueno;

    if (typeof original === "function") {
        window.cargarPanelMasDueno = async function (...argumentos) {
            const resultado = await original.apply(this, argumentos);
            insertarEntrada();
            return resultado;
        };
    }

    // ---- Pantalla ----
    function capa() {
        let el = document.getElementById("daCapa");

        if (!el) {
            el = document.createElement("div");
            el.id = "daCapa";
            el.className = "da-capa";
            document.body.appendChild(el);
        }

        el.classList.add("abierta");
        return el;
    }

    window.cerrarAdministrarNexo = () => document.getElementById("daCapa")?.classList.remove("abierta");

    function armarMarco() {
        capa().innerHTML = `
        <header class="da-cabecera">
            <button type="button" class="da-icono" onclick="cerrarAdministrarNexo()" aria-label="Cerrar">&larr;</button>
            <h2>Administrar Nexo</h2>
            <button type="button" class="da-icono" id="daSalir" title="Cambiar clave" aria-label="Cambiar clave">Clave</button>
        </header>
        <nav class="da-pestanas">
            ${[["resumen", "Resumen"], ["recargas", "Recargas"], ["clientes", "Clientes"]].map(([id, nombre]) => `<button type="button" data-da="${id}" class="${id === pestana ? "activa" : ""}">${nombre}</button>`).join("")}
        </nav>
        <main class="da-cuerpo" id="daCuerpo"></main>`;

        document.querySelectorAll("#daCapa [data-da]").forEach(boton => boton.addEventListener("click", () => { pestana = boton.dataset.da; abrir(); }));
        document.getElementById("daSalir").addEventListener("click", () => { localStorage.removeItem(LLAVE); abrir(); });
    }

    function pedirClave(mensajeError) {
        document.getElementById("daCuerpo").innerHTML = `
        <section class="da-tarjeta">
            <h3>Clave de administrador</h3>
            <p>Escríbela una vez. Se guarda solo en este celular y la puedes quitar con el botón de arriba a la derecha.</p>
            <label class="da-campo">Clave<input type="password" id="daClave" autocomplete="off" autocapitalize="off"></label>
            ${mensajeError ? `<p class="da-error">${esc(mensajeError)}</p>` : ""}
            <button type="button" class="da-principal" id="daEntrar">Entrar</button>
        </section>`;

        document.getElementById("daEntrar").addEventListener("click", () => {
            const valor = document.getElementById("daClave").value.trim();
            if (!valor) return;
            localStorage.setItem(LLAVE, valor);
            abrir();
        });
    }

    async function abrir() {
        armarMarco();
        if (!clave()) { pedirClave(""); return; }

        const cuerpo = document.getElementById("daCuerpo");
        cuerpo.innerHTML = `<p class="da-nota">Cargando...</p>`;

        try {
            if (pestana === "resumen") await pintarResumen(cuerpo);
            else if (pestana === "recargas") await pintarRecargas(cuerpo);
            else await pintarClientes(cuerpo);
        } catch (error) {
            if (error.clave) pedirClave(error.message);
            else cuerpo.innerHTML = `<section class="da-tarjeta"><p class="da-error">${esc(error.message)}</p><button type="button" class="da-secundario" onclick="abrirAdministrarNexo()">Reintentar</button></section>`;
        }
    }

    window.abrirAdministrarNexo = abrir;

    async function cargarNegocios() {
        negocios = (await api("/admin/api/negocios")).negocios || [];
        return negocios;
    }

    const nombreDe = id => negocios.find(n => Number(n.id) === Number(id))?.nombre || `Negocio ${id}`;

    async function pintarResumen(cuerpo) {
        const [resumen] = await Promise.all([api("/admin/api/resumen"), cargarNegocios()]);
        const n = resumen.negocios || {};
        const l = resumen.licencias || {};
        cuerpo.innerHTML = `
        <div class="da-stats">
            <div class="da-stat"><span>Ingreso mensual</span><strong>${dinero(l.mrr).replace(".00", "")}</strong></div>
            <div class="da-stat"><span>Clientes</span><strong>${Number(n.total || 0)}</strong></div>
            <div class="da-stat"><span>Activos</span><strong>${Number(n.activos || 0)}</strong></div>
            <div class="da-stat"><span>En prueba</span><strong>${Number(n.prueba || 0)}</strong></div>
            <div class="da-stat"><span>Pagos pendientes</span><strong>${Number(l.vencidas || 0)}</strong></div>
        </div>
        <section class="da-tarjeta"><h3>Todo el panel</h3><p>Para lo demás (banco de imágenes, catálogos, soporte, versiones) abre el panel completo.</p><div class="da-enlaces"><a href="/admin/" target="_blank" rel="noopener">Abrir panel completo</a></div></section>`;
    }

    async function pintarRecargas(cuerpo) {
        const [cupo, cuentas] = await Promise.all([api("/admin/api/recargas-cupo"), api("/admin/api/recargas-cuentas"), cargarNegocios()]);
        const lista = cupo.negocios || [];
        const repartido = lista.reduce((suma, x) => suma + Number(x.saldo || 0), 0);
        const opciones = [...negocios].sort((a, b) => String(a.nombre || "").localeCompare(String(b.nombre || ""), "es"))
            .map(x => `<option value="${Number(x.id)}">${esc(x.nombre || "Sin nombre")} (#${Number(x.id)})</option>`).join("");

        cuerpo.innerHTML = `
        <div class="da-stats">
            <div class="da-stat"><span>Saldo repartido</span><strong>${dinero(repartido)}</strong></div>
            <div class="da-stat"><span>Cuentas propias</span><strong>${(cuentas.cuentas || []).length}</strong></div>
        </div>
        <section class="da-tarjeta">
            <h3>Pasar saldo a un negocio</h3>
            <p>Cuando te pague, elige el negocio y cuánto. Su saldo sube al instante.</p>
            <label class="da-campo">Negocio<select id="daNegocio"><option value="">Elige un negocio...</option>${opciones}</select></label>
            <label class="da-campo">Cuánto te pagó<input type="number" id="daMonto" inputmode="decimal" placeholder="Ej. 1000"></label>
            <div class="da-chips">${[200, 500, 1000, 2000, 5000].map(m => `<button type="button" data-monto="${m}">$${m.toLocaleString("es-MX")}</button>`).join("")}</div>
            <label class="da-campo">Descuento (%) opcional<input type="number" id="daDescuento" inputmode="decimal" placeholder="Vacío = no cambiarlo"></label>
            <label class="da-campo">Nota (opcional)<input type="text" id="daNota" maxlength="120" placeholder="Ej. Transferencia"></label>
            <p id="daMensaje"></p>
            <button type="button" class="da-principal" id="daPasar">Pasar saldo</button>
        </section>
        <section class="da-tarjeta"><h3>Negocios con saldo</h3>
            ${lista.length ? lista.map(x => `
            <div class="da-fila"><strong>${esc(x.nombre || "Negocio " + x.negocioId)}</strong><span class="da-monto ${Number(x.saldo) <= 0 ? "da-cero" : ""}">${dinero(x.saldo)}</span>
            <small>Descuento ${x.descuentoPct}% · ha pagado ${dinero(x.abonadoTotal)}</small><button type="button" class="da-secundario" data-elegir="${Number(x.negocioId)}">Abonar</button></div>`).join("") : `<p>Todavía ningún negocio tiene saldo.</p>`}
            <p>Un negocio que no sale aquí vende sin límite con tu saldo de Taecel.</p>
        </section>`;

        cuerpo.querySelectorAll("[data-monto]").forEach(boton => boton.addEventListener("click", () => { document.getElementById("daMonto").value = boton.dataset.monto; }));
        cuerpo.querySelectorAll("[data-elegir]").forEach(boton => boton.addEventListener("click", () => { document.getElementById("daNegocio").value = boton.dataset.elegir; document.getElementById("daMonto").focus(); }));
        document.getElementById("daPasar").addEventListener("click", pasarSaldo);
    }

    async function pasarSaldo() {
        const mensaje = document.getElementById("daMensaje");
        const boton = document.getElementById("daPasar");
        const negocioId = Number(document.getElementById("daNegocio").value || 0);
        const monto = Number(document.getElementById("daMonto").value || 0);
        const descuento = document.getElementById("daDescuento").value;
        const nota = document.getElementById("daNota").value;
        mensaje.className = "da-error";

        if (!negocioId) { mensaje.textContent = "Elige a qué negocio."; return; }
        if (!monto && descuento === "") { mensaje.textContent = "Escribe cuánto te pagó, o un descuento."; return; }

        const partes = [];
        if (monto > 0) partes.push(`pasarle ${dinero(monto)} de saldo`);
        if (monto < 0) partes.push(`quitarle ${dinero(Math.abs(monto))} de saldo`);
        if (descuento !== "") partes.push(`dejar su descuento en ${Number(descuento)}%`);
        if (!confirm(`Vas a ${partes.join(" y ")} a ${nombreDe(negocioId)}. ¿Está bien?`)) return;

        boton.disabled = true;

        try {
            const datos = await api("/admin/api/recargas-cupo/abonar", { method: "POST", body: JSON.stringify({ negocioId, monto, descuentoPct: descuento === "" ? null : Number(descuento), nota }) });
            await abrir();
            const nuevo = document.getElementById("daMensaje");
            if (nuevo) { nuevo.className = "da-ok"; nuevo.textContent = `${datos.nombre || nombreDe(negocioId)} ahora tiene ${dinero(datos.saldo)}.`; }
        } catch (error) {
            if (error.clave) { pedirClave(error.message); return; }
            mensaje.textContent = error.message;
            boton.disabled = false;
        }
    }

    async function pintarClientes(cuerpo) {
        await cargarNegocios();
        cuerpo.innerHTML = `
        <label class="da-campo">Buscar<input type="search" id="daBuscar" placeholder="Nombre, teléfono o plan" value="${esc(filtro)}"></label>
        <div id="daClientes" style="display:grid;gap:8px"></div>`;

        const pintar = () => {
            const q = filtro.trim().toLowerCase();
            const visibles = negocios.filter(n => !q || [n.nombre, n.telefono, n.licencia_plan, n.licencia_estado].some(v => String(v || "").toLowerCase().includes(q)));
            document.getElementById("daClientes").innerHTML = visibles.length ? visibles.slice(0, 80).map(n => {
                const tel = String(n.telefono || "").replace(/\D/g, "");
                return `<div class="da-fila"><strong>${esc(n.nombre)}</strong><span class="da-monto" style="font-size:13px">${esc(n.licencia_estado || n.negocio_estado || "")}</span>
                <small>${esc(n.licencia_plan || n.negocio_plan || "")}${n.fecha_vencimiento ? " · vence " + esc(String(n.fecha_vencimiento).slice(0, 10)) : ""}</small>
                <span class="da-enlaces">${tel.length >= 10 ? `<a href="tel:${tel}">Llamar</a><a href="https://wa.me/52${tel.slice(-10)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</span></div>`;
            }).join("") : `<p class="da-nota">No hay resultados.</p>`;
        };

        document.getElementById("daBuscar").addEventListener("input", evento => { filtro = evento.target.value; pintar(); });
        pintar();
    }
})();
