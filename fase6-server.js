const { DEFAULT_NEGOCIO_SLUG } = require("./tenant");
const { avisoCajaOlvidada } = require("./caja-olvidada");
const { cajaCompartida, duenoDeCaja, empleadoConPin, cajasDeHoy } = require("./caja-compartida");
const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

module.exports = (app, pool, requerirAccesoNegocio) => {
    let listo = false;

    const n = valor => {
        const numero = Number(valor);
        return Number.isFinite(numero) ? numero : 0;
    };

    // Resuelve el negocio a partir del token ya verificado por
    // requerirAccesoNegocio (server.js) -- ya no confia en un slug sin
    // autenticar. Misma forma de retorno que antes (id/slug/nombre/...).
    async function negocioActual(req) {
        const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

        if (!negocioId) {
            const error = new Error("Este equipo no esta vinculado a ningun negocio");
            error.httpStatus = 401;
            throw error;
        }

        const resultado = await pool.query(
            `SELECT id, slug, nombre, giro, estado, plan FROM public.negocios WHERE id = $1 LIMIT 1`,
            [negocioId]
        );

        if (resultado.rows.length === 0) {
            const error = new Error("Negocio no encontrado");
            error.httpStatus = 404;
            throw error;
        }

        return resultado.rows[0];
    }

    async function asegurar() {
        if (listo) return;

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.turnos_caja (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                usuario TEXT NOT NULL DEFAULT '',
                fondo_inicial NUMERIC(12,2) NOT NULL DEFAULT 0,
                estado TEXT NOT NULL DEFAULT 'abierto'
                    CHECK (estado IN ('abierto','cerrado')),
                abierto_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                cerrado_at TIMESTAMPTZ,
                efectivo_contado NUMERIC(12,2),
                tarjeta_contado NUMERIC(12,2),
                transferencia_contado NUMERIC(12,2),
                credito_contado NUMERIC(12,2),
                ventas_calculadas NUMERIC(12,2) NOT NULL DEFAULT 0,
                entradas_calculadas NUMERIC(12,2) NOT NULL DEFAULT 0,
                salidas_calculadas NUMERIC(12,2) NOT NULL DEFAULT 0,
                esperado_efectivo NUMERIC(12,2) NOT NULL DEFAULT 0,
                diferencia NUMERIC(12,2) NOT NULL DEFAULT 0,
                notas TEXT NOT NULL DEFAULT ''
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.movimientos_caja (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                turno_id INTEGER REFERENCES public.turnos_caja(id) ON DELETE SET NULL,
                tipo TEXT NOT NULL CHECK (tipo IN ('entrada','salida')),
                concepto TEXT NOT NULL DEFAULT '',
                monto NUMERIC(12,2) NOT NULL CHECK (monto > 0),
                metodo TEXT NOT NULL DEFAULT 'efectivo',
                referencia TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        await pool.query(`
            ALTER TABLE public.turnos_caja
            ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
        `);

        await pool.query(`
            ALTER TABLE public.movimientos_caja
            ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
        `);

        await pool.query(
            `
            UPDATE public.turnos_caja
            SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
            WHERE negocio_id IS NULL
            `,
            [DEFAULT_NEGOCIO_SLUG]
        );

        await pool.query(`
            UPDATE public.movimientos_caja m
            SET negocio_id = t.negocio_id
            FROM public.turnos_caja t
            WHERE m.turno_id = t.id
            AND m.negocio_id IS NULL
        `);

        await pool.query(
            `
            UPDATE public.movimientos_caja
            SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
            WHERE negocio_id IS NULL
            `,
            [DEFAULT_NEGOCIO_SLUG]
        );

        // El corte de caja ahora cuenta los abonos por turno: la columna debe existir aunque todavia no se haya cobrado ningun abono.
        await pool.query(`
            ALTER TABLE IF EXISTS public.movimientos_credito
            ADD COLUMN IF NOT EXISTS turno_id INTEGER
        `);

        await pool.query(`
            ALTER TABLE public.historial_ventas
            ADD COLUMN IF NOT EXISTS metodo_pago TEXT NOT NULL DEFAULT 'efectivo'
        `);

        await pool.query(`
            ALTER TABLE public.historial_ventas
            ADD COLUMN IF NOT EXISTS pago_efectivo NUMERIC(12,2) NOT NULL DEFAULT 0
        `);

        await pool.query(`
            ALTER TABLE public.historial_ventas
            ADD COLUMN IF NOT EXISTS pago_tarjeta NUMERIC(12,2) NOT NULL DEFAULT 0
        `);

        await pool.query(`
            ALTER TABLE public.historial_ventas
            ADD COLUMN IF NOT EXISTS pago_transferencia NUMERIC(12,2) NOT NULL DEFAULT 0
        `);

        await pool.query(`
            ALTER TABLE public.historial_ventas
            ADD COLUMN IF NOT EXISTS pago_credito NUMERIC(12,2) NOT NULL DEFAULT 0
        `);

        listo = true;
    }

    // empleadoId opcional: si viene (negocio con "usuarios del sistema"
    // -- header x-empleado-id), resuelve el turno abierto de ESE
    // empleado especifico, no "el mas reciente del negocio" -- asi un
    // cajero de la tarde puede tener su propio turno abierto sin
    // interferir con el de la manana. Sin empleadoId, mismo
    // comportamiento negocio-wide de siempre (negocios sin ese sistema).
    async function turnoAbierto(negocioId, client = pool, empleadoId = null) {
        await asegurar();
        empleadoId = await duenoDeCaja(client, negocioId, empleadoId);

        const resultado = await client.query(`
            SELECT *
            FROM public.turnos_caja
            WHERE estado = 'abierto'
            AND negocio_id = $1
            AND ($2::integer IS NULL OR empleado_id = $2)
            ORDER BY abierto_at DESC
            LIMIT 1
        `, [negocioId, empleadoId]);

        return resultado.rows[0] || null;
    }

    function empleadoIdDeRequest(req) {
        return Number(req.headers["x-empleado-id"]) || null;
    }

    async function resumenTurno(turno, client = pool) {
        const hasta = turno.cerrado_at || new Date();

        // historial_ventas.fecha es TIMESTAMP sin zona (columna legada),
        // mientras que turnos_caja.abierto_at/cerrado_at SI tienen zona.
        // node-postgres interpreta timestamps sin zona con la zona local
        // del proceso, no UTC -- sin el cast explicito, esta comparacion
        // podia excluir ventas reales del turno (bug encontrado al
        // agregar el primer test que hacia una venta real entre abrir y
        // cerrar turno).
        const ventas = await client.query(`
            SELECT
                COALESCE(SUM(total), 0) AS total,
                COUNT(*) AS transacciones,
                COALESCE(SUM(
                    CASE
                        WHEN pago_efectivo > 0 THEN pago_efectivo
                        WHEN metodo_pago = 'efectivo' THEN total
                        ELSE 0
                    END
                ), 0) AS efectivo,
                COALESCE(SUM(pago_tarjeta), 0) AS tarjeta,
                COALESCE(SUM(pago_transferencia), 0) AS transferencia,
                COALESCE(SUM(pago_credito), 0) AS credito
            FROM public.historial_ventas
            WHERE negocio_id = $1
            AND estado = 'completada'
            AND (
                turno_id = $4
                OR (turno_id IS NULL AND (fecha AT TIME ZONE 'UTC') >= $2 AND (fecha AT TIME ZONE 'UTC') <= $3)
            )
        `, [turno.negocio_id, turno.abierto_at, hasta, turno.id]);

        const movimientos = await client.query(`
            SELECT
                COALESCE(SUM(monto) FILTER (WHERE tipo = 'entrada'), 0) AS entradas,
                COALESCE(SUM(monto) FILTER (WHERE tipo = 'salida'), 0) AS salidas,
                COALESCE(SUM(monto) FILTER (WHERE tipo = 'entrada' AND metodo = 'efectivo'), 0) AS entradas_efectivo,
                COALESCE(SUM(monto) FILTER (WHERE tipo = 'salida' AND metodo = 'efectivo'), 0) AS salidas_efectivo
            FROM public.movimientos_caja
            WHERE turno_id = $1
            AND negocio_id = $2
        `, [turno.id, turno.negocio_id]);

        // Abonos a credito cobrados durante este turno -- antes no se
        // contaban para nada en el corte de caja, aunque un abono en
        // efectivo si mete dinero real al cajon (y uno con tarjeta/
        // transferencia igual deberia aparecer en el resumen del dia,
        // aunque no cuente para el efectivo esperado). fecha ya es
        // TIMESTAMPTZ (a diferencia de historial_ventas.fecha), no hace
        // falta el cast AT TIME ZONE de la consulta de arriba.
        const abonos = await client.query(`
            SELECT
                COALESCE(SUM(monto) FILTER (WHERE metodo_pago = 'efectivo'), 0) AS efectivo,
                COALESCE(SUM(monto) FILTER (WHERE metodo_pago = 'tarjeta'), 0) AS tarjeta,
                COALESCE(SUM(monto) FILTER (WHERE metodo_pago = 'transferencia'), 0) AS transferencia
            FROM public.movimientos_credito
            WHERE negocio_id = $1
            AND tipo = 'abono'
            AND (
                turno_id = $4
                OR (turno_id IS NULL AND fecha >= $2 AND fecha <= $3)
            )
        `, [turno.negocio_id, turno.abierto_at, hasta, turno.id]);

        const venta = ventas.rows[0];
        const abono = abonos.rows[0];
        const entradas = n(movimientos.rows[0].entradas);
        const salidas = n(movimientos.rows[0].salidas);
        // Solo el efectivo mueve el cajon: un pago a proveedor por transferencia no debe bajar el efectivo esperado.
        const esperado = n(turno.fondo_inicial) + n(venta.efectivo) + n(abono.efectivo) + n(movimientos.rows[0].entradas_efectivo) - n(movimientos.rows[0].salidas_efectivo);

        return {
            turno,
            ventas: n(venta.total),
            transacciones: Number(venta.transacciones || 0),
            efectivo: n(venta.efectivo),
            tarjeta: n(venta.tarjeta),
            transferencia: n(venta.transferencia),
            credito: n(venta.credito),
            abonoEfectivo: n(abono.efectivo),
            abonoTarjeta: n(abono.tarjeta),
            abonoTransferencia: n(abono.transferencia),
            entradas,
            salidas,
            esperado_efectivo: esperado
        };
    }

    async function resumenAyer(negocioId) {
        const resultado = await pool.query(`
            SELECT
                COALESCE(SUM(total), 0) AS total,
                COUNT(*) AS transacciones
            FROM public.historial_ventas
            WHERE negocio_id = $1
            AND estado = 'completada'
            AND ((fecha AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City') >= date_trunc('day', NOW() AT TIME ZONE 'America/Mexico_City') - INTERVAL '1 day'
            AND ((fecha AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City') < date_trunc('day', NOW() AT TIME ZONE 'America/Mexico_City')
        `, [negocioId]);

        const fila = resultado.rows[0];
        return {
            ventas: n(fila.total),
            transacciones: Number(fila.transacciones || 0),
            ticket_promedio: Number(fila.transacciones || 0) > 0 ? n(fila.total) / Number(fila.transacciones) : 0
        };
    }

    async function datosCajonCompartido(negocioId) {
        if (!(await cajaCompartida(pool, negocioId))) return { compartida: false };

        const empleados = (await pool.query("SELECT e.id, e.nombre, e.rol, to_jsonb(e) ->> 'color_avatar' AS color FROM public.empleados e WHERE e.negocio_id = $1 AND e.activo = true ORDER BY e.nombre", [negocioId])).rows;
        return { compartida: true, empleados, hoy: await cajasDeHoy(pool, negocioId, resumenTurno) };
    }

    // Prender o apagar "un solo cajon". Para prenderlo no puede haber dos o mas cajas abiertas (no se sabria cual es).
    app.put("/caja/compartida", requerirAccesoNegocio, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);
            const activo = req.body?.activo === true;

            if (activo) {
                const abiertas = (await pool.query("SELECT COUNT(*)::int AS n FROM public.turnos_caja WHERE negocio_id = $1 AND estado = 'abierto'", [negocio.id])).rows[0].n;
                if (abiertas > 1) {
                    res.status(409).json({ ok: false, error: `Primero cierra las cajas abiertas: hay ${abiertas}.` });
                    return;
                }
            }

            await pool.query("ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS funciones_beta JSONB NOT NULL DEFAULT '{}'::jsonb");
            await pool.query("UPDATE public.negocios SET funciones_beta = COALESCE(funciones_beta, '{}'::jsonb) || jsonb_build_object('caja_compartida', $2::boolean) WHERE id = $1", [negocio.id, activo]);
            res.json({ ok: true, compartida: activo });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Entregar caja: el que sale cuenta y deja un fondo; el que entra confirma con su PIN. Una se cierra y la otra se abre juntas.
    app.post("/caja/entregar", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_CORTE), async (req, res) => {
        const { efectivoContado, fondoSiguiente, empleadoEntraId, pin, notas } = req.body || {};
        const vacio = valor => valor === undefined || valor === null || String(valor).trim() === "";

        if (vacio(efectivoContado) || n(efectivoContado) < 0) { res.status(400).json({ error: "Escribe cuanto efectivo contaste en la caja" }); return; }
        if (vacio(fondoSiguiente) || n(fondoSiguiente) < 0) { res.status(400).json({ error: "Escribe cuanto dinero se queda en el cajon" }); return; }
        if (n(fondoSiguiente) > n(efectivoContado)) { res.status(400).json({ error: "No puede quedarse mas dinero del que contaste" }); return; }

        let client;
        try {
            await asegurar();
            const negocio = await negocioActual(req);
            if (!(await cajaCompartida(pool, negocio.id))) { res.status(400).json({ error: "Este negocio no usa un solo cajon" }); return; }

            const quien = await empleadoConPin(pool, negocio.id, Number(empleadoEntraId) || 0, pin);
            if (quien.bloqueado) { res.status(429).json({ error: "Demasiados intentos. Espera unos minutos." }); return; }
            if (!quien.empleado) { res.status(401).json({ error: "PIN incorrecto" }); return; }

            client = await pool.connect();
            await client.query("BEGIN");

            const actual = (await client.query("SELECT * FROM public.turnos_caja WHERE negocio_id = $1 AND estado = 'abierto' ORDER BY abierto_at DESC LIMIT 1 FOR UPDATE", [negocio.id])).rows[0];
            if (!actual) { await client.query("ROLLBACK"); res.status(400).json({ error: "No hay una caja abierta que entregar" }); return; }
            if (actual.empleado_id === quien.empleado.id) { await client.query("ROLLBACK"); res.status(400).json({ error: "La caja ya es de esa persona" }); return; }

            const resumen = await resumenTurno(actual, client);
            const efectivo = n(efectivoContado);
            const fondo = n(fondoSiguiente);
            const nota = [String(notas || "").trim().slice(0, 200), `Entregada a ${quien.empleado.nombre}: se quedan $${fondo.toFixed(2)} y se retiran $${(efectivo - fondo).toFixed(2)}`].filter(Boolean).join(". ");

            const cerrada = (await client.query(
                `UPDATE public.turnos_caja SET estado = 'cerrado', cerrado_at = NOW(), efectivo_contado = $1,
                    ventas_calculadas = $2, entradas_calculadas = $3, salidas_calculadas = $4, esperado_efectivo = $5, diferencia = $6, notas = $7
                 WHERE id = $8 RETURNING *`,
                [efectivo, n(resumen.ventas), n(resumen.entradas), n(resumen.salidas), n(resumen.esperado_efectivo), efectivo - n(resumen.esperado_efectivo), nota, actual.id]
            )).rows[0];

            const nueva = (await client.query(
                "INSERT INTO public.turnos_caja (negocio_id, usuario, fondo_inicial, notas, empleado_id) VALUES ($1, $2, $3, $4, $5) RETURNING *",
                [negocio.id, quien.empleado.nombre, fondo, `Recibida de ${actual.usuario || "la caja anterior"}`, quien.empleado.id]
            )).rows[0];

            await client.query("COMMIT");
            res.json({ ok: true, cerrada, nueva, diferencia: Number(cerrada.diferencia) });
        } catch (error) {
            if (client) await client.query("ROLLBACK").catch(() => {});
            responderError(res, error);
        } finally {
            if (client) client.release();
        }
    });

    app.get("/caja/turno-activo", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            const turno = await turnoAbierto(negocio.id, pool, empleadoIdDeRequest(req));

            res.json({
                turno,
                resumen: turno ? await resumenTurno(turno) : null,
                resumenAyer: await resumenAyer(negocio.id),
                aviso: await avisoCajaOlvidada(pool, turno),
                ...(await datosCajonCompartido(negocio.id))
            });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/caja/abrir", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_CORTE), async (req, res) => {
        const { usuario, fondoInicial, notas } = req.body;

        if (n(fondoInicial) < 0) {
            res.status(400).json({ error: "El fondo inicial no puede ser negativo" });
            return;
        }

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            const empleadoId = empleadoIdDeRequest(req);
            const abierto = await turnoAbierto(negocio.id, pool, empleadoId);

            if (abierto) {
                res.status(400).json({
                    error: "Ya hay un turno abierto",
                    turno: abierto
                });
                return;
            }

            const resultado = await pool.query(`
                INSERT INTO public.turnos_caja
                    (negocio_id, usuario, fondo_inicial, notas, empleado_id)
                VALUES ($1,$2,$3,$4,$5)
                RETURNING *
            `, [
                negocio.id,
                usuario || "",
                n(fondoInicial),
                notas || "",
                empleadoId
            ]);

            res.json({ turno: resultado.rows[0] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/caja/movimientos", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);
            const turno = await turnoAbierto(negocio.id, pool, empleadoIdDeRequest(req));

            const params = [negocio.id];
            let where = "WHERE negocio_id = $1";

            if (req.query.turnoId || turno?.id) {
                params.push(req.query.turnoId || turno.id);
                where += " AND turno_id = $2";
            }

            const resultado = await pool.query(`
                SELECT *
                FROM public.movimientos_caja
                ${where}
                ORDER BY created_at DESC
                LIMIT 80
            `, params);

            res.json({ movimientos: resultado.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/caja/movimientos", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_CORTE), async (req, res) => {
        const { tipo, concepto, monto, metodo, referencia } = req.body;

        if (!["entrada", "salida"].includes(tipo) || n(monto) <= 0) {
            res.status(400).json({ error: "Tipo y monto validos requeridos" });
            return;
        }

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            const turno = await turnoAbierto(negocio.id, pool, empleadoIdDeRequest(req));

            if (!turno) {
                res.status(400).json({ error: "Abre turno antes de registrar movimientos" });
                return;
            }

            const resultado = await pool.query(`
                INSERT INTO public.movimientos_caja
                    (negocio_id, turno_id, tipo, concepto, monto, metodo, referencia)
                VALUES ($1,$2,$3,$4,$5,$6,$7)
                RETURNING *
            `, [
                negocio.id,
                turno.id,
                tipo,
                concepto || "",
                n(monto),
                metodo || "efectivo",
                referencia || ""
            ]);

            res.json({
                movimiento: resultado.rows[0],
                resumen: await resumenTurno(turno)
            });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/caja/cerrar", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_CORTE), async (req, res) => {
        const {
            efectivoContado,
            tarjetaContado,
            transferenciaContado,
            creditoContado,
            notas
        } = req.body;

        // Sin el efectivo contado el corte quedaba con una diferencia falsa (se tomaba como $0 contados).
        if (efectivoContado === undefined || efectivoContado === null || String(efectivoContado).trim() === "" || n(efectivoContado) < 0) {
            res.status(400).json({ error: "Escribe cuanto efectivo contaste en la caja" });
            return;
        }

        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            const empleadoId = await duenoDeCaja(client, negocio.id, empleadoIdDeRequest(req));
            await client.query("BEGIN");

            const turno = await client.query(`
                SELECT *
                FROM public.turnos_caja
                WHERE estado = 'abierto'
                AND negocio_id = $1
                AND ($2::integer IS NULL OR empleado_id = $2)
                ORDER BY abierto_at DESC
                LIMIT 1
                FOR UPDATE
            `, [negocio.id, empleadoId]);

            if (!turno.rows.length) {
                await client.query("ROLLBACK");
                res.status(400).json({ error: "No hay turno abierto" });
                return;
            }

            const actual = turno.rows[0];
            const resumen = await resumenTurno(actual, client);
            const efectivo = n(efectivoContado);
            const diferencia = efectivo - n(resumen.esperado_efectivo);

            const resultado = await client.query(`
                UPDATE public.turnos_caja
                SET
                    estado = 'cerrado',
                    cerrado_at = NOW(),
                    efectivo_contado = $1,
                    tarjeta_contado = $2,
                    transferencia_contado = $3,
                    credito_contado = $4,
                    ventas_calculadas = $5,
                    entradas_calculadas = $6,
                    salidas_calculadas = $7,
                    esperado_efectivo = $8,
                    diferencia = $9,
                    notas = $10
                WHERE id = $11
                AND negocio_id = $12
                RETURNING *
            `, [
                efectivo,
                n(tarjetaContado),
                n(transferenciaContado),
                n(creditoContado),
                n(resumen.ventas),
                n(resumen.entradas),
                n(resumen.salidas),
                n(resumen.esperado_efectivo),
                diferencia,
                notas || actual.notas || "",
                actual.id,
                negocio.id
            ]);

            await client.query("COMMIT");

            res.json({
                turno: resultado.rows[0],
                resumen
            });
        } catch (error) {
            await client.query("ROLLBACK");
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    app.get("/caja/cortes", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const resultado = await pool.query(`
                SELECT *
                FROM public.turnos_caja
                WHERE negocio_id = $1
                ORDER BY abierto_at DESC
                LIMIT 50
            `, [negocio.id]);

            res.json({ cortes: resultado.rows });
        } catch (error) {
            responderError(res, error);
        }
    });
};
