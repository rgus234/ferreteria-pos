// Service Worker de /dueno -- cachea el cascaron estatico de la
// pagina (HTML/CSS/JS/imagen del saludo) para que abra aunque el
// dueño llegue a un rancho sin señal con el navegador ya cerrado, y
// ademas cachea (red primero, cache de respaldo) las fotos de
// producto que ya se hayan visto mientras habia conexion -- para que
// sigan disponibles para ensenarselas al cliente aunque ya no haya
// señal. Nunca intercepta llamadas a la API de datos (/productos,
// /historial, /creditos, /cuenta/login, /dueno/cotizaciones*) -- esas
// siempre van a la red; los datos y la cola offline viven en
// IndexedDB (dueno-offline.js), no en este cache.

const CACHE_NAME = "nexo-dueno-shell-v263";
const CACHE_FOTOS = "nexo-dueno-fotos-v1";

const ARCHIVOS_CASCARON = [
    "/dueno",
    "/js/precio-hermanos.js?v=sabores-20261213-01",
    "/js/precios-sugeridos.js?v=sugeridos-20261213-01",
    "/js/lista-bimbo.js?v=lista-20261213-01",
    "/js/alta-en-caja.js?v=lista-20261213-01",
    "/js/precio-sabores.js?v=celular-20261213-01",
    "/dueno-precios-sabores.js?v=celular-20261213-01",
    "/css/components/alta-en-caja.css?v=lista-20261213-01",
    "/dueno-equipo.js?v=nip-20261224",
    "/dueno-lugares.js?v=lugares-20261206-01",
    "/dueno-inventario-guiado.js?v=foto-20261230",
    "/dueno-atras.js?v=at-20261228",
    "/js/minimos-inventario.js?v=mm-20261227",
    "/js/equipo-ui.js?v=quien-20261207-01",
    "/js/recargas-quien.js?v=dialogo-20261230",
    "/dueno.css?v=billetes-20261225",
    "/js/nexo-whatsapp.js?v=wa-20261120-01",
    "/dueno.js?v=piezas-20270101",
    "/dueno-atajos.js?v=atajos-20261225",
    "/js/codigos-error.js?v=20261217-01",
    "/js/seleccionar-cero.js?v=abono-20261204-01",
    "/dueno-instalar.js?v=instalar-20261126-03",
    "/dueno-lector.js?v=lector-20261207-01",
    "/dueno-inventario.js?v=dialogo-20261230",
    "/dueno-kardex.js?v=kardex-20261217-01",
    "/dueno-kardex.css?v=kardex-20261217-02",
    "/dueno-ventas-offline.js?v=dialogo-20261230",
    "/dueno-gestion.js?v=dialogo-20261230",
    "/dueno-tareas.js?v=tareas-20261103-02",
    "/dueno-practica.js?v=dialogo-20261230",
    "/img/practica/doritos.webp", "/img/practica/cocacola.webp", "/img/practica/sabritas.webp", "/img/practica/marias.webp", "/img/practica/leche.webp",
    "/img/practica/martillo.webp", "/img/practica/pinzas.webp", "/img/practica/taladro.webp", "/img/practica/flexometro.webp", "/img/practica/cinta.webp",
    "/dueno-practica.css?v=practica-20261104-03",
    "/dueno-captura.js?v=dialogo-20261230",
    "/dueno-captura.css?v=captura-20261030-01",
    "/dueno-tienda.js?v=dialogo-20261230",
    "/dueno-tienda.css?v=tienda-20261126-03",
    "/dueno-exhibidores.js?v=exhibidores-20261108-04",
    "/dueno-exhibidores.css?v=exhibidores-20261108-04",
    "/dueno-escaner.css?v=escanerpc-20261106-02",
    "/js/recargas-paquetes.js?v=paq-20261227",
    "/js/recargas-deposito.js?v=bolsas-20270101",
    "/js/comprobante-digital.js?v=importe-20270101",
    "/dueno-recargas.js?v=importe-20270101",
    "/js/vendor/JsBarcode.all.min.js?v=3.11.5",
    "/css/components/recargas.css?v=recargas-20261211-06",
    "/dueno-recargas.css?v=paq-20261227",
    "/js/grupos-tienda.js?v=grupos-20261208-01",
    "/js/etiqueta-bascula.js?v=bascula-20261208-01",
    "/dueno-mi-negocio.js?v=prov-20261207-01",
    "/dueno-mi-negocio.css?v=prov-20261207-01",
    "/dueno-solo.js?v=etiquetas-20261216-04",
    "/dueno-etiquetas.js?v=etqp-20261227",
    "/js/etiquetas-solo-logo.js?v=etqpc-20261227",
    "/css/components/etiquetas-solo-logo.css?v=sololog-cel-20261224",
    "/dueno-etiquetas.css?v=etqp-20261227",
    "/dueno-huella.js?v=dialogo-20261230",
    "/dueno-solo.css?v=barra-20261230",
    "/dueno-gafi.js?v=gafi-20261106-02",
    "/dueno-gafi.css?v=gafi-20261106-02",
    "/dueno-venta-movil.js?v=fix-20261227",
    "/dueno-envases-alcohol.js?v=dialogo-20261230",
    "/dueno-envases-alcohol.css?v=envasesalc-20261105-01",
    "/dueno-venta-movil.css?v=ventamovil-20261104-13",
    "/dueno-tablet.css?v=tablet-20261107-04",
    "/dueno-usuarios.js?v=usuarios-20261102-01",
    "/dueno-usuarios.css?v=usuarios-20261102-01",
    "/dueno-actividad.js?v=actividad-20261102-01",
    "/dueno-actividad.css?v=actividad-20261102-01",
    "/nexo-dialogo.js?v=20261230",
    "/dueno-alta.js?v=alta-20261107-08",
    "/dueno-producto-nuevo.js?v=dialogo-20261230",
    "/dueno-alta.css?v=alta-20261107-08",
    "/dueno-mapa.js?v=mapa-20261125-fh",
    "/dueno-factura.js?v=factura-20261112-10",
    "/dueno-escaner-pc.js?v=escanerpc-20261106-02",
    "/dueno-barra.js?v=barra-20261106-01",
    "/dueno-caja-aviso.js?v=cajaaviso-20261203-01",
    "/dueno-venta-completa.js?v=ventacompleta-20261106-01",
    "/dueno-ticket-compu.js?v=tkc-20261227",
    "/dueno-ticket.js?v=tkc-20261227",
    "/dueno-vender-inicio.js?v=fix-20261227",
    "/dueno-recibir-marca.js?v=dialogo-20261230",
    "/dueno-recibir-marca.css?v=rmarca-20261216-03",
    "/dueno-pedidos.js?v=qp-20261227",
    "/js/surtido.js?v=tb-20261227",
    "/surtido.css?v=tb-20261227",
    "/dueno-agenda-pagos.js?v=agenda-20261111-01",
    "/dueno-agenda-pagos.css?v=agenda-20261111-01",
    "/dueno-recordatorios.js?v=dialogo-20261230",
    "/dueno-recordatorios.css?v=recordatorios-20261215b",
    "/dueno-precios-lote.js?v=precios-20261206-01",
    "/dueno-precios-lote.css?v=precios-20261113-01",
    "/dueno-pedidos.css?v=pedidos-20261204-01",
    "/dueno-nexo-dile.js?v=nexodile-20261112-05",
    "/dueno-giro.js?v=nivel-20261216-01",
    "/js/piezas-negocio.js?v=piezas-20270101",
    "/dueno-mapa.css?v=mapa-20261125-18",
    "/dueno-oscuro-modulos.css?v=oscuro-20261105-07",
    "/dueno-oscuro-auto.css?v=oscuro-auto-20261126-03",
    "/dueno-estilo.css?v=fix-20261227",
    "/dueno-plano.css?v=plano-20261208-01",
    "/dueno-acceso.css?v=acceso-20261231",
    "/dueno-offline.js?v=may-20261229",
    "/manifest.json?v=shell-unificado-20260816-01",
    "/nexo-pos-icon.jpg",
    "/icons/nexo-pos-icon-192.png",
    "/icons/nexo-pos-icon-512.png",
    "/img/nexo-ia/feliz.jpg",
    "/img/nexo-ia/feliz-hd.webp"
];

