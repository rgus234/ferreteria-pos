// Piezas por negocio: lo que se contesta en el asistente (peso, fiado, caducidad) decide que se ve.
// negocios.piezas vacio (NULL) = todo como siempre: asi estan todos los negocios que ya existian.

const { requerirPermiso, PERMISOS } = require("./rbac");

const PIEZAS = { peso: "granel", fiado: "fiado", caducidad: "caducidad" }; // pieza -> respuesta del asistente

let columnaLista = null;

function asegurarColumna(pool) {
    if (!columnaLista) {
        columnaLista = pool.query(`ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS piezas JSONB`)
            .catch(error => { columnaLista = null; throw error; });
    }
    return columnaLista;
}

// Solo un "no" apaga: sin respuesta, la funcion se queda a la vista.
function piezasDeRespuestas(respuestas) {
    return Object.fromEntries(Object.entries(PIEZAS).map(([pieza, clave]) => [pieza, respuestas?.[clave] !== "no"]));
}

// Se llama una sola vez, al terminar el asistente por primera vez.
async function guardarPiezasAlTerminar(pool, negocioId) {
    await asegurarColumna(pool);
    const fila = await pool.query(`SELECT onboarding_respuestas FROM public.negocios WHERE id = $1`, [negocioId]);
    await pool.query(
        `UPDATE public.negocios SET piezas = $1::jsonb WHERE id = $2 AND piezas IS NULL`,
        [JSON.stringify(piezasDeRespuestas(fila.rows[0]?.onboarding_respuestas)), negocioId]
    );
}

async function leerPiezas(pool, negocioId) {
    await asegurarColumna(pool);
    const fila = await pool.query(`SELECT piezas FROM public.negocios WHERE id = $1`, [negocioId]);
    return fila.rows[0]?.piezas || null;
}

function registrarPiezasNegocio(app, pool, { requerirAccesoNegocio, negocioActual }) {
    app.get("/negocio-actual/piezas", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            res.json({ ok: true, negocioId: negocio.id, piezas: await leerPiezas(pool, negocio.id) });
        } catch (error) {
            console.warn("No se pudieron leer las piezas:", error.message);
            res.json({ ok: true, piezas: null }); // ante la duda, se ve todo
        }
    });

    // El dueno vuelve a prender (o apaga) lo que contesto. Un negocio de antes (sin piezas) no tiene estos interruptores.
    app.put("/negocio-actual/piezas", requerirAccesoNegocio, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            const actuales = await leerPiezas(pool, negocio.id);
            if (!actuales) {
                res.status(409).json({ ok: false, error: "Tu negocio ya tiene todas las funciones." });
                return;
            }

            const cambios = {};
            for (const pieza of Object.keys(PIEZAS)) {
                if (typeof req.body?.[pieza] === "boolean") cambios[pieza] = req.body[pieza];
            }

            const piezas = { ...actuales, ...cambios };
            await pool.query(`UPDATE public.negocios SET piezas = $1::jsonb, updated_at = NOW() WHERE id = $2`, [JSON.stringify(piezas), negocio.id]);
            res.json({ ok: true, negocioId: negocio.id, piezas });
        } catch (error) {
            console.warn("No se pudieron guardar las piezas:", error.message);
            res.status(500).json({ ok: false, error: "No se pudo guardar. Intenta de nuevo." });
        }
    });
}

module.exports = { registrarPiezasNegocio, guardarPiezasAlTerminar, piezasDeRespuestas };
