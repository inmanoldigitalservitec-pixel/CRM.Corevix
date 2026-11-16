# Propuestas: dependencias revisadas en etapas 1 y 2

La aprobación pública ya registra la aceptación sin crear una factura. La función `approve_proposal_public(text)` conserva temporalmente su forma de respuesta para que el cliente público existente pueda seguir llamándola; sus campos de factura regresan `null`. La función `convert_estimate_to_invoice(uuid)` no se modificó.

## Modelo documental preparado

- `proposals`: resumen ejecutivo, necesidad, solución, alcance, metodología, entregables, tiempo estimado, condiciones generales y fecha de archivo.
- `proposal_documents`: metadatos de PDF/DOCX; originales en el bucket privado `proposal-documents`.
- `proposal_estimates`: relación de varias cotizaciones por propuesta, con validación de empresa, cliente y oportunidad.
- `proposal_activity`: creación, edición y cambio de estado; queda lista para registrar importaciones y envíos cuando se conecten esos flujos.

## Estructuras financieras antiguas pendientes de retirar

| Dependencia | Uso actual | Paso necesario antes de retirar columnas o tablas |
| --- | --- | --- |
| `proposals.amount`, subtotales, impuestos, descuentos y moneda | Listado, editor, panel de detalle, reportes y búsqueda | Sustituir vistas y consultas por contenido documental. |
| `proposal_items` | Editor, vista pública, PDF y copias a factura | Reemplazar el documento público y su PDF por el formato narrativo. |
| `get_proposal_public(text)` | Entrega datos financieros e ítems | Reescribir la respuesta pública sin importes. |
| `invoices.proposal_id` y funciones de proyecto | Relaciones históricas de facturas y proyectos | Revisar las dependencias de proyectos antes de quitar el vínculo antiguo; no cambiar la lógica de facturas. |
| Disparador `invoice_items_sync_proposal_product` | Copia el producto de una partida de propuesta | Retirarlo cuando ningún flujo cree facturas desde propuestas. |

En estas etapas no se eliminaron las columnas financieras porque el editor y la vista pública actuales todavía las consultan. La retirada física corresponde a la fase final, después de reemplazar esas pantallas y sus consultas.
