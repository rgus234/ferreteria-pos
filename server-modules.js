function cargarModuloPOS(nombre, instalar) {
    try {
        instalar();
        console.log(`Modulo POS cargado: ${nombre}`);
    } catch (error) {
        console.log(`Error cargando modulo POS ${nombre}:`, error);
    }
}

function cargarModulosPOS({ app, pool, normalizarCodigo, requerirAccesoNegocio, requerirSesionCuenta, firmarTokenImagen }) {
    cargarModuloPOS("fase4 compras/ajustes", () => {
        require("./fase4-server")(app, pool, normalizarCodigo, requerirAccesoNegocio);
    });

    cargarModuloPOS("fase5 finanzas", () => {
        require("./fase5-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("errores del sistema (seguimiento y alertas)", () => {
        require("./errores-sistema-server").registrarRutasErroresSistema(app);
    });

    cargarModuloPOS("fase6 caja", () => {
        require("./fase6-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("fase7 caja por metodo", () => {
        require("./fase7-caja-server")(app, pool);
    });

    cargarModuloPOS("stripe suscripciones", () => {
        require("./stripe-server")(app, pool, requerirSesionCuenta, requerirAccesoNegocio);
    });

    cargarModuloPOS("stripe connect marketplace", () => {
        require("./stripe-connect-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("ia nexo", () => {
        require("./ia-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen);
    });

    cargarModuloPOS("cotizaciones app del dueno", () => {
        require("./cotizaciones-server")(app, pool, requerirSesionCuenta);
    });

    cargarModuloPOS("catalogo de proveedor", () => {
        const { firmarTokenImagenCatalogoPdf } = require("./catalog-pdf-server");
        require("./catalog-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen, firmarTokenImagenCatalogoPdf);
    });

    cargarModuloPOS("catalogo de proveedor -- importacion PDF", () => {
        require("./catalog-pdf-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("catalogo de fabricante (TRUPER)", () => {
        require("./catalogo-fabricante-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("respaldos automaticos", () => {
        require("./backup-server")(app, pool);
    });

    cargarModuloPOS("banco de imagenes global", () => {
        require("./banco-imagenes-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("encargos de clientes", () => {
        require("./encargos-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("listas de productos reutilizables", () => {
        require("./listas-producto-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("prueba de 30 dias de pilotos", () => {
        require("./prueba-piloto-server")(app, pool, requerirSesionCuenta, requerirAccesoNegocio);
    });

    cargarModuloPOS("lotes de caducidad y merma (abarrotes)", () => {
        require("./lotes-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("pedido sugerido por proveedor (abarrotes)", () => {
        require("./pedido-sugerido-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("inicio y ganancia de abarrotes", () => {
        require("./inicio-abarrotes-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("venta de alcohol por horario (abarrotes)", () => {
        require("./alcohol-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("envases retornables (abarrotes)", () => {
        require("./envases-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("armar productos (granel a bolsitas)", () => {
        require("./armado-server")(app, pool, requerirAccesoNegocio);
        require("./gafi-captura-server")(app, pool, requerirAccesoNegocio);
        require("./extras-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("proveedor mas barato (costos por proveedor)", () => {
        require("./precios-proveedor-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("promociones por producto (lleva N paga M)", () => {
        require("./promociones-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("precio por cantidad (mayoreo automatico)", () => {
        require("./precios-cantidad-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("monedero electronico de clientes", () => {
        require("./monedero")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("recargas de tiempo aire (Taecel)", () => {
        require("./recargas-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("traspasos de saldo de Taecel (admin)", () => {
        require("./recargas-traspasos")(app, pool);
    });

    cargarModuloPOS("cuenta del administrador de Nexo (correo y contrasena)", () => {
        require("./admin-cuenta").instalar(app, pool);
    });

    cargarModuloPOS("kardex por producto (historia de entradas y salidas)", () => {
        require("./kardex-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("venta rapida con favoritos (abarrotes)", () => {
        require("./favoritos-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("capturar codigos (privado, temporal)", () => {
        require("./captura-codigos-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("solicitud de equipo (pagina oficial)", () => {
        require("./solicitud-equipo-server")(app, pool);
    });

    cargarModuloPOS("invitaciones a negocios piloto", () => {
        require("./invitaciones-server")(app, pool);
        require("./compra-licencia-server")(app, pool);
    });

    cargarModuloPOS("fotos sugeridas (revisar y confirmar fotos del banco)", () => {
        require("./fotos-sugeridas-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("exhibidores (displays con tarjetas visuales)", () => {
        require("./exhibidores-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("encargos de abarrotes -- avisos y conexion con pedidos y recepcion", () => {
        require("./encargos-abarrotes")(app, pool);
    });

    cargarModuloPOS("exhibidores -- aviso diario de lo que hay que surtir", () => {
        require("./exhibidores-avisos")(app, pool);
    });

    cargarModuloPOS("unir proveedores repetidos", () => {
        require("./proveedores-unir-server")(app, pool, requerirAccesoNegocio);
        require("./proveedores-panel-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("vender en Market (publicar la tienda y aprobacion)", () => {
        require("./market-publicacion-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("minimos con tus ventas", () => {
        require("./minimos-ventas-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("proveedor por marca (abarrotes)", () => {
        require("./proveedores-marca-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("asignar proveedor a varios productos", () => {
        require("./productos-proveedor-masivo-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("actualizar precios por lote y su historial", () => {
        require("./precios-lote-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("etiquetas de bascula (codigo de producto con peso o importe)", () => {
        require("./bascula-etiquetas-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("recordatorios del negocio (nube + aviso al celular)", () => {
        require("./recordatorios-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("agenda de pagos -- aviso diario de pagos por vencer", () => {
        require("./agenda-pagos-avisos")(app, pool);
    });

    cargarModuloPOS("catalogos en la tienda", () => {
        require("./catalogos-tienda-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen);
    });

    cargarModuloPOS("exhibidores -- importar el surtido de Truper desde su ficha", () => {
        require("./exhibidores-truper-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("Explorar Nexo (busqueda por intencion)", () => {
        require("./explorar-nexo-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("Recepcion Inteligente (Fase 1, sin Gmail)", () => {
        require("./recepcion-inteligente-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("Recepcion Inteligente -- Gmail (Fase 2)", () => {
        require("./recepcion-inteligente-gmail")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("Recepcion Inteligente -- Gmail, revision automatica (Fase 3)", () => {
        require("./recepcion-inteligente-gmail-cron")(app, pool);
    });

    cargarModuloPOS("Pantalla del cliente", () => {
        require("./pantalla-cliente-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("editor de codigos de barras / etiquetas", () => {
        require("./barcode-labels-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("escaner remoto (celular -> computadora)", () => {
        require("./escaner-remoto-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("sugerencia de configuracion al dar de alta", () => {
        require("./sugerencia-alta-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("mapa de la tienda: estantes y bodega", () => {
        require("./ubicaciones-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen);
        require("./existencias-lugar-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen);
        require("./conteos-server")(app, pool, requerirAccesoNegocio);
        require("./inventario-guiado-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("enlazar el celular con QR", () => {
        require("./enlace-celular-server")(app, pool, requerirAccesoNegocio);
        require("./equipo-invitacion-server")(app, pool, requerirAccesoNegocio);
        require("./equipo-miembros").rutas(app, pool, requerirAccesoNegocio);
        require("./lugares-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("funciones nuevas (beta) por negocio", () => {
        require("./funciones-beta-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("directorio de marcas de abarrotes", () => {
        require("./marcas-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("actividad del equipo (quien hizo que)", () => {
        require("./actividad-equipo-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("tareas y avisos del equipo", () => {
        require("./tareas-equipo-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("etiquetas en PDF", () => {
        require("./etiquetas-pdf-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("catalogo de productos en PDF", () => {
        require("./catalogo-productos-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("sitio web del negocio", () => {
        require("./public-site-server").registrarRutas(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("personas (identidad Nexo unificada)", () => {
        require("./personas-server").registrarRutas(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("pedidos de Nexo Market (maquina de estados)", () => {
        require("./market-pedidos-server")(app, pool, requerirAccesoNegocio, firmarTokenImagen);
    });

    cargarModuloPOS("notificaciones push (VAPID)", () => {
        require("./push-server").registrarRutas(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("recordatorios automaticos de credito vencido", () => {
        require("./credito-recordatorios-server")(app, pool);
    });

    cargarModuloPOS("aviso de cajas que se quedaron abiertas", () => {
        require("./caja-olvidada")(app, pool);
    });

    cargarModuloPOS("recordatorio de prueba gratuita por terminar", () => {
        require("./prueba-recordatorios-server")(app, pool);
    });

    cargarModuloPOS("pantalla para la tele", () => {
        require("./pantalla-tele-server")(app, pool, requerirAccesoNegocio);
    });

    // Antes que facturacion: "/facturacion/timbres" no debe caer en "/facturacion/:id".
    cargarModuloPOS("timbres prepagados de facturacion", () => {
        require("./timbres-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("facturacion electronica (CFDI)", () => {
        require("./facturacion-server")(app, pool, requerirAccesoNegocio);
    });

    cargarModuloPOS("autofactura publica (el cliente factura su ticket)", () => {
        require("./autofactura-server")(app, pool);
    });
}

module.exports = {
    cargarModulosPOS,
};
