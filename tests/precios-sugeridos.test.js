const test = require("node:test");
const assert = require("node:assert");
const { precioSugerido } = require("../public/js/precios-sugeridos.js");

test("precio sugerido por la marca segun tamano y variante; sin dato no inventa", () => {
    const de = (n, m) => precioSugerido(n, m)?.precio ?? null;
    assert.strictEqual(de("Coca-Cola 600 ml"), 22);
    assert.strictEqual(de("Coca-Cola Zero 600 ml"), 21);
    assert.strictEqual(de("Coca-Cola 1.5 L"), 34);
    assert.strictEqual(de("Coca-Cola Retornable 1.5 L"), 26);
    assert.strictEqual(de("Coca-Cola Lata 355 ml"), null);
    assert.strictEqual(de("Del Valle Mango 413 ml"), 19);
    assert.strictEqual(de("Bimbo Nito 62 g"), 20);
    assert.strictEqual(de("Totopos Chilaquiles 280 g"), 32);
    assert.strictEqual(de("Pepsi 600 ml"), null);
});

test("la marca Coca-Cola en la ficha no convierte un agua en refresco de cola", () => {
    assert.strictEqual(precioSugerido("Ciel Purificada 1 L", "Coca-Cola").precio, 16);
    assert.strictEqual(precioSugerido("Sidral Mundet 250 ml", "Coca-Cola").precio, 10);
    assert.strictEqual(precioSugerido("Topo Chico 600 ml", "Coca-Cola"), null);
});
