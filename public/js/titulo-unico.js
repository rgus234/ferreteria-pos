// Titulo unico: si el encabezado de la pantalla repite exactamente el titulo de la barra de arriba, se oculta (queda la descripcion).
// Solo presentacion: no quita nada, solo marca el encabezado repetido con una clase.
(function () {
    const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
    let pendiente = false;

    function revisar() {
        pendiente = false;
        const titulo = norm(document.getElementById("topbarTituloPOS")?.textContent);
        document.querySelectorAll(".contenido h1, .contenido h2").forEach(h => {
            const pantalla = h.closest('[id^="pantalla"]');
            const repetido = Boolean(titulo && pantalla && norm(h.textContent) === titulo && !h.closest("header.topbar-pos, .modal, [role=dialog]"));
            h.classList.toggle("nx-titulo-repetido", repetido);
        });
    }

    function programar() {
        if (pendiente) return;
        pendiente = true;
        setTimeout(revisar, 120);
    }

    function iniciar() {
        const contenido = document.querySelector(".contenido");
        if (!contenido) return;
        new MutationObserver(programar).observe(contenido, { childList: true, subtree: true, characterData: true });
        programar();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
