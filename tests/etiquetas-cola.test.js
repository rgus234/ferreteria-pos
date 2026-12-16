// Cola de impresion de etiquetas: el celular manda, la computadora del negocio recibe, imprime y marca como impreso.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let otroNegocio;
const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("etiquetas-cola");
    otroNegocio = await crearNegocioPrueba("etiquetas-cola-otro");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otroNegocio) await borrarNegocioPrueba(otroNegocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

const envio = () => ({
    productos: [{ nombre: "Queso San Lorenzo", codigo: "7501", precio: 170, marca: "", categoria: "" }, { nombre: "Frijol", codigo: "7502", precio: 32 }],
    items: [{ indice: 0, cantidad: 2 }, { indice: 1, cantidad: 3 }],
    diseno: { anchoMm: 58, altoMm: 40, orientacion: "horizontal", etiquetaLargoMm: 100 },
    papelNombre: "Etiquetadora 62 mm",
    enviadoPor: "Celular de Gustavo"
});

test("lo que manda el celular aparece pendiente con su diseno y su total", async () => {
    const r = await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify(envio()) });
    assert.equal(r.status, 200);
    const datos = await r.json();
    assert.equal(datos.total, 5);

    const lista = await (await fetch(`${BASE_URL}/etiquetas-cola`, { headers: headers(negocio) })).json();
    const t = lista.trabajos.find(x => x.id === datos.id);
    assert.ok(t);
    assert.equal(t.totalEtiquetas, 5);
    assert.equal(t.payload.papelNombre, "Etiquetadora 62 mm");
    assert.equal(t.payload.diseno.orientacion, "horizontal");
    assert.equal(t.payload.productos[0].nombre, "Queso San Lorenzo");
});

test("otro negocio no ve ni toca lo pendiente", async () => {
    const creado = await (await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify(envio()) })).json();
    const lista = await (await fetch(`${BASE_URL}/etiquetas-cola`, { headers: headers(otroNegocio) })).json();
    assert.equal(lista.trabajos.some(x => x.id === creado.id), false);
    const r = await fetch(`${BASE_URL}/etiquetas-cola/${creado.id}/impreso`, { method: "POST", headers: headers(otroNegocio) });
    assert.equal(r.status, 404);
});

test("al imprimir sale de la cola y no se puede marcar dos veces", async () => {
    const creado = await (await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify(envio()) })).json();
    const r1 = await fetch(`${BASE_URL}/etiquetas-cola/${creado.id}/impreso`, { method: "POST", headers: headers(negocio) });
    assert.equal(r1.status, 200);
    const r2 = await fetch(`${BASE_URL}/etiquetas-cola/${creado.id}/impreso`, { method: "POST", headers: headers(negocio) });
    assert.equal(r2.status, 404);
    const lista = await (await fetch(`${BASE_URL}/etiquetas-cola`, { headers: headers(negocio) })).json();
    assert.equal(lista.trabajos.some(x => x.id === creado.id), false);
});

test("quitar un envio lo saca de la cola", async () => {
    const creado = await (await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify(envio()) })).json();
    const r = await fetch(`${BASE_URL}/etiquetas-cola/${creado.id}`, { method: "DELETE", headers: headers(negocio) });
    assert.equal(r.status, 200);
    const lista = await (await fetch(`${BASE_URL}/etiquetas-cola`, { headers: headers(negocio) })).json();
    assert.equal(lista.trabajos.some(x => x.id === creado.id), false);
});

test("una lista vacia o enorme se rechaza", async () => {
    const vacia = await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify({ productos: [], items: [] }) });
    assert.equal(vacia.status, 400);
    const e = envio();
    e.items = [{ indice: 0, cantidad: 200 }, { indice: 1, cantidad: 200 }, { indice: 0, cantidad: 200 }, { indice: 1, cantidad: 200 }, { indice: 0, cantidad: 200 }, { indice: 1, cantidad: 200 }];
    const enorme = await fetch(`${BASE_URL}/etiquetas-cola`, { method: "POST", headers: headers(negocio), body: JSON.stringify(e) });
    assert.equal(enorme.status, 400);
});

test("sin sesion no se puede usar la cola", async () => {
    const r = await fetch(`${BASE_URL}/etiquetas-cola`);
    assert.ok(r.status === 401 || r.status === 403);
});
