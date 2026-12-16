// Candado antirrobo de recargas y servicios. Cada negocio lo prende o apaga con el NIP del dueño; viene apagado.
// Prendido: los telefonos del equipo (desde que llenan su formulario) y los que agregue el dueño estan restringidos.
// Con equipo, ningun NIP los autoriza ("total"): solo el dueño entrando como Dueño (y se le avisa). Un numero agregado a mano
// puede marcarse "con_nip" y entonces si pasa con el NIP del dueño o de un encargado. Sin equipo todo se autoriza con NIP. Si ademas la tienda tiene equipo aprobado (equipo-miembros.js), cada operacion pide
// QUIEN la hace y su NIP, porque la computadora suele estar abierta con la sesion del dueño.
//
//   GET  /recargas/control    -> { activo, quienes }
//   POST /recargas/autorizar  -> revisa NIP y numero; regresa un "pase" de un solo uso para /recargas/recargar o /pagar
//   POST /recargas/panel      -> (NIP del dueño) lo de hoy por persona y los numeros restringidos
const crypto = require("crypto");
const { responderError } = require("./error-utils");
const { verificarPassword } = require("./password-utils");
const { enviarPushADuenoDelNegocio } = require("./push-server");
const equipo = require("./equipo-miembros");

const MINUTOS_PASE = 5;
const REPETIDO_DESDE = 3; // mismo numero tantas veces en 7 dias: se le avisa al dueño

const limpiarNumero = v => String(v || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 40);
const telefonoDe = v => String(v || "").replace(/\D/g, "").slice(-10);

let tablasListas = false;
async function asegurarTablas(pool) {
    if (tablasListas) return;
    await equipo.asegurarTabla(pool);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.recargas_control (
        id SERIAL PRIMARY KEY,
        negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
        miembro_id INTEGER,
        quien TEXT NOT NULL,
        autorizo TEXT,
        tipo TEXT NOT NULL DEFAULT 'recarga',
        compania TEXT NOT NULL DEFAULT '',
        numero TEXT NOT NULL,
        monto NUMERIC(10, 2) NOT NULL,
        origen TEXT NOT NULL DEFAULT '',
        modo TEXT NOT NULL,
        pase TEXT NOT NULL UNIQUE,
        usado_at TIMESTAMPTZ,
        transaccion_id INTEGER,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS recargas_control_negocio_idx ON public.recargas_control (negocio_id, created_at DESC)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.recargas_numeros_bloqueados (
        negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
        numero TEXT NOT NULL,
        nota TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (negocio_id, numero)
    )`);
    await pool.query(`ALTER TABLE public.recargas_numeros_bloqueados ADD COLUMN IF NOT EXISTS con_nip BOOLEAN NOT NULL DEFAULT FALSE`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.recargas_ajustes (
        negocio_id INTEGER PRIMARY KEY REFERENCES public.negocios(id) ON DELETE CASCADE,
        control BOOLEAN NOT NULL
    )`);
    tablasListas = true;
}

// true / false segun lo que eligio el dueño; null si nunca lo ha decidido (apagado).
async function ajuste(pool, negocioId) {
    await asegurarTablas(pool);
    return (await pool.query(`SELECT control FROM public.recargas_ajustes WHERE negocio_id = $1`, [negocioId])).rows[0]?.control ?? null;
}

const activo = async (pool, negocioId) => (await ajuste(pool, negocioId)) === true;

const conEquipo = async (pool, negocioId) => (await pool.query(`SELECT 1 FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'activo' LIMIT 1`, [negocioId])).rowCount > 0;

async function adminConPin(pool, negocioId, pin) {
    const limpio = String(pin || "").trim();
    if (!limpio) return null;
    const filas = (await pool.query(`SELECT nombre, pin_hash FROM public.empleados WHERE negocio_id = $1 AND activo = true AND rol = 'Administrador'`, [negocioId])).rows;
    return filas.find(f => verificarPassword(limpio, f.pin_hash)) || null;
}

