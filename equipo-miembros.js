// Equipo de una tienda (por ahora La Rinconada): cada empleado crea su perfil desde su celular y el dueño o el encargado lo aprueba.
//
// Seguridad: NO se usa el "equipo vinculado" de la caja, que confia en el x-empleado-id que mande el celular. Aqui cada celular
// tiene su propio token ligado a UNA persona, no sirve hasta que lo aprueban, y solo puede llamar las rutas de la lista de abajo
// (todo lo demas se niega). Dar de baja a alguien corta el acceso en el siguiente toque.
const crypto = require("crypto");
const { responderError } = require("./error-utils");
const { enviarPushADuenoDelNegocio } = require("./push-server");

const RUTAS_EMPLEADO = [
    ["GET", /^\/(productos|funciones-beta|negocio-actual|etiquetas-codigos-propios|explorar-nexo\/buscar|explorar-nexo\/fotos)$/],
    ["GET", /^\/(explorar-nexo\/foto|fotos-producto-existe)\/[^/]+$/],
    ["GET", /^\/recargas\/(modo|saldo|productos|historial|control|\d+)$/],
    ["POST", /^\/(agregar-producto|ajustes-inventario|recargas\/recargar|recargas\/pagar|recargas\/autorizar|recargas\/turno)$/],
    ["POST", /^\/productos\/\d+\/generar-codigo$/],
    ["POST", /^\/fotos-producto\/[^/]+\/principal$/],
    ["PATCH", /^\/productos\/\d+\/edicion-rapida$/],
    // Cola de impresion de etiquetas: el celular manda, la computadora del negocio recibe e imprime.
    ["GET", /^\/etiquetas-cola$/],
    ["POST", /^\/etiquetas-cola$/],
    ["POST", /^\/etiquetas-cola\/\d+\/impreso$/],
    ["DELETE", /^\/etiquetas-cola\/\d+$/],
    ["GET", /^\/lugares$/],
    ["POST", /^\/lugares(\/\d+\/productos)?$/],
    ["DELETE", /^\/lugares\/\d+(\/productos\/\d+)?$/],
    ["PATCH", /^\/lugares\/\d+$/]
];
// Perfil "solo recargas" (entro con el QR de recargas, p. ej. la familia del dueño): nada de productos, precios ni inventario.
const RUTAS_SOLO_RECARGAS = [
    ["GET", /^\/(funciones-beta|negocio-actual)$/],
    ["GET", /^\/recargas\/(modo|saldo|productos|historial|control|\d+)$/],
    ["POST", /^\/recargas\/(recargar|pagar|autorizar|turno)$/]
];
const TOPE_DIARIO_INICIAL = 500; // tope por persona de un perfil solo recargas; el dueño lo cambia en Seguridad de recargas
const RUTAS_ENCARGADO = [["GET", /^\/equipo-miembros$/], ["POST", /^\/equipo-miembros\/\d+$/]];

// ---- Horario (hora de Mexico) ----
// Fuera de su horario un empleado solo consulta: nada que guarde o cobre, salvo tiempo extra autorizado. El encargado y el dueño no se bloquean.
const DIAS_SEMANA = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dentroDeHorario(horario, ahora = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Mexico_City", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(ahora).map(x => [x.type, x.value]));
    const dia = DIAS_SEMANA.indexOf(p.weekday), hora = `${p.hour}:${p.minute}`;
    const hoy = horario?.[dia], ayer = horario?.[(dia + 6) % 7];
    // Si la salida no es mayor que la entrada, el turno cruza la medianoche
    if (hoy && (hoy.de < hoy.a ? hora >= hoy.de && hora < hoy.a : hora >= hoy.de)) return true;
    return Boolean(ayer && ayer.de >= ayer.a && hora < ayer.a);
}
const conTiempoExtra = (m, ahora = new Date()) => Boolean(m.extra_hasta && new Date(m.extra_hasta) > ahora);
const fueraDeHorario = (m, ahora = new Date()) => m.rol !== "encargado" && !dentroDeHorario(m.horario, ahora) && !conTiempoExtra(m, ahora);
const MINUTOS_EXTRA = [30, 60, 120, 240];

