const test = require("node:test");
const assert = require("node:assert");
const { piezasDeRespuestas } = require("../piezas-negocio-server");

test("solo un no apaga la pieza", () => {
    assert.deepStrictEqual(piezasDeRespuestas({ granel: "no", fiado: "si" }), { peso: false, fiado: true, caducidad: true });
    assert.deepStrictEqual(piezasDeRespuestas(null), { peso: true, fiado: true, caducidad: true });
});

test("rutas: al terminar el asistente se guardan las piezas y el dueño puede volver a prenderlas", async t => {
    const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
    const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
    await iniciarServidorPrueba();
    const negocio = await crearNegocioPrueba("piezas");
    t.after(async () => { await borrarNegocioPrueba(negocio.negocioId); await detenerServidorPrueba(); await pool.end(); });

    const llamar = async (ruta, cuerpo) => {
        const r = await fetch(`${BASE_URL}${ruta}`, {
            method: cuerpo ? "PUT" : "GET",
            headers: { "Content-Type": "application/json", "x-dispositivo-token": negocio.token },
            body: cuerpo ? JSON.stringify(cuerpo) : undefined
        });
        return { status: r.status, cuerpo: await r.json() };
    };

    // Antes de terminar (y los negocios de siempre): sin piezas, se ve todo y no hay interruptores.
    assert.strictEqual((await llamar("/negocio-actual/piezas")).cuerpo.piezas, null);
    assert.strictEqual((await llamar("/negocio-actual/piezas", { fiado: false })).status, 409);

    await llamar("/negocio-actual/onboarding", { respuestas: { granel: "no", fiado: "si", caducidad: "no" }, completado: true });
    assert.deepStrictEqual((await llamar("/negocio-actual/piezas")).cuerpo.piezas, { peso: false, fiado: true, caducidad: false });

    const cambio = await llamar("/negocio-actual/piezas", { peso: true, fiado: "no" });
    assert.deepStrictEqual(cambio.cuerpo.piezas, { peso: true, fiado: true, caducidad: false });
});
