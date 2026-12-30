const test = require("node:test");
const assert = require("node:assert");
const { buscarProductosParaIA, PREGUNTA_DE_PRODUCTO } = require("../ia-server");

test("busca en inventario y en listas, siempre del mismo negocio y sin costos", async () => {
    const llamadas = [];
    const pool = { query: async (sql, datos) => { llamadas.push({ sql, datos }); return { rows: [] }; } };
    const r = await buscarProductosParaIA(pool, 7, "disco 50%");
    assert.deepEqual(r, { termino: "disco 50%", productos: [], en_listas_de_proveedor: [] });
    assert.equal(llamadas.length, 2);
    for (const l of llamadas) {
        assert.equal(l.datos[0], 7);
        assert.match(l.sql, /negocio_id = \$1/);
        assert.doesNotMatch(l.sql, /precio_distribuidor|precio_medio_mayoreo/);
        assert.deepEqual(l.datos[2], ["%disco%", "%50\\%%"]);
    }
});

test("las preguntas de mostrador se reconocen", () => {
    for (const p of ["que diferencia hay entre el 858 y el 860", "este pegamento sirve para formica?", "cuanto tarda en secar"]) assert.match(p, PREGUNTA_DE_PRODUCTO);
    assert.doesNotMatch("cuanto me deben", PREGUNTA_DE_PRODUCTO);
});
