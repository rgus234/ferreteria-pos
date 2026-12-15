// El ancho del ticket (58 mm) no debe volver a 80 mm: se guarda al cambiarlo y sobrevive a que la configuracion se reconstruya.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function cargar(almacen = {}, configInicial = null) {
    if (configInicial) almacen.configuracionNegocioPOS = JSON.stringify(configInicial);
    const contexto = {
        window: {},
        CONFIG_NEGOCIO_KEY: "configuracionNegocioPOS",
        localStorage: { getItem: k => (k in almacen ? almacen[k] : null), setItem: (k, v) => { almacen[k] = String(v); } },
        configuracionNegocio: () => JSON.parse(almacen.configuracionNegocioPOS || "null"),
        renderVistaPreviaTicket: () => { contexto.vistaPrevia = (contexto.vistaPrevia || 0) + 1; }
    };
    vm.createContext(contexto);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "ajustes-impresion-equipo.js"), "utf8"), contexto);
    return { contexto, almacen };
}

test("al cambiar el ancho se guarda al momento, sin pulsar Guardar", () => {
    const { contexto, almacen } = cargar({}, { negocioSlug: "olimpico", ticketAncho: "80", mensajeTicket: "Gracias" });
    contexto.window.cambiarAnchoTicketPOS("58");
    const config = JSON.parse(almacen.configuracionNegocioPOS);
    assert.equal(config.ticketAncho, "58");
    assert.equal(config.mensajeTicket, "Gracias", "no pierde lo demas");
    assert.equal(contexto.vistaPrevia, 1);
});

test("si la configuracion se reconstruye de cero, el 58 mm vuelve a ponerse", () => {
    const { contexto, almacen } = cargar({}, { negocioSlug: "olimpico", ticketAncho: "80" });
    contexto.window.cambiarAnchoTicketPOS("58");
    contexto.window.respaldarAjustesImpresionEquipo({ ticketAncho: "58", impresoraNombre: "POS-58", ticketCopias: 2 });
    delete almacen.configuracionNegocioPOS; // login / reconexion que reconstruye
    const reconstruida = contexto.window.aplicarAjustesImpresionEquipo({ negocioSlug: "olimpico", nombre: "Olimpico" });
    assert.equal(reconstruida.ticketAncho, "58");
    assert.equal(reconstruida.impresoraNombre, "POS-58");
    assert.equal(reconstruida.ticketCopias, 2);
    assert.equal(reconstruida.nombre, "Olimpico");
});

test("la primera vez anota lo que la computadora ya tenia elegido", () => {
    const { contexto, almacen } = cargar({}, { negocioSlug: "olimpico", ticketAncho: "58", impresoraNombre: "POS-58" });
    const copia = JSON.parse(almacen.ajustesImpresionEquipoNexo);
    assert.equal(copia.ticketAncho, "58");
    assert.equal(contexto.window.aplicarAjustesImpresionEquipo({}).impresoraNombre, "POS-58");
});

test("sin copia no cambia nada, y un valor raro cae en 80", () => {
    const { contexto } = cargar({});
    assert.equal(JSON.stringify(contexto.window.aplicarAjustesImpresionEquipo({ a: 1 })), JSON.stringify({ a: 1 }));
    contexto.window.cambiarAnchoTicketPOS("raro");
    assert.equal(contexto.window.aplicarAjustesImpresionEquipo({}).ticketAncho, "80");
});
