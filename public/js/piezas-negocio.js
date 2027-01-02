/* Piezas por negocio (computadora y celular). Lo que el negocio contesto al registrarse ("no vendo por peso", "no fio",
   "no manejo caducidades") se oculta; nada se borra y se vuelve a prender en Configuracion. Sin dato = se ve todo. */
(function () {
    const CLAVE = "nexoPiezasNegocio";
    const PIEZAS = [
        { id: "peso", texto: "Vender por peso o a granel", modulos: ["paquetes-granel", "armar-productos", "frutas-y-verduras"] },
        { id: "fiado", texto: "Fiar (ventas a crédito)", modulos: ["creditos"] },
        { id: "caducidad", texto: "Fechas de caducidad", modulos: ["por-vencer"] }
    ];
    // En una capa declarada primero: sus !important le ganan a los estilos con capas del formulario de producto.
    const ESTILOS = `@layer nexo-piezas {
        .sidebar [data-pieza-oculta="1"],
        body.sin-peso .tipo-producto-card[data-tipo-producto="granel"],
        body.sin-fiado [onclick="abrirCreditos()"],
        body.sin-fiado label:has(> #pagoMixtoCredito),
        body.sin-fiado .dalerta-credito,
        body.sin-fiado [data-tab="creditos"],
        body.sin-fiado [data-mas="creditos-tab"],
        body.sin-fiado .dueno-metodo-pago-boton[onclick*="'credito'"],
        body.sin-caducidad .campo-ficha-ubicacion:has(> #nuevaFechaCaducidad),
        body.sin-caducidad .campo-vida-util,
        body.sin-caducidad #nuevaFechaCaducidad,
        body.sin-caducidad [data-especial="porVencer"],
        body.sin-caducidad .tienda-seg [data-vista="revisar"] { display: none !important; }
        .piezas-negocio { margin-top: 14px; }
        .piezas-negocio label { display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: flex-start !important; gap: 10px; padding: 6px 0; cursor: pointer; }
        .piezas-negocio input { width: 20px !important; height: 20px !important; min-height: 0 !important; margin: 0 !important; flex: 0 0 auto !important; } }`;

    let estado = null; // { token, negocioId, piezas }
    let cargando = false;

    const leerLocal = () => { try { return JSON.parse(localStorage.getItem(CLAVE)); } catch (error) { return null; } };
    const guardarLocal = valor => { try { localStorage.setItem(CLAVE, JSON.stringify(valor)); } catch (error) { /* sin almacenamiento */ } };
    const activa = pieza => estado?.piezas?.[pieza] !== false;

    function aplicar() {
        if (!document.body) return;
        PIEZAS.forEach(pieza => {
            const apagada = !activa(pieza.id);
            document.body.classList.toggle(`sin-${pieza.id}`, apagada);
            pieza.modulos.forEach(modulo => {
                document.querySelectorAll(`.sidebar [data-shell-module="${modulo}"]`).forEach(boton => {
                    // solo se escribe si cambia: el menu vigila este atributo
                    if (apagada && boton.dataset.piezaOculta !== "1") boton.dataset.piezaOculta = "1";
                    if (!apagada && boton.dataset.piezaOculta) delete boton.dataset.piezaOculta;
                });
            });
        });
        pintarConfiguracion();
    }

    async function pedir(opciones) {
        if (typeof window.fetchAutenticado === "function") return window.fetchAutenticado("/negocio-actual/piezas", opciones);
        const respuesta = await fetch("/negocio-actual/piezas", opciones);
        const datos = await respuesta.json().catch(() => null);
        if (!respuesta.ok || !datos?.ok) throw new Error(datos?.error || "Sin conexión");
        return datos;
    }

    // Quien esta dentro ahora: si cambia (otra cuenta en el mismo equipo) se vuelve a preguntar.
    function sesion() {
        if (typeof window.tokenGuardado === "function") return window.tokenGuardado() || "";
        try { return (typeof configuracionNegocio === "function" && configuracionNegocio()?.negocioSlug) || ""; } catch (error) { return ""; }
    }

    async function cargar() {
        const token = sesion();
        if (cargando || (estado && estado.token === token)) return;
        if (typeof window.tokenGuardado === "function" && !token) return;

        cargando = true;
        try {
            const datos = await pedir();
            estado = { token, negocioId: datos.negocioId, piezas: datos.piezas || null };
            guardarLocal(estado);
        } catch (error) {
            const local = leerLocal(); // sin conexion: lo ultimo que se supo de ESTA cuenta
            estado = local && local.token === token ? local : null;
        } finally {
            cargando = false;
            aplicar();
        }
    }

    function pintarConfiguracion() {
        const lista = document.getElementById("configGirosLista");
        const previa = document.getElementById("piezasNegocio");
        if (!lista || !estado?.piezas) { previa?.remove(); return; }

        const caja = previa || document.createElement("div");
        if (!previa) {
            caja.id = "piezasNegocio";
            caja.className = "piezas-negocio";
            caja.innerHTML = `<strong>Qué usa tu negocio</strong>${PIEZAS.map(p => `<label><input type="checkbox" data-pieza="${p.id}"> ${p.texto}</label>`).join("")}<p data-aviso></p>`;
            caja.addEventListener("change", async evento => {
                const casilla = evento.target.closest("[data-pieza]");
                if (!casilla) return;
                const aviso = caja.querySelector("[data-aviso]");
                try {
                    const datos = await pedir({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [casilla.dataset.pieza]: casilla.checked }) });
                    estado = { ...estado, piezas: datos.piezas };
                    guardarLocal(estado);
                    aviso.textContent = "Guardado.";
                } catch (error) {
                    aviso.textContent = error.message;
                }
                aplicar();
            });
            lista.insertAdjacentElement("afterend", caja);
        }
        caja.querySelectorAll("[data-pieza]").forEach(casilla => { casilla.checked = activa(casilla.dataset.pieza); });
    }

    window.piezasNegocio = { activa, aplicar, refrescar: () => { estado = null; return cargar(); } };

    const estilo = document.createElement("style");
    estilo.textContent = ESTILOS;
    document.head.prepend(estilo);

    // Las pantallas (y la sesion) aparecen despues: se revisa cada par de segundos; solo pregunta al servidor si cambio la cuenta.
    setInterval(() => { cargar(); if (estado) aplicar(); }, 2000);
    cargar();
})();
