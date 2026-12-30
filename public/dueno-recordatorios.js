/* Recordatorios en el celular (Mas -> Recordatorios). Son los mismos que ves en la campanita del POS de la computadora: viven en el servidor
   (recordatorios-server.js). A su hora llega una notificacion al celular (push) y al tocarla se abre esta pantalla. */
(function () {
    const esc = valor => (typeof escaparDueno === "function" ? escaparDueno(valor) : String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
    const aviso = texto => { if (typeof mostrarToastDueno === "function") mostrarToastDueno(texto); };
    const hoyISO = (fecha = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(fecha);
    const REPITE = { diaria: "Cada día", semanal: "Cada semana", mensual: "Cada mes" };

    let lista = [];
    let hechos = [];
    let error = "";
    let posponiendo = null;
    let verHechos = false;

    const api = (ruta, metodo = "GET", cuerpo) => fetchAutenticado(ruta, cuerpo === undefined ? { method: metodo } : { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    const contenedor = () => (typeof contenidoGestion === "function" ? contenidoGestion() : document.getElementById("duenoMasSubpantallaContenido"));

    function hora12(r) {
        const [h, m] = String(r.hora || "09:00").split(":").map(Number);
        return ((h % 12) || 12) + ":" + String(m).padStart(2, "0") + " " + (h >= 12 ? "pm" : "am");
    }

    function clasificar(r) {
        const hoy = hoyISO();
        const t = new Date(r.aviso_en).getTime();
        const dias = Math.round((new Date(r.fecha + "T12:00:00") - new Date(hoy + "T12:00:00")) / 86400000);
        if (dias < 0) return { grupo: "atrasados", texto: `Atrasado ${-dias} día${dias === -1 ? "" : "s"} · ${hora12(r)}` };
        if (t <= Date.now()) return { grupo: "atrasados", texto: `Ya es la hora · ${hora12(r)}` };
        if (dias === 0) return { grupo: "hoy", texto: `Hoy · ${hora12(r)}` };
        if (dias === 1) return { grupo: "proximos", texto: `Mañana · ${hora12(r)}` };
        return { grupo: "proximos", texto: `${new Date(r.fecha + "T12:00:00").toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" })} · ${hora12(r)}` };
    }

    function tarjeta(r) {
        const { grupo, texto } = clasificar(r);
        const abierto = posponiendo === r.id;
        return `<article class="dre-card dre-${grupo}">
            <div class="dre-titulo"><b>${esc(r.titulo)}</b>
                <small>${esc(texto)}</small>
                <div class="dre-chips">${r.prioridad === "Alta" ? '<em class="dre-alta">Importante</em>' : ""}${REPITE[r.repite] ? `<em>🔁 ${REPITE[r.repite]}</em>` : ""}</div>
            </div>
            <div class="dre-acciones">
                <button type="button" class="dre-ok" onclick="accionRecordatorioDueno(${r.id}, 'hecho')">✓ Hecho</button>
                <button type="button" onclick="accionRecordatorioDueno(${r.id}, 'menu')">Posponer</button>
                <button type="button" class="dre-quitar" onclick="accionRecordatorioDueno(${r.id}, 'quitar')" aria-label="Quitar">🗑</button>
            </div>
            ${abierto ? `<div class="dre-posponer"><span>Avisarme otra vez:</span>
                <button type="button" onclick="accionRecordatorioDueno(${r.id}, 'posponer', 60)">En 1 hora</button>
                <button type="button" onclick="accionRecordatorioDueno(${r.id}, 'posponer', 180)">En 3 horas</button>
                <button type="button" onclick="accionRecordatorioDueno(${r.id}, 'manana')">Mañana</button></div>` : ""}
        </article>`;
    }

    function seccion(titulo, items, clase) {
        return items.length ? `<section class="dre-seccion"><h3 class="${clase}">${titulo} <b>${items.length}</b></h3>${items.map(tarjeta).join("")}</section>` : "";
    }

    function pintar() {
        const cont = contenedor();
        if (!cont) return;
        if (error) { cont.innerHTML = `<div class="vacio">${esc(error)}</div>`; return; }

        const grupos = { atrasados: [], hoy: [], proximos: [] };
        lista.forEach(r => grupos[clasificar(r).grupo].push(r));

        const cuerpo = seccion("Atrasados", grupos.atrasados, "dre-rojo") + seccion("Hoy", grupos.hoy, "dre-azul") + seccion("Próximos", grupos.proximos, "dre-gris");
        const hechosHtml = hechos.length
            ? `<button type="button" class="dre-ver-hechos" onclick="verHechosRecordatoriosDueno()">${verHechos ? "Ocultar" : "Ver"} hechos de esta semana (${hechos.length})</button>${verHechos ? `<div class="dre-hechos">${hechos.map(r => `<div><s>${esc(r.titulo)}</s></div>`).join("")}</div>` : ""}`
            : "";

        cont.innerHTML = `<div class="dre">
            <button type="button" class="dre-nuevo" onclick="nuevoRecordatorioDueno()">+ Nuevo recordatorio</button>
            ${cuerpo || `<div class="dre-vacio"><div>🔔</div><b>Todo al día</b><p>Crea un recordatorio y te llegará una notificación a su hora, aquí y en la computadora.</p></div>`}
            ${hechosHtml}
        </div>`;
    }

    async function cargar() {
        try {
            const r = await api("/recordatorios");
            lista = r.pendientes || [];
            hechos = r.hechos || [];
            error = "";
        } catch (e) {
            lista = [];
            hechos = [];
            error = (e && e.message) || "No se pudieron abrir los recordatorios.";
        }
    }

    window.renderSubpantallaRecordatorios = async function () {
        posponiendo = null;
        if (typeof cargandoGestion === "function") cargandoGestion();
        await cargar();
        pintar();
    };

    window.verHechosRecordatoriosDueno = function () { verHechos = !verHechos; pintar(); };

    window.accionRecordatorioDueno = async function (id, accion, minutos) {
        try {
            if (accion === "menu") { posponiendo = posponiendo === id ? null : id; pintar(); return; }
            posponiendo = null;
            if (accion === "hecho") await api(`/recordatorios/${id}/completar`, "PUT");
            else if (accion === "posponer") await api(`/recordatorios/${id}/posponer`, "PUT", { minutos });
            else if (accion === "manana") await api(`/recordatorios/${id}/posponer`, "PUT", { opcion: "manana" });
            else if (accion === "quitar") {
                if (!await nexoConfirmar("¿Quitar este recordatorio?")) return;
                await api(`/recordatorios/${id}`, "DELETE");
            }
            if (accion === "posponer" || accion === "manana") aviso("Te lo vuelvo a recordar.");
            await cargar();
            pintar();
        } catch (e) {
            aviso((e && e.message) || "No se pudo completar.");
        }
    };

    window.nuevoRecordatorioDueno = function () {
        const fondo = document.createElement("div");
        fondo.className = "dre-fondo";
        const proxima = new Date(Date.now() + 3600000);
        const hora = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hour12: false }).format(proxima);
        fondo.innerHTML = `<div class="dre-hoja" role="dialog" aria-label="Nuevo recordatorio">
            <h3>Nuevo recordatorio</h3>
            <label>¿Qué te recuerdo?<input id="dreTitulo" type="text" maxlength="200" placeholder="Ej. llamar al proveedor Truper"></label>
            <div class="dre-dos"><label>Fecha<input id="dreFecha" type="date" value="${hoyISO(proxima)}"></label>
            <label>Hora<input id="dreHora" type="time" value="${esc(hora)}"></label></div>
            <div class="dre-dos"><label>Prioridad<select id="drePrioridad"><option>Media</option><option>Alta</option><option>Baja</option></select></label>
            <label>Repetir<select id="dreRepite"><option value="ninguna">No repetir</option><option value="diaria">Cada día</option><option value="semanal">Cada semana</option><option value="mensual">Cada mes</option></select></label></div>
            <div class="dre-botones"><button type="button" data-acc="cancelar">Cancelar</button><button type="button" class="dre-ok" data-acc="guardar">Guardar</button></div>
        </div>`;

        fondo.addEventListener("click", async e => {
            const acc = e.target.dataset && e.target.dataset.acc;
            if (e.target === fondo || acc === "cancelar") { fondo.remove(); return; }
            if (acc !== "guardar") return;

            const titulo = fondo.querySelector("#dreTitulo").value.trim();
            const fecha = fondo.querySelector("#dreFecha").value;
            const hora = fondo.querySelector("#dreHora").value;
            if (!titulo) { aviso("Escribe qué quieres recordar."); return; }
            if (!fecha || !hora) { aviso("Elige la fecha y la hora."); return; }

            e.target.disabled = true;
            try {
                await api("/recordatorios", "POST", { titulo, fecha, hora, prioridad: fondo.querySelector("#drePrioridad").value, repite: fondo.querySelector("#dreRepite").value });
                fondo.remove();
                aviso("Listo, te aviso a su hora.");
                await cargar();
                pintar();
            } catch (err) {
                e.target.disabled = false;
                aviso((err && err.message) || "No se pudo guardar.");
            }
        });

        document.body.appendChild(fondo);
        setTimeout(() => fondo.querySelector("#dreTitulo").focus(), 80);
    };
})();
