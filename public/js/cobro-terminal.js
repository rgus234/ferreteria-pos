// Cobro con terminal: manda el total, espera y solo deja registrar la venta si el pago paso.
const cobroTerminalPOS = (() => {
 const pesos = n => "$" + Number(n).toFixed(2);

 async function pedir(url, cuerpo) {
  const respuesta = await fetch(url, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : undefined);
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo hablar con la terminal");
  return datos;
 }

 // true = registrar la venta; false = no se cobro, se regresa al carrito.
 async function cobrar(monto, referencia, esAbono = false) {
  // Lo mismo sirve para una venta y para un abono de credito: solo cambian las palabras.
  const registro = esAbono ? "el pago" : "la venta";
  let estado;
  try {
   estado = await pedir("/cobro-terminal/estado");
  } catch {
   return true; // sin respuesta (sin internet): se cobra como hoy, tecleando en la terminal
  }
  if (!estado.activo) return true;

  return new Promise(resolver => {
   const capa = document.createElement("div");
   capa.className = "ct-capa";
   capa.setAttribute("role", "dialog");
   capa.setAttribute("aria-modal", "true");
   document.body.appendChild(capa);

   let orden = null, vigilante = null, terminado = false;

   // Mientras se espera el pago el teclado no llega a la caja (F8, Enter...).
   const teclas = evento => {
    evento.stopPropagation();
    if (evento.key === "Escape") { evento.preventDefault(); cancelar(); }
    else if (evento.key !== "Tab" && !(evento.key === "Enter" && capa.contains(evento.target))) evento.preventDefault();
   };
   window.addEventListener("keydown", teclas, true);

   const terminar = valor => {
    if (terminado) return;
    terminado = true;
    clearInterval(vigilante);
    window.removeEventListener("keydown", teclas, true);
    capa.remove();
    resolver(valor);
   };

   const pintar = (clase, titulo, texto, botones) => {
    capa.innerHTML = `<div class="ct-caja ${clase}"><div class="ct-monto">${pesos(monto)}</div><h2>${titulo}</h2><p>${texto}</p><div class="ct-botones">${botones.map((b, i) => `<button type="button" data-i="${i}" class="${b.clase || ""}">${b.texto}</button>`).join("")}</div></div>`;
    capa.querySelectorAll("button").forEach(boton => { boton.onclick = botones[Number(boton.dataset.i)].accion; });
    capa.querySelector("button")?.focus();
   };

   const mostrar = datos => {
    if (terminado) return;
    if (datos.estado === "aprobado") {
     clearInterval(vigilante);
     pintar("ct-ok", "✓ Pago aprobado", `Registrando ${registro}…`, []);
     setTimeout(() => terminar(true), 900);
    } else if (datos.estado !== "esperando") {
     clearInterval(vigilante);
     const motivo = { rechazado: "La tarjeta fue rechazada", cancelado: "Cobro cancelado", vencido: "Pasó el tiempo y no se pagó" }[datos.estado];
     pintar("ct-mal", motivo, esAbono ? "No se registró ningún pago." : "No se registró ninguna venta.", [
      { texto: "Intentar otra vez", accion: enviar },
      { texto: "Cobrar de otra forma", clase: "ct-claro", accion: () => terminar(false) }
     ]);
    }
   };

   const fallo = error => {
    clearInterval(vigilante);
    pintar("ct-mal", "No hay conexión con la terminal", `${String(error.message).replace(/[<>&]/g, "")}. Revisa la terminal antes de cobrar otra vez.`, [
     { texto: "Intentar otra vez", accion: enviar },
     { texto: "Ya pagó en la terminal: registrar", clase: "ct-claro", accion: () => terminar(true) },
     { texto: esAbono ? "Volver al abono" : "Volver al carrito", clase: "ct-claro", accion: () => terminar(false) }
    ]);
   };

   async function cancelar() {
    if (!orden) return terminar(false);
    try {
     const datos = await pedir(`/cobro-terminal/ordenes/${orden.id}/cancelar`, {});
     if (datos.estado === "cancelado") return terminar(false);
     mostrar(datos);
     const aviso = capa.querySelector("p");
     if (datos.estado === "esperando" && aviso) aviso.textContent = "La terminal ya tiene el cobro: cancélalo también ahí.";
    } catch (error) { fallo(error); }
   }

   const simular = resultado => async () => {
    try { mostrar(await pedir(`/cobro-terminal/ordenes/${orden.id}/simular`, { resultado })); }
    catch (error) { fallo(error); }
   };

   async function enviar() {
    clearInterval(vigilante);
    orden = null;
    pintar("", "Enviando a la terminal…", "", []);
    try {
     orden = await pedir("/cobro-terminal/ordenes", { monto, referencia });
     pintar("", "Cobra en la terminal", "El cliente acerca o inserta su tarjeta.", [
      ...(estado.simulado ? [
       { texto: "Prueba: sí pagó", accion: simular("aprobado") },
       { texto: "Prueba: tarjeta rechazada", clase: "ct-claro", accion: simular("rechazado") }
      ] : []),
      { texto: "Cancelar cobro", clase: "ct-claro", accion: cancelar }
     ]);
     mostrar(orden);
     let fallas = 0;
     vigilante = setInterval(async () => {
      try {
       const datos = await pedir(`/cobro-terminal/ordenes/${orden.id}`);
       fallas = 0;
       if (datos.estado !== "esperando") mostrar(datos);
      } catch (error) {
       if (++fallas >= 4) fallo(error);
      }
     }, 1500);
    } catch (error) { fallo(error); }
   }

   enviar();
  });
 }

 return { cobrar };
})();
