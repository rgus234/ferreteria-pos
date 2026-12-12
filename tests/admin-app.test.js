// "Administrar Nexo" en el celular: solo el negocio del dueño de Nexo puede ver la seccion.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const instalar = require("../admin-app-server");

async function servidor(entorno, negocioId) {
    const app = express();
    instalar(app, null, (req, _res, next) => { req.negocioDispositivo = { negocio_id: negocioId }; next(); }, entorno);
    const s = await new Promise(r => { const x = app.listen(0, "127.0.0.1", () => r(x)); });
    return { s, url: `http://127.0.0.1:${s.address().port}/dueno/admin/acceso` };
}

test("por defecto solo Abarrotes Diaz (29637) ve la seccion; Olimpico no", async () => {
    for (const [id, esperado] of [[29637, true], [1, false], [31521, false]]) {
        const { s, url } = await servidor({}, id);
        assert.equal((await (await fetch(url)).json()).permitido, esperado, `negocio ${id}`);
        s.close();
    }
});

test("NEXO_ADMIN_NEGOCIOS cambia quien la ve", async () => {
    const { s, url } = await servidor({ NEXO_ADMIN_NEGOCIOS: "5, 7" }, 7);
    assert.equal((await (await fetch(url)).json()).permitido, true);
    s.close();
    const otro = await servidor({ NEXO_ADMIN_NEGOCIOS: "5, 7" }, 29637);
    assert.equal((await (await fetch(otro.url)).json()).permitido, false);
    otro.s.close();
});
