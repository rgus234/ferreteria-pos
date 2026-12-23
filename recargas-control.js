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
const invitaciones = require("./equipo-invitacion-server");

const MINUTOS_PASE = 5;
const SALDO_MINIMO_DEFECTO = 300; // aviso de saldo bajo si el dueño no puso otro
const HORAS_ENTRE_AVISOS_SALDO = 6;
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
    // "Es para mi o mi familia": no entra en lo que se entrega al cerrar turno; queda como deuda de quien la hizo hasta que la paga.
    await pool.query(`ALTER TABLE public.recargas_control ADD COLUMN IF NOT EXISTS personal BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN IF NOT EXISTS pagado_at TIMESTAMPTZ`);
    // Cierre de turno: cada quien cierra lo suyo y queda cuanto debia entregar y cuanto entrego.
    await pool.query(`CREATE TABLE IF NOT EXISTS public.recargas_turnos (
        id SERIAL PRIMARY KEY,
        negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
        miembro_id INTEGER,
        quien TEXT NOT NULL,
        desde TIMESTAMPTZ NOT NULL,
        hasta TIMESTAMPTZ NOT NULL,
        operaciones INTEGER NOT NULL,
        vendido NUMERIC(12, 2) NOT NULL,
        ganancia NUMERIC(12, 2) NOT NULL DEFAULT 0,
        contado NUMERIC(12, 2),
        diferencia NUMERIC(12, 2),
        nota TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS recargas_turnos_idx ON public.recargas_turnos (negocio_id, quien, hasta DESC)`);
    // Saldo bajo: el minimo lo pone el dueño; el aviso no se repite en unas horas.
    await pool.query(`CREATE TABLE IF NOT EXISTS public.recargas_saldo_aviso (
        negocio_id INTEGER PRIMARY KEY REFERENCES public.negocios(id) ON DELETE CASCADE,
        minimo NUMERIC(10, 2) NOT NULL,
        aviso_at TIMESTAMPTZ
    )`);
    tablasListas = true;
}

// Aviso al dueño cuando el saldo de recargas baja del minimo (300 si no puso otro; 0 lo apaga). Una vez cada pocas horas.
async function avisarSaldoBajo(pool, negocioId, saldo) {
    const monto = Number(saldo);
    if (!Number.isFinite(monto)) return false;
    await asegurarTablas(pool);
    const fila = (await pool.query(`SELECT minimo, aviso_at FROM public.recargas_saldo_aviso WHERE negocio_id = $1`, [negocioId])).rows[0];
    const minimo = fila ? Number(fila.minimo) : SALDO_MINIMO_DEFECTO;
    if (!(minimo > 0) || monto >= minimo) return false;
    if (fila?.aviso_at && Date.now() - new Date(fila.aviso_at).getTime() < HORAS_ENTRE_AVISOS_SALDO * 3600 * 1000) return false;
    await pool.query(
        `INSERT INTO public.recargas_saldo_aviso (negocio_id, minimo, aviso_at) VALUES ($1, $2, NOW())
         ON CONFLICT (negocio_id) DO UPDATE SET aviso_at = NOW()`,
        [negocioId, minimo]
    );
    await enviarPushADuenoDelNegocio(pool, negocioId, { titulo: "Saldo de recargas bajo", cuerpo: `Te quedan $${monto.toFixed(2)}. Agrega saldo para no quedarte sin recargar.`, url: "/dueno" }).catch(() => {});
    return true;
}

const DIA_MEXICO_INICIO = `(date_trunc('day', NOW() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City')`;

