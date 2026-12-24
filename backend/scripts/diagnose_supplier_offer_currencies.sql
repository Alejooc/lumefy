-- Solo lectura. Revisar manualmente cada oferta antes de corregirla.
-- Una moneda diferente puede ser válida para un proveedor extranjero.
SELECT l.company_id, c.name AS company_name, l.id AS offer_id,
       l.product_id, l.variant_id, l.supplier_id, l.unit_cost,
       l.currency AS offer_currency, c.currency AS company_currency
FROM supplier_product_links AS l
JOIN companies AS c ON c.id = l.company_id
WHERE l.unit_cost IS NOT NULL
  AND (NULLIF(trim(l.currency), '') IS NULL
       OR upper(trim(l.currency)) <> upper(trim(c.currency)))
ORDER BY l.company_id, l.product_id, l.variant_id, l.supplier_id;
