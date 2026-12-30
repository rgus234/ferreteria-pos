(() => {
 if (window.__fase6Caja) return;
 window.__fase6Caja = true;

 const num = valor => Number.isFinite(Number(valor)) ? Number(valor) : 0;
 const money = valor => typeof dinero === "function" ? dinero(valor) : "$" + num(valor).toFixed(2);
 const icono = nombre => typeof iconoUISVG === "function" ? iconoUISVG(nombre) : "";
 const esc = valor => String(typeof limpiarTextoUI === "function" ? limpiarTextoUI(valor ?? "") : (valor ?? ""))
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

 const MOTIVOS_APERTURA = ["Apertura de turno", "Fondo fijo diario", "Cambio de turno", "Otro"];
 const CONCEPTOS_MOVIMIENTO = ["Venta en efectivo", "Pago a proveedor", "Deposito bancario", "Retiro de dueno", "Cambio / vueltos", "Gasto menor", "Ajuste de caja"];

 const BILLETES_MXN = [
  { valor: 20, img: "/img/dinero/billete-20.png" },
  { valor: 50, img: "/img/dinero/billete-50.png" },
  { valor: 100, img: "/img/dinero/billete-100.png" },
  { valor: 200, img: "/img/dinero/billete-200.png" },
  { valor: 500, img: "/img/dinero/billete-500.png" },
  { valor: 1000, img: "/img/dinero/billete-1000.png" }
 ];
 const MONEDAS_MXN = [
  { valor: 0.5, img: "/img/dinero/moneda-050.png" },
  { valor: 1, img: "/img/dinero/moneda-1.png" },
  { valor: 2, img: "/img/dinero/moneda-2.png" },
  { valor: 5, img: "/img/dinero/moneda-5.png" },
  { valor: 10, img: "/img/dinero/moneda-10.png" },
  { valor: 20, img: "/img/dinero/moneda-20.png" }
 ];

 const estado = {
  turno: null,
  resumen: null,
  resumenAyer: null,
  movs: [],
  cortes: [],
  verTodosMovimientos: false,
  motivoApertura: "",
  motivoAperturaOtro: "",
  fondoInicial: "",
  notasAbrir: "",
  contador: { destino: null, mostrarMonedas: false, cantidades: {} }
 };

 let cronometroInterval = null;

 function hide() {
  if (typeof ocultarPantallasPrincipales === "function") {
   ocultarPantallasPrincipales();
   return;
  }
  [
   "pantallaInicio", "pantallaPuntoVenta", "pantallaInventario", "pantallaCategoriasInventario",
   "pantallaCatalogo", "pantallaClientes", "pantallaCreditos", "pantallaProveedores", "pantallaInventarioBajo",
   "pantallaReportes", "pantallaConfiguracion", "pantallaRecepcionMercancia", "pantallaPedidosProveedor",
   "pantallaAjustesInventario", "pantallaFinanzas", "pantallaCaja"
  ].forEach(id => {
   const el = document.getElementById(id);
   if (el) el.style.display = "none";
  });
 }

 function screen() {
  const main = document.querySelector("main.contenido") || document.getElementById("sistema");
  if (!main || document.getElementById("pantallaCaja")) return;

  const seccion = document.createElement("section");
  seccion.id = "pantallaCaja";
  seccion.style.display = "none";
  seccion.innerHTML = `
   <div class="caja-shell">
    <div class="caja-header">
     <span class="caja-header-icono">${icono("wallet")}</span>
     <div class="caja-header-texto">
      <h2>Caja</h2>
      <p>Gestiona tu sesion de caja y movimientos de efectivo</p>
     </div>
     <button type="button" class="caja-btn-historial" onclick="abrirHistorialCajas()">${icono("clock")} Ver historial de cajas</button>
    </div>

    <div id="cajaEstadoSesion"></div>
    <div id="cajaKpis" class="caja-kpis"></div>

    <div class="caja-grid">
     <section class="caja-panel">
      <h3>Corte de caja rapido</h3>
      <p>Resumen actual de la sesion</p>
      <div id="cajaCorteRapido"></div>
     </section>

     <section class="caja-panel" id="cajaPanelAccion"></section>

     <section class="caja-panel">
      <div class="caja-panel-titulo-fila">
       <h3>Movimientos recientes</h3>
       <button type="button" class="caja-ver-todos-link" id="btnVerTodosMovs" onclick="toggleVerTodosMovimientosCaja()">Ver todos</button>
      </div>
      <div id="cajaMovimientosRecientes"></div>
     </section>
    </div>

    <section class="caja-panel">
     <div class="caja-panel-titulo-fila">
      <h3>Movimiento de caja</h3>
     </div>
     <p>Registra entradas, salidas o transferencias de efectivo</p>
     <div class="caja-form-movimiento">
      <label>Tipo de movimiento
       <select id="cajaTipo">
        <option value="entrada">Entrada</option>
        <option value="salida">Salida</option>
       </select>
      </label>
      <label>Monto
       <input id="cajaMonto" type="number" step="0.01" min="0" placeholder="0.00">
      </label>
      <label>Categoria / Concepto
       <input id="cajaConcepto" list="cajaConceptosLista" placeholder="Seleccionar o escribir">
       <datalist id="cajaConceptosLista">
        ${CONCEPTOS_MOVIMIENTO.map(c => `<option value="${esc(c)}">`).join("")}
       </datalist>
      </label>
      <label>Referencia (opcional)
       <input id="cajaReferencia" placeholder="Escribe una referencia">
      </label>
     </div>
     <button type="button" class="btn-caja-primario" id="btnRegistrarMovimiento" onclick="guardarMovimientoCajaPOS()">${icono("swap")} Registrar movimiento</button>
    </section>

    <section class="caja-panel">
     <h3>Acciones rapidas</h3>
     <button type="button" class="caja-accion-rapida" onclick="mostrarGraficas()">
      ${icono("chart")}
      <div><strong>Ver reporte de ventas</strong><span>Consulta el detalle de ventas del dia</span></div>
      ${icono("chevronRight")}
     </button>
     <button type="button" class="caja-accion-rapida" onclick="irMovimientosCajaPOS()">
      ${icono("file")}
      <div><strong>Ver movimientos de caja</strong><span>Historial completo de movimientos</span></div>
      ${icono("chevronRight")}
     </button>
     <button type="button" class="caja-accion-rapida" onclick="abrirModalCerrarTurnoCaja()">
      ${icono("clipboard")}
      <div><strong>Hacer corte de caja</strong><span>Generar reporte de cierre de sesion</span></div>
      ${icono("chevronRight")}
     </button>
     <div id="cajaSinVenta" style="display:none">
      <button type="button" class="caja-accion-rapida" onclick="cobroSinVentaPOS.abrir()">
       ${icono("wallet")}
       <div><strong>Cobro sin venta</strong><span>Pasa dinero por la terminal sin que cuente como venta</span></div>
       ${icono("chevronRight")}
      </button>
      <button type="button" class="caja-accion-rapida" onclick="cobroSinVentaPOS.verLista()">
       ${icono("file")}
       <div><strong>Cobros sin venta de hoy</strong><span>Ver la lista y volver a imprimir</span></div>
       ${icono("chevronRight")}
      </button>
     </div>
    </section>
   </div>

   <div class="modal-overlay caja-modal-overlay" id="modalCerrarTurnoCaja" style="display:none;">
    <div class="caja-modal-card">
     <h3>Cerrar sesion de caja</h3>
     <p>Cuenta el efectivo y los demas metodos de pago antes de cerrar.</p>
     <div id="cajaCierreResumen" class="caja-cierre-resumen"></div>
     <div class="caja-form-cierre">
      <label>Efectivo contado
       <input id="cajaEfectivoContado" type="number" step="0.01" min="0" placeholder="0.00">
       <button type="button" class="caja-link-contador" onclick="abrirContadorEfectivo('cajaEfectivoContado')">${icono("wallet")} Contar billetes y monedas</button>
      </label>
      <label>Tarjeta contado
       <input id="cajaTarjetaContado" type="number" step="0.01" min="0" placeholder="0.00">
      </label>
      <label>Transferencia contado
       <input id="cajaTransferenciaContado" type="number" step="0.01" min="0" placeholder="0.00">
      </label>
      <label>Credito contado
       <input id="cajaCreditoContado" type="number" step="0.01" min="0" placeholder="0.00">
      </label>
     </div>
     <label class="caja-campo-full">Notas de cierre (opcional)
      <input id="cajaNotasCerrar" placeholder="Escribe una nota">
     </label>
     <div class="caja-modal-acciones">
      <button type="button" class="btn-caja-secundario" onclick="cerrarModalCerrarTurnoCaja()">Cancelar</button>
      <button type="button" class="btn-caja-primario" onclick="confirmarCierreTurnoCajaPOS()">Cerrar turno</button>
     </div>
    </div>
   </div>

   <div class="modal-overlay caja-modal-overlay" id="modalContarEfectivo" style="display:none;">
    <div class="caja-modal-card caja-modal-contador">
     <h3>Contar efectivo</h3>
     <p>Captura cuantos billetes tienes de cada denominacion y el total se calcula solo.</p>
     <div class="contador-grid" id="contadorBilletesGrid"></div>
     <label class="contador-monedas-toggle">
      <input type="checkbox" id="contadorMonedasCheck" onchange="toggleMonedasContador(this.checked)">
      Tambien quiero contar monedas (opcional)
     </label>
     <div class="contador-grid" id="contadorMonedasGrid" style="display:none;"></div>
     <div class="contador-total-bar">
      <span>Total contado</span>
      <strong id="contadorTotalTexto">$0.00</strong>
     </div>
     <div class="caja-modal-acciones">
      <button type="button" class="btn-caja-secundario" onclick="cerrarContadorEfectivo()">Cancelar</button>
      <button type="button" class="btn-caja-primario" onclick="confirmarContadorEfectivo()">Usar este total</button>
     </div>
    </div>
   </div>

   <div class="modal-overlay caja-modal-overlay" id="modalHistorialCajas" style="display:none;">
    <div class="caja-modal-card caja-modal-historial">
     <div class="caja-modal-historial-header">
      <h3>Historial de cajas</h3>
      <button type="button" class="btn-caja-secundario" onclick="cerrarHistorialCajas()">Cerrar</button>
     </div>
     <div id="cajaHistorialLista"></div>
    </div>
   </div>
  `;
  main.appendChild(seccion);
 }

 function menu() {
  const sidebar = document.querySelector(".sidebar");
  if (!sidebar || sidebar.querySelector("[data-modulo='caja']")) return;

  const boton = document.createElement("button");
  boton.type = "button";
  boton.dataset.modulo = "caja";
  boton.onclick = () => mostrarCajaPOS();
  boton.innerHTML = icono("wallet") + "<span>Caja</span>";

  // La posicion de insercion no importa: ordenarSidebarPOS() (shell-topbar.js)
  // reordena todo el sidebar por un arreglo canonico justo despues de esto.
  sidebar.appendChild(boton);
 }

 async function getJson(url, opciones) {
  const respuesta = await fetch(url, opciones);
  const texto = await respuesta.text();
  let datos;
  try {
   datos = JSON.parse(texto);
  } catch (error) {
   throw new Error("El servidor no regreso JSON. Reinicia el POS.");
  }
  if (!respuesta.ok) throw new Error(datos.error || "Error de servidor");
  return datos;
 }

 function tiempoAbiertoTexto(desde) {
  const inicio = new Date(desde).getTime();
  if (Number.isNaN(inicio)) return "00:00:00";
  const diferenciaSegundos = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
  // De un dia en adelante se dice en dias: "1685:00:00" no le dice nada a nadie.
  if (diferenciaSegundos >= 86400) {
   const dias = Math.floor(diferenciaSegundos / 86400);
   return dias === 1 ? "1 día" : `${dias} días`;
  }
  const horas = String(Math.floor(diferenciaSegundos / 3600)).padStart(2, "0");
  const minutos = String(Math.floor((diferenciaSegundos % 3600) / 60)).padStart(2, "0");
  const segundos = String(diferenciaSegundos % 60).padStart(2, "0");
  return `${horas}:${minutos}:${segundos}`;
 }

 function actualizarCronometro() {
  const elemento = document.getElementById("cajaTiempoAbierto");
  if (!elemento || !estado.turno) return;
  elemento.textContent = tiempoAbiertoTexto(estado.turno.abierto_at);
 }

 function iniciarCronometro() {
  if (cronometroInterval) clearInterval(cronometroInterval);
  cronometroInterval = setInterval(() => {
   const pantalla = document.getElementById("pantallaCaja");
   if (!pantalla || pantalla.style.display === "none") return;
   actualizarCronometro();
  }, 1000);
 }

 function renderEstadoSesion() {
  const contenedor = document.getElementById("cajaEstadoSesion");
  if (!contenedor) return;
  const turno = estado.turno;

  if (!turno) {
   contenedor.innerHTML = `
    <div class="caja-sesion-card cerrada">
     <span class="caja-sesion-punto"></span>
     <div>
      <strong>No hay turno abierto</strong>
      <span>Abre un turno para comenzar a registrar ventas y movimientos.</span>
     </div>
    </div>
   `;
   return;
  }

  const aviso = estado.aviso;
  const avisoHtml = aviso ? `
   <div class="caja-olvidada" role="alert">
    <div><strong>Esta caja se quedó abierta desde el ${esc(aviso.desde)}</strong>
    <span>Cuenta el dinero, ciérrala y abre la de hoy.</span></div>
    <button type="button" onclick="abrirModalCerrarTurnoCaja()">Cerrar esa caja</button>
   </div>` : "";

  contenedor.innerHTML = `${avisoHtml}
   <div class="caja-sesion-card activa${aviso ? " vieja" : ""}">
    <span class="caja-sesion-punto"></span>
    <div>
     <strong>Sesion activa</strong>
     <span>Abierta por: ${esc(turno.usuario || "Sin responsable")} · Inicio: ${new Date(turno.abierto_at).toLocaleString("es-MX")}</span>
    </div>
    <div class="caja-sesion-tiempo">
     ${icono("clock")}
     <div><span>Tiempo abierta</span><strong id="cajaTiempoAbierto">${tiempoAbiertoTexto(turno.abierto_at)}</strong></div>
    </div>
    <button type="button" class="btn-caja-cerrar-sesion" onclick="abrirModalCerrarTurnoCaja()">${icono("swap")} Cerrar sesion</button>
   </div>
  `;
 }

 function tendenciaTicket(actual, anterior) {
  if (!anterior) return "";
  const diferencia = actual - anterior;
  if (Math.abs(diferencia) < 0.01) return `vs ayer ${money(anterior)}`;
  const flecha = diferencia > 0 ? "&uarr;" : "&darr;";
  return `vs ayer ${money(anterior)} ${flecha}`;
 }

 function renderKpis() {
  const contenedor = document.getElementById("cajaKpis");
  if (!contenedor) return;
  const resumen = estado.resumen;

  if (!resumen) {
   contenedor.innerHTML = "";
   return;
  }

  // Si el turno viene de dias atras, las cifras NO son "del dia": se dice, y se muestra aparte lo de hoy.
  const aviso = estado.aviso;
  const ticketPromedio = resumen.transacciones > 0 ? resumen.ventas / resumen.transacciones : 0;
  const ticketAyer = estado.resumenAyer && estado.resumenAyer.transacciones > 0 ? estado.resumenAyer.ticket_promedio : 0;

  contenedor.innerHTML = `
   <div class="caja-kpi-card">
    <span class="caja-kpi-icono efectivo">${icono("wallet")}</span>
    <div><span>Efectivo en caja</span><strong>${money(resumen.efectivo)}</strong><small>${aviso ? "Suma todo el turno" : "Incluye ventas del dia"}</small></div>
   </div>
   <div class="caja-kpi-card">
    <span class="caja-kpi-icono tarjeta">${icono("credit")}</span>
    <div><span>Tarjeta</span><strong>${money(resumen.tarjeta)}</strong><small>Ventas con tarjeta</small></div>
   </div>
   <div class="caja-kpi-card">
    <span class="caja-kpi-icono transferencia">${icono("swap")}</span>
    <div><span>Transferencia</span><strong>${money(resumen.transferencia)}</strong><small>Ventas por transferencia</small></div>
   </div>
   <div class="caja-kpi-card">
    <span class="caja-kpi-icono ventas">${icono("chart")}</span>
    <div><span>${aviso ? "Total del turno" : "Total ventas del dia"}</span><strong>${money(resumen.ventas)}</strong><small>${aviso ? `Hoy: ${money(aviso.ventasHoy)} (${aviso.transaccionesHoy})` : `${resumen.transacciones} transacciones`}</small></div>
   </div>
   <div class="caja-kpi-card">
    <span class="caja-kpi-icono ticket">${icono("tag")}</span>
    <div><span>Ticket promedio</span><strong>${money(ticketPromedio)}</strong><small>${tendenciaTicket(ticketPromedio, ticketAyer)}</small></div>
   </div>
  `;
 }

 function renderCorteRapido() {
  const contenedor = document.getElementById("cajaCorteRapido");
  if (!contenedor) return;
  window.cobroSinVentaPOS?.pintarBotones();
  const resumen = estado.resumen;

  if (!resumen) {
   contenedor.innerHTML = '<div class="caja-empty">Abre un turno para ver el corte rapido.</div>';
   return;
  }

  const filas = [
   ["Efectivo en caja", money(resumen.efectivo)],
   ["Tarjeta", money(resumen.tarjeta)],
   ["Transferencia", money(resumen.transferencia)],
   ["Abonos de credito (efectivo)", money(resumen.abonoEfectivo || 0)],
   ["Abonos de credito (tarjeta)", money(resumen.abonoTarjeta || 0)],
   ["Abonos de credito (transferencia)", money(resumen.abonoTransferencia || 0)],
   ["Total ventas", money(resumen.ventas)],
   ["Total transacciones", resumen.transacciones]
  ];

  contenedor.innerHTML = filas.map(([titulo, valor]) => `
   <div class="caja-corte-fila"><span>${titulo}</span><b>${valor}</b></div>
  `).join("") + `
   <div class="caja-corte-fila caja-corte-total"><span>Total esperado</span><b>${money(resumen.esperado_efectivo)}</b></div>
  `;
  window.cobroSinVentaPOS?.pintarEnCorte(estado.turno, resumen);
 }

 function renderPanelAccion() {
  const contenedor = document.getElementById("cajaPanelAccion");
  if (!contenedor) return;

  if (!estado.turno) {
   contenedor.innerHTML = `
    <h3>Abrir turno</h3>
    <p>Inicia nueva sesion de caja</p>
    <label>Monto inicial de efectivo
     <div class="caja-input-dinero"><span>$</span><input id="cajaFondo" type="number" step="0.01" min="0" placeholder="0.00" value="${esc(estado.fondoInicial)}" oninput="actualizarFondoInicialCaja(this.value)"></div>
     <button type="button" class="caja-link-contador" onclick="abrirContadorEfectivo('cajaFondo')">${icono("wallet")} Contar billetes y monedas</button>
    </label>
    <label>Motivo de apertura (opcional)
     <select id="cajaMotivoApertura" onchange="actualizarMotivoAperturaCaja(this.value)">
      <option value="">Seleccionar motivo</option>
      ${MOTIVOS_APERTURA.map(m => `<option value="${esc(m)}" ${estado.motivoApertura === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
     </select>
    </label>
    ${estado.motivoApertura === "Otro" ? `
     <label>Especifica el motivo
      <input id="cajaMotivoAperturaOtro" oninput="actualizarMotivoAperturaOtroCaja(this.value)" value="${esc(estado.motivoAperturaOtro)}">
     </label>
    ` : ""}
    <label>Notas (opcional)
     <input id="cajaNotasAbrir" placeholder="Escribe una nota..." value="${esc(estado.notasAbrir)}" oninput="actualizarNotasAbrirCaja(this.value)">
    </label>
    <button type="button" class="btn-caja-primario caja-btn-full" onclick="abrirTurnoCajaPOS()">Abrir turno</button>
   `;
   return;
  }

  contenedor.innerHTML = `
   <h3>Turno en curso</h3>
   <p>Responsable: ${esc(estado.turno.usuario || "Sin responsable")}</p>
   <div class="caja-corte-fila"><span>Fondo inicial</span><b>${money(estado.turno.fondo_inicial)}</b></div>
   <div class="caja-corte-fila"><span>Entradas registradas</span><b>${money(estado.resumen?.entradas || 0)}</b></div>
   <div class="caja-corte-fila"><span>Salidas registradas</span><b>${money(estado.resumen?.salidas || 0)}</b></div>
   ${estado.turno.notas ? `<p class="caja-notas-turno">${esc(estado.turno.notas)}</p>` : ""}
  `;
 }

 function renderMovimientos() {
  const contenedor = document.getElementById("cajaMovimientosRecientes");
  const botonVerTodos = document.getElementById("btnVerTodosMovs");
  if (!contenedor) return;

  if (!estado.movs.length) {
   contenedor.innerHTML = '<div class="caja-empty">Sin movimientos registrados.</div>';
   if (botonVerTodos) botonVerTodos.style.display = "none";
   return;
  }

  const visibles = estado.verTodosMovimientos ? estado.movs : estado.movs.slice(0, 5);

  contenedor.innerHTML = visibles.map(m => `
   <div class="caja-movimiento-fila ${esc(m.tipo)}">
    <span class="caja-movimiento-icono">${icono(m.tipo === "entrada" ? "arrowDownBox" : "arrowUpBox")}</span>
    <div>
     <strong>${esc(m.concepto || (m.tipo === "entrada" ? "Entrada de efectivo" : "Salida de efectivo"))}</strong>
     <span>${esc(m.referencia || "")}</span>
    </div>
    <div class="caja-movimiento-monto">
     <b class="${m.tipo === "entrada" ? "positivo" : "negativo"}">${m.tipo === "entrada" ? "+" : "-"}${money(m.monto)}</b>
     <small>${new Date(m.created_at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</small>
    </div>
   </div>
  `).join("");

  if (botonVerTodos) {
   botonVerTodos.style.display = estado.movs.length > 5 ? "inline-flex" : "none";
   botonVerTodos.textContent = estado.verTodosMovimientos ? "Ver menos" : "Ver todos";
  }
 }

 function render() {
  renderEstadoSesion();
  renderKpis();
  renderCorteRapido();
  renderPanelAccion();
  renderMovimientos();
 }

 window.mostrarCajaPOS = async () => {
  screen();
  menu();
  hide();
  document.getElementById("pantallaCaja").style.display = "block";
  if (typeof actualizarTopbarContexto === "function") actualizarTopbarContexto("Caja", "Turnos, arqueo y movimientos", "caja");
  await cargarCajaPOS();
  iniciarCronometro();
 };

 window.cargarCajaPOS = async () => {
  try {
   const activo = await getJson("/caja/turno-activo");
   estado.turno = activo.turno;
   estado.resumen = activo.resumen;
   estado.resumenAyer = activo.resumenAyer;
   estado.aviso = activo.aviso || null;

   const movs = await getJson("/caja/movimientos");
   estado.movs = movs.movimientos || [];

   render();
   if (typeof pintarCajaCompartidaPOS === "function") pintarCajaCompartidaPOS(activo);
  } catch (error) {
   alertaPOS(error.message, "Caja", "peligro");
  }
 };

 window.irMovimientosCajaPOS = () => {
  estado.verTodosMovimientos = true;
  renderMovimientos();
  document.getElementById("cajaMovimientosRecientes")?.scrollIntoView({ behavior: "smooth", block: "center" });
 };

 window.toggleVerTodosMovimientosCaja = () => {
  estado.verTodosMovimientos = !estado.verTodosMovimientos;
  renderMovimientos();
 };

 window.actualizarMotivoAperturaCaja = valor => {
  estado.motivoApertura = valor;
  renderPanelAccion();
 };

 window.actualizarMotivoAperturaOtroCaja = valor => { estado.motivoAperturaOtro = valor; };

 window.actualizarFondoInicialCaja = valor => { estado.fondoInicial = valor; };
 window.actualizarNotasAbrirCaja = valor => { estado.notasAbrir = valor; };

 function claveBillete(valor) { return "b_" + valor; }
 function claveMoneda(valor) { return "m_" + valor; }

 function totalContadorEfectivo() {
  let total = 0;
  BILLETES_MXN.forEach(b => { total += (estado.contador.cantidades[claveBillete(b.valor)] || 0) * b.valor; });
  if (estado.contador.mostrarMonedas) {
   MONEDAS_MXN.forEach(m => { total += (estado.contador.cantidades[claveMoneda(m.valor)] || 0) * m.valor; });
  }
  return total;
 }

 function etiquetaDenominacion(valor) { return valor < 1 ? (valor * 100) + "¢" : "$" + valor; }

 function renderContadorTotal() {
  const el = document.getElementById("contadorTotalTexto");
  if (el) el.textContent = money(totalContadorEfectivo());
 }

 function renderContadorGrid(contenedorId, filas) {
  const grid = document.getElementById(contenedorId);
  if (!grid) return;
  grid.innerHTML = filas;
 }

 function filaBillete(billete) {
  const clave = claveBillete(billete.valor);
  const cantidad = estado.contador.cantidades[clave] || 0;
  return `
   <div class="contador-item">
    <div class="contador-billete-visual">
     <img src="${billete.img}" alt="Billete de ${billete.valor} pesos" loading="lazy">
    </div>
    <span class="contador-etiqueta">${etiquetaDenominacion(billete.valor)}</span>
    <input type="number" min="0" step="1" inputmode="numeric" class="contador-cantidad-input" value="${cantidad || ""}" placeholder="0" oninput="actualizarCantidadContador('${clave}', this)">
    <span class="contador-subtotal">${money(cantidad * billete.valor)}</span>
   </div>
  `;
 }

 function filaMoneda(moneda) {
  const clave = claveMoneda(moneda.valor);
  const cantidad = estado.contador.cantidades[clave] || 0;
  return `
   <div class="contador-item">
    <div class="contador-moneda-visual">
     <img src="${moneda.img}" alt="Moneda de ${etiquetaDenominacion(moneda.valor)}" loading="lazy">
    </div>
    <span class="contador-etiqueta">${etiquetaDenominacion(moneda.valor)}</span>
    <input type="number" min="0" step="1" inputmode="numeric" class="contador-cantidad-input" value="${cantidad || ""}" placeholder="0" oninput="actualizarCantidadContador('${clave}', this)">
    <span class="contador-subtotal">${money(cantidad * moneda.valor)}</span>
   </div>
  `;
 }

 window.abrirContadorEfectivo = destino => {
  estado.contador = { destino, mostrarMonedas: false, cantidades: {} };

  const check = document.getElementById("contadorMonedasCheck");
  if (check) check.checked = false;
  const gridMonedas = document.getElementById("contadorMonedasGrid");
  if (gridMonedas) gridMonedas.style.display = "none";

  renderContadorGrid("contadorBilletesGrid", BILLETES_MXN.map(filaBillete).join(""));
  renderContadorGrid("contadorMonedasGrid", MONEDAS_MXN.map(filaMoneda).join(""));
  renderContadorTotal();

  const modal = document.getElementById("modalContarEfectivo");
  if (modal) modal.style.display = "flex";
 };

 window.cerrarContadorEfectivo = () => {
  const modal = document.getElementById("modalContarEfectivo");
  if (modal) modal.style.display = "none";
 };

 window.toggleMonedasContador = checked => {
  estado.contador.mostrarMonedas = checked;
  const gridMonedas = document.getElementById("contadorMonedasGrid");
  if (gridMonedas) gridMonedas.style.display = checked ? "grid" : "none";
  renderContadorTotal();
 };

 window.actualizarCantidadContador = (clave, inputEl) => {
  const cantidad = Math.max(0, Math.floor(num(inputEl.value)));
  estado.contador.cantidades[clave] = cantidad;
  const denomValor = Number(clave.slice(2));
  const subtotalEl = inputEl.parentElement.querySelector(".contador-subtotal");
  if (subtotalEl) subtotalEl.textContent = money(cantidad * denomValor);
  renderContadorTotal();
 };

 window.confirmarContadorEfectivo = () => {
  const total = totalContadorEfectivo();
  const destino = estado.contador.destino;
  const input = destino ? document.getElementById(destino) : null;
  if (input) {
   input.value = total.toFixed(2);
   input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (destino === "cajaFondo") estado.fondoInicial = total.toFixed(2);
  window.cerrarContadorEfectivo();
 };

 window.abrirTurnoCajaPOS = async () => {
  const motivoFinal = estado.motivoApertura === "Otro" ? estado.motivoAperturaOtro : estado.motivoApertura;
  const notasLibres = document.getElementById("cajaNotasAbrir")?.value || "";
  const notas = [motivoFinal, notasLibres].filter(Boolean).join(" - ");

  try {
   await getJson("/caja/abrir", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
     usuario: (typeof usuarioActual !== "undefined" && usuarioActual?.nombre) || "",
     fondoInicial: document.getElementById("cajaFondo")?.value || 0,
     notas
    })
   });
   estado.motivoApertura = "";
   estado.motivoAperturaOtro = "";
   estado.fondoInicial = "";
   estado.notasAbrir = "";
   alertaPOS("Caja lista para operar.", "Turno abierto", "exito");
   await cargarCajaPOS();
   iniciarCronometro();
  } catch (error) {
   alertaPOS(error.message, "Abrir turno", "peligro");
  }
 };

 window.guardarMovimientoCajaPOS = async () => {
  const monto = document.getElementById("cajaMonto")?.value || 0;
  if (!num(monto) || num(monto) <= 0) return alertaPOS("Indica un monto mayor a cero.", "Falta el monto", "info");

  try {
   await getJson("/caja/movimientos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
     tipo: document.getElementById("cajaTipo")?.value,
     concepto: document.getElementById("cajaConcepto")?.value || "",
     monto,
     referencia: document.getElementById("cajaReferencia")?.value || ""
    })
   });
   ["cajaMonto", "cajaConcepto", "cajaReferencia"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
   });
   await cargarCajaPOS();
   alertaPOS("Caja actualizada.", "Movimiento registrado", "exito");
  } catch (error) {
   alertaPOS(error.message, "Movimiento de caja", "peligro");
  }
 };

 window.abrirModalCerrarTurnoCaja = () => {
  if (!estado.turno) return alertaPOS("Abre un turno antes de hacer un corte de caja.", "Sin turno abierto", "info");

  const modal = document.getElementById("modalCerrarTurnoCaja");
  const resumenContenedor = document.getElementById("cajaCierreResumen");
  if (resumenContenedor && estado.resumen) {
   resumenContenedor.innerHTML = `
    <div class="caja-corte-fila"><span>Ventas del turno</span><b>${money(estado.resumen.ventas)}</b></div>
    <div class="caja-corte-fila"><span>Total esperado en efectivo</span><b>${money(estado.resumen.esperado_efectivo)}</b></div>
   `;
  }
  if (modal) modal.style.display = "flex";
 };

 window.cerrarModalCerrarTurnoCaja = () => {
  const modal = document.getElementById("modalCerrarTurnoCaja");
  if (modal) modal.style.display = "none";
 };

 window.confirmarCierreTurnoCajaPOS = async () => {
  // Un corte sin el efectivo contado quedaba con una diferencia falsa (se tomaba como $0 contados).
  const campoEfectivo = document.getElementById("cajaEfectivoContado");
  if (campoEfectivo && String(campoEfectivo.value).trim() === "") {
   if (typeof mostrarToastPOS === "function") mostrarToastPOS("Escribe cuanto efectivo contaste en la caja. Si no hay nada, pon 0.", { titulo: "Corte de caja", tipo: "advertencia" });
   campoEfectivo.focus();
   return;
  }

  const ok = await confirmarPOS("Se guardara el corte y ya no podras agregar movimientos a este turno.", "Cerrar turno");
  if (!ok) return;

  try {
   const datos = await getJson("/caja/cerrar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
     efectivoContado: document.getElementById("cajaEfectivoContado")?.value || 0,
     tarjetaContado: document.getElementById("cajaTarjetaContado")?.value || 0,
     transferenciaContado: document.getElementById("cajaTransferenciaContado")?.value || 0,
     creditoContado: document.getElementById("cajaCreditoContado")?.value || 0,
     notas: document.getElementById("cajaNotasCerrar")?.value || ""
    })
   });
   window.cerrarModalCerrarTurnoCaja();
   await cargarCajaPOS();
   alertaPOS(
    "Diferencia: " + money(datos.turno.diferencia),
    "Turno cerrado",
    num(datos.turno.diferencia) === 0 ? "exito" : "alerta"
   );
  } catch (error) {
   alertaPOS(error.message, "Cerrar turno", "peligro");
  }
 };

 window.abrirHistorialCajas = async () => {
  const modal = document.getElementById("modalHistorialCajas");
  const lista = document.getElementById("cajaHistorialLista");
  if (!modal || !lista) return;

  modal.style.display = "flex";
  lista.innerHTML = '<div class="caja-empty">Cargando...</div>';

  try {
   const datos = await getJson("/caja/cortes");
   estado.cortes = datos.cortes || [];

   if (!estado.cortes.length) {
    lista.innerHTML = '<div class="caja-empty">Sin cortes registrados.</div>';
    return;
   }

   lista.innerHTML = `
    <table class="caja-tabla-historial">
     <thead><tr><th>Apertura</th><th>Responsable</th><th>Estado</th><th>Ventas</th><th>Esperado</th><th>Diferencia</th></tr></thead>
     <tbody>
      ${estado.cortes.map(c => `
       <tr>
        <td>${new Date(c.abierto_at).toLocaleString("es-MX")}</td>
        <td>${esc(c.usuario || "Sin responsable")}</td>
        <td><span class="caja-badge-estado ${esc(c.estado)}">${c.estado === "abierto" ? "Abierto" : "Cerrado"}</span></td>
        <td>${money(c.ventas_calculadas)}</td>
        <td>${money(c.esperado_efectivo)}</td>
        <td class="${num(c.diferencia) < 0 ? "negativo" : "positivo"}">${money(c.diferencia)}</td>
       </tr>
      `).join("")}
     </tbody>
    </table>
   `;
  } catch (error) {
   lista.innerHTML = '<div class="caja-empty">' + esc(error.message) + "</div>";
  }
 };

 window.cerrarHistorialCajas = () => {
  const modal = document.getElementById("modalHistorialCajas");
  if (modal) modal.style.display = "none";
 };

 setTimeout(() => {
  screen();
  menu();
  if (typeof profesionalizarSidebarPOS === "function") profesionalizarSidebarPOS();
 }, 1000);
})();
