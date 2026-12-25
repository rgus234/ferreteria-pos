/* Celular de un empleado. Llega por el QR de la tienda, llena su perfil ("Soy nuevo"), espera a que lo aprueben y desde entonces
   entra con su PIN. La invitacion no da acceso; el acceso es un token propio que solo sirve ya aprobado (equipo-miembros.js). */
(function () {
    const INVITACION = "nexoEquipoInvitacion", TOKEN = "nexoEquipoToken", ROL = "nexoEquipoRol", ABIERTO = "nexoEquipoAbierto";
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const leer = (k, de = localStorage) => { try { return de.getItem(k) || ""; } catch (error) { return ""; } };
    const guardar = (k, v, en = localStorage) => { try { v ? en.setItem(k, v) : en.removeItem(k); } catch (error) { /* sin almacenamiento */ } };
    const conCuentaDeDueno = () => Boolean(leer("nexoCuentaSesionToken") || leer("nexoDuenoDispositivoToken"));
    let capa = null, reloj = null;

    // Lo usa dueno.js: solo hay sesion de empleado ya aprobado y con el PIN puesto.
    window.nexoEquipoSesion = () => (!conCuentaDeDueno() && leer(ABIERTO, sessionStorage) ? leer(TOKEN) : "");
    window.nexoEquipoPuedeAdministrar = () => (window.nexoEquipoSesion() ? leer(ROL) === "encargado" : Boolean(leer("nexoCuentaSesionToken")));
    window.nexoEquipoSalir = () => { guardar(ABIERTO, "", sessionStorage); location.reload(); };

    // ---- Fuera de horario: aviso abajo y tiempo extra con el PIN del encargado ----
    let bloqueado = false;
    window.nexoEquipoBloqueado = () => bloqueado;

    function pintarAviso() {
        let aviso = document.querySelector(".deq-aviso");
        if (!bloqueado) { aviso?.remove(); return; }
        if (aviso) return;
        aviso = document.createElement("div");
        aviso.className = "deq-aviso";
        aviso.innerHTML = `<span><b>Fuera de tu horario</b>Solo puedes ver precios</span><button type="button">Tiempo extra</button>`;
        aviso.querySelector("button").addEventListener("click", () => window.nexoEquipoPedirTiempo());
        document.body.appendChild(aviso);
    }

    window.nexoEquipoPedirTiempo = () => {
        if (document.querySelector(".deq-extra")) return;
        const c = document.createElement("div");
        c.className = "deq-capa deq-extra";
        c.innerHTML = `<div class="deq-dentro"><h1>Estás fuera de tu horario</h1><p>Puedes ver precios. Para lo demás, pásale el celular al encargado: elige el tiempo y pone su PIN.</p>
            <div class="deq-minutos">${[[30, "30 min"], [60, "1 hora"], [120, "2 horas"]].map(([m, t]) => `<button type="button" data-min="${m}" class="${m === 60 ? "activo" : ""}">${t}</button>`).join("")}</div>
            <input class="deq-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="PIN" aria-label="PIN del encargado"><p class="deq-error" hidden></p>
            <button type="button" class="deq-link">Volver</button></div>`;
        document.body.appendChild(c);
        const campo = c.querySelector(".deq-pin"), error = c.querySelector(".deq-error");
        c.querySelectorAll("[data-min]").forEach(b => b.addEventListener("click", () => c.querySelectorAll("[data-min]").forEach(x => x.classList.toggle("activo", x === b))));
        c.querySelector(".deq-link").addEventListener("click", () => c.remove());
        campo.addEventListener("input", async () => {
            campo.value = campo.value.replace(/\D/g, "");
            if (campo.value.length !== 4) return;
            try {
                await pedir("/unirse/tiempo-extra", { method: "POST", body: JSON.stringify({ pin: campo.value, minutos: Number(c.querySelector("[data-min].activo").dataset.min) }) });
                bloqueado = false;
                pintarAviso();
                c.remove();
                if (typeof mostrarToastDueno === "function") mostrarToastDueno("Tiempo extra autorizado.");
            } catch (x) { error.textContent = x.message; error.hidden = false; campo.value = ""; }
        });
        campo.focus();
    };

    async function pedir(ruta, opciones = {}) {
        const r = await fetch(ruta, { ...opciones, headers: { "Content-Type": "application/json", "x-equipo-token": leer(TOKEN) } });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { const e = new Error(d.error || "No se pudo. Revisa tu internet."); e.status = r.status; throw e; }
        return d;
    }

    function pantalla(html) {
        clearTimeout(reloj);
        if (!capa) { capa = document.createElement("div"); capa.className = "deq-capa"; document.body.appendChild(capa); }
        capa.innerHTML = `<div class="deq-dentro"><img class="deq-logo" src="/icons/nexo-pos-icon-192.png" alt="">${html}</div>`;
        capa.scrollTop = 0;
        return capa;
    }

    function bienvenida(negocio, soloRecargas) {
        const c = pantalla(soloRecargas
            ? `<i class="deq-ok" aria-hidden="true">✓</i><h1>Recargas de ${esc(negocio)}</h1><p>Pon tus datos y el dueño te da acceso.</p><button type="button" class="deq-si">Empezar</button>`
            : `<i class="deq-ok" aria-hidden="true">✓</i><h1>Ya estás en ${esc(negocio)}</h1><p>Crea tu perfil para que te aprueben.</p>
            <button type="button" class="deq-si">Soy nuevo</button><button type="button" class="deq-link">Soy el dueño: entrar con mi cuenta</button>`);
        c.querySelector(".deq-si").addEventListener("click", () => formulario(negocio, soloRecargas));
        c.querySelector(".deq-link")?.addEventListener("click", () => { guardar(INVITACION, ""); history.replaceState(null, "", "/dueno"); capa.remove(); capa = null; });
    }

    function formulario(negocio, soloRecargas) {
        let foto = "";
        const ui = window.nexoEquipoUi;
        const c = pantalla(`<h1>${soloRecargas ? "Tus datos" : "Tu perfil"}</h1><p>${esc(negocio)} lo revisará antes de darte acceso.</p>
            ${soloRecargas ? "" : `<label class="deq-foto"><span data-vista>+<small>Tu foto</small></span><input type="file" accept="image/*" hidden></label>`}
            <form>
                <input name="nombre" placeholder="Tu nombre" autocomplete="name">
                <input name="telefono" placeholder="Tu celular (10 dígitos)" inputmode="tel" autocomplete="tel" required>
                ${soloRecargas ? "" : `<input name="area" placeholder="Tu área (abarrotes, cremería…)">
                <h2>Qué días y a qué hora trabajas</h2>
                <div class="deq-horario">${ui.horarioHtml({})}</div>`}
                <h2>Crea tu PIN</h2>
                <input name="pin" type="password" inputmode="numeric" maxlength="4" placeholder="4 números" autocomplete="off">
                <input name="pin2" type="password" inputmode="numeric" maxlength="4" placeholder="Repite tu PIN" autocomplete="off">
                <p class="deq-error" hidden></p>
                <button type="submit" class="deq-si">${soloRecargas ? "Pedir acceso" : "Enviar mi perfil"}</button>
            </form>`);
        if (!soloRecargas) ui.enlazarHorario(c);

        c.querySelector("input[type=file]")?.addEventListener("change", async e => {
            const archivo = e.target.files && e.target.files[0];
            if (!archivo || typeof redimensionarImagenCanvasDueno !== "function") return;
            try { foto = await redimensionarImagenCanvasDueno(archivo, 320); c.querySelector("[data-vista]").innerHTML = `<img src="${foto}" alt="Tu foto">`; } catch (error) { /* sigue sin foto */ }
        });

        c.querySelector("form").addEventListener("submit", async e => {
            e.preventDefault();
            const f = e.target, error = c.querySelector(".deq-error"), boton = f.querySelector(".deq-si");
            const campo = n => f.elements[n].value;
            const fallar = t => { error.textContent = t; error.hidden = false; boton.disabled = false; };
            error.hidden = true;
            if (campo("pin") !== campo("pin2")) return fallar("Los dos PIN no son iguales.");
            boton.disabled = true;
            try {
                const d = await pedir("/unirse/solicitud", { method: "POST", body: JSON.stringify({ invitacion: leer(INVITACION), nombre: campo("nombre"), telefono: campo("telefono"), area: soloRecargas ? "" : campo("area"), horario: soloRecargas ? {} : ui.leerHorario(c), pin: campo("pin"), foto }) });
                guardar(TOKEN, d.token);
                revisar();
            } catch (x) { fallar(x.message); }
        });
    }

    function esperando(d) {
        const c = pantalla(`<h1>Listo, ${esc(d.nombre)}</h1><p>Esperando que te aprueben en ${esc(d.negocio)}.</p>
            <p class="deq-caja">${d.soloRecargas ? "El dueño te aprueba en la computadora de la tienda:<br><b>Recargas → Seguridad de recargas → Celulares</b><br>" : "Avísale al dueño o al encargado. "}Esta pantalla cambia sola cuando te acepten.</p><button type="button" class="deq-link">Revisar ahora</button>`);
        c.querySelector(".deq-link").addEventListener("click", revisar);
        reloj = setTimeout(revisar, 6000);
    }

    function pedirPin(d) {
        const h = new Date().getHours();
        const saludo = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
        const c = pantalla(`<p>${saludo},</p><h1>${esc(String(d.nombre).split(" ")[0])}</h1><p>${esc(d.negocio)} · pon tu NIP</p>
            <input class="deq-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="NIP"><p class="deq-error" hidden></p>`);
        const campo = c.querySelector(".deq-pin"), error = c.querySelector(".deq-error");
        const huella = window.nexoHuella;
        const entrar = rol => {
            guardar(ROL, rol);
            guardar(ABIERTO, "1", sessionStorage);
            location.replace("/dueno");
        };
        campo.addEventListener("input", async () => {
            campo.value = campo.value.replace(/\D/g, "");
            if (campo.value.length !== 4) return;
            try {
                const r = await pedir("/unirse/entrar", { method: "POST", body: JSON.stringify({ pin: campo.value }) });
                if (huella && !huella.activada("equipo") && !huella.rechazada() && await huella.disponible()) { ofrecerHuella(d.nombre, () => entrar(r.rol)); return; }
                entrar(r.rol);
            } catch (x) { error.textContent = x.message; error.hidden = false; campo.value = ""; }
        });
        // Con cara o huella activada en este celular, el PIN queda de respaldo
        if (huella?.activada("equipo")) {
            const boton = document.createElement("button");
            boton.type = "button";
            boton.className = "deq-si";
            boton.textContent = `Entrar con ${huella.nombre}`;
            boton.addEventListener("click", async () => {
                if (await huella.pedir("equipo")) { entrar(d.rol); return; }
                error.textContent = "No se pudo. Usa tu PIN."; error.hidden = false;
            });
            campo.before(boton);
            huella.alAbrir(async () => { if (await huella.pedir("equipo")) entrar(d.rol); });
            return;
        }
        campo.focus();
    }

    function ofrecerHuella(nombre, seguir) {
        const huella = window.nexoHuella;
        const c = pantalla(`<h1>¿Entrar con ${huella.nombre}?</h1><p>La próxima vez ya no escribes tu PIN. Tu cara o tu huella no salen de este celular.</p>
            <button type="button" class="deq-si">Sí, activarlo</button><button type="button" class="deq-link">Ahora no</button>`);
        c.querySelector(".deq-si").addEventListener("click", async () => {
            try { await huella.activar("equipo", nombre); } catch (error) { /* cancelo: sigue con su PIN */ }
            seguir();
        });
        c.querySelector(".deq-link").addEventListener("click", () => { huella.rechazar(); seguir(); });
    }

    // Perfil de solo recargas: la app es la pantalla de Recargas y nada mas (el servidor tampoco le da otra cosa).
    function abrirSoloRecargas() {
        if (window.nexoSoloRecargas || typeof window.abrirRecargasDueno !== "function") return;
        window.nexoSoloRecargas = true;
        document.documentElement.classList.add("solo-recargas");
        window.abrirRecargasDueno();
    }

    async function revisar() {
        if (conCuentaDeDueno()) { guardar(INVITACION, ""); return; } // el celular del dueño no cambia en nada

        if (leer(TOKEN)) {
            try {
                const d = await pedir("/unirse/estado");
                if (d.estado === "activo") {
                    if (!leer(ABIERTO, sessionStorage)) { pedirPin(d); return; }
                    guardar(ROL, d.rol);
                    if (d.soloRecargas) abrirSoloRecargas();
                    bloqueado = Boolean(d.fueraHorario);
                    pintarAviso();
                    // Se vuelve a revisar: el horario termina o empieza con la app abierta
                    clearTimeout(reloj);
                    reloj = setTimeout(revisar, 45000);
                    return;
                }
                if (d.estado === "pendiente") { esperando(d); return; }
            } catch (error) {
                if (error.status !== 404) { reloj = setTimeout(revisar, 8000); return; }
            }
            // rechazado, dado de baja o borrado
            const estabaDentro = Boolean(leer(ABIERTO, sessionStorage));
            guardar(TOKEN, ""); guardar(ROL, "");
            if (estabaDentro) { window.nexoEquipoSalir(); return; }
        }

        const codigo = new URLSearchParams(location.search).get("equipo") || leer(INVITACION);
        if (!codigo) return;
        try {
            const r = await fetch(`/unirse/info?i=${encodeURIComponent(codigo)}`);
            if (r.status === 404) { guardar(INVITACION, ""); return; }
            if (!r.ok) return;
            guardar(INVITACION, codigo);
            const info = await r.json();
            bienvenida(info.negocio, info.soloRecargas);
        } catch (error) { /* sin internet: se intenta la siguiente vez */ }
    }

    const estilo = document.createElement("style");
    estilo.textContent = `.deq-aviso{position:fixed;left:12px;right:12px;bottom:calc(92px + env(safe-area-inset-bottom));z-index:2147481000;display:flex;align-items:center;gap:10px;padding:11px 12px 11px 16px;border-radius:18px;background:#7c2d12;color:#fff;box-shadow:0 18px 34px -16px rgba(0,0,0,.7)}
.deq-aviso span{flex:1;font-size:13px;line-height:1.35}
.deq-aviso b{display:block;font-size:14.5px}
.deq-aviso button{flex:none;width:auto;margin:0;padding:10px 13px;border:0;border-radius:12px;background:#fff;color:#7c2d12;font-weight:800}
.deq-capa .deq-minutos{display:flex;gap:8px;width:100%}
.deq-capa .deq-minutos button{flex:1;margin:0;padding:13px 4px;border:1px solid rgba(255,255,255,.2);border-radius:14px;background:transparent;color:#fff;font-weight:800}
.deq-capa .deq-minutos button.activo{border-color:transparent;background:#2563ff}
html.nexo-equipo #duenoMas button[id$="Entrada"]{display:none!important}
html.solo-recargas #duenoApp,html.solo-recargas #duenoMas{visibility:hidden!important}
.deq-capa{position:fixed;inset:0;z-index:2147482000;overflow-y:auto;-webkit-overflow-scrolling:touch;background:#071530 radial-gradient(ellipse 100% 45% at 50% 0%,#14387f,rgba(7,21,48,0)) no-repeat;color:#fff;text-align:center}
.deq-dentro{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;box-sizing:border-box;min-height:100%;max-width:420px;margin:0 auto;padding:calc(28px + env(safe-area-inset-top)) 22px calc(32px + env(safe-area-inset-bottom))}
.deq-dentro>*{flex:none}
.deq-logo{width:80px;height:80px;border-radius:23px;box-shadow:0 22px 44px -16px rgba(0,120,255,.85)}
.deq-ok{display:grid;place-items:center;width:44px;height:44px;margin-top:-30px;border-radius:50%;background:linear-gradient(145deg,#16a34a,#14b8a6);font-size:23px;font-style:normal;font-weight:900}
.deq-capa h1{margin:6px 0 0;color:#fff;font-size:26px;line-height:1.2}
.deq-capa h2{margin:12px 0 0;color:#fff;font-size:15px}
.deq-capa p{margin:0;color:rgba(255,255,255,.75);font-size:15px;line-height:1.5}
.deq-capa .deq-caja{margin-top:10px;padding:16px;border-radius:20px;background:rgba(255,255,255,.08)}
.deq-capa form{display:flex;flex-direction:column;gap:10px;width:100%;margin:0}
.deq-capa form>input,.deq-capa .deq-pin{box-sizing:border-box;width:100%;margin:0;padding:15px 16px;border:1px solid rgba(255,255,255,.16);border-radius:16px;background:rgba(255,255,255,.09);color:#fff;font-size:16px}
.deq-capa input::placeholder{color:rgba(255,255,255,.5)}
.deq-capa .deq-pin{max-width:200px;text-align:center;font-size:34px;letter-spacing:.5em}
.deq-capa .deq-horario{padding:8px 12px;border-radius:18px;background:#fff;text-align:left}
.deq-foto span{display:flex;flex-direction:column;align-items:center;justify-content:center;width:104px;height:104px;overflow:hidden;border:2px dashed rgba(255,255,255,.35);border-radius:50%;font-size:32px;line-height:1}
.deq-foto small{font-size:12px}
.deq-foto img{width:100%;height:100%;object-fit:cover}
.deq-capa .deq-si{width:100%;margin:10px 0 0;padding:16px;border:0;border-radius:18px;background:linear-gradient(135deg,#2563ff,#14b8a6);color:#fff;font-size:17px;font-weight:800}
.deq-capa .deq-si:disabled{opacity:.6}
.deq-capa .deq-link{margin-top:12px;padding:12px;border:0;background:transparent;color:#8fc2ff;font-size:14px;font-weight:700}
.deq-capa .deq-error{color:#fca5a5;font-weight:700}`;
    document.head.appendChild(estilo);

    window.addEventListener("load", () => {
        if (window.nexoEquipoSesion()) {
            // Dentro como empleado: nada de las opciones del dueño, y "Cerrar sesion" solo bloquea (vuelve a pedir el PIN)
            document.documentElement.classList.add("nexo-equipo");
            window.cerrarSesionDuenoApp = window.nexoEquipoSalir;
            document.addEventListener("click", e => {
                if (!bloqueado || !e.target.closest("#dsNuevoPropio")) return;
                e.preventDefault(); e.stopPropagation();
                window.nexoEquipoPedirTiempo();
            }, true);
            document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });
        }
        revisar();
    });
})();