// null = libre; "nip" = lo autoriza el NIP del dueño o de un encargado; "total" = ningun NIP lo autoriza (solo el dueño como Dueño).
// Con equipo: los celulares del equipo y los agregados a mano son "total", salvo los marcados con_nip. Sin equipo no hay a quien
// identificar, asi que el NIP sigue siendo la unica compuerta.
async function restriccionDe(pool, negocioId, numero) {
    if (!/^\d{10}$/.test(numero)) return null;
    const filas = (await pool.query(
        `SELECT telefono AS n, TRUE AS del_equipo, FALSE AS con_nip FROM public.equipo_miembros WHERE negocio_id = $1 AND estado IN ('pendiente', 'activo')
         UNION ALL SELECT numero, FALSE, con_nip FROM public.recargas_numeros_bloqueados WHERE negocio_id = $1`,
        [negocioId]
    )).rows.filter(f => telefonoDe(f.n) === numero);
    if (!filas.length) return null;
    if (!(await conEquipo(pool, negocioId))) return "nip";
    return filas.some(f => f.del_equipo || !f.con_nip) ? "total" : "nip";
}

// Gasta el pase justo antes de mandar la operacion real: sirve una sola vez, por el mismo numero y monto.
async function usarPase(pool, negocioId, pase, numero, monto) {
    return (await pool.query(
        `UPDATE public.recargas_control SET usado_at = NOW()
          WHERE negocio_id = $1 AND pase = $2 AND numero = $3 AND monto = $4 AND usado_at IS NULL AND created_at > NOW() - make_interval(mins => $5)
          RETURNING id, quien`,
        [negocioId, String(pase || ""), limpiarNumero(numero), monto, MINUTOS_PASE]
    )).rows[0] || null;
}

const ligarTransaccion = (pool, idControl, idTransaccion) => pool.query(`UPDATE public.recargas_control SET transaccion_id = $2 WHERE id = $1`, [idControl, idTransaccion]);

