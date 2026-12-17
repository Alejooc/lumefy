"""Company-local storefront slugs and globally unique platform subdomains."""

import re
import unicodedata
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.storefront import Storefront

RESERVED_STOREFRONT_SUBDOMAINS = {
    "www", "api", "admin", "app", "panel", "mail", "static", "cdn", "support", "help",
}


def slugify_storefront(value: str) -> str:
    """Create a URL-safe, deterministic identifier from a store name."""
    normalized = unicodedata.normalize("NFKD", value or "")
    ascii_value = normalized.encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_value).strip("-")
    return (slug or "tienda")[:48].rstrip("-")


async def available_storefront_slug(db: AsyncSession, company_id: UUID, name: str) -> str:
    """Generate a company-local slug, retaining old URLs when a store is renamed."""
    base = slugify_storefront(name)
    candidate = base
    suffix = 2
    while await db.scalar(
        select(Storefront.id).where(
            Storefront.company_id == company_id,
            func.lower(Storefront.slug) == candidate.lower(),
        ).limit(1)
    ):
        candidate = f"{base[: max(1, 48 - len(str(suffix)) - 1)]}-{suffix}"
        suffix += 1
    return candidate


async def available_storefront_subdomain(db: AsyncSession, name: str) -> str:
    """Generate a globally unique platform subdomain, including inactive rows."""
    base = slugify_storefront(name)
    if base in RESERVED_STOREFRONT_SUBDOMAINS:
        base = f"{base}-store"
    candidate = base
    suffix = 2
    while await db.scalar(
        select(Storefront.id).where(
            Storefront.subdomain.is_not(None),
            func.lower(Storefront.subdomain) == candidate.lower(),
        ).limit(1)
    ):
        candidate = f"{base[: max(1, 48 - len(str(suffix)) - 1)]}-{suffix}"
        suffix += 1
    return candidate
