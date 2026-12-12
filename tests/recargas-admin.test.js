// Recargas desde el panel del administrador (recargas-server.js, /admin/api/mis-recargas/*): venden con el saldo de Taecel de la distribuidora,
// sin pasar por un negocio. Taecel es el simulado de tests/helpers/taecel-simulado.js: no se mueve dinero.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const pool = require("../db");
const { config } = require("../config");
const simulado = require("./helpers/taecel-simulado");
const { esperarResultado } = require("../taecel-cliente");
const instalarRecargas = require("../recargas-server");

let taecel;
let servidor;
let base;
const CLAVE = "clave-admin-de-prueba";
const claveOriginal = config.adminKey;
const marca = `adm${Date.now()}`;

before(async () => {
    config.adminKey = CLAVE;
    taecel = await simulado.iniciar();
    const app = express();
    app.use(express.json());
    const rapido = (cliente, transID, opciones) => {
        let reloj = 0;
        return esperarResultado(cliente, transID, { ...opciones, dormir: async ms => { reloj += ms; }, ahora: () => reloj, desde: 0 });
    };
    instalarRecargas(app, pool, (req, res, next) => next(), {
        entorno: { TAECEL_URL: taecel.url, TAECEL_KEY: taecel.key, TAECEL_NIP: taecel.nip, TAECEL_MODO: "pruebas" },
        esperarResultado: rapido
    });
    await new Promise(resolver => { servidor = app.listen(0, "127.0.0.1", resolver); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
    config.adminKey = claveOriginal;
    await pool.query(`DELETE FROM public.recargas_admin WHERE token LIKE $1`, [`${marca}%`]).catch(() => {});
    await new Promise(r => servidor.close(r));
    await taecel.cerrar();
    await pool.end();
});

const api = (ruta, { metodo = "GET", cuerpo, clave = CLAVE } = {}) =>
    fetch(`${base}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", ...(clave ? { "x-admin-key": clave } : {}) }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) });

test("sin clave de administrador no se ve ni se vende nada", async () => {
    for (const ruta of ["/admin/api/mis-recargas/resumen", "/admin/api/mis-recargas/productos", "/admin/api/mis-recargas/historial"]) {
        assert.equal((await api(ruta, { clave: null })).status, 401, ruta);
    }
    assert.equal((await api("/admin/api/mis-recargas/recargar", { metodo: "POST", clave: "mala", cuerpo: { token: `${marca}-x1234`, operadora: "telcel", numero: "5512345678", monto: 20 } })).status, 401);
});

test("Mi dinero: saldo de Taecel, repartido a negocios y libre", async () => {
    const r = await (await api("/admin/api/mis-recargas/resumen")).json();
    assert.equal(r.ok, true);
    assert.equal(typeof r.taecel.saldoRecargas, "number");
    assert.equal(typeof r.repartido, "number");
    assert.equal(r.libre, Math.round((r.taecel.saldoRecargas - r.repartido) * 100) / 100);
    assert.deepEqual(Object.keys(r.ganancia).sort(), ["hoy", "mes", "total"]);
});

test("el administrador recarga un numero, queda en su historial y cuenta como ganancia; el mismo token no cobra dos veces", async () => {
    const antes = (await (await api("/admin/api/mis-recargas/resumen")).json()).ganancia.total;
    assert.equal((await (await api("/admin/api/mis-recargas/productos")).json()).ok, true);

    const cuerpo = { token: `${marca}-ok0001`, operadora: "telcel", numero: "5512345678", monto: 100 };
    const r = await (await api("/admin/api/mis-recargas/recargar", { metodo: "POST", cuerpo })).json();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.recarga.estado, "exitosa");
    assert.equal(r.recarga.comision, 4);

    const otra = await (await api("/admin/api/mis-recargas/recargar", { metodo: "POST", cuerpo })).json();
    assert.equal(otra.repetida, true);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM public.recargas_admin WHERE token = $1`, [cuerpo.token])).rows[0].n, 1);

    const hist = await (await api("/admin/api/mis-recargas/historial")).json();
    assert.ok(hist.recargas.some(x => x.numero === "5512345678" && x.monto === 100));

    const despues = (await (await api("/admin/api/mis-recargas/resumen")).json()).ganancia.total;
    assert.equal(Math.round((despues - antes) * 100) / 100, 4);
});

test("datos invalidos no mandan nada a Taecel", async () => {
    const mandar = cuerpo => api("/admin/api/mis-recargas/recargar", { metodo: "POST", cuerpo });
    assert.equal((await mandar({ token: `${marca}-bad001`, operadora: "telcel", numero: "123", monto: 50 })).status, 400);
    assert.equal((await mandar({ token: `${marca}-bad002`, operadora: "telcel", numero: "5512345678", monto: 5 })).status, 400);
    assert.equal((await mandar({ token: `${marca}-bad003`, operadora: "nadie", numero: "5512345678", monto: 50 })).status, 400);
    assert.equal((await mandar({ token: "x", operadora: "telcel", numero: "5512345678", monto: 50 })).status, 400);
});

test("una recarga que Taecel tardo en confirmar se vuelve a consultar sola y entonces cuenta en la ganancia", async () => {
    const llamar = cuerpo => api("/admin/api/mis-recargas/recargar", { metodo: "POST", cuerpo }).then(r => r.json());

    // Taecel sigue "en proceso": queda pendiente y NO cuenta
    const dudosa = await llamar({ token: `${marca}-pen001`, operadora: "telcel", numero: "5555555999", monto: 20 });
    assert.equal(dudosa.pendiente, true, JSON.stringify(dudosa));
    const antes = (await (await api("/admin/api/mis-recargas/resumen")).json()).ganancia.total;
    await api("/admin/api/mis-recargas/historial");
    assert.equal((await pool.query(`SELECT estado FROM public.recargas_admin WHERE token = $1`, [`${marca}-pen001`])).rows[0].estado, "pendiente");

    // Una recarga buena que quedo pendiente (se perdio la confirmacion) se resuelve al abrir el historial
    const buena = await llamar({ token: `${marca}-pen002`, operadora: "telcel", numero: "5512345679", monto: 50 });
    assert.equal(buena.ok, true);
    await pool.query(`UPDATE public.recargas_admin SET estado = 'pendiente', comision = NULL, folio = NULL WHERE token = $1`, [`${marca}-pen002`]);
    const h = await (await api("/admin/api/mis-recargas/historial")).json();
    const fila = h.recargas.find(x => x.numero === "5512345679");
    assert.equal(fila.estado, "exitosa");
    assert.equal(fila.comision, 2);

    const despues = (await (await api("/admin/api/mis-recargas/resumen")).json()).ganancia.total;
    assert.equal(Math.round((despues - antes) * 100) / 100, 2);
});
