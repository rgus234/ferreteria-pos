// "Invitar a mi equipo" (por ahora solo negocios con solo_mostrador): un QR en la computadora que el empleado escanea con la
// camara de su celular. Abre una pagina que le enseña a instalar Nexo y deja el celular unido a la tienda.
//
//   Computadora (dueño)  POST /equipo-invitacion        -> QR de la tienda (el mismo siempre; { nuevo: true } lo cambia)
//   Celular (sin sesion) GET  /unirse?i=CODIGO          -> instrucciones para agregar Nexo a la pantalla de inicio
//                        GET  /unirse/manifest.json     -> hace que el icono abra ya con la invitacion (en iPhone, lo
//                                                          guardado en Safari NO pasa a la app instalada)
//                        GET  /unirse/info?i=CODIGO     -> nombre de la tienda
//
// Seguridad: la invitacion NO da acceso a nada (ni productos, ni precios, ni sesion). Solo identifica a la tienda; el acceso
// llegara con el perfil que apruebe el dueño o el encargado. Por eso puede ser fija y guardarse tal cual.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const { responderError } = require("./error-utils");
const { resolverIdentidadNexo } = require("./rbac");

const esCodigo = c => /^[a-f0-9]{24}$/.test(String(c || ""));
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let tablaLista = false;
async function asegurarTabla(pool) {
    if (tablaLista) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS public.equipo_invitaciones (
        negocio_id INTEGER PRIMARY KEY REFERENCES public.negocios(id) ON DELETE CASCADE,
        codigo TEXT NOT NULL UNIQUE,
        creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    tablaLista = true;
}

module.exports = (app, pool, requerirAccesoNegocio) => {
    async function tiendaDe(codigo) {
        if (!esCodigo(codigo)) return null;
        await asegurarTabla(pool);
        return (await pool.query(
            `SELECT n.id, n.nombre FROM public.equipo_invitaciones i JOIN public.negocios n ON n.id = i.negocio_id WHERE i.codigo = $1`,
            [codigo]
        )).rows[0] || null;
    }

    app.post("/equipo-invitacion", requerirAccesoNegocio, async (req, res) => {
        try {
            const identidad = await resolverIdentidadNexo(req);
            if (!(identidad.rol === "owner" || identidad.permisos === null)) { res.status(403).json({ ok: false, error: "Solo el dueño puede invitar al equipo." }); return; }

            const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
            const negocio = (await pool.query(`SELECT funciones_beta FROM public.negocios WHERE id = $1`, [negocioId])).rows[0];
            if (!negocio?.funciones_beta?.solo_mostrador) { res.status(404).json({ ok: false, error: "Esta función todavía no está disponible para tu negocio." }); return; }

            await asegurarTabla(pool);
            const codigo = (await pool.query(
                `INSERT INTO public.equipo_invitaciones (negocio_id, codigo) VALUES ($1, $2)
                 ON CONFLICT (negocio_id) DO UPDATE SET codigo = CASE WHEN $3::boolean THEN EXCLUDED.codigo ELSE equipo_invitaciones.codigo END
                 RETURNING codigo`,
                [negocioId, crypto.randomBytes(12).toString("hex"), req.body?.nuevo === true]
            )).rows[0].codigo;

            const protocolo = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
            const url = `${protocolo}://${req.get("host")}/unirse?i=${codigo}`;
            const qrSvg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0b1b3a", light: "#ffffff" } });

            res.json({ ok: true, url, qrSvg });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/unirse/info", async (req, res) => {
        try {
            const tienda = await tiendaDe(req.query.i);
            if (!tienda) { res.status(404).json({ ok: false, error: "Esta invitación ya no sirve. Pide el código nuevo en la tienda." }); return; }
            res.json({ ok: true, negocio: tienda.nombre });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/unirse/manifest.json", (req, res) => {
        const codigo = esCodigo(req.query.i) ? req.query.i : "";
        res.type("application/manifest+json").set("Cache-Control", "no-store").send(JSON.stringify({
            id: "/dueno",
            name: "Nexo", short_name: "Nexo", lang: "es-MX", display: "standalone", scope: "/",
            start_url: codigo ? `/dueno?equipo=${codigo}` : "/dueno",
            background_color: "#071530", theme_color: "#071530",
            icons: [192, 512].map(t => ({ src: `/icons/nexo-pos-icon-${t}.png`, sizes: `${t}x${t}`, type: "image/png", purpose: "any" }))
        }));
    });

    app.get("/unirse", async (req, res) => {
        try {
            const tienda = await tiendaDe(req.query.i);
            const plantilla = fs.readFileSync(path.join(__dirname, "public", "unirse.html"), "utf8");

            res.set("Cache-Control", "no-store").status(tienda ? 200 : 404).type("html").send(plantilla
                .replaceAll("__CODIGO__", tienda ? req.query.i : "")
                .replaceAll("__ESTADO__", tienda ? "valida" : "vencida")
                .replaceAll("__NEGOCIO__", () => esc(tienda ? tienda.nombre : "")));
        } catch (error) {
            responderError(res, error);
        }
    });
};
