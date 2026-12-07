/* Nexo Mostrador en el celular: "Mis proveedores" y "Tu prueba". Mismo servidor que la computadora
   (/proveedores, /proveedores/panel, /prueba-piloto/*). Se abren desde el Inicio sencillo (dueno-solo.js). */
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plano = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const pedir = (ruta, opciones = {}) => fetchAutenticado(ruta, { headers: { "Content-Type": "application/json" }, ...opciones });

    let capa = null;
    let vista = ""; // "proveedores" | "ficha" | "prueba"
    let proveedores = [];
    let panel = {};
    let busca = "";
    let editando = null; // null = nuevo
    let prueba = null;
    let calificacion = 0;

    function marco(titulo, cuerpo) {
        if (!capa) {
            capa = document.createElement("div");
            capa.className = "dmn-capa";
            document.body.appendChild(capa);
        }
        capa.classList.add("abierta");
        capa.innerHTML = `<div class="dmn-marco">
            <header class="dmn-cabecera"><button type="button" class="dmn-atras" aria-label="Atrás">&larr;</button><h2>${esc(titulo)}</h2></header>
            <main class="dmn-cuerpo">${cuerpo}</main>
        </div>`;
        capa.querySelector(".dmn-atras").addEventListener("click", () => (vista === "ficha" ? pintarProveedores() : capa.classList.remove("abierta")));
    }

    // ------------------------------------------------------------------
    // Mis proveedores
    // ------------------------------------------------------------------
    window.abrirProveedoresDueno = async function () {
        vista = "proveedores";
        busca = "";
        marco("Mis proveedores", `<p class="dmn-nota">Cargando…</p>`);
        await cargarProveedores();
    };

    async function cargarProveedores() {
        try {
            const [lista, resumen] = await Promise.all([pedir("/proveedores"), pedir("/proveedores/panel").catch(() => null)]);
            if (!Array.isArray(lista?.proveedores)) throw new Error("sin lista");
            proveedores = lista.proveedores;
            panel = resumen?.por || {};
            pintarProveedores();
        } catch (error) {
            marco("Mis proveedores", `<p class="dmn-nota">No se pudieron cargar. Revisa tu internet.</p><button type="button" class="dmn-principal" id="dmnReintentar">Reintentar</button>`);
            capa.querySelector("#dmnReintentar").addEventListener("click", cargarProveedores);
        }
    }

    function listaHtml() {
        const q = plano(busca);
        const lista = proveedores.filter(p => !q || plano(`${p.nombre} ${p.contacto || ""}`).includes(q));

        if (!lista.length) return `<p class="dmn-nota">${proveedores.length ? "No hay ninguno con ese nombre." : "Todavía no tienes proveedores."}</p>`;

        return lista.map(p => {
            const d = panel[String(p.nombre || "").trim().toLowerCase()] || {};
            const telefono = String(p.telefono || "").replace(/\D/g, "");

            return `<article class="dmn-prov">
                <button type="button" class="dmn-prov-datos" data-editar="${esc(p.id)}">
                    <b>${esc(p.nombre)}</b>
                    <small>${esc([p.contacto, p.telefono].filter(Boolean).join(" · ") || "Sin teléfono")}</small>
                    ${p.dia_visita ? `<small>Pasa ${esc(p.dia_visita)}</small>` : ""}
                    ${d.debe > 0 ? `<em class="${d.vencidas ? "dmn-vencido" : ""}">Le debes ${dinero(d.debe)}</em>` : ""}
                </button>
                ${telefono ? `<div class="dmn-prov-botones"><a href="tel:${telefono}">Llamar</a><button type="button" data-wa="${telefono}">WhatsApp</button></div>` : ""}
            </article>`;
        }).join("");
    }

    function enlazarLista() {
        capa.querySelectorAll("[data-editar]").forEach(b => b.addEventListener("click", () => pintarFicha(proveedores.find(p => String(p.id) === b.dataset.editar))));
        capa.querySelectorAll("[data-wa]").forEach(b => b.addEventListener("click", () => nexoWA.enviar({ telefono: b.dataset.wa, texto: "Hola" })));
    }

    function pintarProveedores() {
        vista = "proveedores";
        marco("Mis proveedores", `<button type="button" class="dmn-principal" id="dmnNuevo">+ Agregar proveedor</button>
            ${proveedores.length > 4 ? `<input type="search" id="dmnBusca" class="dmn-campo" placeholder="Buscar proveedor" value="${esc(busca)}" aria-label="Buscar proveedor">` : ""}
            <div id="dmnLista">${listaHtml()}</div>`);

        capa.querySelector("#dmnNuevo").addEventListener("click", () => pintarFicha(null));
        capa.querySelector("#dmnBusca")?.addEventListener("input", e => {
            busca = e.target.value;
            capa.querySelector("#dmnLista").innerHTML = listaHtml();
            enlazarLista();
        });
        enlazarLista();
    }

    function pintarFicha(proveedor) {
        vista = "ficha";
        editando = proveedor || null;
        const p = proveedor || {};
        const campo = (id, etiqueta, valor, extra = "") => `<label class="dmn-etiqueta">${etiqueta}<input class="dmn-campo" id="${id}" value="${esc(valor ?? "")}" autocomplete="off" ${extra}></label>`;

        marco(proveedor ? "Proveedor" : "Nuevo proveedor", `
            ${campo("dmnNombre", "Nombre", p.nombre, 'maxlength="120"')}
            ${campo("dmnContacto", "Con quién hablas", p.contacto, 'maxlength="120"')}
            ${campo("dmnTelefono", "Teléfono", p.telefono, 'type="tel" inputmode="tel" maxlength="20"')}
            ${campo("dmnDias", "Días de crédito (vacío = de contado)", p.dias_credito, 'type="number" inputmode="numeric" min="0" max="365"')}
            <label class="dmn-etiqueta">Notas<textarea class="dmn-campo" id="dmnNotas" rows="3" maxlength="500">${esc(p.notas || "")}</textarea></label>
            <p class="dmn-error" id="dmnError" hidden></p>
            <button type="button" class="dmn-principal" id="dmnGuardar">Guardar</button>
            ${proveedor ? `<button type="button" class="dmn-peligro" id="dmnBaja">Quitar proveedor</button>` : ""}`);

        capa.querySelector("#dmnGuardar").addEventListener("click", guardar);
        capa.querySelector("#dmnBaja")?.addEventListener("click", quitar);
    }

    function avisarError(texto) {
        const e = capa.querySelector("#dmnError");
        e.textContent = texto;
        e.hidden = false;
    }

    async function guardar() {
        const valor = id => capa.querySelector(id).value.trim();
        const cuerpo = { nombre: valor("#dmnNombre"), contacto: valor("#dmnContacto"), telefono: valor("#dmnTelefono"), correo: editando?.correo || "", notas: valor("#dmnNotas"), diasCredito: valor("#dmnDias") };

        if (!cuerpo.nombre) return avisarError("Escribe el nombre del proveedor.");

        const boton = capa.querySelector("#dmnGuardar");
        boton.disabled = true;

        try {
            const r = await pedir(editando ? `/proveedores/${editando.id}` : "/proveedores", { method: editando ? "PUT" : "POST", body: JSON.stringify(cuerpo) });
            if (!r?.proveedor) throw new Error(r?.error || "No se pudo guardar.");
            await cargarProveedores();
        } catch (error) {
            boton.disabled = false;
            avisarError(error.message || "No se pudo guardar.");
        }
    }

    // Doble toque para confirmar: se da de baja (se puede reactivar desde la computadora).
    async function quitar() {
        const boton = capa.querySelector("#dmnBaja");

        if (boton.dataset.seguro !== "1") {
            boton.dataset.seguro = "1";
            boton.textContent = "Toca otra vez para quitarlo";
            return;
        }

        try {
            const r = await pedir(`/proveedores/${editando.id}`, { method: "DELETE" });
            if (r?.error) throw new Error(r.error);
            await cargarProveedores();
        } catch (error) {
            avisarError(error.message || "No se pudo quitar.");
        }
    }

    // ------------------------------------------------------------------
    // Tu prueba
    // ------------------------------------------------------------------
    // Estado para la franja del Inicio; null si el negocio no esta en prueba.
    window.estadoPruebaDueno = async function () {
        try {
            const r = await pedir("/prueba-piloto/estado");
            prueba = r?.esPiloto ? r : null;
        } catch (error) { prueba = null; }
        return prueba;
    };

    window.abrirPruebaDueno = async function () {
        vista = "prueba";
        calificacion = 0;
        marco("Tu prueba", `<p class="dmn-nota">Cargando…</p>`);
        await window.estadoPruebaDueno();
        pintarPrueba();
    };

    function pintarPrueba() {
        const p = prueba;
        if (!p) { marco("Tu prueba", `<p class="dmn-nota">No se pudo cargar. Revisa tu internet.</p>`); return; }

        const cuota = p.cuota || 200;

        if (p.fase === "suscrito") {
            marco("Tu suscripción", `<section class="dmn-tarjeta"><strong>Activa</strong><p>Tu cuota es de $${cuota} al mes${p.fechaFinTexto ? ` y el siguiente cobro es el ${esc(p.fechaFinTexto)}` : ""}.</p></section>`);
            return;
        }

        const vencida = p.fase === "gracia" || p.fase === "vencida";

        marco("Tu prueba", `
            <section class="dmn-tarjeta">
                <strong>${vencida ? "Prueba terminada" : `${p.diasRestantes} día${p.diasRestantes === 1 ? "" : "s"} restante${p.diasRestantes === 1 ? "" : "s"}`}</strong>
                ${vencida ? "" : `<div class="dmn-barra" aria-hidden="true"><i style="width:${Math.max(2, Number(p.progreso) || 0)}%"></i></div>`}
                <p>${vencida ? "Tus datos siguen guardados. Si quieres seguir, activa tu suscripción." : `Termina el ${esc(p.fechaFinTexto || "")}. Es sin costo y no necesitas tarjeta. Si decides seguir, son $${cuota} al mes y no se cobra nada antes de esa fecha.`}</p>
            </section>
            ${p.encuestaRespondida ? `<p class="dmn-nota">Gracias por tus comentarios.</p>` : `
            <section class="dmn-tarjeta">
                <h3>Cuéntanos cómo te ha ido</h3>
                <div class="dmn-estrellas">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-estrella="${n}" aria-label="${n} de 5">&#9733;</button>`).join("")}</div>
                <textarea class="dmn-campo" id="dmnLoMejor" rows="2" maxlength="1000" placeholder="¿Qué es lo que más te ha servido?"></textarea>
                <textarea class="dmn-campo" id="dmnFalta" rows="2" maxlength="1000" placeholder="¿Qué te falta o qué te estorba?"></textarea>
                <label class="dmn-casilla"><input type="checkbox" id="dmnSeguiria"> Creo que sí seguiría usando Nexo</label>
                <button type="button" class="dmn-secundario" id="dmnEnviar">Enviar</button>
            </section>`}
            <p class="dmn-error" id="dmnError" hidden></p>
            <button type="button" class="dmn-principal" id="dmnSeguir">Quiero seguir ($${cuota} al mes)</button>
            ${p.decision === "no_por_ahora" ? "" : `<button type="button" class="dmn-secundario" id="dmnNo">No por ahora</button>`}
            <p class="dmn-nota">Los $${cuota} cubren el servidor, la base de datos, Nexo IA y tus fotos. Cancelas cuando quieras.</p>`);

        capa.querySelectorAll("[data-estrella]").forEach(b => b.addEventListener("click", () => {
            calificacion = Number(b.dataset.estrella);
            capa.querySelectorAll("[data-estrella]").forEach(x => x.classList.toggle("puesta", Number(x.dataset.estrella) <= calificacion));
        }));
        capa.querySelector("#dmnEnviar")?.addEventListener("click", enviarEncuesta);
        capa.querySelector("#dmnSeguir").addEventListener("click", () => decidir("seguir"));
        capa.querySelector("#dmnNo")?.addEventListener("click", () => decidir("no_por_ahora"));
    }

    async function enviarEncuesta() {
        if (!calificacion) return avisarError("Toca las estrellas para calificar.");

        try {
            const r = await pedir("/prueba-piloto/encuesta", { method: "POST", body: JSON.stringify({ calificacion, loMejor: capa.querySelector("#dmnLoMejor").value, loQueFalta: capa.querySelector("#dmnFalta").value, seguiria: capa.querySelector("#dmnSeguiria").checked }) });
            if (!r?.ok) throw new Error(r?.error || "No se pudo enviar.");
            prueba.encuestaRespondida = true;
            pintarPrueba();
        } catch (error) {
            avisarError(error.message || "No se pudo enviar.");
        }
    }

    async function decidir(decision) {
        try {
            const r = await pedir("/prueba-piloto/decision", { method: "POST", body: JSON.stringify({ decision }) });
            if (!r?.ok) throw new Error(r?.error || "No se pudo completar.");
            if (decision === "seguir" && r.url) { window.location.href = r.url; return; }
            prueba.decision = "no_por_ahora";
            pintarPrueba();
        } catch (error) {
            avisarError(error.message || "No se pudo completar.");
        }
    }
})();
