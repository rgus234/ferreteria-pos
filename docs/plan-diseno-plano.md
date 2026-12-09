# Plan: diseño "plano" en todo Nexo

Referencia: la pantalla "¿Cómo te llegó la mercancía?" de Recibir mercancía (`.rf-*` en `public/css/components/recibir-marca.css`).

## Qué tiene ese diseño (lo que se copia)
- Fondo gris claro liso (#f4f4f4), sin degradados ni sombras.
- Tarjetas blancas con borde fino gris (#d6d6d6), esquinas de 14 px, sin sombra; al pasar el mouse el borde se vuelve azul (#1d5fae).
- Iconos de línea en azul, sin emojis; títulos en peso 600 (no negrita pesada); texto suave gris (#6b6b6b) para explicaciones.
- Un solo botón oscuro para la acción principal; enlaces azules sin subrayado para lo secundario.
- Una sola columna, mucho aire, una pregunta por pantalla.
- Modo oscuro con los mismos valores invertidos.

## Situación hoy (por qué es trabajo grande)
- 97 archivos CSS (~28,000 líneas), 114 archivos JS que pintan HTML con estilos propios, 4 pantallas HTML (index, dueno, facturar, unirse).
- Capas encimadas: design-system.css, layers/theme-runtime.css, pos-restoration.css, legacy-layout.css, diseno-nuevo.css, modo-oscuro-escritorio.css. Muchas reglas con `!important` (pos-product-form 490, sale-documents 369, pos-payment-modal 176...).
- Por eso un "parche" encima no aguanta: hay que ordenar la raíz.

## Fase 0: base única (sin cambiar pantallas)
1. Variables de diseño en `design-system.css`: `--nx-fondo`, `--nx-tarjeta`, `--nx-linea`, `--nx-texto`, `--nx-suave`, `--nx-acento`, `--nx-radio`, claro y oscuro.
2. Clases base reutilizables: `.nx-pagina`, `.nx-tarjeta`, `.nx-opciones`, `.nx-opcion`, `.nx-titulo`, `.nx-sub`, `.nx-boton`, `.nx-boton-oscuro`, `.nx-enlace`, `.nx-campo`, `.nx-tabla`, `.nx-etiqueta`.
3. `recibir-marca.css` pasa a usar esas variables (es la referencia viva).
4. Reglas globales de raíz: `button`, `input/select/textarea`, `table`, `.modal`, encabezados. Se quitan las capas que se contradicen.

## Fase 1: el caparazón (lo que se ve siempre)
Barra lateral, barra superior, fondo, modales genéricos, avisos/toasts, tablas generales, formularios generales. Con esto ~70% del programa ya cambia de cara.

## Fase 2: pantallas por módulo (de más a menos usadas)
1. Vender / Cobrar (carrito, métodos de pago, ticket)
2. Inventario (lista, Agregar producto, ajustes, Por revisar, caducidad)
3. Compras (Pedidos, Recibir, Recepción Inteligente, Historial, Proveedores, Catálogo)
4. Clientes y crédito (cuentas, abonos, encargos)
5. Caja (turnos, corte, gastos)
6. Ventas y Reportes
7. Inicio (ferretería y abarrotes)
8. Configuración, Mi equipo, Cuenta, Facturación
9. Nexo IA, tours, asistente de inicio
10. Panel del Dueño (celular, `dueno.html`), Market (cliente y vendedor), páginas públicas (`facturar`, `unirse`, sitio por negocio)

## Fase 3: limpieza
Borrar CSS muerto, quitar `!important` ya innecesarios, una sola capa de modo oscuro, desaparece el interruptor "Diseño nuevo".

## Cómo se hace sin romper Olímpico (producción)
- Un módulo por envío; cada uno se prueba en la copia con capturas claro/oscuro antes de subir.
- Nada de funcionalidad cambia: solo estructura visual. Pruebas automáticas corren en cada envío.
- Fase 0 y 1 primero y se revisan juntas contigo antes de seguir con los módulos.

## Decisiones que necesito de ti (con mi recomendación)
1. Modo oscuro: mantenerlo, con los mismos valores del diseño. (Recomendado: sí.)
2. Panel del Dueño y Market: ¿mismo diseño plano o conservan el suyo? (Recomendado: mismo diseño plano en el Panel; Market conserva su estilo de tienda, solo se alinea.)
3. Color de acento: el azul #1d5fae de la referencia para todo. (Recomendado: sí.)
