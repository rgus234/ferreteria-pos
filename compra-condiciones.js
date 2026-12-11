// Precios del pago único: un solo lugar para el cobro, los correos y las pruebas.
module.exports = {
    PLANES_UNICOS: {
        una: { precio: 3499, equipos: 1, concepto: "Nexo POS - Pago único, 1 computadora", pagina: "plan-una-computadora.html" },
        varias: { precio: 5499, equipos: 3, concepto: "Nexo POS - Pago único, hasta 3 computadoras", pagina: "plan-varias-computadoras.html" }
    },
    DIAS_SIN_COBRO_RENTA: 30,
    PRECIO_RENOVACION: 600,
    DIAS_AVISO_RENOVACION: 30
};
