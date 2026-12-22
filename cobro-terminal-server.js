// Cobro con terminal. Tres modos, ninguno activo en produccion si faltan sus variables:
//  - simulada  (COBRO_TERMINAL_SIMULADO=1): terminal de mentira, sin Mercado Pago.
//  - prueba    (MP_PRUEBA=1 + MP_ACCESS_TOKEN_PRUEBA): Mercado Pago de pruebas con su terminal virtual, sin dinero.
//  Las operaciones del cobro pasan por terminal-proveedores.js (hoy solo Mercado Pago; ahi se suman otras marcas).
//  - real      (MP_CLIENT_ID + MP_CLIENT_SECRET): cada negocio autoriza a Nexo y escoge su terminal.
//              MP_NEGOCIOS="1,3" limita quien lo ve mientras se prueba.

const crypto = require("crypto");
const mp = require("./mercado-pago");
const { proveedor } = require("./terminal-proveedores");

const MINUTOS_ORDEN = 2;
const redireccion = () => process.env.MP_REDIRECT_URI || "https://nexoposoficial.com/mercadopago/callback";
const modoGlobal = () => process.env.COBRO_TERMINAL_SIMULADO === "1" ? "simulada"
    : process.env.MP_PRUEBA === "1" && process.env.MP_ACCESS_TOKEN_PRUEBA ? "prueba"
        : process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET ? "real" : "";
const permitido = negocioId => !process.env.MP_NEGOCIOS || process.env.MP_NEGOCIOS.split(",").map(Number).includes(Number(negocioId));

