// Conectar otra computadora con un codigo de 6 numeros, sin escribir el correo ni
// la contrasena del dueno en ella.
//   1. En una computadora ya conectada: PIN de administrador -> codigo (10 minutos, un solo uso).
//   2. En la nueva: escribe el codigo -> recibe su propio token de dispositivo.

const crypto = require("crypto");

const MINUTOS_CODIGO = 10;

let tablaLista = null;
function asegurarTabla(pool) {
    if (!tablaLista) {
        tablaLista = pool.query(`
            CREATE TABLE IF NOT EXISTS public.codigos_computadora (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER NOT NULL,
                codigo_hash TEXT NOT NULL,
                expira_at TIMESTAMPTZ NOT NULL,
                usado_at TIMESTAMPTZ,
                dispositivo_id INTEGER,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `).catch(error => { tablaLista = null; throw error; });
    }
    return tablaLista;
}

// Limite en memoria: 6 numeros se podrian adivinar a fuerza de intentos.
function crearTope(maximo, ventanaMs) {
    const fallos = new Map();
    const vigentes = clave => (fallos.get(clave) || []).filter(t => Date.now() - t < ventanaMs);
    return {
        lleno: clave => vigentes(clave).length >= maximo,
        anotar: clave => fallos.set(clave, [...vigentes(clave), Date.now()])
    };
}
const topePorIp = crearTope(8, 15 * 60 * 1000);
const topeGeneral = crearTope(200, 60 * 60 * 1000);

const hashCodigo = codigo => crypto.createHash("sha256").update(`computadora:${codigo}`).digest("hex");
const limpiar = (valor, maximo) => String(valor || "").trim().slice(0, maximo);

// Los celulares no cuentan como computadora: la app del dueno se registra como "Celular (...)".
const esCelular = nombre => /^celular|iphone|ipad|android|linux (arm|aarch)/i.test(String(nombre || ""));