// Se borra el cache del cascaron ANTES de rellenarlo -- si solo se
// hiciera cache.open()+addAll(), las entradas viejas (con query
// strings de versiones anteriores) se quedaban ahi para siempre
// dentro del mismo CACHE_NAME, y como el fetch de abajo usa
// ignoreSearch:true para poder servir offline aunque cambie la
// version, terminaba sirviendo -- de forma impredecible -- una copia
// vieja de dueno.js en vez de la mas reciente. Bug real, encontrado
// al verificar la pestaña Más.
self.addEventListener("install", evento => {
    evento.waitUntil(
        caches.delete(CACHE_NAME)
            .then(() => caches.open(CACHE_NAME))
            .then(cache => cache.addAll(ARCHIVOS_CASCARON))
    );
    self.skipWaiting();
});

self.addEventListener("activate", evento => {
    evento.waitUntil(
        caches.keys().then(nombres =>
            Promise.all(
                nombres
                    .filter(nombre => nombre !== CACHE_NAME && nombre !== CACHE_FOTOS)
                    .map(nombre => caches.delete(nombre))
            )
        )
    );
    self.clients.claim();
});

// La pagina se abre AL INSTANTE con la copia guardada (antes esperaba hasta 3 s a internet y salia en blanco al despertar el celular).
// Por detras se baja la version nueva; si cambio, la pagina avisa con una barrita "Hay una version nueva · Actualizar".
// Sin copia guardada (primera vez) se pide a la red como siempre.
function guardarEnCascaron(peticion, respuesta) {
    if (!respuesta.ok) return;
    const copia = respuesta.clone();
    caches.open(CACHE_NAME).then(cache => cache.put(peticion, copia));
}

