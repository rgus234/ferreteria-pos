// Reloj de la pantalla de entrada: se elige el estilo, el color y el fondo; es del negocio (ajustes-negocio.js lo comparte).
// No toca la logica de entrada (config-auth.js); solo pinta la hora, el saludo y la hoja "Personalizar".
(() => {
    const login = document.getElementById("login");
    const reloj = document.getElementById("entReloj");
    const hoja = document.getElementById("entHoja");
    if (!login || !reloj || !hoja) return;

    const LLAVE = "nexoRelojEntrada";
    const OPCIONES = { reloj: ["fina", "gruesa", "apilada", "clasico", "simple"], color: ["#ffffff", "#8fd0ff", "#8ff0c6", "#ffd98a", "#ffaecb"], fondo: ["luces", "olas", "quieto"] };

    let guardado = {};
    try { guardado = JSON.parse(localStorage.getItem(LLAVE)) || {}; } catch (error) { guardado = {}; }

    const elegido = {};
    Object.entries(OPCIONES).forEach(([grupo, valores]) => { elegido[grupo] = valores.includes(guardado[grupo]) ? guardado[grupo] : valores[0]; });

    function analogico(ahora, conNumeros) {
        const seg = ahora.getSeconds();
        const min = ahora.getMinutes() + seg / 60;
        const hora = (ahora.getHours() % 12) + min / 60;
        const mano = (grados, largo, grosor, color) => `<line x1="0" y1="${largo * 0.14}" x2="0" y2="${-largo}" stroke="${color}" stroke-width="${grosor}" stroke-linecap="round" transform="rotate(${grados})"/>`;
        let marcas = "";

        for (let i = 0; i < 60; i++) {
            const grande = i % 5 === 0;
            if (!grande && !conNumeros) continue;
            marcas += `<line x1="0" y1="-160" x2="0" y2="${grande ? -142 : -152}" stroke="currentColor" stroke-opacity="${grande ? 0.95 : 0.4}" stroke-width="${grande ? 5 : 2}" stroke-linecap="round" transform="rotate(${i * 6})"/>`;
        }

        if (conNumeros) {
            for (let n = 1; n <= 12; n++) {
                const angulo = n * Math.PI / 6;
                marcas += `<text x="${115 * Math.sin(angulo)}" y="${-115 * Math.cos(angulo) + 11}" text-anchor="middle" font-size="31" font-weight="600" fill="currentColor">${n}</text>`;
            }
        }

        return `<svg class="ent-analogico" viewBox="-170 -170 340 340" aria-hidden="true"><circle r="168" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.22)"/>${marcas}${mano(hora * 30, 82, 11, "currentColor")}${mano(min * 6, 124, 7, "currentColor")}${mano(seg * 6, 134, 2.5, "#ff8a3d")}<circle r="7" fill="#ff8a3d"/></svg>`;
    }

    let ultimo = "";

    function pintar() {
        const ahora = new Date();
        const hora = ahora.getHours() % 12 || 12;
        const min = String(ahora.getMinutes()).padStart(2, "0");
        const html = elegido.reloj === "clasico" ? analogico(ahora, true)
            : elegido.reloj === "simple" ? analogico(ahora, false)
            : elegido.reloj === "apilada" ? `<span class="ent-apilada"><span>${String(hora).padStart(2, "0")}</span><span>${min}</span></span>`
            : `<span class="ent-digital ent-${elegido.reloj}">${hora}:${min}</span>`;

        if (html !== ultimo) {
            reloj.innerHTML = html;
            reloj.setAttribute("aria-label", `Son las ${hora}:${min}. Cambiar reloj`);
            ultimo = html;
        }

        const fecha = ahora.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
        document.getElementById("entFecha").textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1);

        const h = ahora.getHours();
        const saludo = document.getElementById("entSaludo");
        if (saludo) saludo.textContent = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
    }

    function aplicar() {
        login.style.setProperty("--ent-tinta", elegido.color);
        login.dataset.fondo = elegido.fondo;
        hoja.querySelectorAll("[data-grupo] button").forEach(boton => boton.classList.toggle("si", elegido[boton.parentElement.dataset.grupo] === boton.dataset.v));
        ultimo = "";
        pintar();
    }

    hoja.querySelectorAll("[data-grupo] button").forEach(boton => boton.addEventListener("click", () => {
        elegido[boton.parentElement.dataset.grupo] = boton.dataset.v;
        try { localStorage.setItem(LLAVE, JSON.stringify(elegido)); } catch (error) { /* sin espacio: se usa sin guardar */ }
        aplicar();
        window.nexoAjustes?.guardar();
    }));

    // Lo que llego del servidor (se cambio en otra computadora).
    window.nexoEntrada = {
        recargar() {
            let nuevo = {};
            try { nuevo = JSON.parse(localStorage.getItem(LLAVE)) || {}; } catch (error) { return; }
            Object.entries(OPCIONES).forEach(([grupo, valores]) => { if (valores.includes(nuevo[grupo])) elegido[grupo] = nuevo[grupo]; });
            aplicar();
        }
    };

    const abrirHoja = abierta => hoja.classList.toggle("abierta", abierta);
    document.getElementById("entPersonalizar").addEventListener("click", () => abrirHoja(!hoja.classList.contains("abierta")));
    reloj.addEventListener("click", () => abrirHoja(true));
    document.getElementById("entListo").addEventListener("click", () => abrirHoja(false));

    // Se llama justo antes de entrar (PIN correcto); no al reabrir el programa con la sesion guardada.
    window.animarEntradaNexo = () => {
        const sistema = document.getElementById("sistema");
        abrirHoja(false);
        login.classList.add("ent-saliendo");
        sistema?.classList.add("ent-llegando");
        setTimeout(() => {
            login.classList.remove("ent-saliendo");
            sistema?.classList.remove("ent-llegando");
        }, 950);
    };

    aplicar();
    // Solo se repinta mientras la pantalla de entrada se ve.
    setInterval(() => { if (login.offsetParent !== null || login.getClientRects().length) pintar(); }, 1000);
})();
