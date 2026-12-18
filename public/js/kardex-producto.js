/* Kardex por producto: la historia de entradas y salidas de un producto (GET /productos/:id/kardex).
   Se abre desde el boton de movimientos de la fila de Inventario y desde "Ver detalles". Solo lectura. */

const KARDEX_ETIQUETAS = { venta: "Venta", devolucion: "Devolución", cambio: "Cambio", recepcion: "Recepción", ajuste: "Ajuste", conteo: "Conteo" };

function kardexEscapar(t) {
 return String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function kardexNumero(n) {
 return Number(n).toLocaleString("es-MX", { maximumFractionDigits: 3 });
}

function kardexFecha(f) {
 const d = new Date(f);
 return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

async function abrirKardexProducto(id, dias) {
 let modal = document.getElementById("modalKardexProductoPOS");
 if (!modal) {
  modal = document.createElement("div");
  modal.id = "modalKardexProductoPOS";
  modal.className = "modal-personalizado modal-kardex";
  document.body.appendChild(modal);
 }
 const cerrar = () => { modal.style.display = "none"; modal.innerHTML = ""; };
 modal.style.display = "flex";
 modal.innerHTML = `<div class="modal-card kardex-card"><div class="modal-card-header"><div><span>Movimientos</span><h3>Cargando...</h3></div><button type="button" class="detalle-producto-cerrar" data-k="cerrar">Cerrar</button></div></div>`;
 modal.querySelector("[data-k='cerrar']").onclick = cerrar;

 let datos;
 try {
  const respuesta = await fetch(`/productos/${encodeURIComponent(id)}/kardex?dias=${dias || 90}`);
  datos = await respuesta.json();
  if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo cargar");
 } catch (error) {
  modal.querySelector("h3").textContent = "No se pudieron cargar los movimientos";
  return;
 }

 const p = datos.producto;
 const filas = datos.movimientos.map(m => {
  const mueve = m.entrada > 0 ? `<b class="kardex-entra">+${kardexNumero(m.entrada)}</b>` : `<b class="kardex-sale">-${kardexNumero(m.salida)}</b>`;
  const antesDespues = m.antes !== undefined ? ` <small>(de ${kardexNumero(m.antes)} a ${kardexNumero(m.despues)})</small>` : "";
  return `<tr><td>${kardexEscapar(kardexFecha(m.fecha))}</td><td><span class="kardex-tipo kardex-${m.tipo}">${KARDEX_ETIQUETAS[m.tipo] || m.tipo}</span></td><td>${kardexEscapar(m.detalle)}${antesDespues}${m.usuario ? `<small class="kardex-quien"> · ${kardexEscapar(m.usuario)}</small>` : ""}</td><td class="kardex-num">${mueve}</td></tr>`;
 }).join("");

 modal.innerHTML = `
 <div class="modal-card kardex-card">
  <div class="modal-card-header">
   <div><span>Movimientos · últimos ${datos.dias} días</span><h3>${kardexEscapar(p.nombre)}</h3></div>
   <button type="button" class="detalle-producto-cerrar" data-k="cerrar">Cerrar</button>
  </div>
  <div class="kardex-resumen">
   <div><span>Hoy hay</span><strong>${kardexNumero(p.existencia)}</strong></div>
   <div><span>Entró</span><strong class="kardex-entra">+${kardexNumero(datos.totales.entradas)}</strong></div>
   <div><span>Salió</span><strong class="kardex-sale">-${kardexNumero(datos.totales.salidas)}</strong></div>
  </div>
  <div class="kardex-rango">
   Ver:
   ${[30, 90, 365].map(d => `<button type="button" class="${d === datos.dias ? "activo" : ""}" data-dias="${d}">${d === 365 ? "1 año" : d + " días"}</button>`).join("")}
  </div>
  ${datos.movimientos.length ? `<div class="kardex-tabla"><table><thead><tr><th>Fecha</th><th>Qué pasó</th><th>Detalle</th><th class="kardex-num">Cantidad</th></tr></thead><tbody>${filas}</tbody></table></div>` : `<p class="kardex-vacio">No hay movimientos en este periodo.</p>`}
  <p class="kardex-nota">${datos.recortado ? "Se muestran los más recientes. " : ""}Aquí aparecen ventas, cambios, recepciones, ajustes y conteos. Lo que se mueve con Armar productos todavía no se anota aquí.</p>
 </div>`;
 modal.querySelector("[data-k='cerrar']").onclick = cerrar;
 modal.querySelectorAll("[data-dias]").forEach(b => { b.onclick = () => abrirKardexProducto(id, Number(b.dataset.dias)); });
}
