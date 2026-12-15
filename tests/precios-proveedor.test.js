// Proveedor mas barato: el servidor saca de las recepciones el ultimo costo de cada proveedor (del mas barato al mas caro, solo 12 meses y de ese negocio),
// y el pedido avisa cuando otro proveedor te ha costado menos (public/js/precios-proveedor.js).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let otro;
let producto;
const headers = tk => ({ "Content-Type": "application/json", "x-dispositivo-token": tk });

async function recibir(negocioId, productoId, proveedor, costo, diasAtras = 0) {
    const r = await pool.query(
        `INSERT INTO public.recepciones_mercancia (negocio_id, proveedor, total, created_at) VALUES ($1, $2, $3, NOW() - ($4 || ' days')::interval) RETURNING id`,
        [negocioId, proveedor, costo, String(diasAtras)]
    );
    await pool.query(
        `INSERT INTO public.recepciones_mercancia_items (negocio_id, recepcion_id, producto_id, nombre, cantidad, costo) VALUES ($1, $2, $3, 'Producto', 1, $4)`,
        [negocioId, r.rows[0].id, productoId, costo]
    );
}

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("prov-barato");
    otro = await crearNegocioPrueba("prov-barato-otro");
    producto = await crearProductoPrueba(negocio.negocioId, { nombre: "Producto proveedor prueba", precio: 30, stock: 10 });
    // Asegura que las tablas de recepciones existan (se crean al primer uso de la pantalla de pedidos).
    await fetch(`${BASE_URL}/pedidos-proveedor`, { headers: headers(negocio.token) });
    await recibir(negocio.negocioId, producto.id, "Truper", 20, 40);
    await recibir(negocio.negocioId, producto.id, "Truper", 22, 5);      // el ultimo de Truper es 22
    await recibir(negocio.negocioId, producto.id, "Diprofer", 19.5, 10);
    await recibir(negocio.negocioId, producto.id, "Viejo SA", 5, 500);    // mas de 12 meses: no cuenta
    await recibir(otro.negocioId, producto.id, "Ajeno", 1, 1);            // otro negocio: no cuenta
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otro) await borrarNegocioPrueba(otro.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("da el ultimo costo de cada proveedor, del mas barato al mas caro", async () => {
    const r = await fetch(`${BASE_URL}/productos/${producto.id}/precios-proveedor`, { headers: headers(negocio.token) });
    assert.equal(r.status, 200);
    const { precios } = await r.json();
    assert.deepEqual(precios.map(p => [p.proveedor, p.costo]), [["Diprofer", 19.5], ["Truper", 22]]);
    assert.equal(precios[1].veces, 2);
});

test("el lote responde por producto y respeta los ids pedidos", async () => {
    const r = await fetch(`${BASE_URL}/precios-proveedor/lote`, { method: "POST", headers: headers(negocio.token), body: JSON.stringify({ productoIds: [producto.id, 999999999] }) });
    const { precios } = await r.json();
    assert.equal(precios[producto.id][0].proveedor, "Diprofer");
    assert.deepEqual(precios[999999999], []);
});

test("el pedido avisa solo cuando otro proveedor es mas barato", async () => {
    const contexto = {
        window: {}, dinero: n => `$${Number(n).toFixed(2)}`, escaparPOS: t => String(t),
        fetch: async () => ({ ok: true, json: async () => ({ ok: true, precios: { 5: [{ proveedor: "Diprofer", costo: 19.5, fecha: new Date().toISOString(), veces: 1 }, { proveedor: "Truper", costo: 22, fecha: new Date().toISOString(), veces: 2 }] } }) })
    };
    vm.createContext(contexto);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "precios-proveedor.js"), "utf8"), contexto);
    const { preciosProveedorCargar, preciosProveedorAviso } = contexto.window;

    assert.equal(await preciosProveedorCargar([5]), true);
    assert.equal(await preciosProveedorCargar([5]), false, "ya estaba en memoria");

    const aviso = preciosProveedorAviso(5, "Truper", 22);
    assert.match(aviso, /Diprofer/);
    assert.match(aviso, /\$19\.50/);
    assert.match(aviso, /11% menos/);
    assert.equal(preciosProveedorAviso(5, "diprofer", 19.5), "", "ya es el mas barato");
    assert.equal(preciosProveedorAviso(5, "Truper", 15), "", "su costo de pedido ya es menor");
    assert.equal(preciosProveedorAviso(77, "Truper", 22), "", "sin datos no avisa");
});
