// Plantilla unica del ticket de venta -- la usan cobrarInternoPOS y el
// flujo de venta a credito (pos-sales.js), la reimpresion desde
// historial (sales-history-documents.js) y la vista previa de
// Configuracion (config-auth.js), para que las 4 pantallas muestren
// siempre exactamente lo mismo.
//
// datos: {
//   folio, fecha, cajero, cliente, obra, observaciones,
//   productos: [{nombre, cantidad, unidadVenta, precio, importe}],
//   subtotal, descuento, total, metodoPago, recibido, cambio,
//   ventaOffline
// }
// opciones: { tipo: "venta" | "credito" | "nota" }

// El QR del recibo se dibuja aqui mismo (como el codigo de barras): antes era una imagen que se bajaba de internet y con internet
// lento o caido salia un cuadro roto. Si el dibujador no cargo, se usa la imagen de siempre.
function qrTicketHTML(codigoPublico) {
 const ruta = encodeURIComponent(codigoPublico);
 try {
  const { size, data } = window.nexoQR(`https://nexoposoficial.com/ticket/${ruta}`);
  const margen = 2;
  let trazo = "";
  for (let y = 0; y < size; y++) {
   for (let x = 0; x < size; x++) {
    if (data[y * size + x]) trazo += `M${x + margen} ${y + margen}h1v1h-1z`;
   }
  }
  const lado = size + margen * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ticket-qr-img" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges" role="img" aria-label="Codigo QR del recibo" style="width:24mm;height:24mm;display:inline-block;"><path fill="#000" d="${trazo}"/></svg>`;
 } catch (error) {
  return `<img class="ticket-qr-img" src="https://nexoposoficial.com/ticket/${ruta}/qr.png" alt="Codigo QR del recibo" style="width:24mm;height:24mm;">`;
 }
}

function construirTicketVentaHTML(datos, config = {}, opciones = {}) {
 const tipo =
 opciones.tipo || "venta";

 const alineacionEncabezado =
 config.ticketAlineacion || "center";

 const logoHtml =
 config.logo && config.mostrarLogoTicket !== false
 ? `<img src="${config.logo}" style="width:58px;height:58px;object-fit:contain;border-radius:10px;margin-bottom:8px;">`
 : "";

 const nombreHtml =
 config.mostrarNombreTicket === false
 ? ""
 : `<h2 style="margin:0;font-size:18px;letter-spacing:2px;text-transform:uppercase;">${escaparPOS(config.ticketNombre || config.nombre || "")}</h2>`;

 const subtituloHtml =
 config.ticketSubtitulo
 ? `<div style="font-size:12px;">${escaparPOS(config.ticketSubtitulo)}</div>`
 : "";

 const insigniaHtml = tipo === "venta" ? "" : `
  <div style="display:inline-block;border:2px solid #000;padding:1px 10px;font-size:11px;font-weight:bold;letter-spacing:1px;margin-top:4px;">
   ${tipo === "credito" ? "VENTA A CREDITO" : "NOTA DE VENTA"}
  </div>
 `;

 const cajeroHtml =
 config.mostrarCajeroTicket === false || !datos.cajero
 ? ""
 : `<div>Cajero: ${escaparPOS(datos.cajero)}</div>`;

 const clienteHtml =
 datos.cliente && datos.cliente !== "Publico general"
 ? `<div>Cliente: ${escaparPOS(datos.cliente)}</div>`
 : "";

 const obraHtml =
 datos.obra
 ? `<div>Obra: ${escaparPOS(datos.obra)}</div>`
 : "";

 const observacionesHtml =
 datos.observaciones
 ? `<hr><div style="text-align:left;"><strong>Observaciones</strong><br>${escaparPOS(datos.observaciones)}</div>`
 : "";

 const productos =
 Array.isArray(datos.productos) ? datos.productos : [];

 // Lo rebajado en cada producto (precioAntes = lo que costaba). Se calcula con la cantidad del renglon.
 const rebaja = p => Number(p.precioAntes) > Number(p.precio)
  ? Math.round((Number(p.precioAntes) - Number(p.precio)) * Number(p.cantidad || 1) * 100) / 100
  : 0;
 const ahorro = Math.round((productos.reduce((s, p) => s + rebaja(p), 0) + Number(datos.descuento || 0)) * 100) / 100;

 const filasProductos =
 productos.map(p => {
  const menos = rebaja(p);
  const unidad = String(p.unidadVenta || "pieza").toLowerCase();
  const detalle = Number(p.cantidad) === 1 && (unidad === "pieza" || unidad === "pza")
   ? ""
   : `${escaparPOS(formatearCantidad(p.cantidad, p.unidadVenta))} × ${dinero((menos ? p.precioAntes : p.precio) || 0)}`;
  const envase = p.envaseDevuelto && Number(p.envaseImporte) > 0 ? `Envase devuelto (-${dinero(p.envaseImporte)} c/u)` : "";

  return `
  <tr>
   <td style="padding-top:5px;vertical-align:top;">${escaparPOS(p.nombre || "")}${detalle ? `<div style="font-size:10px;">${detalle}</div>` : ""}${envase ? `<div style="font-size:10px;">${envase}</div>` : ""}${menos ? `<div style="font-size:11px;font-weight:bold;">Descuento -${dinero(menos)}</div>` : ""}</td>
   <td style="padding-top:5px;padding-left:6px;vertical-align:top;text-align:right;white-space:nowrap;">${menos ? `<div style="font-size:10px;text-decoration:line-through;">${dinero(Number(p.importe || 0) + menos)}</div><strong>${dinero(p.importe || 0)}</strong>` : dinero(p.importe || 0)}</td>
  </tr>
 `;
 }).join("");

 const tablaProductosHtml = `
  <table style="width:100%;border-collapse:collapse;font-size:11px;">
   <tbody>
    ${filasProductos}
   </tbody>
  </table>
 `;

 const subtotalHtml =
 Number(datos.descuento || 0) > 0
 ? `
  <div style="display:flex;justify-content:space-between;"><span>SUBTOTAL</span><span>${dinero(datos.subtotal || 0)}</span></div>
  <div style="display:flex;justify-content:space-between;"><span>DESCUENTO</span><span>-${dinero(datos.descuento || 0)}</span></div>
 `
 : "";

 const ivaHtml =
 config.mostrarIvaTicket === true
 ? `
  <div style="display:flex;justify-content:space-between;font-size:10px;">
   <span>IVA (16%)</span>
   <span>${dinero(Number(datos.total || 0) - Number(datos.total || 0) / 1.16)}</span>
  </div>
  <div style="font-size:9px;color:#666;margin-bottom:2px;">(incluido en el precio, no se cobra aparte)</div>
 `
 : "";

 const etiquetaMetodoPago = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  credito: "Credito",
  mixto: "Mixto"
 };

 // Mixto con monedero: se dice con que se pago ("Efectivo + Monedero") en vez de solo "Mixto".
 const textoMetodoPago = (() => {
  if (datos.metodoPago === "mixto" && datos.pagos && typeof datos.pagos === "object") {
   const nombres = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia", credito: "Credito", monedero: "Monedero" };
   const usados = Object.keys(nombres).filter(k => Number(datos.pagos[k] || 0) > 0).map(k => nombres[k]);
   if (usados.length > 1) return usados.join(" + ");
  }
  return etiquetaMetodoPago[datos.metodoPago] || datos.metodoPago || "Efectivo";
 })();

 const pagoHtml =
 tipo === "nota"
 ? ""
 : tipo === "credito"
 ? (Number(datos.abonoInmediato || 0) > 0
 ? `
  <div style="display:flex;justify-content:space-between;">
   <span>PAGO DE CONTADO</span>
   <span>${dinero(datos.abonoInmediato)}</span>
  </div>
  <div style="display:flex;justify-content:space-between;font-weight:bold;">
   <span>QUEDA A CREDITO</span>
   <span>${dinero(Number(datos.total || 0) - Number(datos.abonoInmediato || 0))}</span>
  </div>
 `
 : "")
 : `
  <div style="display:flex;justify-content:space-between;">
   <span>PAGO</span>
   <span>${escaparPOS(textoMetodoPago)}</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
   <span>MONTO PAGADO</span>
   <span>${dinero(datos.recibido || 0)}</span>
  </div>
  <div style="display:flex;justify-content:space-between;">
   <span>CAMBIO</span>
   <span>${dinero(datos.cambio || 0)}</span>
  </div>
  ${datos.monedero && (datos.monedero.gastado > 0 || datos.monedero.ganado > 0) ? `
  <hr>
  <div style="text-align:center;font-weight:bold;">MONEDERO</div>
  ${datos.monedero.gastado > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Pagado con monedero</span><span>${dinero(datos.monedero.gastado)}</span></div>` : ""}
  ${datos.monedero.ganado > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Ganaste</span><span>${dinero(datos.monedero.ganado)}</span></div>` : ""}
  <div style="display:flex;justify-content:space-between;"><span>Tu saldo</span><span>${dinero(datos.monedero.saldo)}</span></div>
  ` : ""}
 `;

 const firmaHtml =
 tipo === "credito"
 ? `
  <div style="margin-top:16px;border-top:1px solid #000;padding-top:4px;text-align:center;font-size:11px;">
   Firma de recibido
  </div>
 `
 : "";

 const mensajeHtml =
 `<div style="text-align:center;margin-top:12px;font-size:14px;">${escaparPOS(config.mensajeTicket || "Gracias por su compra")}</div>` +
 (config.notaTicket ? `<div style="text-align:center;"><small>${escaparPOS(config.notaTicket)}</small></div>` : "");

 const direccionHtml =
 config.mostrarDireccionTicket === false || !config.direccion
 ? ""
 : `<div>${escaparPOS(config.direccion)}</div>`;

 const telefonoHtml =
 config.mostrarTelefonoTicket === false || !config.telefono
 ? ""
 : `<div>Tel. ${escaparPOS(config.telefono)}</div>`;

 const sitioWebHtml =
 config.mostrarSitioWebTicket === false || !config.sitioWebNegocio
 ? ""
 : `<div>${escaparPOS(config.sitioWebNegocio)}</div>`;

 const redSocial = (etiqueta, valor) =>
 valor ? `<div>${etiqueta}: ${escaparPOS(valor)}</div>` : "";

 const hayRedSocial =
 config.facebookNegocio || config.instagramNegocio || config.whatsappNegocio;

 const redesHtml =
 config.mostrarRedesTicket === true && hayRedSocial
 ? `
  <div style="margin-top:6px;font-weight:bold;">Siguenos</div>
  ${redSocial("Facebook", config.facebookNegocio)}
  ${redSocial("Instagram", config.instagramNegocio)}
  ${redSocial("WhatsApp", config.whatsappNegocio)}
 `
 : "";

 let codigoBarrasHtml = "";
 if (config.mostrarBarcodeTicket && datos.folio && typeof JsBarcode === "function") {
  try {
   const svg =
   document.createElementNS("http://www.w3.org/2000/svg", "svg");

   // Se codifica solo la parte numerica del folio (ej. "000057" en
   // vez de "V-000057") -- JsBarcode usa el modo numerico de CODE128
   // (2 digitos por caracter de codigo) cuando el valor es puramente
   // numerico, quedando mucho mas compacto que el modo alfanumerico.
   // Eso deja barras mas anchas (mejor lectura con el escaner) sin
   // salirse del ancho seguro del ticket. El texto abajo del codigo
   // sigue mostrando el folio completo con la "V-" para referencia.
   const soloDigitos =
   String(datos.folio || "").replace(/\D/g, "") || String(datos.folio || "");

   JsBarcode(svg, soloDigitos, {
    format: "CODE128",
    width: 2,
    height: 40,
    fontSize: 12,
    margin: 4,
    displayValue: true,
    text: String(datos.folio || "")
   });

   svg.setAttribute("style", "max-width:100%;height:auto;");

   codigoBarrasHtml = `<div style="margin-top:10px;text-align:center;">${svg.outerHTML}</div>`;
  } catch (error) {
   console.warn("No se pudo generar el codigo de barras del ticket", error);
  }
 }

 // Ticket digital (ver plan stateless-doodling-tarjan.md): QR + link de
 // texto al recibo publico. El texto se imprime siempre junto con la
 // imagen, nunca condicionado a que cargue -- si se imprime sin
 // internet la imagen sale rota, pero el link sigue siendo util a
 // mano. Sin capability guard (a diferencia del codigo de barras): es
 // solo un <img> con una URL, no depende de ninguna libreria del lado
 // del cliente.
 let qrHtml = "";
 if (datos.codigoPublico) {
  const conQr = config.mostrarQrTicket !== false;
  const conFactura = typeof funcionBeta === "function" && funcionBeta("autofactura");
  const codigo = escaparPOS(datos.codigoPublico);

  if (conQr) {
   qrHtml = `
   <div style="margin-top:10px;text-align:center;">
    <div style="font-size:11px;font-weight:bold;">${conFactura ? "Escanea: tu recibo y tu factura" : "Escanea para ver tu recibo"}</div>
    <div style="height:25mm;overflow:hidden;">${qrTicketHTML(datos.codigoPublico)}</div>
    <div style="font-size:10px;overflow-wrap:anywhere;">${conFactura ? "o factura en" : "o entra a"}<br>nexoposoficial.com/<wbr>${conFactura ? "facturar" : "ticket"}/<wbr>${codigo}</div>
    ${conFactura ? `<div style="font-size:10px;">Ten a la mano el total de este ticket.</div>` : ""}
   </div>`;
  } else if (conFactura) {
   qrHtml = `
   <div style="margin-top:8px;text-align:center;">
    <div style="font-size:11px;font-weight:bold;">¿Necesitas factura?</div>
    <div style="font-size:10px;">Factúrala tú mismo en:</div>
    <div style="font-size:11px;font-weight:bold;overflow-wrap:anywhere;">nexoposoficial.com/<wbr>facturar/<wbr>${codigo}</div>
    <div style="font-size:10px;">Ten a la mano el total de este ticket.</div>
   </div>`;
  }
 }

 const offlineHtml =
 datos.ventaOffline
 ? `<div style="text-align:center;margin-top:6px;"><small style="font-weight:bold;">PENDIENTE DE SINCRONIZAR</small></div>`
 : "";

 return `
 <div>
  <div style="text-align:${alineacionEncabezado};margin-bottom:8px;">
   ${logoHtml}
   ${nombreHtml}
   ${subtituloHtml}
   ${insigniaHtml}
   <div style="margin-top:6px;">${escaparPOS(datos.fecha || "")}</div>
   ${datos.folio ? `<div><strong>Folio ${escaparPOS(datos.folio)}</strong></div>` : ""}
   ${cajeroHtml}
   ${clienteHtml}
   ${obraHtml}
  </div>

  <hr>

  ${tablaProductosHtml}

  <hr>

  ${subtotalHtml}
  ${ivaHtml}

  <div style="text-align:center;border-top:2px solid #000;border-bottom:2px solid #000;margin:6px 0;padding:4px 0;">
   <div style="font-size:11px;letter-spacing:2px;">TOTAL</div>
   <div style="font-size:26px;font-weight:bold;line-height:1.15;">${dinero(datos.total || 0)}</div>
  </div>
  ${ahorro > 0 ? `<div style="text-align:center;font-weight:bold;font-size:13px;margin-bottom:4px;">AHORRASTE ${dinero(ahorro)}</div>` : ""}

  ${pagoHtml}
  ${firmaHtml}
  ${observacionesHtml}
  ${codigoBarrasHtml}

  <hr>

  ${mensajeHtml}
  ${offlineHtml}

  <hr>

  <div style="text-align:center;">
   ${direccionHtml}
   ${telefonoHtml}
   ${sitioWebHtml}
   ${redesHtml}
  </div>

  ${qrHtml}

  <div style="margin-top:12px;font-size:9px;color:#000;text-align:center;">Con la tecnologia de Nexo</div>
 </div>
 `;
}
