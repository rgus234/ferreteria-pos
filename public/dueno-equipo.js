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

    function bienvenida(negocio) {
        const c = pantalla(`<i class="deq-ok" aria-hidden="true">✓</i><h1>Ya estás en ${esc(negocio)}</h1><p>Crea tu perfil para que te aprueben.</p>
            <button type="button" class="deq-si">Soy nuevo</button><button type="button" class="deq-link">Soy el dueño: entrar con mi cuenta</button>`);
        c.querySelector(".deq-si").addEventListener("click", () => formulario(negocio));
        c.querySelector(".deq-link").addEventListener("click", () => { guardar(INVITACION, ""); history.replaceState(null, "", "/dueno"); capa.remove(); capa = null; });
    }

    function formulario(negocio) {
        let foto = "";
        const ui = window.nexoEquipoUi;
        const c = pantalla(`<h1>Tu perfil</h1><p>${esc(negocio)} lo revisará antes de darte acceso.</p>
            <label class="deq-foto"><span data-vista>+<small>Tu foto</small></span><input type="file" accept="image/*" hidden></label>
            <form>
                <input name="nombre" placeholder="Tu nombre" autocomplete="name">
                <input name="telefono" placeholder="Tu teléfono" inputmode="tel" autocomplete="tel">
                <input name="area" placeholder="Tu área (abarrotes, cremería…)">
                <h2>Qué días y a qué hora trabajas</h2>
                <div class="deq-horario">${ui.horarioHtml({})}</div>
                <h2>Crea tu PIN</h2>
                <input name="pin" type="password" inputmode="numeric" maxlength="4" placeholder="4 números" autocomplete="off">
                <input name="pin2" type="password" inputmode="numeric" maxlength="4" placeholder="Repite tu PIN" autocomplete="off">
                <p class="deq-error" hidden></p>
                <button type="submit" class="deq-si">Enviar mi perfil</button>
            </form>`);
        ui.enlazarHorario(c);

        c.querySelector("input[type=file]").addEventListener("change", async e => {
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
                const d = await pedir("/unirse/solicitud", { method: "POST", body: JSON.stringify({ invitacion: leer(INVITACION), nombre: campo("nombre"), telefono: campo("telefono"), area: campo("area"), horario: ui.leerHorario(c), pin: campo("pin"), foto }) });
                guardar(TOKEN, d.token);
                revisar();
            } catch (x) { fallar(x.message); }
        });
    }

    function esperando(d) {
        const c = pantalla(`<h1>Listo, ${esc(d.nombre)}</h1><p>Esperando que te aprueben en ${esc(d.negocio)}.</p>
            <p class="deq-caja">Avísale al dueño o al encargado. Esta pantalla cambia sola cuando te acepten.</p><button type="button" class="deq-link">Revisar ahora</button>`);
        c.querySelector(".deq-link").addEventListener("click", revisar);
        reloj = setTimeout(revisar, 6000);
    }

    function pedirPin(d) {
        const c = pantalla(`<h1>Hola, ${esc(d.nombre)}</h1><p>${esc(d.negocio)} · pon tu PIN</p>
            <input class="deq-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="PIN"><p class="deq-error" hidden></p>`);
        const campo = c.querySelector(".deq-pin"), error = c.querySelector(".deq-error");
        campo.addEventListener("input", async () => {
            campo.value = campo.value.replace(/\D/g, "");
            if (campo.value.length !== 4) return;
            try {
                const r = await pedir("/unirse/entrar", { method: "POST", body: JSON.stringify({ pin: campo.value }) });
                guardar(ROL, r.rol);
                guardar(ABIERTO, "1", sessionStorage);
                location.replace("/dueno");
            } catch (x) { error.textContent = x.message; error.hidden = false; campo.value = ""; }
        });
        campo.focus();
    }

    async function revisar() {
        if (conCuentaDeDueno()) { guardar(INVITACION, ""); return; } // el celular del dueño no cambia en nada

        if (leer(TOKEN)) {
            try {
                const d = await pedir("/unirse/estado");
                if (d.estado === "activo") { if (!leer(ABIERTO, sessionStorage)) pedirPin(d); else guardar(ROL, d.rol); return; }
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
            bienvenida((await r.json()).negocio);
        } catch (error) { /* sin internet: se intenta la siguiente vez */ }
    }

    const estilo = document.createElement("style");
    estilo.textContent = `html.nexo-equipo #duenoMas button[id$="Entrada"]{display:none!important}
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
        }
        revisar();
    });
})();
