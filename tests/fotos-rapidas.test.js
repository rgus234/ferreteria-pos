// Fotos del celular: muchas direcciones de una vez, en tamaño chico y guardadas aunque cambie el permiso temporal.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

const CODIGO = "7599999000017";
let negocio, headers;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("fotos-rapidas");
    headers = { Authorization: `Bearer ${await crearSesionCuentaPrueba(negocio.negocioId)}` };
    const imagen = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#c33" } }).jpeg().toBuffer();
    await pool.query(`INSERT INTO public.banco_imagenes_producto (codigo, imagen_principal, imagen_principal_tipo) VALUES ($1, $2, 'image/jpeg') ON CONFLICT (codigo) DO NOTHING`, [CODIGO, imagen]);
});

after(async () => {
    await pool.query(`DELETE FROM public.banco_imagenes_producto WHERE codigo = $1`, [CODIGO]);
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("una sola pregunta devuelve las fotos que hay, y llegan chicas", async () => {
    const { fotos } = await (await fetch(`${BASE_URL}/explorar-nexo/fotos?codigos=${CODIGO},7599999000024`, { headers })).json();
    assert.deepEqual(Object.keys(fotos), [CODIGO]);
    const chica = await sharp(Buffer.from(await (await fetch(BASE_URL + fotos[CODIGO])).arrayBuffer())).metadata();
    assert.equal(chica.width, 480);
    assert.equal((await fetch(`${BASE_URL}/explorar-nexo/fotos?codigos=${CODIGO}`)).status, 401);
});

test("el celular guarda la foto sin el permiso temporal", () => {
    const sw = fs.readFileSync(path.join(__dirname, "..", "public", "dueno-sw.js"), "utf8");
    assert.match(sw, /llave\.searchParams\.delete\("token"\)/);
});
