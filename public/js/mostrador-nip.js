/* Nexo Mostrador: en la computadora no hay lista de perfiles. Se escribe el NIP, Nexo saluda por el nombre
   y, tras 10 minutos sin uso, vuelve a pedirlo para que lo que haga otra persona no quede a nombre de la anterior. */
(() => {
    const LLAVE = "nexoMostradorNip", ACTIVIDAD = "nexoMostradorActividad";
    const LIMITE_MS = 10 * 60 * 1000;
    const leer = k => { try { return localStorage.getItem(k) || ""; } catch (error) { return ""; } };
    const poner = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (error) { /* sin almacenamiento */ } };
    const activo = () => leer(LLAVE) === "1";

    const vencido = () => activo() && Date.now() - Number(leer(ACTIVIDAD) || 0) > LIMITE_MS;

    // El mostrador de precios tapa toda la pantalla: ahi el lector debe funcionar siempre. Si ya paso el tiempo no se
    // bloquea por debajo (no se veia y se quedaba con lo escaneado); el NIP se pide al salir del mostrador.
    const enMostrador = () => window.nexoMostrador?.estaAbierto?.() === true;

    // Antes de que la app restaure la sesion guardada: si ya paso el tiempo, se pide el NIP otra vez.
    if (vencido()) { try { if (typeof SESION_POS_KEY !== "undefined") localStorage.removeItem(SESION_POS_KEY); } catch (error) { /* nada */ } poner("usuarioActualSistema", ""); }

    function panel() { return document.getElementById("loginPinPerfil"); }

    function mostrar() {
        const caja = panel();
        if (!caja) return false;
        caja.classList.add("modo-nip");
        const enlaces = document.querySelector("#loginSeleccionPerfil .login-opciones-perfiles");
        if (enlaces && !caja.querySelector(".login-opciones-perfiles")) caja.appendChild(enlaces.cloneNode(true));
        caja.style.display = "block";
        empleadoSeleccionadoPinPOS = { id: 0 };
        bufferPinPerfilPOS = "";
        renderPuntosPinPerfilPOS();
        const error = document.getElementById("pinPerfilError");
        if (error) error.style.display = "none";
        return true;
    }

    async function verificar(nip) {
        const token = dispositivoTokenActual();
        if (navigator.onLine && token) {
            try {
                const r = await fetch("/dispositivo/empleados/entrar-nip", { method: "POST", headers: { "Content-Type": "application/json", "x-dispositivo-token": token }, body: JSON.stringify({ pin: nip }) });
                const datos = await r.json();
                if (datos.ok) {
                    const cache = empleadosCache();
                    const i = cache.empleados.findIndex(e => e.id === datos.empleado.id);
                    if (i >= 0) cache.empleados[i] = datos.empleado; else cache.empleados.push(datos.empleado);
                    guardarEmpleadosCache(cache.empleados);
                    return { ok: true, empleado: datos.empleado };
                }
                return { ok: false, error: datos.error || "NIP incorrecto" };
            } catch (error) { /* sin internet: con lo guardado en esta computadora */ }
        }
        if (pinOfflineBloqueado("nip")) return { ok: false, error: "Demasiados intentos. Espera unos minutos." };
        for (const empleado of empleadosCache().empleados) {
            if (await verificarPinEmpleadoOffline(empleado, nip)) { pinOfflineRegistrarExito("nip"); return { ok: true, empleado }; }
        }
        pinOfflineRegistrarFallo("nip");
        return { ok: false, error: "NIP incorrecto" };
    }

    async function saludar(nombre) {
        const caja = panel();
        const aviso = document.createElement("div");
        aviso.className = "nip-hola";
        aviso.textContent = `Hola, ${String(nombre || "").split(" ")[0]}`;
        caja.appendChild(aviso);
        poner(ACTIVIDAD, String(Date.now()));
        await new Promise(listo => setTimeout(listo, 900));
        aviso.remove();
    }

    function bloquear() {
        try { localStorage.removeItem(SESION_POS_KEY); } catch (error) { /* nada */ }
        poner("usuarioActualSistema", "");
        usuarioActual = null;
        document.getElementById("sistema").style.display = "none";
        document.getElementById("login").style.display = "flex";
        mostrarPantallaDeEntradaPOS();
    }

    let marcado = 0;
    const marcar = () => {
        if (!activo() || typeof usuarioActual === "undefined" || !usuarioActual || Date.now() - marcado < 5000) return;
        if (vencido()) return enMostrador() ? undefined : bloquear();
        marcado = Date.now();
        poner(ACTIVIDAD, String(marcado));
    };
    ["pointerdown", "keydown", "wheel"].forEach(tipo => document.addEventListener(tipo, marcar, true));
    setInterval(() => { if (typeof usuarioActual !== "undefined" && usuarioActual && vencido() && !enMostrador()) bloquear(); }, 1000);

    // Teclado de la computadora. El lector de codigos tambien "teclea": sus digitos llegan en rafaga y no son un NIP
    // (contaban como intentos fallidos y bloqueaban la pantalla). Se juntan las teclas y se revisan al haber una pausa.
    let teclas = [], espera = 0;
    function procesar() {
        const juntas = teclas;
        teclas = [];
        if (juntas.length >= 4) {
            const error = document.getElementById("pinPerfilError");
            if (error) { error.textContent = "Para escanear, primero entra con tu NIP."; error.style.display = "block"; }
            return;
        }
        for (const tecla of juntas) {
            if (tecla === "Backspace") borrarPinPerfilPOS();
            else if (tecla === "Enter") confirmarPinPerfilPOS();
            else tecleoPinPerfilPOS(tecla);
        }
    }
    document.addEventListener("keydown", evento => {
        const caja = panel();
        if (enMostrador() || !caja?.classList.contains("modo-nip") || !caja.offsetParent) return;
        if (!/^(\d|Backspace|Enter)$/.test(evento.key)) return;
        evento.preventDefault();
        evento.stopImmediatePropagation();
        teclas.push(evento.key);
        clearTimeout(espera);
        espera = setTimeout(procesar, 70);
    }, true);

    const estilo = document.createElement("style");
    estilo.textContent = `#loginPinPerfil.modo-nip{position:relative}
#loginPinPerfil.modo-nip .pin-perfil-volver,#loginPinPerfil.modo-nip .pin-perfil-avatar,#loginPinPerfil.modo-nip #pinPerfilNombre,#loginPinPerfil.modo-nip #pinPerfilRol,#loginPinPerfil.modo-nip .pin-perfil-saludo{display:none!important}
#loginPinPerfil.modo-nip .pin-perfil-cabecera{justify-content:center;text-align:center}
#loginPinPerfil.modo-nip .pin-perfil-cabecera::after{content:"Pon tu NIP para entrar";display:block;width:100%;opacity:.75;font-size:15px}
#loginPinPerfil.modo-nip .pin-perfil-cabecera{flex-direction:column}
#loginPinPerfil.modo-nip .ent-saludo{font-size:30px}
#loginPinPerfil:not(.modo-nip) .login-opciones-perfiles{display:none}
.nip-hola{position:absolute;inset:0;z-index:5;display:grid;place-items:center;border-radius:18px;background:#047857;color:#fff;font-size:34px;font-weight:800}`;
    document.head.appendChild(estilo);

    window.nexoMostradorNip = { activo, marcarModo: si => poner(LLAVE, si ? "1" : ""), mostrar, verificar, saludar };
})();
