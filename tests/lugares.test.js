// Lugares de la tienda: el empleado crea el suyo, anota productos y no puede tocar los de otra tienda.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearSesionCuentaPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio, otro, dueno, duenoOtro;
const con = n => ({ "Content-Type": "application/json", Authorization: `Bearer ${n}` });
const pedir = (ruta, sesion, cuerpo, method) => fetch(`${BASE_URL}${ruta}`, { method: method || (cuerpo ? "POST" : "GET"), headers: con(sesion), body: cuerpo && JSON.stringify(cuerpo) });
const lugares = async sesion => (await (await pedir("/lugares", sesion)).json()).lugares;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("lugares");
    otro = await crearNegocioPrueba("lugares-otro");
    dueno = await crearSesionCuentaPrueba(negocio.negocioId);
    duenoOtro = await crearSesionCuentaPrueba(otro.negocioId);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = ANY($1)`, [[negocio.negocioId, otro.negocioId]]);
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otro) await borrarNegocioPrueba(otro.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("se crea el lugar sin repetirlo, se anota el producto y se puede quitar", async () => {
    const creado = await (await pedir("/agregar-producto", dueno, { nombre: "Papitas de prueba", precio: 20, precioPublico: 20, stock: 0, codigo: "LUG-1", unidadVenta: "pieza" })).json();
    assert.ok(creado.productoId, JSON.stringify(creado));

    const a = (await (await pedir("/lugares", dueno, { nombre: "Exhibidor Sabritas", tipo: "exhibidor" })).json()).lugar;
    const b = (await (await pedir("/lugares", dueno, { nombre: "exhibidor sabritas", tipo: "estante" })).json()).lugar;
    assert.equal(a.id, b.id, "el mismo nombre no se crea dos veces");

    assert.equal((await pedir(`/lugares/${a.id}/productos`, dueno, { productoId: creado.productoId })).status, 200);
    assert.equal((await pedir(`/lugares/${a.id}/productos`, dueno, { productoId: creado.productoId })).status, 200, "repetir no falla");
    assert.deepEqual((await lugares(dueno))[0].productos, [creado.productoId]);

    // Otra tienda no ve ni toca nada de esta
    assert.deepEqual(await lugares(duenoOtro), []);
    assert.equal((await pedir(`/lugares/${a.id}/productos`, duenoOtro, { productoId: creado.productoId })).status, 404);
    await pedir(`/lugares/${a.id}/productos/${creado.productoId}`, duenoOtro, null, "DELETE");
    assert.equal((await lugares(dueno))[0].productos.length, 1);

    await pedir(`/lugares/${a.id}/productos/${creado.productoId}`, dueno, null, "DELETE");
    assert.deepEqual((await lugares(dueno))[0].productos, []);
});

test("se corrige el nombre; un empleado solo borra lugares vacios y el producto nunca se borra", async () => {
    const creado = await (await pedir("/agregar-producto", dueno, { nombre: "Queso de prueba", precio: 90, precioPublico: 90, stock: 0, codigo: "LUG-2", unidadVenta: "pieza" })).json();
    const mal = (await (await pedir("/lugares", dueno, { nombre: "Exibidor", tipo: "exhibidor" })).json()).lugar;
    const refri = (await (await pedir("/lugares", dueno, { nombre: "Refri", tipo: "refri" })).json()).lugar;

    assert.equal((await pedir(`/lugares/${mal.id}`, dueno, { nombre: "refri" }, "PATCH")).status, 409);
    assert.equal((await pedir(`/lugares/${mal.id}`, duenoOtro, { nombre: "Robado" }, "PATCH")).status, 404);
    assert.equal((await pedir(`/lugares/${mal.id}`, dueno, { nombre: "Exhibidor" }, "PATCH")).status, 200);
    assert.ok((await lugares(dueno)).some(l => l.nombre === "Exhibidor"));
    await pedir(`/lugares/${refri.id}/productos`, dueno, { productoId: creado.productoId });

    // Empleado aprobado, con horario de todo el dia
    const { url } = await (await pedir("/equipo-invitacion", dueno, {})).json();
    const horario = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, { de: "00:00", a: "00:00" }]));
    const token = (await (await fetch(`${BASE_URL}/unirse/solicitud`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invitacion: new URL(url).searchParams.get("i"), nombre: "Ana", pin: "4821", telefono: "4491234567", horario }) })).json()).token;
    const id = (await (await pedir("/equipo-miembros", dueno)).json()).miembros[0].id;
    await pedir(`/equipo-miembros/${id}`, dueno, { accion: "aprobar" });
    const empleado = (ruta, method) => fetch(`${BASE_URL}${ruta}`, { method, headers: { "x-equipo-token": token } });

    assert.equal((await empleado(`/lugares/${refri.id}`, "DELETE")).status, 403, "tiene productos");
    assert.equal((await empleado(`/lugares/${mal.id}`, "DELETE")).status, 200, "vacio si se puede");
    assert.equal((await pedir(`/lugares/${refri.id}`, duenoOtro, null, "DELETE")).status, 404);
    assert.equal((await pedir(`/lugares/${refri.id}`, dueno, null, "DELETE")).status, 200);
    const queda = await pool.query("SELECT 1 FROM public.productos WHERE id = $1", [creado.productoId]);
    assert.equal(queda.rowCount, 1);
});
