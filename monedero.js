// Monedero electronico (primera version): por cada compra el negocio regala un porcentaje como saldo del cliente, y ese saldo se puede gastar
// como forma de pago en una venta siguiente. Apagado por defecto en cada negocio (monedero_config.activo).
//
// - El saldo de un cliente es la SUMA de sus movimientos: 'ganado' (+), 'gastado' (-) y 'reverso' (lo contrario de lo que habia en una venta cancelada).
// - Solo se gana sobre lo que de verdad se pago (el total menos lo pagado con monedero y lo que quedo a credito/fiado).
// - Gastar saldo es parte de la venta: si algo falla, la venta completa se deshace. Ganar saldo NUNCA debe tumbar una venta (va en un SAVEPOINT).
// - Solo con internet: una venta guardada offline no gana ni gasta saldo en esta version.
//
//   GET /monedero/config            -> { activo, porcentaje }
//   PUT /monedero/config            -> { activo, porcentaje }            (solo quien gestiona credito)
//   GET /monedero/cliente/:id       -> { activo, saldo, porcentaje, personalizado }
//   PUT /monedero/cliente/:id/porcentaje -> { porcentaje: numero | null }   porcentaje propio de ese cliente (0 = no gana); null = el general
//   GET /monedero/saldos            -> { activo, saldos: { clienteId: saldo }, porcentajes: { clienteId: porcentaje propio } }
//   GET /monedero/resumen           -> regalado, gastado, saldo vivo y los clientes con mas saldo

const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

const PORCENTAJE_MAXIMO = 10;

let tablaLista = false;

