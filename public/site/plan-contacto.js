// Formulario de las páginas de cada plan: llega al panel de Nexo y por correo.
document.querySelectorAll(".nv-contacto:not(.nv-compra)").forEach(function (forma) {
    forma.addEventListener("submit", async function (evento) {
        evento.preventDefault();
        var aviso = forma.querySelector(".nv-aviso");
        var boton = forma.querySelector("button");
        var datos = Object.fromEntries(new FormData(forma));
        datos.mensaje = "Plan: " + forma.getAttribute("data-plan") + (datos.mensaje ? " | " + datos.mensaje : "");
        boton.disabled = true;
        aviso.textContent = "Enviando…";
        try {
            var respuesta = await fetch("/api/contacto-landing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });
            var cuerpo = await respuesta.json();
            if (!respuesta.ok) throw new Error(cuerpo.error);
            forma.reset();
            aviso.textContent = "Listo, recibimos tus datos. Te vamos a contactar.";
        } catch (error) {
            aviso.textContent = (error.message || "No se pudo enviar") + ". También puedes escribirnos por WhatsApp.";
            boton.disabled = false;
        }
    });
});

// Compra y renovación en línea: se manda a la pantalla de pago de Stripe.
document.querySelectorAll(".nv-compra").forEach(function (forma) {
    forma.addEventListener("submit", async function (evento) {
        evento.preventDefault();
        var aviso = forma.querySelector(".nv-aviso");
        var boton = forma.querySelector("button");
        boton.disabled = true;
        aviso.textContent = "Abriendo el pago…";
        try {
            var respuesta = await fetch(forma.getAttribute("data-ruta"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(forma))) });
            var cuerpo = await respuesta.json();
            if (!respuesta.ok) throw new Error(cuerpo.error);
            location.href = cuerpo.url;
        } catch (error) {
            aviso.textContent = (error.message || "No se pudo abrir el pago") + ".";
            boton.disabled = false;
        }
    });
});

// Quien dijo que tiene abarrotes ve capturas de abarrotes.
try {
    if (localStorage.getItem("nexoSitioGiro") === "abarrotes") {
        document.querySelectorAll('img[src*="/site/img/ferr-pc-"]').forEach(function (img) {
            img.src = img.getAttribute("src").replace("ferr-pc-", "pc-");
            img.alt = "Nexo funcionando en la computadora de una tienda de abarrotes, con datos de ejemplo";
        });
    }
} catch (e) { /* sin almacenamiento: se queda la captura normal */ }
