// Cobro con terminal. Por ahora SOLO la terminal simulada (COBRO_TERMINAL_SIMULADO=1, nunca en produccion):
// sirve para construir y probar la caja sin Mercado Pago. Sin esa variable la funcion no existe para nadie.
// Al conectar Mercado Pago (API de Orders) se cambia lo de adentro de estas rutas; la caja no cambia.

const crypto = require("crypto");

const MINUTOS_ORDEN = 2;

function registrarRutas(app, { requerirAccesoNegocio, negocioIdDeRequest }) {
    const simulado = () => process.env.COBRO_TERMINAL_SIMULADO === "1";
    const ordenes = new Map();

    const vista = o => ({ ok: true, id: o.id, monto: o.monto, estado: o.estado });
    const vencer = o => {
        if (o.estado === "esperando" && Date.now() - o.creada > MINUTOS_ORDEN * 60 * 1000) o.estado = "vencido";
        return o;
    };
    const activa = (req, res, next) => simulado() ? next() : res.status(404).json({ ok: false, error: "El cobro con terminal no esta disponible" });
    const buscar = (req, res) => {
        const orden = ordenes.get(req.params.id);
        if (orden && orden.negocioId === negocioIdDeRequest(req)) return vencer(orden);
        res.status(404).json({ ok: false, error: "Ese cobro ya no existe" });
        return null;
    };

    app.get("/cobro-terminal/estado", requerirAccesoNegocio, (req, res) => res.json({ ok: true, activo: simulado(), simulado: simulado() }));

    app.post("/cobro-terminal/ordenes", requerirAccesoNegocio, activa, (req, res) => {
        const negocioId = negocioIdDeRequest(req);
        const monto = Math.round(Number(req.body?.monto) * 100) / 100;
        const referencia = String(req.body?.referencia || "").slice(0, 100);
        if (!(monto > 0) || !referencia) return res.status(400).json({ ok: false, error: "Falta el monto del cobro" });

        // La misma venta nunca se cobra dos veces: si ya hay una orden aprobada o en espera, se regresa esa.
        const previa = [...ordenes.values()].find(o => o.negocioId === negocioId && o.referencia === referencia && o.monto === monto && ["esperando", "aprobado"].includes(vencer(o).estado));
        if (previa) return res.json(vista(previa));

        const orden = { id: crypto.randomUUID(), negocioId, monto, referencia, estado: "esperando", creada: Date.now() };
        ordenes.set(orden.id, orden);
        res.json(vista(orden));
    });

    app.get("/cobro-terminal/ordenes/:id", requerirAccesoNegocio, activa, (req, res) => {
        const orden = buscar(req, res);
        if (orden) res.json(vista(orden));
    });

    // Si el cliente alcanzo a pagar, cancelar no lo deshace: se regresa "aprobado" y la caja registra la venta.
    app.post("/cobro-terminal/ordenes/:id/cancelar", requerirAccesoNegocio, activa, (req, res) => {
        const orden = buscar(req, res);
        if (!orden) return;
        if (orden.estado === "esperando") orden.estado = "cancelado";
        res.json(vista(orden));
    });

    app.post("/cobro-terminal/ordenes/:id/simular", requerirAccesoNegocio, activa, (req, res) => {
        const orden = buscar(req, res);
        if (!orden) return;
        const resultado = req.body?.resultado;
        if (!["aprobado", "rechazado"].includes(resultado)) return res.status(400).json({ ok: false, error: "Resultado no valido" });
        if (orden.estado === "esperando") orden.estado = resultado;
        res.json(vista(orden));
    });
}

module.exports = { registrarRutas };
