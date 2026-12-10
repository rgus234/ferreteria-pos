// Lo que la computadora guarda sin internet debe subir: productos con campos en
// blanco incluidos, sin que una edicion atorada de hace dias pise lo actual.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("sync-offline");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

const enviar = async eventos => {
    const r = await fetch(`${BASE_URL}/sync/push`, { method: "POST", headers: { "Content-Type": "application/json", "x-dispositivo-token": negocio.token }, body: JSON.stringify({ deviceId: "prueba", eventos }) });
    return r.json();
};
const enBlanco = { stockMinimo: "", precioMayoreo: "", precioDistribuidor: "", factorConversion: "" };
const buscar = async () => (await pool.query("SELECT id, precio, precio_publico, precio_mayoreo, stock_minimo FROM public.productos WHERE negocio_id = $1 AND nombre = 'Sin Red'", [negocio.negocioId])).rows;

test("producto nuevo y cambio de precio sin internet se aplican aunque haya campos en blanco", async () => {
    const base = { nombre: "Sin Red", codigo: "7509999999984", stock: "5", fechaLocal: new Date().toISOString(), ...enBlanco };
    const alta = await enviar([{ eventId: `alta-${negocio.negocioId}`, tipo: "producto_creado", entidad: "producto", payload: { ...base, precio: "10", precioPublico: "10", localId: -1 } }]);
    assert.deepEqual(alta.errores, [], JSON.stringify(alta));

    const [creado] = await buscar();
    assert.equal(creado.precio_mayoreo, null);
    assert.equal(Number(creado.stock_minimo), 3);

    const cambio = await enviar([{ eventId: `cambio-${negocio.negocioId}`, tipo: "producto_actualizado", entidad: "producto", payload: { ...base, productoId: creado.id, precio: "19", precioPublico: "19" } }]);
    assert.deepEqual(cambio.errores, [], JSON.stringify(cambio));
    assert.equal(Number((await buscar())[0].precio_publico), 19);

    const viejo = new Date(Date.now() - 10 * 86400000).toISOString();
    const atorado = await enviar([{ eventId: `viejo-${negocio.negocioId}`, tipo: "producto_actualizado", entidad: "producto", payload: { ...base, productoId: creado.id, precio: "1", precioPublico: "1", fechaLocal: viejo } }]);
    assert.deepEqual(atorado.errores, []);
    assert.equal(Number((await buscar())[0].precio_publico), 19, "una edicion vieja no pisa el precio actual");
});

test("la computadora reintenta sola, actualiza la edicion local y suma el fiado sin internet", () => {
    const js = n => fs.readFileSync(path.join(__dirname, "..", "public", "js", n), "utf8");
    assert.match(js("offline-sync.js"), /setInterval\(subirPendientesDesktopPOS/);
    assert.match(js("offline-sync.js"), /addEventListener\("online"/);
    assert.match(js("product-inventory.js"), /Number\(producto\.id\) === Number\(productoGuardado\.id\)/);
    assert.match(js("pos-sales.js"), /deudor\.saldo = Number\(deudor\.saldo \|\| 0\) \+ Number\(total \|\| 0\)/);
});
