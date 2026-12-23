/* Candado de recargas (computadora y celular; ver recargas-control.js en el servidor). Viene apagado.
   firmar(datos) regresa { pase } (o null si se cancela): apagado no muestra nada; con equipo pide quien y su NIP; sin equipo solo
   pide el NIP del dueño cuando el numero esta restringido. preguntar() ofrece prenderlo la primera vez.
   El boton con data-rq-panel abre lo del dueño: prender o apagar, lo de hoy por persona y los numeros restringidos. */
(function () {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const pesos = n => `$${Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const estilo = document.createElement("style");
    estilo.textContent = `.rq-capa{position:fixed;inset:0;z-index:2147482600;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(3,10,26,.72)}
.rq-hoja{box-sizing:border-box;width:min(460px,100%);max-height:100%;overflow-y:auto;padding:22px;border-radius:24px;background:#fff;color:#0f172a;text-align:center}
.rq-hoja h2{margin:0 0 4px;font-size:22px;color:#0f172a}
.rq-hoja h3{margin:16px 0 8px;font-size:12.5px;letter-spacing:.05em;text-transform:uppercase;color:#64748b;text-align:left}
.rq-hoja p{margin:0 0 12px;color:#64748b;font-size:14px}
.rq-quienes{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}
.rq-hoja button{margin:0;padding:12px;border:0;border-radius:14px;background:#eef2f7;color:#0f172a;font-size:15px;font-weight:800;cursor:pointer;box-shadow:none;min-height:0}
.rq-hoja button.rq-persona{display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 6px;font-size:13.5px}
.rq-foto{display:grid;place-items:center;width:58px;height:58px;overflow:hidden;border-radius:50%;background:linear-gradient(145deg,#2563ff,#14b8a6);color:#fff;font-size:22px;font-weight:800}
.rq-foto img{width:100%;height:100%;object-fit:cover}
.rq-hoja input{box-sizing:border-box;width:100%;margin:0 0 10px;padding:13px;border:1px solid #cbd5e1;border-radius:13px;background:#fff;color:#0f172a;font-size:18px;text-align:center}
.rq-hoja .rq-error{margin:0 0 10px;color:#b91c1c;font-weight:700}
.rq-fila{display:flex;gap:8px;margin-top:6px}
.rq-check{display:flex;gap:8px;align-items:flex-start;margin:8px 0;font-size:14px;text-align:left}
.rq-check input{width:auto;margin:3px 0 0}
.rq-lista{margin:8px 0 14px;padding-left:20px;text-align:left;font-size:14.5px;line-height:1.45}
.rq-lista li{margin-bottom:6px}
.rq-fila>button{flex:1}
.rq-hoja button.rq-si{background:#2563ff;color:#fff}
.rq-cuenta{display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;padding:11px 14px;border:1px solid #e2e8f0;border-radius:14px;text-align:left}
.rq-cuenta small{display:block;color:#64748b;font-size:12px}
.rq-cuenta strong{font-size:18px;white-space:nowrap}
.rq-cuenta button{padding:6px 10px;font-size:13px}
.rq-boton{width:100%;margin:10px 0 0;padding:11px;border:1px solid currentColor;border-radius:12px;background:transparent;color:inherit;font-size:14px;font-weight:700;cursor:pointer;box-shadow:none}
html:not(.rq-admin) [data-rq-panel]{display:none!important}
html:not(.rq-activo) [data-rq-turno]{display:none!important}
.rq-turno{margin-top:8px}
.rq-resumen{margin:6px 0 12px;padding:14px;border-radius:16px;background:#eef2f7;text-align:center}
.rq-resumen strong{display:block;font-size:30px;color:#0f172a}
.rq-resumen small{color:#64748b}
.rq-bien{color:#15803d;font-weight:800}
.rq-mal{color:#b91c1c;font-weight:800}
html.rq-control :is(.rc-gana,.rc-mini-verde,.drc-gana,.drc-ganas){display:none!important}
:is(html,body).oscuro .rq-hoja{background:#111a2c;color:#f1f5f9;color-scheme:dark}
:is(html,body).oscuro .rq-hoja h2{color:#f1f5f9}
:is(html,body).oscuro .rq-hoja :is(p,h3,small){color:#94a3b8}
:is(html,body).oscuro .rq-hoja button{background:#243049;color:#f1f5f9}
:is(html,body).oscuro .rq-hoja button.rq-si{background:#2563ff;color:#fff}
:is(html,body).oscuro .rq-hoja input{border-color:#33415c;background:#0f172a;color:#f1f5f9}
:is(html,body).oscuro .rq-cuenta{border-color:#2a3852}
:is(html,body).oscuro .rq-hoja .rq-error{color:#fca5a5}
:is(html,body).oscuro .rq-resumen{background:#1b2740}
:is(html,body).oscuro .rq-resumen strong{color:#f1f5f9}
:is(html,body).oscuro .rq-bien{color:#4ade80}
:is(html,body).oscuro .rq-mal{color:#fca5a5}`;
    document.head.appendChild(estilo);

    let pedir = null;
    let control = { activo: false };

    const post = (ruta, cuerpo) => pedir(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });

    const textoBoton = () => control.activo ? "¿Quién ha recargado?" : "Seguridad de recargas";

    async function cargar(comoPedir) {
        if (comoPedir) pedir = comoPedir;
        try { control = await pedir("/recargas/control"); } catch (error) { control = { activo: false }; }
        document.documentElement.classList.toggle("rq-control", Boolean(control.activo && control.equipo));
        document.documentElement.classList.toggle("rq-admin", Boolean(control.puedeConfigurar && !control.yo));
        document.documentElement.classList.toggle("rq-activo", Boolean(control.activo));
        document.querySelectorAll("[data-rq-panel]").forEach(b => { b.textContent = textoBoton(); });
        return control;
    }

    // Capa propia: lo que se teclea aqui no llega a los atajos de la pantalla de atras.
    function capa(alCerrar) {
        const c = document.createElement("div");
        c.className = "rq-capa";
        c.innerHTML = `<div class="rq-hoja" role="dialog" aria-modal="true"></div>`;
        ["keydown", "keypress", "keyup"].forEach(t => c.addEventListener(t, e => { e.stopPropagation(); if (t === "keydown" && e.key === "Escape") alCerrar(); }));
        document.body.appendChild(c);
        return { c, hoja: c.firstChild };
    }

    const campoNip = (nombre, texto) => `<input name="${nombre}" type="password" inputmode="numeric" maxlength="12" placeholder="${texto}" autocomplete="off">`;

    async function firmar(datos) {
        if (!pedir) return { pase: null };
        await cargar();
        if (!control.activo) return { pase: null };
        if (!control.equipo) {
            // Sin perfiles: pasa directo, salvo que el numero este restringido.
            try { return { pase: (await post("/recargas/autorizar", datos)).pase }; }
            catch (error) {
                if (error.datos?.total) { alert(error.message || "Este número está restringido. Solo el dueño puede recargarlo."); return null; }
                if (!error.datos?.bloqueado) { alert(error.message || "No se pudo. Revisa tu internet."); return null; }
            }
        }

        return new Promise(resolver => {
            const terminar = valor => { c.remove(); resolver(valor); };
            const { c, hoja } = capa(() => terminar(null));
            const resumen = `${esc(datos.compania || "")} · ${pesos(datos.monto)} · ${esc(datos.numero)}`;

            const elegir = () => {
                hoja.innerHTML = `<h2>¿Quién hace la ${datos.tipo === "recarga" ? "recarga" : "operación"}?</h2><p>${resumen}</p>
                    <div class="rq-quienes">${control.quienes.map(m => `<button type="button" class="rq-persona" data-quien="${m.id}"><span class="rq-foto">${m.foto ? `<img src="${esc(m.foto)}" alt="">` : esc(String(m.nombre).charAt(0).toUpperCase())}</span>${esc(m.nombre)}</button>`).join("")}
                    <button type="button" class="rq-persona" data-quien="dueno"><span class="rq-foto">★</span>Soy el dueño</button></div>
                    <div class="rq-fila"><button type="button" data-cancelar>Cancelar</button></div>`;
                hoja.querySelectorAll("[data-quien]").forEach(b => b.addEventListener("click", () => nip(b.dataset.quien)));
                hoja.querySelector("[data-cancelar]").addEventListener("click", () => terminar(null));
            };

            const nip = quien => {
                const persona = control.quienes.find(m => String(m.id) === String(quien));
                hoja.innerHTML = `<h2>${esc(persona ? persona.nombre : "Dueño")}</h2><p>${resumen}</p>
                    <form>${control.soloRecargas ? `<label class="rq-check"><input type="checkbox" name="personal"> Es para mí o mi familia (lo pago yo después)</label>` : ""}${campoNip("nip", "Tu NIP")}<div data-extra></div><p class="rq-error" hidden></p>
                    <div class="rq-fila"><button type="button" data-atras>${control.yo ? "Cancelar" : "Atrás"}</button><button type="submit" class="rq-si">Confirmar</button></div></form>`;
                const forma = hoja.querySelector("form"), aviso = hoja.querySelector(".rq-error");
                hoja.querySelector("[data-atras]").addEventListener("click", () => control.yo ? terminar(null) : elegir());
                forma.elements.nip.focus();
                forma.addEventListener("submit", async e => {
                    e.preventDefault();
                    const boton = forma.querySelector(".rq-si");
                    boton.disabled = true;
                    aviso.hidden = true;
                    try {
                        const r = await post("/recargas/autorizar", { ...datos, quien, nip: forma.elements.nip.value, autorizacion: forma.elements.autorizacion?.value || "", personal: Boolean(forma.elements.personal?.checked) });
                        terminar({ pase: r.pase });
                    } catch (error) {
                        boton.disabled = false;
                        aviso.textContent = error.message || "No se pudo. Revisa tu internet.";
                        aviso.hidden = false;
                        if (error.datos?.bloqueado && !error.datos?.total && !forma.elements.autorizacion) {
                            hoja.querySelector("[data-extra]").innerHTML = campoNip("autorizacion", "NIP del dueño o encargado");
                            forma.elements.autorizacion.focus();
                        }
                    }
                });
            };

            const restringido = () => {
                hoja.innerHTML = `<h2>Número restringido</h2><p>${resumen}</p>
                    <form>${campoNip("autorizacion", "NIP del dueño")}<p class="rq-error" hidden></p>
                    <div class="rq-fila"><button type="button" data-atras>Cancelar</button><button type="submit" class="rq-si">Autorizar</button></div></form>`;
                const forma = hoja.querySelector("form"), aviso = hoja.querySelector(".rq-error");
                hoja.querySelector("[data-atras]").addEventListener("click", () => terminar(null));
                forma.elements.autorizacion.focus();
                forma.addEventListener("submit", async e => {
                    e.preventDefault();
                    try { terminar({ pase: (await post("/recargas/autorizar", { ...datos, autorizacion: forma.elements.autorizacion.value })).pase }); }
                    catch (error) { aviso.textContent = error.message || "No se pudo."; aviso.hidden = false; }
                });
            };

            if (!control.equipo) restringido(); else if (control.yo) nip(control.yo); else elegir();
        });
    }

    const EXPLICACION = `<ul class="rq-lista">
        <li>Los celulares de tus empleados quedan <b>bloqueados</b> desde que los escriben en su formulario. Ningún NIP los autoriza: solo tú, entrando como dueño.</li>
        <li>Puedes agregar otros números (familia, pareja, amigos). Si quieres, uno puede pasar con el NIP del dueño o del encargado.</li>
        <li>Te llega un aviso cuando alguien intenta, cuando se autoriza con NIP y cuando tú recargas un número bloqueado.</li>
        <li>Si tienes equipo, cada recarga pide quién la hace y su NIP.</li></ul>`;

    // La primera vez que el dueño entra a Recargas. "Ahora no" solo lo calla en este aparato; el boton sigue ahi.
    function preguntar() {
        const AHORA_NO = "nexoRecargasSeguridadDespues";
        if (!control.preguntar || document.querySelector(".rq-capa")) return;
        try { if (localStorage.getItem(AHORA_NO)) return; } catch (error) { /* sin almacenamiento */ }
        const { c, hoja } = capa(() => c.remove());
        hoja.innerHTML = `<h2>¿Quieres bloquear los números de tus empleados?</h2>${EXPLICACION}
            <div class="rq-fila"><button type="button" data-no>Ahora no</button><button type="button" class="rq-si" data-si>Sí, prenderlo</button></div>`;
        hoja.querySelector("[data-no]").addEventListener("click", () => { try { localStorage.setItem(AHORA_NO, "1"); } catch (error) { /* nada */ } c.remove(); });
        hoja.querySelector("[data-si]").addEventListener("click", () => { c.remove(); abrirPanel("encender"); });
    }

    // Cierre de turno: cada quien cierra lo suyo (con su NIP si hay equipo), dice cuanto entrega y el dueño recibe el aviso.
    function abrirTurno() {
        if (document.querySelector(".rq-capa")) return;
        const { c, hoja } = capa(() => c.remove());
        const hora = t => new Date(t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
        let quien = control.equipo ? (control.yo || null) : "caja";
        let nipPersona = "";

        const cerrarCapa = () => c.remove();

        const elegir = () => {
            hoja.innerHTML = `<h2>Cerrar mi turno</h2><p>¿Quién eres?</p>
                <div class="rq-quienes">${control.quienes.map(m => `<button type="button" class="rq-persona" data-quien="${m.id}"><span class="rq-foto">${m.foto ? `<img src="${esc(m.foto)}" alt="">` : esc(String(m.nombre).charAt(0).toUpperCase())}</span>${esc(m.nombre)}</button>`).join("")}
                <button type="button" class="rq-persona" data-quien="dueno"><span class="rq-foto">★</span>Soy el dueño</button></div>
                <div class="rq-fila"><button type="button" data-cerrar>Cancelar</button></div>`;
            hoja.querySelectorAll("[data-quien]").forEach(b => b.addEventListener("click", () => { quien = b.dataset.quien; pedirNip(); }));
            hoja.querySelector("[data-cerrar]").addEventListener("click", cerrarCapa);
        };

        const pedirNip = mensaje => {
            const persona = control.quienes?.find(m => String(m.id) === String(quien));
            hoja.innerHTML = `<h2>${esc(persona ? persona.nombre : "Dueño")}</h2><p>Pon tu NIP para ver tu turno.</p>
                <form>${campoNip("nip", "Tu NIP")}<p class="rq-error" ${mensaje ? "" : "hidden"}>${esc(mensaje || "")}</p>
                <div class="rq-fila"><button type="button" data-atras>${control.yo ? "Cancelar" : "Atrás"}</button><button type="submit" class="rq-si">Ver mi turno</button></div></form>`;
            hoja.querySelector("[data-atras]").addEventListener("click", () => control.yo ? cerrarCapa() : elegir());
            const forma = hoja.querySelector("form");
            forma.elements.nip.focus();
            forma.addEventListener("submit", e => { e.preventDefault(); nipPersona = forma.elements.nip.value; resumen(); });
        };

        const resumen = async () => {
            let d;
            try { d = await post("/recargas/turno", { accion: "ver", quien, nip: nipPersona }); }
            catch (error) { if (control.equipo) pedirNip(error.message || "No se pudo."); else { hoja.innerHTML = `<h2>No se pudo</h2><p>${esc(error.message || "Revisa tu internet.")}</p><div class="rq-fila"><button type="button" data-cerrar>Cerrar</button></div>`; hoja.querySelector("[data-cerrar]").addEventListener("click", cerrarCapa); } return; }

            if (!d.operaciones) {
                hoja.innerHTML = `<h2>${esc(d.quien)}</h2><p>No llevas operaciones en este turno.</p><div class="rq-fila"><button type="button" data-cerrar>Cerrar</button></div>`;
                hoja.querySelector("[data-cerrar]").addEventListener("click", cerrarCapa);
                return;
            }
            hoja.innerHTML = `<h2>Cerrar turno de ${esc(d.quien)}</h2><p>${d.operaciones} ${d.operaciones === 1 ? "operación" : "operaciones"} desde las ${hora(d.desde)}</p>
                <div class="rq-resumen"><small>Debes entregar</small><strong>${pesos(d.aEntregar)}</strong>${d.debePersonal ? `<small>Aparte, lo tuyo por pagar: ${pesos(d.debePersonal)}</small>` : ""}</div>
                <form><input name="contado" inputmode="decimal" placeholder="¿Cuánto entregas? (opcional)"><input name="nota" maxlength="200" placeholder="Nota (opcional)"><p class="rq-error" hidden></p>
                <div class="rq-fila"><button type="button" data-cerrar>Ahora no</button><button type="submit" class="rq-si">Cerrar turno</button></div></form>`;
            hoja.querySelector("[data-cerrar]").addEventListener("click", cerrarCapa);
            const forma = hoja.querySelector("form"), aviso = hoja.querySelector(".rq-error");
            forma.addEventListener("submit", async e => {
                e.preventDefault();
                const boton = forma.querySelector(".rq-si");
                boton.disabled = true;
                aviso.hidden = true;
                try {
                    const r = await post("/recargas/turno", { accion: "cerrar", quien, nip: nipPersona, contado: forma.elements.contado.value.replace(/[$,\s]/g, ""), nota: forma.elements.nota.value });
                    const detalle = r.diferencia === null ? "No dijiste cuánto entregaste." : r.diferencia === 0 ? `<span class="rq-bien">Entregaste lo justo.</span>` : r.diferencia < 0 ? `<span class="rq-mal">Faltan ${pesos(-r.diferencia)}.</span>` : `<span class="rq-bien">Sobran ${pesos(r.diferencia)}.</span>`;
                    hoja.innerHTML = `<h2>Turno cerrado</h2><p>${r.operaciones} operaciones · debías entregar ${pesos(r.aEntregar)}</p><p>${detalle}</p><p>Le avisamos al dueño.</p><div class="rq-fila"><button type="button" class="rq-si" data-cerrar>Listo</button></div>`;
                    hoja.querySelector("[data-cerrar]").addEventListener("click", cerrarCapa);
                } catch (error) {
                    boton.disabled = false;
                    aviso.textContent = error.message || "No se pudo. Revisa tu internet.";
                    aviso.hidden = false;
                }
            });
        };

        if (!control.equipo) resumen(); else if (control.yo) pedirNip(); else elegir();
    }

    function abrirPanel(alEntrar) {
        const { c, hoja } = capa(() => c.remove());
        let nipDueno = "";

        const pedirNip = mensaje => {
            hoja.innerHTML = `<h2>Solo el dueño</h2><p>Pon tu NIP para ver la seguridad de recargas.</p>
                <form>${campoNip("nip", "NIP del dueño")}<p class="rq-error" ${mensaje ? "" : "hidden"}>${esc(mensaje || "")}</p>
                <div class="rq-fila"><button type="button" data-cerrar>Cerrar</button><button type="submit" class="rq-si">Entrar</button></div></form>`;
            hoja.querySelector("[data-cerrar]").addEventListener("click", () => c.remove());
            hoja.querySelector("input").focus();
            hoja.querySelector("form").addEventListener("submit", e => { e.preventDefault(); nipDueno = e.target.elements.nip.value; ver(alEntrar ? { accion: alEntrar } : undefined); });
        };

        const ver = async cambio => {
            let d;
            try { d = await post("/recargas/panel", { nip: nipDueno, ...(cambio || {}) }); } catch (error) { pedirNip(error.message); return; }

            const porPersona = new Map();
            d.movimientos.forEach(m => porPersona.set(m.quien, [...(porPersona.get(m.quien) || []), m]));
            const hora = t => new Date(t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });

            await cargar();
            const fechaCorta = t => new Date(t).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
            const diferenciaTexto = f => f.contado === null ? "no contó" : f.diferencia === 0 ? "justo" : f.diferencia < 0 ? `faltan ${pesos(-f.diferencia)}` : `sobran ${pesos(f.diferencia)}`;
            const turnosHtml = d.turnos ? `<h3>Turnos</h3>
                ${d.turnos.abiertos.length ? d.turnos.abiertos.map(t => `<div class="rq-cuenta"><span><b>${esc(t.quien)}</b><small>Sin cerrar · ${t.operaciones} ${t.operaciones === 1 ? "operación" : "operaciones"} desde ${fechaCorta(t.desde)}</small></span><strong>${pesos(t.aEntregar)}</strong></div>`).join("") : `<p>Nadie tiene operaciones sin cerrar.</p>`}
                ${d.turnos.cierres.length ? `<p>Últimos cierres</p>` + d.turnos.cierres.map(f => `<div class="rq-cuenta"><span><b>${esc(f.quien)}</b><small>${fechaCorta(f.hasta)} · ${f.operaciones} ops · ${diferenciaTexto(f)}${f.nota ? ` · ${esc(f.nota)}` : ""}</small></span><strong class="${f.diferencia !== null && f.diferencia < 0 ? "rq-mal" : ""}">${pesos(f.contado === null ? f.vendido : f.contado)}</strong></div>`).join("") : ""}` : "";
            const saldoHtml = `<h3>Aviso de saldo bajo</h3><p>Te avisamos en el celular cuando tu saldo de recargas baje de este monto (0 lo apaga).</p>
                <form data-saldo><input name="minimo" inputmode="decimal" value="${esc(String(d.saldoMinimo ?? 300))}" aria-label="Saldo mínimo"><div class="rq-fila"><button type="submit" class="rq-si">Guardar</button></div></form>`;
            const personasHtml = `<h3>Celulares solo para recargar</h3><p>Para tu familia o quien te ayuda: escanean el código, hacen su perfil y tú los apruebas. No ven ventas ni inventario.</p>
                ${d.qr ? `<div style="max-width:220px;margin:0 auto 6px">${d.qr.qrSvg}</div><p>Que lo escaneen con la cámara de su celular. Luego vuelve a entrar aquí para aprobarlos.</p>` : `<button type="button" class="rq-boton" data-qr>Mostrar el código QR</button>`}
                ${(d.soloRecargas || []).map(p => p.estado === "pendiente"
                    ? `<div class="rq-cuenta"><span><b>${esc(p.nombre)}</b><small>${esc(p.telefono)} · quiere entrar</small></span><span><button type="button" data-aprobar="${p.id}">Aprobar</button> <button type="button" data-baja="${p.id}">No</button></span></div>`
                    : `<div class="rq-cuenta"><span><b>${esc(p.nombre)}</b><small>${p.tope_diario ? `Tope ${pesos(p.tope_diario)} al día` : "Sin tope"}</small></span><span><button type="button" data-tope="${p.id}" data-actual="${p.tope_diario}">Tope</button> <button type="button" data-baja="${p.id}">Quitar</button></span></div>`).join("")}
                ${(d.deudas || []).length ? `<h3>Lo personal que deben</h3>` + d.deudas.map(x => `<div class="rq-cuenta"><span><b>${esc(x.quien)}</b><small>${x.operaciones} ${x.operaciones === 1 ? "operación" : "operaciones"}</small></span><span><strong>${pesos(x.total)}</strong> <button type="button" data-pagado="${x.miembroId}">Ya pagó</button></span></div>`).join("") : ""}`;
            const ligarPersonas = () => {
                hoja.querySelector("[data-qr]")?.addEventListener("click", () => ver({ accion: "qr" }));
                hoja.querySelectorAll("[data-aprobar]").forEach(b => b.addEventListener("click", () => ver({ accion: "aprobar", miembro: b.dataset.aprobar })));
                hoja.querySelectorAll("[data-baja]").forEach(b => b.addEventListener("click", () => { if (confirm("¿Quitarle el acceso?")) ver({ accion: "baja", miembro: b.dataset.baja }); }));
                hoja.querySelectorAll("[data-tope]").forEach(b => b.addEventListener("click", () => { const v = prompt("Tope por día (0 = sin tope)", b.dataset.actual); if (v !== null) ver({ accion: "tope", miembro: b.dataset.tope, tope: v.replace(/[$,\s]/g, "") }); }));
                hoja.querySelectorAll("[data-pagado]").forEach(b => b.addEventListener("click", () => { if (confirm("¿Ya te pagó todo lo personal?")) ver({ accion: "pagado", miembro: b.dataset.pagado }); }));
            };
            const ligarSaldo = () => hoja.querySelector("[data-saldo]")?.addEventListener("submit", e => { e.preventDefault(); ver({ accion: "saldo_minimo", minimo: e.target.elements.minimo.value.replace(/[$,\s]/g, "") }); });
            if (!d.activo) {
                hoja.innerHTML = `<h2>Seguridad de recargas</h2>${EXPLICACION}<p><b>Ahora está apagada.</b></p>${personasHtml}${saldoHtml}
                    <div class="rq-fila"><button type="button" data-cerrar>Cerrar</button><button type="button" class="rq-si" data-encender>Prender</button></div>`;
                ligarSaldo();
                ligarPersonas();
                hoja.querySelector("[data-cerrar]").addEventListener("click", () => c.remove());
                hoja.querySelector("[data-encender]").addEventListener("click", () => ver({ accion: "encender" }));
                return;
            }

            hoja.innerHTML = `<h2>Hoy</h2><p>Lo que debe entregar cada quien${d.movimientos.some(m => m.modo === "demostracion") ? " (incluye práctica)" : ""}.</p>
                ${[...porPersona].map(([quien, lista]) => `<details><summary class="rq-cuenta"><span><b>${esc(quien)}</b><small>${lista.length} ${lista.length === 1 ? "operación" : "operaciones"} · tocar para ver</small></span><strong>${pesos(lista.reduce((s, m) => s + m.monto, 0))}</strong></summary>
                    ${lista.map(m => `<div class="rq-cuenta"><span><b>${esc(m.compania)} · ${esc(m.numero)}</b><small>${hora(m.created_at)} · ${esc(m.origen)}${m.autorizo ? ` · autorizó ${esc(m.autorizo)}` : ""}${m.modo === "demostracion" ? " · práctica" : ""}${m.personal ? " · personal" : ""}</small></span><strong>${pesos(m.monto)}</strong></div>`).join("")}</details>`).join("") || "<p>Todavía no hay movimientos hoy.</p>"}
                ${turnosHtml}
                ${personasHtml}
                ${saldoHtml}
                <h3>Números restringidos</h3>
                <p>Los celulares del equipo ya están restringidos: solo tú los puedes recargar. Agrega otros (familia, pareja).</p>
                ${d.bloqueados.map(b => `<div class="rq-cuenta"><span><b>${esc(b.numero)}</b><small>${esc(b.nota)} · ${b.con_nip ? "pasa con NIP" : "solo el dueño"}</small></span><button type="button" data-quitar="${esc(b.numero)}">Quitar</button></div>`).join("")}
                <form data-restringir><input name="numero" inputmode="tel" maxlength="10" placeholder="Número (10 dígitos)"><input name="nota" maxlength="60" placeholder="De quién es">
                <label class="rq-check"><input type="checkbox" name="conNip"> Dejar que pase con el NIP del dueño o del encargado</label>
                <div class="rq-fila"><button type="button" data-cerrar>Cerrar</button><button type="submit" class="rq-si">Restringir</button></div></form>
                <button type="button" class="rq-boton" data-apagar>Apagar la seguridad de recargas</button>`;
            hoja.querySelector("[data-apagar]").addEventListener("click", () => ver({ accion: "apagar" }));
            hoja.querySelector("[data-cerrar]").addEventListener("click", () => c.remove());
            hoja.querySelectorAll("[data-quitar]").forEach(b => b.addEventListener("click", () => ver({ accion: "desbloquear", numero: b.dataset.quitar })));
            ligarSaldo();
            ligarPersonas();
            hoja.querySelector("[data-restringir]").addEventListener("submit", e => {
                e.preventDefault();
                const numero = e.target.elements.numero.value.replace(/\D/g, "");
                if (numero.length === 10) ver({ accion: "bloquear", numero, nota: e.target.elements.nota.value, conNip: e.target.elements.conNip.checked });
            });
        };

        pedirNip();
    }

    document.addEventListener("click", e => {
        if (e.target.closest?.("[data-rq-panel]")) abrirPanel();
        else if (e.target.closest?.("[data-rq-turno]")) abrirTurno();
    });

    window.nexoRecargasControl = { cargar, firmar, preguntar, texto: textoBoton, activo: () => Boolean(control.activo && control.equipo) };
})();
