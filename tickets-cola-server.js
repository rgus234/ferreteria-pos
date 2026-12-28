// Ticket desde el celular: el celular deja aqui el pedido y la computadora del negocio (Nexo de escritorio, con
// impresion sin ventanas) lo recoge e imprime. Un pedido solo lo toma una computadora y caduca a los 3 minutos,
// para que no salgan tickets viejos al prender la computadora.
const { responderError } = require("./error-utils");

module.exports = function registrarTicketsCola({ app, pool, requerirAccesoNegocio, negocioActual }) {
    let tabla = null;
    const asegurarTabla = () => (tabla = tabla || pool.query(`
        CREATE TABLE IF NOT EXISTS public.tickets_cola (
            id BIGSERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            venta_id BIGINT,
            abrir_cajon BOOLEAN NOT NULL DEFAULT false,
            estado TEXT NOT NULL DEFAULT 'pendiente',
            creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`).catch(error => { tabla = null; throw error; }));

    // Ultima vez que pregunto una computadora de cada negocio (en memoria: basta para saber si hay quien imprima).
    const oyentes = new Map();
    const hayComputadora = id => Date.now() - (oyentes.get(id) || 0) < 20000;
    const VIGENTE = "creado_en > NOW() - INTERVAL '3 minutes'";

    const ruta = (metodo, camino, manejar) => app[metodo](camino, requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            await asegurarTabla();
            await manejar(req, res, negocio.id);
        } catch (error) {
            responderError(res, error);
        }
    });
    const fallo = (res, estado, error) => res.status(estado).json({ ok: false, error });

    ruta("get", "/tickets-cola/computadora", async (req, res, negocioId) => res.json({ ok: true, activa: hayComputadora(negocioId) }));

    ruta("post", "/tickets-cola", async (req, res, negocioId) => {
        const folio = String(req.body?.folio || "").slice(0, 60);
        const ventaId = (await pool.query(`SELECT id FROM public.historial_ventas WHERE negocio_id = $1 AND folio = $2 ORDER BY id DESC LIMIT 1`, [negocioId, folio])).rows[0]?.id;
        if (!ventaId) return fallo(res, 404, "No encontré esa venta.");
        await pool.query(`DELETE FROM public.tickets_cola WHERE negocio_id = $1 AND creado_en < NOW() - INTERVAL '2 days'`, [negocioId]);
        const nuevo = await pool.query(
            `INSERT INTO public.tickets_cola (negocio_id, venta_id, abrir_cajon) VALUES ($1, $2, $3) RETURNING id`,
            [negocioId, ventaId, req.body?.abrirCajon === true]
        );
        res.json({ ok: true, id: Number(nuevo.rows[0].id), activa: hayComputadora(negocioId) });
    });

    // La computadora pregunta y, en el mismo paso, se queda con lo pendiente.
    ruta("get", "/tickets-cola", async (req, res, negocioId) => {
        oyentes.set(negocioId, Date.now());
        const filas = (await pool.query(
            `UPDATE public.tickets_cola SET estado = 'imprimiendo'
             WHERE id IN (SELECT id FROM public.tickets_cola WHERE negocio_id = $1 AND estado = 'pendiente' AND ${VIGENTE} ORDER BY id LIMIT 3 FOR UPDATE SKIP LOCKED)
             RETURNING id, venta_id, abrir_cajon`,
            [negocioId]
        )).rows;
        res.json({ ok: true, trabajos: filas.sort((a, b) => a.id - b.id).map(f => ({ id: Number(f.id), ventaId: f.venta_id && Number(f.venta_id), abrirCajon: f.abrir_cajon })) });
    });

    ruta("post", "/tickets-cola/:id/listo", async (req, res, negocioId) => {
        await pool.query(`UPDATE public.tickets_cola SET estado = $3 WHERE id = $1 AND negocio_id = $2`, [Number(req.params.id) || 0, negocioId, req.body?.ok === true ? "impreso" : "error"]);
        res.json({ ok: true });
    });

    ruta("get", "/tickets-cola/:id", async (req, res, negocioId) => {
        const fila = (await pool.query(`SELECT estado, ${VIGENTE} AS vigente FROM public.tickets_cola WHERE id = $1 AND negocio_id = $2`, [Number(req.params.id) || 0, negocioId])).rows[0];
        if (!fila) return fallo(res, 404, "No está.");
        res.json({ ok: true, estado: fila.estado === "pendiente" && !fila.vigente ? "caducado" : fila.estado });
    });
};