const sha256 = v => crypto.createHash("sha256").update(String(v)).digest("hex");
const hashPin = (pin, sal = crypto.randomBytes(16).toString("hex")) => `${sal}:${crypto.scryptSync(String(pin), sal, 32).toString("hex")}`;
const pinCorrecto = (pin, guardado) => {
    const [sal] = String(guardado).split(":");
    const a = Buffer.from(hashPin(pin, sal)), b = Buffer.from(String(guardado));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function limitador(maximo, ventanaMs) {
    const marcas = new Map();
    return clave => {
        const ahora = Date.now();
        const lista = (marcas.get(clave) || []).filter(t => ahora - t < ventanaMs);
        if (lista.length >= maximo) { marcas.set(clave, lista); return false; }
        marcas.set(clave, [...lista, ahora]);
        return true;
    };
}

// Tope que cuenta solo los NIP EQUIVOCADOS: quien lo pone bien puede repetir las veces que quiera.
function limitadorDeFallos(maximo, ventanaMs) {
    const marcas = new Map();
    const recientes = clave => (marcas.get(clave) || []).filter(t => Date.now() - t < ventanaMs);
    return { puede: clave => recientes(clave).length < maximo, fallo: clave => marcas.set(clave, [...recientes(clave), Date.now()]) };
}

let tablaLista = false;
async function asegurarTabla(pool) {
    if (tablaLista) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS public.equipo_miembros (
        id SERIAL PRIMARY KEY,
        negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        telefono TEXT NOT NULL DEFAULT '',
        area TEXT NOT NULL DEFAULT '',
        horario JSONB NOT NULL DEFAULT '{}'::jsonb,
        foto TEXT,
        pin_hash TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        estado TEXT NOT NULL DEFAULT 'pendiente',
        rol TEXT NOT NULL DEFAULT 'empleado',
        creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        aprobado_at TIMESTAMPTZ
    )`);
    await pool.query(`ALTER TABLE public.equipo_miembros ADD COLUMN IF NOT EXISTS extra_hasta TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS extra_por TEXT`);
    await pool.query(`ALTER TABLE public.equipo_miembros ADD COLUMN IF NOT EXISTS telefono_verificado_at TIMESTAMPTZ`);
    await pool.query(`ALTER TABLE public.equipo_miembros ADD COLUMN IF NOT EXISTS solo_recargas BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN IF NOT EXISTS tope_diario NUMERIC(10, 2)`);
    tablaLista = true;
}

// Dias 0 (domingo) a 6; solo se guardan los que trabaja, con hora de entrada y de salida.
function horarioLimpio(horario) {
    const hora = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ""));
    const limpio = {};
    for (let dia = 0; dia < 7; dia++) {
        const d = horario?.[dia];
        if (d && hora(d.de) && hora(d.a)) limpio[dia] = { de: d.de, a: d.a };
    }
    return limpio;
}

async function miembroDeToken(pool, token) {
    if (!/^[a-f0-9]{64}$/.test(String(token || ""))) return null;
    await asegurarTabla(pool);
    return (await pool.query(
        `SELECT m.*, n.slug, n.nombre AS negocio_nombre FROM public.equipo_miembros m JOIN public.negocios n ON n.id = m.negocio_id WHERE m.token_hash = $1`,
        [sha256(token)]
    )).rows[0] || null;
}

// Lo llama requerirAccesoNegocio cuando la peticion trae x-equipo-token.
async function autorizar(pool, req, res, next) {
    try {
        const miembro = await miembroDeToken(pool, req.headers["x-equipo-token"]);

        if (!miembro || miembro.estado !== "activo") {
            res.status(401).json({ ok: false, error: "Tu acceso a la tienda ya no está activo." });
            return;
        }

        const permitidas = miembro.solo_recargas ? RUTAS_SOLO_RECARGAS : miembro.rol === "encargado" ? [...RUTAS_EMPLEADO, ...RUTAS_ENCARGADO] : RUTAS_EMPLEADO;
        if (!permitidas.some(([metodo, patron]) => metodo === req.method && patron.test(req.path))) {
            res.status(403).json({ ok: false, error: "Tu cuenta no tiene permiso para esto." });
            return;
        }

        // Solo recargas puede recargar desde su casa: fuera de horario no se bloquea, se le avisa al dueño (recargas-control.js).
        if (req.method !== "GET" && !miembro.solo_recargas && fueraDeHorario(miembro)) {
            res.status(403).json({ ok: false, fueraHorario: true, error: "Estás fuera de tu horario: solo puedes consultar. Pide tiempo extra al encargado." });
            return;
        }

        delete req.headers["x-empleado-id"];
        delete req.headers["x-dispositivo-token"];
        delete req.headers.authorization;
        req.equipoMiembro = { id: miembro.id, nombre: miembro.nombre, rol: miembro.rol, soloRecargas: miembro.solo_recargas };
        req.negocioDispositivo = { negocio_id: miembro.negocio_id, dispositivo_id: null, slug: miembro.slug, nombre: miembro.negocio_nombre };
        next();
    } catch (error) {
        responderError(res, error);
    }
}

function rutas(app, pool, requerirAccesoNegocio) {
    const { resolverIdentidadNexo } = require("./rbac");
    const puedeSolicitar = limitador(10, 10 * 60 * 1000);
    const puedeProbarPin = limitador(8, 5 * 60 * 1000);
    const fallosNipDueno = limitadorDeFallos(8, 5 * 60 * 1000);
    const puedePedirExtra = limitador(5, 60 * 60 * 1000); // PIN de 4 numeros de otra persona: pocos intentos

    app.post("/unirse/solicitud", async (req, res) => {
        try {
            const b = req.body || {};
            const nombre = String(b.nombre || "").trim().slice(0, 80);
            const pin = String(b.pin || "");
            const horario = horarioLimpio(b.horario);
            const foto = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(b.foto || "")) && b.foto.length < 200000 ? b.foto : null;

            if (!nombre) { res.status(400).json({ ok: false, error: "Escribe tu nombre." }); return; }
            if (!/^\d{4}$/.test(pin)) { res.status(400).json({ ok: false, error: "El PIN son 4 números." }); return; }
            const telefono = String(b.telefono || "").replace(/\D/g, "").slice(-10);
            if (telefono.length !== 10) { res.status(400).json({ ok: false, error: "Escribe tu número de celular a 10 dígitos." }); return; }
            if (!puedeSolicitar(req.ip)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }

            const codigo = String(b.invitacion || "");
            const tienda = await require("./equipo-invitacion-server").buscarInvitacion(pool, codigo);
            if (!tienda) { res.status(404).json({ ok: false, error: "Esta invitación ya no sirve. Pide el código nuevo en la tienda." }); return; }
            // "Solo recargas" no es empleado: no lleva horario, area ni foto.
            if (!tienda.solo_recargas && !Object.keys(horario).length) { res.status(400).json({ ok: false, error: "Marca al menos un día con su horario." }); return; }

            await asegurarTabla(pool);
            const pendientes = (await pool.query(`SELECT COUNT(*)::int AS n FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'pendiente'`, [tienda.negocio_id])).rows[0].n;
            if (pendientes >= 30) { res.status(429).json({ ok: false, error: "Hay demasiadas solicitudes pendientes. Avisa en la tienda." }); return; }

            if (!tienda.solo_recargas && await require("./perfiles-mostrador").nipOcupado(pool, tienda.negocio_id, pin)) { res.status(400).json({ ok: false, error: "Elige otro NIP." }); return; }

            const token = crypto.randomBytes(32).toString("hex");
            await pool.query(
                `INSERT INTO public.equipo_miembros (negocio_id, nombre, telefono, area, horario, foto, pin_hash, token_hash, solo_recargas, tope_diario)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                [tienda.negocio_id, nombre, telefono, String(b.area || "").trim().slice(0, 40), JSON.stringify(horario), foto, hashPin(pin), sha256(token), tienda.solo_recargas, tienda.solo_recargas ? TOPE_DIARIO_INICIAL : null]
            );
            if (tienda.solo_recargas) enviarPushADuenoDelNegocio(pool, tienda.negocio_id, { titulo: "Alguien quiere recargar", cuerpo: `${nombre} espera que lo apruebes en Recargas → Seguridad de recargas → Celulares`, url: "/dueno" }).catch(() => {});
            res.json({ ok: true, token });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/unirse/estado", async (req, res) => {
        try {
            const m = await miembroDeToken(pool, req.headers["x-equipo-token"]);
            if (!m) { res.status(404).json({ ok: false, error: "No encontramos tu solicitud." }); return; }
            res.json({ ok: true, soloRecargas: m.solo_recargas, estado: m.estado, nombre: m.nombre, rol: m.rol, negocio: m.negocio_nombre, fueraHorario: m.estado === "activo" && !m.solo_recargas && fueraDeHorario(m), extraHasta: conTiempoExtra(m) ? m.extra_hasta : null });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/unirse/entrar", async (req, res) => {
        try {
            const m = await miembroDeToken(pool, req.headers["x-equipo-token"]);
            if (!m || m.estado !== "activo") { res.status(401).json({ ok: false, error: "Tu acceso a la tienda ya no está activo." }); return; }
            if (!puedeProbarPin(m.id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
            if (!pinCorrecto(req.body?.pin, m.pin_hash)) { res.status(400).json({ ok: false, error: "PIN incorrecto" }); return; }
            res.json({ ok: true, rol: m.rol });
        } catch (error) {
            responderError(res, error);
        }
    });

    // El empleado fuera de horario le pasa su celular al encargado para que ponga SU PIN
    app.post("/unirse/tiempo-extra", async (req, res) => {
        try {
            const m = await miembroDeToken(pool, req.headers["x-equipo-token"]);
            if (!m || m.estado !== "activo") { res.status(401).json({ ok: false, error: "Tu acceso a la tienda ya no está activo." }); return; }
            const minutos = Number(req.body?.minutos);
            if (!MINUTOS_EXTRA.includes(minutos)) { res.status(400).json({ ok: false, error: "Elige cuánto tiempo extra." }); return; }
            if (!puedePedirExtra(m.id)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera un rato." }); return; }
            const encargados = (await pool.query(`SELECT nombre, pin_hash FROM public.equipo_miembros WHERE negocio_id = $1 AND estado = 'activo' AND rol = 'encargado' AND id <> $2`, [m.negocio_id, m.id])).rows;
            if (!encargados.length) { res.status(400).json({ ok: false, error: "Todavía no hay encargado. Pide al dueño que te dé tiempo extra desde Mi equipo." }); return; }
            const quien = encargados.find(e => pinCorrecto(req.body?.pin, e.pin_hash));
            if (!quien) { res.status(400).json({ ok: false, error: "Ese no es el PIN de un encargado." }); return; }
            const r = await pool.query(`UPDATE public.equipo_miembros SET extra_hasta = NOW() + make_interval(mins => $2), extra_por = $3 WHERE id = $1 RETURNING extra_hasta`, [m.id, minutos, quien.nombre]);
            res.json({ ok: true, extraHasta: r.rows[0].extra_hasta, autorizo: quien.nombre });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Quien administra: el dueño (todo) o un encargado (empleados, no otros encargados).
    async function administrador(req, res) {
        if (req.equipoMiembro) return "encargado"; // autorizar() ya solo deja pasar aqui a encargados
        const identidad = await resolverIdentidadNexo(req);
        if (identidad.rol === "owner" || identidad.permisos === null) return "dueno";
        res.status(403).json({ ok: false, error: "Solo el dueño o el encargado pueden ver el equipo." });
        return null;
    }

    const negocioDe = req => req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    app.get("/equipo-miembros", requerirAccesoNegocio, async (req, res) => {
        try {
            const quien = await administrador(req, res);
            if (!quien) return;
            await asegurarTabla(pool);
            const miembros = (await pool.query(
                `SELECT id, nombre, telefono, telefono_verificado_at IS NOT NULL AS verificado, area, horario, foto, estado, rol, CASE WHEN extra_hasta > NOW() THEN extra_hasta END AS extra_hasta FROM public.equipo_miembros
                 WHERE negocio_id = $1 AND estado IN ('pendiente', 'activo') AND NOT solo_recargas ORDER BY (estado = 'pendiente') DESC, nombre`,
                [negocioDe(req)]
            )).rows;
            res.json({ ok: true, quien, yo: req.equipoMiembro?.id || null, miembros });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/equipo-miembros/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            const quien = await administrador(req, res);
            if (!quien) return;
            await asegurarTabla(pool);

            const id = Number(req.params.id) || 0;
            const actual = (await pool.query(`SELECT * FROM public.equipo_miembros WHERE id = $1 AND negocio_id = $2 AND NOT solo_recargas`, [id, negocioDe(req)])).rows[0];
            if (!actual) { res.status(404).json({ ok: false, error: "Esa persona ya no está." }); return; }

            const accion = String(req.body?.accion || "");
            const rol = ["empleado", "encargado"].includes(req.body?.rol) ? req.body.rol : actual.rol;
            // Un encargado no se toca a si mismo ni a otros encargados, ni nombra encargados
            if (quien === "encargado" && (actual.rol === "encargado" || rol === "encargado")) {
                res.status(403).json({ ok: false, error: "Solo el dueño puede nombrar o quitar encargados." });
                return;
            }

            if (accion === "aprobar" || accion === "guardar") {
                const horario = req.body?.horario ? horarioLimpio(req.body.horario) : actual.horario;
                await pool.query(
                    `UPDATE public.equipo_miembros SET rol = $2, horario = $3,
                        estado = CASE WHEN $4::boolean THEN 'activo' ELSE estado END,
                        aprobado_at = CASE WHEN $4::boolean THEN NOW() ELSE aprobado_at END
                     WHERE id = $1`,
                    [id, rol, JSON.stringify(horario), accion === "aprobar"]
                );
            } else if (accion === "extra" && MINUTOS_EXTRA.includes(Number(req.body?.minutos)) && actual.estado === "activo") {
                await pool.query(`UPDATE public.equipo_miembros SET extra_hasta = NOW() + make_interval(mins => $2), extra_por = $3 WHERE id = $1`, [id, Number(req.body.minutos), req.equipoMiembro?.nombre || "Dueño"]);
            } else if (accion === "verificar-telefono") {
                // Solo con el NIP del dueño: la computadora de la tienda esta abierta con su sesion.
                const telefono = String(req.body?.telefono || "").replace(/\D/g, "").slice(-10);
                if (quien !== "dueno") { res.status(403).json({ ok: false, error: "Solo el dueño puede verificar números." }); return; }
                if (telefono.length !== 10) { res.status(400).json({ ok: false, error: "El número lleva 10 dígitos." }); return; }
                if (!fallosNipDueno.puede(negocioDe(req))) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
                if (!(await require("./recargas-control").adminConPin(pool, negocioDe(req), req.body?.nip))) { fallosNipDueno.fallo(negocioDe(req)); res.status(400).json({ ok: false, error: "NIP incorrecto" }); return; }
                await pool.query(`UPDATE public.equipo_miembros SET telefono = $2, telefono_verificado_at = NOW() WHERE id = $1`, [id, telefono]);
            } else if (accion === "rechazar" || accion === "baja") {
                await pool.query(`UPDATE public.equipo_miembros SET estado = $2 WHERE id = $1`, [id, accion === "baja" ? "baja" : "rechazado"]);
            } else {
                res.status(400).json({ ok: false, error: "No sé qué hacer con esa solicitud." });
                return;
            }
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = { autorizar, rutas, horarioLimpio, dentroDeHorario, asegurarTabla, limitadorDeFallos, pinCorrecto };
