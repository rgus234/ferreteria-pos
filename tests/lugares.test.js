// Lugares de la tienda: el empleado crea el suyo, anota productos y no puede tocar los de otra tienda.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio, otro, dueno, duenoOtro;
const con = n => ({ "Content-Type": "application/json", Authorization: `Bearer ${n}` });
const pedir = (ruta, sesion, cuerpo, method) => fetch(`${BASE_URL}${ruta}`, { method: method || (cuerpo ? "POST" : "GET"), headers: con(sesion), body: cuerpo && JSON.stringify(cuerpo) });
const lugares = async sesion => (await (await pedir("/lugares", sesion)).json()).lugares;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("lugares");
    otro = await crearNegocioPrueba("lugares-otro");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    duenoOtro = await crearSesionCuentaPrueba(otro.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = ANY($1)`, [[negocio.negocioId, otro.negocioId]]);
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otro) await borrarNegocioPrueba(otro.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("se crea el lugar sin repetirlo, se anota el producto y se puede quitar", async () => {
    const creado = await (await pedir("/agregar-producto", dueno, { nombre: "Papitas de prueba", precio: 20, precioPublico: 20, stock: 0, codigo: "LUG-1", unidadVenta: "pieza" })).json();
    assert.ok(creado.productoId, JSON.stringify(creado));

    const a = (await (await pedir("/lugares", dueno, { nombre: "Exhibidor Sabritas", tipo: "exhibidor" })).json()).lugar;
    const b = (await (await pedir("/lugares", dueno, { nombre: "exhibidor sabritas", tipo: "estante" })).json()).lugar;
    assert.equal(a.id, b.id, "el mismo nombre no se crea dos veces");

    assert.equal((await pedir(`/lugares/${a.id}/productos`, dueno, { productoId: creado.productoId })).status, 200);
    assert.equal((await pedir(`/lugares/${a.id}/productos`, dueno, { productoId: creado.productoId })).status, 200, "repetir no falla");
    assert.deepEqual((await lugares(dueno))[0].productos, [creado.productoId]);

    // Otra tienda no ve ni toca nada de esta
    assert.deepEqual(await lugares(duenoOtro), []);
    assert.equal((await pedir(`/lugares/${a.id}/productos`, duenoOtro, { productoId: creado.productoId })).status, 404);
    await pedir(`/lugares/${a.id}/productos/${creado.productoId}`, duenoOtro, null, "DELETE");
    assert.equal((await lugares(dueno))[0].productos.length, 1);

    await pedir(`/lugares/${a.id}/productos/${creado.productoId}`, dueno, null, "DELETE");
    assert.deepEqual((await lugares(dueno))[0].productos, []);
});