async function avisarVersionNueva() {
    const ventanas = await self.clients.matchAll({ type: "window" });
    ventanas.forEach(ventana => ventana.postMessage({ tipo: "nexo-version-nueva" }));
}

function paginaMasNueva(evento) {
    const guardada = () => caches.match("/dueno");
    const red = fetch(evento.request).then(async respuesta => {
        if (respuesta.ok) {
            const vieja = await guardada();
            const textoViejo = vieja ? await vieja.clone().text() : null;
            const textoNuevo = await respuesta.clone().text();
            guardarEnCascaron("/dueno", respuesta.clone());
            if (textoViejo !== null && textoViejo !== textoNuevo) await avisarVersionNueva();
        }
        return respuesta;
    });
    evento.waitUntil(red.catch(() => {}));

    return guardada()
        .then(copia => copia || red)
        .catch(async () => (await guardada()) || red);
}

// Los demas archivos: la copia de ESA version; si es una version nueva se baja, y sin internet sirve la que haya.
function archivoDelCascaron(peticion) {
    return caches.match(peticion).then(exacta => exacta || fetch(peticion)
        .then(respuesta => {
            guardarEnCascaron(peticion, respuesta);
            return respuesta;
        })
        .catch(() => caches.match(peticion, { ignoreSearch: true })));
}

