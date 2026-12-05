// Lugares de la tienda (exhibidor, estante, refri, vitrina, bodega): donde esta cada producto. Quien mete mercancia primero dice
// en que lugar esta, y lo que guarda queda anotado ahi. Un producto puede estar en varios lugares. No lleva cantidades ni toca el
// inventario. Solo para tiendas con "solo lo necesario" (La Rinconada).
const { responderError } = require("./error-utils");

const TIPOS = ["exhibidor", "estante", "refri", "vitrina", "bodega"];

module.exports = (app, pool, requerirAccesoNegocio) => {
    let tablasListas = false;

    async function asegurarTablas() {
        if (tablasListas) return;
        await pool.query(`CREATE TABLE IF NOT EXISTS public.tienda_lugares (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            nombre TEXT NOT NULL,
            tipo TEXT NOT NULL,
            creado_por TEXT NOT NULL DEFAULT '',
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS tienda_lugares_nombre ON public.tienda_lugares (negocio_id, lower(nombre))`);
        await pool.query(`CREATE TABLE IF NOT EXISTS public.tienda_lugar_productos (
            lugar_id INTEGER NOT NULL REFERENCES public.tienda_lugares(id) ON DELETE CASCADE,
            producto_id INTEGER NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (lugar_id, producto_id)
        )`);
        tablasListas = true;
    }

    // Devuelve el id del negocio, o responde y devuelve null.
    async function tienda(req, res) {
        const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
        const fila = negocioId && (await pool.query(`SELECT funciones_beta FROM public.negocios WHERE id = $1`, [negocioId])).rows[0];
        if (!fila?.funciones_beta?.solo_mostrador) {
            res.status(403).json({ ok: false, error: "Esta función no está activa en tu negocio." });
            return null;
        }
        await asegurarTablas();
        return negocioId;
    }

    const numero = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

    app.get("/lugares", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            const lugares = (await pool.query(
                `SELECT l.id, l.nombre, l.tipo, l.creado_por AS "creadoPor",
                        COALESCE(array_agg(p.producto_id ORDER BY p.creado_at DESC) FILTER (WHERE p.producto_id IS NOT NULL), '{}') AS productos
                 FROM public.tienda_lugares l LEFT JOIN public.tienda_lugar_productos p ON p.lugar_id = l.id
                 WHERE l.negocio_id = $1 GROUP BY l.id ORDER BY l.tipo, l.nombre`,
                [negocioId]
            )).rows;
            res.json({ ok: true, lugares });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Si ya hay uno con ese nombre se regresa ese: dos personas no crean "Estante 1" dos veces.
    app.post("/lugares", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            const nombre = String(req.body?.nombre || "").trim().replace(/\s+/g, " ").slice(0, 60);
            const tipo = TIPOS.includes(req.body?.tipo) ? req.body.tipo : "";
            if (!nombre || !tipo) { res.status(400).json({ ok: false, error: "Elige el tipo y escribe el nombre del lugar." }); return; }

            await pool.query(
                `INSERT INTO public.tienda_lugares (negocio_id, nombre, tipo, creado_por) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
                [negocioId, nombre, tipo, req.equipoMiembro?.nombre || "Dueño"]
            );
            const lugar = (await pool.query(`SELECT id, nombre, tipo FROM public.tienda_lugares WHERE negocio_id = $1 AND lower(nombre) = lower($2)`, [negocioId, nombre])).rows[0];
            res.json({ ok: true, lugar });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.patch("/lugares/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            const nombre = String(req.body?.nombre || "").trim().replace(/\s+/g, " ").slice(0, 60);
            if (!nombre) { res.status(400).json({ ok: false, error: "Escribe el nombre del lugar." }); return; }
            const r = await pool.query(`UPDATE public.tienda_lugares SET nombre = $3 WHERE id = $1 AND negocio_id = $2`, [numero(req.params.id), negocioId, nombre]);
            if (!r.rowCount) { res.status(404).json({ ok: false, error: "Ese lugar ya no está." }); return; }
            res.json({ ok: true });
        } catch (error) {
            if (error.code === "23505") { res.status(409).json({ ok: false, error: "Ya hay un lugar con ese nombre." }); return; }
            responderError(res, error);
        }
    });

    // Borra solo el lugar, nunca los productos. Un empleado solo puede borrar uno vacio (el que creo por error).
    app.delete("/lugares/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            const lugar = (await pool.query(
                `SELECT l.id, (SELECT COUNT(*)::int FROM public.tienda_lugar_productos p WHERE p.lugar_id = l.id) AS cuantos
                 FROM public.tienda_lugares l WHERE l.id = $1 AND l.negocio_id = $2`,
                [numero(req.params.id), negocioId]
            )).rows[0];
            if (!lugar) { res.status(404).json({ ok: false, error: "Ese lugar ya no está." }); return; }
            if (lugar.cuantos && req.equipoMiembro && req.equipoMiembro.rol !== "encargado") {
                res.status(403).json({ ok: false, error: "Ya tiene productos: pide al encargado o al dueño que lo borre." });
                return;
            }
            await pool.query(`DELETE FROM public.tienda_lugares WHERE id = $1`, [lugar.id]);
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/lugares/:id/productos", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            const puesto = await pool.query(
                `INSERT INTO public.tienda_lugar_productos (lugar_id, producto_id)
                 SELECT l.id, p.id FROM public.tienda_lugares l JOIN public.productos p ON p.negocio_id = l.negocio_id
                 WHERE l.id = $1 AND l.negocio_id = $2 AND p.id = $3
                 ON CONFLICT (lugar_id, producto_id) DO UPDATE SET creado_at = NOW()`,
                [numero(req.params.id), negocioId, numero(req.body?.productoId)]
            );
            if (!puesto.rowCount) { res.status(404).json({ ok: false, error: "Ese lugar o producto ya no está." }); return; }
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.delete("/lugares/:id/productos/:productoId", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = await tienda(req, res);
            if (!negocioId) return;
            await pool.query(
                `DELETE FROM public.tienda_lugar_productos WHERE lugar_id = $1 AND producto_id = $2
                 AND lugar_id IN (SELECT id FROM public.tienda_lugares WHERE negocio_id = $3)`,
                [numero(req.params.id), numero(req.params.productoId), negocioId]
            );
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });
};
