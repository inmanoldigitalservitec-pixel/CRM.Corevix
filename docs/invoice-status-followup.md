# Estados de factura: avance y continuación

## Implementado el 12 de noviembre de 2026

- Regla compartida en `src/lib/invoices/invoice-state.ts`: documento (borrador, enviado, cancelado) y cobro derivado del saldo (pendiente, parcial, pagado, vencido). Una factura vencida con abonos conserva el indicador de pago parcial.
- Facturas, Cliente 360, paneles de detalle, pagos, dashboard, alertas, reportes, calendario, búsqueda global y factura pública consultan esa clasificación donde muestran estados financieros.
- La vista `invoice_finance_summary` prioriza el saldo vencido sobre el pago parcial. Migración aplicada: `20261112203954_invoice_finance_status_overdue_priority`.
- La factura pública consulta un saldo agregado mediante su token. Migración aplicada: `20261112204456_public_invoice_financial_balance`.
- La lógica de registro de pagos, reembolsos y creación de proyectos conserva sus funciones existentes.

## Pendiente para la siguiente etapa

1. Separar físicamente `invoices.status` en ciclo del documento y estado de cobro. Antes de migrar, revisar `issue_invoice`, `refresh_invoice_finance_status`, `register_invoice_payment`, `create_project_from_paid_invoice` y los consumidores que dependen del valor `Paid`.
2. Actualizar el listado de `src/routes/pdf-export.tsx`, que todavía muestra el estado almacenado sin distinguir documento y cobro.
3. La búsqueda global ya muestra ambos estados en resultados, pero el filtro SQL de búsqueda por estado todavía usa `invoices.status`; buscar por “vencida” no encuentra necesariamente una factura cuyo valor almacenado sea `Sent`.
4. Revisar la zona horaria de corte del vencimiento. La interfaz usa fecha UTC y la vista usa `current_date` de Postgres.

## Verificación

- Compilación Vite: correcta.
- 12 pruebas de estados, dashboard y calendario: correctas.
- TypeScript: 78 errores previos del proyecto; el número no aumentó con estos cambios.
- En navegador: `INV-375432` mostró documento enviado, cobro parcial y saldo RD$ 4,000 en Facturas y Cliente 360. La factura pública mostró documento enviado y cobro pendiente.
- En la vista financiera: dos facturas con abonos y saldo vencido devolvieron `Overdue` después de la migración.
