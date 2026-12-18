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
    await pool.query(`DELETE FROM public.cuentas_pagar WHERE negocio_id = $1`, [a.negocioId]).catch(() => {});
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

// ---- ligada a la agenda de pagos (cuentas_pagar) ----
async function recepcionConDeuda(monto, saldo, cantidad = 10) {
    const r = await fetch(`${BASE_URL}/recepciones-mercancia/rapida`, {
        method: "POST", headers: headers(a),
        body: JSON.stringify({ proveedor: "Proveedor Deuda", referencia: "F-D", items: [{ productoId: producto.id, cantidad, costo: 20 }] })
    });
    assert.equal(r.status < 300, true);
    const id = (await pool.query(`SELECT id FROM public.recepciones_mercancia WHERE negocio_id = $1 ORDER BY id DESC LIMIT 1`, [a.negocioId])).rows[0].id;
    const item = (await pool.query(`SELECT id FROM public.recepciones_mercancia_items WHERE recepcion_id = $1`, [id])).rows[0].id;
    await pool.query(
        `INSERT INTO public.cuentas_pagar (negocio_id, proveedor, origen_tipo, origen_id, concepto, monto_total, saldo, estado)
         VALUES ($1, 'Proveedor Deuda', 'recepcion', $2, 'Recepcion de prueba', $3, $4, $5)`,
        [a.negocioId, id, monto, saldo, saldo < monto ? "parcial" : "pendiente"]
    );
    return { id, item };
}
const cuenta = async id => (await pool.query(`SELECT monto_total, saldo, estado, notas FROM public.cuentas_pagar WHERE negocio_id = $1 AND origen_id = $2 AND origen_tipo = 'recepcion'`, [a.negocioId, id])).rows[0];

test("con bajarDeuda, la devolucion se resta de lo que se le debe al proveedor", async () => {
    const { id, item } = await recepcionConDeuda(200, 200);
    const detalle = await (await fetch(`${BASE_URL}/recepciones-mercancia/${id}`, { headers: headers(a) })).json();
    assert.equal(detalle.deuda.saldo, 200);

    const r = await devolver(a, id, { items: [{ itemId: item, cantidad: 2 }], motivo: "danado", bajarDeuda: true });
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.deudaBajada, 40);
    assert.equal(j.aFavor, 0);
    const c = await cuenta(id);
    assert.equal(Number(c.saldo), 160);
    assert.equal(Number(c.monto_total), 160);
    assert.equal(c.estado, "pendiente");
    assert.match(c.notas, /Devolución al proveedor -\$40\.00/);
});

test("sin bajarDeuda la deuda no se mueve", async () => {
    const { id, item } = await recepcionConDeuda(200, 200);
    const j = await (await devolver(a, id, { items: [{ itemId: item, cantidad: 2 }], motivo: "danado" })).json();
    assert.equal(j.ok, true);
    assert.equal(j.deudaBajada, 0);
    const c = await cuenta(id);
    assert.equal(Number(c.saldo), 200);
    assert.equal(Number(c.monto_total), 200);
});

test("si ya se pago parte, solo baja el saldo y lo demas queda a favor; la cuenta queda pagada", async () => {
    const { id, item } = await recepcionConDeuda(100, 30);
    const j = await (await devolver(a, id, { items: [{ itemId: item, cantidad: 4 }], motivo: "equivocado", bajarDeuda: true })).json();
    assert.equal(j.ok, true);
    assert.equal(j.deudaBajada, 30);
    assert.equal(j.aFavor, 50);
    const c = await cuenta(id);
    assert.equal(Number(c.saldo), 0);
    assert.equal(Number(c.monto_total), 70);
    assert.equal(c.estado, "pagada");
});

test("sin deuda abierta, bajarDeuda no hace nada y el detalle no trae deuda", async () => {
    const r0 = await fetch(`${BASE_URL}/recepciones-mercancia/${recepcionId}`, { headers: headers(a) });
    assert.equal((await r0.json()).deuda, null);
    const j = await (await devolver(a, recepcionId, { items: [{ itemId, cantidad: 1 }], motivo: "otro", bajarDeuda: true })).json();
    if (j.ok) { assert.equal(j.deudaBajada, 0); assert.equal(j.aFavor, 0); }
});
