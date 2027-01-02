// Pantalla para la tele: lo que el negocio proyecta a sus clientes (lista de precios, oferta, recargas, avisos).
// Aqui solo se guarda el diseño (un JSON por negocio, igual en todas sus computadoras). Los productos y precios salen de /productos.
//
//   GET /pantalla-tele            -> { ok, diseno }   (null si todavia no la ha diseñado)
//   PUT /pantalla-tele { diseno }

const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

const LIMITE = 5 * 1024 * 1024; // las fotos van dentro del diseño, ya achicadas

let tablaLista = false;

async function asegurarTabla(pool) {
    if (tablaLista) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS public.pantalla_tele (
        negocio_id INTEGER PRIMARY KEY,
        diseno JSONB NOT NULL,
        actualizado TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    tablaLista = true;
}

const negocioDe = req => req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

function instalar(app, pool, requerirAccesoNegocio) {
    asegurarTabla(pool).catch(error => console.warn("Pantalla tele: no se pudo preparar la tabla:", error.message));

    app.get("/pantalla-tele", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            if (!negocioId) return res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" });
            await asegurarTabla(pool);
            const r = await pool.query(`SELECT diseno FROM public.pantalla_tele WHERE negocio_id = $1`, [negocioId]);
            res.json({ ok: true, diseno: r.rows[0]?.diseno || null });
        } catch (error) {
            responderError(res, error, "No se pudo leer la pantalla");
        }
    });

    app.put("/pantalla-tele", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            if (!negocioId) return res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" });

            const diseno = req.body?.diseno;
            if (!diseno || !Array.isArray(diseno.hojas) || diseno.hojas.length > 30) {
                return res.status(400).json({ ok: false, error: "El diseño de la pantalla no es válido." });
            }
            const texto = JSON.stringify(diseno);
            if (texto.length > LIMITE) return res.status(400).json({ ok: false, error: "Las fotos pesan demasiado. Quita alguna." });

            await asegurarTabla(pool);
            await pool.query(
                `INSERT INTO public.pantalla_tele (negocio_id, diseno) VALUES ($1, $2::jsonb)
                 ON CONFLICT (negocio_id) DO UPDATE SET diseno = EXCLUDED.diseno, actualizado = NOW()`,
                [negocioId, texto]
            );
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error, "No se pudo guardar la pantalla");
        }
    });
}

module.exports = instalar;
