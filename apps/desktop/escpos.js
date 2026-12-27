// Ticket directo a impresora termica (ESC/POS): se dibuja el mismo HTML del ticket a los puntos exactos del papel y se manda
// como imagen. No depende del tamaño de papel del driver de Windows, asi que no se corta ni se parte en hojas.
const { BrowserWindow } = require("electron");

// 8 puntos por mm: el papel de 58 pinta 48 mm y el de 80 pinta 72 mm.
const PAPEL = { 58: { puntos: 384, mm: 48 }, 80: { puntos: 576, mm: 72 } };
const pxDeMm = mm => mm * 96 / 25.4;

const esperar = ms => new Promise(listo => setTimeout(listo, ms));

// Se dibuja fuera de pantalla: asi la ventana puede medir lo que mida el ticket, sin que la limite el monitor.
async function dibujarTicket(html, anchoMm) {
  const papel = PAPEL[Number(anchoMm) === 58 ? 58 : 80];
  // Un px de CSS se agranda hasta que la hoja mida los puntos exactos del papel.
  const zoom = papel.puntos / pxDeMm(papel.mm);
  const ventana = new BrowserWindow({
    show: false, width: papel.puntos, height: 800, useContentSize: true, enableLargerThanScreen: true, frame: false,
    webPreferences: { offscreen: true, nodeIntegration: false, contextIsolation: true }
  });

  try {
    await ventana.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const web = ventana.webContents;
    web.setZoomFactor(zoom);
    // La hoja se ajusta al ancho que de verdad pinta la impresora.
    await web.insertCSS(`html,body,.ticket-print-page{width:${papel.mm}mm !important;margin:0 !important;overflow:hidden !important}.ticket-print-page{padding:1mm 2mm 3mm !important}`);
    const altoCss = await web.executeJavaScript(`Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode().catch(() => {}))]).then(() => Math.ceil((document.querySelector(".ticket-print-page") || document.body).getBoundingClientRect().height))`);
    const alto = Math.min(12000, Math.max(100, Math.ceil(altoCss * zoom)));

    ventana.setContentSize(papel.puntos, alto);
    await esperar(400);
    let imagen = await web.capturePage({ x: 0, y: 0, width: papel.puntos, height: alto });
    const tam = imagen.getSize();
    if (!tam.width || !tam.height) throw new Error("No se pudo dibujar el ticket");
    // En pantallas con escala (125%, 150%) la captura sale mas grande: se regresa a los puntos del papel.
    if (tam.width !== papel.puntos) imagen = imagen.resize({ width: papel.puntos, quality: "best" });
    return imagen;
  } finally {
    if (!ventana.isDestroyed()) ventana.destroy();
  }
}

// Imagen BGRA -> comandos de la impresora. Va en tramos para no llenar la memoria de las impresoras chicas.
function comandosDeImagen(bgra, ancho, alto, { cortar = true, cajon = false } = {}) {
  const bytesPorFila = Math.ceil(ancho / 8);
  const partes = [Buffer.from([27, 64])];

  for (let inicio = 0; inicio < alto; inicio += 96) {
    const filas = Math.min(96, alto - inicio);
    const tramo = Buffer.alloc(bytesPorFila * filas);

    for (let y = 0; y < filas; y++) {
      for (let x = 0; x < ancho; x++) {
        const i = ((inicio + y) * ancho + x) * 4;
        const gris = bgra[i] * 0.11 + bgra[i + 1] * 0.59 + bgra[i + 2] * 0.3;
        if (bgra[i + 3] > 127 && gris < 170) tramo[y * bytesPorFila + (x >> 3)] |= 128 >> (x & 7);
      }
    }

    partes.push(Buffer.from([29, 118, 48, 0, bytesPorFila & 255, bytesPorFila >> 8, filas & 255, filas >> 8]), tramo);
  }

  partes.push(Buffer.from("\n\n\n\n"));
  if (cortar) partes.push(Buffer.from([29, 86, 66, 0]));
  if (cajon) partes.push(Buffer.from([27, 112, 0, 25, 250]));
  return Buffer.concat(partes);
}

async function comandosDeTicket(html, anchoMm, opciones) {
  const imagen = await dibujarTicket(html, anchoMm);
  const { width, height } = imagen.getSize();
  return comandosDeImagen(imagen.toBitmap(), width, height, opciones);
}

module.exports = { comandosDeTicket, comandosDeImagen, dibujarTicket };
