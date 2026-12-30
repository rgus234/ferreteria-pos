/* Avisos, preguntas y capturas con el diseño de Nexo, en lugar de las ventanas grises del navegador.
   nexoConfirmar(mensaje) -> true/false · nexoPedir(mensaje, valor, {tipo}) -> texto o null · alert() tambien sale con este diseño.
   En la computadora se usa el dialogo del punto de venta, que ya existe. */
(function () {
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    // Si la pregunta habla de borrar, quitar o cancelar, el boton va en rojo.
    const PELIGRO = /borrar|eliminar|quitar|descartar|dar de baja|cancelar|suspender|vaciar|cerrar (la )?sesi|se va a cerrar|desconectar|salir sin|rechazar/i;

    function estilos() {
        if (document.getElementById("nxdEstilos")) return;
        const e = document.createElement("style");
        e.id = "nxdEstilos";
        e.textContent = `.nxd-capa{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(10,14,22,.55);animation:nxd-f .15s ease-out}
.nxd-capa .nxd{width:100%;max-width:360px;max-height:85vh;overflow:auto;background:#fff;color:#16202c;border-radius:20px;padding:22px 20px 16px;box-shadow:0 24px 60px rgba(10,14,22,.35);text-align:center;font-family:inherit;animation:nxd-s .18s ease-out}
.nxd-icono{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;display:grid;place-items:center;font-size:26px;font-weight:800;background:#eaf2fd;color:#1f62c4}
.nxd-peligro .nxd-icono{background:#fdecec;color:#b42318}
.nxd-capa h3{margin:0 0 8px;font-size:19px;line-height:1.3;color:#16202c}
.nxd-capa p{margin:0;font-size:15.5px;line-height:1.45;color:#4b5666;white-space:pre-line;overflow-wrap:anywhere}
.nxd-capa input{width:100%;box-sizing:border-box;margin:14px 0 0;height:48px;padding:0 14px;font-size:18px;text-align:center;border:1.5px solid #cdd5e0;border-radius:12px;background:#fff;color:#16202c}
.nxd-capa input:focus{border-color:#1f62c4;outline:none}
.nxd-botones{display:flex;gap:10px;margin-top:18px}
.nxd-capa .nxd-botones button{flex:1;min-height:48px;margin:0;border-radius:12px;font:inherit;font-weight:700;font-size:15.5px;cursor:pointer;border:1.5px solid #cdd5e0;background:#fff;color:#16202c}
.nxd-capa .nxd-botones button.nxd-si{background:#1f62c4;border-color:#1f62c4;color:#fff}
.nxd-capa .nxd-peligro .nxd-botones button.nxd-si{background:#b42318;border-color:#b42318}
@keyframes nxd-f{from{opacity:0}}@keyframes nxd-s{from{transform:translateY(12px);opacity:0}}`;
        document.head.appendChild(e);
    }

    // Uno a la vez: si llega otro aviso mientras hay uno abierto, espera su turno.
    let cola = Promise.resolve();
    function abrir(opciones) {
        const turno = cola.then(() => pintar(opciones));
        cola = turno.catch(() => {});
        return turno;
    }

    function pintar({ mensaje, titulo, aceptar, cancelar, peligro, entrada, valor, tipo }) {
        estilos();
        return new Promise(resolver => {
            const capa = document.createElement("div");
            capa.className = "nxd-capa";
            capa.innerHTML = `<div class="nxd ${peligro ? "nxd-peligro" : ""}" role="alertdialog" aria-modal="true">
                <div class="nxd-icono" aria-hidden="true">${peligro ? "!" : cancelar ? "?" : "i"}</div>
                ${titulo ? `<h3>${esc(titulo)}</h3>` : ""}<p>${esc(mensaje)}</p>
                ${entrada ? `<input type="${tipo === "password" ? "password" : "text"}" ${tipo === "password" ? 'inputmode="numeric"' : ""} autocomplete="off" value="${esc(valor)}">` : ""}
                <div class="nxd-botones">${cancelar ? `<button type="button" class="nxd-no">${esc(cancelar)}</button>` : ""}<button type="button" class="nxd-si">${esc(aceptar)}</button></div></div>`;
            const campo = () => capa.querySelector("input");
            const terminar = ok => {
                document.removeEventListener("keydown", teclas, true);
                const texto = campo()?.value;
                capa.remove();
                resolver(entrada ? (ok ? texto : null) : ok);
            };
            const teclas = e => {
                e.stopPropagation();
                if (e.key === "Escape") { e.preventDefault(); terminar(false); }
                if (e.key === "Enter") { e.preventDefault(); terminar(true); }
            };
            // Los toques no llegan a lo que este detras (que a veces se cierra al tocar fuera).
            capa.addEventListener("click", e => {
                e.stopPropagation();
                if (e.target.closest(".nxd-si")) terminar(true);
                else if (e.target.closest(".nxd-no")) terminar(false);
            });
            document.addEventListener("keydown", teclas, true);
            document.body.appendChild(capa);
            (campo() || capa.querySelector(".nxd-si")).focus();
        });
    }

    // La pregunta final va de titulo y lo demas de explicacion.
    function partir(mensaje) {
        const texto = String(mensaje ?? "").trim();
        const corte = texto.search(/¿[^¿]*\?$/);
        return corte > 0 ? { titulo: texto.slice(corte), mensaje: texto.slice(0, corte).trim() } : { titulo: "", mensaje: texto };
    }

    window.nexoConfirmar = function (mensaje, opciones = {}) {
        if (typeof window.confirmarPOS === "function") return window.confirmarPOS(mensaje);
        const peligro = opciones.peligro ?? PELIGRO.test(String(mensaje));
        return abrir({ ...(opciones.titulo ? { titulo: opciones.titulo, mensaje } : partir(mensaje)), aceptar: opciones.aceptar || "Sí", cancelar: opciones.cancelar || "No", peligro });
    };

    window.nexoPedir = function (mensaje, valor = "", opciones = {}) {
        if (opciones.tipo === "password" && typeof window.pedirPasswordPOS === "function") return window.pedirPasswordPOS(mensaje);
        if (opciones.tipo !== "password" && typeof window.pedirTextoPOS === "function") return window.pedirTextoPOS(mensaje, valor);
        return abrir({ mensaje, entrada: true, valor, tipo: opciones.tipo, aceptar: "Aceptar", cancelar: "Cancelar" });
    };

    window.nexoAvisar = function (mensaje, titulo = "") {
        return abrir({ mensaje: String(mensaje ?? ""), titulo, aceptar: "Entendido" });
    };

    // La computadora define despues su propio alert (config-auth.js); en el celular se queda este.
    window.alert = mensaje => { window.nexoAvisar(mensaje); };
})();
