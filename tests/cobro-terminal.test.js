// Terminal simulada: solo existe con la variable de prueba; la misma venta no se cobra dos veces.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { registrarRutas } = require("../cobro-terminal-server");

let servidor, base;
before(async () => {
    const app = express();
    app.use(express.json());
    registrarRutas(app, { requerirAccesoNegocio: (req, res, next) => next(), negocioIdDeRequest: req => Number(req.headers["x-negocio"] || 1) });
    await new Promise(listo => { servidor = app.listen(0, listo); });
    base = `http://127.0.0.1:${servidor.address().port}/cobro-terminal`;
});
after(() => servidor.close());

const pedir = async (ruta, cuerpo, negocio = 1) => {
    const r = await fetch(base + ruta, { method: cuerpo ? "POST" : "GET", headers: { "Content-Type": "application/json", "x-negocio": String(negocio) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, datos: await r.json() };
};
const orden = (referencia, monto = 540) => pedir("/ordenes", { monto, referencia });

test("sin la variable de prueba no hay terminal", async () => {
    delete process.env.COBRO_TERMINAL_SIMULADO;
    assert.equal((await pedir("/estado")).datos.activo, false);
    assert.equal((await orden("a")).status, 404);
});

test("aprobado, rechazado, cancelado y sin cobros dobles", async () => {
    process.env.COBRO_TERMINAL_SIMULADO = "1";
    const primera = (await orden("venta-1")).datos;
    assert.equal(primera.estado, "esperando");
    assert.equal((await orden("venta-1")).datos.id, primera.id);

    assert.equal((await pedir(`/ordenes/${primera.id}`, null, 2)).status, 404, "otro negocio no la ve");
    assert.equal((await pedir(`/ordenes/${primera.id}/simular`, { resultado: "aprobado" })).datos.estado, "aprobado");
    assert.equal((await pedir(`/ordenes/${primera.id}/cancelar`, {})).datos.estado, "aprobado", "cancelar no deshace un pago");
    assert.equal((await orden("venta-1")).datos.estado, "aprobado", "reintentar la venta no vuelve a cobrar");

    const segunda = (await orden("venta-2")).datos;
    await pedir(`/ordenes/${segunda.id}/simular`, { resultado: "rechazado" });
    const tercera = (await orden("venta-2")).datos;
    assert.notEqual(tercera.id, segunda.id, "tras un rechazo se puede intentar de nuevo");
    assert.equal((await pedir(`/ordenes/${tercera.id}/cancelar`, {})).datos.estado, "cancelado");
    assert.equal((await orden("x", 0)).status, 400);
});