function rutas(app, pool, requerirAccesoNegocio, { permiso, negocioId, modoDe, asegurarTransacciones }) {
    const fallosNip = equipo.limitadorDeFallos(8, 5 * 60 * 1000);
    const fallosAdmin = equipo.limitadorDeFallos(8, 5 * 60 * 1000);
    const avisar = (id, titulo, cuerpo) => enviarPushADuenoDelNegocio(pool, id, { titulo, cuerpo, url: "/dueno" }).catch(() => {});

    app.get("/recargas/control", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const id = negocioId(req);
            const eligio = await ajuste(pool, id);
            const puedeConfigurar = !req.equipoMiembro;
            if (eligio !== true) { res.json({ ok: true, activo: false, puedeConfigurar, preguntar: puedeConfigurar && eligio === null }); return; }
            const miembros = (await pool.query(
                `SELECT id, nombre, foto, rol, telefono_verificado_at IS NOT NULL AS verificado FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'activo' ORDER BY nombre`,
                [id]
            )).rows;
            // En el celular de un empleado solo puede firmar el mismo.
            const yo = req.equipoMiembro?.id || null;
            res.json({ ok: true, activo: true, puedeConfigurar, equipo: miembros.length > 0, yo, quienes: yo ? miembros.filter(m => m.id === yo) : miembros });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/recargas/autorizar", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const id = negocioId(req);
            if (!(await activo(pool, id))) { res.json({ ok: true, pase: null }); return; }

            const b = req.body || {};
            const numero = limpiarNumero(b.numero);
            const monto = Math.round(Number(b.monto) * 100) / 100;
            const tipo = ["recarga", "servicio", "giftcard"].includes(b.tipo) ? b.tipo : "recarga";
            const compania = String(b.compania || "").slice(0, 60);
            if (!numero || !(monto > 0)) { res.status(400).json({ ok: false, error: "Falta el número o el monto." }); return; }

            let miembro = null, quien;
            if (!(await conEquipo(pool, id))) {
                // Sin perfiles de equipo no se pregunta quien: queda el cajero que entro a la caja.
                const cajero = Number(req.headers["x-empleado-id"]) || 0;
                quien = (await pool.query(`SELECT nombre FROM public.empleados WHERE id = $1 AND negocio_id = $2`, [cajero, id])).rows[0]?.nombre || "Caja";
            } else if (b.quien === "dueno" && !req.equipoMiembro) {
                if (!fallosAdmin.puede(id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
                const admin = await adminConPin(pool, id, b.nip);
                if (!admin) { fallosAdmin.fallo(id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return; }
                quien = "Dueño";
            } else {
                const idMiembro = req.equipoMiembro?.id || Number(b.quien) || 0;
                miembro = (await pool.query(`SELECT * FROM public.equipo_miembros WHERE id = $1 AND negocio_id = $2 AND estado = 'activo'`, [idMiembro, id])).rows[0];
                if (!miembro) { res.status(400).json({ ok: false, error: "Elige quién hace la operación." }); return; }
                if (!fallosNip.puede(miembro.id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
                if (!equipo.pinCorrecto(b.nip, miembro.pin_hash)) { fallosNip.fallo(miembro.id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return; }
                if (!miembro.telefono_verificado_at) { res.status(403).json({ ok: false, error: "Tu número todavía no está verificado. Pide al dueño que lo verifique en Mi equipo." }); return; }
                quien = miembro.nombre;
            }

            let autorizo = null;
            const restriccion = await restriccionDe(pool, id, numero);
            if (quien === "Dueño" && restriccion) avisar(id, "Recarga a número restringido hecha como Dueño", `Se hizo $${monto} al ${numero} entrando como Dueño (${req.get("user-agent") && /Mobi|Android|iPhone/i.test(req.get("user-agent")) ? "celular" : "computadora"})`);
            if (quien !== "Dueño" && restriccion === "total") {
                avisar(id, "Recarga a número restringido", `${quien} intentó $${monto} al ${numero}`);
                res.status(403).json({ ok: false, bloqueado: true, total: true, error: "Este número está restringido. Solo el dueño puede recargarlo." });
                return;
            }
            if (quien !== "Dueño" && restriccion) {
                let jefe = null;
                if (b.autorizacion) {
                    if (!fallosAdmin.puede(id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
                    jefe = await adminConPin(pool, id, b.autorizacion);
                    if (!jefe) {
                        const encargados = (await pool.query(`SELECT nombre, pin_hash FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'activo' AND rol = 'encargado' AND id <> $2`, [id, miembro?.id || 0])).rows;
                        jefe = encargados.find(e => equipo.pinCorrecto(b.autorizacion, e.pin_hash)) || null;
                    }
                    autorizo = jefe?.nombre || null;
                    if (!autorizo) fallosAdmin.fallo(id);
                }
                if (!autorizo) {
                    if (!b.autorizacion) avisar(id, "Recarga a número restringido", `${quien} intentó $${monto} al ${numero}`);
                    res.status(403).json({ ok: false, bloqueado: true, error: b.autorizacion ? "Ese NIP no autoriza." : "Número restringido. Necesita el NIP del dueño o del encargado." });
                    return;
                }
                avisar(id, "Recarga autorizada con NIP", `${autorizo} autorizó $${monto} al ${numero} (la pidió ${quien})`);
            }

            const modo = (await modoDe(id)) === "demostracion" ? "demostracion" : "real";
            const pase = crypto.randomBytes(24).toString("hex");
            const origen = req.equipoMiembro ? "Su celular" : /Mobi|Android|iPhone/i.test(req.get("user-agent") || "") ? "Celular de la tienda" : "Computadora";
            // En demostracion no hay una operacion real que gaste el pase: se anota usado desde aqui.
            await pool.query(
                `INSERT INTO public.recargas_control (negocio_id, miembro_id, quien, autorizo, tipo, compania, numero, monto, origen, modo, pase, usado_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CASE WHEN $10 = 'demostracion' THEN NOW() END)`,
                [id, miembro?.id || null, quien, autorizo, tipo, compania, numero, monto, origen, modo, pase]
            );

            if (quien !== "Dueño" && /^\d{10}$/.test(numero)) {
                const veces = (await pool.query(`SELECT COUNT(*)::int AS n FROM public.recargas_control WHERE negocio_id = $1 AND numero = $2 AND miembro_id IS NOT NULL AND created_at > NOW() - INTERVAL '7 days'`, [id, numero])).rows[0].n;
                if (veces === REPETIDO_DESDE) avisar(id, "Un número se repite", `${numero} lleva ${veces} recargas en 7 días (la última: ${quien})`);
            }

            res.json({ ok: true, pase });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Todo lo del dueño en una sola ruta, siempre con su NIP (la computadora de la tienda esta abierta para todos).
    app.post("/recargas/panel", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const id = negocioId(req);
            await asegurarTablas(pool);
            if (req.equipoMiembro) { res.status(403).json({ ok: false, error: "Solo el dueño puede ver esto." }); return; }
            if (!fallosAdmin.puede(id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
            if (!(await adminConPin(pool, id, req.body?.nip))) { fallosAdmin.fallo(id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return; }

            const numero = telefonoDe(req.body?.numero);
            if (req.body?.accion === "encender" || req.body?.accion === "apagar") {
                await pool.query(`INSERT INTO public.recargas_ajustes (negocio_id, control) VALUES ($1, $2) ON CONFLICT (negocio_id) DO UPDATE SET control = EXCLUDED.control`, [id, req.body.accion === "encender"]);
            } else if (req.body?.accion === "bloquear") {
                if (numero.length !== 10) { res.status(400).json({ ok: false, error: "El número lleva 10 dígitos." }); return; }
                await pool.query(`INSERT INTO public.recargas_numeros_bloqueados (negocio_id, numero, nota, con_nip) VALUES ($1, $2, $3, $4) ON CONFLICT (negocio_id, numero) DO UPDATE SET nota = EXCLUDED.nota, con_nip = EXCLUDED.con_nip`,
                    [id, numero, String(req.body?.nota || "").trim().slice(0, 60), req.body?.conNip === true]);
            } else if (req.body?.accion === "desbloquear") {
                await pool.query(`DELETE FROM public.recargas_numeros_bloqueados WHERE negocio_id = $1 AND numero = $2`, [id, numero]);
            }

            await asegurarTransacciones(pool);
            const movimientos = (await pool.query(
                `SELECT c.quien, c.autorizo, c.tipo, c.compania, c.numero, c.monto + COALESCE(t.cargo, 0) AS monto, c.origen, c.modo, t.estado, c.created_at
                   FROM public.recargas_control c LEFT JOIN public.recargas_transacciones t ON t.id = c.transaccion_id
                  WHERE c.negocio_id = $1 AND c.usado_at IS NOT NULL AND (c.modo = 'demostracion' OR (t.id IS NOT NULL AND t.estado <> 'fallida'))
                    AND (c.created_at AT TIME ZONE 'America/Mexico_City')::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date
                  ORDER BY c.created_at DESC LIMIT 300`,
                [id]
            )).rows.map(m => ({ ...m, monto: Number(m.monto) }));
            const bloqueados = (await pool.query(`SELECT numero, nota, con_nip FROM public.recargas_numeros_bloqueados WHERE negocio_id = $1 ORDER BY nota, numero`, [id])).rows;
            res.json({ ok: true, activo: await activo(pool, id), movimientos, bloqueados });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = { rutas, activo, usarPase, ligarTransaccion, adminConPin, limpiarNumero };
