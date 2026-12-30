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
:is(html,body).oscuro .rq-mal{color:#fca5a5}
.rq-hoja.rq-grande{display:grid;grid-template-columns:232px minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);width:min(940px,100%);height:min(660px,100%);padding:0;overflow:hidden;text-align:left}
.rq-hoja.rq-grande :is(.rq-menu,.rq-barra,.rq-estado,.rq-qr-vacio) svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.rq-hoja.rq-grande .rq-crece{flex:1;min-width:0}
.rq-hoja.rq-grande .rq-barra{grid-column:1/-1;display:flex;align-items:center;gap:12px;padding:14px 18px;background:#0b1426;color:#fff}
.rq-hoja.rq-grande .rq-barra b{display:block;font-size:18px;color:#fff}
.rq-hoja.rq-grande .rq-menu button.rq-actual span{color:#fff}
.rq-hoja.rq-grande .rq-cuenta b{color:#0f172a}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-cuenta b{color:#f1f5f9}
.rq-hoja.rq-grande .rq-barra small{color:#9fb0cc;font-size:12.5px}
.rq-hoja.rq-grande .rq-escudo{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:#1f62c4;color:#fff}
.rq-hoja.rq-grande .rq-barra button{width:40px;height:40px;padding:0;background:rgba(255,255,255,.12);color:#fff}
.rq-hoja.rq-grande .rq-menu{display:flex;flex-direction:column;gap:4px;padding:14px 10px;border-right:1px solid #e2e8f0;background:#f6f8fc;overflow:auto}
.rq-hoja.rq-grande .rq-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:12px;background:transparent;color:#475569;font-size:14px;text-align:left}
.rq-hoja.rq-grande .rq-menu button.rq-actual{background:#1f62c4;color:#fff}
.rq-hoja.rq-grande .rq-menu button span{flex:1}
.rq-hoja.rq-grande .rq-menu em{min-width:20px;padding:1px 6px;border-radius:20px;background:#ef4444;color:#fff;font-size:12px;font-style:normal;text-align:center}
.rq-hoja.rq-grande .rq-cuerpo{padding:22px 24px 28px;overflow-y:auto}
.rq-hoja.rq-grande .rq-cuerpo h2{font-size:21px}
.rq-hoja.rq-grande .rq-cuerpo h3{margin:22px 0 8px}
.rq-hoja.rq-grande .rq-cuenta{align-items:center;gap:12px}
.rq-hoja.rq-grande .rq-cuenta b{display:block}
.rq-hoja.rq-grande details summary{list-style:none;cursor:pointer}
.rq-hoja.rq-grande details>.rq-cuenta{margin-left:28px}
.rq-hoja.rq-grande .rq-bolita{display:grid;place-items:center;width:38px;height:38px;flex:none;border-radius:50%;background:#e6eefb;color:#1f62c4;font-weight:800}
.rq-hoja.rq-grande .rq-acciones{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:8px}
.rq-hoja.rq-grande .rq-vacio{margin:0;padding:18px;border:1px dashed #cbd5e1;border-radius:14px;text-align:center}
.rq-hoja.rq-grande .rq-cifras{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.rq-hoja.rq-grande .rq-cifras div{padding:14px;border-radius:16px;background:#eef2f7}
.rq-hoja.rq-grande .rq-cifras strong{display:block;margin-top:4px;font-size:24px}
.rq-hoja.rq-grande .rq-dos{display:flex;gap:20px;align-items:center;padding:18px;border:1px solid #e2e8f0;border-radius:18px}
.rq-hoja.rq-grande .rq-caja-qr{display:flex;flex-direction:column;gap:10px;width:210px;flex:none}
.rq-hoja.rq-grande .rq-qr{display:grid;place-items:center;box-sizing:border-box;width:210px;height:210px;padding:8px;border-radius:14px;background:#fff}
.rq-hoja.rq-grande .rq-qr:not(.rq-qr-vacio) svg{width:100%;height:100%}
.rq-hoja.rq-grande .rq-qr-vacio{border:2px dashed #cbd5e1;color:#94a3b8}
.rq-hoja.rq-grande .rq-qr.rq-qr-vacio svg{width:64px;height:64px;fill:none;stroke:currentColor;stroke-width:1.5}
.rq-hoja.rq-grande .rq-pasos{margin:0;padding-left:22px;font-size:14.5px;line-height:1.5}
.rq-hoja.rq-grande .rq-pasos li{margin-bottom:12px}
.rq-hoja.rq-grande .rq-caja{display:flex;flex-direction:column;gap:10px;padding:16px;border:1px solid #e2e8f0;border-radius:18px}
.rq-hoja.rq-grande .rq-caja input:not([type=checkbox]){margin:0}
.rq-hoja.rq-grande .rq-caja .rq-check{margin:0}
.rq-hoja.rq-grande .rq-dos-campos,.rq-hoja.rq-grande .rq-montos{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.rq-hoja.rq-grande .rq-montos{grid-template-columns:repeat(4,1fr)}
.rq-hoja.rq-grande .rq-estado{display:flex;align-items:center;gap:14px;padding:16px;border-radius:18px;background:#eef2f7}
.rq-hoja.rq-grande .rq-estado.rq-on{background:#e7f7ee}
.rq-hoja.rq-grande .rq-estado b{display:block;font-size:16px}
.rq-hoja.rq-grande .rq-lista{margin-top:0}
@media (max-width:720px){
.rq-hoja.rq-grande{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr);height:100%}
.rq-hoja.rq-grande .rq-menu{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:2px;padding:6px;border-right:0;border-bottom:1px solid #e2e8f0;overflow:visible}
.rq-hoja.rq-grande .rq-menu button{position:relative;flex-direction:column;justify-content:flex-start;gap:4px;padding:8px 2px;font-size:10.5px;line-height:1.2;text-align:center}
.rq-hoja.rq-grande .rq-menu em{position:absolute;top:2px;right:6px}
.rq-hoja.rq-grande .rq-cuerpo{padding:16px}
.rq-hoja.rq-grande .rq-dos{flex-direction:column}
.rq-hoja.rq-grande .rq-dos-campos{grid-template-columns:1fr}
.rq-hoja.rq-grande .rq-cuenta{flex-wrap:wrap}
.rq-hoja.rq-grande .rq-cifras strong{font-size:18px}
}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-menu{border-color:#2a3852;background:#0f172a}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-menu button{background:transparent;color:#cbd5e1}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-menu button.rq-actual{background:#1f62c4;color:#fff}
:is(html,body).oscuro .rq-hoja.rq-grande :is(.rq-cifras div,.rq-estado){background:#1b2740}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-estado.rq-on{background:#123524}
:is(html,body).oscuro .rq-hoja.rq-grande :is(.rq-dos,.rq-caja,.rq-vacio){border-color:#2a3852}
:is(html,body).oscuro .rq-hoja.rq-grande .rq-bolita{background:#1e3a66;color:#bfdbfe}`;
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

    const ICONO = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    const SECCIONES = [
        ["hoy", "Hoy y turnos", ICONO('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')],
        ["celulares", "Celulares", ICONO('<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>')],
        ["numeros", "Números bloqueados", ICONO('<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>')],
        ["saldo", "Aviso de saldo", ICONO('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0"/>')],
        ["candado", "Candado", ICONO('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')]
    ];

    function abrirPanel(alEntrar) {
        const { c, hoja } = capa(() => c.remove());
        let nipDueno = "", seccion = alEntrar ? "candado" : "hoy", qr = null;

        const pedirNip = mensaje => {
            hoja.classList.remove("rq-grande");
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
            if (d.qr) qr = d.qr;
            await cargar();
            pintar(d);
        };

        const pintar = d => {
            const hora = t => new Date(t).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
            const fechaCorta = t => new Date(t).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
            const diferenciaTexto = f => f.contado === null ? "no contó" : f.diferencia === 0 ? "justo" : f.diferencia < 0 ? `faltan ${pesos(-f.diferencia)}` : `sobran ${pesos(f.diferencia)}`;
            const ops = n => `${n} ${n === 1 ? "operación" : "operaciones"}`;
            const inicial = nombre => `<span class="rq-bolita">${esc(String(nombre || "?").charAt(0).toUpperCase())}</span>`;
            const fila = (izq, titulo, detalle, der) => `<div class="rq-cuenta">${izq}<span class="rq-crece"><b>${titulo}</b><small>${detalle}</small></span>${der}</div>`;
            const vacio = texto => `<p class="rq-vacio">${texto}</p>`;
            const porPersona = new Map();
            d.movimientos.forEach(m => porPersona.set(m.quien, [...(porPersona.get(m.quien) || []), m]));
            const personas = d.soloRecargas || [], deudas = d.deudas || [];
            const pendientes = personas.filter(p => p.estado === "pendiente").length;
            const turnos = d.turnos || { abiertos: [], cierres: [] };
            const total = d.movimientos.reduce((s, m) => s + m.monto, 0);

            const vistas = {
                hoy: () => `<h2>Hoy y turnos</h2><p>Lo que debe entregar cada quien${d.movimientos.some(m => m.modo === "demostracion") ? " (incluye práctica)" : ""}.</p>
                    <div class="rq-cifras"><div><small>Vendido hoy</small><strong>${pesos(total)}</strong></div><div><small>Operaciones</small><strong>${d.movimientos.length}</strong></div><div><small>Turnos sin cerrar</small><strong>${turnos.abiertos.length}</strong></div></div>
                    <h3>Por persona</h3>
                    ${[...porPersona].map(([quien, lista]) => `<details><summary>${fila(inicial(quien), esc(quien), `${ops(lista.length)} · tocar para ver`, `<strong>${pesos(lista.reduce((s, m) => s + m.monto, 0))}</strong>`)}</summary>
                        ${lista.map(m => fila("", `${esc(m.compania)} · ${esc(m.numero)}`, `${hora(m.created_at)} · ${esc(m.origen)}${m.autorizo ? ` · autorizó ${esc(m.autorizo)}` : ""}${m.modo === "demostracion" ? " · práctica" : ""}${m.personal ? " · personal" : ""}`, `<strong>${pesos(m.monto)}</strong>`)).join("")}</details>`).join("") || vacio("Todavía no hay movimientos hoy.")}
                    <h3>Turnos sin cerrar</h3>
                    ${turnos.abiertos.map(t => fila(inicial(t.quien), esc(t.quien), `${ops(t.operaciones)} desde ${fechaCorta(t.desde)}`, `<strong>${pesos(t.aEntregar)}</strong>`)).join("") || vacio("Nadie tiene operaciones sin cerrar.")}
                    ${turnos.cierres.length ? `<h3>Últimos cierres</h3>` + turnos.cierres.map(f => fila(inicial(f.quien), esc(f.quien), `${fechaCorta(f.hasta)} · ${f.operaciones} ops · ${diferenciaTexto(f)}${f.nota ? ` · ${esc(f.nota)}` : ""}`, `<strong class="${f.diferencia !== null && f.diferencia < 0 ? "rq-mal" : ""}">${pesos(f.contado === null ? f.vendido : f.contado)}</strong>`)).join("") : ""}`,

                celulares: () => `<h2>Celulares solo para recargar</h2><p>Para tu familia o quien te ayuda. No ven ventas ni inventario.</p>
                    <div class="rq-dos">
                        <div class="rq-caja-qr">${qr ? `<div class="rq-qr">${qr.qrSvg}</div><button type="button" data-actualizar class="rq-si">Ya lo escanearon</button>` : `<div class="rq-qr rq-qr-vacio">${SECCIONES[1][2]}</div><button type="button" class="rq-si" data-qr>Mostrar código QR</button>`}</div>
                        <ol class="rq-pasos"><li><b>Muestra el código</b> y que lo escaneen con la cámara.</li><li><b>Instalan "Recargas"</b> y hacen su perfil con su NIP.</li><li><b>Tú los apruebas</b> aquí abajo.</li></ol>
                    </div>
                    <h3>Personas</h3>
                    ${personas.map(p => p.estado === "pendiente"
                        ? fila(inicial(p.nombre), esc(p.nombre), `${esc(p.telefono)} · quiere entrar`, `<span class="rq-acciones"><button type="button" class="rq-si" data-aprobar="${p.id}">Aprobar con tope</button><button type="button" data-aprobar="${p.id}" data-sin-tope>De confianza (sin tope)</button><button type="button" data-baja="${p.id}">No</button></span>`)
                        : fila(inicial(p.nombre), esc(p.nombre), p.tope_diario ? `Tope ${pesos(p.tope_diario)} al día` : "Sin tope", `<span class="rq-acciones"><button type="button" data-tope="${p.id}" data-actual="${p.tope_diario}">Cambiar tope</button><button type="button" data-baja="${p.id}">Quitar</button></span>`)).join("") || vacio("Todavía no hay nadie.")}
                    ${deudas.length ? `<h3>Lo personal que deben</h3>` + deudas.map(x => fila(inicial(x.quien), esc(x.quien), ops(x.operaciones), `<span class="rq-acciones"><strong>${pesos(x.total)}</strong><button type="button" data-pagado="${x.miembroId}">Ya pagó</button></span>`)).join("") : ""}`,

                numeros: () => `<h2>Números bloqueados</h2><p>Los celulares del equipo ya están bloqueados. Agrega otros: familia, pareja, amigos.</p>
                    <form data-restringir class="rq-caja"><div class="rq-dos-campos"><input name="numero" inputmode="tel" maxlength="10" placeholder="Número (10 dígitos)"><input name="nota" maxlength="60" placeholder="De quién es"></div>
                    <label class="rq-check"><input type="checkbox" name="conNip"> Dejar que pase con el NIP del dueño o del encargado</label>
                    <button type="submit" class="rq-si">Bloquear número</button></form>
                    <h3>Lista</h3>
                    ${d.bloqueados.map(b => fila("", esc(b.numero), `${esc(b.nota)} · ${b.con_nip ? "pasa con NIP" : "solo el dueño"}`, `<button type="button" data-quitar="${esc(b.numero)}">Quitar</button>`)).join("") || vacio("No has agregado ninguno.")}`,

                saldo: () => `<h2>Aviso de saldo bajo</h2><p>Te avisamos en el celular cuando tu saldo de recargas baje de este monto. Con 0 se apaga.</p>
                    <form data-saldo class="rq-caja"><input name="minimo" inputmode="decimal" value="${esc(String(d.saldoMinimo ?? 300))}" aria-label="Saldo mínimo">
                    <div class="rq-montos">${[200, 300, 500, 1000].map(n => `<button type="button" data-monto="${n}">$${n}</button>`).join("")}</div>
                    <button type="submit" class="rq-si">Guardar</button></form>`,

                candado: () => `<h2>Candado de la caja</h2><p>Protege las recargas que se hacen en la computadora o el celular de la tienda.</p>
                    <div class="rq-estado ${d.activo ? "rq-on" : ""}">${SECCIONES[4][2]}<span class="rq-crece"><b>${d.activo ? "Está prendido" : "Está apagado"}</b><small>${d.activo ? "Se cuidan los números bloqueados y se sabe quién recarga." : "Hoy cualquiera en la caja puede recargar."}</small></span>
                    <button type="button" ${d.activo ? "data-apagar" : 'data-encender class="rq-si"'}>${d.activo ? "Apagar" : "Prender"}</button></div>
                    <h3>Qué hace</h3>${EXPLICACION}`
            };

            const cuerpoPrevio = hoja.querySelector(".rq-cuerpo");
            const altura = cuerpoPrevio && cuerpoPrevio.dataset.seccion === seccion ? cuerpoPrevio.scrollTop : 0;
            hoja.classList.add("rq-grande");
            hoja.innerHTML = `<header class="rq-barra"><span class="rq-escudo">${SECCIONES[4][2]}</span><span class="rq-crece"><b>Seguridad de recargas</b><small>Candado ${d.activo ? "prendido" : "apagado"}</small></span><button type="button" data-cerrar aria-label="Cerrar">✕</button></header>
                <nav class="rq-menu">${SECCIONES.map(([id, nombre, icono]) => `<button type="button" data-seccion="${id}" class="${id === seccion ? "rq-actual" : ""}">${icono}<span>${nombre}</span>${id === "celulares" && pendientes ? `<em>${pendientes}</em>` : ""}</button>`).join("")}</nav>
                <section class="rq-cuerpo" data-seccion="${seccion}">${vistas[seccion]()}</section>`;
            hoja.querySelector(".rq-cuerpo").scrollTop = altura;

            const al = (selector, evento, hacer) => hoja.querySelectorAll(selector).forEach(el => el.addEventListener(evento, e => hacer(el, e)));
            al("[data-cerrar]", "click", () => c.remove());
            al("[data-seccion]:not(.rq-cuerpo)", "click", b => { seccion = b.dataset.seccion; pintar(d); });
            al("[data-qr]", "click", () => ver({ accion: "qr" }));
            al("[data-actualizar]", "click", () => ver());
            al("[data-aprobar]", "click", b => ver({ accion: "aprobar", miembro: b.dataset.aprobar, sinTope: b.hasAttribute("data-sin-tope") }));
            al("[data-baja]", "click", async b => { if (await nexoConfirmar("¿Quitarle el acceso?")) ver({ accion: "baja", miembro: b.dataset.baja }); });
            al("[data-tope]", "click", async b => { const v = await nexoPedir("Tope por día (0 = sin tope)", b.dataset.actual); if (v !== null) ver({ accion: "tope", miembro: b.dataset.tope, tope: v.replace(/[$,\s]/g, "") }); });
            al("[data-pagado]", "click", async b => { if (await nexoConfirmar("¿Ya te pagó todo lo personal?")) ver({ accion: "pagado", miembro: b.dataset.pagado }); });
            al("[data-encender]", "click", () => ver({ accion: "encender" }));
            al("[data-apagar]", "click", () => ver({ accion: "apagar" }));
            al("[data-quitar]", "click", b => ver({ accion: "desbloquear", numero: b.dataset.quitar }));
            al("[data-monto]", "click", b => { hoja.querySelector("[data-saldo] input").value = b.dataset.monto; });
            al("[data-saldo]", "submit", (f, e) => { e.preventDefault(); ver({ accion: "saldo_minimo", minimo: f.elements.minimo.value.replace(/[$,\s]/g, "") }); });
            al("[data-restringir]", "submit", (f, e) => {
                e.preventDefault();
                const numero = f.elements.numero.value.replace(/\D/g, "");
                if (numero.length === 10) ver({ accion: "bloquear", numero, nota: f.elements.nota.value, conNip: f.elements.conNip.checked });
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
