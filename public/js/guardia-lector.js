// El lector de codigos "teclea" y manda Enter. Si quedaba un boton seleccionado, ese Enter lo picaba
// (p. ej. volvia a abrir Proveedores una y otra vez: la pantalla parpadeaba).
(function () {
    let seguidas = 0;
    let ultima = 0;

    window.addEventListener("keydown", e => {
        const ahora = e.timeStamp;
        const rapida = ahora - ultima < 60;
        if (e.key === "Enter") {
            const enCampo = e.target.closest?.("input, textarea, select, [contenteditable='true']");
            if (!enCampo && rapida && seguidas >= 4 && e.target.closest?.("button, a, [role='button']")) e.preventDefault();
            seguidas = 0;
        } else if (e.key.length === 1) {
            seguidas = rapida ? seguidas + 1 : 1;
        }
        ultima = ahora;
    }, true);

    // Despues de picar el menu con el raton o el dedo, el boton no se queda seleccionado.
    document.addEventListener("click", e => {
        if (e.detail > 0) e.target.closest?.(".sidebar button")?.blur();
    });
})();
