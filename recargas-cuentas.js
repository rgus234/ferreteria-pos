// Cuenta de Taecel propia de cada negocio. El dueño de Nexo (distribuidor) la da de alta con el metodo RegistroCuenta de Taecel; la respuesta trae las
// claves (key y nip) de la cuenta nueva, que se guardan CIFRADAS aqui y nunca salen del servidor: el dueño del negocio no copia ni pega nada.
// Un negocio con cuenta propia vende con SU saldo en Taecel (no con el del distribuidor) y ve su propio saldo.
const crypto = require("crypto");

let listo = false;

// La clave de cifrado es del servidor (nunca de Taecel: si se regenera el key de Taecel, las cuentas guardadas deben seguir abriendose).
function llaveCifrado(entorno) {
    const base = entorno.TAECEL_CIFRADO || entorno.ADMIN_KEY || entorno.MP_TOKEN_KEY || entorno.MP_CLIENT_SECRET;

    if (!base) throw new Error("Falta TAECEL_CIFRADO (o ADMIN_KEY) para guardar las claves de Taecel de cada negocio.");

    return crypto.createHash("sha256").update(`taecel-cuentas:${base}`).digest();
}

function cifrar(texto, entorno) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", llaveCifrado(entorno), iv);
    const datos = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), datos]).toString("base64");
}

function descifrar(valor, entorno) {
    const b = Buffer.from(String(valor), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", llaveCifrado(entorno), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

async function asegurarTabla(pool) {
    if (listo) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_cuentas (
            negocio_id INTEGER PRIMARY KEY,
            cuenta_id TEXT NOT NULL,
            usuario_id TEXT,
            referencia_pagos TEXT,
            reportar_compra_url TEXT,
            titular TEXT,
            correo TEXT,
            key_cifrada TEXT NOT NULL,
            nip_cifrado TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    listo = true;
}

// Las claves se descifran solo para hablar con Taecel. Si no se pueden abrir (cambio de clave de cifrado) regresa null: el negocio queda sin vender, nunca con claves a medias.
async function obtener(pool, negocioId, entorno = process.env) {
    await asegurarTabla(pool);
    const fila = (await pool.query(`SELECT * FROM public.recargas_cuentas WHERE negocio_id = $1`, [negocioId])).rows[0];

    if (!fila) return null;

    try {
        return { negocioId: fila.negocio_id, cuentaId: fila.cuenta_id, referenciaPagos: fila.referencia_pagos || "", key: descifrar(fila.key_cifrada, entorno), nip: descifrar(fila.nip_cifrado, entorno) };
    } catch (error) {
        return null;
    }
}

async function existe(pool, negocioId) {
    await asegurarTabla(pool);
    return Boolean((await pool.query(`SELECT 1 FROM public.recargas_cuentas WHERE negocio_id = $1`, [negocioId])).rows[0]);
}

async function guardar(pool, { negocioId, cuentaId, usuarioId, referenciaPagos, reportarCompraUrl, titular, correo, key, nip }, entorno = process.env) {
    await asegurarTabla(pool);
    await pool.query(
        `INSERT INTO public.recargas_cuentas (negocio_id, cuenta_id, usuario_id, referencia_pagos, reportar_compra_url, titular, correo, key_cifrada, nip_cifrado)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [negocioId, String(cuentaId), usuarioId != null ? String(usuarioId) : null, referenciaPagos || null, reportarCompraUrl || null, titular || null, correo || null, cifrar(key, entorno), cifrar(nip, entorno)]
    );
}

// Para el panel del administrador: NUNCA incluye las claves.
async function listar(pool) {
    await asegurarTabla(pool);

    return (await pool.query(
        `SELECT c.negocio_id, n.nombre, c.cuenta_id, c.referencia_pagos, c.titular, c.correo, c.created_at
           FROM public.recargas_cuentas c LEFT JOIN public.negocios n ON n.id = c.negocio_id ORDER BY c.created_at DESC LIMIT 200`
    )).rows.map(f => ({ negocioId: f.negocio_id, nombre: f.nombre, cuentaId: f.cuenta_id, referenciaPagos: f.referencia_pagos || "", titular: f.titular || "", correo: f.correo || "", creada: f.created_at }));
}

// Cuantas cuentas se dieron de alta hoy (tope diario del alta automatica).
async function creadasHoy(pool) {
    await asegurarTabla(pool);
    return Number((await pool.query(`SELECT COUNT(*) AS n FROM public.recargas_cuentas WHERE created_at > NOW() - INTERVAL '24 hours'`)).rows[0].n);
}

// A donde se deposita para tener saldo de tiempo aire: la cuenta de Taecel (verificada contra su portal, 2026-12-11) y la referencia de cada negocio en el concepto.
// Taecel da una referencia por bolsa: la de servicios es la misma cambiando el 88 inicial (tiempo aire) por 99.
const referenciaServicios = referencia => /^88\d{6}$/.test(referencia || "") ? "99" + referencia.slice(2) : "";

function deposito(entorno = process.env) {
    return { banco: "Banorte", clabe: entorno.TAECEL_CLABE || "072680013745172379", beneficiario: "IO Enterprise Holding SAPI de CV" };
}

module.exports = { creadasHoy, deposito, referenciaServicios, asegurarTabla, obtener, existe, guardar, listar, cifrar, descifrar };
