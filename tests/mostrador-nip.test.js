// Nexo Mostrador: los perfiles de Mi equipo entran en la computadora con su NIP (perfiles-mostrador.js).
const test = require("node:test");
const assert = require("node:assert");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const perfiles = require("../perfiles-mostrador");
const { asegurarTabla } = require("../equipo-miembros");
const crypto = require("crypto");

const hashCel = pin => { const sal = crypto.randomBytes(16).toString("hex"); return `${sal}:${crypto.scryptSync(pin, sal, 32).toString("hex")}`; };
let negocio;
const miembro = async (nombre, pin, extra = {}) => (await pool.query(
    `INSERT INTO public.equipo_miembros (negocio_id, nombre, pin_hash, token_hash, estado, solo_recargas) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [negocio.negocioId, nombre, hashCel(pin), crypto.randomBytes(32).toString("hex"), extra.estado || "activo", Boolean(extra.solo)])).rows[0].id;

test.before(async () => { negocio = await crearNegocioPrueba("mostrador-nip"); await asegurarTabla(pool); });
test.after(async () => { await borrarNegocioPrueba(negocio.negocioId); await pool.end(); });

test("sin solo_mostrador no hace nada; con el, cada aprobado entra con su NIP y los demas no", async () => {
    const francisco = await miembro("Francisco Pérez", "4821");
    await miembro("Pendiente", "1111", { estado: "pendiente" });
    await miembro("Familia", "2222", { solo: true });
    const id = negocio.negocioId;

    assert.equal(await perfiles.sincronizar(pool, id), false);
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"solo_mostrador": true}'::jsonb WHERE id = $1`, [id]);
    assert.equal(await perfiles.sincronizar(pool, id), true);
    assert.equal((await perfiles.porNip(pool, id, "4821")).length, 0, "sin administrador no se pasa a nadie");
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash) VALUES ($1, 'Administrador', 'Administrador', $2)`, [id, require("../password-utils").hashPassword("778899")]);
    await perfiles.sincronizar(pool, id);
    await perfiles.sincronizar(pool, id); // repetir no duplica
    assert.equal((await perfiles.porNip(pool, id, "778899"))[0].rol, "Administrador");

    const hallados = await perfiles.porNip(pool, id, "4821");
    assert.equal(hallados.length, 1);
    assert.equal(hallados[0].nombre, "Francisco Pérez");
    assert.equal(hallados[0].rol, "Inventario");
    assert.equal(hallados[0].permisos.reportes, false);
    assert.equal((await perfiles.porNip(pool, id, "1111")).length, 0);
    assert.equal((await perfiles.porNip(pool, id, "2222")).length, 0);
    assert.equal(await perfiles.nipOcupado(pool, id, "4821"), true);
    assert.equal(await perfiles.nipOcupado(pool, id, "9090"), false);

    await pool.query(`UPDATE public.equipo_miembros SET estado = 'baja' WHERE id = $1`, [francisco]);
    await perfiles.sincronizar(pool, id);
    assert.equal((await perfiles.porNip(pool, id, "4821")).length, 0, "dado de baja ya no entra");
});
