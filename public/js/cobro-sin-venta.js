// Cobro sin venta (boton en Caja): cantidad, motivo y NIP; se cobra en la terminal, se anota aparte y sale ticket.
(() => {
 const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
 const pesos = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
 const activa = () => typeof window.funcionBeta === "function" && window.funcionBeta("cobro_sin_venta");
 const negocio = () => (typeof configuracionNegocio === "function" && configuracionNegocio()) || {};
 const fechaDe = c => new Date(c.creado_at);
 const esDeHoy = c => fechaDe(c).toDateString() === new Date().toDateString();

 async function pedir(url, cuerpo) {
  const respuesta = await fetch(url, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : undefined);
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || datos.ok === false) throw new Error(datos.error || "No se pudo completar");
  return datos;
 }

 function ticket(c) {
  const n = negocio();
  return `<div style="text-align:center;margin-bottom:8px;">
    <h2 style="margin:0;font-size:20px;text-transform:uppercase;">${esc(n.ticketNombre || n.nombre || "")}</h2>
    <div style="font-weight:bold;margin-top:4px;">COBRO SIN VENTA</div>
    <div>${esc(fechaDe(c).toLocaleString("es-MX"))}</div>
   </div>
   <div style="display:flex;justify-content:space-between;font-weight:bold;font-size:18px;"><span>Cobrado con tarjeta</span><span>${pesos(c.monto)}</span></div>
   <div>Motivo: ${esc(c.motivo || "-")}</div>
   ${c.hecho_por ? `<div>Atendió: ${esc(c.hecho_por)}</div>` : ""}
   <div style="text-align:center;margin-top:10px;">No es una venta. No ampara mercancía.</div>
   <div style="margin-top:28px;border-top:1px solid #000;text-align:center;">Firma de recibido</div>`;
 }

 async function imprimir(c) {
  const enviado = await imprimirTicketPOS(ticket(c), negocio(), { abrirCajon: false, manual: true });
  if (!enviado) await alertaPOS("El cobro quedó anotado, pero el ticket no se pudo imprimir. Vuelve a imprimirlo desde la lista.", "Impresión", "alerta");
 }

 function capa(html) {
  document.getElementById("capaSinVenta")?.remove();
  const el = document.createElement("div");
  el.id = "capaSinVenta";
  el.style.cssText = "position:fixed;inset:0;background:rgba(10,14,22,.55);z-index:4000;display:flex;align-items:center;justify-content:center;padding:16px";
  el.innerHTML = `<div role="dialog" aria-modal="true" style="background:#fff;color:#0f172a;border-radius:14px;padding:20px;width:420px;max-width:100%;max-height:90vh;overflow:auto">${html}</div>`;
  // Las teclas de esta ventana no llegan a la caja (F8, Enter...).
  el.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") el.remove(); });
  document.body.appendChild(el);
  return el;
 }

 const campo = "width:100%;box-sizing:border-box;border:1.5px solid #c9d1de;border-radius:10px;padding:11px 13px;font-size:16px;margin:4px 0 12px;background:#fff;color:#0f172a";
 const azul = "background:#1f62c4;color:#fff;border:0;border-radius:10px;padding:12px 16px;font-weight:700;cursor:pointer";
 const claro = "background:#fff;color:#1f62c4;border:1.5px solid #1f62c4;border-radius:10px;padding:11px 16px;font-weight:700;cursor:pointer";

 async function abrir() {
  let estado;
  try { estado = await pedir("/cobro-terminal/estado"); } catch { estado = null; }
  if (!estado?.activo) return alertaPOS("Para esto se necesita la terminal conectada e internet.", "Cobro sin venta", "alerta");

  const el = capa(`<h3 style="margin:0 0 4px">Cobro sin venta</h3>
   <p style="margin:0 0 14px;color:#5a6577;font-size:14px">No cuenta como venta ni mueve el efectivo de la caja.</p>
   <form>
    <label>Cantidad<input name="monto" type="number" step="0.01" min="1" required style="${campo};font-size:28px;font-weight:800;text-align:center"></label>
    <label>Motivo<input name="motivo" list="motivosSinVenta" value="Devolver efectivo" maxlength="80" required style="${campo}"></label>
    <datalist id="motivosSinVenta"><option value="Devolver efectivo"></datalist>
    <label>NIP de administrador<input name="pin" type="password" inputmode="numeric" autocomplete="off" required style="${campo}"></label>
    <p data-error style="color:#b42318;margin:0 0 10px"></p>
    <div style="display:flex;justify-content:space-between;gap:10px"><button type="button" data-cerrar style="${claro}">Cancelar</button><button style="${azul}">Mandar a la terminal</button></div>
   </form>`);
  el.querySelector("[data-cerrar]").onclick = () => el.remove();
  const forma = el.querySelector("form");
  forma.monto.focus();
  forma.onsubmit = async e => {
   e.preventDefault();
   const boton = forma.querySelector("button:not([type])");
   const datos = { monto: Math.round(Number(forma.monto.value) * 100) / 100, motivo: forma.motivo.value.trim(), pin: forma.pin.value, referencia: `sinventa-${Date.now()}` };
   boton.disabled = true;
   try { await pedir("/cobro-sin-venta/autorizar", { pin: datos.pin }); }
   catch (error) { el.querySelector("[data-error]").textContent = error.message; boton.disabled = false; return; }
   el.remove();
   if (!(await cobroTerminalPOS.cobrar(datos.monto, datos.referencia, true))) return;
   registrar(datos);
  };
 }

 // La tarjeta ya se cobro: si no se puede anotar, se reintenta sin volver a cobrar.
 async function registrar(datos) {
  try {
   const { cobro } = await pedir("/cobro-sin-venta", datos);
   await imprimir(cobro);
   pintarEnCorte();
  } catch (error) {
   const el = capa(`<h3 style="margin:0 0 8px">La tarjeta YA se cobró ${pesos(datos.monto)}</h3><p>No se pudo anotar: ${esc(error.message)}. No la pases otra vez.</p><button style="${azul}">Anotar otra vez</button>`);
   el.querySelector("button").onclick = () => { el.remove(); registrar(datos); };
  }
 }

 let lista = [];
 async function verLista() {
  const hoy = lista.filter(esDeHoy);
  const el = capa(`<h3 style="margin:0 0 10px">Cobros sin venta de hoy</h3>
   ${hoy.length ? hoy.map((c, i) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #edf0f5"><span><b>${esc(fechaDe(c).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }))}</b> · ${esc(c.motivo)}<br><small>${esc(c.hecho_por)}</small></span><span style="text-align:right"><b>${pesos(c.monto)}</b><br><button type="button" data-i="${i}" style="border:0;background:none;color:#1f62c4;cursor:pointer;padding:0">Imprimir</button></span></div>`).join("") : "<p>Hoy no hay ninguno.</p>"}
   <div style="display:flex;justify-content:flex-end;margin-top:14px"><button type="button" data-cerrar style="${claro}">Cerrar</button></div>`);
  el.querySelector("[data-cerrar]").onclick = () => el.remove();
  el.querySelectorAll("[data-i]").forEach(b => { b.onclick = () => imprimir(hoy[Number(b.dataset.i)]); });
 }

 // Los botones se ponen aqui, cuando ya se sabe si el negocio tiene la funcion (la pantalla de Caja se arma antes).
 function pintarBotones() {
  const zona = document.getElementById("cajaSinVenta");
  if (!zona) return;
  zona.style.display = activa() ? "contents" : "none";
 }

 // Renglon aparte en el corte rapido del turno.
 async function pintarEnCorte(turno, resumen) {
  if (turno !== undefined) ultimo = { turno, resumen };
  const contenedor = document.getElementById("cajaCorteRapido");
  if (!contenedor || !activa() || !ultimo?.turno) return;
  try { lista = (await pedir(`/cobro-sin-venta?turno=${ultimo.turno.id}`)).cobros; } catch { return; }
  const delTurno = lista.filter(c => c.turno_id === ultimo.turno.id);
  const total = delTurno.reduce((s, c) => s + Number(c.monto), 0);
  contenedor.querySelector("[data-sin-venta]")?.remove();
  const tarjeta = Number(ultimo.resumen?.tarjeta || 0) + Number(ultimo.resumen?.abonoTarjeta || 0);
  contenedor.insertAdjacentHTML("beforeend", `<div data-sin-venta>
   <div class="caja-corte-fila"><span>Cobros sin venta (no suman a ventas)</span><b>${pesos(total)}</b></div>
   ${total ? `<div class="caja-corte-fila"><span>Debe verse en la terminal, antes de comisión</span><b>${pesos(tarjeta + total)}</b></div>` : ""}
  </div>`);
 }
 let ultimo = null;

 window.cobroSinVentaPOS = { activa, abrir, verLista, pintarBotones, pintarEnCorte };
})();
