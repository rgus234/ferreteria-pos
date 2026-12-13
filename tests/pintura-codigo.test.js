// Pintura: el bote "1010-4" se guarda completo, no se confunde con la herramienta 10104 y su foto tiene llave propia.
const { test, after, before } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { sqlLlaveFoto, normalizarCodigoFoto } = require("../llave-foto");

let negocio = null;
before(async () => { await iniciarServidorPrueba(); negocio = await crearNegocioPrueba("pintura-codigo"); });
after(async () => { if (negocio) await borrarNegocioPrueba(negocio.negocioId); await detenerServidorPrueba(); await pool.end(); });

const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });
const alta = cuerpo => fetch(`${BASE_URL}/agregar-producto`, { method: "POST", headers: headers(), body: JSON.stringify(cuerpo) }).then(r => r.status);
const buscar = codigo => fetch(`${BASE_URL}/producto-codigo/${encodeURIComponent(codigo)}`, { headers: headers() }).then(r => r.json());

test("cada bote de pintura se encuentra por su codigo y la herramienta por el suyo", async () => {
    for (const [codigo, nombre] of [["10104", "Herramienta"], ["1010-4", "Pintura 4 L"], ["1010-.250", "Pintura 250 ml"], ["912S-4", "Satinada"]])
        assert.equal(await alta({ nombre, codigo, precio: 10, stock: 1, codigosRelacionados: [codigo, "1010"] }), 200);
    assert.equal((await buscar("10104")).nombre, "Herramienta");
    assert.equal((await buscar("1010-4")).nombre, "Pintura 4 L");
    assert.equal((await buscar("1010-.250")).nombre, "Pintura 250 ml");
    assert.equal((await buscar("912s-4")).nombre, "Satinada");
    const guardados = await pool.query("SELECT codigo FROM public.productos WHERE negocio_id = $1 ORDER BY codigo", [negocio.negocioId]);
    assert.deepEqual(guardados.rows.map(r => r.codigo), ["1010-.250", "1010-4", "10104", "912S-4"]);
});

test("la llave de la foto es la misma en SQL que en el programa", async () => {
    for (const codigo of ["1010-4", "1010-.250", "912s-4", "10104", "PET-15X"]) {
        const r = await pool.query(`SELECT ${sqlLlaveFoto("c")} AS llave FROM (SELECT $1::text AS c) t`, [codigo]);
        assert.equal(r.rows[0].llave, normalizarCodigoFoto(codigo), codigo);
    }
});
