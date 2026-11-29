# Casa Campo Las Maravillas — Informe: transferencias a Naranja X y cierre del sistema de reservas

Fecha: 29/11/2026 · Rama: `transferencias-naranjax` (sin publicar, sin desplegar) · Nada se activó en producción.

## 1. Lo que ya estaba implementado (se reutilizó, no se rehízo)
- Web en GitHub Pages, Worker público de reservas, Worker del panel con Cloudflare Access, base D1.
- Calendario, bloqueos manuales (incluido Navidad), sincronización iCal con Booking/Airbnb y consulta en vivo antes de confirmar.
- Motor de tarifas dinámicas (precios de producción verificados sin cambios: diciembre 10 pers. $228.000/noche, enero 10 pers. $250.000/noche; descuento del 15 % apagado).
- Mercado Pago (orden, webhook firmado, verificación en servidor, devoluciones, idempotencia), confirmación automática con revisión en vivo, Telegram, enlace privado y comprobante, «Necesito ayuda», Botón de arrepentimiento, interruptor de emergencia, respaldo de D1.
- Ya existía un flujo de transferencia, pero con retención de 48 h, sin comprobante y con confirmación en dos pasos.

## 2. Lo que se agregó o modificó
**Servidor**
- Transferencia con plazo de **60 min** y **comprobante obligatorio** (JPG/PNG, máx. 1,5 MB, validado por contenido real, guardado en D1 privada; nunca en enlaces públicos).
- Con comprobante: estado «pendiente de verificación», **sin vencimiento**, 12 h de protección y luego **alerta** (Telegram cada 6 h); las fechas nunca se liberan solas.
- Confirmación manual desde el panel con el **importe visto en Naranja X**: revalida noches y Booking/Airbnb en vivo, registra quién/cuándo/cuánto, es idempotente y a prueba de doble clic. Importe menor o mayor, pago tardío o conflicto → revisión manual.
- Pago tardío: el huésped puede subir el comprobante igual (hasta 72 h); al confirmar se intenta volver a retener las fechas; si ya no están libres, queda la devolución pendiente.
- Vigilancia cada 30 min de Booking/Airbnb mientras hay una transferencia retenida (alerta si aparece otra reserva).
- Rechazar (con motivo; libera fechas y deja devolución si ya se había verificado dinero) y «Dejar pendiente de revisión».
- Titular: **DNI (solo del titular)** y declaración de **18 años o más**, obligatorios. El DNI no aparece en URLs, Telegram, WhatsApp ni comprobantes.
- Límite anti-abuso: una transferencia en curso por titular (DNI/teléfono) y bloqueo tras 2 vencidas sin comprobante en 24 h (además del límite por IP y Turnstile existentes).
- WhatsApp del anfitrión: transferencia → al subir el comprobante; Mercado Pago → con el pago aprobado verificado. Mensaje prearmado con titular, número, fechas, huéspedes y estado (sin DNI ni importes).
- Contabilidad interna: `costo_procesamiento` (Mercado Pago = comisión estimada; transferencia = 0). El precio público es el mismo con los dos medios.
- Cambios de fechas/huéspedes (solo administrador, simulación previa, aceptación del huésped, diferencia al saldo, historial), saldo cobrado (efectivo/transferencia), no-show (no libera fechas) y cargos extraordinarios documentados.
- Migración `0011_transferencias.sql`: solo agrega columnas y una tabla. No toca reservas, importes ni bloqueos.

**Panel**: sección «Transferencias a Naranja X» (monto esperado, estado, fecha límite, ver comprobante, Confirmar / Dejar en revisión / Rechazar), DNI y costo interno en el detalle, botones de operación en reservas confirmadas.

**Web**: elección de medio (tarjeta o Naranja X), DNI y mayoría de edad, página privada con alias copiable, monto exacto, plazo, subida del comprobante (convierte fotos a JPG si hace falta), mensaje exacto de recepción, WhatsApp destacado, comprobante con total/seña/saldo/formas de pago del saldo y la aclaración «no es una factura». Sección **Normas de la casa** (check-in/out, titular, visitas, reuniones, pileta exclusiva sin guardavidas, mascotas, toallas no incluidas, fumar afuera, limpieza, sin depósito, cámaras solo exteriores). Correcciones: toallas, horario de ingreso, ubicación (provincia de Córdoba, sin “10 minutos” no verificados). Política de privacidad completa (sin publicar).

## 3. Huésped que paga con tarjeta
Fechas y huéspedes → precio total por noche → datos + DNI + 18 años + condiciones → Mercado Pago (30 min de retención) → el servidor verifica el pago aprobado y revisa Booking/Airbnb en vivo → confirmada (con la confirmación automática activada) → comprobante privado + WhatsApp → Telegram a los dueños. Pendiente o rechazado: nunca se confirma.

