// Precio por cantidad: el servidor valida y guarda los escalones, el producto los devuelve, una venta al precio del escalon no se marca como
// "precio bajo", y el carrito (public/js/precios-cantidad.js) baja y sube el precio solo segun la cantidad.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let producto;
const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });
const guardar = escalones => fetch(`${BASE_URL}/productos/${producto.id}/precios-cantidad`, { method: "PUT", headers: headers(), body: JSON.stringify({ escalones }) });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("precios-cantidad");
    producto = await crearProductoPrueba(negocio.negocioId, { nombre: "Producto escalon prueba", precio: 20, stock: 100 });
    await fetch(`${BASE_URL}/caja/abrir`, { method: "POST", headers: headers(), body: JSON.stringify({ usuario: "prueba", fondoInicial: 500, notas: "" }) });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("guarda los escalones y el producto los devuelve", async () => {
    const r = await guardar([{ desde: 6, precio: 18 }, { desde: 10, precio: 16.5 }]);
    assert.equal(r.status, 200);
    const lista = await (await fetch(`${BASE_URL}/productos`, { headers: headers() })).json();
    const p = (Array.isArray(lista) ? lista : lista.productos).find(x => Number(x.id) === Number(producto.id));
    assert.deepEqual(p.precios_por_cantidad, [{ desde: 6, precio: 18 }, { desde: 10, precio: 16.5 }]);
});

test("rechaza escalones mal puestos", async () => {
    assert.equal((await guardar([{ desde: 10, precio: 16 }, { desde: 6, precio: 18 }])).status, 400, "cantidades en desorden");
    assert.equal((await guardar([{ desde: 6, precio: 16 }, { desde: 10, precio: 18 }])).status, 400, "precio que sube");
    assert.equal((await guardar([{ desde: 1, precio: 18 }])).status, 400, "desde 1 no es mayoreo");
    assert.equal((await guardar([{ desde: 6, precio: 0 }])).status, 400, "precio en cero");
    assert.equal((await guardar([{ desde: 2, precio: 19 }, { desde: 3, precio: 18 }, { desde: 4, precio: 17 }, { desde: 5, precio: 16 }])).status, 400, "mas de 3");
});

test("una lista vacia los quita", async () => {
    assert.equal((await guardar([])).status, 200);
    const fila = (await pool.query(`SELECT precios_por_cantidad FROM public.productos WHERE id = $1`, [producto.id])).rows[0];
    assert.equal(fila.precios_por_cantidad, null);
});

test("vender al precio del escalon no marca la venta como precio bajo", async () => {
    await guardar([{ desde: 6, precio: 12 }]);
    const r = await fetch(`${BASE_URL}/ventas`, {
        method: "POST", headers: headers(),
        body: JSON.stringify({ total: 72, subtotal: 72, metodoPago: "efectivo", pagos: { efectivo: 72, tarjeta: 0, transferencia: 0, credito: 0 }, recibido: 72, cambio: 0, idempotencyKey: "pcant-1", productos: [{ id: producto.id, nombre: producto.nombre, precio: 12, cantidad: 6 }] })
    });
    assert.equal(r.status, 200);
    const datos = await r.json();
    const fila = (await pool.query(`SELECT productos FROM public.historial_ventas WHERE id = $1`, [datos.historialId])).rows[0];
    assert.equal(fila.productos[0].precioBajoBase, undefined);
});

test("el carrito baja el precio al llegar a la cantidad y lo regresa si baja", () => {
    const contexto = { window: {}, carrito: [] };
    vm.createContext(contexto);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "precios-cantidad.js"), "utf8"), contexto);
    const aplicar = contexto.window.aplicarPreciosPorCantidadPOS;
    const item = { cantidad: 1, precio: 20, escalones: [{ desde: 6, precio: 18 }, { desde: 10, precio: 16 }] };
    vm.runInContext("carrito = []", contexto);
    contexto.carrito.push(item);

    aplicar(); assert.equal(item.precio, 20);
    item.cantidad = 6; aplicar(); assert.equal(item.precio, 18); assert.equal(item.enEscalon, 6);
    item.cantidad = 12; aplicar(); assert.equal(item.precio, 16); assert.equal(item.enEscalon, 10);
    item.cantidad = 3; aplicar(); assert.equal(item.precio, 20); assert.equal(item.enEscalon, undefined);

    // Si el nivel de precio del cliente ya es mas barato que el escalon, gana el mas barato.
    const dist = { cantidad: 10, precio: 14, escalones: [{ desde: 6, precio: 18 }] };
    contexto.carrito.length = 0; contexto.carrito.push(dist);
    aplicar(); assert.equal(dist.precio, 14);

    // Suelto o con precio por envase: no se toca.
    const suelto = { cantidad: 10, precio: 20, modoVenta: "pieza", escalones: [{ desde: 6, precio: 18 }] };
    contexto.carrito.length = 0; contexto.carrito.push(suelto);
    aplicar(); assert.equal(suelto.precio, 20);
});
