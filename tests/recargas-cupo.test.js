// Saldo prepagado de recargas por negocio (recargas-cupo.js): un negocio con saldo solo vende mientras le alcance, paga el monto menos su descuento,
// y recupera el saldo si la recarga falla. Taecel es el simulado de tests/helpers/taecel-simulado.js: no se mueve dinero.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const pool = require("../db");
const { config } = require("../config");
const { crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const simulado = require("./helpers/taecel-simulado");
const { esperarResultado } = require("../taecel-cliente");
const instalarRecargas = require("../recargas-server");
const cupo = require("../recargas-cupo");

let taecel;
let propio;
let libre;
let servidor;
let base;
const CLAVE = "clave-admin-de-prueba";
const claveOriginal = config.adminKey;

before(async () => {
    config.adminKey = CLAVE;
    taecel = await simulado.iniciar();
    propio = await crearNegocioPrueba("cupo-a");
    libre = await crearNegocioPrueba("cupo-b");
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"recargas": true}'::jsonb WHERE id = ANY($1)`, [[propio.negocioId, libre.negocioId]]);

    const app = express();
    app.use(express.json());
    const acceso = (req, res, next) => { req.negocioDispositivo = { negocio_id: Number(req.headers["x-negocio"]) }; next(); };
    const rapido = (cliente, transID, opciones) => {
        let reloj = 0;
        return esperarResultado(cliente, transID, { ...opciones, dormir: async ms => { reloj += ms; }, ahora: () => reloj, desde: 0 });
    };

    instalarRecargas(app, pool, acceso, {
        entorno: { TAECEL_URL: taecel.url, TAECEL_KEY: taecel.key, TAECEL_NIP: taecel.nip, TAECEL_NEGOCIOS: `${propio.negocioId},${libre.negocioId}`, TAECEL_MODO: "pruebas" },
        esperarResultado: rapido
    });

    await new Promise(resolver => { servidor = app.listen(0, "127.0.0.1", resolver); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
    config.adminKey = claveOriginal;
    const ids = [propio.negocioId, libre.negocioId];
    await pool.query(`DELETE FROM public.recargas_cupo_mov WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    await pool.query(`DELETE FROM public.recargas_cupo WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    await pool.query(`DELETE FROM public.recargas_transacciones WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    await borrarNegocioPrueba(propio.negocioId);
    await borrarNegocioPrueba(libre.negocioId);
    await new Promise(r => servidor.close(r));
    await taecel.cerrar();
    await pool.end();
});

const api = (ruta, { negocioId = propio.negocioId, metodo = "GET", cuerpo, admin } = {}) =>
    fetch(`${base}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", "x-negocio": String(negocioId), ...(admin ? { "x-admin-key": admin } : {}) }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) })
        .then(async r => ({ estado: r.status, cuerpo: await r.json() }));

let numeroToken = 0;
const recargar = (datos, negocioId = propio.negocioId) => api("/recargas/recargar", { negocioId, metodo: "POST", cuerpo: { token: `tok-cupo-${Date.now()}-${++numeroToken}`, operadora: "telcel", monto: 50, ...datos } });
const abonar = (cuerpo, admin = CLAVE) => api("/admin/api/recargas-cupo/abonar", { metodo: "POST", cuerpo, admin });
const solicitudes = () => taecel.llamadas.filter(l => l.metodo === "requestTXN").length;

test("sin cuenta de saldo el negocio vende como siempre (es de la cuenta del dueño)", async () => {
    const r = (await recargar({ numero: "5555555505" }, libre.negocioId)).cuerpo;
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal((await api("/recargas/saldo", { negocioId: libre.negocioId })).cuerpo.cupo, undefined);
});

test("administracion: sin clave no se abona, y los datos malos se rechazan", async () => {
    assert.equal((await abonar({ negocioId: propio.negocioId, monto: 100 }, "")).estado, 401);
    assert.equal((await abonar({ negocioId: propio.negocioId, monto: 100 }, "otra-clave")).estado, 401);
    assert.equal((await abonar({ negocioId: 99999999, monto: 100 })).estado, 404);
    assert.equal((await abonar({ monto: 100 })).estado, 400);
    assert.equal((await abonar({ negocioId: propio.negocioId })).estado, 400, "sin monto ni descuento");
    assert.equal((await abonar({ negocioId: propio.negocioId, monto: 100, descuentoPct: 25 })).estado, 400, "descuento maximo 20%");
    assert.equal((await abonar({ negocioId: propio.negocioId, monto: -50 })).estado, 400, "no deja el saldo en negativo");
    assert.equal((await api("/admin/api/recargas-cupo")).estado, 401);
});

test("con saldo: ve SU saldo (no el de Taecel), cada recarga descuenta el monto menos su descuento y gana la diferencia", async () => {
    const ab = (await abonar({ negocioId: propio.negocioId, monto: 100, descuentoPct: 5, nota: "Transferencia de prueba" })).cuerpo;
    assert.equal(ab.ok, true, JSON.stringify(ab));
    assert.equal(ab.saldo, 100);

    const saldo = (await api("/recargas/saldo")).cuerpo;
    assert.equal(saldo.saldoRecargas, 100, "no el saldo de la cuenta de Taecel");
    assert.equal(saldo.cupo, true);
    assert.equal(saldo.saldoServicios, 0);

    const uno = (await recargar({ numero: "5555555505", monto: 50 })).cuerpo;
    assert.equal(uno.ok, true, JSON.stringify(uno));
    assert.equal(uno.recarga.comision, 2.5, "su ganancia es el descuento, no la comision de Taecel");
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, 52.5);

    const dos = (await recargar({ numero: "5555555505", monto: 50 })).cuerpo;
    assert.equal(dos.ok, true, JSON.stringify(dos));
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, 5);
});

test("sin saldo suficiente no se manda nada a Taecel", async () => {
    const antes = solicitudes();
    const r = await recargar({ numero: "5555555505", monto: 50 });

    assert.equal(r.estado, 402);
    assert.equal(r.cuerpo.ok, false);
    assert.match(r.cuerpo.error, /saldo/i);
    assert.equal(solicitudes(), antes);
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, 5);

    const pago = await api("/recargas/pagar", { metodo: "POST", cuerpo: { token: `tok-pago-${Date.now()}`, carrierId: "999", referencia: "1234567890", monto: 100 } });
    assert.notEqual(pago.estado, 200, "tampoco paga servicios sin saldo");
});

test("si la recarga falla, el saldo se devuelve una sola vez", async () => {
    await abonar({ negocioId: propio.negocioId, monto: 45 });
    const antes = (await api("/recargas/saldo")).cuerpo.saldoRecargas;
    assert.equal(antes, 50);

    const f = (await recargar({ numero: "5555555515", monto: 50 })).cuerpo;
    assert.equal(f.ok, false);
    assert.equal(f.recarga.estado, "fallida");
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, 50, "volvio a quedar igual");

    const fila = (await pool.query(`SELECT * FROM public.recargas_transacciones WHERE id = $1`, [f.recarga.id])).rows[0];
    assert.equal(await cupo.devolver(pool, fila), false, "una segunda devolucion no suma otra vez");
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, 50);

    const movs = await cupo.movimientos(pool, propio.negocioId);
    assert.equal(movs.filter(m => m.tipo === "devolucion").length, 1);
});

test("una recarga que sigue pendiente conserva el cobro", async () => {
    const antes = (await api("/recargas/saldo")).cuerpo.saldoRecargas;
    const r = (await recargar({ numero: "5555555999", monto: 10 })).cuerpo;

    assert.equal(r.recarga.estado, "pendiente");
    assert.equal((await api("/recargas/saldo")).cuerpo.saldoRecargas, antes - 9.5);
});

test("dos recargas a la vez no gastan el mismo saldo", async () => {
    await pool.query(`UPDATE public.recargas_cupo SET saldo = 60 WHERE negocio_id = $1`, [propio.negocioId]);

    const [a, b] = await Promise.all([cupo.reservar(pool, propio.negocioId, 50), cupo.reservar(pool, propio.negocioId, 50)]);

    assert.equal([a, b].filter(Boolean).length, 1, "solo una alcanza");
    assert.equal((await cupo.obtener(pool, propio.negocioId)).saldo, 10);
});

test("la lista de administracion muestra saldo, descuento y lo abonado", async () => {
    const lista = (await api("/admin/api/recargas-cupo?negocioId=" + propio.negocioId, { admin: CLAVE })).cuerpo;
    const mio = lista.negocios.find(n => n.negocioId === propio.negocioId);

    assert.ok(mio);
    assert.equal(mio.descuentoPct, 5);
    assert.equal(mio.abonadoTotal, 145);
    assert.ok(lista.movimientos.length >= 3);
});

test("comision: el extra se abona con el saldo, se recuerda por negocio y no cuenta como algo que el negocio pago", async () => {
    const antes = (await cupo.listar(pool)).find(n => n.negocioId === propio.negocioId);
    const r = await cupo.abonar(pool, { negocioId: propio.negocioId, monto: 1000, comisionPct: 5 });
    assert.equal(r.extra, 50);
    assert.equal(r.saldo, Math.round((antes.saldo + 1050) * 100) / 100);

    const otra = await cupo.abonar(pool, { negocioId: propio.negocioId, monto: 200 });
    assert.equal(otra.extra, 10, "sin decir porcentaje usa el guardado");

    const quita = await cupo.abonar(pool, { negocioId: propio.negocioId, monto: -100 });
    assert.equal(quita.extra, 0, "al quitar saldo no se regala nada");

    const despues = (await cupo.listar(pool)).find(n => n.negocioId === propio.negocioId);
    assert.equal(despues.comisionPct, 5);
    assert.equal(despues.abonadoTotal, antes.abonadoTotal + 1200);
    await assert.rejects(cupo.abonar(pool, { negocioId: propio.negocioId, monto: 1, comisionPct: 25 }), /comisión/);
});
