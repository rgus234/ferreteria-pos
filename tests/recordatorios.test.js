// Recordatorios en la nube: se crean/completan/posponen/borran, solo se ven los del propio negocio, los repetitivos avanzan
// y el aviso push sale una sola vez cuando llega la hora.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { avisarVencidos } = require("../recordatorios-server");

let a;
let b;
const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });
const llamar = (n, ruta, metodo = "GET", cuerpo) => fetch(`${BASE_URL}${ruta}`, { method: metodo, headers: headers(n), body: cuerpo ? JSON.stringify(cuerpo) : undefined });
const manana = () => new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);

before(async () => {
    await iniciarServidorPrueba();
    a = await crearNegocioPrueba("recordatorios-a");
    b = await crearNegocioPrueba("recordatorios-b");
});

after(async () => {
    if (a) await borrarNegocioPrueba(a.negocioId);
    if (b) await borrarNegocioPrueba(b.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("crea un recordatorio y lo lista; el otro negocio no lo ve", async () => {
    const r = await llamar(a, "/recordatorios", "POST", { titulo: "Llamar a Truper", fecha: manana(), hora: "10:30", prioridad: "Alta" });
    assert.equal(r.status, 200);
    const creado = (await r.json()).recordatorio;
    assert.equal(creado.hora, "10:30");
    assert.equal(creado.fecha, manana());

    const lista = await (await llamar(a, "/recordatorios")).json();
    assert.ok(lista.pendientes.some(x => x.id === creado.id));
    const ajena = await (await llamar(b, "/recordatorios")).json();
    assert.equal(ajena.pendientes.length, 0);
    assert.equal((await llamar(b, `/recordatorios/${creado.id}/completar`, "PUT")).status, 404);
    assert.equal((await llamar(b, `/recordatorios/${creado.id}`, "DELETE")).status, 404);
});

test("valida titulo, fecha, hora", async () => {
    assert.equal((await llamar(a, "/recordatorios", "POST", { titulo: "  ", fecha: manana() })).status, 400);
    assert.equal((await llamar(a, "/recordatorios", "POST", { titulo: "x", fecha: "mañana" })).status, 400);
    assert.equal((await llamar(a, "/recordatorios", "POST", { titulo: "x", fecha: manana(), hora: "25:00" })).status, 400);
});

test("completar, posponer y borrar", async () => {
    const creado = (await (await llamar(a, "/recordatorios", "POST", { titulo: "Pagar luz", fecha: manana(), hora: "08:00" })).json()).recordatorio;

    const pospuesto = (await (await llamar(a, `/recordatorios/${creado.id}/posponer`, "PUT", { opcion: "manana" })).json()).recordatorio;
    assert.equal(pospuesto.hora, "08:00");
    assert.ok(new Date(pospuesto.aviso_en) > new Date());
    assert.equal((await llamar(a, `/recordatorios/${creado.id}/posponer`, "PUT", { minutos: 0 })).status, 400);
    const en1h = (await (await llamar(a, `/recordatorios/${creado.id}/posponer`, "PUT", { minutos: 60 })).json()).recordatorio;
    assert.ok(Math.abs(new Date(en1h.aviso_en) - (Date.now() + 3600000)) < 60000);

    const hecho = (await (await llamar(a, `/recordatorios/${creado.id}/completar`, "PUT")).json()).recordatorio;
    assert.equal(hecho.completado, true);
    const lista = await (await llamar(a, "/recordatorios")).json();
    assert.ok(!lista.pendientes.some(x => x.id === creado.id));
    assert.ok(lista.hechos.some(x => x.id === creado.id));

    const otro = (await (await llamar(a, "/recordatorios", "POST", { titulo: "Borrar", fecha: manana() })).json()).recordatorio;
    assert.equal((await llamar(a, `/recordatorios/${otro.id}`, "DELETE")).status, 200);
});

test("un recordatorio repetitivo pasa a la siguiente fecha en vez de cerrarse", async () => {
    const creado = (await (await llamar(a, "/recordatorios", "POST", { titulo: "Cortar caja", fecha: manana(), hora: "20:00", repite: "semanal" })).json()).recordatorio;
    const despues = (await (await llamar(a, `/recordatorios/${creado.id}/completar`, "PUT")).json()).recordatorio;
    assert.equal(despues.completado, false);
    const dias = (new Date(despues.aviso_en) - new Date(creado.aviso_en)) / 86400000;
    assert.equal(Math.round(dias), 7);
});

test("el push sale una sola vez, solo cuando llega la hora, y no en los de otro negocio ni los hechos", async () => {
    const ayer = new Date(Date.now() - 36 * 3600 * 1000).toISOString().slice(0, 10);
    const futuro = (await (await llamar(a, "/recordatorios", "POST", { titulo: "Futuro", fecha: manana() })).json()).recordatorio;
    // Se mete uno ya vencido y sin avisar directo en la base (crearlo por la ruta lo marcaria como visto).
    const vencido = (await pool.query(
        `INSERT INTO public.recordatorios_negocio (negocio_id, titulo, aviso_en, prioridad, avisado) VALUES ($1, 'Vencido sin avisar', NOW() - INTERVAL '5 minutes', 'Alta', FALSE) RETURNING id`, [a.negocioId]
    )).rows[0];
    const hecho = (await pool.query(
        `INSERT INTO public.recordatorios_negocio (negocio_id, titulo, aviso_en, completado, completado_en) VALUES ($1, 'Ya hecho', NOW() - INTERVAL '5 minutes', TRUE, NOW()) RETURNING id`, [a.negocioId]
    )).rows[0];

    const enviados = [];
    const enviar = async (_pool, negocioId, payload) => { enviados.push({ negocioId, payload }); };
    const n = await avisarVencidos(pool, { enviar, soloNegocios: [a.negocioId, b.negocioId] });
    assert.equal(n, 1);
    assert.equal(enviados.length, 1);
    assert.equal(enviados[0].negocioId, a.negocioId);
    assert.equal(enviados[0].payload.cuerpo, "Vencido sin avisar");
    assert.equal(enviados[0].payload.pantalla, "recordatorios");

    assert.equal(await avisarVencidos(pool, { enviar, soloNegocios: [a.negocioId] }), 0);
    assert.equal(enviados.length, 1);
    assert.ok(futuro.id && vencido.id && hecho.id && ayer);
});

test("importar pasa a la nube los guardados en la computadora, sin duplicar y sin push", async () => {
    const items = [{ titulo: "Viejo uno", fecha: "2026-01-05", hora: "09:00", prioridad: "Baja" }, { titulo: "", fecha: "2026-01-05" }];
    const r1 = await (await llamar(b, "/recordatorios/importar", "POST", { items })).json();
    assert.equal(r1.importados, 1);
    const r2 = await (await llamar(b, "/recordatorios/importar", "POST", { items })).json();
    assert.equal(r2.importados, 0);
    const enviados = [];
    assert.equal(await avisarVencidos(pool, { enviar: async (...x) => enviados.push(x), soloNegocios: [b.negocioId] }), 0);
});
