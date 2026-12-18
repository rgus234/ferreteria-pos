// Buscador del Centro de ayuda: filtra /site/ayuda/buscar.json en el navegador (sin servidor).
(function () {
    const campo = document.getElementById("ayBuscar");
    const caja = document.getElementById("ayResultados");
    if (!campo || !caja) return;

    let indice = null;
    const plano = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    async function cargar() {
        if (indice) return indice;
        try { indice = await (await fetch("/site/ayuda/buscar.json")).json(); } catch (e) { indice = []; }
        return indice;
    }

    campo.addEventListener("focus", cargar);
    campo.addEventListener("input", async () => {
        const palabras = plano(campo.value).split(/\s+/).filter(Boolean);
        if (!palabras.length) { caja.hidden = true; return; }
        const datos = await cargar();
        const puntuados = datos.map(d => {
            const titulo = plano(d.t), resto = plano(`${d.r} ${d.x}`);
            let puntos = 0;
            for (const p of palabras) {
                if (titulo.includes(p)) puntos += 5; else if (resto.includes(p)) puntos += 1; else return null;
            }
            return { d, puntos };
        }).filter(Boolean).sort((a, b) => b.puntos - a.puntos).slice(0, 8);

        caja.innerHTML = puntuados.length
            ? puntuados.map(({ d }) => `<a href="${d.u}"><strong>${esc(d.t)}</strong><span>${esc(d.r)}</span> <em>${esc(d.m || "")}</em></a>`).join("")
            : `<a href="/ayuda"><strong>No encontré eso</strong><span>Prueba con otras palabras o escríbenos a soporte@nexoposoficial.com</span></a>`;
        caja.hidden = false;
    });
    document.addEventListener("click", e => { if (!caja.contains(e.target) && e.target !== campo) caja.hidden = true; });
})();

// Abre la situacion de "Resolver un problema" que viene en el enlace (#grupo-n), tambien desde el buscador.
(function () {
    function abrirDesdeEnlace() {
        var id = decodeURIComponent((location.hash || "").slice(1));
        if (!id) return;
        var d = document.getElementById(id);
        if (d && d.tagName === "DETAILS") { d.open = true; d.scrollIntoView({ block: "center" }); }
    }
    window.addEventListener("hashchange", abrirDesdeEnlace);
    document.addEventListener("DOMContentLoaded", abrirDesdeEnlace);
})();

// Boton "Copiar enlace" de cada guia.
document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".ay-copiar");
    if (!b) return;
    var url = b.getAttribute("data-url");
    function listo() { var t = b.textContent; b.textContent = "Enlace copiado"; b.classList.add("ok"); setTimeout(function () { b.textContent = "Copiar enlace"; b.classList.remove("ok"); }, 2000); }
    function respaldo() { var i = document.createElement("input"); i.value = url; document.body.appendChild(i); i.select(); try { document.execCommand("copy"); listo(); } catch (x) { window.prompt("Copia este enlace:", url); } document.body.removeChild(i); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(listo, respaldo); else respaldo();
});
