// Cierre de turno de recargas y aviso de saldo bajo.
//  - cada quien ve lo que lleva desde su ultimo cierre (sin contar fallidas) y lo cierra con lo que entrego;
//  - el cierre guarda lo que debia entregar, lo contado y la diferencia, y no se puede cerrar dos veces lo mismo;
//  - con equipo se pide el NIP de la persona; el dueño ve turnos abiertos y cierres con su NIP;
//  - el saldo minimo lo pone el dueño; el aviso de saldo bajo no se repite en horas.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");
const control = require("../recargas-control");

const NIP_DUENO = "908172";
let negocio, dueno, invitacion;
const conDueno = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${dueno}` });
const pedir = async (ruta, headers, cuerpo) => {
    const r = await fetch(`${BASE_URL}${ruta}`, { method: cuerpo ? "POST" : "GET", headers, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const siempre = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { de: "00:00", a: "00:00" }]));
let n = 0;
const venta = (quien, monto, { estado = "exitosa", comision = 0, cargo = null, tipo = "recarga" } = {}) => pool.query(
    `INSERT INTO public.recargas_transacciones (negocio_id, token, operadora, numero, monto, producto, estado, comision, usuario_nombre, cargo, tipo)
     VALUES ($1, $2, 'telcel', '4421112233', $3, 'TEL', $4, $5, $6, $7, $8)`,
    [negocio.negocioId, "tok-turno-" + Date.now() + "-" + (n++), monto, estado, comision, quien, cargo, tipo]
);

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("recargas-turnos");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true, "recargas": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo) VALUES ($1, 'Jefa', 'Administrador', $2, true)`, [negocio.negocioId, hashPassword(NIP_DUENO)]);
    // Prende el candado y deja listas las tablas.
    assert.equal((await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO, accion: "encender" })).activo, true);
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("sin equipo: lleva lo del dia sin contar fallidas, cierra con lo contado y no se cierra dos veces", async () => {
    await venta("Caja", 50, { comision: 2 });
    await venta("Caja", 100, { comision: 4 });
    await venta("Caja", 30, { estado: "fallida" });
    await venta("Caja", 200, { cargo: 12, tipo: "servicio" });

    const ver = await pedir("/recargas/turno", conDueno(), { accion: "ver" });
    assert.equal(ver.status, 200);
    assert.equal(ver.quien, "Caja");
    assert.equal(ver.operaciones, 3);
    assert.equal(ver.aEntregar, 362);

    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "cerrar", contado: "abc" })).status, 400);
    const cierre = await pedir("/recargas/turno", conDueno(), { accion: "cerrar", contado: 350, nota: "Falto cambio" });
    assert.equal(cierre.cerrado, true);
    assert.equal(cierre.diferencia, -12);

    const guardado = (await pool.query(`SELECT * FROM public.recargas_turnos WHERE negocio_id = $1`, [negocio.negocioId])).rows[0];
    assert.equal(Number(guardado.vendido), 362);
    assert.equal(Number(guardado.ganancia), 6);
    assert.equal(guardado.operaciones, 3);

    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "ver" })).operaciones, 0, "ya quedo cerrado");
    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "cerrar" })).status, 400, "no hay nada que cerrar");

    await venta("Caja", 20);
    const siguiente = await pedir("/recargas/turno", conDueno(), { accion: "ver" });
    assert.equal(siguiente.operaciones, 1);
    assert.equal(siguiente.aEntregar, 20);
    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "cerrar" })).diferencia, null, "sin contar no hay diferencia");
});

test("el dueño ve turnos abiertos y cierres con su NIP, y cambia el saldo minimo", async () => {
    await venta("Caja", 70);
    const sinNip = await pedir("/recargas/panel", conDueno(), { nip: "000000" });
    assert.equal(sinNip.status, 400);

    const panel = await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO });
    assert.equal(panel.turnos.abiertos.find(t => t.quien === "Caja").aEntregar, 70);
    assert.equal(panel.turnos.cierres.length, 2);
    assert.equal(panel.turnos.cierres[0].quien, "Caja");
    assert.equal(panel.saldoMinimo, 300);

    assert.equal((await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO, accion: "saldo_minimo", minimo: -5 })).status, 400);
    assert.equal((await pedir("/recargas/panel", conDueno(), { nip: NIP_DUENO, accion: "saldo_minimo", minimo: 500 })).saldoMinimo, 500);
});

test("con equipo: cada quien cierra lo suyo con su NIP", async () => {
    const { url } = await pedir("/equipo-invitacion", conDueno(), {});
    invitacion = new URL(url).searchParams.get("i");
    await pedir("/unirse/solicitud", { "Content-Type": "application/json" }, { invitacion, nombre: "Ana Turno", telefono: "4420007777", pin: "4321", horario: siempre });
    const id = (await pedir("/equipo-miembros", conDueno())).miembros.find(m => m.nombre === "Ana Turno").id;
    await pedir(`/equipo-miembros/${id}`, conDueno(), { accion: "aprobar" });
    await venta("Ana Turno", 80, { comision: 3 });
    await venta("Ana Turno", 40);

    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "ver", quien: id, nip: "0000" })).status, 400, "NIP incorrecto");
    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "ver" })).status, 400, "con equipo hay que elegir quien");
    const ver = await pedir("/recargas/turno", conDueno(), { accion: "ver", quien: id, nip: "4321" });
    assert.equal(ver.quien, "Ana Turno");
    assert.equal(ver.aEntregar, 120);
    const cierre = await pedir("/recargas/turno", conDueno(), { accion: "cerrar", quien: id, nip: "4321", contado: 130 });
    assert.equal(cierre.diferencia, 10);
    assert.equal((await pedir("/recargas/turno", conDueno(), { accion: "ver", quien: id, nip: "4321" })).operaciones, 0);
});

test("aviso de saldo bajo: una vez cada varias horas y solo bajo el minimo", async () => {
    await pool.query(`UPDATE public.recargas_saldo_aviso SET minimo = 300, aviso_at = NULL WHERE negocio_id = $1`, [negocio.negocioId]);
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, 1000), false, "saldo suficiente");
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, "no es numero"), false);
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, 120), true, "bajo el minimo avisa");
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, 100), false, "no se repite enseguida");
    await pool.query(`UPDATE public.recargas_saldo_aviso SET aviso_at = NOW() - INTERVAL '7 hours' WHERE negocio_id = $1`, [negocio.negocioId]);
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, 100), true, "pasadas las horas vuelve a avisar");
    await pool.query(`UPDATE public.recargas_saldo_aviso SET minimo = 0, aviso_at = NULL WHERE negocio_id = $1`, [negocio.negocioId]);
    assert.equal(await control.avisarSaldoBajo(pool, negocio.negocioId, 1), false, "minimo 0 lo apaga");
});
