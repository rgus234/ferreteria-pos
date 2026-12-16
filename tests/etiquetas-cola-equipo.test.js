// Un celular o una computadora que entra como miembro del equipo (perfil) tambien puede mandar y recibir etiquetas.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio, dueno, token;
const conDueno = n => ({ "Content-Type": "application/json", Authorization: `Bearer ${n}` });
const conEquipo = t => ({ "Content-Type": "application/json", "x-equipo-token": t });
const pedir = (ruta, headers, cuerpo, method) => fetch(`${BASE_URL}${ruta}`, { method: method || (cuerpo ? "POST" : "GET"), headers, body: cuerpo && JSON.stringify(cuerpo) });
const todoElDia = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { de: "00:00", a: "23:59" }]));

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("etiquetas-cola-equipo");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = $1`, [negocio.negocioId]);
    const { url } = await (await pedir("/equipo-invitacion", conDueno(dueno), {})).json();
    const invitacion = new URL(url).searchParams.get("i");
    token = (await (await pedir("/unirse/solicitud", { "Content-Type": "application/json" }, { invitacion, nombre: "Ana", telefono: "4420000000", pin: "4821", horario: todoElDia })).json()).token;
    const id = (await (await pedir("/equipo-miembros", conDueno(dueno))).json()).miembros.find(m => m.nombre === "Ana").id;
    await pedir(`/equipo-miembros/${id}`, conDueno(dueno), { accion: "aprobar" });
    await pedir("/unirse/entrar", conEquipo(token), { pin: "4821" });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("un miembro del equipo manda etiquetas y la compu del equipo las recibe, imprime y quita", async () => {
    const envio = { productos: [{ nombre: "Queso", codigo: "1", precio: 10 }], items: [{ indice: 0, cantidad: 2 }], diseno: { orientacion: "horizontal" }, papelNombre: "Etiquetadora 62 mm", enviadoPor: "Celular" };
    const r = await pedir("/etiquetas-cola", conEquipo(token), envio);
    assert.equal(r.status, 200);
    const { id } = await r.json();
    const lista = await (await pedir("/etiquetas-cola", conEquipo(token))).json();
    assert.ok(lista.trabajos.some(t => t.id === id));
    assert.equal((await pedir(`/etiquetas-cola/${id}/impreso`, conEquipo(token), {})).status, 200);
    const otra = await (await pedir("/etiquetas-cola", conEquipo(token), envio)).json();
    assert.equal((await pedir(`/etiquetas-cola/${otra.id}`, conEquipo(token), undefined, "DELETE")).status, 200);
});
