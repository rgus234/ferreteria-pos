// Cobro con terminal: simulada, y la conexion con Mercado Pago contra un Mercado Pago de mentira.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { registrarRutas } = require("../cobro-terminal-server");

const filas = new Map();
const pool = {
    async query(sql, p = []) {
        sql = sql.trim();
        if (/^CREATE TABLE/.test(sql)) return { rows: [] };
        if (/^SELECT/.test(sql)) return { rows: filas.has(p[0]) ? [filas.get(p[0])] : [] };
        if (/^INSERT INTO/.test(sql)) { filas.set(p[0], { ...filas.get(p[0]), estado_oauth: p[1] }); return { rows: [] }; }
        if (/SET estado_expira_at = NULL/.test(sql)) {
            const hallada = [...filas].find(([, f]) => f.estado_oauth === p[0]);
            return { rows: hallada ? [{ negocio_id: hallada[0] }] : [] };
        }
        if (/SET access_token/.test(sql)) Object.assign(filas.get(p[0]), { access_token: p[1], refresh_token: p[2], estado_oauth: null });
        if (/SET terminal_id/.test(sql)) filas.get(p[0]).terminal_id = p[1];
        if (/^DELETE/.test(sql)) filas.delete(p[0]);
        return { rows: [] };
    }
};

const ordenesMp = new Map();
const pedidasMp = [];
let servidor, mercado, base;

