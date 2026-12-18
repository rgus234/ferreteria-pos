// GET /productos-existencias: el cobro del celular revisa solo los productos del carrito (antes bajaba todo el catalogo).
//  - devuelve id y stock solo de los pedidos; ignora ids raros;
//  - nunca devuelve productos de otro negocio.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let a, b, p1, p2, pAjeno;
const pedir = (n, ids) => fetch(`${BASE_URL}/productos-existencias?ids=${ids}`, { headers: { "x-dispositivo-token": n.token } });

before(async () => {
    await iniciarServidorPrueba();
    a = await crearNegocioPrueba("exist-a");
    b = await crearNegocioPrueba("exist-b");
    p1 = await crearProductoPrueba(a.negocioId, { nombre: "Uno", precio: 10, stock: 7 });
    p2 = await crearProductoPrueba(a.negocioId, { nombre: "Dos", precio: 10, stock: 3 });
    pAjeno = await crearProductoPrueba(b.negocioId, { nombre: "Ajeno", precio: 10, stock: 99 });
});

after(async () => {
    await borrarNegocioPrueba(a.negocioId);
    await borrarNegocioPrueba(b.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("devuelve solo id y stock de los pedidos", async () => {
    const r = await pedir(a, `${p1.id},${p2.id}`);
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.length, 2);
    assert.equal(Number(d.find(x => x.id === p1.id).stock), 7);
    assert.equal(Number(d.find(x => x.id === p2.id).stock), 3);
    assert.deepEqual(Object.keys(d[0]).sort(), ["id", "stock"]);
});

test("sin ids o con ids raros devuelve lista vacia", async () => {
    assert.deepEqual(await (await pedir(a, "")).json(), []);
    assert.deepEqual(await (await pedir(a, "abc,-1,0,1.5")).json(), []);
});

test("no devuelve productos de otro negocio", async () => {
    const d = await (await pedir(a, `${pAjeno.id},${p1.id}`)).json();
    assert.equal(d.length, 1);
    assert.equal(d[0].id, p1.id);
});

test("sin sesion no entra", async () => {
    const r = await fetch(`${BASE_URL}/productos-existencias?ids=${p1.id}`);
    assert.equal(r.status >= 400, true);
});
