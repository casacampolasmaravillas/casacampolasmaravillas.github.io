# Seguimiento semanal de reservas directas · Casa Campo Las Maravillas

Se completa una vez por semana, el lunes, sobre los 7 días anteriores. Lleva unos 10 minutos.
Cada dato dice de dónde sale y si es **medido** (lo registra un sistema) o **estimado** (lo inferimos o lo cuenta el huésped).

## 1. Planilla

| Semana (lunes) | Visitas a la web | Cotizaciones | Solicitudes | Comprobantes | Confirmadas | Noches vendidas | Total confirmado | Origen de las visitas (principales) | Cómo nos conocieron los confirmados | Publicaciones hechas |
|---|---|---|---|---|---|---|---|---|---|---|
| 07/12/2026 | | | | | | | | | | |
| 14/12/2026 | | | | | | | | | | |
| 21/12/2026 | | | | | | | | | | |
| 28/12/2026 | | | | | | | | | | |

## 2. De dónde sale cada dato

| Dato | Tipo | Fuente | Cómo obtenerlo |
|---|---|---|---|
| Visitas a la web | **Medido** | Cloudflare Web Analytics | dash.cloudflare.com → Web Analytics → casacampolasmaravillas.github.io → «Visits», últimos 7 días |
| Origen de las visitas | **Medido, parcial** | Cloudflare Web Analytics → «Referers» | Instagram, TikTok y WhatsApp a veces no informan de dónde viene la visita: esas aparecen como «directas». Por eso el origen por canal es en parte **estimado**. |
| Búsquedas y clics en Google | **Medido** | Google Search Console → Rendimiento | Impresiones, clics y consultas (las búsquedas con las que aparecimos) |
| Cotizaciones | **Medido** | Cloudflare → Workers → reservas-casacampo → Logs | Contar las solicitudes a `/api/cotizar` de la semana. Una persona puede cotizar varias veces: es un indicador de interés, no de personas. |
| Solicitudes, comprobantes, confirmadas, noches y total | **Medido** | Base de reservas | `node scripts-locales/informe-semanal.mjs 7` (desde la carpeta reservas). Solo totales, sin datos personales. |
| Cómo nos conocieron | **Estimado (declarado por el huésped)** | WhatsApp | Al confirmar, preguntar: «¿Cómo nos encontraste? (Instagram, TikTok, Facebook, Google, recomendación, otro)» |
| Alcance de cada publicación | **Medido por cada red** | Estadísticas de Instagram, TikTok y Facebook | Anotar solo las 2 o 3 publicaciones con más alcance |

## 3. Cómo leerlo
- **Visitas bajas:** falta difusión → más publicaciones, grupos de Facebook, estados de WhatsApp.
- **Muchas visitas y pocas cotizaciones:** la página no convence o las fechas no le sirven → revisar fotos, mensajes y fechas que se promocionan.
- **Muchas cotizaciones y pocas solicitudes:** precio o fechas → ofrecer las fechas libres más convenientes por WhatsApp a quien consultó.
- **Solicitudes que vencen sin comprobante:** escribirle al huésped (el contacto está en el panel) el mismo día.
- **Comprobantes sin confirmar:** verificar en Naranja X y confirmar desde el panel en menos de 12 horas.

## 4. Metas
Todavía no hay datos propios para fijar una meta realista. Con las dos primeras semanas medidas se define la meta de visitas, cotizaciones y reservas para el resto de la temporada.
