// /pedido-minmax/por-ventas: lo que se vende al dia de cada producto (el celular propone cuanto pedir con eso).
// Solo cuentan ventas completadas; un producto sin ventas no aparece; un negocio no ve ventas de otro.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let otro;
let vendido;
let sinVentas;
let cancelado;

const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });
const leer = async n => (await fetch(`${BASE_URL}/pedido-minmax/por-ventas`, { headers: headers(n) })).json();
const venta = (negocioId, productoId, cantidad, estado) => pool.query(
    `INSERT INTO public.historial_ventas (negocio_id, total, fecha, productos, estado) VALUES ($1, 100, NOW() - INTERVAL '2 days', $2::jsonb, $3)`,
    [negocioId, JSON.stringify([{ id: productoId, cantidad }]), estado]
);

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("por-ventas-a");
    otro = await crearNegocioPrueba("por-ventas-b");
    vendido = (await crearProductoPrueba(negocio.negocioId, { nombre: "Vendido", precio: 10, stock: 5 })).id;
    sinVentas = (await crearProductoPrueba(negocio.negocioId, { nombre: "Sin ventas", precio: 10, stock: 5 })).id;
    cancelado = (await crearProductoPrueba(negocio.negocioId, { nombre: "Cancelado", precio: 10, stock: 5 })).id;
    await venta(negocio.negocioId, vendido, 28, "completada");
    await venta(negocio.negocioId, cancelado, 40, "cancelada");
});

after(async () => {
    for (const n of [negocio, otro]) if (n) await borrarNegocioPrueba(n.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("trae lo vendido al dia solo de productos con ventas completadas", async () => {
    const r = await leer(negocio);
    assert.equal(r.ok, true);
    assert.ok(r.productos[vendido] && r.productos[vendido].porDia > 0);
    assert.equal(r.productos[sinVentas], undefined);
    assert.equal(r.productos[cancelado], undefined, "una venta cancelada no cuenta");
});

test("un negocio sin ventas recibe una lista vacia y no ve las de otro", async () => {
    const r = await leer(otro);
    assert.equal(r.ok, true);
    assert.deepEqual(r.productos, {});
});
