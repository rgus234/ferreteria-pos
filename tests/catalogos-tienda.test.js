// Catalogos en la tienda: proveedores (nombres repetidos juntos) con sus marcas, lo disponible primero y la pintura por medida.
const { test, after, before } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

const marca = `MarcaCat${Date.now()}`;
let negocio = null, otro = null, proveedorId = null;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("catalogos");
    otro = await crearNegocioPrueba("catalogos-otro");
    proveedorId = (await pool.query("INSERT INTO public.proveedores (negocio_id, nombre) VALUES ($1, 'Diprofer') RETURNING id", [negocio.negocioId])).rows[0].id;
    await pool.query("INSERT INTO public.proveedores (negocio_id, nombre) VALUES ($1, 'DIPROFER')", [negocio.negocioId]);
    for (const [codigo, nombre] of [[`${marca}-A`, "Taladro agotado"], [`${marca}-B`, "Taladro en tienda"], [`${marca}-C`, "Pala"]])
        await pool.query("INSERT INTO public.catalogo_maestro_productos (codigo, nombre, marca, giro) VALUES ($1, $2, $3, 'ferreteria')", [codigo, nombre, marca]);
    await pool.query("INSERT INTO public.productos (negocio_id, codigo, nombre, stock, precio, precio_publico) VALUES ($1, $2, 'Taladro', 4, 500, 550)", [negocio.negocioId, `${marca}-B`]);
    await pool.query("INSERT INTO public.productos (negocio_id, codigo, nombre, stock, precio, precio_publico) VALUES ($1, '1010-4', 'Esmalte', 2, 700, 757)", [negocio.negocioId]);
});

after(async () => {
    for (const n of [negocio, otro]) if (n) await borrarNegocioPrueba(n.negocioId);
    await pool.query("DELETE FROM public.catalogo_maestro_productos WHERE marca = $1", [marca]);
    await detenerServidorPrueba();
    await pool.end();
});

const pedir = (ruta, n = negocio, opciones = {}) => fetch(BASE_URL + ruta, { ...opciones, headers: { "Content-Type": "application/json", "x-dispositivo-token": n.token } }).then(async r => ({ estado: r.status, ...(await r.json()) }));

test("se guardan las marcas del proveedor y los nombres repetidos salen como uno", async () => {
    const r = await pedir(`/catalogos-tienda/proveedor/${proveedorId}/marcas`, negocio, { method: "PUT", body: JSON.stringify({ marcas: [marca] }) });
    assert.equal(r.estado, 200);
    const inicio = await pedir("/catalogos-tienda/inicio");
    assert.deepEqual(inicio.proveedores.map(p => [p.nombre, p.marcas]), [["Diprofer", [marca]]]);
});

test("lo disponible sale primero, con su precio; lo demas sin precio; la busqueda filtra", async () => {
    const r = await pedir(`/catalogos-tienda/productos?proveedor=${proveedorId}`);
    assert.equal(r.total, 3);
    assert.deepEqual([r.items[0].codigo, r.items[0].stock, r.items[0].precio], [`${marca}-B`, 4, 550]);
    assert.ok(r.items.slice(1).every(x => x.stock === 0 && x.precio === null && x.productoId === null));
    const b = await pedir(`/catalogos-tienda/productos?marca=${marca}&q=taladro+agotado`);
    assert.deepEqual(b.items.map(x => x.codigo), [`${marca}-A`]);
});

test("la pintura dice cuanto hay de cada medida", async () => {
    const r = await pedir("/catalogos-tienda/pintura");
    const color = r.lineas.find(l => l.linea === "5 Estrellas").colores.find(c => c.clave === "1010");
    assert.deepEqual(color.medidas.filter(m => m.stock).map(m => [m.medida, m.stock, m.precio]), [["4 L", 2, 757]]);
});

test("otro negocio no ve ni cambia lo mio", async () => {
    assert.equal((await pedir(`/catalogos-tienda/proveedor/${proveedorId}/marcas`, otro, { method: "PUT", body: "{}" })).estado, 404);
    const r = await pedir(`/catalogos-tienda/productos?marca=${marca}`, otro);
    assert.ok(r.items.every(x => x.stock === 0 && x.productoId === null));
});
