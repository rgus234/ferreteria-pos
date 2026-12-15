// Traspasos de saldo de Taecel (recargas-traspasos.js). Taecel es un FALSO: no se mueve dinero real.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const pool = require("../db");
const { config } = require("../config");
const { crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const cuentas = require("../recargas-cuentas");
const instalar = require("../recargas-traspasos");

const CLAVE = "clave-admin-de-prueba";
const CIFRADO = "clave-de-cifrado-de-prueba";
const claveOriginal = config.adminKey;
const ENTORNO = { TAECEL_URL: "http://falso", TAECEL_KEY: "key-distribuidora", TAECEL_NIP: "nip-distribuidora", TAECEL_MODO: "produccion", TAECEL_CIFRADO: CIFRADO, TAECEL_CUENTA_ID: "111" };

let negocio;
let servidor;
let base;
const llamadas = []; // traspasoPago recibidos por el falso
const saldos = { "key-distribuidora": 5000, "key-negocio": 300 };
let modoRespuesta = "ok"; // ok | rechazo | red

const clienteFalso = ({ key }) => ({
    getBalance: async () => ({ ok: true, data: [{ Bolsa: "Tiempo Aire", Saldo: `$${saldos[key].toFixed(2)}` }, { Bolsa: "Pago de Servicios", Saldo: "$0.00" }] }),
    traspasoPago: async datos => {
        llamadas.push({ key, ...datos });
        if (modoRespuesta === "red") return { ok: false, error: 8888, mensaje: "No se pudo conectar con Taecel.", data: null, red: true };
        if (modoRespuesta === "rechazo") return { ok: false, error: 8888, mensaje: "Saldo insuficiente", data: {} };
        return { ok: true, error: 0, data: { ID: "409", monto: String(datos.monto), statusText: "Aplicado", saldo_origen: "4000.0000", saldo_destino: "1300.0000" } };
    }
});

const pedir = (ruta, metodo = "GET", cuerpo, admin = true) =>
    fetch(`${base}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", ...(admin ? { "x-admin-key": CLAVE } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
let contador = 0;
const intento = extra => ({ token: `tokendeprueba${Date.now()}${contador++}`.padEnd(20, "x"), direccion: "enviar", negocioId: negocio.negocioId, bolsa: 1, monto: 1000, ...extra });

before(async () => {
    config.adminKey = CLAVE;
    negocio = await crearNegocioPrueba("traspasos");
    await cuentas.guardar(pool, { negocioId: negocio.negocioId, cuentaId: "222", usuarioId: "9", referenciaPagos: "R", reportarCompraUrl: "", titular: "Prueba", correo: "a@b.co", key: "key-negocio", nip: "nip-negocio" }, ENTORNO);

    const app = express();
    app.use(express.json());
    instalar(app, pool, { entorno: ENTORNO, crearCliente: clienteFalso });
    await new Promise(r => { servidor = app.listen(0, "127.0.0.1", r); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
    config.adminKey = claveOriginal;
    await pool.query(`DELETE FROM public.recargas_traspasos WHERE negocio_id = $1`, [negocio.negocioId]).catch(() => {});
    await pool.query(`DELETE FROM public.recargas_cuentas WHERE negocio_id = $1`, [negocio.negocioId]).catch(() => {});
    await borrarNegocioPrueba(negocio.negocioId);
    await new Promise(r => servidor.close(r));
    await pool.end();
});

test("sin clave de administrador no se puede ni ver ni traspasar", async () => {
    assert.equal((await pedir("/admin/api/traspasos", "GET", undefined, false)).status, 401);
    assert.equal((await pedir("/admin/api/traspasos", "POST", intento(), false)).status, 401);
    assert.equal(llamadas.length, 0);
});

test("enviar: sale de la cuenta de la distribuidora hacia la cuenta del negocio y queda asentado", async () => {
    const r = await pedir("/admin/api/traspasos", "POST", intento({ monto: 1000, nota: "Para vender" }));
    const d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.ok, true);
    assert.equal(d.traspaso.estado, "aplicado");
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].key, "key-distribuidora");
    assert.equal(llamadas[0].clienteID, "222", "el destino sale de la tabla, no de lo que escribe el administrador");
    assert.equal(llamadas[0].tipoBolsa, 1);
    assert.equal(llamadas[0].monto, "1000.00");
    assert.match(llamadas[0].folio, /^NX\d+$/);
    const fila = (await pool.query(`SELECT estado, taecel_id FROM public.recargas_traspasos WHERE negocio_id = $1`, [negocio.negocioId])).rows[0];
    assert.equal(fila.estado, "aplicado");
    assert.equal(fila.taecel_id, "409");
});

test("recuperar: sale de la cuenta del negocio (con sus claves) hacia la distribuidora", async () => {
    llamadas.length = 0;
    const r = await pedir("/admin/api/traspasos", "POST", intento({ direccion: "recuperar", monto: 250 }));
    assert.equal(r.status, 200);
    assert.equal(llamadas[0].key, "key-negocio");
    assert.equal(llamadas[0].clienteID, "111");
});

test("el mismo intento repetido no vuelve a mandar dinero", async () => {
    llamadas.length = 0;
    const cuerpo = intento({ monto: 10 });
    await pedir("/admin/api/traspasos", "POST", cuerpo);
    const otra = await pedir("/admin/api/traspasos", "POST", cuerpo);
    assert.equal((await otra.json()).repetido, true);
    assert.equal(llamadas.length, 1);
});

test("rechaza lo que no cuadra y no manda nada", async () => {
    llamadas.length = 0;
    const malos = [
        intento({ monto: 0 }), intento({ monto: -5 }), intento({ monto: 10001 }), intento({ bolsa: 7 }), intento({ direccion: "otra" }), intento({ token: "corto" }),
        intento({ negocioId: 999999999 }),          // sin cuenta propia
        intento({ direccion: "recuperar", monto: 301 }), intento({ monto: 5001 }) // mas de lo que hay en la cuenta de origen
    ];
    for (const m of malos) {
        const r = await pedir("/admin/api/traspasos", "POST", m);
        assert.ok(r.status >= 400, `debio rechazar ${JSON.stringify(m)}`);
    }
    assert.equal(llamadas.length, 0);
});

test("si Taecel no contesta queda incierto y no se reintenta solo", async () => {
    llamadas.length = 0;
    modoRespuesta = "red";
    const cuerpo = intento({ monto: 20 });
    const r = await pedir("/admin/api/traspasos", "POST", cuerpo);
    const d = await r.json();
    assert.equal(d.ok, false);
    assert.match(d.error, /NO lo repitas/);
    assert.equal(llamadas.length, 1);
    const otra = await (await pedir("/admin/api/traspasos", "POST", cuerpo)).json();
    assert.equal(otra.repetido, true);
    assert.equal(llamadas.length, 1, "no vuelve a mandarlo");
    assert.equal((await pool.query(`SELECT estado FROM public.recargas_traspasos WHERE token = $1`, [cuerpo.token])).rows[0].estado, "incierto");
    modoRespuesta = "ok";
});

test("si Taecel lo rechaza queda como fallido y se puede intentar con otro token", async () => {
    modoRespuesta = "rechazo";
    const r = await pedir("/admin/api/traspasos", "POST", intento({ monto: 30 }));
    assert.equal(r.status, 502);
    assert.equal((await r.json()).ok, false);
    modoRespuesta = "ok";
});

test("en modo de pruebas no mueve nada", async () => {
    const app = express();
    app.use(express.json());
    instalar(app, pool, { entorno: { ...ENTORNO, TAECEL_MODO: "pruebas" }, crearCliente: clienteFalso });
    const s = await new Promise(r => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    llamadas.length = 0;
    const r = await fetch(`http://127.0.0.1:${s.address().port}/admin/api/traspasos`, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": CLAVE }, body: JSON.stringify(intento()) });
    assert.equal(r.status, 409);
    assert.equal(llamadas.length, 0);
    await new Promise(r2 => s.close(r2));
});

test("los saldos y el listado nunca incluyen claves", async () => {
    const saldosRespuesta = await (await pedir("/admin/api/traspasos/saldos")).json();
    assert.equal(saldosRespuesta.distribuidora.recargas, 5000);
    assert.equal(saldosRespuesta.cuentas[0].recargas, 300);
    const listado = JSON.stringify(await (await pedir("/admin/api/traspasos")).json());
    assert.ok(!/key-|nip-/.test(listado + JSON.stringify(saldosRespuesta)));
});