## 4. Huésped que paga por transferencia
Mismo inicio → elige Naranja X → ve total, seña exacta, alias `gonzalobiassi1` y titular → 60 min para transferir y subir la imagen → «Recibimos correctamente tu comprobante…» → WhatsApp habilitado y estado en el enlace privado → vos verificás y confirmás → confirmada con comprobante definitivo; le escribís por WhatsApp.

## 5. Cómo verificás y confirmás desde el panel
Panel → Resumen → «Transferencias a Naranja X» → «Ver comprobante» → mirás Naranja X → «Confirmar (ya lo vi en Naranja X)» → escribís el importe recibido. El sistema revisa disponibilidad y confirma, o te explica por qué no (importe distinto, conflicto, Booking sin respuesta). Después: bloquear las fechas en Booking y Airbnb (aviso y tarea en el panel) y escribirle al huésped.

## 6. Plazos
| Situación | Qué pasa |
|---|---|
| 60 min sin comprobante | Vence y libera fechas (salvo «Dejar pendiente de revisión»). |
| Comprobante subido | Pendiente de verificación, fechas protegidas sin vencimiento. |
| 12 h sin revisar | Sigue protegida; alerta por Telegram y en el panel; recordatorio cada 6 h. |
| Comprobante después de los 60 min | Revisión manual (pago tardío); no retiene fechas hasta que confirmes. |
| Mercado Pago 30 min | Igual que antes (conciliación de pagos tardíos con nueva verificación). |
| No-show | Se registra; las fechas siguen bloqueadas hasta la salida. |

## 7. Booking y Airbnb
- Cada retención (también la de transferencia) bloquea la web al instante y se exporta en nuestro iCal; Booking/Airbnb lo leen **con demora (horas)**.
- Antes de crear la solicitud y antes de confirmar se consultan sus iCal en vivo; durante la retención, cada 30 min.
- **Acciones manuales que siguen siendo necesarias**: bloquear a mano en Booking y Airbnb apenas llega el aviso de reserva confirmada (y, si querés máxima seguridad, también al recibir un comprobante); al confirmar una reserva de Booking/Airbnb, cargar el bloqueo en el panel; revisar el panel ante cualquier alerta de conflicto. La sincronización no es instantánea.

## 8. Pruebas

Todas locales: Mercado Pago, Telegram, Turnstile, iCal de Booking/Airbnb, Cloudflare Access y el sitio web simulados. Sin pagos reales, sin Internet y sin tocar datos de producción.

**Resultado final: 550 pruebas por corrida, 0 fallas, en 2 corridas completas consecutivas** (29/11/2026, 17:38 y 17:46).

| Batería | Pruebas |
|---|---|
| pagos (Mercado Pago) | 48 |
| solicitudes | 34 |
| reservas | 41 |
| tarifas | 48 |
| auto-produccion (configuración real, todo apagado) | 71 |
| auto-ical (incluye transferencias T1–T12) | 146 |
| auto-smoobu | 68 |
| auto-smoobu-sin-verificar | 8 |
| auto-aislamiento | 11 |
| reloj (transferencias con reloj controlado, deterministas) | 75 |
| **Total** | **550** |

Antes se informaron 522 por corrida (y una vez, por error de suma, 571). Las 28 nuevas: 26 pruebas deterministas de «Dejar pendiente de revisión» y «Rechazar» (49 → 75), la comprobación de que la solicitud de T10 se creó (145 → 146) y la de que existe la copia fija de Booking/Airbnb (33 → 34).

### Fallas intermitentes: causas reales y correcciones (sin reintentos ni esperas arbitrarias)
1. **T10, T9 y T12 (falla de la prueba, no del sistema).** Dos generadores de fechas de la batería se superponían: uno arrancaba el 1/4/2027 con un desfase al azar de 0 a 39 días, y el de transferencias (agregado en esta etapa) arrancaba el 1/3/2027. Con desfases chicos, T10 pedía fechas ya ocupadas por una prueba anterior y el servidor respondía, correctamente, **409 «Esas fechas ya no están disponibles»**. Quedó registrado con el diagnóstico agregado a T10. Corrección: un único generador de fechas. Además, `CURSOR_INICIAL` permite reproducir cualquier desfase; se verificaron los extremos (0 y 39) y desfases al azar.
2. **T10 ya no da resultados engañosos.** Primero comprueba que la solicitud se creó. Si no, las 3 comprobaciones siguientes figuran como NO EJECUTADAS (en lugar de 3 fallas falsas) y se registran el código HTTP, la respuesta y el estado, sin datos personales.
3. **Tarea programada.** Se lanzaba en segundo plano y las pruebas leían el estado antes de que terminara. Ahora el servidor la espera completa.
4. **Avisos de Mercado Pago.** Las pruebas esperaban 1,8 s fijos. Ahora esperan la señal de que el aviso quedó procesado (y fallan si no llega en 30 s).
5. **Dependencia de Internet.** Las pruebas descargaban `casa.json` y la copia real de Booking/Airbnb desde GitHub Pages en cada reserva. Ahora el simulador los sirve en local con datos fijos.

