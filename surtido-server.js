// Surtido por familias: tabla de pieza x medida con lo que hay, lo que falta y cuanto pedir.
//   GET /surtido?familia=ppr
// Solo lee. El pedido se guarda desde "Crear pedido" (POST /pedidos-proveedor).
const { responderError } = require("./error-utils");
const { FAMILIAS, armarTabla } = require("./surtido-calculo");

const VENTANA_MAXIMA_DIAS = 120;

function instalar(app, pool, requerirAccesoNegocio) {
    app.get("/surtido", requerirAccesoNegocio, async (req, res) => {
        try {
            const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
            if (!id) return res.status(401).json({ error: "Este equipo no esta vinculado a ningun negocio" });

            const familia = Object.hasOwn(FAMILIAS, String(req.query.familia || "")) ? String(req.query.familia) : "ppr";

            const productos = (await pool.query(
                `SELECT id, nombre, stock, stock_minimo, costo, precio_publico, precio
                 FROM public.productos WHERE negocio_id = $1 AND nombre ILIKE $2 ORDER BY id`,
                [id, `%${familia}%`]
            )).rows;

            const primera = (await pool.query(
                `SELECT MIN(fecha) AS primera FROM public.historial_ventas WHERE negocio_id = $1 AND estado = 'completada'`,
                [id]
            )).rows[0]?.primera;
            const diasHistoria = primera
                ? Math.min(VENTANA_MAXIMA_DIAS, Math.max(1, Math.ceil((Date.now() - new Date(primera).getTime()) / 86400000)))
                : 0;

            const ventas = new Map();
            if (diasHistoria && productos.length) {
                const filas = (await pool.query(
                    `SELECT (item->>'id')::int AS id, SUM((item->>'cantidad')::numeric) AS vendido, COUNT(DISTINCT h.id) AS tickets
                     FROM public.historial_ventas h
                     CROSS JOIN LATERAL jsonb_array_elements(h.productos) AS item
                     WHERE h.negocio_id = $1 AND h.estado = 'completada'
                       AND h.fecha >= NOW() - ($2 || ' days')::interval
                       AND item->>'id' ~ '^[0-9]+$' AND (item->>'id')::int = ANY($3::int[])
                     GROUP BY 1`,
                    [id, String(diasHistoria), productos.map(p => p.id)]
                )).rows;
                filas.forEach(f => ventas.set(f.id, { vendido: Number(f.vendido) || 0, tickets: Number(f.tickets) || 0 }));
            }

            res.json({ ok: true, diasHistoria, ...armarTabla(productos, ventas, diasHistoria, familia) });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = { instalar };
