// El boton "atras" del telefono cierra lo que este abierto encima, en vez de salirse de la app y dejar pantallas detras.
(function () {
    const CAPAS = "[class*='-capa'], .ig, .dueno-mas-subpantalla, .dueno-detalle-overlay, .dueno-nexo-overlay, .du-hoja, .ds-hoja-fondo, .dre-fondo, .drm-hoja-fondo, .drm-resumen, .dm-dialogo-fondo";
    const MARCA = "nexoCapa";

    const visible = el => {
        const s = getComputedStyle(el), r = el.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && s.pointerEvents !== "none" && r.width > innerWidth * 0.5 && r.height > innerHeight * 0.3 && r.top < innerHeight && r.left < innerWidth && r.right > 0;
    };
    const abiertas = () => [...document.querySelectorAll(CAPAS)].filter(visible);
    const arriba = () => abiertas().map((el, i) => ({ el, i, z: Number(getComputedStyle(el).zIndex) || 0 })).sort((a, b) => b.z - a.z || b.i - a.i)[0]?.el;

    // El boton de regresar o cerrar de la propia pantalla (el de mas arriba).
    function botonDeSalida(capa) {
        const SALIDA = /^\s*[←‹×✕]?\s*(atr[aá]s|salir|cerrar|cancelar)?\s*$/i;
        const esDeSalida = b => b.matches(".ig-atras, .dueno-subpantalla-atras, .dueno-detalle-cerrar, [aria-label=Atrás], [aria-label=Cerrar]")
            || (b.textContent.trim() !== "" && SALIDA.test(b.textContent));
        return [...capa.querySelectorAll("button")]
            .filter(b => b.getBoundingClientRect().width > 0 && !b.disabled && esDeSalida(b)
                // nunca uno que cierre una sesion (la propia o la de otro aparato)
                && !/sesion/i.test(b.getAttribute("onclick") || ""))
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    }

    function marcar() {
        if (abiertas().length && !history.state?.[MARCA]) history.pushState({ [MARCA]: true }, "");
    }

    // Se apunta despues de un toque: asi el telefono lo cuenta como algo que hizo la persona.
    document.addEventListener("click", () => { setTimeout(marcar, 250); setTimeout(marcar, 1200); }, true);

    window.addEventListener("popstate", () => {
        if (history.state?.[MARCA]) return;
        const capa = arriba();
        if (!capa) { history.back(); return; } // ya no habia nada abierto: se sigue de largo
        const boton = botonDeSalida(capa);
        if (boton) boton.click(); else capa.click(); // las hojas se cierran tocando el fondo
        setTimeout(marcar, 60);
    });
})();
