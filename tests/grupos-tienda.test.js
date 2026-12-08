// Nexo Mostrador: cada producto cae solo en su grupo, y lo que se escoge a mano manda.
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../public/js/grupos-tienda.js");

test("se acomoda por marca y por nombre; lo demas es abarrotes", () => {
    const de = (nombre, marca = "") => g.grupoDe({ nombre, marca });
    assert.equal(de("Rajas De Jalapeño La Costeña 220 g", "La Costeña"), "abarrotes");
    assert.equal(de("Azúcar"), "abarrotes");
    assert.equal(de("Elote En Grano"), "abarrotes");
    assert.equal(de("Pan Molido Bimbo 252 g", "Bimbo"), "abarrotes", "despensa aunque sea Bimbo");
    assert.equal(de("Pan Tostado Bimbo 210 g", "Bimbo"), "pan");
    assert.equal(de("Ruffles Queso 48 g", "Sabritas"), "botanas", "la marca pesa mas que la palabra queso");
    assert.equal(de("Fanta Roja 600 ml"), "bebidas");
    assert.equal(de("Queso San Lorenzo"), "cremeria");
    assert.equal(de("Magnum Clásica", "Holanda"), "helados");
});

test("el grupo escogido a mano manda y se guarda con la categoria de siempre", () => {
    assert.equal(g.grupoDe({ nombre: "Huevo", categoria: g.categoriaDe("abarrotes") }), "abarrotes");
    assert.equal(g.categoriaDe("pan"), "Panaderia");
    assert.equal(g.grupoDe({ nombre: "Huevo", categoria: "Herramientas" }), "cremeria", "una categoria ajena no cuenta");
});
