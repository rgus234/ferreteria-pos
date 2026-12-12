// "Administrar Nexo" dentro de la app del celular (/dueno): solo lo ve el dueño de Nexo.
// Este endpoint solo dice si ESTE negocio puede ver la seccion; los datos siguen protegidos por la clave de administrador (x-admin-key).
// Negocios permitidos: variable NEXO_ADMIN_NEGOCIOS (ids separados por coma). Si no existe, solo Abarrotes Diaz (29637), el negocio propio de Nexo.
const { negocioIdDeRequest } = require("./plan-enforcement");

module.exports = (app, pool, requerirAccesoNegocio, entorno = process.env) => {
    const permitidos = new Set(String(entorno.NEXO_ADMIN_NEGOCIOS || "29637").split(",").map(x => Number(x.trim())).filter(Number.isInteger));

    app.get("/dueno/admin/acceso", requerirAccesoNegocio, (req, res) => {
        const id = Number(negocioIdDeRequest(req));
        res.json({ ok: true, permitido: permitidos.has(id) });
    });
};
