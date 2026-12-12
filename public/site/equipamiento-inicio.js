/* Equipamiento en la pagina principal: 2 kits llamativos que llevan a la pagina de equipamiento. Los datos salen de /site/equipamiento.json. */
(function () {
    var caja = document.getElementById("equipoInicioKits");
    if (!caja) return;

    function esc(valor) {
        return String(valor == null ? "" : valor).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
    }

    function dinero(n) { return "$" + Number(n).toLocaleString("es-MX", { maximumFractionDigits: 0 }); }

    function foto(p) {
        if (p && p.foto) return '<img src="' + esc(p.foto) + '" alt="" loading="lazy" width="64" height="64">';
        return '<span class="equipo-inicio-sinfoto" aria-hidden="true"><svg class="ic"><use href="/site/iconos.svg#i-' + (p && p.categoria === "cajones" ? "cajon" : "caja") + '"/></svg></span>';
    }

    fetch("/site/equipamiento.json", { cache: "no-cache" })
        .then(function (r) { if (!r.ok) throw new Error("sin catalogo"); return r.json(); })
        .then(function (d) {
            var kits = (d.kits || []).filter(function (k) { return k.inicio; }).sort(function (a, b) { return Number(Boolean(b.destacado)) - Number(Boolean(a.destacado)); }).slice(0, 2);

            caja.innerHTML = kits.map(function (k) {
                var fotos = k.items.map(function (c) { return foto(d.productos.filter(function (p) { return p.codigo === c; })[0]); }).join("") +
                    (k.programa ? '<span class="equipo-inicio-sinfoto" aria-hidden="true"><svg class="ic"><use href="/site/iconos.svg#i-compu"/></svg></span>' : "");

                return '<a class="equipo-inicio-kit' + (k.destacado ? " equipo-inicio-destacado" : "") + '" href="/site/equipamiento.html#' + esc(k.id) + '">' +
                    (k.destacado ? '<span class="equipo-inicio-cinta">Más pedido</span>' : "") +
                    "<h3>" + esc(k.nombre) + "</h3><p>" + esc(k.descripcion) + "</p>" +
                    '<span class="equipo-inicio-fotos">' + fotos + "</span>" +
                    '<span class="equipo-inicio-precio"><strong>' + dinero(k.precio) + "</strong><small>Precio normal <s>" + dinero(k.normal) + "</s> · ahorras " + dinero(k.normal - k.precio) + "</small></span>" +
                    '<span class="nv-btn' + (k.destacado ? " nv-claro" : "") + '">Ver detalles</span></a>';
            }).join("");
        })
        .catch(function () { caja.innerHTML = ""; });
})();
