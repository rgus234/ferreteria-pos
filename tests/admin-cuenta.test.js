// Cuenta del administrador (correo + contraseña propia): codigo por correo, sesion y acceso a las rutas de admin.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const pool = require("../db");
const { config } = require("../config");
const admin = require("../admin-cuenta");

const CORREO = "admin-prueba@ejemplo.com";
const CLAVE_CONFIG = "clave-config-prueba";
const claveOriginal = config.adminKey;
let servidor; let base; let codigoEnviado = null; let enviados = 0;

before(async () => {
    config.adminKey = CLAVE_CONFIG;
    await admin.asegurarTablas(pool);
    await pool.query(`DELETE FROM public.admin_cuenta WHERE correo = $1`, [CORREO]);
    await pool.query(`DELETE FROM public.admin_sesiones WHERE correo = $1`, [CORREO]);
    const app = express();
    app.use(express.json());
    admin.instalar(app, pool, { entorno: { NEXO_ADMIN_CORREO: CORREO }, enviar: async (_c, codigo) => { codigoEnviado = codigo; enviados++; } });
    app.get("/protegida", async (req, res) => { res.json({ ok: await admin.adminAutorizado(pool, req, config.adminKey) }); });
    await new Promise(r => { servidor = app.listen(0, "127.0.0.1", r); });
    base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
    config.adminKey = claveOriginal;
    await pool.query(`DELETE FROM public.admin_cuenta WHERE correo = $1`, [CORREO]);
    await pool.query(`DELETE FROM public.admin_sesiones WHERE correo = $1`, [CORREO]);
    await pool.query(`DELETE FROM public.admin_codigos WHERE correo = $1`, [CORREO]);
    await new Promise(r => servidor.close(r));
    await pool.end();
});

const post = (ruta, cuerpo, cabeceras = {}) => fetch(base + ruta, { method: "POST", headers: { "content-type": "application/json", ...cabeceras }, body: JSON.stringify(cuerpo) }).then(async r => ({ estado: r.status, cuerpo: await r.json() }));
const protegida = clave => fetch(base + "/protegida", { headers: clave ? { "x-admin-key": clave } : {} }).then(r => r.json()).then(j => j.ok);

test("un correo que no es el del administrador no recibe codigo y la respuesta no delata nada", async () => {
    const antes = enviados;
    const r = await post("/admin/auth/codigo", { correo: "otro@ejemplo.com" });
    assert.equal(r.estado, 200);
    assert.equal(enviados, antes);
    assert.equal((await post("/admin/auth/entrar", { correo: "otro@ejemplo.com", clave: "lo-que-sea-largo" })).estado, 401);
    assert.equal((await post("/admin/auth/crear", { correo: "otro@ejemplo.com", codigo: "000000", clave: "contraseña-larga-1" })).estado, 400);
});

test("sin contraseña creada no se puede entrar", async () => {
    assert.equal((await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-larga-1" })).estado, 401);
});

test("primera vez: codigo al correo, contraseña nueva y sesion que abre las rutas de admin", async () => {
    assert.equal((await post("/admin/auth/codigo", { correo: CORREO })).estado, 200);
    assert.match(codigoEnviado, /^\d{6}$/);

    assert.equal((await post("/admin/auth/crear", { correo: CORREO, codigo: "999999".replace(codigoEnviado, "111111"), clave: "contraseña-larga-1" })).estado, 400, "codigo malo");
    assert.equal((await post("/admin/auth/crear", { correo: CORREO, codigo: codigoEnviado, clave: "corta" })).estado, 400, "contraseña corta");

    const r = await post("/admin/auth/crear", { correo: CORREO, codigo: codigoEnviado, clave: "contraseña-larga-1" });
    assert.equal(r.estado, 200);
    assert.match(r.cuerpo.sesion, /^ses_/);
    assert.equal(await protegida(r.cuerpo.sesion), true, "la sesion abre las rutas de admin");
    assert.equal((await post("/admin/auth/crear", { correo: CORREO, codigo: codigoEnviado, clave: "contraseña-larga-2" })).estado, 400, "el codigo solo sirve una vez");

    const fila = (await pool.query(`SELECT clave_hash FROM public.admin_cuenta WHERE correo = $1`, [CORREO])).rows[0];
    assert.equal(fila.clave_hash.includes("contraseña"), false, "la contraseña no se guarda en claro");
});

test("entrar con correo y contraseña; la contraseña mala no entra; salir cierra la sesion", async () => {
    assert.equal((await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-equivocada" })).estado, 401);
    const r = await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-larga-1" });
    assert.equal(r.estado, 200);
    assert.equal(await protegida(r.cuerpo.sesion), true);
    await post("/admin/auth/salir", {}, { "x-admin-key": r.cuerpo.sesion });
    assert.equal(await protegida(r.cuerpo.sesion), false);
});

test("la clave de siempre sigue sirviendo y lo inventado no", async () => {
    assert.equal(await protegida(CLAVE_CONFIG), true);
    assert.equal(await protegida("clave-mala"), false);
    assert.equal(await protegida("ses_" + "a".repeat(64)), false, "una sesion inventada no sirve");
    assert.equal(await protegida(""), false);
});

test("olvidé mi contraseña: con otro codigo se cambia y las sesiones viejas se cierran", async () => {
    const vieja = (await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-larga-1" })).cuerpo.sesion;
    await pool.query(`DELETE FROM public.admin_codigos WHERE correo = $1`, [CORREO]);
    await post("/admin/auth/codigo", { correo: CORREO });
    const nueva = await post("/admin/auth/crear", { correo: CORREO, codigo: codigoEnviado, clave: "contraseña-nueva-99" });
    assert.equal(nueva.estado, 200);
    assert.equal(await protegida(vieja), false);
    assert.equal((await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-larga-1" })).estado, 401);
    assert.equal((await post("/admin/auth/entrar", { correo: CORREO, clave: "contraseña-nueva-99" })).estado, 200);
});

test("el manifiesto instala el panel como app propia: nombre, pantalla completa, iconos y atajos", async () => {
    const m = await fetch(base + "/admin/manifest.json").then(r => r.json());
    assert.equal(m.name, "Nexo Admin");
    assert.equal(m.display, "standalone");
    assert.equal(m.scope, "/admin/");
    assert.equal(m.start_url, "/admin/");
    assert.deepEqual(m.icons.map(i => i.sizes).sort(), ["192x192", "512x512"]);
    assert.deepEqual(m.shortcuts.map(a => a.url), ["/admin/#clientes", "/admin/#recargas", "/admin/#pendientes"]);
});
