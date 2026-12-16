// Etiquetas con el nombre del negocio y un texto propio (y logo en pantalla): se guardan en las plantillas y el PDF no se rompe.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { generarPdfEtiquetas } = require("../etiquetas-pdf-server");

let negocio;
const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("etiquetas-marca");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("la plantilla guarda logo, nombre del negocio y texto propio", async () => {
    const r = await fetch(`${BASE_URL}/etiquetas-plantillas`, {
        method: "POST", headers: headers(),
        body: JSON.stringify({ nombre: "Con logo", diseno: { anchoMm: 58, altoMm: 40, columnas: 1, margenMm: 0, espaciadoMm: 0, mostrarNombre: true, mostrarCodigoBarras: true, mostrarLogo: true, mostrarNombreNegocio: true, textoExtra: "Tel. 492 123 4567", logoAltoMm: 18, codigoLargoMm: 55, codigoAltoMm: 16, nombreTamano: 15, altoAuto: false, orientacion: "horizontal", etiquetaLargoMm: 110, logoAnchoMm: 55, textoExtraTamano: 14, papelNombre: "Etiquetadora 62 mm", papelAnchoMm: 62, papelAltoMm: null } })
    });
    assert.equal(r.status, 200);
    const lista = await (await fetch(`${BASE_URL}/etiquetas-plantillas`, { headers: headers() })).json();
    const p = lista.plantillas.find(x => x.nombre === "Con logo");
    assert.equal(p.mostrarLogo, true);
    assert.equal(p.mostrarNombreNegocio, true);
    assert.equal(p.textoExtra, "Tel. 492 123 4567");
    assert.equal(p.logoAltoMm, 18);
    assert.equal(p.codigoLargoMm, 55);
    assert.equal(p.codigoAltoMm, 16);
    assert.equal(p.nombreTamano, 15);
    assert.equal(p.altoAuto, false);
    assert.equal(p.orientacion, "horizontal");
    assert.equal(p.etiquetaLargoMm, 110);
    assert.equal(p.logoAnchoMm, 55);
    assert.equal(p.textoExtraTamano, 14);
});

test("una plantilla vieja (sin esos campos) sale con todo apagado", async () => {
    await fetch(`${BASE_URL}/etiquetas-plantillas`, { method: "POST", headers: headers(), body: JSON.stringify({ nombre: "Vieja", diseno: { anchoMm: 50, altoMm: 25, mostrarNombre: true } }) });
    const lista = await (await fetch(`${BASE_URL}/etiquetas-plantillas`, { headers: headers() })).json();
    const p = lista.plantillas.find(x => x.nombre === "Vieja");
    assert.equal(p.mostrarLogo, false);
    assert.equal(p.mostrarNombreNegocio, false);
    assert.equal(p.textoExtra, "");
    assert.equal(p.logoAltoMm, null);
    assert.equal(p.codigoLargoMm, null);
    assert.equal(p.codigoAltoMm, null);
    assert.equal(p.nombreTamano, null);
    assert.equal(p.altoAuto, true);
    assert.equal(p.orientacion, null);
    assert.equal(p.etiquetaLargoMm, null);
});

test("el PDF con nombre del negocio y texto propio se arma", async () => {
    const diseno = { anchoMm: 50, altoMm: 25, columnas: 3, margenMm: 5, espaciadoMm: 3, mostrarNombre: true, mostrarCodigoBarras: true, mostrarPrecio: true, mostrarNombreNegocio: true, nombreNegocio: "Abarrotes La Rinconada", textoExtra: "Tel. 492 123 4567" };
    const pdf = await generarPdfEtiquetas({ diseno, papel: { nombre: "Carta", anchoMm: 216, altoMm: 279 }, paginas: [[{ nombre: "Frijol", precio: 32, codigo: "123", barras: "11010010000101001100001100011101011" }]] });
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});
