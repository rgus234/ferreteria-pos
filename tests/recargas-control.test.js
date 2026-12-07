// Candado de recargas en tiendas con equipo: quien la hace con su NIP, celulares del equipo restringidos y resumen solo para el dueño.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

const NIP_DUENO = "908172";
let negocio, dueno, invitacion;
const conDueno = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${dueno}` });
const conEquipo = t => ({ "Content-Type": "application/json", "x-equipo-token": t });
const pedir = async (ruta, headers, cuerpo) => {
    const r = await fetch(`${BASE_URL}${ruta}`, { method: cuerpo ? "POST" : "GET", headers, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const siempre = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { de: "00:00", a: "00:00" }]));
const operacion = extra => ({ numero: "4421112233", monto: 50, tipo: "recarga", compania: "Telcel", ...extra });

async function nuevoMiembro(nombre, telefono, pin) {
    const { token } = await pedir("/unirse/solicitud", { "Content-Type": "application/json" }, { invitacion, nombre, telefono, pin, horario: siempre });
    const id = (await pedir("/equipo-miembros", conDueno())).miembros.find(m => m.nombre === nombre).id;
    await pedir(`/equipo-miembros/${id}`, conDueno(), { accion: "aprobar" });
    return { id, token, telefono };
}
const verificar = (m, nip = NIP_DUENO) => pedir(`/equipo-miembros/${m.id}`, conDueno(), { accion: "verificar-telefono", telefono: m.telefono, nip });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("recargas-control");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true, "recargas": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo) VALUES ($1, 'Jefa', 'Administrador', $2, true)`, [negocio.negocioId, hashPassword(NIP_DUENO)]);
    const { url } = await pedir("/equipo-invitacion", conDueno(), {});
    invitacion = new URL(url).searchParams.get("i");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("sin equipo no cambia nada; con equipo se pide quien y su NIP, solo con el numero verificado", async () => {
    assert.equal((await pedir("/recargas/control", conDueno())).activo, false);
    assert.equal((await pedir("/recargas/autorizar", conDueno(), operacion())).pase, null);

    const ana = await nuevoMiembro("Ana", "4425550001", "1111");
    const control = await pedir("/recargas/control", conDueno());
    assert.equal(control.activo, true);
    assert.deepEqual(control.quienes.map(q => q.nombre), ["Ana"]);

    assert.equal((await pedir("/recargas/autorizar", conDueno(), operacion({ quien: ana.id, nip: "9999" }))).status, 400);
    assert.match((await pedir("/recargas/autorizar", conDueno(), operacion({ quien: ana.id, nip: "1111" }))).error, /verificado/);
    assert.equal((await verificar(ana, "000000")).status, 400, "verificar pide el NIP del dueño");
    assert.equal((await verificar(ana)).ok, true);
    assert.ok((await pedir("/recargas/autorizar", conDueno(), operacion({ quien: ana.id, nip: "1111" }))).pase);
});

test("el celular de alguien del equipo y los agregados quedan restringidos; solo pasan con el NIP del dueño", async () => {
    const ana = (await pedir("/recargas/control", conDueno())).quienes[0];
    const beto = await nuevoMiembro("Beto", "4425550002", "2222");
    await verificar(beto);

    const alSuyo = operacion({ numero: "4425550002", quien: beto.id, nip: "2222" });
    const negado = await pedir("/recargas/autorizar", conDueno(), alSuyo);
    assert.equal(negado.status, 403);
    assert.equal(negado.bloqueado, true);
    assert.equal((await pedir("/recargas/autorizar", conDueno(), { ...alSuyo, autorizacion: "2222" })).status, 403, "su propio NIP no autoriza");
    assert.ok((await pedir("/recargas/autorizar", conDueno(), { ...alSuyo, autorizacion: NIP_DUENO })).pase);

    assert.equal((await pedir("/recargas/panel", conDueno(), { nip: "1111" })).status, 400, "el panel es solo del dueño");
    await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO, accion: "bloquear", numero: "4427778899", nota: "Primo de Beto" });
    assert.equal((await pedir("/recargas/autorizar", conDueno(), operacion({ numero: "4427778899", quien: ana.id, nip: "1111" }))).bloqueado, true);
    assert.ok((await pedir("/recargas/autorizar", conDueno(), operacion({ numero: "4427778899", quien: "dueno", nip: NIP_DUENO }))).pase, "el dueño si puede");
});

test("en su celular solo firma el mismo, no ve el panel, y el resumen suma por persona", async () => {
    const caro = await nuevoMiembro("Caro", "4425550003", "3333");
    await verificar(caro);
    assert.deepEqual((await pedir("/recargas/control", conEquipo(caro.token))).quienes.map(q => q.nombre), ["Caro"]);
    const otra = (await pedir("/recargas/control", conDueno())).quienes.find(q => q.nombre === "Ana");
    assert.equal((await pedir("/recargas/autorizar", conEquipo(caro.token), operacion({ quien: otra.id, nip: "1111" }))).status, 400, "no puede firmar por otro");
    assert.ok((await pedir("/recargas/autorizar", conEquipo(caro.token), operacion({ monto: 100, nip: "3333" }))).pase);
    assert.equal((await pedir("/recargas/panel", conEquipo(caro.token), { nip: NIP_DUENO })).status, 403);

    const { movimientos } = await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO });
    const deCaro = movimientos.filter(m => m.quien === "Caro");
    assert.equal(deCaro.length, 1);
    assert.equal(deCaro[0].monto, 100);
    assert.equal(deCaro[0].origen, "Su celular");
});
