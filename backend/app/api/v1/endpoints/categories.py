from typing import Annotated, Any, List
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import or_, select
from app import schemas
from app.core import auth
from app.core.database import get_db
from app.core.text_search import accent_insensitive_contains
from app.models.category import Category
from app.models.company import Company
from app.models.user import User
from app.core.permissions import PermissionChecker

router = APIRouter()

async def _validate_parent(db: AsyncSession, company_id: uuid.UUID, parent_id: uuid.UUID | None,
                           category_id: uuid.UUID | None = None) -> None:
    # Serialize hierarchy changes so simultaneous updates cannot create a cycle.
    await db.scalar(select(Company.id).where(Company.id == company_id).with_for_update())
    seen = {category_id} if category_id else set()
    while parent_id:
        if parent_id in seen:
            raise HTTPException(status_code=400, detail="La categoría no puede contenerse a sí misma")
        seen.add(parent_id)
        parent = await db.scalar(select(Category).where(
            Category.id == parent_id, Category.company_id == company_id, Category.is_active.is_(True)
        ))
        if not parent:
            raise HTTPException(status_code=404, detail="Categoría superior no encontrada")
        parent_id = parent.parent_id


@router.get("/", response_model=List[schemas.Category])
@router.get("", response_model=List[schemas.Category], include_in_schema=False)
async def read_categories(
    db: AsyncSession = Depends(get_db),
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    search: Annotated[str | None, Query(max_length=120)] = None,
    current_user: User = Depends(PermissionChecker("view_products")),
) -> Any:
    """
    Retrieve categories.
    """
    query = select(Category).where(
        Category.company_id == current_user.company_id,
        Category.is_active == True
    )
    if search and search.strip():
        query = query.where(or_(accent_insensitive_contains(Category.name, search), accent_insensitive_contains(Category.description, search)))
    query = query.order_by(Category.name, Category.id).offset(skip).limit(limit)
    result = await db.execute(query)
    categories = result.scalars().all()
    return categories

@router.post("/", response_model=schemas.Category)
@router.post("", response_model=schemas.Category, include_in_schema=False)
async def create_category(
    *,
    db: AsyncSession = Depends(get_db),
    category_in: schemas.CategoryCreate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Create new category.
    """
    try:
        await _validate_parent(db, current_user.company_id, category_in.parent_id)
        category = Category(**category_in.model_dump(), company_id=current_user.company_id)
        db.add(category)
        await db.commit()
        await db.refresh(category)
        return category
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@router.put("/{category_id}", response_model=schemas.Category)
async def update_category(
    *,
    db: AsyncSession = Depends(get_db),
    category_id: uuid.UUID,
    category_in: schemas.CategoryUpdate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Update a category.
    """
    result = await db.execute(select(Category).where(
        Category.id == category_id,
        Category.company_id == current_user.company_id
    ))
    category = result.scalars().first()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
        
    update_data = category_in.model_dump(exclude_unset=True)
    if "parent_id" in update_data:
        await _validate_parent(db, current_user.company_id, update_data["parent_id"], category_id)
    if "name" in update_data and not update_data["name"]:
        raise HTTPException(status_code=400, detail="El nombre es obligatorio")

    for field, value in update_data.items():
        setattr(category, field, value)
        
    db.add(category)
    await db.commit()
    await db.refresh(category)
    return category

@router.get("/{category_id}", response_model=schemas.Category)
async def read_category(
    *,
    db: AsyncSession = Depends(get_db),
    category_id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("view_products")),
) -> Any:
    """
    Get category by ID.
    """
    result = await db.execute(select(Category).where(
        Category.id == category_id,
        Category.company_id == current_user.company_id
    ))
    category = result.scalars().first()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    return category

@router.delete("/{category_id}", response_model=schemas.Category)
async def delete_category(
    *,
    db: AsyncSession = Depends(get_db),
    category_id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Delete a category (soft delete).
    """
    result = await db.execute(select(Category).where(
        Category.id == category_id,
        Category.company_id == current_user.company_id
    ))
    category = result.scalars().first()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
        
    await db.scalar(select(Company.id).where(Company.id == current_user.company_id).with_for_update())
    child = await db.scalar(select(Category.id).where(
        Category.parent_id == category_id, Category.company_id == current_user.company_id, Category.is_active.is_(True)
    ).limit(1))
    if child:
        raise HTTPException(status_code=409, detail="Reubica las subcategorías antes de eliminar esta categoría")
    category.is_active = False # Soft delete
    db.add(category)
    await db.commit()
    await db.refresh(category)
    return category
