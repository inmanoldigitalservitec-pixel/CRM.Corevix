# Auditoría de estados de cotizaciones — 14 nov 2026

La consulta de solo lectura al proyecto Supabase `zwgtgegrgwqtfbsvpala` encontró cuatro cotizaciones: una Aceptada y tres Convertidas. No se modificó ningún registro histórico.

| Cotización | Estado | Facturas vinculadas | Discrepancia |
| --- | --- | ---: | --- |
| EST-18 | Convertida | 0 | Falta factura vinculada. |
| EST-19 | Aceptada | 1 | La factura existe, pero el estado no refleja la conversión. |
| EST-20 | Convertida | 0 | Falta factura vinculada. |
| EST-21 | Convertida | 1 | Coherente. |

No había cotizaciones Enviadas vencidas ni varias facturas vinculadas a una cotización.

Antes de corregir EST-18 y EST-20, revisar si la factura se creó sin `estimate_id` y si existe un vínculo demostrable por número, cliente, fecha y partidas. Si existe, vincularla en una transacción controlada; si no, decidir con el cliente si el estado histórico debe quedar como Aceptada o si hubo una conversión externa que requiere documentarse.

Para EST-19, confirmar que su factura vinculada es la factura final correcta; entonces cambiar el estado a Convertida mediante una migración de reparación explícita. No ejecutar una actualización masiva basada solo en el estado.

La nueva validación protege todas las transiciones futuras. Una reparación histórica deberá realizarse con una migración separada y una lista exacta de IDs después de confirmar cada relación.