before(async () => {
    const falso = express();
    falso.use(express.json());
    falso.use((req, res, next) => { pedidasMp.push({ metodo: req.method, ruta: req.path, auth: req.headers.authorization, cuerpo: req.body }); next(); });
    falso.post("/oauth/token", (req, res) => res.json({ access_token: "token-del-negocio", refresh_token: "r", user_id: 7, expires_in: 15552000 }));
    falso.get("/terminals/v1/list", (req, res) => res.json({ data: { terminals: [{ id: "NEWLAND_N950__X1", operating_mode: "STANDALONE" }] } }));
    falso.patch("/terminals/v1/setup", (req, res) => res.json(req.body));
    falso.post("/v1/orders", (req, res) => { const id = `ORD${ordenesMp.size + 1}`; ordenesMp.set(id, "created"); res.json({ id, status: "created" }); });
    falso.get("/v1/orders/:id", (req, res) => res.json({ id: req.params.id, status: ordenesMp.get(req.params.id) }));
    falso.post("/v1/orders/:id/cancel", (req, res) => { ordenesMp.set(req.params.id, "canceled"); res.json({}); });
    await new Promise(listo => { mercado = falso.listen(0, listo); });
    process.env.MP_API = `http://127.0.0.1:${mercado.address().port}`;

    const app = express();
    app.use(express.json());
    registrarRutas(app, {
        requerirAccesoNegocio: (req, res, next) => next(),
        negocioIdDeRequest: req => Number(req.headers["x-negocio"] || 1),
        pool,
        validarPinAdministrador: async (p, n, pin) => pin === "4321"
    });
    await new Promise(listo => { servidor = app.listen(0, listo); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => { servidor?.close(); mercado?.close(); });

const limpiar = () => { for (const v of ["COBRO_TERMINAL_SIMULADO", "MP_PRUEBA", "MP_CLIENT_ID", "MP_CLIENT_SECRET", "MP_NEGOCIOS"]) delete process.env[v]; };
const pedir = async (ruta, cuerpo, negocio = 1) => {
    const r = await fetch(base + ruta, { method: cuerpo ? "POST" : "GET", headers: { "Content-Type": "application/json", "x-negocio": String(negocio) }, body: cuerpo && JSON.stringify(cuerpo) });
    const texto = await r.text();
    return { status: r.status, datos: texto.startsWith("{") ? JSON.parse(texto) : texto };
};
const orden = (referencia, monto = 540, negocio = 1) => pedir("/cobro-terminal/ordenes", { monto, referencia }, negocio);

test("sin variables no hay terminal ni conexion", async () => {
    limpiar();
    assert.equal((await pedir("/cobro-terminal/estado")).datos.activo, false);
    assert.equal((await orden("a")).status, 404);
    assert.equal((await pedir("/mercadopago/estado")).datos.disponible, false);
});

test("simulada: aprobado, rechazado, cancelado y sin cobros dobles", async () => {
    limpiar();
    process.env.COBRO_TERMINAL_SIMULADO = "1";
    const primera = (await orden("venta-1")).datos;
    assert.equal((await orden("venta-1")).datos.id, primera.id);
    const ruta = `/cobro-terminal/ordenes/${primera.id}`;
    assert.equal((await pedir(ruta, null, 2)).status, 404, "otro negocio no la ve");
    assert.equal((await pedir(`${ruta}/simular`, { resultado: "aprobado" })).datos.estado, "aprobado");
    assert.equal((await pedir(`${ruta}/cancelar`, {})).datos.estado, "aprobado", "cancelar no deshace un pago");
    assert.equal((await orden("venta-1")).datos.estado, "aprobado", "reintentar la venta no vuelve a cobrar");

    const segunda = (await orden("venta-2")).datos;
    await pedir(`/cobro-terminal/ordenes/${segunda.id}/simular`, { resultado: "rechazado" });
    const tercera = (await orden("venta-2")).datos;
    assert.notEqual(tercera.id, segunda.id);
    assert.equal((await pedir(`/cobro-terminal/ordenes/${tercera.id}/cancelar`, {})).datos.estado, "cancelado");
    assert.equal((await orden("x", 0)).status, 400);
});

test("real: el negocio autoriza, escoge terminal y cobra con SU llave", async () => {
    limpiar();
    Object.assign(process.env, { MP_CLIENT_ID: "123", MP_CLIENT_SECRET: "secreto", MP_NEGOCIOS: "1" });
    assert.equal((await pedir("/mercadopago/estado", null, 2)).datos.disponible, false, "solo los permitidos");
    assert.equal((await pedir("/mercadopago/conectar", { pin: "0000" })).status, 403);

    assert.equal((await pedir("/mercadopago/pin", { pin: "4321" })).status, 200);

    const enlace = new URL((await pedir("/mercadopago/conectar", { pin: "4321" })).datos.url);
    assert.equal(enlace.hostname, "auth.mercadopago.com");
    assert.equal((await pedir("/mercadopago/callback?code=abc&state=otro")).status, 400);
    assert.equal((await pedir(`/mercadopago/callback?code=abc&state=${enlace.searchParams.get("state")}`)).status, 200);
    assert.doesNotMatch(filas.get(1).access_token, /token-del-negocio/, "la llave se guarda cifrada");

    assert.equal((await pedir("/cobro-terminal/estado")).datos.activo, false, "falta escoger terminal");
    assert.equal((await pedir("/mercadopago/terminal", { pin: "4321", id: "ajena" })).status, 404);
    assert.equal((await pedir("/mercadopago/terminal", { pin: "4321", id: "NEWLAND_N950__X1" })).status, 200);
    assert.deepEqual((await pedir("/cobro-terminal/estado")).datos, { ok: true, activo: true, simulado: false });

    const cobro = (await orden("venta:real/1")).datos;
    const enviada = pedidasMp.findLast(p => p.metodo === "POST" && p.ruta === "/v1/orders");
    assert.equal(enviada.auth, "Bearer token-del-negocio");
    assert.equal(enviada.cuerpo.transactions.payments[0].amount, "540.00");
    assert.match(enviada.cuerpo.external_reference, /^[A-Za-z0-9_-]{1,64}$/);
    assert.equal((await pedir(`/cobro-terminal/ordenes/${cobro.id}/simular`, { resultado: "aprobado" })).status, 400, "en real no se simula");

    ordenesMp.set("ORD1", "processed");
    assert.equal((await pedir(`/cobro-terminal/ordenes/${cobro.id}`)).datos.estado, "aprobado");
    const otro = (await orden("venta-real-2")).datos;
    assert.equal((await pedir(`/cobro-terminal/ordenes/${otro.id}/cancelar`, {})).datos.estado, "cancelado");

    assert.equal((await pedir("/mercadopago/desconectar", { pin: "4321" })).status, 200);
    assert.equal(pedidasMp.at(-1).cuerpo.terminals[0].operating_mode, "STANDALONE", "la terminal regresa a como estaba");
    assert.equal(filas.has(1), false);

    for (let i = 0; i < 6; i++) await pedir("/mercadopago/pin", { pin: "0000" });
    assert.equal((await pedir("/mercadopago/pin", { pin: "4321" })).status, 429, "se bloquea tras seis fallos");
});
