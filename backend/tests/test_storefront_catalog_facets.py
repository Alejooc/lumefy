from types import SimpleNamespace
import uuid

from app.services.storefront_catalog_facets import compute_catalog_facet_counts


def test_facet_counts_ignore_only_their_own_selected_filter():
    category_a, category_b = uuid.uuid4(), uuid.uuid4()
    first = SimpleNamespace(id="first")
    second = SimpleNamespace(id="second")
    products = {
        "first": SimpleNamespace(
            category_id=category_a,
            category=SimpleNamespace(name="Hogar"),
        ),
        "second": SimpleNamespace(
            category_id=category_b,
            category=SimpleNamespace(name="Ropa"),
        ),
    }
    contexts = {
        "first": {
            "product": products["first"], "brand_name": "Marca A", "brand_normalized": "marca a",
            "collections": ["hogar"], "product_type": "HOME", "available_sizes": ["M"],
            "available_colors": ["rojo"],
        },
        "second": {
            "product": products["second"], "brand_name": "Marca B", "brand_normalized": "marca b",
            "collections": ["hogar", "ropa"], "product_type": "APPAREL", "available_sizes": ["L"],
            "available_colors": ["azul"],
        },
    }

    def matches_filters(item, **ignored):
        return item is first or ignored.get("ignore_category", False)

    counts = compute_catalog_facet_counts(
        [first, second], contexts, ["hogar", "vacía"], matches_filters, include_facets=True,
    )

    assert counts.collection == {"hogar": 1, "vacía": 0}
    assert counts.category == {str(category_a): 1, str(category_b): 1}
    assert counts.category_names == {category_a: "Hogar", category_b: "Ropa"}
    assert counts.brand == {"marca a": 1}
    assert counts.product_type == {"HOME": 1}
    assert counts.size == {"M": 1}
    assert counts.color == {"rojo": 1}


def test_facets_are_empty_when_the_response_does_not_request_them():
    counts = compute_catalog_facet_counts(
        [], {}, ["hogar"], lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError()),
        include_facets=False,
    )

    assert counts.collection == {"hogar": 0}
    assert counts.category_names == counts.category == {}
    assert counts.brand_names == counts.brand == {}
    assert counts.product_type == counts.size == counts.color == {}
