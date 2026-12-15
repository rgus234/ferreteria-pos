// Promociones "lleva N, paga M": el servidor valida y guarda, una venta con el renglon de descuento cuadra (total, inventario) y el carrito
// (public/js/promociones-producto.js) agrega, ajusta y quita el renglon solo.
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
const guardar = promocion => fetch(`${BASE_URL}/productos/${producto.id}/promocion`, { method: "PUT", headers: headers(), body: JSON.stringify({ promocion }) });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("promociones");
    producto = await crearProductoPrueba(negocio.negocioId, { nombre: "Producto promo prueba", precio: 10, stock: 50 });
    await fetch(`${BASE_URL}/caja/abrir`, { method: "POST", headers: headers(), body: JSON.stringify({ usuario: "prueba", fondoInicial: 500, notas: "" }) });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("guarda la promocion y el producto la devuelve", async () => {
    const r = await guardar({ lleva: 3, paga: 2, desde: "2026-12-01", hasta: "2026-12-31" });
    assert.equal(r.status, 200);
    const lista = await (await fetch(`${BASE_URL}/productos`, { headers: headers() })).json();
    const p = (Array.isArray(lista) ? lista : lista.productos).find(x => Number(x.id) === Number(producto.id));
    assert.deepEqual(p.promocion, { lleva: 3, paga: 2, desde: "2026-12-01", hasta: "2026-12-31" });
});

test("rechaza promociones mal puestas", async () => {
    assert.equal((await guardar({ lleva: 2, paga: 2 })).status, 400, "paga igual a lleva");
    assert.equal((await guardar({ lleva: 3, paga: 0 })).status, 400, "paga en cero");
    assert.equal((await guardar({ lleva: 1, paga: 1 })).status, 400, "lleva menor a 2");
    assert.equal((await guardar({ lleva: 2.5, paga: 1 })).status, 400, "lleva con decimales");
    assert.equal((await guardar({ lleva: 3, paga: 2, desde: "2026-12-31", hasta: "2026-12-01" })).status, 400, "fechas al reves");
    assert.equal((await guardar({ lleva: 3, paga: 2, desde: "manana" })).status, 400, "fecha invalida");
});

test("null la quita", async () => {
    assert.equal((await guardar(null)).status, 200);
    const fila = (await pool.query(`SELECT promocion FROM public.productos WHERE id = $1`, [producto.id])).rows[0];
    assert.equal(fila.promocion, null);
});

test("una venta 3x2 con su renglon de descuento cuadra y solo descuenta el inventario real", async () => {
    const antes = Number((await pool.query(`SELECT stock FROM public.productos WHERE id = $1`, [producto.id])).rows[0].stock);
    // 6 piezas a $10 = $60, promo 3x2 -> 2 gratis = -$20 -> total $40
    const r = await fetch(`${BASE_URL}/ventas`, {
        method: "POST", headers: headers(),
        body: JSON.stringify({
            total: 40, subtotal: 40, metodoPago: "efectivo", pagos: { efectivo: 40, tarjeta: 0, transferencia: 0, credito: 0 }, recibido: 40, cambio: 0, idempotencyKey: "promo-1",
            productos: [
                { id: producto.id, nombre: producto.nombre, precio: 10, cantidad: 6 },
                { id: -(900000000 + producto.id), nombre: "Promo lleva 3, paga 2: Producto promo prueba", precio: -20, cantidad: 1 }
            ]
        })
    });
    assert.equal(r.status, 200);
    const datos = await r.json();
    const fila = (await pool.query(`SELECT total, subtotal FROM public.historial_ventas WHERE id = $1`, [datos.historialId])).rows[0];
    assert.equal(Number(fila.total), 40);
    const despues = Number((await pool.query(`SELECT stock FROM public.productos WHERE id = $1`, [producto.id])).rows[0].stock);
    assert.equal(antes - despues, 6);
});

test("el carrito agrega, ajusta y quita el renglon de promocion", () => {
    const contexto = { window: {}, carrito: [] };
    vm.createContext(contexto);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "public", "js", "promociones-producto.js"), "utf8"), contexto);
    const aplicar = contexto.window.aplicarPromocionesPOS;
    const item = { id: 7, nombre: "Galletas", precio: 10, cantidad: 2, promocion: { lleva: 3, paga: 2 } };
    contexto.carrito.push(item);

    aplicar(); assert.equal(contexto.carrito.length, 1, "con 2 piezas todavia no hay promo");
    item.cantidad = 3; aplicar();
    assert.equal(contexto.carrito.length, 2);
    assert.equal(contexto.carrito[1].precio, -10);
    assert.equal(contexto.carrito[1].promocionAuto, true);
    item.cantidad = 7; aplicar();
    assert.equal(contexto.carrito.length, 2);
    assert.equal(contexto.carrito[1].precio, -20, "7 piezas = 2 grupos de 3 = 2 gratis");
    aplicar(); assert.equal(contexto.carrito.length, 2, "aplicar dos veces no duplica");

    // El cajero quita el renglon: la promo se omite para este producto.
    contexto.carrito.splice(1, 1);
    aplicar(); assert.equal(contexto.carrito.length, 1);
    item.cantidad = 9; aplicar(); assert.equal(contexto.carrito.length, 1, "sigue omitida");

    // Producto quitado: no queda renglon huerfano.
    const otro = { id: 8, nombre: "Chicles", precio: 5, cantidad: 4, promocion: { lleva: 2, paga: 1 } };
    contexto.carrito.length = 0; contexto.carrito.push(otro); aplicar();
    assert.equal(contexto.carrito.length, 2);
    contexto.carrito.splice(0, 1); aplicar();
    assert.equal(contexto.carrito.length, 0);

    // Fuera de fecha o vendido suelto: no hay promo.
    const vencida = { id: 9, nombre: "X", precio: 10, cantidad: 6, promocion: { lleva: 3, paga: 2, hasta: "2020-01-01" } };
    contexto.carrito.length = 0; contexto.carrito.push(vencida); aplicar();
    assert.equal(contexto.carrito.length, 1);
    const suelto = { id: 10, nombre: "Y", precio: 10, cantidad: 6, modoVenta: "pieza", promocion: { lleva: 3, paga: 2 } };
    contexto.carrito.length = 0; contexto.carrito.push(suelto); aplicar();
    assert.equal(contexto.carrito.length, 1);
});
