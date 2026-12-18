---
titulo: Métodos de pago: efectivo, tarjeta, transferencia, crédito y mixto
resumen: Cómo cobrar con cada método, cómo se calcula el cambio y qué hacer con el pago mixto.
funcion: pos-metodos-pago
donde: Punto de venta > Cobrar (F8)
orden: 60
---
![Ventana de cobro con los métodos de pago, lo recibido y el cambio](/site/ayuda/img/pos-cobrar.webp)

## Cómo elegir el método
Al tocar **Cobrar** se abre la ventana **Método de pago**. Elige con el mouse o con las **flechas del teclado**. Los métodos son: **Efectivo**, **Tarjeta**, **Transferencia**, **Crédito** y **Mixto**.

## Efectivo
1. Escribe con cuánto paga el cliente.
2. Nexo muestra el **Cambio**.
3. Toca **Confirmar cobro**.

Si lo recibido es menos que el total, Nexo avisa **"Dinero insuficiente: faltan $X para completar la venta"** y no cobra.

## Tarjeta
Pago completo con tarjeta. Si tu negocio tiene una terminal conectada a Nexo, el total se manda a la terminal y la venta solo se registra si el pago pasó; si no pasó, regresas al carrito. Si no tienes terminal conectada, cobras en tu terminal de siempre y aquí registras que se pagó con tarjeta, para que aparezca en el corte.

## Transferencia
1. Elige **Transferencia**.
2. Si en tu configuración capturaste los datos de tu cuenta (titular, banco, CLABE), Nexo pregunta una sola vez **"¿Imprimir los datos para transferir?"**. Puedes imprimirlos para dárselos al cliente (esa hoja dice que no es un comprobante de compra).
3. Antes de confirmar, espera a ver que la transferencia ya llegó.

> Ojo: Nexo te recuerda **"Cobra hasta que veas que la transferencia ya llegó."**

## Crédito (fiado)
1. Antes de cobrar elige al cliente (tecla **F4**).
2. Elige **Crédito**. Nexo dice **"Se abrirá el flujo de crédito al confirmar"**.
3. Confirma el monto y la fecha en el formulario de crédito.
4. Si el cliente tiene límite de crédito y la venta lo excedería, Nexo te avisa.

Para cobrar después, el cliente hace abonos desde **Créditos**.

## Mixto (dividir el pago)
Sirve cuando el cliente paga parte en efectivo y parte con tarjeta, transferencia o crédito.
1. Elige **Mixto**.
2. Escribe cuánto paga con cada método.
3. La suma debe cubrir el total. Si falta, Nexo avisa **"Pago incompleto: faltan $X para completar el pago mixto"**.
4. Si recibes de más, Nexo calcula el cambio.

## Ticket
En la ventana de cobro puedes elegir si se imprime el ticket (flechas arriba y abajo). Ver [ticket e impresión](/ayuda/ventas/ticket-e-impresion).

## En el corte de caja
Cada venta queda separada por método. Solo el **efectivo** cambia el dinero esperado en el cajón. Ver [corte de caja](/ayuda/caja/corte-de-caja).

## Ejemplo con números

Venta de **$305**.
- **Efectivo:** el cliente paga con **$500**. Nexo muestra **Cambio: $195**.
- **Efectivo insuficiente:** si paga con **$250**, Nexo avisa que **faltan $55** y no cobra.
- **Mixto:** **$200** en efectivo y **$105** con tarjeta suman los **$305**. Si capturas $100 con tarjeta, avisa que faltan $5.
