// Recordatorios del negocio: viven en el servidor (antes estaban solo en el navegador de una computadora), asi se ven en el celular y en
// cualquier computadora del negocio, y a su hora llega una notificacion push al celular del dueño aunque la app este cerrada.
//
//   GET    /recordatorios                  -> { pendientes, hechos }
//   POST   /recordatorios                  -> { titulo, fecha:"YYYY-MM-DD", hora:"HH:MM", prioridad, repite }
//   POST   /recordatorios/importar         -> { items:[...] }   (pasa a la nube los que estaban guardados solo en esa computadora)
//   PUT    /recordatorios/:id/completar    -> lo marca hecho; si se repite, pasa a su siguiente fecha
//   PUT    /recordatorios/:id/posponer     -> { minutos } o { opcion: "manana" }
//   DELETE /recordatorios/:id
//
// La hora se guarda como un instante (aviso_en) calculado con la hora de Mexico. 'avisado' evita mandar el push dos veces.

const { responderError } = require("./error-utils");
const { enviarPushADuenoDelNegocio } = require("./push-server");

const ZONA = "America/Mexico_City";
const PRIORIDADES = ["Alta", "Media", "Baja"];
const REPETICIONES = ["ninguna", "diaria", "semanal", "mensual"];
const INTERVALO_MS = 60 * 1000;
const MAX_POSPONER_MIN = 60 * 24 * 60;

let tablaLista = false;

