// Etiquetas de bascula: la bascula imprime un codigo de barras de 13 digitos que empieza con 2 (2 + codigo de producto de 6 digitos + peso o importe de
// 5 digitos + control). Aqui se guarda que producto es cada codigo, para que el mostrador lo reconozca al escanear (se aprende la primera vez).
//   GET    /bascula/etiquetas        los codigos ya aprendidos { id, formato, clave, producto_id }
//   POST   /bascula/etiquetas        aprende o corrige uno { formato: "peso"|"importe", clave: "123456", productoId }
//   DELETE /bascula/etiquetas/:id    olvida uno
const fs = require("fs");
const path = require("path");
const { responderError } = require("./error-utils");

let listo = null;

function asegurar(pool) {
    if (!listo) {
        listo = pool.query(fs.readFileSync(path.join(__dirname, "migrations", "20261206_bascula_etiquetas.sql"), "utf8")).catch(error => {
            listo = null;
            throw error;
        });
    }

    return listo;
}

function negocioIdDe(req) {
    const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    if (!id) {
        const error = new Error("Este equipo no esta vinculado a ningun negocio");
        error.httpStatus = 401;
        throw error;
    }

    return id;
}

module.exports = (app, pool, requerirAccesoNegocio) => {
    asegurar(pool).catch(error => console.warn("[bascula] No se pudo preparar la tabla de etiquetas:", error.message));

    app.get("/bascula/etiquetas", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar(pool);
            const r = await pool.query(`SELECT id, formato, clave, producto_id FROM public.bascula_etiquetas WHERE negocio_id = $1 ORDER BY id`, [negocioIdDe(req)]);
            res.json({ ok: true, etiquetas: r.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/bascula/etiquetas", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar(pool);
            const negocioId = negocioIdDe(req);
            const formato = String(req.body?.formato || "");
            const clave = String(req.body?.clave || "").trim();
            const productoId = Number(req.body?.productoId);

            if (!["peso", "importe"].includes(formato) || !/^[0-9]{6}$/.test(clave) || !Number.isInteger(productoId) || productoId <= 0) {
                res.status(400).json({ ok: false, error: "Falta el formato, el codigo de 6 digitos o el producto." });
                return;
            }

            // El producto tiene que ser de este negocio.
            const producto = await pool.query(`SELECT id FROM public.productos WHERE id = $1 AND negocio_id = $2`, [productoId, negocioId]);

            if (!producto.rows.length) {
                res.status(404).json({ ok: false, error: "Ese producto no existe en tu negocio." });
                return;
            }

            const r = await pool.query(
                `INSERT INTO public.bascula_etiquetas (negocio_id, formato, clave, producto_id) VALUES ($1, $2, $3, $4)
                 ON CONFLICT (negocio_id, formato, clave) DO UPDATE SET producto_id = EXCLUDED.producto_id
                 RETURNING id, formato, clave, producto_id`,
                [negocioId, formato, clave, productoId]
            );

            res.json({ ok: true, etiqueta: r.rows[0] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.delete("/bascula/etiquetas/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar(pool);
            const r = await pool.query(`DELETE FROM public.bascula_etiquetas WHERE id = $1 AND negocio_id = $2`, [Number(req.params.id) || 0, negocioIdDe(req)]);
            res.json({ ok: true, borradas: r.rowCount });
        } catch (error) {
            responderError(res, error);
        }
    });
};