self.addEventListener("fetch", evento => {
    const url = new URL(evento.request.url);

    if (evento.request.method !== "GET" || url.origin !== self.location.origin) return;

    const esCascaron =
        ARCHIVOS_CASCARON.some(archivo => url.pathname === archivo.split("?")[0]);

    if (esCascaron) {
        evento.respondWith(url.pathname === "/dueno" ? paginaMasNueva(evento) : archivoDelCascaron(evento.request));
        return;
    }

    // Foto del Banco: la direccion trae un permiso que cambia cada vez, asi que se guarda sin el. "v" cambia si cambia la foto.
    if (url.pathname.startsWith("/banco-imagenes/") && url.pathname.endsWith("/principal")) {
        const llave = new URL(url.href);
        llave.searchParams.delete("token");
        evento.respondWith(
            caches.open(CACHE_FOTOS).then(cache => cache.match(llave.href).then(guardada => guardada || fetch(evento.request).then(respuesta => {
                // las <img> llegan como "no-cors" del mismo origen: respuesta normal, se puede guardar
                if (respuesta.ok) cache.put(llave.href, respuesta.clone());
                return respuesta;
            })))
        );
        return;
    }

    const esFotoProducto =
        url.pathname.startsWith("/fotos-producto/") ||
        url.pathname.startsWith("/fotos-producto-galeria/");

    if (esFotoProducto) {
        evento.respondWith(
            fetch(evento.request)
                .then(respuestaRed => {
                    if (respuestaRed.ok) {
                        caches.open(CACHE_FOTOS).then(cache => cache.put(evento.request, respuestaRed.clone()));
                    }
                    return respuestaRed;
                })
                .catch(() => caches.match(evento.request))
        );
    }
});

// Notificaciones push (venta registrada, cargo/pago de credito, pedido
// nuevo de Market) -- antes esto solo lo recibia pos-push-sw.js (POS de
// escritorio), asi que un dueño que solo usaba /dueno y nunca habia
// entrado a la pantalla "Pedidos" del POS no tenia ningun Service
// Worker capaz de mostrarle la notificacion. Mismo patron que
// pos-push-sw.js/market-sw.js, sin tocar esos archivos.
self.addEventListener("push", evento => {
    let datos = { titulo: "Nexo", cuerpo: "Tienes una notificacion nueva.", url: "/dueno" };
    try { datos = Object.assign(datos, evento.data.json()); } catch (error) { /* payload no-JSON, usa el default */ }

    evento.waitUntil(
        self.registration.showNotification(datos.titulo, {
            body: datos.cuerpo,
            icon: "/icons/nexo-pos-icon-192.png",
            badge: "/icons/nexo-pos-icon-192.png",
            data: { url: datos.url, pantalla: datos.pantalla, historialId: datos.historialId }
        })
    );
});

// El backend manda "pantalla" (de que trata el aviso -- una venta, un
// pedido) en vez de una URL fija: aqui, del lado de /dueno, es donde
// se sabe que pestaña de la SPA le corresponde a cada una. Antes el
// payload traia url:"/" (pensado para el POS de escritorio) y un
// dueño que solo usa /dueno terminaba mandado a la raiz del sitio en
// vez de quedarse en su app -- bug real, encontrado al pedir que tocar
// el aviso llevara a la info real.
const PANTALLA_A_TAB_DUENO = { ventas: "inicio", credito: "creditos", pedidos: "pedidos", recepcion: "inicio" };

function urlNotificacionDueno(datos) {
    if (datos.pantalla === "ventas" && datos.historialId) {
        return `/dueno?ir=venta&ventaId=${datos.historialId}`;
    }

    if (datos.pantalla === "agenda-pagos") return "/dueno?ir=agenda-pagos";
    if (datos.pantalla === "recordatorios") return "/dueno?ir=recordatorios";

    const tab = PANTALLA_A_TAB_DUENO[datos.pantalla];
    return tab ? `/dueno?ir=${tab}` : (datos.url || "/dueno");
}

self.addEventListener("notificationclick", evento => {
    evento.notification.close();
    const url = urlNotificacionDueno(evento.notification.data || {});

    evento.waitUntil(
        self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clientes => {
            if (clientes.length > 0) {
                return clientes[0].navigate(url).then(cliente => (cliente || clientes[0]).focus());
            }
            return self.clients.openWindow(url);
        })
    );
});
