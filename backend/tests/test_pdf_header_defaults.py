from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path

from reportlab.platypus import Paragraph

from app.services.pdf_service import PDFService
from app.models.sale import SaleStatus


def test_pdf_header_uses_product_name_without_inventing_company_details():
    service = PDFService()
    elements = []
    doc = SimpleNamespace(width=500)
    empty_company = SimpleNamespace(
        name="Lumefy SaaS",
        address=None,
        tax_id=None,
        phone=None,
        website=None,
        logo_url=None,
    )

    with patch.object(service, "_get_logo_image", return_value=None):
        service._add_header(doc, elements, company=empty_company)

    left_content = elements[0]._cellvalues[0][0]
    text = [item.getPlainText() for item in left_content if isinstance(item, Paragraph)]

    assert text == ["LUMEFY SAAS"]
    assert not any("900.123.456-7" in item or "jaofy.com" in item for item in text)


def test_pdf_service_resolves_company_logo_from_the_current_repository():
    service = PDFService()

    logo = service._get_logo_image("assets/images/brand/jaofy-logo-horizontal.png")

    assert Path(service.base_assets_path).is_dir()
    assert logo is not None


def test_sale_pdf_status_is_localized_and_unknown_salesperson_has_a_clear_fallback():
    service = PDFService()

    assert service._sale_status_label(SaleStatus.QUOTE) == "Cotización"
    assert service._sale_status_label("CONFIRMED") == "Confirmada"
    assert service._sale_status_label("UNEXPECTED") == "Estado no disponible"
