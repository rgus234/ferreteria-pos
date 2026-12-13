// Codigos de pintura (1010-.250, 912S-4): llevan guion y punto, y sin ellos "1010-4" quedaria igual que la
// herramienta 10104. Por eso se guardan y se comparan completos, y su foto tiene llave propia (PL1010X4).
const PINTURA = /^(\d{3,4}S?)-(\.250|\.500|1|4|19)$/i;

// Llave con la que se guardan las fotos: el codigo sin signos.
function normalizarCodigoFoto(codigo) {
    const texto = String(codigo || "").trim();
    const pintura = texto.match(PINTURA);
    const llave = pintura ? `PL${pintura[1]}X${pintura[2]}` : texto;
    return llave.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// La misma llave, calculada en SQL sobre una columna.
const sqlLlaveFoto = columna => `regexp_replace(upper(regexp_replace(COALESCE(${columna}, ''), '^(\\d{3,4}[Ss]?)-(\\.250|\\.500|1|4|19)$', 'PL\\1X\\2')), '[^A-Z0-9]', '', 'g')`;

// Con que se compara un codigo en SQL: el de pintura tal cual; los demas sin signos. En minusculas.
const sqlCodigoComparable = (columna, codigo) => PINTURA.test(codigo)
    ? `LOWER(COALESCE(${columna}, ''))`
    : `LOWER(regexp_replace(COALESCE(${columna}, ''), '[^a-zA-Z0-9]', '', 'g'))`;

module.exports = { normalizarCodigoFoto, sqlLlaveFoto, sqlCodigoComparable, PINTURA };
