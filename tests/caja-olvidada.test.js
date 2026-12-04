// Cajas que se quedan abiertas de un dia para otro: se avisa en Caja y una sola vez al celular del dueno.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { diasAbierta, revisarCajasOlvidadas } = require("../caja-olvidada");

let negocio;
const turnoActivo = async () => (await fetch(`${BASE_URL}/caja/turno-activo`, { headers: { "x-dispositivo-token": negocio.token } })).json();
const abrirHace = dias => pool.query("INSERT INTO public.turnos_caja (negocio_id, usuario, abierto_at) VALUES ($1, 'DIEGO', NOW() - make_interval(days => $2)) RETURNING id", [negocio.negocioId, dias]);

before(async () => { await iniciarServidorPrueba(); negocio = await crearNegocioPrueba("caja-olvidada"); });
after(async () => {
    if (negocio) {
        await pool.query("DELETE FROM public.avisos_caja_olvidada WHERE turno_id IN (SELECT id FROM public.turnos_caja WHERE negocio_id = $1)", [negocio.negocioId]).catch(() => {});
        await borrarNegocioPrueba(negocio.negocioId);
    }
    await detenerServidorPrueba();
    await pool.end();
});

test("los dias se cuentan por calendario de Mexico, no por horas", () => {
    assert.equal(diasAbierta("2026-11-29T15:00:00Z", new Date("2026-11-29T23:00:00Z")), 0);
    assert.equal(diasAbierta("2026-11-30T05:00:00Z", new Date("2026-11-30T14:00:00Z")), 1, "11 de la noche contra 8 de la manana");
    assert.equal(diasAbierta("2026-09-21T17:34:00Z", new Date("2026-11-30T22:39:00Z")), 70, "el caso de Olimpico");
});

test("una caja de hoy no lleva aviso; una de dias atras si, y se avisa al dueno una sola vez", async () => {
    const enviados = [];
    const enviar = async (_pool, id, payload) => { enviados.push({ id, ...payload }); };
    const mediodia = new Date();
    mediodia.setUTCHours(20, 0, 0, 0);
    const revisar = () => revisarCajasOlvidadas(pool, { enviar, negocioId: negocio.negocioId, ahora: mediodia });

    // La primera consulta crea las tablas de caja.
    assert.equal((await turnoActivo()).aviso, null);
    const hoy = (await abrirHace(0)).rows[0].id;
    assert.equal((await turnoActivo()).aviso, null);
    await pool.query("DELETE FROM public.turnos_caja WHERE id = $1", [hoy]);

    await abrirHace(5);
    const datos = await turnoActivo();
    assert.equal(datos.aviso.dias, 5);
    assert.equal(datos.aviso.ventasHoy, 0);
    assert.ok(datos.aviso.desde.length > 5, datos.aviso.desde);

    assert.equal(await revisar(), 1);
    assert.equal(await revisar(), 0, "no se repite");
    assert.equal(enviados.length, 1);
    assert.match(enviados[0].cuerpo, /DIEGO, desde el/);
    assert.equal((await turnoActivo()).turno.estado, "abierto", "nunca se cierra sola");
});
