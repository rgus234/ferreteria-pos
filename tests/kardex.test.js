// Kardex por producto: junta ventas, cambios, ajustes y recepciones de UN producto.
//
// Lo que se protege:
//  - una venta cobrada sale como salida; una cancelada no aparece;
//  - un ajuste de entrada y un conteo salen con su "de X a Y" real;
//  - un negocio no ve los movimientos de un producto de otro;
//  - los totales y la existencia de hoy coinciden con lo que se ve.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let a, b, pid;
const kardex = (n, id, q = "") => fetch(`${BASE_URL}/productos/${id}/kardex${q}`, { headers: { "x-dispositivo-token": n.token } });

before(async () => {
    await iniciarServidorPrueba();
    a = await crearNegocioPrueba("kardex-a");
    b = await crearNegocioPrueba("kardex-b");
    pid = (await pool.query(`INSERT INTO public.productos (negocio_id, nombre, precio, precio_publico, stock) VALUES ($1,'Tornillo',10,10,7) RETURNING id`, [a.negocioId])).rows[0].id;
    const venta = (cant, estado, folio) => pool.query(
        `INSERT INTO public.historial_ventas (negocio_id, folio, total, fecha, productos, estado, metodo_pago, pago_efectivo)
         VALUES ($1,$4, 10, NOW(), $2::jsonb, $3, 'efectivo', 10)`,
        [a.negocioId, JSON.stringify([{ id: pid, cantidad: cant }]), estado, folio]);
    await venta(2, "completada", "V-T1");
    await venta(5, "cancelada", "V-T2");
    await pool.query(
        `INSERT INTO public.ajustes_inventario (negocio_id, producto_id, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, motivo)
         VALUES ($1,$2,'Tornillo','entrada',10,0,10,'Compra'), ($1,$2,'Tornillo','conteo',7,10,7,'Conteo')`,
        [a.negocioId, pid]);
});

after(async () => {
    await borrarNegocioPrueba(a.negocioId);
    await borrarNegocioPrueba(b.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("junta venta, entrada y conteo; ignora la venta cancelada", async () => {
    const r = await (await kardex(a, pid)).json();
    assert.equal(r.ok, true);
    assert.equal(r.producto.existencia, 7);
    const tipos = r.movimientos.map(m => m.tipo).sort();
    assert.deepEqual(tipos, ["ajuste", "conteo", "venta"]);
    const venta = r.movimientos.find(m => m.tipo === "venta");
    assert.equal(venta.salida, 2);
    const conteo = r.movimientos.find(m => m.tipo === "conteo");
    assert.equal(conteo.antes, 10);
    assert.equal(conteo.despues, 7);
    assert.equal(conteo.salida, 3);
    assert.equal(r.totales.entradas, 10);
    assert.equal(r.totales.salidas, 5);
});

test("otro negocio no ve el producto", async () => {
    const r = await kardex(b, pid);
    assert.equal(r.status, 404);
});

test("producto no valido responde 400", async () => {
    const r = await kardex(a, "abc");
    assert.equal(r.status, 400);
});
