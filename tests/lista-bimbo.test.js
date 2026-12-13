// "¿Es alguno de estos?": busqueda en la lista de Bimbo y aprendizaje del codigo en el Catalogo Maestro.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { LISTA_BIMBO, buscarEnLista } = require("../public/js/lista-bimbo.js");

const codigoNuevo = () => {
    const base = "29" + String(Date.now()).slice(-10);
    const suma = base.split("").reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
    return base + ((10 - suma % 10) % 10);
};

test("busca por el principio de las palabras, sin acentos", () => {
    assert.ok(buscarEnLista("nito").some(p => p.nombre === "Nito 62 g"));
    assert.ok(buscarEnLista("pan tost").every(p => /tostad/i.test(p.nombre)));
    assert.ok(buscarEnLista("panque mar").some(p => p.nombre === "Panqué Mármol 280 g"));
    assert.deepStrictEqual(buscarEnLista("ni"), []);
    assert.deepStrictEqual(buscarEnLista("coca cola"), []);
});

test("las fotos anunciadas existen y no hay numeros repetidos", () => {
    assert.strictEqual(new Set(LISTA_BIMBO.map(p => p.n)).size, LISTA_BIMBO.length);
    for (const p of LISTA_BIMBO) {
        assert.ok(p.nombre && p.marca && p.precio > 0, `renglon ${p.n}`);
        if (p.foto) assert.ok(fs.existsSync(path.join(__dirname, "..", "public", p.foto)), p.foto);
    }
});

test("el archivo publico no lleva el precio de mayoreo", () => {
    assert.ok(!fs.readFileSync(path.join(__dirname, "..", "public", "js", "lista-bimbo.js"), "utf8").includes("18.26"));
});

test("aprende el codigo solo si la tienda guardo el producto, y nunca pisa lo conocido", { skip: !process.env.DATABASE_URL }, async () => {
    assert.ok(/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL), "solo contra la base de copia");
    const pool = require("../db");
    const { aprenderDeLista } = require("../listas-proveedor-server");
    const negocio = (await pool.query("SELECT id FROM public.negocios ORDER BY id LIMIT 1")).rows[0].id;
    const codigo = codigoNuevo();
    const item = LISTA_BIMBO.find(p => p.foto);
    try {
        assert.strictEqual((await aprenderDeLista(pool, negocio, codigo, item.n)).motivo, "sin_producto");
        assert.strictEqual((await aprenderDeLista(pool, negocio, "123", item.n)).motivo, "dato_invalido");
        await pool.query("INSERT INTO public.productos (negocio_id, codigo, nombre, precio, stock) VALUES ($1, $2, 'prueba lista', 1, 0)", [negocio, codigo]);
        assert.deepStrictEqual(await aprenderDeLista(pool, negocio, codigo, item.n), { ok: true, nuevo: true });
        const maestro = (await pool.query("SELECT nombre, marca, imagen IS NOT NULL AS foto FROM public.catalogo_maestro_productos WHERE codigo = $1", [codigo])).rows[0];
        assert.deepStrictEqual(maestro, { nombre: item.nombre, marca: item.marca, foto: true });
        assert.strictEqual((await pool.query("SELECT 1 FROM public.banco_imagenes_producto WHERE codigo = $1", [codigo])).rowCount, 1);
        const otro = LISTA_BIMBO.find(p => p.n !== item.n);
        assert.deepStrictEqual(await aprenderDeLista(pool, negocio, codigo, otro.n), { ok: true, nuevo: false });
    } finally {
        await pool.query("DELETE FROM public.productos WHERE negocio_id = $1 AND codigo = $2", [negocio, codigo]);
        await pool.query("DELETE FROM public.banco_imagenes_producto WHERE codigo = $1", [codigo]);
        await pool.query("DELETE FROM public.catalogo_maestro_productos WHERE codigo = $1", [codigo]);
        await pool.end();
    }
});
