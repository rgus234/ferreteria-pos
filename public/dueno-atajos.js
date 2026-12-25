/* Atajos y widgets de Android: la app abre /dueno?atajo=recarga|cobrar|escanear y aqui se lleva a esa pantalla.
   Si todavia no hay sesion, se espera a que entre (hasta un minuto). El servidor sigue decidiendo que puede hacer cada quien. */
(function () {
    const atajo = new URLSearchParams(location.search).get("atajo");
    if (!["recarga", "cobrar", "escanear"].includes(atajo)) return;

    const limpia = new URL(location.href);
    limpia.searchParams.delete("atajo");
    history.replaceState(null, "", limpia.pathname + limpia.search);

    const puedeVender = () => {
        const boton = document.querySelector('.dueno-tabs [data-tab="vender"]');
        return Boolean(boton) && !boton.hidden && boton.style.display !== "none" && !window.nexoSoloRecargas;
    };

    let intentos = 0;
    const reloj = setInterval(() => {
        if (++intentos > 120) { clearInterval(reloj); return; }
        if (typeof haySesionActivaDueno !== "function" || !(haySesionActivaDueno() || window.nexoSoloRecargas)) return;
        // Se deja un momento a que la app termine de pintar y aplicar permisos.
        if (intentos < 3) return;
        clearInterval(reloj);

        if (atajo === "recarga") {
            if (typeof window.abrirRecargasDueno === "function") window.abrirRecargasDueno();
            return;
        }
        if (!puedeVender()) return;
        cambiarTabDueno("vender");
        if (atajo === "escanear" && typeof abrirEscanerVenderDueno === "function") setTimeout(abrirEscanerVenderDueno, 300);
    }, 500);
})();
