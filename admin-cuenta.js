// Cuenta del administrador de Nexo (correo + contraseña propia), aparte de cualquier negocio.
// - Solo existe UN correo autorizado (NEXO_ADMIN_CORREO). Para crear o cambiar la contraseña se manda un codigo a ese correo.
// - Al entrar se entrega una sesion ("ses_...") que el panel manda en el mismo encabezado x-admin-key; asi todo el panel y todas las
//   rutas /admin/api funcionan igual con la clave de siempre o con la sesion. La clave ADMIN_KEY sigue sirviendo como respaldo.
const crypto = require("crypto");

const CORREO_POR_DEFECTO = "gustavodiazruiz4@gmail.com";
const DIAS_SESION = 60;
const MINUTOS_CODIGO = 15;
const MAX_INTENTOS_CODIGO = 5;
const MIN_CLAVE = 10;

const sha = texto => crypto.createHash("sha256").update(String(texto)).digest("hex");
const iguales = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

let tablasListas = false;

async function asegurarTablas(pool) {
    if (tablasListas) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS public.admin_cuenta (correo TEXT PRIMARY KEY, clave_hash TEXT NOT NULL, clave_sal TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.admin_codigos (correo TEXT PRIMARY KEY, codigo_hash TEXT NOT NULL, expira TIMESTAMPTZ NOT NULL, intentos INT NOT NULL DEFAULT 0, creado TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.admin_sesiones (token_hash TEXT PRIMARY KEY, correo TEXT NOT NULL, expira TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    tablasListas = true;
}

const hashClave = (clave, sal) => crypto.scryptSync(String(clave), Buffer.from(sal, "hex"), 64).toString("hex");

// Limitador simple en memoria: max intentos por ventana, por llave (ip o correo).
function limitador(max, ventanaMs) {
    const mapa = new Map();
    return {
        permitido(llave) { const ahora = Date.now(); const v = (mapa.get(llave) || []).filter(t => ahora - t < ventanaMs); mapa.set(llave, v); return v.length < max; },
        registrar(llave) { const v = mapa.get(llave) || []; v.push(Date.now()); mapa.set(llave, v); },
        limpiar(llave) { mapa.delete(llave); }
    };
}

async function crearSesion(pool, correo) {
    const token = "ses_" + crypto.randomBytes(32).toString("hex");
    await pool.query(`INSERT INTO public.admin_sesiones (token_hash, correo, expira) VALUES ($1, $2, NOW() + ($3 || ' days')::interval)`, [sha(token), correo, String(DIAS_SESION)]);
    await pool.query(`DELETE FROM public.admin_sesiones WHERE expira < NOW()`);
    return token;
}

// ¿Este valor (lo que llega en x-admin-key) es una sesion valida del administrador?
async function sesionValida(pool, valor) {
    const texto = String(valor || "");
    if (!texto.startsWith("ses_") || texto.length < 40) return false;
    await asegurarTablas(pool);
    const fila = (await pool.query(`SELECT 1 FROM public.admin_sesiones WHERE token_hash = $1 AND expira > NOW()`, [sha(texto)])).rows[0];
    return Boolean(fila);
}

// Para las rutas que revisan la clave a mano: clave de siempre o sesion.
async function adminAutorizado(pool, req, claveConfigurada) {
    const recibida = String(req.get("x-admin-key") || "");
    if (!recibida) return false;
    if (recibida.startsWith("ses_")) return sesionValida(pool, recibida);
    return Boolean(claveConfigurada) && iguales(recibida, claveConfigurada);
}

function instalar(app, pool, { entorno = process.env, enviar } = {}) {
    const correoAdmin = String(entorno.NEXO_ADMIN_CORREO || CORREO_POR_DEFECTO).trim().toLowerCase();
    const mandar = enviar || ((correo, codigo) => require("./email").enviarCorreoRecuperacion(correo, "Administrador de Nexo", codigo));
    const porIp = limitador(10, 15 * 60 * 1000);
    const codigosPorCorreo = limitador(3, 60 * 60 * 1000);
    const esElCorreo = correo => String(correo || "").trim().toLowerCase() === correoAdmin;
    const generica = { ok: true, mensaje: "Si ese correo es el del administrador, te llegó un código." };
    const falla = (res, estado, error) => res.status(estado).json({ ok: false, error });

    // Pide un codigo para crear la contraseña (primera vez) o cambiarla (si la olvidaste).
    app.post("/admin/auth/codigo", async (req, res) => {
        try {
            if (!porIp.permitido(req.ip)) return falla(res, 429, "Demasiados intentos. Espera unos minutos.");
            porIp.registrar(req.ip);
            if (!esElCorreo(req.body?.correo)) return res.json(generica);
            if (!codigosPorCorreo.permitido(correoAdmin)) return falla(res, 429, "Ya pediste varios códigos. Espera una hora.");
            codigosPorCorreo.registrar(correoAdmin);

            await asegurarTablas(pool);
            const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
            await pool.query(
                `INSERT INTO public.admin_codigos (correo, codigo_hash, expira, intentos, creado) VALUES ($1, $2, NOW() + ($3 || ' minutes')::interval, 0, NOW())
                 ON CONFLICT (correo) DO UPDATE SET codigo_hash = EXCLUDED.codigo_hash, expira = EXCLUDED.expira, intentos = 0, creado = NOW()`,
                [correoAdmin, sha(codigo + correoAdmin), String(MINUTOS_CODIGO)]);
            await mandar(correoAdmin, codigo);
            res.json(generica);
        } catch (error) { console.error(error); falla(res, 500, "No se pudo enviar el código. Intenta de nuevo."); }
    });

    // Crea o cambia la contraseña con el codigo recibido y deja la sesion iniciada.
    app.post("/admin/auth/crear", async (req, res) => {
        try {
            if (!porIp.permitido(req.ip)) return falla(res, 429, "Demasiados intentos. Espera unos minutos.");
            const { correo, codigo, clave } = req.body || {};
            if (!esElCorreo(correo)) { porIp.registrar(req.ip); return falla(res, 400, "Código incorrecto o vencido."); }
            if (String(clave || "").length < MIN_CLAVE) return falla(res, 400, `La contraseña debe tener al menos ${MIN_CLAVE} caracteres.`);

            await asegurarTablas(pool);
            const fila = (await pool.query(`SELECT codigo_hash, intentos FROM public.admin_codigos WHERE correo = $1 AND expira > NOW()`, [correoAdmin])).rows[0];
            if (!fila || fila.intentos >= MAX_INTENTOS_CODIGO) { porIp.registrar(req.ip); return falla(res, 400, "Código incorrecto o vencido. Pide uno nuevo."); }

            if (!iguales(sha(String(codigo || "").trim() + correoAdmin), fila.codigo_hash)) {
                porIp.registrar(req.ip);
                await pool.query(`UPDATE public.admin_codigos SET intentos = intentos + 1 WHERE correo = $1`, [correoAdmin]);
                return falla(res, 400, "Código incorrecto o vencido.");
            }

            const sal = crypto.randomBytes(16).toString("hex");
            await pool.query(
                `INSERT INTO public.admin_cuenta (correo, clave_hash, clave_sal, updated_at) VALUES ($1, $2, $3, NOW())
                 ON CONFLICT (correo) DO UPDATE SET clave_hash = EXCLUDED.clave_hash, clave_sal = EXCLUDED.clave_sal, updated_at = NOW()`,
                [correoAdmin, hashClave(clave, sal), sal]);
            await pool.query(`DELETE FROM public.admin_codigos WHERE correo = $1`, [correoAdmin]);
            // Cambiar la contraseña cierra las demas sesiones abiertas.
            await pool.query(`DELETE FROM public.admin_sesiones WHERE correo = $1`, [correoAdmin]);
            res.json({ ok: true, sesion: await crearSesion(pool, correoAdmin) });
        } catch (error) { console.error(error); falla(res, 500, "No se pudo guardar la contraseña."); }
    });

    app.post("/admin/auth/entrar", async (req, res) => {
        try {
            if (!porIp.permitido(req.ip)) return falla(res, 429, "Demasiados intentos. Espera unos minutos.");
            const { correo, clave } = req.body || {};
            await asegurarTablas(pool);
            const fila = esElCorreo(correo) ? (await pool.query(`SELECT clave_hash, clave_sal FROM public.admin_cuenta WHERE correo = $1`, [correoAdmin])).rows[0] : null;
            // Siempre se hace el calculo, exista o no la cuenta, para no dar pistas por tiempo.
            const calculado = hashClave(String(clave || ""), fila ? fila.clave_sal : "00".repeat(16));

            if (!fila || !iguales(calculado, fila.clave_hash)) {
                porIp.registrar(req.ip);
                return falla(res, 401, "Correo o contraseña incorrectos.");
            }

            porIp.limpiar(req.ip);
            res.json({ ok: true, sesion: await crearSesion(pool, correoAdmin) });
        } catch (error) { console.error(error); falla(res, 500, "No se pudo entrar. Intenta de nuevo."); }
    });

    app.post("/admin/auth/salir", async (req, res) => {
        try {
            const token = String(req.get("x-admin-key") || "");
            if (token.startsWith("ses_")) { await asegurarTablas(pool); await pool.query(`DELETE FROM public.admin_sesiones WHERE token_hash = $1`, [sha(token)]); }
            res.json({ ok: true });
        } catch (error) { falla(res, 500, "No se pudo cerrar la sesión."); }
    });

    // Manifiesto para instalar el panel como app propia en el celular.
    app.get("/admin/manifest.json", (_req, res) => {
        res.type("application/manifest+json").send(JSON.stringify({
            id: "/admin/", name: "Nexo Admin", short_name: "Nexo Admin", description: "Administración de Nexo: clientes, recargas y pendientes.", lang: "es-MX",
            display: "standalone", display_override: ["standalone"], orientation: "portrait", scope: "/admin/", start_url: "/admin/",
            background_color: "#0d1117", theme_color: "#0d1117",
            shortcuts: [["Clientes", "clientes"], ["Recargas", "recargas"], ["Pendientes", "pendientes"]].map(([name, vista]) => ({ name, short_name: name, url: `/admin/#${vista}`, icons: [{ src: "/icons/nexo-pos-icon-192.png", sizes: "192x192", type: "image/png" }] })),
            icons: [192, 512].map(t => ({ src: `/icons/nexo-pos-icon-${t}.png`, sizes: `${t}x${t}`, type: "image/png", purpose: "any" }))
        }));
    });
}

module.exports = { instalar, sesionValida, adminAutorizado, asegurarTablas };
