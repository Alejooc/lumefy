"""Prepare explicit, tenant-scoped supplier orders without changing a sale."""
from collections import defaultdict
from datetime import datetime, timedelta
import hashlib
import json
import math
from uuid import uuid4
from urllib.parse import quote

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.integration import IntegrationOrderLink, IntegrationSource
from app.models.sale import Sale, SaleStatus
from app.models.supplier_product_link import SupplierProductLink


async def supplier_order_plan(db, company_id, sale_id):
    sale = await db.scalar(select(Sale).options(selectinload(Sale.items)).where(
        Sale.id == sale_id, Sale.company_id == company_id))
    if not sale:
        raise HTTPException(404, "Venta no encontrada")
    if sale.status not in (SaleStatus.CONFIRMED, SaleStatus.PICKING, SaleStatus.PACKING):
        raise HTTPException(409, "La venta debe estar confirmada y pendiente de despacho")
    product_ids = {item.product_id for item in sale.items}
    offers = (await db.scalars(select(SupplierProductLink).where(
        SupplierProductLink.company_id == company_id, SupplierProductLink.product_id.in_(product_ids),
        SupplierProductLink.is_active.is_(True)))).all()
    sources = (await db.scalars(select(IntegrationSource).where(
        IntegrationSource.company_id == company_id, IntegrationSource.is_active.is_(True)))).all()
    by_supplier = defaultdict(list)
    for source in sources:
        if source.default_supplier_id and (source.configuration or {}).get("orders", {}).get("mode") == "outbound":
            by_supplier[source.default_supplier_id].append(source)
    groups, pending = {}, []
    for item in sale.items:
        candidates = [o for o in offers if o.product_id == item.product_id and o.variant_id == item.variant_id]
        preferred = [o for o in candidates if o.is_preferred]
        offer = preferred[0] if len(preferred) == 1 else candidates[0] if len(candidates) == 1 else None
        matching = by_supplier.get(offer.supplier_id, []) if offer else []
        if not offer or not offer.supplier_sku or len(matching) != 1:
            pending.append({"item_id": str(item.id), "reason": "Revisa proveedor, SKU y conexión de salida"})
            continue
        source = matching[0]
        group = groups.setdefault(str(source.id), {"source_id": str(source.id),
            "supplier_id": str(offer.supplier_id), "lines": []})
        group["lines"].append({"item_id": str(item.id), "product_id": str(item.product_id),
            "variant_id": str(item.variant_id) if item.variant_id else None,
            "sku": offer.supplier_sku, "quantity": item.quantity})
    return sale, list(groups.values()), pending


async def dispatch_supplier_order(db, source, sale_id, request_json, url_for, build_headers):
    config = (source.configuration or {}).get("orders", {}).get("export", {})
    if config.get("sandbox") is not True or config.get("idempotency_supported") is not True or not config.get("create_path"):
        raise HTTPException(422, "La salida requiere entorno de prueba y soporte explícito de idempotencia")
    await db.execute(select(Sale.id).where(Sale.id == sale_id, Sale.company_id == source.company_id).with_for_update())
    _, groups, _ = await supplier_order_plan(db, source.company_id, sale_id)
    group = next((g for g in groups if g["source_id"] == str(source.id)), None)
    if not group:
        raise HTTPException(422, "No hay líneas homologadas para esta conexión")
    existing = await db.scalar(select(IntegrationOrderLink).where(IntegrationOrderLink.source_id == source.id,
        IntegrationOrderLink.sale_id == sale_id, IntegrationOrderLink.direction == "OUTBOUND").with_for_update())
    if existing and existing.status == "EXPORTED":
        return existing
    if existing and existing.status == "SENDING" and existing.updated_at > datetime.utcnow() - timedelta(minutes=5):
        raise HTTPException(409, "La orden ya se está enviando")
    key = f"supplier-order:{source.company_id}:{sale_id}:{source.id}"
    if existing:
        link = existing
        lines = link.raw_payload["lines"]
    else:
        lines = group["lines"]
        link = IntegrationOrderLink(id=uuid4(), company_id=source.company_id, source_id=source.id,
            sale_id=sale_id, external_order_id=f"pending:{sale_id}", direction="OUTBOUND",
            status="SENDING", payload_hash=hashlib.sha256(json.dumps(lines, sort_keys=True).encode()).hexdigest(),
            raw_payload={"lines": lines})
        db.add(link)
    link.status = "SENDING"
    link.updated_at = datetime.utcnow()
    await db.commit()
    try:
        headers = {**build_headers(source), "Idempotency-Key": key}
        status, response = await request_json(url_for(source, config["create_path"]), headers, method="POST",
            json_body={"sale_reference": str(sale_id), "lines": lines})
        data = response.get("data", response) if isinstance(response, dict) else {}
        external_id = data.get("id") if isinstance(data, dict) else None
        if not external_id:
            raise ValueError("Respuesta sin identificador de orden")
        link.external_order_id = str(external_id)[:255]
        link.provider_status = "CREATED"
        link.status = "EXPORTED"
        link.error_message = None
        link.imported_at = datetime.utcnow()
    except Exception as exc:
        link.status = "PENDING_RETRY"
        link.error_message = "No se confirmó la orden. Reintenta con la misma referencia."
        await db.commit()
        raise HTTPException(502, link.error_message) from exc
    await db.commit()
    return link


