// El QR de "Invitar a mi equipo": solo con la funcion encendida, y la invitacion no da acceso a nada.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;
let headers;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("equipo-invitacion");
    headers = { "Content-Type": "application/json", Authorization: `Bearer ${await crearSesionCuentaPrueba(negocio.negocioId)}` };
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

const invitar = (cuerpo = {}) => fetch(`${BASE_URL}/equipo-invitacion`, { method: "POST", headers, body: JSON.stringify(cuerpo) });

test("la invitacion abre las instrucciones, instala ya unida y se puede cambiar", async () => {
    assert.equal((await invitar()).status, 404, "apagada para los demas negocios");
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);

    const { url, qrSvg } = await (await invitar()).json();
    assert.match(qrSvg, /<svg/);
    assert.equal((await (await invitar()).json()).url, url, "el mismo codigo cada vez");

    const codigo = new URL(url).searchParams.get("i");
    const pagina = await (await fetch(`${BASE_URL}/unirse?i=${codigo}`)).text();
    assert.ok(pagina.includes(`/unirse/manifest.json?i=${codigo}`));
    const manifiesto = await (await fetch(`${BASE_URL}/unirse/manifest.json?i=${codigo}`)).json();
    assert.equal(manifiesto.start_url, `/dueno?equipo=${codigo}`);
    assert.equal((await fetch(`${BASE_URL}/unirse/info?i=${codigo}`)).status, 200);
    assert.equal((await fetch(`${BASE_URL}/productos`, { headers: { "x-dispositivo-token": codigo } })).status, 401);
    assert.equal((await fetch(`${BASE_URL}/productos`, { headers: { Authorization: `Bearer ${codigo}` } })).status, 401);

    await invitar({ nuevo: true });
    assert.equal((await fetch(`${BASE_URL}/unirse/info?i=${codigo}`)).status, 404, "el codigo viejo deja de servir");
});
