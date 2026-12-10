// Conectar otra computadora con codigo: pide PIN de administrador, sirve una vez y vence.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

let negocio;
const ip = `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("computadoras");
    await pool.query("INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo, permisos) VALUES ($1, 'Admin', 'Administrador', $2, true, '{}'::jsonb)", [negocio.negocioId, hashPassword("4321")]);
});

after(async () => {
    if (negocio) {
        await pool.query("DELETE FROM public.codigos_computadora WHERE negocio_id = $1", [negocio.negocioId]).catch(() => {});
        await borrarNegocioPrueba(negocio.negocioId);
    }
    await detenerServidorPrueba();
    await pool.end();
});

const pedir = async (ruta, { token, metodo = "GET", cuerpo } = {}) => {
    const r = await fetch(`${BASE_URL}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", "x-forwarded-for": ip, ...(token ? { "x-dispositivo-token": token } : {}) }, body: cuerpo && JSON.stringify(cuerpo) });
    return { status: r.status, datos: await r.json() };
};
const codigoNuevo = () => pedir("/computadoras/codigo", { token: negocio.token, metodo: "POST", cuerpo: { pin: "4321" } });

test("sin PIN correcto o sin equipo vinculado no hay codigo", async () => {
    assert.equal((await pedir("/computadoras/codigo", { metodo: "POST", cuerpo: { pin: "4321" } })).status, 401);
    assert.equal((await pedir("/computadoras/codigo", { token: negocio.token, metodo: "POST", cuerpo: { pin: "0000" } })).status, 403);
});

test("la computadora nueva entra con el codigo, una sola vez, y se ve en la lista", async () => {
    const { datos } = await codigoNuevo();
    assert.match(datos.codigo, /^\d{6}$/);

    const conectada = await pedir("/computadoras/conectar", { metodo: "POST", cuerpo: { codigo: datos.codigo } });
    assert.equal(conectada.status, 200, JSON.stringify(conectada.datos));
    assert.equal((await pedir("/computadoras/conectar", { metodo: "POST", cuerpo: { codigo: datos.codigo } })).status, 404, "no se reutiliza");

    const token = conectada.datos.token;
    assert.equal((await pedir("/computadoras/esta/nombre", { token, metodo: "PUT", cuerpo: { nombre: "Caja 2" } })).status, 200);
    assert.equal((await pedir("/negocio-actual", { token })).status, 200);

    const estado = await pedir(`/computadoras/codigo/${datos.id}`, { token: negocio.token });
    assert.equal(estado.datos.usado, true);
    assert.equal(estado.datos.nombre, "Caja 2");

    const lista = await pedir("/computadoras", { token });
    assert.ok(lista.datos.equipos.some(e => e.nombre === "Caja 2" && e.esEsta));
});

test("un codigo vencido o reemplazado no sirve", async () => {
    const primero = (await codigoNuevo()).datos;
    const segundo = (await codigoNuevo()).datos;
    assert.equal((await pedir("/computadoras/conectar", { metodo: "POST", cuerpo: { codigo: primero.codigo } })).status, 404);

    await pool.query("UPDATE public.codigos_computadora SET expira_at = NOW() - INTERVAL '1 second' WHERE id = $1", [segundo.id]);
    assert.equal((await pedir("/computadoras/conectar", { metodo: "POST", cuerpo: { codigo: segundo.codigo } })).status, 404);
});

test("ultimo: despues de varios codigos equivocados se bloquea", async () => {
    let ultimo = 0;
    for (let i = 0; i < 10; i += 1) ultimo = (await pedir("/computadoras/conectar", { metodo: "POST", cuerpo: { codigo: "abc" } })).status;
    assert.equal(ultimo, 429);
});

test("los celulares salen aparte y quitar un equipo pide PIN", async () => {
    await pool.query("INSERT INTO public.dispositivos_vinculados (negocio_id, token_hash, nombre_dispositivo, vinculado_por_correo) VALUES ($1, md5(random()::text), 'Celular (iPhone)', 'x')", [negocio.negocioId]);
    const { datos } = await pedir("/computadoras", { token: negocio.token });
    const celular = datos.equipos.find(e => e.tipo === "celular");
    assert.ok(celular);
    assert.ok(datos.equipos.some(e => e.tipo === "computadora"));

    const quitar = pin => pedir(`/computadoras/${celular.id}/quitar`, { token: negocio.token, metodo: "POST", cuerpo: { pin } });
    assert.equal((await quitar("0000")).status, 403);
    assert.equal((await quitar("4321")).status, 200);
    assert.ok(!(await pedir("/computadoras", { token: negocio.token })).datos.equipos.some(e => e.id === celular.id));
});
