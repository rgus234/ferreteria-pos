// Perfiles del equipo: sin aprobacion no se ve nada, aprobado solo puede lo permitido, y al darlo de baja se corta.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio, otro, dueno, invitacion;
const conDueno = n => ({ "Content-Type": "application/json", Authorization: `Bearer ${n}` });
const conEquipo = t => ({ "Content-Type": "application/json", "x-equipo-token": t });
const pedir = (ruta, headers, cuerpo, method) => fetch(`${BASE_URL}${ruta}`, { method: method || (cuerpo ? "POST" : "GET"), headers, body: cuerpo && JSON.stringify(cuerpo) });

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("equipo-miembros");
    otro = await crearNegocioPrueba("equipo-miembros-otro");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);
    const { url } = await (await pedir("/equipo-invitacion", conDueno(dueno), {})).json();
    invitacion = new URL(url).searchParams.get("i");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otro) await borrarNegocioPrueba(otro.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

const solicitar = async nombre => (await (await pedir("/unirse/solicitud", { "Content-Type": "application/json" }, { invitacion, nombre, pin: "4821", horario: { 6: { de: "09:00", a: "15:00" } } })).json()).token;
const idDe = async nombre => (await (await pedir("/equipo-miembros", conDueno(dueno))).json()).miembros.find(m => m.nombre === nombre).id;

test("pendiente no ve nada; aprobado solo lo permitido; dado de baja se corta", async () => {
    const ana = await solicitar("Ana");
    assert.equal((await (await pedir("/unirse/estado", conEquipo(ana))).json()).estado, "pendiente");
    assert.equal((await pedir("/productos", conEquipo(ana))).status, 401);

    const idAna = await idDe("Ana");
    assert.equal((await pedir(`/equipo-miembros/${idAna}`, conDueno(dueno), { accion: "aprobar" })).status, 200);
    assert.equal((await pedir("/unirse/entrar", conEquipo(ana), { pin: "0000" })).status, 400);
    assert.equal((await pedir("/unirse/entrar", conEquipo(ana), { pin: "4821" })).status, 200);
    assert.equal((await pedir("/productos", conEquipo(ana))).status, 200);
    assert.equal((await pedir("/equipo-miembros", conEquipo(ana))).status, 403, "un empleado no administra");
    assert.equal((await pedir("/proveedores", conEquipo(ana))).status, 403);
    assert.equal((await pedir("/equipo-invitacion", conEquipo(ana), {})).status, 403);
    // Mandar otra identidad en los encabezados no le sube permisos
    assert.equal((await pedir("/proveedores", { ...conEquipo(ana), Authorization: `Bearer ${dueno}`, "x-empleado-id": "1" })).status, 403);

    await pedir(`/equipo-miembros/${idAna}`, conDueno(dueno), { accion: "baja" });
    assert.equal((await pedir("/productos", conEquipo(ana))).status, 401);
});

test("el encargado aprueba empleados pero no nombra ni toca encargados, y nadie ve otra tienda", async () => {
    const eva = await solicitar("Eva");
    const idEva = await idDe("Eva");
    await pedir(`/equipo-miembros/${idEva}`, conDueno(dueno), { accion: "aprobar", rol: "encargado" });
    const luis = await solicitar("Luis");
    const idLuis = await idDe("Luis");

    assert.equal((await pedir(`/equipo-miembros/${idLuis}`, conEquipo(eva), { accion: "aprobar", rol: "encargado" })).status, 403);
    assert.equal((await pedir(`/equipo-miembros/${idEva}`, conEquipo(eva), { accion: "baja" })).status, 403);
    assert.equal((await pedir(`/equipo-miembros/${idLuis}`, conEquipo(eva), { accion: "aprobar" })).status, 200);
    assert.equal((await pedir("/productos", conEquipo(luis))).status, 200);

    const duenoOtro = await crearSesionCuentaPrueba(otro.negocioId);
    assert.equal((await pedir(`/equipo-miembros/${idLuis}`, conDueno(duenoOtro), { accion: "baja" })).status, 404);
});
