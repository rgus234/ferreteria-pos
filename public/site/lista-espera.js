// "Quiero Nexo Mostrador" / "Avisame cuando salga Nexo Recargas": llega al panel de Nexo y por correo (mismo aviso que los demas contactos).
document.querySelectorAll(".nv-espera").forEach(function (forma) {
    forma.addEventListener("submit", async function (evento) {
        evento.preventDefault();
        var aviso = forma.querySelector(".nv-aviso");
        var boton = forma.querySelector("button");
        var datos = Object.fromEntries(new FormData(forma));
        datos.negocio = "(por definir)";
        datos.mensaje = "Plan: " + forma.getAttribute("data-plan");
        boton.disabled = true;
        aviso.textContent = "Enviando…";
        try {
            var respuesta = await fetch("/api/contacto-landing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });
            var cuerpo = await respuesta.json();
            if (!respuesta.ok) throw new Error(cuerpo.error);
            forma.reset();
            aviso.textContent = "Listo, te avisamos por WhatsApp.";
        } catch (error) {
            aviso.textContent = (error.message || "No se pudo enviar") + ". También puedes escribirnos por WhatsApp.";
            boton.disabled = false;
        }
    });
});
