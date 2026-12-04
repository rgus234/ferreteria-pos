// Un solo cajon: una caja abierta a la vez y "Entregar caja" en el cambio de turno.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

let negocio;
let manana;
let tarde;

const llamar = async (ruta, { metodo = "GET", cuerpo, empleado } = {}) => {
    const r = await fetch(`${BASE_URL}${ruta}`, {
        method: metodo,
        headers: { "Content-Type": "application/json", "x-dispositivo-token": negocio.token, ...(empleado ? { "x-empleado-id": String(empleado) } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    return { estado: r.status, datos: await r.json().catch(() => ({})) };
};
const crearEmpleado = async nombre => (await pool.query(
    "INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo) VALUES ($1, $2, 'Administrador', $3, true) RETURNING id",
    [negocio.negocioId, nombre, hashPassword("4821")])).rows[0].id;
const entregar = cuerpo => llamar("/caja/entregar", { metodo: "POST", empleado: tarde, cuerpo });
const abiertas = async () => (await pool.query("SELECT usuario, fondo_inicial FROM public.turnos_caja WHERE negocio_id = $1 AND estado = 'abierto'", [negocio.negocioId])).rows;

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("caja-compartida");
    manana = await crearEmpleado("Manana");
    tarde = await crearEmpleado("Tarde");
});
after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("sin la opcion, cada quien sigue con su propia caja", async () => {
    assert.equal((await llamar("/caja/abrir", { metodo: "POST", empleado: manana, cuerpo: { usuario: "Manana", fondoInicial: 500 } })).estado, 200);
    const otro = await llamar("/caja/turno-activo", { empleado: tarde });
    assert.equal(otro.datos.turno, null);
    assert.equal(otro.datos.compartida, false);
});

test("con un solo cajon, los demas ven la misma caja y no pueden abrir otra", async () => {
    assert.equal((await llamar("/caja/compartida", { metodo: "PUT", empleado: manana, cuerpo: { activo: true } })).estado, 200);
    const otro = await llamar("/caja/turno-activo", { empleado: tarde });
    assert.equal(otro.datos.turno.usuario, "Manana");
    assert.equal(otro.datos.compartida, true);
    assert.equal((await llamar("/caja/abrir", { metodo: "POST", empleado: tarde, cuerpo: { usuario: "Tarde", fondoInicial: 100 } })).estado, 400);
});

test("con un solo cajon, lo que cobra otra persona entra a la caja abierta", async () => {
    const producto = await crearProductoPrueba(negocio.negocioId, { stock: 10, precio: 100 });
    const venta = await llamar("/ventas", { metodo: "POST", empleado: tarde, cuerpo: { productos: [{ id: producto.id, precio: 100, cantidad: 1 }], metodoPago: "efectivo", pagos: { efectivo: 100 } } });
    assert.equal(venta.estado, 200, JSON.stringify(venta.datos));
    const caja = (await llamar("/caja/turno-activo", { empleado: manana })).datos.resumen;
    assert.equal(Number(caja.esperado_efectivo), 600);
});

test("entregar: pide el PIN de quien recibe, cierra una y abre la otra", async () => {
    const base = { efectivoContado: 580, fondoSiguiente: 300, empleadoEntraId: tarde, pin: "4821" };
    assert.equal((await entregar({ ...base, pin: "0000" })).estado, 401);
    assert.equal((await entregar({ ...base, fondoSiguiente: 900 })).estado, 400);
    assert.equal((await entregar({ ...base, empleadoEntraId: manana })).estado, 400, "no se la puede entregar a si mismo");
    assert.equal((await abiertas()).length, 1, "nada cambio");

    const bien = await entregar(base);
    assert.equal(bien.estado, 200, JSON.stringify(bien.datos));
    assert.equal(bien.datos.diferencia, -20, "faltaron 20 y quedan en el turno del que sale");

    const filas = await abiertas();
    assert.deepEqual(filas.map(f => [f.usuario, Number(f.fondo_inicial)]), [["Tarde", 300]]);

    const hoy = (await llamar("/caja/turno-activo", { empleado: manana })).datos.hoy;
    assert.deepEqual(hoy.map(c => [c.usuario, c.abierta, c.diferencia]), [["Manana", false, -20], ["Tarde", true, null]]);
});

test("candado: no se cobra sobre una caja de ayer, salvo con PIN de administrador", async () => {
    const producto = await crearProductoPrueba(negocio.negocioId, { stock: 10, precio: 50 });
    const cobrar = () => llamar("/ventas", { metodo: "POST", empleado: tarde, cuerpo: { productos: [{ id: producto.id, precio: 50, cantidad: 1 }], metodoPago: "efectivo", pagos: { efectivo: 50 } } });
    await pool.query("UPDATE public.turnos_caja SET abierto_at = NOW() - INTERVAL '3 days' WHERE negocio_id = $1 AND estado = 'abierto'", [negocio.negocioId]);

    const frenada = await cobrar();
    assert.equal(frenada.estado, 400);
    assert.equal(frenada.datos.requiereCajaDeHoy, true, JSON.stringify(frenada.datos));

    assert.equal((await llamar("/caja/autorizar-vieja", { metodo: "POST", empleado: tarde, cuerpo: { adminPin: "0000" } })).estado, 401);
    assert.equal((await llamar("/caja/autorizar-vieja", { metodo: "POST", empleado: tarde, cuerpo: { adminPin: "4821" } })).estado, 200);
    assert.equal((await cobrar()).estado, 200, "autorizada por hoy");

    // Sin un solo cajon no hay candado.
    await pool.query("DELETE FROM public.bitacora_acciones WHERE negocio_id = $1", [negocio.negocioId]);
    await llamar("/caja/compartida", { metodo: "PUT", empleado: tarde, cuerpo: { activo: false } });
    assert.equal((await cobrar()).estado, 200);
    await llamar("/caja/compartida", { metodo: "PUT", empleado: tarde, cuerpo: { activo: true } });
});

test("con dos cajas abiertas no se puede prender", async () => {
    await llamar("/caja/compartida", { metodo: "PUT", empleado: tarde, cuerpo: { activo: false } });
    assert.equal((await llamar("/caja/abrir", { metodo: "POST", empleado: manana, cuerpo: { usuario: "Manana", fondoInicial: 0 } })).estado, 200);
    const r = await llamar("/caja/compartida", { metodo: "PUT", empleado: tarde, cuerpo: { activo: true } });
    assert.equal(r.estado, 409);
    assert.match(r.datos.error, /hay 2/);
});
