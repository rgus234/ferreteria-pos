/* La computadora imprime los tickets que se piden desde el celular. Solo en la app de escritorio con impresion sin ventanas
   (directa o silenciosa): con ventana de Windows se quedaria esperando a que alguien le diera clic. */
(function () {
    if (!window.nexoDesktop) return;
    let ocupado = false;

    const imprimeSola = () => {
        const c = (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};
        return c.impresionDirecta === true || c.impresionSilenciosa === true;
    };

    async function imprimir(trabajo) {
        const config = (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};
        const html = htmlTicketDesdeVentaPOS(await obtenerVentaDetallePOS(trabajo.ventaId));
        const abrir = trabajo.abrirCajon === true;
        return imprimirTicketPOS(html, abrir ? config : { ...config, abrirCajonDespuesTicket: false }, { abrirCajon: abrir, manual: true });
    }

    async function revisar() {
        if (ocupado || !imprimeSola()) return;
        ocupado = true;
        try {
            const respuesta = await fetch("/tickets-cola");
            if (!respuesta.ok) return;
            for (const trabajo of (await respuesta.json()).trabajos || []) {
                let ok = false;
                try { ok = (await imprimir(trabajo)) !== false; } catch (error) { console.error("Ticket del celular:", error); }
                await fetch(`/tickets-cola/${trabajo.id}/listo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ok }) });
            }
        } catch (error) { /* sin internet: se reintenta solo */ } finally { ocupado = false; }
    }

    setInterval(revisar, 4000);
})();
