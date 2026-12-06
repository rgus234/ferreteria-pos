// Etiquetas de bascula de La Rinconada: el lector con las etiquetas REALES de las fotos, y las rutas que guardan que producto es cada codigo.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const eb = require("../public/js/etiqueta-bascula.js");
const { pool, crearNegocioPrueba, borrarNegocioPrueba, crearProductoPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

test("lee las etiquetas reales de la bascula Torrey (peso) y su total coincide con lo impreso", () => {
    const casos = [
        ["2100101001239", "100101", 123, 170, 1.23, 209.1],     // San Lorenzo
        ["2001002000584", "001002", 58, 185, 0.58, 107.3],      // Asadero
        ["2001003000248", "001003", 24, 190, 0.24, 45.6],       // Chorizo
        ["2100101008375", "100101", 837, 170, 8.37, 1422.9]     // la primera foto (8.37 kg)
    ];

    for (const [codigo, clave, valor, precioKg, kg, total] of casos) {
        const lec = eb.leer(codigo);
        assert.deepEqual([lec.clave, lec.valor], [clave, valor], codigo);
        const c = eb.calcular("peso", lec.valor, precioKg);
        assert.equal(c.kg, kg, codigo);
        assert.equal(c.importe, total, codigo);
    }
});

test("lee la etiqueta de la otra bascula (importe) y calcula el kilaje con el precio por kilo", () => {
    const lec = eb.leer("2000001198056");
    assert.deepEqual([lec.clave, lec.valor], ["000001", 19805]);
    const c = eb.calcular("importe", lec.valor, 170);
    assert.equal(c.importe, 198.05);
    assert.equal(c.kg, 1.165);
    assert.equal(eb.calcular("importe", lec.valor, 0).kg, null);
});

test("no confunde otros codigos: sin el 2 inicial, de otro largo, o con el digito de control mal", () => {
    assert.equal(eb.leer("7501234567890"), null);
    assert.equal(eb.leer("210010100123"), null);
    assert.equal(eb.leer("2100101001238"), null);   // control mal
    assert.equal(eb.leer("hola"), null);
    assert.equal(eb.leer(""), null);
});

let negocio;
let otro;
let queso;
const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });
const api = async (n, ruta, cuerpo, metodo) => (await fetch(`${BASE_URL}${ruta}`, { method: metodo || (cuerpo ? "POST" : "GET"), headers: headers(n), ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) })).json();

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("bascula");
    otro = await crearNegocioPrueba("bascula-otro");
    queso = await crearProductoPrueba(negocio.negocioId, { nombre: "Queso San Lorenzo", precio: 170, stock: 5 });
});

after(async () => {
    for (const n of [negocio, otro]) if (n) await borrarNegocioPrueba(n.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("aprende un codigo, lo corrige sin duplicar y no se mezcla con otro negocio", async () => {
    const r = await api(negocio, "/bascula/etiquetas", { formato: "peso", clave: "100101", productoId: queso.id });
    assert.equal(r.ok, true);

    await api(negocio, "/bascula/etiquetas", { formato: "peso", clave: "100101", productoId: queso.id });   // otra vez: se actualiza, no se duplica
    await api(negocio, "/bascula/etiquetas", { formato: "importe", clave: "000001", productoId: queso.id }); // el mismo queso en la otra bascula

    const lista = (await api(negocio, "/bascula/etiquetas")).etiquetas;
    assert.deepEqual(lista.map(e => [e.formato, e.clave, e.producto_id]).sort(), [["importe", "000001", queso.id], ["peso", "100101", queso.id]].sort());

    assert.deepEqual((await api(otro, "/bascula/etiquetas")).etiquetas, []);
});

test("rechaza datos malos y productos de otro negocio", async () => {
    const mal = await fetch(`${BASE_URL}/bascula/etiquetas`, { method: "POST", headers: headers(negocio), body: JSON.stringify({ formato: "peso", clave: "12", productoId: queso.id }) });
    assert.equal(mal.status, 400);

    const ajeno = await fetch(`${BASE_URL}/bascula/etiquetas`, { method: "POST", headers: headers(otro), body: JSON.stringify({ formato: "peso", clave: "100101", productoId: queso.id }) });
    assert.equal(ajeno.status, 404);
});

test("olvidar un codigo lo quita", async () => {
    const lista = (await api(negocio, "/bascula/etiquetas")).etiquetas;
    const r = await api(negocio, `/bascula/etiquetas/${lista[0].id}`, null, "DELETE");
    assert.equal(r.borradas, 1);
    assert.equal((await api(negocio, "/bascula/etiquetas")).etiquetas.length, lista.length - 1);
});
