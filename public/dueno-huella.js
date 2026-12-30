/* Desbloquear con Face ID o huella (solo La Rinconada). El celular revisa la cara o el dedo (WebAuthn de la plataforma) y Nexo solo
   recibe "si es": no ve ni guarda nada biometrico. Es un candado sobre una sesion que YA esta guardada en este equipo, igual que el PIN:
   no sirve para entrar despues de cerrar sesion. El empleado la usa en lugar del PIN (dueno-equipo.js); el dueño, al abrir la app. */
(function () {
    const LLAVE = "nexoHuella", NO = "nexoHuellaNo", ABIERTO = "nexoHuellaAbierto";
    const NOMBRE = /iPhone|iPad|iPod/.test(navigator.userAgent) ? "Face ID" : "huella";
    const leer = (k, de = localStorage) => { try { return de.getItem(k) || ""; } catch (error) { return ""; } };
    const poner = (k, v, en = localStorage) => { try { v ? en.setItem(k, v) : en.removeItem(k); } catch (error) { /* sin almacenamiento */ } };
    const tokenDe = quien => leer(quien === "equipo" ? "nexoEquipoToken" : "nexoCuentaSesionToken");
    // El sello ata la activacion a ESTA sesion: si se cierra o entra otra persona, deja de valer sola.
    const sello = quien => tokenDe(quien).slice(-12);
    const azar = n => crypto.getRandomValues(new Uint8Array(n));
    const aTexto = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
    const aBytes = texto => Uint8Array.from(atob(texto), c => c.charCodeAt(0));

    function guardada(quien) {
        try {
            const d = JSON.parse(leer(LLAVE) || "null");
            return d && d.quien === quien && sello(quien) && d.sello === sello(quien) ? d : null;
        } catch (error) { return null; }
    }

    async function disponible() {
        try { return Boolean(window.PublicKeyCredential && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); }
        catch (error) { return false; }
    }

    async function activar(quien, nombre) {
        const llave = await navigator.credentials.create({ publicKey: {
            challenge: azar(32), rp: { name: "Nexo" },
            user: { id: azar(16), name: nombre || "Nexo", displayName: nombre || "Nexo" },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
            timeout: 60000
        } });
        poner(LLAVE, JSON.stringify({ quien, sello: sello(quien), id: aTexto(llave.rawId) }));
        poner(ABIERTO, "1", sessionStorage);
    }

    // true solo si el celular confirmo a la persona. Cancelar o fallar regresa false.
    // Una sola peticion a la vez: tocar el boton mientras ya se esta pidiendo no marca error.
    let enCurso = null;
    const pedir = quien => enCurso || (enCurso = pedirUna(quien).finally(() => { enCurso = null; }));

    async function pedirUna(quien) {
        const d = guardada(quien);
        if (!d) return false;
        try {
            await navigator.credentials.get({ publicKey: {
                challenge: azar(32), userVerification: "required", timeout: 60000,
                allowCredentials: [{ type: "public-key", id: aBytes(d.id), transports: ["internal"] }]
            } });
            poner(ABIERTO, "1", sessionStorage);
            return true;
        } catch (error) { return false; }
    }

    // Al abrir se pide sola, sin tocar nada (cuando la pantalla ya se ve).
    function alAbrir(accion) {
        const ya = () => setTimeout(accion, 300);
        if (!document.hidden) { ya(); return; }
        document.addEventListener("visibilitychange", function esperar() {
            if (document.hidden) return;
            document.removeEventListener("visibilitychange", esperar);
            ya();
        });
    }

    window.nexoHuella = {
        nombre: NOMBRE, disponible, activar, pedir, alAbrir,
        activada: quien => Boolean(guardada(quien)),
        quitar: () => poner(LLAVE, ""),
        rechazada: () => Boolean(leer(NO)),
        rechazar: () => poner(NO, "1")
    };

    // ---- Dueño: candado al abrir la app ----
    function candado() {
        const c = document.createElement("div");
        c.className = "deq-capa dh-candado";
        c.innerHTML = `<div class="deq-dentro"><img class="deq-logo" src="/icons/nexo-pos-icon-192.png" alt=""><h1>Nexo está bloqueado</h1><p>Ábrelo con tu ${NOMBRE}.</p>
            <button type="button" class="deq-si">Entrar con ${NOMBRE}</button><p class="deq-error" hidden>No se pudo. Intenta otra vez.</p>
            <button type="button" class="deq-link">Usar mi contraseña</button></div>`;
        document.body.appendChild(c);
        c.querySelector(".deq-si").addEventListener("click", async () => {
            if (await pedir("dueno")) c.remove(); else c.querySelector(".deq-error").hidden = false;
        });
        alAbrir(async () => { if (await pedir("dueno")) c.remove(); });
        // Sin cara ni huella: se cierra la sesion y se entra con correo y contraseña
        c.querySelector(".deq-link").addEventListener("click", async () => {
            if (!await nexoConfirmar("Se cerrará la sesión y tendrás que entrar con tu correo y contraseña.")) return;
            try { await fetch("/cuenta/logout", { method: "POST", headers: { Authorization: `Bearer ${tokenDe("dueno")}` } }); } catch (error) { /* sin internet: igual se cierra aqui */ }
            poner("nexoCuentaSesionToken", "");
            poner(LLAVE, "");
            location.replace("/dueno");
        });
    }

    if (guardada("dueno") && !leer(ABIERTO, sessionStorage)) candado();

    // ---- Boton en "Mas" (dueño y empleados), solo en la version sencilla ----
    async function ponerEnMas() {
        const destino = document.getElementById("duenoMasStatusCard");
        if (!destino || document.getElementById("dhAjuste") || !document.documentElement.classList.contains("dueno-solo-minimo")) return;
        if (!await disponible() || document.getElementById("dhAjuste")) return;

        const quien = window.nexoEquipoSesion?.() ? "equipo" : "dueno";
        if (!tokenDe(quien)) return;

        const boton = document.createElement("button");
        boton.type = "button";
        boton.id = "dhAjuste";
        const pintar = () => {
            const on = Boolean(guardada(quien));
            boton.innerHTML = `<span><b>Entrar con ${NOMBRE}</b><small>${on ? "Activado en este celular. Toca para quitarlo." : "Toca para activarlo en este celular."}</small></span><i class="${on ? "activo" : ""}"></i>`;
            boton.setAttribute("aria-pressed", String(on));
        };
        boton.addEventListener("click", async () => {
            if (guardada(quien)) { poner(LLAVE, ""); pintar(); return; }
            try { await activar(quien, quien === "dueno" ? "Dueño" : "Mi equipo"); } catch (error) { /* la persona cancelo */ }
            pintar();
        });
        pintar();
        destino.insertAdjacentElement("afterend", boton);
    }

    const masOriginal = window.cargarPanelMasDueno;
    if (typeof masOriginal === "function") {
        window.cargarPanelMasDueno = async function (...argumentos) {
            const resultado = await masOriginal.apply(this, argumentos);
            ponerEnMas();
            return resultado;
        };
    }

    const estilo = document.createElement("style");
    estilo.textContent = `#dhAjuste{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;margin:0 0 12px;padding:15px 16px;border:1px solid var(--line,#e6eaf1);border-radius:18px;background:var(--surface,#fff);color:var(--text,#0f172a);text-align:left}
#dhAjuste span{flex:1}
#dhAjuste b{display:block;font-size:15px}
#dhAjuste small{display:block;margin-top:2px;font-size:12.5px;opacity:.65}
#dhAjuste i{position:relative;flex:none;width:44px;height:26px;border-radius:999px;background:#cbd5e1}
#dhAjuste i::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .18s}
#dhAjuste i.activo{background:#16a34a}
#dhAjuste i.activo::after{left:21px}`;
    document.head.appendChild(estilo);
})();
