// Kardex por producto: la historia de un producto en un solo lugar (que entro, que salio, quien y cuando).
//
// No hay una tabla unica de movimientos: se junta lo que ya se guarda en cada lado, sin tocar nada.
//   - Ventas cobradas (historial_ventas.productos)  -> salida
//   - Cambios/devoluciones de una venta (cambios_venta) -> entrada (lo que regresa) / salida (lo que se lleva)
//   - Recepciones de mercancia de escritorio (recepciones_mercancia_items) -> entrada
//   - Ajustes (ajustes_inventario): entradas, salidas, conteos, mermas, recepcion desde el celular
// Solo lectura. No calcula un "saldo corrido": las ventas no guardan la existencia de ese momento y un
// numero inventado seria peor que ninguno. Los ajustes si traen su "de X a Y" real y se muestra tal cual.

const { responderError } = require("./error-utils");

const DIAS_DEFECTO = 90;
const DIAS_MAXIMO = 365;
const MAXIMO_FILAS = 400;

function instalar(app, pool, requerirAccesoNegocio) {
    function negocioId(req) {
        const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
        if (!id) {
            const error = new Error("Este equipo no esta vinculado a ningun negocio");
            error.httpStatus = 401;
            throw error;
        }
        return id;
    }

    const num = v => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

    app.get("/productos/:id/kardex", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = negocioId(req);
            const productoId = Number(req.params.id);
            if (!Number.isInteger(productoId) || productoId <= 0) {
                res.status(400).json({ ok: false, error: "Producto no valido" });
                return;
            }
            const dias = Math.min(DIAS_MAXIMO, Math.max(1, Math.round(num(req.query.dias)) || DIAS_DEFECTO));

            const producto = await pool.query(
                `SELECT id, nombre, codigo, stock, COALESCE(stock_resto, 0) AS stock_resto, unidad_venta
                 FROM public.productos WHERE id = $1 AND negocio_id = $2`,
                [productoId, negocio]
            );
            if (!producto.rows.length) {
                res.status(404).json({ ok: false, error: "Producto no encontrado" });
                return;
            }

            const desde = `NOW() - ($3 || ' days')::interval`;
            const [ventas, cambios, recepciones, ajustes] = await Promise.all([
                pool.query(
                    `SELECT h.fecha, h.folio, h.cajero_nombre, SUM((item->>'cantidad')::numeric) AS cantidad
                     FROM public.historial_ventas h
                     CROSS JOIN LATERAL jsonb_array_elements(h.productos) AS item
                     WHERE h.negocio_id = $1 AND h.estado = 'completada' AND h.fecha >= ${desde}
                       AND item->>'id' = $2::int::text
                     GROUP BY h.id, h.fecha, h.folio, h.cajero_nombre
                     ORDER BY h.fecha DESC LIMIT ${MAXIMO_FILAS}`,
                    [negocio, productoId, String(dias)]
                ),
                pool.query(
                    `SELECT c.created_at AS fecha, c.folio, c.usuario_nombre,
                            COALESCE((SELECT SUM((d->>'cantidad')::numeric) FROM jsonb_array_elements(c.devueltos) d WHERE d->>'id' = $2::int::text), 0) AS devuelto,
                            COALESCE((SELECT SUM((n->>'cantidad')::numeric) FROM jsonb_array_elements(c.nuevos) n WHERE n->>'id' = $2::int::text), 0) AS llevado
                     FROM public.cambios_venta c
                     WHERE c.negocio_id = $1 AND c.created_at >= ${desde}
                       AND (c.devueltos @> jsonb_build_array(jsonb_build_object('id', $2::int))
                            OR c.nuevos @> jsonb_build_array(jsonb_build_object('id', $2::int)))
                     ORDER BY c.created_at DESC LIMIT ${MAXIMO_FILAS}`,
                    [negocio, productoId, String(dias)]
                ),
                pool.query(
                    `SELECT r.created_at AS fecha, r.proveedor, r.referencia, i.cantidad
                     FROM public.recepciones_mercancia_items i
                     JOIN public.recepciones_mercancia r ON r.id = i.recepcion_id
                     WHERE r.negocio_id = $1 AND i.producto_id = $2 AND r.created_at >= ${desde}
                     ORDER BY r.created_at DESC LIMIT ${MAXIMO_FILAS}`,
                    [negocio, productoId, String(dias)]
                ),
                pool.query(
                    `SELECT created_at AS fecha, tipo, cantidad, stock_anterior, stock_nuevo, motivo, referencia, usuario_nombre
                     FROM public.ajustes_inventario
                     WHERE negocio_id = $1 AND producto_id = $2 AND created_at >= ${desde}
                     ORDER BY created_at DESC LIMIT ${MAXIMO_FILAS}`,
                    [negocio, productoId, String(dias)]
                )
            ]);

            const movimientos = [];
            ventas.rows.forEach(v => movimientos.push({
                fecha: v.fecha, tipo: "venta", entrada: 0, salida: num(v.cantidad),
                detalle: `Venta ${v.folio || ""}`.trim(), usuario: v.cajero_nombre || ""
            }));
            cambios.rows.forEach(c => {
                if (num(c.devuelto) > 0) movimientos.push({ fecha: c.fecha, tipo: "devolucion", entrada: num(c.devuelto), salida: 0, detalle: `Regresó en el cambio de ${c.folio || "una venta"}`, usuario: c.usuario_nombre || "" });
                if (num(c.llevado) > 0) movimientos.push({ fecha: c.fecha, tipo: "cambio", entrada: 0, salida: num(c.llevado), detalle: `Se llevó en el cambio de ${c.folio || "una venta"}`, usuario: c.usuario_nombre || "" });
            });
            recepciones.rows.forEach(r => movimientos.push({
                fecha: r.fecha, tipo: "recepcion", entrada: num(r.cantidad), salida: 0,
                detalle: `Recepción de mercancía${r.proveedor ? " de " + r.proveedor : ""}${r.referencia ? " (" + r.referencia + ")" : ""}`, usuario: ""
            }));
            ajustes.rows.forEach(a => {
                const antes = num(a.stock_anterior), despues = num(a.stock_nuevo);
                const entrada = a.tipo === "entrada" ? num(a.cantidad) : a.tipo === "conteo" ? Math.max(0, despues - antes) : 0;
                const salida = a.tipo === "salida" ? num(a.cantidad) : a.tipo === "conteo" ? Math.max(0, antes - despues) : 0;
                movimientos.push({
                    fecha: a.fecha, tipo: a.tipo === "conteo" ? "conteo" : "ajuste", entrada, salida,
                    detalle: `${a.motivo || (a.tipo === "entrada" ? "Entrada" : a.tipo === "salida" ? "Salida" : "Conteo")}${a.referencia ? " (" + a.referencia + ")" : ""}`,
                    antes, despues, usuario: a.usuario_nombre || ""
                });
            });

            movimientos.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
            const recortados = movimientos.slice(0, MAXIMO_FILAS);
            const redondear = v => Math.round(v * 1000) / 1000;

            res.json({
                ok: true,
                producto: { id: producto.rows[0].id, nombre: producto.rows[0].nombre, codigo: producto.rows[0].codigo, unidad: producto.rows[0].unidad_venta || "pieza", existencia: redondear(num(producto.rows[0].stock) + num(producto.rows[0].stock_resto)) },
                dias,
                totales: { entradas: redondear(recortados.reduce((s, m) => s + m.entrada, 0)), salidas: redondear(recortados.reduce((s, m) => s + m.salida, 0)) },
                recortado: movimientos.length > recortados.length,
                movimientos: recortados
            });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
