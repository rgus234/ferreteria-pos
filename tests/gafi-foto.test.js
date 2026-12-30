// Identificar por foto: de lo que la IA lee del empaque salen los productos correctos de la lista.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { candidatosDeFoto, prepararFila, leerFotosConIA } = require("../gafi-captura-server");

const lista = [
    { id: 1, codigo_proveedor: "A1", clave_proveedor: "282861", nombre_proveedor: "Broca p/ concreto 1/4 Bosch", marca: "BOSCH", codigo_barras: "" },
    { id: 2, codigo_proveedor: "A2", clave_proveedor: "282870", nombre_proveedor: "Broca p/ concreto 3/8 Bosch", marca: "BOSCH", codigo_barras: "" },
    { id: 3, codigo_proveedor: "A3", clave_proveedor: "T-38", nombre_proveedor: "Broca p/ concreto 3/8 Truper", marca: "TRUPER", codigo_barras: "" },
    { id: 4, codigo_proveedor: "A4", clave_proveedor: "PL20", nombre_proveedor: "Plastilina 20gr verde Kolaloka", marca: "KOLA LOKA", codigo_barras: "4006381333931" }
].map(prepararFila);
const ids = leido => candidatosDeFoto(lista, leido).map(p => p.fila.id);

test("la marca y la medida ponen primero el correcto", () => {
    assert.equal(ids({ tipo: "broca concreto", marca: "Bosch", medida: "3/8", claves: [], busquedas: [] })[0], 2);
    assert.equal(ids({ tipo: "broca concreto", marca: "Truper", medida: "3/8", claves: [], busquedas: [] })[0], 3);
});

test("el codigo de barras y la clave mandan sobre las palabras", () => {
    assert.equal(ids({ tipo: "broca", codigoBarras: "4006381333931", claves: [] })[0], 4);
    assert.equal(ids({ tipo: "broca concreto", marca: "Bosch", claves: ["282861"] })[0], 1);
});

test("sin nada legible no inventa productos", () => {
    assert.deepEqual(ids({ tipo: "", claves: [], busquedas: [] }), []);
});

test("se manda una sola consulta con las dos fotos y la respuesta rara no truena", async () => {
    let pedido;
    const falsa = { messages: { create: async p => { pedido = p; return { content: [{ type: "text", text: "no pude" }] }; } } };
    const leido = await leerFotosConIA(falsa, ["AAAA", "BBBB"]);
    assert.equal(pedido.messages[0].content.filter(c => c.type === "image").length, 2);
    assert.deepEqual(leido.claves, []);
});

test("se dice que coincide: la clave y la medida completa, no un pedazo de otra", () => {
    const { coincidencias } = require("../gafi-captura-server");
    const disco = prepararFila({ id: 9, codigo_proveedor: "287236", clave_proveedor: "858", nombre_proveedor: "Disco diamante 41/2x1.4X7/8 turbo Austr", marca: "AUSTROMEX" });
    assert.deepEqual(coincidencias(disco, { claves: ["858"], marca: "Austromex", medida: "41/2" }), ["la clave 858", "la marca", "la medida"]);
    assert.deepEqual(coincidencias(disco, { claves: [], medida: "1/2" }), []);
});
