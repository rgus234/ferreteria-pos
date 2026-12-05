// Hoja de codigos de lo que no trae codigo: solo los NX- de este negocio, con su imagen.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let headers;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("etiquetas-propias");
    headers = { "Content-Type": "application/json", Authorization: `Bearer ${await crearSesionCuentaPrueba(negocio.negocioId)}` };
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("un producto por kilo sin codigo recibe codigo propio y sale en la hoja", async () => {
    const creado = await (await fetch(`${BASE_URL}/agregar-producto`, {
        method: "POST", headers, body: JSON.stringify({ nombre: "Queso de prueba", precio: 140, precioPublico: 140, stock: 0, codigo: "", unidadVenta: "kilo" })
    })).json();
    const generado = await (await fetch(`${BASE_URL}/productos/${creado.productoId}/generar-codigo`, { method: "POST", headers })).json();
    assert.match(generado.codigo, /^NX-\d+/);

    const { etiquetas } = await (await fetch(`${BASE_URL}/etiquetas-codigos-propios`, { headers })).json();
    assert.equal(etiquetas.length, 1);
    assert.equal(etiquetas[0].precio, 140);
    assert.equal(etiquetas[0].unidad, "kilo");
    assert.match(etiquetas[0].imagen, /^data:image\/png;base64,/);
});
