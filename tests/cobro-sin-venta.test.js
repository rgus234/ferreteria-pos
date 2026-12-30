const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const { registrarRutas } = require("../cobro-sin-venta-server");
const beta = require("../funciones-beta-server");

function armar({ activa = true, pinBueno = true } = {}) {
    const rutas = {}, sql = [];
    const app = { post: (r, ...f) => { rutas["POST " + r] = f.at(-1); }, get: (r, ...f) => { rutas["GET " + r] = f.at(-1); } };
    const pool = { query: async (texto, datos) => { sql.push({ texto, datos }); return { rows: /funciones_beta/.test(texto) ? [{ funciones_beta: { cobro_sin_venta: activa } }] : [] }; } };
    registrarRutas(app, { requerirAccesoNegocio: null, negocioIdDeRequest: async () => 7, pool, validarPinAdministrador: async () => pinBueno });
    const pedir = async (ruta, body) => {
        const res = { codigo: 200, status(c) { this.codigo = c; return this; }, json(d) { this.datos = d; } };
        await rutas[ruta]({ body, headers: {}, query: {} }, res);
        return res;
    };
    return { pedir, sql };
}
const cobro = { monto: 2000, motivo: "Devolver efectivo", referencia: "sinventa-1", pin: "x" };

test("sin la funcion encendida no existe", async () => {
    const { pedir } = armar({ activa: false });
    assert.equal((await pedir("POST /cobro-sin-venta", cobro)).codigo, 404);
});

test("sin NIP de administrador no se anota", async () => {
    const { pedir, sql } = armar({ pinBueno: false });
    assert.equal((await pedir("POST /cobro-sin-venta", cobro)).codigo, 403);
    assert.ok(!sql.some(q => /INSERT/.test(q.texto)));
});

test("se anota aparte: nunca toca ventas, inventario ni caja", async () => {
    const { pedir, sql } = armar();
    assert.equal((await pedir("POST /cobro-sin-venta", cobro)).codigo, 200);
    const escrituras = sql.filter(q => /^\s*(INSERT|UPDATE|DELETE)/.test(q.texto)).map(q => q.texto);
    assert.equal(escrituras.length, 1);
    assert.match(escrituras[0], /INSERT INTO public\.cobros_sin_venta/);
});

test("nace apagada, tambien en las ferreterias con todo encendido", () => {
    assert.ok(beta.FUNCIONES.cobro_sin_venta);
    assert.match(fs.readFileSync(require.resolve("../funciones-beta-server"), "utf8"), /SOLO_EXPLICITAS = \[[^\]]*"cobro_sin_venta"/);
});
