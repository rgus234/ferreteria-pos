// Cuenta de Taecel propia de cada negocio (recargas-cuentas.js): el administrador la da de alta con RegistroCuenta, las claves quedan cifradas en el servidor
// y el negocio vende con su propio saldo. Taecel es el simulado: no se crea ninguna cuenta real ni se mueve dinero.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const pool = require("../db");
const { config } = require("../config");
const { crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const simulado = require("./helpers/taecel-simulado");
const { esperarResultado } = require("../taecel-cliente");
const instalarRecargas = require("../recargas-server");
const cuentas = require("../recargas-cuentas");
const cupo = require("../recargas-cupo");

const CLAVE = "clave-admin-de-prueba";
const ENTORNO_CIFRADO = "clave-de-cifrado-de-prueba";
const claveOriginal = config.adminKey;
let taecel;
let a;
let b;
let sinCuenta;
let servidor;
let base;

before(async () => {
    config.adminKey = CLAVE;
    taecel = await simulado.iniciar();
    a = await crearNegocioPrueba("cuenta-a");
    b = await crearNegocioPrueba("cuenta-b");
    sinCuenta = await crearNegocioPrueba("cuenta-c");
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"recargas": true}'::jsonb WHERE id = ANY($1)`, [[sinCuenta.negocioId]]);

    const app = express();
    app.use(express.json());
    const acceso = (req, res, next) => { req.negocioDispositivo = { negocio_id: Number(req.headers["x-negocio"]) }; next(); };
    const rapido = (cliente, transID, opciones) => {
        let reloj = 0;
        return esperarResultado(cliente, transID, { ...opciones, dormir: async ms => { reloj += ms; }, ahora: () => reloj, desde: 0 });
    };

    // Ni a ni b estan en TAECEL_NEGOCIOS: lo unico que les da acceso es su cuenta propia.
    instalarRecargas(app, pool, acceso, {
        entorno: { TAECEL_URL: taecel.url, TAECEL_KEY: taecel.key, TAECEL_NIP: taecel.nip, TAECEL_NEGOCIOS: "999999999", TAECEL_MODO: "pruebas", TAECEL_REGISTRO_URL: taecel.url, TAECEL_CIFRADO: ENTORNO_CIFRADO },
        esperarResultado: rapido
    });

    await new Promise(resolver => { servidor = app.listen(0, "127.0.0.1", resolver); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
    config.adminKey = claveOriginal;
    const ids = [a.negocioId, b.negocioId, sinCuenta.negocioId];
    await pool.query(`DELETE FROM public.recargas_cuentas WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    await pool.query(`DELETE FROM public.recargas_cupo WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    await pool.query(`DELETE FROM public.recargas_transacciones WHERE negocio_id = ANY($1)`, [ids]).catch(() => {});
    for (const id of ids) await borrarNegocioPrueba(id);
    await new Promise(r => servidor.close(r));
    await taecel.cerrar();
    await pool.end();
});

const api = (ruta, { negocioId = a.negocioId, metodo = "GET", cuerpo, admin } = {}) =>
    fetch(`${base}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", "x-negocio": String(negocioId), ...(admin ? { "x-admin-key": admin } : {}) }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) })
        .then(async r => ({ estado: r.status, texto: await r.clone().text(), cuerpo: await r.json() }));

const datos = (negocio, extra = {}) => ({ negocioId: negocio.negocioId, nombre: "Maria", apellidos: "Lopez Garcia", correo: `dueno-${negocio.negocioId}@ejemplo.com`, telefono: "5512345678", ...extra });
const activar = (cuerpo, admin = CLAVE) => api("/admin/api/recargas-cuentas/activar", { metodo: "POST", cuerpo, admin });
let numeroToken = 0;
const recargar = (datosRecarga, negocioId = a.negocioId) => api("/recargas/recargar", { negocioId, metodo: "POST", cuerpo: { token: `tok-cuenta-${Date.now()}-${++numeroToken}`, operadora: "telcel", monto: 50, numero: "5555555505", ...datosRecarga } });
const llamadasCon = (metodo, prefijoKey) => taecel.llamadas.filter(l => l.metodo === metodo && String(l.parametros.key).startsWith(prefijoKey));

test("sin cuenta propia y fuera de TAECEL_NEGOCIOS: sigue en demostracion", async () => {
    assert.equal((await api("/recargas/modo", { negocioId: a.negocioId })).cuerpo.modo, "demostracion");
});

test("administracion: sin clave no se crea nada y los datos malos se rechazan antes de hablar con Taecel", async () => {
    const antes = taecel.llamadas.length;

    assert.equal((await activar(datos(a), "")).estado, 401);
    assert.equal((await activar(datos(a), "otra")).estado, 401);
    assert.equal((await activar(datos(a, { nombre: "Ana" }))).estado, 400, "nombre de menos de 5 letras");
    assert.equal((await activar(datos(a, { apellidos: "Paz" }))).estado, 400);
    assert.equal((await activar(datos(a, { correo: "no-es-correo" }))).estado, 400);
    assert.equal((await activar(datos(a, { telefono: "123" }))).estado, 400);
    assert.equal((await activar(datos(a, { negocioId: 99999999 }))).estado, 404);
    assert.equal((await api("/admin/api/recargas-cuentas")).estado, 401);
    assert.equal(taecel.llamadas.length, antes, "Taecel no recibio nada");
});

test("activar: crea la cuenta, guarda las claves cifradas y no las muestra jamas", async () => {
    const r = await activar(datos(a));

    assert.equal(r.estado, 200, r.texto);
    assert.equal(r.cuerpo.ok, true);
    assert.match(r.cuerpo.referenciaPagos, /^88/);
    assert.equal(r.texto.includes("KEY-CUENTA"), false, "las claves no salen en la respuesta");
    assert.equal(r.texto.includes("NIP-CUENTA"), false);

    const fila = (await pool.query(`SELECT key_cifrada, nip_cifrado FROM public.recargas_cuentas WHERE negocio_id = $1`, [a.negocioId])).rows[0];
    assert.ok(fila.key_cifrada && !fila.key_cifrada.includes("KEY-CUENTA"), "en la base estan cifradas");

    const propia = await cuentas.obtener(pool, a.negocioId, { TAECEL_CIFRADO: ENTORNO_CIFRADO });
    assert.match(propia.key, /^KEY-CUENTA-/, "con la clave del servidor se abren");
    assert.equal(await cuentas.obtener(pool, a.negocioId, { TAECEL_CIFRADO: "otra-clave" }), null, "con otra clave no se abren");

    const lista = await api("/admin/api/recargas-cuentas", { admin: CLAVE });
    assert.equal(lista.cuerpo.cuentas.find(c => c.negocioId === a.negocioId).cuentaId, String(r.cuerpo.cuentaId));
    assert.equal(lista.texto.includes("KEY-CUENTA"), false, "la lista de administracion tampoco trae claves");

    const llamada = taecel.llamadas.filter(l => l.metodo === "RegistroCuenta").pop();
    assert.equal(llamada.parametros.key, taecel.key, "el alta se hace con las claves del distribuidor");
    assert.equal(llamada.parametros.forzarActivacion, "1");
});

test("activar dos veces o con un correo repetido no crea otra cuenta", async () => {
    const otra = await activar(datos(a));
    assert.equal(otra.estado, 409);

    const repetido = await activar(datos(b, { correo: `dueno-${a.negocioId}@ejemplo.com` }));
    assert.equal(repetido.estado, 502, "Taecel la rechaza");
    assert.equal(await cuentas.existe(pool, b.negocioId), false, "y no queda nada guardado");
});

test("el negocio con cuenta propia entra a recargas reales y ve SU saldo, no el del distribuidor", async () => {
    assert.equal((await api("/recargas/modo")).cuerpo.modo, "pruebas");

    const saldo = (await api("/recargas/saldo")).cuerpo;
    assert.equal(saldo.ok, true);
    assert.equal(saldo.saldoRecargas, 0, "su cuenta recien creada, no los $5,000 del distribuidor");
    assert.equal(saldo.cuentaPropia, true);
    assert.ok(llamadasCon("getBalance", "KEY-CUENTA-").length >= 1, "se consulto con SUS claves");
});

test("sus recargas salen con sus claves y no usan el saldo prepagado del distribuidor", async () => {
    await cupo.abonar(pool, { negocioId: a.negocioId, monto: 1, descuentoPct: 5 });
    const antesDistribuidor = taecel.llamadas.filter(l => l.metodo === "requestTXN" && l.parametros.key === taecel.key).length;

    const r = (await recargar({})).cuerpo;
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(llamadasCon("requestTXN", "KEY-CUENTA-").length, 1, "la recarga se mando con las claves de su cuenta");
    assert.equal(taecel.llamadas.filter(l => l.metodo === "requestTXN" && l.parametros.key === taecel.key).length, antesDistribuidor, "nada salio con las claves del distribuidor");
    assert.equal((await cupo.obtener(pool, a.negocioId)).saldo, 1, "el saldo prepagado no se toco: su saldo vive en Taecel");
});

test("si las claves guardadas no se pueden abrir, el negocio NO cae a las claves del distribuidor", async () => {
    await pool.query(`UPDATE public.recargas_cuentas SET key_cifrada = 'basura' WHERE negocio_id = $1`, [a.negocioId]);
    const antes = taecel.llamadas.filter(l => l.parametros.key === taecel.key && l.metodo !== "RegistroCuenta").length;

    const r = await api("/recargas/saldo");
    assert.equal(r.estado, 500);
    assert.equal(taecel.llamadas.filter(l => l.parametros.key === taecel.key && l.metodo !== "RegistroCuenta").length, antes, "no se uso el saldo del distribuidor");
});

// ---- El dueño lo hace solo desde su punto de venta ----
test("dueño: ve que puede activar, crea su cuenta sin pasar por el administrador y recibe como depositar", async () => {
    await pool.query(`INSERT INTO public.licencias (negocio_id, plan) VALUES ($1, 'basico') ON CONFLICT (negocio_id) DO NOTHING`, [sinCuenta.negocioId]);
    const yo = { negocioId: sinCuenta.negocioId };

    const modo = (await api("/recargas/modo", yo)).cuerpo;
    assert.equal(modo.modo, "demostracion");
    assert.equal(modo.puedeActivar, true);
    assert.equal(modo.cuentaPropia, false);

    const previo = (await api("/recargas/activar-datos", yo)).cuerpo;
    assert.equal(previo.ok, true);
    assert.equal(previo.puedeActivar, true);

    const malo = await api("/recargas/activar", { ...yo, metodo: "POST", cuerpo: { nombre: "Ana", apellidos: "Lopez Garcia", correo: "dueno-c@ejemplo.com", telefono: "5512345678" } });
    assert.equal(malo.estado, 400);
    assert.equal(await cuentas.existe(pool, sinCuenta.negocioId), false);

    const r = await api("/recargas/activar", { ...yo, metodo: "POST", cuerpo: { nombre: "Maria", apellidos: "Lopez Garcia", correo: "dueno-c@ejemplo.com", telefono: "5512345678" } });
    assert.equal(r.estado, 200, r.texto);
    assert.match(r.cuerpo.referenciaPagos, /^88/);
    assert.equal(r.cuerpo.deposito.banco, "Banorte");
    assert.match(r.cuerpo.deposito.clabe, /^\d{18}$/);
    assert.equal(r.texto.includes("KEY-CUENTA"), false, "las claves nunca llegan a su pantalla");

    assert.equal((await api("/recargas/modo", yo)).cuerpo.modo, "pruebas", "ya vende de verdad");
    assert.equal((await api("/recargas/modo", yo)).cuerpo.puedeActivar, false);
    assert.equal((await api("/recargas/activar", { ...yo, metodo: "POST", cuerpo: { nombre: "Maria", apellidos: "Lopez Garcia", correo: "otro@ejemplo.com", telefono: "5512345678" } })).estado, 409, "no puede crear una segunda");

    const cuenta = (await api("/recargas/mi-cuenta", yo)).cuerpo;
    assert.equal(cuenta.referenciaPagos, r.cuerpo.referenciaPagos);
    assert.equal((await api("/recargas/saldo", yo)).cuerpo.cuentaPropia, true);
});

test("dueño: sin licencia viva no puede activar, y un negocio sin cuenta no ve la referencia de otro", async () => {
    await pool.query(`INSERT INTO public.licencias (negocio_id, plan) VALUES ($1, 'basico') ON CONFLICT (negocio_id) DO NOTHING`, [b.negocioId]);
    await pool.query(`UPDATE public.licencias SET estado = 'vencida' WHERE negocio_id = $1`, [b.negocioId]);

    assert.equal((await api("/recargas/modo", { negocioId: b.negocioId })).cuerpo.puedeActivar, false);
    assert.equal((await api("/recargas/activar", { negocioId: b.negocioId, metodo: "POST", cuerpo: { nombre: "Maria", apellidos: "Lopez Garcia", correo: "dueno-b@ejemplo.com", telefono: "5512345678" } })).estado, 409);
    assert.equal((await api("/recargas/mi-cuenta", { negocioId: b.negocioId })).estado, 404);
    assert.equal(await cuentas.existe(pool, b.negocioId), false);
});

test("administracion: a un negocio con cuenta propia no se le anota saldo prepagado, solo se deja restar", async () => {
    const abonar = cuerpo => api("/admin/api/recargas-cupo/abonar", { metodo: "POST", cuerpo: { negocioId: a.negocioId, ...cuerpo }, admin: CLAVE });
    const antes = Number((await cupo.obtener(pool, a.negocioId))?.saldo || 0);

    const r = await abonar({ monto: 500 });
    assert.equal(r.estado, 409);
    assert.match(r.cuerpo.error, /Mi Red/);
    assert.equal((await abonar({ descuentoPct: 5 })).estado, 409);
    assert.equal(Number((await cupo.obtener(pool, a.negocioId))?.saldo || 0), antes, "no quedo nada anotado");
});
