// Perfil "solo recargas" (QR aparte): solo abre Recargas, tiene tope por dia y lo "para mi o mi familia" queda como deuda.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

const NIP = "908172";
let negocio, dueno, tia;
const conDueno = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${dueno}` });
const conEquipo = t => ({ "Content-Type": "application/json", "x-equipo-token": t });
const pedir = async (ruta, headers, cuerpo) => {
    const r = await fetch(`${BASE_URL}${ruta}`, { method: cuerpo ? "POST" : "GET", headers, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const panel = extra => pedir("/recargas/panel", conDueno(), { nip: NIP, ...extra });
const horario = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { de: "09:00", a: "10:00" }]));
const operacion = extra => ({ numero: "4421112233", monto: 50, tipo: "recarga", compania: "Telcel", quien: tia.id, nip: "1234", ...extra });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("recargas-solo");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"recargas": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo) VALUES ($1, 'Jefe', 'Administrador', $2, true)`, [negocio.negocioId, hashPassword(NIP)]);
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("el QR de recargas crea un perfil que solo abre Recargas, aun en una tienda sin Mi equipo", async () => {
    const { qr } = await panel({ accion: "qr" });
    assert.match(qr.qrSvg, /<svg/);
    const invitacion = new URL(qr.url).searchParams.get("i");
    assert.equal((await pedir(`/unirse/info?i=${invitacion}`, {})).soloRecargas, true);
    assert.equal((await pedir(`/unirse/manifest.json?i=${invitacion}`, {})).short_name, "Recargas");

    const { token } = await pedir("/unirse/solicitud", { "Content-Type": "application/json" }, { invitacion, nombre: "Tia", telefono: "4425550009", pin: "1234" });
    const pendiente = (await panel()).soloRecargas[0];
    assert.equal(pendiente.estado, "pendiente");
    assert.equal(pendiente.tope_diario, 500);
    assert.equal((await pedir("/recargas/control", conEquipo(token))).status, 401, "sin aprobar no entra");
    await panel({ accion: "aprobar", miembro: pendiente.id });
    tia = { id: pendiente.id, token };

    // No se mezcla con la tienda: ni en Mi equipo ni en "quien hace la recarga" de la caja.
    assert.equal((await pedir("/equipo-miembros", conDueno())).miembros.length, 0);
    await panel({ accion: "encender" });
    const caja = await pedir("/recargas/control", conDueno());
    assert.equal(caja.equipo, false);
    assert.equal(caja.quienes.length, 0);
    await panel({ accion: "apagar" });

    const control = await pedir("/recargas/control", conEquipo(token));
    assert.equal(control.soloRecargas, true);
    assert.equal(control.activo, true, "a su perfil siempre se le pide NIP, aunque la seguridad de la tienda este apagada");
    assert.equal((await pedir("/recargas/control", conDueno())).activo, false, "la caja de la tienda no cambia");

    for (const ruta of ["/productos", "/explorar-nexo/buscar?q=a", "/etiquetas-codigos-propios"]) assert.equal((await pedir(ruta, conEquipo(token))).status, 403, ruta);
    assert.equal((await pedir("/recargas/turno", conEquipo(token), { accion: "ver", nip: "1234" })).status, 200, "puede cerrar su turno");
});

test("personal: pasa a su propio numero y queda como deuda, fuera del turno", async () => {
    const propio = operacion({ numero: "4425550009" });
    assert.match((await pedir("/recargas/autorizar", conEquipo(tia.token), propio)).error, /tu familia/);
    assert.ok((await pedir("/recargas/autorizar", conEquipo(tia.token), { ...propio, personal: true })).pase);
    assert.ok((await pedir("/recargas/autorizar", conEquipo(tia.token), operacion({ monto: 100 }))).pase);

    // Modo demostracion: la operacion firmada cuenta como hecha.
    const turno = await pedir("/recargas/turno", conEquipo(tia.token), { accion: "ver", nip: "1234" });
    assert.equal(turno.aEntregar, 100);
    assert.equal(turno.debePersonal, 50);
    assert.equal((await panel()).deudas[0].total, 50);
    assert.equal((await panel({ accion: "pagado", miembro: tia.id })).deudas.length, 0);
});

test("tope por dia", async () => {
    const pasado = await pedir("/recargas/autorizar", conEquipo(tia.token), operacion({ monto: 400 }));
    assert.equal(pasado.status, 403);
    assert.equal(pasado.tope, true);
    await panel({ accion: "tope", miembro: tia.id, tope: 1000 });
    assert.ok((await pedir("/recargas/autorizar", conEquipo(tia.token), operacion({ monto: 400 }))).pase);
    await panel({ accion: "baja", miembro: tia.id });
    assert.equal((await pedir("/recargas/control", conEquipo(tia.token))).status, 401);
});