STATUS_TRANSITIONS = {
    "CREATED": {"ACCEPTED", "PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "CANCELLED"},
    "ACCEPTED": {"PARTIALLY_SHIPPED", "SHIPPED", "DELIVERED", "CANCELLED"},
    "PARTIALLY_SHIPPED": {"SHIPPED", "DELIVERED"},
    "SHIPPED": {"DELIVERED"},
    "DELIVERED": set(), "CANCELLED": set(),
}


async def refresh_supplier_order(db, source, link_id, request_json, url_for, build_headers):
    """Refresh provider information only. Inventory and payments remain under sale workflows."""
    config = (source.configuration or {}).get("orders", {}).get("export", {})
    path = config.get("status_path")
    if not source.is_active or config.get("sandbox") is not True or not isinstance(path, str) or "{id}" not in path:
        raise HTTPException(422, "Configura la ruta de seguimiento del entorno de prueba")
    link = await db.scalar(select(IntegrationOrderLink).where(
        IntegrationOrderLink.id == link_id, IntegrationOrderLink.company_id == source.company_id,
        IntegrationOrderLink.source_id == source.id, IntegrationOrderLink.direction == "OUTBOUND",
        IntegrationOrderLink.status == "EXPORTED"))
    if not link:
        raise HTTPException(404, "Orden de proveedor no encontrada")
    _, response = await request_json(url_for(source, path.replace("{id}", quote(link.external_order_id, safe=""))),
                                     build_headers(source), method="GET")
    data = response.get("data", response) if isinstance(response, dict) else {}
    status = data.get("status") if isinstance(data, dict) else None
    revision = data.get("revision") if isinstance(data, dict) else None
    packages = data.get("packages", []) if isinstance(data, dict) else []
    if (not isinstance(status, str) or status not in STATUS_TRANSITIONS or type(revision) is not int or revision < 0 or
            not isinstance(packages, list) or len(packages) > 500):
        raise HTTPException(502, "Respuesta de seguimiento inválida")
    safe_packages = []
    ordered = {str(line["item_id"]): float(line["quantity"]) for line in (link.raw_payload or {}).get("lines", [])}
    packed = defaultdict(float)
    package_ids = set()
    for package in packages:
        if (not isinstance(package, dict) or not isinstance(package.get("id"), str) or
                not package["id"] or package["id"] in package_ids):
            raise HTTPException(502, "Paquete de seguimiento inválido")
        package_ids.add(package["id"])
        safe = {"id": package["id"][:255], "tracking": str(package.get("tracking") or "")[:255]}
        if "lines" in package:
            if not isinstance(package["lines"], list) or len(package["lines"]) > len(ordered):
                raise HTTPException(502, "Líneas de paquete inválidas")
            safe["lines"] = []
            for line in package["lines"]:
                item_id = str(line.get("item_id")) if isinstance(line, dict) else ""
                quantity = line.get("quantity") if isinstance(line, dict) else None
                if (item_id not in ordered or type(quantity) not in (int, float) or
                        not math.isfinite(quantity) or quantity <= 0):
                    raise HTTPException(502, "Línea de paquete sin correspondencia válida")
                packed[item_id] += quantity
                if packed[item_id] > ordered[item_id]:
                    raise HTTPException(502, "La cantidad de paquetes supera la línea solicitada")
                safe["lines"].append({"item_id": item_id, "quantity": quantity})
        safe_packages.append(safe)
    await db.refresh(link, with_for_update=True)
    snapshot = dict(link.raw_payload or {})
    if revision <= snapshot.get("provider_revision", -1):
        return link
    current = link.provider_status or "CREATED"
    if status != current and status not in STATUS_TRANSITIONS.get(current, set()):
        raise HTTPException(409, "El estado recibido retrocede el seguimiento")
    link.provider_status = status
    link.raw_payload = {**snapshot, "provider_revision": revision, "packages": safe_packages}
    await db.commit()
    return link
