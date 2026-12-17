from types import SimpleNamespace
from uuid import uuid4

from app.services.storefront_catalog import public_product_starting_price, serialize_public_product


def test_catalog_projection_preserves_detail_and_variant_prices():
    variant = SimpleNamespace(id=uuid4(), name="Rojo / XL", sku="SKU", attributes={"color": "Rojo", "size": "XL"},
                              price=120, price_extra=0)
    product = SimpleNamespace(id=uuid4(), name="Producto", description="Descripcion completa", price=100,
                              image_url="primary.jpg", images=[SimpleNamespace(image_url=f"image-{i}.jpg", order=i)
                                                               for i in range(3)],
                              variants=[variant], track_inventory=True, category=None, brand=None, product_type="STORABLE")
    published = SimpleNamespace(id=uuid4(), product=product, custom_title=None, custom_description=None,
                                price_override=80, compare_at_price=None, slug="producto", is_featured=True)
    promotion = SimpleNamespace(name="Oferta", discount_type="PERCENT", discount_value=25, promotion_type="AMOUNT_OFF")
    stock = {(product.id, variant.id): 3}
    detail = serialize_public_product(published, product, stock, promotion=promotion)
    compact = serialize_public_product(published, product, stock, compact=True, promotion=promotion)
    assert detail.price == public_product_starting_price(published, product, promotion=promotion) == 75
    assert detail.variants[0].price == 75
    assert detail.stock_quantity == 3 and detail.in_stock
    assert detail.description == "Descripcion completa" and len(detail.gallery) == 4
    assert compact.description is None and len(compact.gallery) == 2
    assert compact.available_sizes == ["XL"] and compact.available_colors == ["Rojo"]


def test_catalog_projection_keeps_zero_stock_unavailable():
    product = SimpleNamespace(id=uuid4(), name="Producto", description=None, price=10, image_url=None, images=[],
                              variants=[], track_inventory=True, category=None, brand=None, product_type="STORABLE")
    published = SimpleNamespace(id=uuid4(), product=product, custom_title=None, custom_description=None,
                                price_override=None, compare_at_price=None, slug="producto", is_featured=False)
    result = serialize_public_product(published, product, {(product.id, None): -2})
    assert result.stock_quantity == 0 and not result.in_stock