// Las llaves de cada negocio se guardan cifradas.
const llaveCifrado = () => crypto.createHash("sha256").update(`mp:${process.env.MP_TOKEN_KEY || process.env.MP_CLIENT_SECRET}`).digest();
function cifrar(texto) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", llaveCifrado(), iv);
    const datos = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), datos]).toString("base64");
}
function descifrar(valor) {
    const b = Buffer.from(String(valor), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", llaveCifrado(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

let tablaLista = null;
function asegurarTabla(pool) {
    if (!tablaLista) {
        tablaLista = pool.query(`
            CREATE TABLE IF NOT EXISTS public.mercadopago_conexiones (
                negocio_id INTEGER PRIMARY KEY,
                access_token TEXT,
                refresh_token TEXT,
                mp_user_id TEXT,
                expira_at TIMESTAMPTZ,
                terminal_id TEXT,
                estado_oauth TEXT,
                estado_expira_at TIMESTAMPTZ,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `).catch(error => { tablaLista = null; throw error; });
    }
    return tablaLista;
}

function registrarRutas(app, { requerirAccesoNegocio, negocioIdDeRequest, pool, validarPinAdministrador }) {
    const ordenes = new Map();

    const fila = async negocioId => {
        await asegurarTabla(pool);
        return (await pool.query("SELECT * FROM public.mercadopago_conexiones WHERE negocio_id = $1", [negocioId])).rows[0] || null;
    };

    async function guardarTokens(negocioId, t) {
        await pool.query(
            `UPDATE public.mercadopago_conexiones SET access_token = $2, refresh_token = $3, mp_user_id = $4,
                    expira_at = NOW() + make_interval(secs => $5::int), estado_oauth = NULL, updated_at = NOW()
              WHERE negocio_id = $1`,
            [negocioId, cifrar(t.access_token), t.refresh_token ? cifrar(t.refresh_token) : null, String(t.user_id || ""), Number(t.expires_in) || 15552000]
        );
    }

    // Llave y terminal con las que cobra este negocio, o null si todavia no puede.
    async function conexion(negocioId) {
        const modo = modoGlobal();
        if (modo === "simulada") return { modo };
        if (!modo || !permitido(negocioId)) return null;
        if (modo === "prueba") return { modo, proveedor: "mercadopago", token: process.env.MP_ACCESS_TOKEN_PRUEBA, terminalId: mp.TERMINAL_VIRTUAL };

        const f = await fila(negocioId);
        if (!f?.access_token || !f.terminal_id) return null;
        let token = descifrar(f.access_token);
        // La llave dura 180 dias: se renueva sola cuando le queda menos de 15.
        if (f.refresh_token && f.expira_at && new Date(f.expira_at).getTime() - Date.now() < 15 * 86400000) {
            const nuevo = await mp.pedirToken({ grant_type: "refresh_token", refresh_token: descifrar(f.refresh_token) });
            await guardarTokens(negocioId, nuevo);
            token = nuevo.access_token;
        }
        return { modo, proveedor: "mercadopago", token, terminalId: f.terminal_id };
    }

    const vista = o => ({ ok: true, id: o.id, monto: o.monto, estado: o.estado });
    const falla = (res, error) => {
        console.error("[cobro-terminal]", error.estatus || "", error.codigo || "", error.message);
        res.status(502).json({ ok: false, error: error.codigo === "already_queued_order_on_terminal" ? "La terminal ya tiene un cobro pendiente. Cancelalo ahi." : "Mercado Pago no respondio" });
    };

    async function actualizar(orden, con) {
        if (orden.estado !== "esperando") return orden;
        if (con.modo === "simulada") {
            if (Date.now() - orden.creada > MINUTOS_ORDEN * 60 * 1000) orden.estado = "vencido";
        } else {
            orden.estado = await proveedor(con.proveedor).ver(con.token, orden.externoId);
        }
        return orden;
    }

    // Envuelve cada ruta de ordenes: resuelve la conexion del negocio y atrapa fallas.
    const conTerminal = manejar => async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            const con = await conexion(negocioId);
            if (!con) return res.status(404).json({ ok: false, error: "El cobro con terminal no esta disponible" });
            await manejar(req, res, con, negocioId);
        } catch (error) {
            falla(res, error);
        }
    };
    const buscar = (req, res, negocioId) => {
        const orden = ordenes.get(req.params.id);
        if (orden && orden.negocioId === negocioId) return orden;
        res.status(404).json({ ok: false, error: "Ese cobro ya no existe" });
        return null;
    };

    app.get("/cobro-terminal/estado", requerirAccesoNegocio, async (req, res) => {
        try {
            const con = await conexion(negocioIdDeRequest(req));
            res.json({ ok: true, activo: Boolean(con), simulado: con?.modo === "simulada" || con?.modo === "prueba" });
        } catch (error) {
            falla(res, error);
        }
    });

    app.post("/cobro-terminal/ordenes", requerirAccesoNegocio, conTerminal(async (req, res, con, negocioId) => {
        const monto = Math.round(Number(req.body?.monto) * 100) / 100;
        const referencia = String(req.body?.referencia || "").replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 56);
        if (!(monto > 0) || !referencia) return res.status(400).json({ ok: false, error: "Falta el monto del cobro" });

        // La misma venta nunca se cobra dos veces: si ya hay una orden aprobada o en espera, se regresa esa.
        for (const previa of ordenes.values()) {
            if (previa.negocioId !== negocioId || previa.referencia !== referencia || previa.monto !== monto) continue;
            if (["esperando", "aprobado"].includes((await actualizar(previa, con)).estado)) return res.json(vista(previa));
        }

        const orden = { id: crypto.randomUUID(), negocioId, monto, referencia, estado: "esperando", creada: Date.now() };
        if (con.modo !== "simulada") {
            // Cada intento lleva su propia referencia (algunas marcas no dejan repetirla).
            orden.externoId = (await proveedor(con.proveedor).crear({ token: con.token, monto, referencia: `${referencia}-${orden.id.slice(0, 7)}`, terminalId: con.terminalId })).id;
        }
        ordenes.set(orden.id, orden);
        res.json(vista(orden));
    }));

    app.get("/cobro-terminal/ordenes/:id", requerirAccesoNegocio, conTerminal(async (req, res, con, negocioId) => {
        const orden = buscar(req, res, negocioId);
        if (orden) res.json(vista(await actualizar(orden, con)));
    }));

    // Si el cliente alcanzo a pagar, cancelar no lo deshace: se regresa "aprobado" y la caja registra la venta.
    app.post("/cobro-terminal/ordenes/:id/cancelar", requerirAccesoNegocio, conTerminal(async (req, res, con, negocioId) => {
        const orden = buscar(req, res, negocioId);
        if (!orden) return;
        if (orden.estado === "esperando") {
            if (con.modo === "simulada") orden.estado = "cancelado";
            else {
                await proveedor(con.proveedor).cancelar(con.token, orden.externoId).catch(error => { if (error.estatus !== 409) throw error; });
                await actualizar(orden, con);
            }
        }
        res.json(vista(orden));
    }));

    app.post("/cobro-terminal/ordenes/:id/simular", requerirAccesoNegocio, conTerminal(async (req, res, con, negocioId) => {
        const orden = buscar(req, res, negocioId);
        if (!orden) return;
        const resultado = req.body?.resultado;
        if (!["aprobado", "rechazado"].includes(resultado) || con.modo === "real") return res.status(400).json({ ok: false, error: "Resultado no valido" });
        if (orden.estado === "esperando") {
            if (con.modo === "simulada") orden.estado = resultado;
            else await proveedor(con.proveedor).simular(con.token, orden.externoId, resultado);
        }
        res.json(vista(orden));
    }));

    // ----- Conectar el Mercado Pago de cada negocio (solo modo real)

    const soloReal = manejar => async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            if (modoGlobal() !== "real" || !permitido(negocioId)) return res.status(404).json({ ok: false, error: "No disponible" });
            await manejar(req, res, negocioId);
        } catch (error) {
            falla(res, error);
        }
    };
    // Seis PIN equivocados seguidos bloquean al negocio cinco minutos.
    const fallos = new Map();
    const conPin = async (req, res, negocioId) => {
        const previo = fallos.get(negocioId);
        const vigente = previo && Date.now() - previo.desde < 5 * 60 * 1000 ? previo : null;
        if (vigente && vigente.veces >= 6) {
            res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." });
            return false;
        }
        if (await validarPinAdministrador(pool, negocioId, req.body?.pin)) { fallos.delete(negocioId); return true; }
        fallos.set(negocioId, { desde: vigente?.desde || Date.now(), veces: (vigente?.veces || 0) + 1 });
        res.status(403).json({ ok: false, error: "PIN de administrador incorrecto." });
        return false;
    };

    app.get("/mercadopago/estado", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            if (modoGlobal() !== "real" || !permitido(negocioId)) return res.json({ ok: true, disponible: false });
            const f = await fila(negocioId);
            res.json({ ok: true, disponible: true, conectado: Boolean(f?.access_token), terminalId: f?.terminal_id || "" });
        } catch (error) {
            falla(res, error);
        }
    });

    app.post("/mercadopago/pin", requerirAccesoNegocio, soloReal(async (req, res, negocioId) => {
        if (await conPin(req, res, negocioId)) res.json({ ok: true });
    }));

    app.post("/mercadopago/conectar", requerirAccesoNegocio, soloReal(async (req, res, negocioId) => {
        if (!await conPin(req, res, negocioId)) return;
        await asegurarTabla(pool);
        const estado = crypto.randomBytes(24).toString("hex");
        await pool.query(
            `INSERT INTO public.mercadopago_conexiones (negocio_id, estado_oauth, estado_expira_at) VALUES ($1, $2, NOW() + INTERVAL '10 minutes')
             ON CONFLICT (negocio_id) DO UPDATE SET estado_oauth = $2, estado_expira_at = NOW() + INTERVAL '10 minutes'`,
            [negocioId, estado]
        );
        res.json({ ok: true, url: mp.urlAutorizacion({ estado, redireccion: redireccion() }) });
    }));

    // Aqui regresa Mercado Pago despues de que el dueno autoriza. Es publica: la protege el "state" de un solo uso.
    app.get("/mercadopago/callback", async (req, res) => {
        const pagina = (estatus, texto) => res.status(estatus).type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;text-align:center;padding:60px 20px"><h1>${texto}</h1><p>Ya puedes cerrar esta ventana y regresar a Nexo.</p>`);
        try {
            const { code, state } = req.query;
            if (modoGlobal() !== "real" || !code || !state) return pagina(400, "No se pudo conectar");
            await asegurarTabla(pool);
            const { rows } = await pool.query(
                "UPDATE public.mercadopago_conexiones SET estado_expira_at = NULL WHERE estado_oauth = $1 AND estado_expira_at > NOW() RETURNING negocio_id",
                [String(state)]
            );
            if (!rows.length) return pagina(400, "El enlace venció. Vuelve a intentarlo desde Nexo");
            const t = await mp.pedirToken({ grant_type: "authorization_code", code: String(code), redirect_uri: redireccion() });
            await guardarTokens(rows[0].negocio_id, t);
            pagina(200, "✓ Mercado Pago conectado");
        } catch (error) {
            console.error("[mercadopago] callback", error.estatus || "", error.codigo || "", error.message);
            pagina(502, "No se pudo conectar");
        }
    });

    app.get("/mercadopago/terminales", requerirAccesoNegocio, soloReal(async (req, res, negocioId) => {
        const f = await fila(negocioId);
        if (!f?.access_token) return res.status(400).json({ ok: false, error: "Primero conecta Mercado Pago" });
        const lista = await mp.listarTerminales(descifrar(f.access_token));
        res.json({ ok: true, elegida: f.terminal_id || "", terminales: lista.map(t => ({ id: t.id, modo: t.operating_mode })) });
    }));

    // Escoger la terminal la pone en "punto de venta": a partir de ahi el total lo manda Nexo.
    app.post("/mercadopago/terminal", requerirAccesoNegocio, soloReal(async (req, res, negocioId) => {
        if (!await conPin(req, res, negocioId)) return;
        const f = await fila(negocioId);
        const id = String(req.body?.id || "");
        if (!f?.access_token) return res.status(400).json({ ok: false, error: "Primero conecta Mercado Pago" });
        const token = descifrar(f.access_token);
        if (!(await mp.listarTerminales(token)).some(t => t.id === id)) return res.status(404).json({ ok: false, error: "Esa terminal no es de tu cuenta" });
        await mp.modoTerminal(token, id, "PDV");
        await pool.query("UPDATE public.mercadopago_conexiones SET terminal_id = $2, updated_at = NOW() WHERE negocio_id = $1", [negocioId, id]);
        res.json({ ok: true });
    }));

    // Quitar la conexion regresa la terminal a como estaba (se teclea el monto a mano).
    app.post("/mercadopago/desconectar", requerirAccesoNegocio, soloReal(async (req, res, negocioId) => {
        if (!await conPin(req, res, negocioId)) return;
        const f = await fila(negocioId);
        if (f?.access_token && f.terminal_id) {
            await mp.modoTerminal(descifrar(f.access_token), f.terminal_id, "STANDALONE")
                .catch(error => console.error("[mercadopago] no se pudo regresar la terminal:", error.message));
        }
        await pool.query("DELETE FROM public.mercadopago_conexiones WHERE negocio_id = $1", [negocioId]);
        res.json({ ok: true });
    }));
}

module.exports = { registrarRutas };
