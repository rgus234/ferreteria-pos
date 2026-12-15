// Monedero electronico: apagado por defecto; encendido, la venta regala un porcentaje de lo pagado, se puede gastar como forma de pago,
// no se combina con fiado y una venta cancelada regresa lo gastado y quita lo ganado.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, crearClienteCreditoActivo, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

const PIN_ADMIN = "582047";
let negocio;
let producto;
let cliente;
const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });
const llamar = (ruta, metodo = "GET", cuerpo) => fetch(`${BASE_URL}${ruta}`, { method: metodo, headers: headers(), body: cuerpo ? JSON.stringify(cuerpo) : undefined });
const saldo = async () => Number((await (await llamar(`/monedero/cliente/${cliente.id}`)).json()).saldo);
let numero = 0;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("monedero");
    producto = await crearProductoPrueba(negocio.negocioId, { nombre: "Producto monedero prueba", precio: 100, stock: 50 });
    cliente = await crearClienteCreditoActivo(negocio.negocioId, { nombre: "Cliente monedero" });
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash) VALUES ($1, 'Admin de prueba', 'Administrador', $2)`, [negocio.negocioId, hashPassword(PIN_ADMIN)]);
    await llamar("/caja/abrir", "POST", { usuario: "prueba", fondoInicial: 500, notas: "" });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

function vender({ pagos, total = 100, metodoPago = "efectivo", clienteId = cliente.id }) {
    numero += 1;
    return llamar("/ventas", "POST", {
        total, subtotal: total, metodoPago,
        pagos: { efectivo: 0, tarjeta: 0, transferencia: 0, credito: 0, ...pagos },
        clienteId, recibido: total, cambio: 0, idempotencyKey: `monedero-${numero}`,
        productos: [{ id: producto.id, nombre: producto.nombre, precio: total, cantidad: total / 100 }]
    });
}

test("viene apagado: vender con cliente no le regala nada", async () => {
    const config = await (await llamar("/monedero/config")).json();
    assert.equal(config.activo, false);
    const r = await vender({ pagos: { efectivo: 100 } });
    assert.equal(r.status, 200);
    assert.equal(await saldo(), 0);
});

test("no se puede pagar con monedero estando apagado", async () => {
    const r = await vender({ pagos: { monedero: 100 }, metodoPago: "mixto" });
    assert.equal(r.status, 400);
});

test("encendido al 2%, una venta de $100 le regala $2", async () => {
    const guardar = await llamar("/monedero/config", "PUT", { activo: true, porcentaje: 2 });
    assert.equal(guardar.status, 200);
    const r = await vender({ pagos: { efectivo: 100 } });
    const datos = await r.json();
    assert.equal(r.status, 200);
    assert.equal(datos.monedero.ganado, 2);
    assert.equal(await saldo(), 2);
});

test("sin cliente elegido no se gana nada", async () => {
    const antes = await saldo();
    const r = await vender({ pagos: { efectivo: 100 }, clienteId: null });
    assert.equal(r.status, 200);
    assert.equal(await saldo(), antes);
});

test("el porcentaje debe estar entre 0 y 10", async () => {
    assert.equal((await llamar("/monedero/config", "PUT", { activo: true, porcentaje: 50 })).status, 400);
    assert.equal((await llamar("/monedero/config", "PUT", { activo: true, porcentaje: 0 })).status, 400);
    assert.equal((await llamar("/monedero/config", "PUT", { activo: true, porcentaje: 2 })).status, 200);
});

test("pagar con monedero: gasta el saldo, cobra el resto y gana solo sobre lo pagado de verdad", async () => {
    // saldo 2.00; compra de $100: usa $2 y paga $98 en efectivo -> gana 2% de $98 = $1.96
    const r = await vender({ pagos: { monedero: 2, efectivo: 98 }, metodoPago: "mixto" });
    const datos = await r.json();
    assert.equal(r.status, 200);
    assert.equal(datos.monedero.gastado, 2);
    assert.equal(datos.monedero.ganado, 1.96);
    assert.equal(datos.monedero.saldo, 1.96);

    const fila = (await pool.query(`SELECT pago_efectivo FROM public.historial_ventas WHERE id = $1`, [datos.historialId])).rows[0];
    assert.equal(Number(fila.pago_efectivo), 98, "el efectivo del corte no incluye lo pagado con monedero");
});

test("no deja gastar mas de lo que tiene y la venta no se registra", async () => {
    const antes = await saldo();
    const ventasAntes = Number((await pool.query(`SELECT COUNT(*) FROM public.historial_ventas WHERE negocio_id = $1`, [negocio.negocioId])).rows[0].count);
    const r = await vender({ pagos: { monedero: 50, efectivo: 50 }, metodoPago: "mixto" });
    assert.equal(r.status, 400);
    assert.equal(await saldo(), antes);
    const ventasDespues = Number((await pool.query(`SELECT COUNT(*) FROM public.historial_ventas WHERE negocio_id = $1`, [negocio.negocioId])).rows[0].count);
    assert.equal(ventasDespues, ventasAntes);
});

test("el monedero no se combina con fiado", async () => {
    const r = await vender({ pagos: { monedero: 1, credito: 99 }, metodoPago: "mixto" });
    assert.equal(r.status, 400);
});

test("cancelar la venta regresa lo gastado y quita lo ganado", async () => {
    const antes = await saldo(); // 1.96
    const r = await vender({ pagos: { monedero: 1, efectivo: 99 }, metodoPago: "mixto" });
    const datos = await r.json();
    assert.equal(r.status, 200);
    assert.equal(datos.monedero.gastado, 1);
    assert.equal(datos.monedero.ganado, 1.98);
    assert.equal(await saldo(), Math.round((antes - 1 + 1.98) * 100) / 100);

    const cancelar = await llamar(`/ventas/${datos.historialId}/cancelar`, "POST", { motivo: "prueba de monedero", adminPin: PIN_ADMIN });
    assert.equal(cancelar.status, 200);
    assert.equal(await saldo(), antes);
});

test("el resumen cuenta lo regalado, lo gastado y el saldo vivo", async () => {
    const r = await (await llamar("/monedero/resumen")).json();
    assert.equal(r.ok, true);
    assert.ok(r.regalado > 0);
    assert.ok(r.gastado > 0);
    const suma = Number((await pool.query(`SELECT COALESCE(SUM(monto), 0) AS t FROM public.monedero_movimientos WHERE negocio_id = $1`, [negocio.negocioId])).rows[0].t);
    assert.equal(r.saldoVivo, Math.round(suma * 100) / 100);
});

test("porcentaje por cliente: el suyo manda sobre el general, 0 no gana y null vuelve al general", async () => {
    await llamar("/monedero/config", "PUT", { activo: true, porcentaje: 2 });

    // Propio del 5 %: una venta de $100 le regala $5 (no $2).
    assert.equal((await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: 5 })).status, 200);
    const info = await (await llamar(`/monedero/cliente/${cliente.id}`)).json();
    assert.equal(info.porcentaje, 5);
    assert.equal(info.personalizado, true);
    let antes = await saldo();
    let r = await (await vender({ pagos: { efectivo: 100 } })).json();
    assert.equal(r.monedero.ganado, 5);
    assert.equal(Math.round((await saldo() - antes) * 100) / 100, 5);

    // 0 %: ese cliente no gana nada.
    assert.equal((await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: 0 })).status, 200);
    antes = await saldo();
    r = await (await vender({ pagos: { efectivo: 100 } })).json();
    assert.equal(r.monedero.ganado, 0);
    assert.equal(await saldo(), antes);

    // null: vuelve al general (2 %).
    const vuelta = await (await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: null })).json();
    assert.equal(vuelta.personalizado, false);
    r = await (await vender({ pagos: { efectivo: 100 } })).json();
    assert.equal(r.monedero.ganado, 2);
});

test("porcentaje por cliente: valida el rango y que el cliente sea del negocio", async () => {
    assert.equal((await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: 11 })).status, 400);
    assert.equal((await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: -1 })).status, 400);
    assert.equal((await llamar(`/monedero/cliente/999999999/porcentaje`, "PUT", { porcentaje: 3 })).status, 404);
});

test("/monedero/saldos da el saldo y el porcentaje propio de cada cliente", async () => {
    await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: 3 });
    const j = await (await llamar("/monedero/saldos")).json();
    assert.equal(j.activo, true);
    assert.equal(j.porcentajeGeneral, 2);
    assert.equal(j.porcentajes[cliente.id], 3);
    assert.equal(j.saldos[cliente.id], await saldo());
    await llamar(`/monedero/cliente/${cliente.id}/porcentaje`, "PUT", { porcentaje: null });
});
