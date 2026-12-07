/* Deslizar arrastrando en pantallas táctiles que Windows toma como mouse (algunas de punto de venta):
   en vez de seleccionar texto en azul, arrastrar mueve la lista. Las táctiles normales (pointerType "touch") ya
   deslizan solas y aquí no se tocan. No actúa en campos de texto, controles ni cosas que ya se arrastran.
   Con Shift presionado se puede seleccionar texto como siempre. Para apagarlo en un equipo: localStorage nexoArrastreScroll = "no". */
(function () {
    const UMBRAL = 8; // px antes de considerar que es un deslizamiento y no un toque
    const NO_ARRASTRAR = "input, textarea, select, option, canvas, video, [contenteditable=''], [contenteditable=true], [draggable=true], [data-sin-arrastre]";
    const CURSORES_PROPIOS = /^(grab|grabbing|move|zoom-in|zoom-out|crosshair)$|resize/;

    let gesto = null;

    function apagado() {
        try { return localStorage.getItem("nexoArrastreScroll") === "no"; } catch (error) { return false; }
    }

    function puedeMoverse(nodo, eje, delta) {
        const estilo = getComputedStyle(nodo);
        const raiz = nodo === document.scrollingElement;
        if (!raiz && !/auto|scroll|overlay/.test(eje === "y" ? estilo.overflowY : estilo.overflowX)) return false;
        const total = eje === "y" ? nodo.scrollHeight - nodo.clientHeight : nodo.scrollWidth - nodo.clientWidth;
        if (total <= 1) return false;
        const actual = eje === "y" ? nodo.scrollTop : nodo.scrollLeft;
        return delta > 0 ? actual < total - 1 : actual > 0; // delta > 0: hacia abajo / derecha
    }

    // La primera caja (desde donde se tocó hacia afuera) que todavía puede moverse en esa dirección.
    function contenedor(desde, eje, delta) {
        for (let nodo = desde; nodo && nodo !== document.body && nodo !== document.documentElement; nodo = nodo.parentElement) {
            if (puedeMoverse(nodo, eje, delta)) return nodo;
        }
        const raiz = document.scrollingElement;
        return raiz && puedeMoverse(raiz, eje, delta) ? raiz : null;
    }

    function terminar() {
        if (!gesto) return;
        if (gesto.caja) gesto.caja.style.scrollBehavior = gesto.comportamiento;
        if (gesto.moviendo) {
            document.documentElement.style.userSelect = "";
            // Al soltar después de deslizar no se debe "picar" lo que quedó debajo.
            const tragar = evento => { evento.stopPropagation(); evento.preventDefault(); };
            window.addEventListener("click", tragar, { capture: true, once: true });
            setTimeout(() => window.removeEventListener("click", tragar, { capture: true }), 60);
        }
        gesto = null;
    }

    document.addEventListener("pointerdown", evento => {
        gesto = null;
        if (evento.pointerType !== "mouse" || evento.button !== 0 || evento.defaultPrevented) return;
        if (evento.shiftKey || evento.ctrlKey || evento.metaKey || apagado()) return;
        const destino = evento.target instanceof Element ? evento.target : null;
        if (!destino || destino.closest(NO_ARRASTRAR) || CURSORES_PROPIOS.test(getComputedStyle(destino).cursor)) return;
        // Tocar la barra de desplazamiento sigue funcionando como siempre.
        if (evento.offsetX > destino.clientWidth && destino.clientWidth > 0) return;

        gesto = { destino, x: evento.clientX, y: evento.clientY, ultimoX: evento.clientX, ultimoY: evento.clientY, moviendo: false, caja: null, eje: "y", comportamiento: "" };
    });

    document.addEventListener("pointermove", evento => {
        if (!gesto) return;
        if (!(evento.buttons & 1)) { terminar(); return; }

        if (!gesto.moviendo) {
            const dx = evento.clientX - gesto.x;
            const dy = evento.clientY - gesto.y;
            if (Math.hypot(dx, dy) < UMBRAL) return;

            gesto.eje = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
            gesto.caja = contenedor(gesto.destino, gesto.eje, gesto.eje === "y" ? -dy : -dx);
            if (!gesto.caja) { gesto = null; return; }

            gesto.moviendo = true;
            gesto.comportamiento = gesto.caja.style.scrollBehavior;
            gesto.caja.style.scrollBehavior = "auto";
            document.documentElement.style.userSelect = "none";
            window.getSelection()?.removeAllRanges();
        }

        if (gesto.eje === "y") gesto.caja.scrollTop -= evento.clientY - gesto.ultimoY;
        else gesto.caja.scrollLeft -= evento.clientX - gesto.ultimoX;
        gesto.ultimoX = evento.clientX;
        gesto.ultimoY = evento.clientY;
        evento.preventDefault();
    });

    document.addEventListener("pointerup", terminar);
    document.addEventListener("pointercancel", terminar);
    window.addEventListener("blur", terminar);

    // Mientras el dedo apenas empieza a moverse, que no alcance a marcar texto en azul.
    document.addEventListener("selectstart", evento => { if (gesto) evento.preventDefault(); });
    // Ni que "arrastre" la foto de un producto.
    document.addEventListener("dragstart", evento => { if (gesto && !evento.target.closest?.("[draggable=true]")) evento.preventDefault(); });
})();
