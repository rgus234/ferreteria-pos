/* Pedirle a la computadora del negocio que imprima un ticket (tickets-cola-server.js). */
(function () {
    const avisar = texto => { if (typeof mostrarToastDueno === "function") mostrarToastDueno(texto); };
    let enviando = false;

    async function activa() {
        try { return (await fetchAutenticado("/tickets-cola/computadora")).activa === true; } catch (error) { return false; }
    }

    // pedido: { folio, abrirCajon }
    async function enviar(pedido) {
        if (enviando) return true;
        enviando = true;
        try {
            const { id } = await fetchAutenticado("/tickets-cola", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pedido) });
            avisar("Mandado a la computadora…");
            for (let i = 0; i < 15; i++) {
                await new Promise(r => setTimeout(r, 2000));
                const { estado } = await fetchAutenticado(`/tickets-cola/${id}`);
                if (estado === "impreso") { avisar("Ticket impreso."); return true; }
                if (estado === "error") { avisar("La computadora no pudo imprimir. Revisa la impresora."); return true; }
            }
            avisar("La computadora no contestó. Revisa que Nexo esté abierto.");
            return true;
        } catch (error) {
            avisar(error.message || "No se pudo mandar el ticket.");
            return false;
        } finally {
            enviando = false;
        }
    }

    window.ticketEnCompu = { activa, enviar };
})();