// Lo que lleva una persona desde su ultimo cierre (o desde el inicio de hoy): operaciones, lo que cobro y su ganancia.
// "Debe entregar" = lo que pago el cliente (monto mas cargo del servicio). Las operaciones fallidas no cuentan; las de practica si.
async function resumenDeTurno(pool, negocioId, quien, hasta = null) {
    const ultimo = (await pool.query(`SELECT hasta FROM public.recargas_turnos WHERE negocio_id = $1 AND quien = $2 ORDER BY hasta DESC LIMIT 1`, [negocioId, quien])).rows[0];
    const desde = ultimo?.hasta || (await pool.query(`SELECT ${DIA_MEXICO_INICIO} AS d`)).rows[0].d;
    const corte = hasta || (await pool.query(`SELECT NOW() AS h`)).rows[0].h;
    const r = (await pool.query(
        `SELECT COUNT(*)::int AS n, COALESCE(SUM(monto + cargo), 0) AS vendido, COALESCE(SUM(comision), 0) AS ganancia FROM (
            SELECT t.monto, COALESCE(t.cargo, 0) AS cargo, COALESCE(t.comision, 0) AS comision FROM public.recargas_transacciones t
             WHERE t.negocio_id = $1 AND t.usuario_nombre = $2 AND t.created_at > $3 AND t.created_at <= $4 AND t.estado <> 'fallida'
               AND NOT EXISTS (SELECT 1 FROM public.recargas_control p WHERE p.transaccion_id = t.id AND p.personal)
            UNION ALL
            SELECT c.monto, 0, 0 FROM public.recargas_control c
             WHERE c.negocio_id = $1 AND c.quien = $2 AND c.modo = 'demostracion' AND NOT c.personal AND c.created_at > $3 AND c.created_at <= $4
         ) x`,
        [negocioId, quien, desde, corte]
    )).rows[0];
    return { quien, desde, hasta: corte, operaciones: r.n, vendido: Number(r.vendido), ganancia: Number(r.ganancia) };
}

// Cuentan las operaciones que de verdad salieron (o las de practica).
const HECHA = `((c.modo = 'demostracion' AND c.usado_at IS NOT NULL) OR (t.id IS NOT NULL AND t.estado <> 'fallida'))`;

// Lo que lleva hoy una persona, para su tope diario. Cuenta tambien un pase recien firmado que todavia no sale.
async function gastadoHoy(pool, negocioId, miembroId) {
    return Number((await pool.query(
        `SELECT COALESCE(SUM(c.monto), 0) AS total FROM public.recargas_control c LEFT JOIN public.recargas_transacciones t ON t.id = c.transaccion_id
          WHERE c.negocio_id = $1 AND c.miembro_id = $2 AND c.created_at >= ${DIA_MEXICO_INICIO}
            AND (${HECHA} OR (c.usado_at IS NULL AND c.created_at > NOW() - make_interval(mins => $3)))`,
        [negocioId, miembroId, MINUTOS_PASE]
    )).rows[0].total);
}

// Lo "para mi o mi familia" que cada quien todavia no paga.
async function deudasPersonales(pool, negocioId) {
    return (await pool.query(
        `SELECT c.miembro_id, MAX(c.quien) AS quien, COUNT(*)::int AS operaciones, SUM(c.monto + COALESCE(t.cargo, 0)) AS total
           FROM public.recargas_control c LEFT JOIN public.recargas_transacciones t ON t.id = c.transaccion_id
          WHERE c.negocio_id = $1 AND c.personal AND c.pagado_at IS NULL AND ${HECHA}
          GROUP BY c.miembro_id ORDER BY 2`,
        [negocioId]
    )).rows.map(f => ({ miembroId: f.miembro_id, quien: f.quien, operaciones: f.operaciones, total: Number(f.total) }));
}

// true / false segun lo que eligio el dueño; null si nunca lo ha decidido (apagado).
async function ajuste(pool, negocioId) {
    await asegurarTablas(pool);
    return (await pool.query(`SELECT control FROM public.recargas_ajustes WHERE negocio_id = $1`, [negocioId])).rows[0]?.control ?? null;
}

const activo = async (pool, negocioId) => (await ajuste(pool, negocioId)) === true;

