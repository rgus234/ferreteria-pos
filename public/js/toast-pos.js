/* Toasts no bloqueantes del POS -- pila fija arriba a la derecha.
   A diferencia de dialogoPOS() (config-auth.js), que reusa un solo
   nodo del DOM para un modal a la vez, aqui cada llamada crea su
   propio nodo -- puede haber varios toasts visibles al mismo tiempo. */

const TOAST_POS_MAX_VISIBLES = 5;
const TOAST_POS_AUTOCIERRE_MS = 3500;

const TOAST_POS_ICONOS = {
 info: "i",
 exito: "OK",
 alerta: "!",
 peligro: "!"
};

function contenedorToastPOS() {
 let contenedor =
 document.getElementById("toastStackPOS");

 if (!contenedor) {
 contenedor = document.createElement("div");
 contenedor.id = "toastStackPOS";
 contenedor.className = "toast-pos-stack";
 document.body.appendChild(contenedor);
 }

 return contenedor;
}

function escaparToastPOS(valor) {
 return String(valor ?? "")
 .replace(/&/g, "&amp;")
 .replace(/</g, "&lt;")
 .replace(/>/g, "&gt;")
 .replace(/"/g, "&quot;");
}

function cerrarToastPOS(tarjeta) {
 if (!tarjeta || tarjeta.dataset.cerrando === "1") return;

 tarjeta.dataset.cerrando = "1";
 tarjeta.classList.add("saliendo");

 setTimeout(() => tarjeta.remove(), 180);
}

// Si el aviso es un error conocido, muestra su codigo NX-xxx con enlace a la ayuda.
function codigoErrorToastPOS(mensaje, tipo) {
 if (tipo !== "peligro" && tipo !== "alerta") return "";
 const codigo = typeof window.codigoDeError === "function" ? window.codigoDeError(mensaje) : null;
 if (!codigo) return "";
 return `<a class="toast-pos-codigo" href="https://nexoposoficial.com/ayuda/errores/${codigo.toLowerCase()}" target="_blank" rel="noopener">Código ${codigo} · Qué significa</a>`;
}

function mostrarToastPOS(mensaje, opciones = {}) {
 const {
 titulo = "Aviso",
 tipo = "info",
 autoDismiss = null,
 accion = null,
 sinCerrar = false
 } = typeof opciones === "string"
 ? { titulo: opciones }
 : opciones;

 // Con el asistente de inicio abierto, los avisos de rutina ("Caja cerrada",
 // recordatorios) solo estorban a quien esta configurando su negocio: los de
 // error si se muestran.
 if (tipo !== "peligro" && document.getElementById("asistenteInicio")) return null;

 const contenedor =
 contenedorToastPOS();

 while (contenedor.children.length >= TOAST_POS_MAX_VISIBLES) {
 cerrarToastPOS(contenedor.firstElementChild);
 }

 const tarjeta =
 document.createElement("div");

 tarjeta.className = `toast-pos-card toast-${tipo}`;

 tarjeta.innerHTML = `
 <div class="toast-pos-icon">${TOAST_POS_ICONOS[tipo] || "i"}</div>
 <div class="toast-pos-body">
 <strong>${escaparToastPOS(titulo)}</strong>
 <p>${escaparToastPOS(mensaje)}</p>
 ${codigoErrorToastPOS(mensaje, tipo)}
 ${
 accion
 ? `<a href="#" class="toast-pos-accion">${escaparToastPOS(accion.texto || "Ver mas")}</a>`
 : ""
 }
 </div>
 ${sinCerrar ? "" : `<button type="button" class="toast-pos-cerrar" aria-label="Cerrar">&times;</button>`}
 `;

 contenedor.appendChild(tarjeta);

 tarjeta.querySelector(".toast-pos-cerrar")
 ?.addEventListener("click", () => cerrarToastPOS(tarjeta));

 if (accion?.onClick) {
 tarjeta.querySelector(".toast-pos-accion")
 ?.addEventListener("click", event => {
 event.preventDefault();
 cerrarToastPOS(tarjeta);
 accion.onClick();
 });
 }

 const cierreAutomatico =
 sinCerrar
 ? null
 : autoDismiss !== null
 ? autoDismiss
 : (tipo === "exito" || tipo === "info")
 ? TOAST_POS_AUTOCIERRE_MS
 : null;

 if (cierreAutomatico) {
 setTimeout(() => cerrarToastPOS(tarjeta), cierreAutomatico);
 }

 return tarjeta;
}

window.mostrarToastPOS = mostrarToastPOS;