### Errores reales encontrados y corregidos (por las pruebas nuevas)
- **«Rechazar» podía abrir fechas de una reserva confirmada.** Si la solicitud se confirmaba en otra pestaña un instante antes, el rechazo no cambiaba el estado, pero igual borraba las noches. Ahora todo depende de que la transición de estado ocurra en la misma transacción. Si no ocurre, no se borra nada y responde 409.
- **Confirmar y rechazar al mismo tiempo podía dejar una solicitud cancelada reteniendo fechas** (en la ruta de pago tardío). Ahora las noches solo se vuelven a retener si la solicitud sigue activa.
- **«Rechazar» y «Dejar pendiente de revisión» anotaban el historial aunque la acción no se hubiera aplicado.** Ahora solo lo anotan si se aplicó.

### Acreditación duplicada en confirmaciones simultáneas: corregida
La anotación «transferencia acreditada» y el pago ahora se registran solo si el cambio de estado ocurrió en la misma transacción. Prueba determinista: 2 y 3 confirmaciones simultáneas (6 repeticiones) dan siempre 1 confirmación, 1 acreditación y 1 pago. Con el código anterior, esa prueba fallaba.

### Otros ajustes previos al despliegue
- Las pruebas con reloj usan las tarifas de EJEMPLO del código. Se quitó del repositorio la copia de las tarifas de producción; los precios reales se verifican contra producción.
- Ubicación: se quitaron la calle, las coordenadas y las distancias no verificadas (web, casa.json, llms.txt). Queda «provincia de Córdoba, cerca de Villa de Merlo» y la ficha de Google Maps del negocio.
- Política de privacidad: no se publica (no está en la lista de archivos de la web) y sus enlaces siguen ocultos hasta la validación profesional.

Regresión antes del despliegue: 556 pruebas, 0 fallas.

## 9. Costos nuevos
Ninguno. Los comprobantes se guardan en la D1 existente (plan gratuito: 5 GB; un comprobante pesa ~0,1–1,5 MB).

## 10. Revisión legal, fiscal y de privacidad antes del lanzamiento
- Fiscal: la constancia es de CUIL; definir inscripción (monotributo u otra) y facturación en ARCA con contador. El comprobante de reserva no es factura.
- Botón de arrepentimiento y devoluciones: **no se revisó con fuentes oficiales en esta sesión**; hacerlo con un profesional (Ley 24.240, normativa de comercio electrónico vigente).
- Privacidad: inscripción ante la AAIP, transferencias internacionales (Cloudflare, Telegram, Mercado Pago), plazo de 3 días posterior al check-out (no se automatizó ninguna eliminación: se hace a mano evaluando excepciones), cámaras (carteles, audio, conservación).
- Cancelación/no-show: validar la redacción de condiciones con un profesional.

## 11. Para comprobar personalmente
Dirección, pin de Google Maps y distancias de «Para conocer en la zona»; que las cámaras sean solo exteriores y si graban audio; alias y titular de Naranja X; recepción de Telegram; el panel con Access; un recorrido completo en modo prueba después del despliegue.

## 12. Pasos exactos para activar (cada uno con tu autorización)
1. Respaldo: `node scripts-locales/respaldo-d1.mjs`.
2. Migración: `npx.cmd wrangler d1 migrations apply reservas --remote`.
3. Desplegar: `npx.cmd wrangler deploy` y `npx.cmd wrangler deploy -c wrangler.panel.toml` (con todo apagado, igual que hoy).
4. Publicar la web (merge de la rama y push a GitHub Pages).
5. Prueba en producción en modo prueba (`#prueba`): transferencia con comprobante, confirmación desde el panel, Telegram.
6. Activar transferencias: `MODO_RESERVA = "instantanea"` en los dos Workers y desplegar. (Las transferencias no dependen de `PAGOS_HABILITADOS`.)
7. Activar tarjeta: `PAGOS_HABILITADOS = "true"`, `MP_MODO = "produccion"`, `CONFIRMACION_AUTOMATICA = "true"` y desplegar.
8. Publicar la política de privacidad (quitar `hidden` de los enlaces) después de la revisión profesional.
9. Datos de prueba en producción: hay 7 reservas de prueba (origen «prueba») con datos ficticios; depurarlas solo si lo autorizás.
