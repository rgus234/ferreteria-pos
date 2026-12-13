const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");

const fuente = fs.readFileSync("public/js/product-inventory.js", "utf8").replace(/\r\n/g, "\n");
const tomar = nombre => fuente.match(new RegExp(`function ${nombre}\\([\\s\\S]*?\\n}`))[0];
const ctx = { todosProductos: [], codigosProducto: p => [ctx.normalizarCodigo(p.codigo)] };
vm.createContext(ctx);
vm.runInContext(tomar("normalizarCodigo") + "\n" + tomar("buscarProductosLocalesPorCodigo"), ctx);
const ids = texto => ctx.buscarProductosLocalesPorCodigo(texto).map(p => p.id);

test("el apostrofo del lector cuenta como guion", () => {
  assert.equal(ctx.normalizarCodigo("1010'.250"), "1010-.250");
  assert.equal(ctx.normalizarCodigo("NX'853"), "NX-853");
  assert.equal(ctx.normalizarCodigo("'7501234567890"), "7501234567890");
  assert.equal(ctx.normalizarCodigo('="0123"'), "0123");
});

test("encuentra el producto guardado con guion o sin el", () => {
  ctx.todosProductos = [{ id: 1, codigo: "NX-853" }, { id: 2, codigo: "1010.250" }, { id: 3, codigo: "7501234567890" }];
  assert.deepEqual([...ids("NX'853")], [1]);
  assert.deepEqual([...ids("1010'.250")], [2]);
  assert.deepEqual([...ids("7501234567890")], [3]);
  assert.deepEqual([...ids("NX854")], []);
});

test("un bote de pintura sin registrar no cobra una herramienta con los mismos digitos", () => {
  ctx.todosProductos = [{ id: 9, codigo: "10104" }];
  assert.deepEqual([...ids("1010'4")], []);
});

test("las fotos de pintura no comparten llave con codigos sin guion", () => {
  const { normalizarCodigoFoto } = require("../llave-foto");
  assert.equal(normalizarCodigoFoto("1010-4"), "PL1010X4");
  assert.equal(normalizarCodigoFoto("1010-.250"), "PL1010X250");
  assert.equal(normalizarCodigoFoto("PL1010X250"), "PL1010X250");
  assert.equal(normalizarCodigoFoto("10104"), "10104");
  assert.equal(normalizarCodigoFoto("PET-15X"), "PET15X");
});
