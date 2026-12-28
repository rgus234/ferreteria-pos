const test = require("node:test");
const assert = require("node:assert");
const { clasificar, limites, armarTabla } = require("../surtido-calculo");

test("saca pieza y medida del nombre", () => {
    assert.deepStrictEqual(clasificar("Codo 90° PPR,  3/4', FOSET"), { pieza: "codo90", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Codo 90° PPR, 1/2', rosca hembra con inserto metálico"), { pieza: "codo-rosca", medida: "1/2" });
    assert.deepStrictEqual(clasificar("Codo 45° de PPR, 1-1/4' (40mm), FOSET"), { pieza: "codo45", medida: "1-1/4" });
    assert.deepStrictEqual(clasificar("Tubo de 25mm (3/4') PPR hidráulico, 4m, 0.9kg"), { pieza: "tubo", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Reducción de PPR 3/4' x 1/2', FOSET"), { pieza: "reduccion", medida: "3/4" });
    assert.deepStrictEqual(clasificar("VALVULA ESFERA PPR 3/4 "), { pieza: "valvula", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Cople de PPR, 2' (63mm)"), { pieza: "cople", medida: "2" });
    assert.strictEqual(clasificar("Cortadora de tubo ppr"), null);
    assert.strictEqual(clasificar("Codo 90 PVC 1/2"), null);
});

test("sin ventas usa el mínimo inicial y con ventas el de lo vendido", () => {
    assert.strictEqual(limites({ grupo: "especial", medida: "1" }).minimo, 2);
    const lenta = limites({ grupo: "especial", medida: "1", vendido: 3, tickets: 3, diasHistoria: 90 });
    assert.strictEqual(lenta.fuente, "ventas");
    assert.ok(3 >= lenta.minimo, "con 3 piezas de algo que casi no se vende está bien");
    const rapida = limites({ grupo: "comun", medida: "1/2", vendido: 180, tickets: 40, diasHistoria: 90 });
    assert.strictEqual(rapida.minimo, 28);
    assert.strictEqual(rapida.ideal, 60);
});

test("la tabla suma registros repetidos y sugiere solo lo que falta", () => {
    const t = armarTabla([
        { id: 1, nombre: "Codo 90° PPR 3/4", stock: 13, stock_minimo: 3, precio_publico: 12 },
        { id: 2, nombre: "Codo 90° PPR 3/4", stock: 40, stock_minimo: 3, precio_publico: 7.7 },
        { id: 3, nombre: "Tee PPR 1/2", stock: 0, stock_minimo: 3 }
    ], new Map(), 0);
    const casilla = (pieza, medida) => t.filas.find(f => f.clave === pieza).casillas.find(c => c.medida === medida);
    assert.strictEqual(casilla("codo90", "3/4").stock, 53);
    assert.strictEqual(casilla("codo90", "3/4").sugerido, 0);
    assert.strictEqual(casilla("tee", "1/2").estado, "agotado");
    assert.strictEqual(casilla("tee", "1/2").sugerido, 20);
    assert.strictEqual(casilla("curva", "1/2").estado, "sin-alta");
});

test("agrupa por familia y junta los repetidos sin contar servicios", () => {
    const { familiaDe, armarLineas } = require("../surtido-calculo");
    assert.deepStrictEqual(familiaDe({ nombre: "Codo 90 CPVC 1/2", categoria: "Plomeria" }), { familia: "conexiones", sub: "CPVC" });
    assert.deepStrictEqual(familiaDe({ nombre: "Tubo PVC sanitario 2", categoria: "Plomeria" }), { familia: "tuberia", sub: "PVC" });
    assert.deepStrictEqual(familiaDe({ nombre: "Bolsa con 100 pijas 1', punta broca", categoria: "Tornilleria y fijacion" }), { familia: "pijas", sub: "Punta de broca" });
    assert.strictEqual(familiaDe({ nombre: "Adaptador de corriente", categoria: "Electrico" }).familia, "otras");

    const { lineas } = armarLineas([
        { id: 1, nombre: "Martillo 16 oz", stock: 1, stock_minimo: 3 },
        { id: 2, nombre: "Martillo 16 oz", stock: 1, stock_minimo: 3 },
        { id: 3, nombre: "Copia de llave", stock: 0, stock_minimo: 3, tipo_producto: "servicio" },
        { id: 4, nombre: "Codo 90° PPR 1/2", stock: 0, stock_minimo: 3 }
    ], new Map(), 0);
    assert.strictEqual(lineas.length, 2);
    const martillo = lineas.find(l => l.nombre === "Martillo 16 oz");
    assert.deepStrictEqual([martillo.stock, martillo.registros, martillo.sugerido], [2, 2, 4]);
    assert.strictEqual(lineas.find(l => l.llave === "ppr:codo90|1/2").sugerido, 20);
});

test("manda lo que puso el dueño, y 'no volver a pedir' no se sugiere", () => {
    const { sugerirPorVentas, armarLineas } = require("../surtido-calculo");
    assert.deepStrictEqual(sugerirPorVentas({ vendido: 7, tickets: 6, diasHistoria: 175 }), { minimo: 1, maximo: 2, porMes: 1.2 });
    assert.strictEqual(sugerirPorVentas({ vendido: 2, tickets: 2, diasHistoria: 175 }), null);
    const { lineas } = armarLineas([
        { id: 1, nombre: "Guantes M", stock: 1, stock_minimo: 3, stock_maximo: 8 },
        { id: 2, nombre: "Guantes G", stock: 0, stock_minimo: 0, stock_maximo: 0, no_resurtir: true },
        { id: 3, nombre: "Codo 90° PPR 1/2", stock: 4, stock_minimo: 3, stock_maximo: 6 }
    ], new Map(), 0);
    const de = id => lineas.find(l => l.id === id);
    assert.deepStrictEqual([de(1).minimo, de(1).sugerido, de(1).fuente], [3, 7, "tuyo"]);
    assert.deepStrictEqual([de(2).sugerido, de(2).fuente], [0, "no"]);
    assert.deepStrictEqual([de(3).minimo, de(3).sugerido], [3, 0]);
});
