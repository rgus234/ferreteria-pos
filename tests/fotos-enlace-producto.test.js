// El enlace de una foto de producto tiene que abrir sin encabezados (asi la pide un <img>), y no servir para
// la foto de un empleado ni al reves.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let headers;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("foto-enlace");
    headers = { "Content-Type": "application/json", Authorization: `Bearer ${await crearSesionCuentaPrueba(negocio.negocioId)}` };
});

after(async () => {
    if (negocio) {
        await pool.query("DELETE FROM public.fotos_producto WHERE negocio_id = $1", [negocio.negocioId]);
        await borrarNegocioPrueba(negocio.negocioId);
    }
    await detenerServidorPrueba();
    await pool.end();
});

test("el enlace de la foto abre sin encabezados, dura dias y no sirve para otra cosa", async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 20, g: 90, b: 200 } } }).png().toBuffer();
    const subida = await fetch(`${BASE_URL}/fotos-producto/ENLACE1/principal`, {
        method: "POST", headers, body: JSON.stringify({ imagenBase64: `data:image/png;base64,${png.toString("base64")}` })
    });
    assert.equal(subida.status, 200);

    const { imagenUrl } = await (await fetch(`${BASE_URL}/fotos-producto-existe/ENLACE1`, { headers })).json();
    const imagen = await fetch(`${BASE_URL}${imagenUrl}`);
    assert.equal(imagen.status, 200);
    assert.equal(imagen.headers.get("content-type"), "image/jpeg");

    const url = new URL(imagenUrl, BASE_URL);
    const vence = Number(url.searchParams.get("token").split(".")[0]);
    assert.ok(vence - Date.now() > 6 * 24 * 60 * 60 * 1000, "sigue sirviendo dias despues");

    const sinVersion = `/fotos-producto/ENLACE1/principal?negocio=${url.searchParams.get("negocio")}&token=${url.searchParams.get("token")}`;
    assert.equal((await fetch(`${BASE_URL}${sinVersion}`)).headers.get("cache-control"), "public, max-age=600");

    const comoEmpleado = `/empleados/1/foto?negocio=${url.searchParams.get("negocio")}&token=${url.searchParams.get("token")}`;
    assert.equal((await fetch(`${BASE_URL}${comoEmpleado}`)).status, 401);
});
