// Proveedor mas barato: de cada producto, el ultimo costo que pago a cada proveedor, sacado de las recepciones de mercancia que el negocio ya hizo
// (recepciones_mercancia + recepciones_mercancia_items: ahi caen la recepcion manual, la de pedido y la inteligente por factura).
// Solo lectura: no hay tabla nueva ni se toca ninguna recepcion. Se cuentan los ultimos 12 meses.
//
//   GET  /productos/:id/precios-proveedor        -> { precios: [{ proveedor, costo, fecha, veces }] } del mas barato al mas caro
//   POST /precios-proveedor/lote  { productoIds } -> { precios: { [productoId]: [...] } }  (para el pedido a proveedor)
//
// Ojo: el costo es el de la recepcion tal cual (por la unidad en que se recibio). Es una guia para comparar, no un calculo contable.

const { responderError } = require("./error-utils");

const MESES = 12;
const MAXIMO_PRODUCTOS = 200;

async function preciosPorProveedor(pool, negocioId, productoIds) {
    const ids = [...new Set((productoIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, MAXIMO_PRODUCTOS);
    const mapa = new Map(ids.map(id => [id, []]));
    if (!ids.length) return mapa;

    const r = await pool.query(
        `WITH r AS (
            SELECT i.producto_id,
                   TRIM(rm.proveedor) AS proveedor,
                   i.costo,
                   rm.created_at,
                   ROW_NUMBER() OVER (PARTITION BY i.producto_id, LOWER(TRIM(rm.proveedor)) ORDER BY rm.created_at DESC, i.id DESC) AS n,
                   COUNT(*) OVER (PARTITION BY i.producto_id, LOWER(TRIM(rm.proveedor))) AS veces
            FROM public.recepciones_mercancia_items i
            JOIN public.recepciones_mercancia rm ON rm.id = i.recepcion_id AND rm.negocio_id = i.negocio_id
            WHERE i.negocio_id = $1
              AND i.producto_id = ANY($2)
              AND i.costo > 0
              AND TRIM(COALESCE(rm.proveedor, '')) <> ''
              AND rm.created_at >= NOW() - ($3 || ' months')::interval
        )
        SELECT producto_id, proveedor, costo, created_at AS fecha, veces
        FROM r WHERE n = 1
        ORDER BY producto_id, costo ASC, fecha DESC`,
        [negocioId, ids, String(MESES)]
    );

    for (const f of r.rows) {
        mapa.get(Number(f.producto_id)).push({ proveedor: f.proveedor, costo: Number(f.costo), fecha: f.fecha, veces: Number(f.veces) });
    }

    return mapa;
}

function instalar(app, pool, requerirAccesoNegocio) {
    function negocioId(req) {
        return req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id ?? null;
    }

    app.get("/productos/:id/precios-proveedor", requerirAccesoNegocio, async (req, res) => {
        try {
            const id = negocioId(req);
            if (!id) { res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" }); return; }

            const productoId = Number(req.params.id);
            const mapa = await preciosPorProveedor(pool, id, [productoId]);
            res.json({ ok: true, precios: mapa.get(productoId) || [] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/precios-proveedor/lote", requerirAccesoNegocio, async (req, res) => {
        try {
            const id = negocioId(req);
            if (!id) { res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" }); return; }

            const mapa = await preciosPorProveedor(pool, id, req.body?.productoIds);
            res.json({ ok: true, precios: Object.fromEntries(mapa) });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
module.exports.preciosPorProveedor = preciosPorProveedor;