async function asegurarTabla(pool) {
    if (tablaLista) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recordatorios_negocio (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            titulo TEXT NOT NULL,
            aviso_en TIMESTAMPTZ NOT NULL,
            prioridad TEXT NOT NULL DEFAULT 'Media',
            repite TEXT NOT NULL DEFAULT 'ninguna',
            completado BOOLEAN NOT NULL DEFAULT FALSE,
            completado_en TIMESTAMPTZ,
            avisado BOOLEAN NOT NULL DEFAULT FALSE,
            creado_por TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_recordatorios_negocio ON public.recordatorios_negocio (negocio_id, completado, aviso_en)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_recordatorios_por_avisar ON public.recordatorios_negocio (aviso_en) WHERE completado = FALSE AND avisado = FALSE`);
    tablaLista = true;
}

const COLUMNAS = `id, titulo, prioridad, repite, completado, completado_en, aviso_en,
    to_char(aviso_en AT TIME ZONE '${ZONA}', 'YYYY-MM-DD') AS fecha,
    to_char(aviso_en AT TIME ZONE '${ZONA}', 'HH24:MI') AS hora`;

function negocioId(req) {
    return req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
}

function error400(res, mensaje, estado = 400) {
    res.status(estado).json({ ok: false, error: mensaje });
}

// Fecha + hora de Mexico -> instante. Se calcula en la base para no pelear con horarios de verano.
async function instanteDe(pool, fecha, hora) {
    const r = await pool.query(`SELECT (($1::date + $2::time) AT TIME ZONE '${ZONA}') AS instante`, [fecha, hora]);
    return r.rows[0].instante;
}

function datosValidos(cuerpo) {
    const titulo = String(cuerpo?.titulo ?? "").trim().slice(0, 200);
    const fecha = String(cuerpo?.fecha ?? "");
    const hora = String(cuerpo?.hora || "09:00");
    const prioridad = PRIORIDADES.includes(cuerpo?.prioridad) ? cuerpo.prioridad : "Media";
    const repite = REPETICIONES.includes(cuerpo?.repite) ? cuerpo.repite : "ninguna";

    if (!titulo) return { error: "Escribe la tarea del recordatorio." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha + "T12:00:00Z"))) return { error: "Elige la fecha del recordatorio." };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return { error: "La hora no es valida." };

    return { titulo, fecha, hora, prioridad, repite };
}

const SALTO = { diaria: "1 day", semanal: "7 days", mensual: "1 month" };

// Avisa los que ya llegaron a su hora. Cada recordatorio se "reserva" con un UPDATE antes de mandar, asi nunca sale dos veces.
async function avisarVencidos(pool, { enviar = enviarPushADuenoDelNegocio, soloNegocios = null } = {}) {
    await asegurarTabla(pool);

    const reservados = await pool.query(
        `UPDATE public.recordatorios_negocio SET avisado = TRUE
         WHERE id IN (
             SELECT id FROM public.recordatorios_negocio
             WHERE completado = FALSE AND avisado = FALSE AND aviso_en <= NOW()
               AND ($1::int[] IS NULL OR negocio_id = ANY($1::int[]))
             ORDER BY aviso_en LIMIT 100
         )
         RETURNING id, negocio_id, titulo, prioridad`,
        [soloNegocios]
    );

    for (const fila of reservados.rows) {
        try {
            await enviar(pool, fila.negocio_id, {
                titulo: fila.prioridad === "Alta" ? "Recordatorio importante" : "Recordatorio",
                cuerpo: fila.titulo,
                pantalla: "recordatorios",
                url: "/"
            });
        } catch (error) {
            console.warn("[recordatorios] No se pudo avisar", fila.id, error.message);
        }
    }

    return reservados.rows.length;
}

function instalar(app, pool, requerirAccesoNegocio) {
    app.get("/recordatorios", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const pendientes = await pool.query(`SELECT ${COLUMNAS} FROM public.recordatorios_negocio WHERE negocio_id = $1 AND completado = FALSE ORDER BY aviso_en LIMIT 200`, [id]);
            const hechos = await pool.query(
                `SELECT ${COLUMNAS} FROM public.recordatorios_negocio WHERE negocio_id = $1 AND completado = TRUE AND completado_en > NOW() - INTERVAL '7 days' ORDER BY completado_en DESC LIMIT 20`,
                [id]
            );
            res.json({ ok: true, ahora: new Date().toISOString(), pendientes: pendientes.rows, hechos: hechos.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/recordatorios", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const datos = datosValidos(req.body);
            if (datos.error) { error400(res, datos.error); return; }

            const instante = await instanteDe(pool, datos.fecha, datos.hora);
            const total = await pool.query(`SELECT COUNT(*)::int AS n FROM public.recordatorios_negocio WHERE negocio_id = $1 AND completado = FALSE`, [negocioId(req)]);
            if (total.rows[0].n >= 500) { error400(res, "Ya tienes muchos recordatorios pendientes. Completa o borra algunos."); return; }

            // Una hora que ya paso no manda push (ya la estas viendo): nace avisado.
            const r = await pool.query(
                `INSERT INTO public.recordatorios_negocio (negocio_id, titulo, aviso_en, prioridad, repite, avisado, creado_por)
                 VALUES ($1, $2, $3, $4, $5, $3 <= NOW(), $6) RETURNING ${COLUMNAS}`,
                [negocioId(req), datos.titulo, instante, datos.prioridad, datos.repite, String(req.body?.creadoPor || "").slice(0, 80) || null]
            );
            res.json({ ok: true, recordatorio: r.rows[0] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/recordatorios/importar", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 100) : [];
            let importados = 0;

            for (const item of items) {
                const datos = datosValidos({ ...item, repite: "ninguna", fecha: item?.fecha || new Date().toISOString().slice(0, 10) });
                if (datos.error) continue;

                const instante = await instanteDe(pool, datos.fecha, datos.hora);
                const repetido = await pool.query(`SELECT 1 FROM public.recordatorios_negocio WHERE negocio_id = $1 AND titulo = $2 AND aviso_en = $3`, [negocioId(req), datos.titulo, instante]);
                if (repetido.rows.length) continue;

                // Los que traes de antes ya los habias visto: no mandan push.
                await pool.query(
                    `INSERT INTO public.recordatorios_negocio (negocio_id, titulo, aviso_en, prioridad, avisado) VALUES ($1, $2, $3, $4, $3 <= NOW())`,
                    [negocioId(req), datos.titulo, instante, datos.prioridad]
                );
                importados++;
            }

            res.json({ ok: true, importados });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.put("/recordatorios/:id/completar", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = Number(req.params.id);
            const actual = Number.isInteger(id) ? (await pool.query(`SELECT id, repite FROM public.recordatorios_negocio WHERE id = $1 AND negocio_id = $2`, [id, negocioId(req)])).rows[0] : null;
            if (!actual) { error400(res, "Ese recordatorio no existe.", 404); return; }

            if (SALTO[actual.repite]) {
                // Se repite: pasa a la siguiente fecha que quede en el futuro y vuelve a avisar.
                await pool.query(
                    `UPDATE public.recordatorios_negocio SET
                        aviso_en = COALESCE((SELECT MIN(candidato) FROM (
                            SELECT aviso_en + (n * INTERVAL '${SALTO[actual.repite]}') AS candidato FROM generate_series(1, 2000) AS n
                        ) c WHERE candidato > NOW()), NOW() + INTERVAL '${SALTO[actual.repite]}'),
                        avisado = FALSE
                     WHERE id = $1`,
                    [id]
                );
            } else {
                await pool.query(`UPDATE public.recordatorios_negocio SET completado = TRUE, completado_en = NOW() WHERE id = $1`, [id]);
            }

            const r = await pool.query(`SELECT ${COLUMNAS} FROM public.recordatorios_negocio WHERE id = $1`, [id]);
            res.json({ ok: true, recordatorio: r.rows[0] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.put("/recordatorios/:id/posponer", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = Number(req.params.id);
            const existe = Number.isInteger(id) ? (await pool.query(`SELECT 1 FROM public.recordatorios_negocio WHERE id = $1 AND negocio_id = $2 AND completado = FALSE`, [id, negocioId(req)])).rows[0] : null;
            if (!existe) { error400(res, "Ese recordatorio no existe.", 404); return; }

            let r;
            if (req.body?.opcion === "manana") {
                // Mañana a la misma hora del aviso.
                r = await pool.query(
                    `UPDATE public.recordatorios_negocio SET avisado = FALSE,
                        aviso_en = ((((NOW() AT TIME ZONE '${ZONA}')::date + 1) + (aviso_en AT TIME ZONE '${ZONA}')::time) AT TIME ZONE '${ZONA}')
                     WHERE id = $1 RETURNING ${COLUMNAS}`,
                    [id]
                );
            } else {
                const minutos = Math.round(Number(req.body?.minutos));
                if (!Number.isFinite(minutos) || minutos < 1 || minutos > MAX_POSPONER_MIN) { error400(res, "El tiempo para posponer no es valido."); return; }
                r = await pool.query(
                    `UPDATE public.recordatorios_negocio SET aviso_en = NOW() + ($2::int * INTERVAL '1 minute'), avisado = FALSE WHERE id = $1 RETURNING ${COLUMNAS}`,
                    [id, minutos]
                );
            }
            res.json({ ok: true, recordatorio: r.rows[0] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.delete("/recordatorios/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = Number(req.params.id);
            const r = Number.isInteger(id) ? await pool.query(`DELETE FROM public.recordatorios_negocio WHERE id = $1 AND negocio_id = $2`, [id, negocioId(req)]) : { rowCount: 0 };
            if (!r.rowCount) { error400(res, "Ese recordatorio no existe.", 404); return; }
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    // El servidor de pruebas automaticas comparte la base real: ahi nunca se mandan avisos de verdad.
    if (process.env.NEXO_PRUEBAS) return;

    setTimeout(() => avisarVencidos(pool).catch(e => console.log("[recordatorios] Error en el aviso:", e.message)), 30000);
    setInterval(() => avisarVencidos(pool).catch(e => console.log("[recordatorios] Error en el aviso:", e.message)), INTERVALO_MS);
}

module.exports = instalar;
module.exports.avisarVencidos = avisarVencidos;
module.exports.asegurarTabla = asegurarTabla;
