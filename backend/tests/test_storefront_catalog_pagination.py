from app.services.storefront_catalog_context import sort_and_paginate_catalog_products


def test_catalog_pagination_sorts_and_clamps_page_to_last_result():
    page, total, total_pages, current = sort_and_paginate_catalog_products(
        [3, 1, 4, 2], sort_key=lambda item: item, reverse=False, page=9, page_size=2
    )
    assert page == [3, 4]
    assert (total, total_pages, current) == (4, 2, 2)


def test_empty_catalog_has_one_empty_page_and_supports_reverse_sort():
    result = sort_and_paginate_catalog_products(
        [], sort_key=lambda item: item, reverse=True, page=0, page_size=10
    )
    assert result == ([], 0, 1, 1)
    assert sort_and_paginate_catalog_products(
        [1, 3, 2], sort_key=lambda item: item, reverse=True, page=1, page_size=2
    ) == ([3, 2], 3, 2, 1)
