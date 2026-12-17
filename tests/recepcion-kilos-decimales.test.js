// Recepcion de mercancia con kilos (decimales), costo promedio y aviso de costo mayor al precio.
//
// Lo que se protege:
//  - recibir 12.5 kg ya no truena (antes: "invalid input syntax for type integer"): la existencia se guarda como
//    stock entero + stock_resto y suma bien sobre lo que ya habia (3.4 + 12.5 = 15.9);
//  - con cantidades enteras todo queda como siempre (stock entero, resto intacto);
//  - el mismo producto en dos lineas con costos distintos: costo promedio ponderado y total de cada linea sumado;
//  - un costo mayor al precio de venta se guarda pero la respuesta trae "avisosCosto";
//  - editar-producto acepta existencia con decimales sin borrar el resto cuando llega un entero.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let jitomate;
let coca;
let arroz;

const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });

async function llamar(ruta, opciones = {}) {
    const respuesta = await fetch(`${BASE_URL}${ruta}`, { ...opciones, headers: headers() });
    let cuerpo = null;
    try { cuerpo = await respuesta.json(); } catch (error) { /* sin cuerpo */ }
    return { status: respuesta.status, cuerpo };
}

const recibir = cuerpo => llamar("/recepciones-mercancia/rapida", { method: "POST", body: JSON.stringify(cuerpo) });
const fila = async id => (await pool.query("SELECT stock, stock_resto, costo FROM public.productos WHERE id = $1", [id])).rows[0];

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("kilos-decimales");
    jitomate = (await crearProductoPrueba(negocio.negocioId, { nombre: "Jitomate de prueba", precio: 28, stock: 3 })).id;
    await pool.query("UPDATE public.productos SET unidad_venta = 'Kilo', stock_resto = 0.4, costo = 18 WHERE id = $1", [jitomate]);
    coca = (await crearProductoPrueba(negocio.negocioId, { nombre: "Coca de prueba", precio: 20, stock: 6 })).id;
    arroz = (await crearProductoPrueba(negocio.negocioId, { nombre: "Arroz de prueba", precio: 32, stock: 6 })).id;
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("recibir kilos con decimales suma bien sobre lo que ya habia", async () => {
    const r = await recibir({ proveedor: "Central", idempotencyKey: "kilos-1", items: [{ productoId: jitomate, cantidad: 12.5, costo: 17.5 }] });
    assert.equal(r.status, 201, JSON.stringify(r.cuerpo));
    const f = await fila(jitomate);
    assert.equal(Number(f.stock), 15);
    assert.ok(Math.abs(Number(f.stock_resto) - 0.9) < 0.0005, `resto ${f.stock_resto}`);
    assert.equal(Number(f.costo), 17.5);
    assert.equal(r.cuerpo.productos[0].stockNuevo, 15.9);
});

test("con cantidades enteras el resto de los kilos no se pierde y el stock sigue entero", async () => {
    const antes = await fila(jitomate);
    const r = await recibir({ proveedor: "Central", idempotencyKey: "kilos-2", items: [{ productoId: jitomate, cantidad: 10, costo: 0 }, { productoId: coca, cantidad: 24, costo: 0 }] });
    assert.equal(r.status, 201);
    const f = await fila(jitomate);
    assert.equal(Number(f.stock), Number(antes.stock) + 10);
    assert.ok(Math.abs(Number(f.stock_resto) - Number(antes.stock_resto)) < 0.0005);
    assert.equal(Number(f.costo), 17.5, "sin costo nuevo, el costo anterior se conserva");
    assert.equal(Number((await fila(coca)).stock), 30);
    assert.equal(Number((await fila(coca)).stock_resto), 0);
});

test("mismo producto en dos lineas: costo promedio y total correcto", async () => {
    const r = await recibir({ proveedor: "Pepsi", idempotencyKey: "kilos-3", items: [{ productoId: coca, cantidad: 12, costo: 15 }, { productoId: coca, cantidad: 12, costo: 16.5 }] });
    assert.equal(r.status, 201);
    assert.equal(Number(r.cuerpo.recepcion.total), 378);
    assert.equal(Number((await fila(coca)).costo), 15.75);
});

test("un costo mayor al precio de venta se guarda pero avisa", async () => {
    const r = await recibir({ proveedor: "Varios", idempotencyKey: "kilos-4", items: [{ productoId: arroz, cantidad: 6, costo: 40 }, { productoId: coca, cantidad: 6, costo: 12 }] });
    assert.equal(r.status, 201);
    assert.equal(r.cuerpo.avisosCosto.length, 1);
    assert.equal(r.cuerpo.avisosCosto[0].id, arroz);
    assert.equal(r.cuerpo.avisosCosto[0].costo, 40);
    assert.equal(r.cuerpo.avisosCosto[0].precio, 32);
    assert.equal(Number((await fila(arroz)).costo), 40, "el costo se guarda igual: el aviso solo lo hace visible");
});

test("la misma llave no suma dos veces los kilos", async () => {
    const antes = await fila(jitomate);
    const r = await recibir({ proveedor: "Central", idempotencyKey: "kilos-1", items: [{ productoId: jitomate, cantidad: 12.5, costo: 17.5 }] });
    assert.equal(r.cuerpo.repetida, true);
    const despues = await fila(jitomate);
    assert.equal(Number(despues.stock), Number(antes.stock));
});

test("editar-producto acepta existencia con decimales y no borra el resto cuando llega un entero", async () => {
    const cuerpo = stock => ({ nombre: "Jitomate de prueba", precio: 28, stock, codigo: "JIT-DEC", proveedor: "Central", unidadVenta: "Kilo", precioDistribuidor: 17, precioMayoreo: "", precioPublico: 28, stockMinimo: 3, tipoProducto: "catalogo", codigosRelacionados: [] });

    let r = await llamar(`/editar-producto/${jitomate}`, { method: "PUT", body: JSON.stringify(cuerpo(20.75)) });
    assert.equal(r.status, 200, JSON.stringify(r.cuerpo));
    let f = await fila(jitomate);
    assert.equal(Number(f.stock), 20);
    assert.ok(Math.abs(Number(f.stock_resto) - 0.75) < 0.0005);

    r = await llamar(`/editar-producto/${jitomate}`, { method: "PUT", body: JSON.stringify(cuerpo(22)) });
    assert.equal(r.status, 200);
    f = await fila(jitomate);
    assert.equal(Number(f.stock), 22);
    assert.ok(Math.abs(Number(f.stock_resto) - 0.75) < 0.0005, "un entero no toca el resto (como siempre)");
});