const conEquipo = async (pool, negocioId) => (await pool.query(`SELECT 1 FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'activo' AND NOT solo_recargas LIMIT 1`, [negocioId])).rowCount > 0;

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
    const firmando = new Set(); // una firma a la vez por persona, para que el tope diario no se brinque
    const avisar = (id, titulo, cuerpo) => enviarPushADuenoDelNegocio(pool, id, { titulo, cuerpo, url: "/dueno" }).catch(() => {});

    app.get("/recargas/control", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const id = negocioId(req);
            const eligio = await ajuste(pool, id);
            const puedeConfigurar = !req.equipoMiembro;
            const solo = Boolean(req.equipoMiembro?.soloRecargas); // su perfil siempre pide NIP, prendida o no la seguridad
            if (eligio !== true && !solo) { res.json({ ok: true, activo: false, puedeConfigurar, preguntar: puedeConfigurar && eligio === null }); return; }
            // En el celular de alguien solo puede firmar esa persona. En la caja de la tienda salen solo los del equipo, no los de "solo recargas".
            const yo = req.equipoMiembro?.id || null;
            const miembros = (await pool.query(
                `SELECT id, nombre, foto, rol, telefono_verificado_at IS NOT NULL AS verificado FROM public.equipo_miembros
                  WHERE negocio_id = $1 AND estado = 'activo' AND (id = $2 OR ($2::int IS NULL AND NOT solo_recargas)) ORDER BY nombre`,
                [id, yo]
            )).rows;
            res.json({ ok: true, activo: true, puedeConfigurar, soloRecargas: solo, equipo: miembros.length > 0, yo, quienes: miembros });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/recargas/autorizar", requerirAccesoNegocio, permiso, async (req, res) => {
        let ocupado = null;
        try {
            const id = negocioId(req);
            const solo = Boolean(req.equipoMiembro?.soloRecargas);
            await asegurarTablas(pool);
            if (!solo && !(await activo(pool, id))) { res.json({ ok: true, pase: null }); return; }

            const b = req.body || {};
            const numero = limpiarNumero(b.numero);
            const monto = Math.round(Number(b.monto) * 100) / 100;
            const tipo = ["recarga", "servicio", "giftcard"].includes(b.tipo) ? b.tipo : "recarga";
            const compania = String(b.compania || "").slice(0, 60);
            if (!numero || !(monto > 0)) { res.status(400).json({ ok: false, error: "Falta el número o el monto." }); return; }

            let miembro = null, quien;
            if (!req.equipoMiembro && !(await conEquipo(pool, id))) {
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
                miembro = (await pool.query(`SELECT * FROM public.equipo_miembros WHERE id = $1 AND negocio_id = $2 AND estado = 'activo' AND (NOT solo_recargas OR $3::boolean)`, [idMiembro, id, Boolean(req.equipoMiembro)])).rows[0];
                if (!miembro) { res.status(400).json({ ok: false, error: "Elige quién hace la operación." }); return; }
                if (!fallosNip.puede(miembro.id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
                if (!equipo.pinCorrecto(b.nip, miembro.pin_hash)) { fallosNip.fallo(miembro.id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return; }
                if (!miembro.telefono_verificado_at) { res.status(403).json({ ok: false, error: "Tu número todavía no está verificado. Pide al dueño que lo verifique en Mi equipo." }); return; }
                quien = miembro.nombre;
            }

            // Tope diario de la persona y "para mi o mi familia" (solo perfiles de solo recargas).
            const personal = solo && b.personal === true;
            if (miembro && Number(miembro.tope_diario) > 0) {
                if (firmando.has(miembro.id)) { res.status(409).json({ ok: false, error: "Espera a que termine la operación anterior." }); return; }
                firmando.add(miembro.id);
                ocupado = miembro.id;
                await asegurarTransacciones(pool);
                const tope = Number(miembro.tope_diario), llevas = await gastadoHoy(pool, id, miembro.id);
                if (llevas + monto > tope) {
                    avisar(id, "Recarga sobre el tope del día", `${quien} pidió $${monto} y ya lleva $${llevas} de $${tope}`);
                    res.status(403).json({ ok: false, tope: true, error: `Pasas tu tope de $${tope} al día. Llevas $${llevas}.` });
                    return;
                }
            }

            let autorizo = null;
            const restriccion = personal ? null : await restriccionDe(pool, id, numero);
            if (quien === "Dueño" && restriccion) avisar(id, "Recarga a número restringido hecha como Dueño", `Se hizo $${monto} al ${numero} entrando como Dueño (${req.get("user-agent") && /Mobi|Android|iPhone/i.test(req.get("user-agent")) ? "celular" : "computadora"})`);
            if (quien !== "Dueño" && (restriccion === "total" || (solo && restriccion))) {
                avisar(id, "Recarga a número restringido", `${quien} intentó $${monto} al ${numero}`);
                res.status(403).json({ ok: false, bloqueado: true, total: true, error: solo ? "Número restringido. Si es para ti o tu familia, marca esa casilla." : "Este número está restringido. Solo el dueño puede recargarlo." });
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
                `INSERT INTO public.recargas_control (negocio_id, miembro_id, quien, autorizo, tipo, compania, numero, monto, origen, modo, pase, personal, usado_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $10 = 'demostracion' THEN NOW() END)`,
                [id, miembro?.id || null, quien, autorizo, tipo, compania, numero, monto, origen, modo, pase, personal]
            );
            const horaMx = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
            if (solo && (horaMx < 7 || horaMx >= 22)) avisar(id, "Recarga de noche", `${quien}: $${monto} al ${numero}${personal ? " (para sí o su familia)" : ""}`);

            if (quien !== "Dueño" && /^\d{10}$/.test(numero)) {
                const veces = (await pool.query(`SELECT COUNT(*)::int AS n FROM public.recargas_control WHERE negocio_id = $1 AND numero = $2 AND miembro_id IS NOT NULL AND created_at > NOW() - INTERVAL '7 days'`, [id, numero])).rows[0].n;
                if (veces === REPETIDO_DESDE) avisar(id, "Un número se repite", `${numero} lleva ${veces} recargas en 7 días (la última: ${quien})`);
            }

            res.json({ ok: true, pase });
        } catch (error) {
            responderError(res, error);
        } finally {
            if (ocupado) firmando.delete(ocupado);
        }
    });

    // Quien es la persona (mismas reglas que /recargas/autorizar: sin equipo es el cajero; con equipo, su perfil y su NIP; o el dueño con su NIP).
    async function identificar(req, res, id, b) {
        if (!req.equipoMiembro && !(await conEquipo(pool, id))) {
            const cajero = Number(req.headers["x-empleado-id"]) || 0;
            const nombre = (await pool.query(`SELECT nombre FROM public.empleados WHERE id = $1 AND negocio_id = $2`, [cajero, id])).rows[0]?.nombre || "Caja";
            return { quien: nombre, miembro: null };
        }
        if (b.quien === "dueno" && !req.equipoMiembro) {
            if (!fallosAdmin.puede(id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return null; }
            if (!(await adminConPin(pool, id, b.nip))) { fallosAdmin.fallo(id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return null; }
            return { quien: "Dueño", miembro: null };
        }
        const idMiembro = req.equipoMiembro?.id || Number(b.quien) || 0;
        const miembro = (await pool.query(`SELECT * FROM public.equipo_miembros WHERE id = $1 AND negocio_id = $2 AND estado = 'activo' AND (NOT solo_recargas OR $3::boolean)`, [idMiembro, id, Boolean(req.equipoMiembro)])).rows[0];
        if (!miembro) { res.status(400).json({ ok: false, error: "Elige quién eres." }); return null; }
        if (!fallosNip.puede(miembro.id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return null; }
        if (!equipo.pinCorrecto(b.nip, miembro.pin_hash)) { fallosNip.fallo(miembro.id); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return null; }
        return { quien: miembro.nombre, miembro };
    }

    // Cierre de turno: { accion: "ver" } muestra lo que lleva; { accion: "cerrar", contado?, nota? } lo cierra y le avisa al dueño.
    app.post("/recargas/turno", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const id = negocioId(req);
            await asegurarTablas(pool);
            await asegurarTransacciones(pool);
            const b = req.body || {};
            const persona = await identificar(req, res, id, b);
            if (!persona) return;

            const r = await resumenDeTurno(pool, id, persona.quien);
            const debePersonal = persona.miembro ? (await deudasPersonales(pool, id)).find(d => d.miembroId === persona.miembro.id)?.total || 0 : 0;
            const base = { ok: true, quien: persona.quien, desde: r.desde, operaciones: r.operaciones, aEntregar: r.vendido, debePersonal };
            if (b.accion !== "cerrar") { res.json(base); return; }
            if (r.operaciones === 0) { res.status(400).json({ ok: false, error: "No tienes operaciones en este turno." }); return; }

            let contado = null;
            if (b.contado !== undefined && b.contado !== null && String(b.contado).trim() !== "") {
                contado = Math.round(Number(b.contado) * 100) / 100;
                if (!Number.isFinite(contado) || contado < 0 || contado > 1000000) { res.status(400).json({ ok: false, error: "Escribe cuánto entregaste." }); return; }
            }
            const diferencia = contado === null ? null : Math.round((contado - r.vendido) * 100) / 100;
            const nota = String(b.nota || "").trim().slice(0, 200);
            const fila = (await pool.query(
                `INSERT INTO public.recargas_turnos (negocio_id, miembro_id, quien, desde, hasta, operaciones, vendido, ganancia, contado, diferencia, nota)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
                [id, persona.miembro?.id || null, persona.quien, r.desde, r.hasta, r.operaciones, r.vendido, r.ganancia, contado, diferencia, nota]
            )).rows[0];

            const dinero = n => "$" + Number(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const detalle = contado === null ? "no contó lo que entregó" : diferencia === 0 ? "entregó lo justo" : diferencia < 0 ? `faltan ${dinero(-diferencia)}` : `sobran ${dinero(diferencia)}`;
            avisar(id, diferencia !== null && diferencia < 0 ? "Turno de recargas cerrado: faltante" : "Turno de recargas cerrado", `${persona.quien}: ${r.operaciones} operaciones, debía entregar ${dinero(r.vendido)} (${detalle})`);
            res.json({ ...base, cerrado: true, id: fila.id, contado, diferencia });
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
            } else if (req.body?.accion === "saldo_minimo") {
                const minimo = Math.round(Number(req.body?.minimo) * 100) / 100;
                if (!Number.isFinite(minimo) || minimo < 0 || minimo > 100000) { res.status(400).json({ ok: false, error: "Escribe un monto entre 0 y 100,000 (0 apaga el aviso)." }); return; }
                await pool.query(`INSERT INTO public.recargas_saldo_aviso (negocio_id, minimo, aviso_at) VALUES ($1, $2, NULL) ON CONFLICT (negocio_id) DO UPDATE SET minimo = EXCLUDED.minimo, aviso_at = NULL`, [id, minimo]);
            } else if (req.body?.accion === "tope") {
                const tope = Math.round(Number(req.body?.tope) * 100) / 100;
                if (!Number.isFinite(tope) || tope < 0 || tope > 100000) { res.status(400).json({ ok: false, error: "Escribe un tope entre 0 y 100,000 (0 = sin tope)." }); return; }
                await pool.query(`UPDATE public.equipo_miembros SET tope_diario = NULLIF($3, 0) WHERE id = $2 AND negocio_id = $1 AND solo_recargas`, [id, Number(req.body?.miembro) || 0, tope]);
            } else if (req.body?.accion === "aprobar") {
                // Al aprobar, el dueño ve el numero que escribio: queda verificado.
                await pool.query(`UPDATE public.equipo_miembros SET estado = 'activo', aprobado_at = NOW(), telefono_verificado_at = NOW(), tope_diario = CASE WHEN $3::boolean THEN NULL ELSE tope_diario END WHERE id = $2 AND negocio_id = $1 AND solo_recargas AND estado = 'pendiente'`, [id, Number(req.body?.miembro) || 0, req.body?.sinTope === true]);
            } else if (req.body?.accion === "baja") {
                await pool.query(`UPDATE public.equipo_miembros SET estado = 'baja' WHERE id = $2 AND negocio_id = $1 AND solo_recargas`, [id, Number(req.body?.miembro) || 0]);
            } else if (req.body?.accion === "pagado") {
                await pool.query(`UPDATE public.recargas_control SET pagado_at = NOW() WHERE negocio_id = $1 AND miembro_id = $2 AND personal AND pagado_at IS NULL`, [id, Number(req.body?.miembro) || 0]);
            } else if (req.body?.accion === "desbloquear") {
                await pool.query(`DELETE FROM public.recargas_numeros_bloqueados WHERE negocio_id = $1 AND numero = $2`, [id, numero]);
            }

            await asegurarTransacciones(pool);
            const movimientos = (await pool.query(
                `SELECT c.quien, c.autorizo, c.tipo, c.compania, c.numero, c.monto + COALESCE(t.cargo, 0) AS monto, c.origen, c.modo, c.personal, t.estado, c.created_at
                   FROM public.recargas_control c LEFT JOIN public.recargas_transacciones t ON t.id = c.transaccion_id
                  WHERE c.negocio_id = $1 AND c.usado_at IS NOT NULL AND (c.modo = 'demostracion' OR (t.id IS NOT NULL AND t.estado <> 'fallida'))
                    AND (c.created_at AT TIME ZONE 'America/Mexico_City')::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date
                  ORDER BY c.created_at DESC LIMIT 300`,
                [id]
            )).rows.map(m => ({ ...m, monto: Number(m.monto) }));
            const bloqueados = (await pool.query(`SELECT numero, nota, con_nip FROM public.recargas_numeros_bloqueados WHERE negocio_id = $1 ORDER BY nota, numero`, [id])).rows;
            // Turnos: quien lleva operaciones sin cerrar (y cuanto debe entregar) y los ultimos cierres.
            const nombres = (await pool.query(
                `SELECT DISTINCT usuario_nombre AS n FROM public.recargas_transacciones WHERE negocio_id = $1 AND usuario_nombre IS NOT NULL AND created_at > NOW() - INTERVAL '3 days'
                 UNION SELECT DISTINCT quien FROM public.recargas_control WHERE negocio_id = $1 AND modo = 'demostracion' AND created_at > NOW() - INTERVAL '3 days'`, [id]
            )).rows.map(f => f.n);
            const abiertos = [];
            for (const nombre of nombres) { const t = await resumenDeTurno(pool, id, nombre); if (t.operaciones > 0) abiertos.push({ quien: t.quien, desde: t.desde, operaciones: t.operaciones, aEntregar: t.vendido }); }
            const cierres = (await pool.query(`SELECT quien, hasta, operaciones, vendido, contado, diferencia, nota FROM public.recargas_turnos WHERE negocio_id = $1 ORDER BY hasta DESC LIMIT 15`, [id])).rows
                .map(f => ({ ...f, vendido: Number(f.vendido), contado: f.contado === null ? null : Number(f.contado), diferencia: f.diferencia === null ? null : Number(f.diferencia) }));
            const minimoFila = (await pool.query(`SELECT minimo FROM public.recargas_saldo_aviso WHERE negocio_id = $1`, [id])).rows[0];
            const personas = (await pool.query(`SELECT id, nombre, telefono, estado, tope_diario FROM public.equipo_miembros WHERE negocio_id = $1 AND solo_recargas AND estado IN ('pendiente', 'activo') ORDER BY (estado = 'pendiente') DESC, nombre`, [id])).rows
                .map(p => ({ ...p, tope_diario: Number(p.tope_diario || 0) }));
            const qr = req.body?.accion === "qr" ? await invitaciones.invitacionRecargas(pool, id, req) : null;
            res.json({ ok: true, qr, soloRecargas: personas, deudas: await deudasPersonales(pool, id), activo: await activo(pool, id), movimientos, bloqueados, turnos: { abiertos, cierres }, saldoMinimo: minimoFila ? Number(minimoFila.minimo) : SALDO_MINIMO_DEFECTO });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = { rutas, activo, usarPase, ligarTransaccion, adminConPin, limpiarNumero, avisarSaldoBajo, resumenDeTurno, asegurarTablas };