function registrarRutas(app, pool, { requerirAccesoNegocio, negocioIdDeRequest, funcionDelPlan, validarPinAdministrador, generarToken, hashToken, responderError }) {
    async function cupo(negocioId) {
        const { limite } = await funcionDelPlan(negocioId, "dispositivos.vincular");
        const { rows } = await pool.query(
            "SELECT nombre_dispositivo FROM public.dispositivos_vinculados WHERE negocio_id = $1 AND revocado_at IS NULL",
            [negocioId]
        );
        const usados = rows.filter(f => !esCelular(f.nombre_dispositivo)).length;
        return { limite, usados, lleno: limite !== null && usados >= limite };
    }

    app.get("/computadoras", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            const estaId = req.negocioDispositivo?.dispositivo_id || null;
            const { rows } = await pool.query(
                `SELECT id, nombre_dispositivo, ultimo_uso_at FROM public.dispositivos_vinculados
                  WHERE negocio_id = $1 AND revocado_at IS NULL ORDER BY creado_at`,
                [negocioId]
            );
            const { limite } = await cupo(negocioId);
            res.json({ ok: true, limite, equipos: rows.map(f => ({ id: f.id, nombre: f.nombre_dispositivo, ultimoUsoAt: f.ultimo_uso_at, esEsta: f.id === estaId, tipo: esCelular(f.nombre_dispositivo) ? "celular" : "computadora" })) });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Desconectar un equipo: pide PIN de administrador y respeta la funcion del plan.
    app.post("/computadoras/:id/quitar", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            const id = Number(req.params.id) || 0;
            if (topePorIp.lleno(`pin:${req.ip}`)) {
                return res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." });
            }
            if (!await validarPinAdministrador(pool, negocioId, req.body?.pin)) {
                topePorIp.anotar(`pin:${req.ip}`);
                return res.status(403).json({ ok: false, error: "PIN de administrador incorrecto." });
            }
            if (id === req.negocioDispositivo?.dispositivo_id) {
                return res.status(400).json({ ok: false, error: "No puedes quitar la computadora que estas usando." });
            }
            if (!(await funcionDelPlan(negocioId, "dispositivos.revocacion_remota")).incluido) {
                return res.status(403).json({ ok: false, error: "Quitar un equipo a distancia esta disponible desde el plan Plus." });
            }
            await pool.query("UPDATE public.dispositivos_vinculados SET revocado_at = NOW() WHERE id = $1 AND negocio_id = $2 AND revocado_at IS NULL", [id, negocioId]);
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/computadoras/codigo", requerirAccesoNegocio, async (req, res) => {
        const client = await pool.connect();
        try {
            const negocioId = negocioIdDeRequest(req);

            if (topePorIp.lleno(`pin:${req.ip}`)) {
                return res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." });
            }
            if (!await validarPinAdministrador(client, negocioId, req.body?.pin)) {
                topePorIp.anotar(`pin:${req.ip}`);
                return res.status(403).json({ ok: false, error: "PIN de administrador incorrecto." });
            }

            const { limite, lleno } = await cupo(negocioId);
            if (lleno) {
                return res.status(403).json({ ok: false, error: `Tu plan permite hasta ${limite} equipo(s). Desconecta uno o amplia tu plan.` });
            }

            await asegurarTabla(pool);
            // Solo vale el ultimo codigo que se pidio.
            await client.query("UPDATE public.codigos_computadora SET expira_at = NOW() WHERE negocio_id = $1 AND usado_at IS NULL AND expira_at > NOW()", [negocioId]);

            let codigo = null;
            for (let intento = 0; intento < 5 && !codigo; intento += 1) {
                const candidato = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
                const repetido = await client.query("SELECT 1 FROM public.codigos_computadora WHERE codigo_hash = $1 AND usado_at IS NULL AND expira_at > NOW()", [hashCodigo(candidato)]);
                if (!repetido.rows.length) codigo = candidato;
            }
            if (!codigo) throw new Error("No se pudo generar el codigo");

            const { rows } = await client.query(
                `INSERT INTO public.codigos_computadora (negocio_id, codigo_hash, expira_at)
                 VALUES ($1, $2, NOW() + make_interval(mins => $3::int)) RETURNING id`,
                [negocioId, hashCodigo(codigo), MINUTOS_CODIGO]
            );
            res.json({ ok: true, id: rows[0].id, codigo, minutos: MINUTOS_CODIGO });
        } catch (error) {
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    app.get("/computadoras/codigo/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const { rows } = await pool.query(
                `SELECT c.usado_at, c.expira_at < NOW() AS vencido, d.nombre_dispositivo
                   FROM public.codigos_computadora c LEFT JOIN public.dispositivos_vinculados d ON d.id = c.dispositivo_id
                  WHERE c.id = $1 AND c.negocio_id = $2`,
                [Number(req.params.id) || 0, negocioIdDeRequest(req)]
            );
            if (!rows.length) return res.status(404).json({ ok: false, error: "Codigo no encontrado" });
            res.json({ ok: true, usado: Boolean(rows[0].usado_at), vencido: !rows[0].usado_at && rows[0].vencido, nombre: rows[0].nombre_dispositivo || "" });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Publica: la computadora nueva todavia no tiene ninguna credencial, solo el codigo.
    app.post("/computadoras/conectar", async (req, res) => {
        const codigo = String(req.body?.codigo || "").replace(/\D/g, "");

        if (topePorIp.lleno(req.ip) || topeGeneral.lleno("todos")) {
            return res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." });
        }
        const malo = () => {
            topePorIp.anotar(req.ip);
            topeGeneral.anotar("todos");
            return res.status(404).json({ ok: false, error: "Ese codigo no existe o ya vencio. Pide uno nuevo en la otra computadora." });
        };
        if (codigo.length !== 6) return malo();

        let client;
        try {
            await asegurarTabla(pool);
            client = await pool.connect();
            await client.query("BEGIN");
            // El UPDATE ocupa el codigo: dos computadoras no pueden usar el mismo.
            const { rows } = await client.query(
                `UPDATE public.codigos_computadora SET usado_at = NOW()
                  WHERE codigo_hash = $1 AND usado_at IS NULL AND expira_at > NOW()
                  RETURNING id, negocio_id`,
                [hashCodigo(codigo)]
            );
            if (!rows.length) {
                await client.query("ROLLBACK");
                return malo();
            }
            const { id, negocio_id: negocioId } = rows[0];

            const { limite, lleno } = await cupo(negocioId);
            if (lleno) {
                await client.query("ROLLBACK");
                return res.status(403).json({ ok: false, error: `Este negocio ya usa sus ${limite} equipo(s).` });
            }

            const token = generarToken();
            const dispositivo = await client.query(
                `INSERT INTO public.dispositivos_vinculados (negocio_id, token_hash, nombre_dispositivo, vinculado_por_correo)
                 VALUES ($1, $2, $3, 'codigo') RETURNING id`,
                [negocioId, hashToken(token), limpiar(req.body?.nombre, 120) || "Otra computadora"]
            );
            await client.query("UPDATE public.codigos_computadora SET dispositivo_id = $2 WHERE id = $1", [id, dispositivo.rows[0].id]);
            await client.query("COMMIT");
            res.json({ ok: true, token });
        } catch (error) {
            if (client) await client.query("ROLLBACK").catch(() => {});
            responderError(res, error);
        } finally {
            client?.release();
        }
    });

    app.put("/computadoras/esta/nombre", requerirAccesoNegocio, async (req, res) => {
        const nombre = limpiar(req.body?.nombre, 120);
        if (!nombre || !req.negocioDispositivo?.dispositivo_id) {
            return res.status(400).json({ ok: false, error: "Escribe un nombre para esta computadora." });
        }
        try {
            await pool.query("UPDATE public.dispositivos_vinculados SET nombre_dispositivo = $1 WHERE id = $2 AND negocio_id = $3",
                [nombre, req.negocioDispositivo.dispositivo_id, negocioIdDeRequest(req)]);
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = { registrarRutas };