async function asegurarTabla(pool) {
    if (tablaLista) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.monedero_config (
            negocio_id INTEGER PRIMARY KEY REFERENCES public.negocios(id) ON DELETE CASCADE,
            activo BOOLEAN NOT NULL DEFAULT false,
            porcentaje NUMERIC(5,2) NOT NULL DEFAULT 1,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.monedero_movimientos (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            cliente_id INTEGER NOT NULL REFERENCES public.clientes_credito(id) ON DELETE CASCADE,
            historial_id INTEGER,
            tipo TEXT NOT NULL CHECK (tipo IN ('ganado', 'gastado', 'reverso')),
            monto NUMERIC(12,2) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    // Porcentaje propio de un cliente (si no hay fila, vale el general del negocio). 0 = ese cliente no gana saldo.
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.monedero_clientes (
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            cliente_id INTEGER NOT NULL REFERENCES public.clientes_credito(id) ON DELETE CASCADE,
            porcentaje NUMERIC(5,2) NOT NULL CHECK (porcentaje >= 0),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (negocio_id, cliente_id)
        )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monedero_mov_cliente ON public.monedero_movimientos (negocio_id, cliente_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monedero_mov_venta ON public.monedero_movimientos (historial_id)`);
    tablaLista = true;
}

const redondear = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

async function configDelNegocio(db, negocioId) {
    const r = await db.query(`SELECT activo, porcentaje FROM public.monedero_config WHERE negocio_id = $1`, [negocioId]);
    return r.rows[0] ? { activo: Boolean(r.rows[0].activo), porcentaje: Number(r.rows[0].porcentaje) } : { activo: false, porcentaje: 1 };
}

// Porcentaje que gana ESTE cliente: el suyo si tiene uno, si no el general del negocio.
async function porcentajeDelCliente(db, negocioId, clienteId, general) {
    const r = await db.query(`SELECT porcentaje FROM public.monedero_clientes WHERE negocio_id = $1 AND cliente_id = $2`, [negocioId, clienteId]);
    return r.rows[0] ? { porcentaje: Number(r.rows[0].porcentaje), personalizado: true } : { porcentaje: Number(general), personalizado: false };
}

async function saldoDelCliente(db, negocioId, clienteId) {
    const r = await db.query(
        `SELECT COALESCE(SUM(monto), 0) AS saldo FROM public.monedero_movimientos WHERE negocio_id = $1 AND cliente_id = $2`,
        [negocioId, clienteId]
    );
    return redondear(r.rows[0].saldo);
}

function errorDeVenta(mensaje) {
    const error = new Error(mensaje);
    error.esDeMonedero = true;
    return error;
}

// Dentro de la transaccion de la venta. Devuelve { ganado, gastado, saldo } o null si no aplica.
async function aplicarEnVenta(client, { negocioId, clienteId, historialId, total, pagoMonedero, pagoCredito }) {
    const usar = redondear(pagoMonedero || 0);
    const config = await configDelNegocio(client, negocioId);

    if (usar > 0) {
        if (!config.activo) throw errorDeVenta("El monedero no esta activo en este negocio.");
        if (!clienteId) throw errorDeVenta("Para pagar con monedero elige primero al cliente.");
        if (Number(pagoCredito || 0) > 0) throw errorDeVenta("El monedero no se combina con fiado en esta version.");
    }

    if (!config.activo || !clienteId) return null;

    // Un cliente a la vez: evita que dos cobros simultaneos gasten el mismo saldo.
    await client.query(`SELECT pg_advisory_xact_lock($1, $2)`, [Number(negocioId), Number(clienteId)]);

    if (usar > 0) {
        const saldoAntes = await saldoDelCliente(client, negocioId, clienteId);
        if (usar > saldoAntes + 0.001) {
            throw errorDeVenta(`El monedero del cliente solo tiene $${saldoAntes.toFixed(2)}.`);
        }
        await client.query(
            `INSERT INTO public.monedero_movimientos (negocio_id, cliente_id, historial_id, tipo, monto) VALUES ($1, $2, $3, 'gastado', $4)`,
            [negocioId, clienteId, historialId, -usar]
        );
    }

    let ganado = 0;
    const base = redondear(Number(total) - usar - Number(pagoCredito || 0));

    const { porcentaje } = await porcentajeDelCliente(client, negocioId, clienteId, config.porcentaje);

    if (base > 0 && porcentaje > 0) {
        ganado = redondear(base * porcentaje / 100);

        if (ganado > 0) {
            // Ganar saldo nunca debe tumbar el cobro: si esto falla, se deshace solo esto y la venta sigue.
            await client.query("SAVEPOINT antes_ganar_monedero");
            try {
                await client.query(
                    `INSERT INTO public.monedero_movimientos (negocio_id, cliente_id, historial_id, tipo, monto) VALUES ($1, $2, $3, 'ganado', $4)`,
                    [negocioId, clienteId, historialId, ganado]
                );
            } catch (error) {
                await client.query("ROLLBACK TO SAVEPOINT antes_ganar_monedero");
                console.warn("No se pudo guardar el saldo ganado del monedero:", error.message);
                ganado = 0;
            }
        }
    }

    return { ganado, gastado: usar, saldo: await saldoDelCliente(client, negocioId, clienteId) };
}

// Venta cancelada: se regresa lo gastado y se quita lo ganado. Solo si ese cobro movio el monedero.
async function revertirVenta(client, negocioId, historialId) {
    const movimientos = await client.query(
        `SELECT cliente_id, tipo, monto FROM public.monedero_movimientos
         WHERE negocio_id = $1 AND historial_id = $2 AND tipo IN ('ganado', 'gastado')`,
        [negocioId, historialId]
    );

    for (const m of movimientos.rows) {
        await client.query(
            `INSERT INTO public.monedero_movimientos (negocio_id, cliente_id, historial_id, tipo, monto) VALUES ($1, $2, $3, 'reverso', $4)`,
            [negocioId, m.cliente_id, historialId, -Number(m.monto)]
        );
    }

    return movimientos.rows.length;
}

function instalar(app, pool, requerirAccesoNegocio) {
    asegurarTabla(pool).catch(error => console.warn("Monedero: no se pudo preparar la tabla:", error.message));

    function negocioId(req) {
        const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

        if (!id) {
            const error = new Error("Este equipo no esta vinculado a ningun negocio");
            error.httpStatus = 401;
            throw error;
        }

        return id;
    }

    app.get("/monedero/config", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            res.json({ ok: true, ...(await configDelNegocio(pool, negocioId(req))) });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.put("/monedero/config", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const activo = Boolean(req.body?.activo);
            const porcentaje = redondear(Number(req.body?.porcentaje));

            if (!(porcentaje > 0 && porcentaje <= PORCENTAJE_MAXIMO)) {
                res.status(400).json({ ok: false, error: `El porcentaje debe ser mayor a 0 y de maximo ${PORCENTAJE_MAXIMO}%.` });
                return;
            }

            await pool.query(
                `INSERT INTO public.monedero_config (negocio_id, activo, porcentaje, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (negocio_id) DO UPDATE SET activo = EXCLUDED.activo, porcentaje = EXCLUDED.porcentaje, updated_at = NOW()`,
                [id, activo, porcentaje]
            );
            res.json({ ok: true, activo, porcentaje });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/monedero/cliente/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const config = await configDelNegocio(pool, id);
            const clienteId = Number(req.params.id);
            const saldo = config.activo ? await saldoDelCliente(pool, id, clienteId) : 0;
            const propio = await porcentajeDelCliente(pool, id, clienteId, config.porcentaje);
            res.json({ ok: true, activo: config.activo, saldo, porcentaje: propio.porcentaje, personalizado: propio.personalizado });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.put("/monedero/cliente/:id/porcentaje", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const clienteId = Number(req.params.id);
            const crudo = req.body?.porcentaje;

            const cliente = Number.isInteger(clienteId) ? (await pool.query(`SELECT id FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2`, [clienteId, id])).rows[0] : null;
            if (!cliente) { res.status(404).json({ ok: false, error: "Ese cliente no existe." }); return; }

            // null (o vacio) = volver al porcentaje general.
            if (crudo === null || crudo === undefined || crudo === "") {
                await pool.query(`DELETE FROM public.monedero_clientes WHERE negocio_id = $1 AND cliente_id = $2`, [id, clienteId]);
                const general = await configDelNegocio(pool, id);
                res.json({ ok: true, porcentaje: general.porcentaje, personalizado: false });
                return;
            }

            const porcentaje = redondear(Number(crudo));
            if (!Number.isFinite(porcentaje) || porcentaje < 0 || porcentaje > PORCENTAJE_MAXIMO) {
                res.status(400).json({ ok: false, error: `El porcentaje debe estar entre 0 y ${PORCENTAJE_MAXIMO}%.` });
                return;
            }

            await pool.query(
                `INSERT INTO public.monedero_clientes (negocio_id, cliente_id, porcentaje, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (negocio_id, cliente_id) DO UPDATE SET porcentaje = EXCLUDED.porcentaje, updated_at = NOW()`,
                [id, clienteId, porcentaje]
            );
            res.json({ ok: true, porcentaje, personalizado: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Para pintar el saldo en la lista de clientes y en el selector del cobro, sin una consulta por cliente.
    app.get("/monedero/saldos", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const config = await configDelNegocio(pool, id);
            const saldos = {};
            const porcentajes = {};

            if (config.activo) {
                (await pool.query(`SELECT cliente_id, ROUND(SUM(monto), 2) AS saldo FROM public.monedero_movimientos WHERE negocio_id = $1 GROUP BY cliente_id`, [id]))
                    .rows.forEach(f => { saldos[f.cliente_id] = Number(f.saldo); });
                (await pool.query(`SELECT cliente_id, porcentaje FROM public.monedero_clientes WHERE negocio_id = $1`, [id]))
                    .rows.forEach(f => { porcentajes[f.cliente_id] = Number(f.porcentaje); });
            }

            res.json({ ok: true, activo: config.activo, porcentajeGeneral: config.porcentaje, saldos, porcentajes });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/monedero/resumen", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const totales = await pool.query(
                `SELECT
                    COALESCE(SUM(monto) FILTER (WHERE tipo = 'ganado'), 0) AS ganado,
                    COALESCE(SUM(monto) FILTER (WHERE tipo = 'gastado'), 0) AS gastado,
                    COALESCE(SUM(monto) FILTER (WHERE tipo = 'reverso'), 0) AS reversos,
                    COALESCE(SUM(monto), 0) AS saldo_vivo
                 FROM public.monedero_movimientos WHERE negocio_id = $1`,
                [id]
            );
            const clientes = await pool.query(
                `SELECT c.id, c.nombre, c.telefono, ROUND(SUM(m.monto), 2) AS saldo
                 FROM public.monedero_movimientos m
                 JOIN public.clientes_credito c ON c.id = m.cliente_id AND c.negocio_id = m.negocio_id
                 WHERE m.negocio_id = $1
                 GROUP BY c.id, c.nombre, c.telefono
                 HAVING SUM(m.monto) > 0.004
                 ORDER BY SUM(m.monto) DESC
                 LIMIT 20`,
                [id]
            );
            const t = totales.rows[0];
            res.json({
                ok: true,
                regalado: redondear(t.ganado),
                gastado: redondear(-t.gastado),
                saldoVivo: redondear(t.saldo_vivo),
                clientes: clientes.rows.map(c => ({ id: c.id, nombre: c.nombre, telefono: c.telefono, saldo: Number(c.saldo) }))
            });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
module.exports.asegurarTabla = asegurarTabla;
module.exports.aplicarEnVenta = aplicarEnVenta;
module.exports.revertirVenta = revertirVenta;
module.exports.saldoDelCliente = saldoDelCliente;
module.exports.configDelNegocio = configDelNegocio;
