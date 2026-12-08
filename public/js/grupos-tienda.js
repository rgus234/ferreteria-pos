// Grupos de una tienda de abarrotes y cremeria (Nexo Mostrador). Nexo acomoda cada producto solo, por su marca y su nombre;
// si se equivoca, en la ficha se escoge otro grupo y eso queda guardado en productos.categoria, que manda sobre las reglas.
(function (raiz) {
    "use strict";

    // [clave, nombre en pantalla, valor que se guarda en productos.categoria]
    const GRUPOS = [
        ["abarrotes", "Abarrotes", "Abarrotes secos"],
        ["bebidas", "Bebidas", "Bebidas"],
        ["botanas", "Botanas y dulces", "Botanas y dulces"],
        ["pan", "Pan y galletas", "Panaderia"],
        ["cremeria", "Cremería", "Lacteos"],
        ["helados", "Helados y congelados", "Congelados y refrigerados"]
    ];

    const plano = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

    const POR_CATEGORIA = new Map(GRUPOS.map(([clave, , categoria]) => [plano(categoria), clave]));

    const POR_MARCA = new Map();
    [
        ["bebidas", "coca-cola|pepsi|bonafont|peñafiel|gatorade|monster|dr pepper|electrolit|squirt|jarritos|7up|be light|ciel|powerade|jumex|boing|topo chico"],
        ["botanas", "sabritas|barcel|ricolino|de la rosa|totis"],
        ["pan", "bimbo|marinela|tia rosa|gamesa|wonder"],
        ["helados", "holanda"],
        ["cremeria", "lala|danone|alpura|fud|san rafael|yoplait"],
        ["abarrotes", "la costeña|verde valle|cons-mate|clemente jacques|knorr|herdez|maseca|zulka|la fina|mccormick"]
    ].forEach(([grupo, marcas]) => marcas.split("|").forEach(m => POR_MARCA.set(plano(m), grupo)));

    // Cosas de despensa o de beber que llevan marca de otra cosa
    const ANTES_DE_LA_MARCA = [["abarrotes", /\b(empanizador|pan molido)\b/], ["bebidas", /^leche nito\b/]];

    const POR_NOMBRE = [
        ["helados", /\b(helado|paleta|nieve|hielo|magnum)\b/],
        ["abarrotes", /\b(caldo|consome|sopa|atun|mayonesa|mostaza|catsup|salsa|aceite|arroz|frijol|azucar|sal|harina|chiles?|rajas|elote|pasta|cafe)\b/],
        ["bebidas", /\b(refresco|agua|jugo|nectar|bebida|suero|fanta|sprite|sidral|coca|cerveza)\b/],
        ["botanas", /\b(papas|cacahuates?|chicharron|botana|dulce|chocolate|chicle|paletita|mazapan|tostanachos|takis|doritos|cheetos)\b/],
        ["pan", /\b(pan|roles?|donas?|conchas?|mantecadas?|galletas?|panque|bolillos?|tortillas?|tostadas?)\b/],
        ["cremeria", /\b(queso|crema|leche|yogur|yogurt|jamon|salchicha|chorizo|mantequilla|margarina|requeson|asadero|jocoque|huevo|tocino)\b/]
    ];

    function adivinar(producto) {
        const nombre = plano(producto && producto.nombre);
        const antes = ANTES_DE_LA_MARCA.find(([, r]) => r.test(nombre));
        if (antes) return antes[0];
        const marca = POR_MARCA.get(plano(producto && producto.marca));
        if (marca) return marca;
        const palabra = POR_NOMBRE.find(([, r]) => r.test(nombre));
        return palabra ? palabra[0] : "abarrotes"; // lo demas es despensa
    }

    // Lo que ya se escogio (o venia del catalogo) manda; si no, se adivina.
    const grupoDe = producto => POR_CATEGORIA.get(plano(producto && producto.categoria)) || adivinar(producto);

    const api = {
        GRUPOS,
        grupoDe,
        adivinar,
        nombreDe: clave => (GRUPOS.find(g => g[0] === clave) || [])[1] || "",
        categoriaDe: clave => (GRUPOS.find(g => g[0] === clave) || [])[2] || "",
        claveDeCategoria: categoria => POR_CATEGORIA.get(plano(categoria)) || ""
    };
    raiz.gruposTienda = api;
    if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
