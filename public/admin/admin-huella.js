/* Entrar a Nexo Admin con Face ID o huella. Es un candado sobre la sesion que YA esta guardada en este celular (igual que en la app de Nexo):
   el celular revisa la cara o el dedo y Nexo solo recibe "si es"; no ve ni guarda nada biometrico. No sirve para entrar despues de cerrar sesion:
   al cerrar sesion o entrar con otra sesion, el candado se apaga solo. */
(function () {
    const LLAVE = "nexoAdminHuella";
    const SESION = "nexoAdminSesion";
    const ABIERTO = "nexoAdminHuellaAbierto";
    const NOMBRE = /iPhone|iPad|iPod/.test(navigator.userAgent) ? "Face ID" : "huella";
    const leer = (k, de = localStorage) => { try { return de.getItem(k) || ""; } catch (error) { return ""; } };
    const poner = (k, v, en = localStorage) => { try { v ? en.setItem(k, v) : en.removeItem(k); } catch (error) { /* sin almacenamiento */ } };
    const sello = () => leer(SESION).slice(-12);
    const azar = n => crypto.getRandomValues(new Uint8Array(n));
    const aTexto = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)));
    const aBytes = texto => Uint8Array.from(atob(texto), c => c.charCodeAt(0));

    const guardada = () => {
        try { const d = JSON.parse(leer(LLAVE) || "null"); return d && sello() && d.sello === sello() ? d : null; } catch (error) { return null; }
    };

    async function disponible() {
        try { return Boolean(window.PublicKeyCredential && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); }
        catch (error) { return false; }
    }

    async function activar() {
        const llave = await navigator.credentials.create({ publicKey: {
            challenge: azar(32), rp: { name: "Nexo Admin" },
            user: { id: azar(16), name: "Administrador", displayName: "Administrador de Nexo" },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
            timeout: 60000
        } });
        poner(LLAVE, JSON.stringify({ sello: sello(), id: aTexto(llave.rawId) }));
        poner(ABIERTO, "1", sessionStorage);
    }

    async function pedir() {
        const d = guardada();
        if (!d) return true;
        try {
            await navigator.credentials.get({ publicKey: { challenge: azar(32), userVerification: "required", timeout: 60000, allowCredentials: [{ type: "public-key", id: aBytes(d.id) }] } });
            poner(ABIERTO, "1", sessionStorage);
            return true;
        } catch (error) { return false; }
    }

    function pantalla() {
        let el = document.getElementById("huellaAdmin");
        if (el) return el;
        el = document.createElement("div");
        el.id = "huellaAdmin";
        el.className = "huella-admin";
        el.innerHTML = `<div class="huella-admin-caja"><img src="/icons/nexo-pos-icon-192.png" alt="Nexo"><h2>Nexo Admin</h2><p>Confirma con ${NOMBRE} para entrar.</p>
            <button type="button" id="huellaAdminEntrar">Desbloquear con ${NOMBRE}</button><button type="button" class="login-enlace" id="huellaAdminSalir">Cerrar sesión</button></div>`;
        document.body.appendChild(el);
        el.querySelector("#huellaAdminEntrar").addEventListener("click", desbloquear);
        el.querySelector("#huellaAdminSalir").addEventListener("click", () => { poner(LLAVE, ""); el.remove(); if (typeof cerrarSesionAdmin === "function") cerrarSesionAdmin(); });
        return el;
    }

    async function desbloquear() {
        if (await pedir()) document.getElementById("huellaAdmin")?.remove();
    }

    function revisarAlAbrir() {
        if (guardada() && !leer(ABIERTO, sessionStorage)) { pantalla(); desbloquear(); }
    }

    // Boton en "Mas": prender o apagar
    async function pintarBoton() {
        const boton = document.getElementById("appHuella");
        if (!boton) return;
        boton.hidden = !(leer(SESION) && await disponible());
        document.getElementById("appHuellaTitulo").textContent = guardada() ? `Apagar ${NOMBRE}` : `Entrar con ${NOMBRE}`;
        document.getElementById("appHuellaDetalle").textContent = guardada() ? `Hoy pide ${NOMBRE} al abrir la app` : `Pide tu ${NOMBRE === "Face ID" ? "cara" : "huella"} al abrir la app`;
    }

    window.alternarHuellaAdmin = async function () {
        if (guardada()) { poner(LLAVE, ""); await pintarBoton(); return; }
        try { await activar(); } catch (error) { if (typeof alertaAdmin === "function") await alertaAdmin(`No se pudo activar ${NOMBRE}. Revisa que tu celular tenga ${NOMBRE} configurado y vuelve a intentar.`, "No se activó", "alerta"); }
        await pintarBoton();
    };

    document.addEventListener("DOMContentLoaded", () => { revisarAlAbrir(); pintarBoton(); });
    window.addEventListener("pageshow", pintarBoton);
    document.addEventListener("click", evento => { if (evento.target.closest?.('#appTabs [data-tab="mas"]')) setTimeout(pintarBoton, 0); });
})();
