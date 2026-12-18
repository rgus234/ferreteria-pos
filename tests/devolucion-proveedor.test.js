// Devolucion al proveedor (POST /recepciones-mercancia/:id/devolucion).
//
// Lo que se protege:
//  - baja el inventario, deja el movimiento en ajustes (kardex) y guarda la devolucion con su total a costo;
//  - no deja devolver mas de lo que llego (contando devoluciones anteriores) ni mas de lo que hay en inventario;
//  - el detalle de la recepcion muestra lo ya devuelto;
//  - otro negocio no puede devolver una recepcion ajena.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let a, b, producto, recepcionId, itemId;
const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });
const devolver = (n, id, cuerpo) => fetch(`${BASE_URL}/recepciones-mercancia/${id}/devolucion`, { method: "POST", headers: headers(n), body: JSON.stringify(cuerpo) });
const stock = async () => Number((await pool.query(`SELECT stock FROM public.productos WHERE id = $1`, [producto.id])).rows[0].stock);

before(async () => {
    await iniciarServidorPrueba();
    a = await crearNegocioPrueba("devprov-a");
    b = await crearNegocioPrueba("devprov-b");
    producto = await crearProductoPrueba(a.negocioId, { nombre: "Cable de prueba", precio: 50, stock: 5 });
    const r = await fetch(`${BASE_URL}/recepciones-mercancia/rapida`, {
        method: "POST", headers: headers(a),
        body: JSON.stringify({ proveedor: "Proveedor X", referencia: "F-1", items: [{ productoId: producto.id, cantidad: 10, costo: 20 }] })
    });
    assert.equal(r.status < 300, true);
    recepcionId = (await pool.query(`SELECT id FROM public.recepciones_mercancia WHERE negocio_id = $1 ORDER BY id DESC LIMIT 1`, [a.negocioId])).rows[0].id;
    itemId = (await pool.query(`SELECT id FROM public.recepciones_mercancia_items WHERE recepcion_id = $1`, [recepcionId])).rows[0].id;
});

after(async () => {
    await borrarNegocioPrueba(a.negocioId);
    await borrarNegocioPrueba(b.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("devolver baja el inventario, deja ajuste y total a costo", async () => {
    assert.equal(await stock(), 15);
    const r = await devolver(a, recepcionId, { items: [{ itemId, cantidad: 4 }], motivo: "danado", nota: "cajas mojadas" });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.total, 80);
    assert.equal(await stock(), 11);
    const aj = await pool.query(`SELECT tipo, cantidad, stock_anterior, stock_nuevo, motivo FROM public.ajustes_inventario WHERE negocio_id = $1 AND motivo LIKE 'Devoluci%'`, [a.negocioId]);
    assert.equal(aj.rows.length, 1);
    assert.equal(aj.rows[0].tipo, "salida");
    assert.equal(Number(aj.rows[0].stock_anterior), 15);
    assert.equal(Number(aj.rows[0].stock_nuevo), 11);
});

test("el detalle muestra lo devuelto", async () => {
    const r = await (await fetch(`${BASE_URL}/recepciones-mercancia/${recepcionId}`, { headers: headers(a) })).json();
    assert.equal(Number(r.items[0].devuelto), 4);
});

test("no deja devolver mas de lo que llego (contando lo ya devuelto)", async () => {
    const r = await devolver(a, recepcionId, { items: [{ itemId, cantidad: 7 }], motivo: "otro" });
    assert.equal(r.status, 400);
    assert.equal(await stock(), 11);
});

test("no deja devolver mas de lo que hay en inventario", async () => {
    await pool.query(`UPDATE public.productos SET stock = 2 WHERE id = $1`, [producto.id]);
    const r = await devolver(a, recepcionId, { items: [{ itemId, cantidad: 3 }], motivo: "otro" });
    assert.equal(r.status, 400);
    assert.equal(await stock(), 2);
});

test("sin productos o de otro negocio se rechaza", async () => {
    assert.equal((await devolver(a, recepcionId, { items: [], motivo: "otro" })).status, 400);
    assert.equal((await devolver(b, recepcionId, { items: [{ itemId, cantidad: 1 }], motivo: "otro" })).status, 404);
});
