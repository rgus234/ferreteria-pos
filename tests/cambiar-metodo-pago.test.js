// Cambiar la forma de pago de una venta ya cobrada (POST /ventas/:id/cambiar-metodo-pago).
//
// Lo que se protege:
//  - efectivo -> tarjeta mueve el total entre columnas, deja cambio en 0 y escribe la bitacora con lo anterior;
//  - exige motivo y PIN de administrador (un PIN malo no cambia nada);
//  - no cambia ventas mixtas, a credito, canceladas ni a un metodo que ya tienen;
//  - no cambia una venta cuyo turno de caja ya tuvo corte.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

let negocio, producto;
const PIN = "581204";
const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });

async function vender(pagos, metodoPago, recibido, cambio = 0) {
    const r = await fetch(`${BASE_URL}/ventas`, {
        method: "POST", headers: headers(),
        body: JSON.stringify({
            total: 100, subtotal: 100,
            productos: [{ id: producto.id, nombre: producto.nombre, precio: 100, cantidad: 1, unidadVenta: "pieza", modoVenta: "bolsa", importe: 100 }],
            metodoPago, pagos, recibido, cambio
        })
    });
    assert.equal(r.status, 200);
    return (await r.json()).historialId;
}

const cambiar = (id, cuerpo) => fetch(`${BASE_URL}/ventas/${id}/cambiar-metodo-pago`, { method: "POST", headers: headers(), body: JSON.stringify(cuerpo) });
const fila = async id => (await pool.query(`SELECT metodo_pago, pago_efectivo, pago_tarjeta, pago_transferencia, pago_recibido, cambio FROM public.historial_ventas WHERE id = $1`, [id])).rows[0];

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("cambiar-metodo");
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash) VALUES ($1, 'Admin de prueba', 'Administrador', $2)`, [negocio.negocioId, hashPassword(PIN)]);
    producto = await crearProductoPrueba(negocio.negocioId, { nombre: "Producto de prueba", precio: 100, stock: 50 });
    await fetch(`${BASE_URL}/caja/abrir`, { method: "POST", headers: headers(), body: JSON.stringify({ usuario: "prueba", fondoInicial: 500, notas: "" }) });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("efectivo a tarjeta: mueve el total, limpia el cambio y deja bitacora", async () => {
    const id = await vender({ efectivo: 100 }, "efectivo", 200, 100);
    const r = await cambiar(id, { metodoPago: "tarjeta", motivo: "Cobre con tarjeta", adminPin: PIN });
    assert.equal(r.status, 200);
    const f = await fila(id);
    assert.equal(f.metodo_pago, "tarjeta");
    assert.equal(Number(f.pago_efectivo), 0);
    assert.equal(Number(f.pago_tarjeta), 100);
    assert.equal(Number(f.cambio), 0);
    const bit = await pool.query(`SELECT detalle FROM public.bitacora_acciones WHERE negocio_id = $1 AND accion = 'venta_metodo_pago_cambiado'`, [negocio.negocioId]);
    assert.equal(bit.rows[0].detalle.metodoAnterior, "efectivo");
});

test("sin motivo, con PIN malo o al mismo metodo no cambia nada", async () => {
    const id = await vender({ efectivo: 100 }, "efectivo", 100);
    assert.equal((await cambiar(id, { metodoPago: "tarjeta", motivo: "", adminPin: PIN })).status, 400);
    assert.equal((await cambiar(id, { metodoPago: "tarjeta", motivo: "x", adminPin: "000000" })).status, 400);
    assert.equal((await cambiar(id, { metodoPago: "efectivo", motivo: "x", adminPin: PIN })).status, 400);
    assert.equal((await cambiar(id, { metodoPago: "credito", motivo: "x", adminPin: PIN })).status, 400);
    assert.equal((await fila(id)).metodo_pago, "efectivo");
});

test("una venta mixta no se cambia", async () => {
    const id = await vender({ efectivo: 60, tarjeta: 40 }, "mixto", 60);
    const r = await cambiar(id, { metodoPago: "transferencia", motivo: "x", adminPin: PIN });
    assert.equal(r.status, 400);
});

test("una venta cancelada no se cambia", async () => {
    const id = await vender({ efectivo: 100 }, "efectivo", 100);
    await pool.query(`UPDATE public.historial_ventas SET estado = 'cancelada' WHERE id = $1`, [id]);
    assert.equal((await cambiar(id, { metodoPago: "tarjeta", motivo: "x", adminPin: PIN })).status, 400);
});

test("con el turno ya cerrado no se puede cambiar", async () => {
    const id = await vender({ efectivo: 100 }, "efectivo", 100);
    await pool.query(`UPDATE public.turnos_caja SET estado = 'cerrado', cerrado_at = NOW() WHERE negocio_id = $1`, [negocio.negocioId]);
    const r = await cambiar(id, { metodoPago: "tarjeta", motivo: "x", adminPin: PIN });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /corte/);
    assert.equal((await fila(id)).metodo_pago, "efectivo");
});
