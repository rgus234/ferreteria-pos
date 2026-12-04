// Enlaces firmados de las fotos DE PRODUCTO. Antes vencian a los 15 minutos y el secreto cambiaba en cada
// arranque: la caja carga sus productos una vez y se queda abierta horas, asi que las fotos que aun no habia
// descargado dejaban de verse (igual en Nexo Market con la pagina abierta, o despues de cada publicacion).
//
// Ahora duran de 7 a 14 dias y el enlace es el mismo durante la semana, para que el navegador lo guarde.
// Solo sirven para ver la foto de ese producto. Las fotos de empleados NO usan esto: siguen con el enlace
// corto de server.js, y la firma lleva "producto:" para que un enlace nunca valga para el otro.
const crypto = require("crypto");

const VENTANA_MS = 7 * 24 * 60 * 60 * 1000;

function crearTokenFotosProducto(base) {
    // El secreto sale de un valor fijo del servidor para sobrevivir reinicios y publicaciones.
    const secreto = base
        ? crypto.createHmac("sha256", String(base)).update("nexo-fotos-producto-v1").digest()
        : crypto.randomBytes(32);
    const firmaDe = (negocioId, codigo, expiraEn) =>
        crypto.createHmac("sha256", secreto).update(`producto:${negocioId}:${codigo}:${expiraEn}`).digest("hex");

    function firmar(negocioId, codigo, ahora = Date.now()) {
        const expiraEn = (Math.floor(ahora / VENTANA_MS) + 2) * VENTANA_MS;
        return `${expiraEn}.${firmaDe(negocioId, codigo, expiraEn)}`;
    }

    function verificar(token, negocioId, codigo, ahora = Date.now()) {
        if (typeof token !== "string") return false;
        const [expiraEnTexto, firma] = token.split(".");
        const expiraEn = Number(expiraEnTexto);
        if (!Number.isFinite(expiraEn) || ahora > expiraEn || !firma) return false;
        const recibida = Buffer.from(firma);
        const esperada = Buffer.from(firmaDe(negocioId, codigo, expiraEn));
        return recibida.length === esperada.length && crypto.timingSafeEqual(recibida, esperada);
    }

    return { firmar, verificar };
}

module.exports = { crearTokenFotosProducto, VENTANA_MS };
