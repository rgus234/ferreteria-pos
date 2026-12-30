// Cobro sin venta: pasa una cantidad por la terminal y solo la anota. No es venta: no toca ventas, ganancia, inventario ni efectivo de caja.
const { responderError } = require("./error-utils");

let tablaLista = false;
async function asegurarTabla(pool) {
    if (tablaLista) return;
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.cobros_sin_venta (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL,
            monto NUMERIC(12,2) NOT NULL,
            motivo TEXT NOT NULL DEFAULT '',
            referencia TEXT NOT NULL,
            turno_id INTEGER,
            hecho_por TEXT NOT NULL DEFAULT '',
            creado_at TIMESTAMP NOT NULL DEFAULT NOW(),
            UNIQUE (negocio_id, referencia)
        )`);
    tablaLista = true;
}

function registrarRutas(app, { requerirAccesoNegocio, negocioIdDeRequest, pool, validarPinAdministrador }) {
    const fallos = new Map();

    // Seis PIN equivocados seguidos bloquean al negocio cinco minutos.
    async function conPin(req, res, negocioId) {
        const previo = fallos.get(negocioId);
        const vigente = previo && Date.now() - previo.desde < 5 * 60 * 1000 ? previo : null;
        if (vigente && vigente.veces >= 6) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return false; }
        if (await validarPinAdministrador(pool, negocioId, req.body?.pin)) { fallos.delete(negocioId); return true; }
        fallos.set(negocioId, { desde: vigente?.desde || Date.now(), veces: (vigente?.veces || 0) + 1 });
        res.status(403).json({ ok: false, error: "PIN de administrador incorrecto." });
        return false;
    }

    // Solo el negocio que tiene la funcion encendida.
    const ruta = atender => async (req, res) => {
        try {
            const negocioId = await negocioIdDeRequest(req, pool);
            const fila = (await pool.query("SELECT funciones_beta FROM public.negocios WHERE id = $1", [negocioId])).rows[0];
            if (fila?.funciones_beta?.cobro_sin_venta !== true) return res.status(404).json({ ok: false, error: "Esta función no está activada en tu negocio." });
            await asegurarTabla(pool);
            await atender(req, res, negocioId);
        } catch (error) {
            responderError(res, error);
        }
    };

    // Se pide el PIN antes de mandar nada a la terminal.
    app.post("/cobro-sin-venta/autorizar", requerirAccesoNegocio, ruta(async (req, res, negocioId) => {
        if (await conPin(req, res, negocioId)) res.json({ ok: true });
    }));

    app.post("/cobro-sin-venta", requerirAccesoNegocio, ruta(async (req, res, negocioId) => {
        const monto = Math.round(Number(req.body?.monto) * 100) / 100;
        const motivo = String(req.body?.motivo || "").trim().slice(0, 80);
        const referencia = String(req.body?.referencia || "").trim().slice(0, 56);
        if (!(monto > 0) || monto > 1000000 || !referencia) return res.status(400).json({ ok: false, error: "Falta la cantidad del cobro." });
        if (!(await conPin(req, res, negocioId))) return;

        const empleadoId = Number(req.headers["x-empleado-id"]) || null;
        const turno = (await pool.query(
            "SELECT id, usuario FROM public.turnos_caja WHERE negocio_id = $1 AND estado = 'abierto' AND ($2::integer IS NULL OR empleado_id = $2) ORDER BY abierto_at DESC LIMIT 1",
            [negocioId, empleadoId])).rows[0];
        const empleado = empleadoId ? (await pool.query("SELECT nombre FROM public.empleados WHERE id = $1 AND negocio_id = $2", [empleadoId, negocioId])).rows[0] : null;

        // Reintentar despues de un fallo no duplica el registro: la referencia es unica.
        await pool.query(
            "INSERT INTO public.cobros_sin_venta (negocio_id, monto, motivo, referencia, turno_id, hecho_por) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (negocio_id, referencia) DO NOTHING",
            [negocioId, monto, motivo, referencia, turno?.id || null, empleado?.nombre || turno?.usuario || ""]);
        const cobro = (await pool.query("SELECT * FROM public.cobros_sin_venta WHERE negocio_id = $1 AND referencia = $2", [negocioId, referencia])).rows[0];
        res.json({ ok: true, cobro });
    }));

    // Los de las ultimas 48 horas y los del turno abierto; la pantalla separa los de hoy con su propia hora.
    app.get("/cobro-sin-venta", requerirAccesoNegocio, ruta(async (req, res, negocioId) => {
        const cobros = (await pool.query(
            "SELECT id, monto, motivo, referencia, turno_id, hecho_por, creado_at AT TIME ZONE current_setting('TimeZone') AS creado_at FROM public.cobros_sin_venta WHERE negocio_id = $1 AND (creado_at > NOW() - INTERVAL '48 hours' OR turno_id = $2) ORDER BY id DESC LIMIT 100",
            [negocioId, Number(req.query.turno) || 0])).rows;
        res.json({ ok: true, cobros });
    }));
}

module.exports = { registrarRutas };
