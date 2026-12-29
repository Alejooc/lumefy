from typing import Any, List
from uuid import UUID
from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from sqlalchemy import or_, select
from sqlalchemy.orm import selectinload, joinedload
from sqlalchemy.ext.asyncio import AsyncSession
from app.core import auth
from app.core.database import get_db
from app.core.security import get_password_hash
from app.models.user import User
from app.models.role import Role
from app.core.permissions import PermissionChecker 
from app.core.plan_limits import PlanLimitChecker
from app.core.audit import log_activity
from app.schemas import user as schemas

router = APIRouter()


def _require_manageable_role(role: Role | None, actor: User) -> None:
    permissions = (role.permissions or {}) if role else {}
    if permissions.get("all") or permissions.get("manage_company"):
        PermissionChecker("manage_company")(actor)


def _require_manageable_user(user: User, actor: User) -> None:
    if user.is_superuser:
        raise HTTPException(status_code=403, detail="No puedes gestionar una cuenta de plataforma")
    _require_manageable_role(user.role, actor)


async def _require_company_role(db: AsyncSession, role_id: UUID, company_id: UUID, actor: User) -> Role:
    role = await db.scalar(select(Role).where(
        Role.id == role_id, Role.company_id == company_id, Role.is_active.is_(True)
    ))
    if role is None:
        raise HTTPException(status_code=404, detail="Role not found")
    _require_manageable_role(role, actor)
    return role

@router.get("/me", response_model=schemas.User)
async def read_user_me(
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Get current user.
    """
    return current_user

@router.get("/", response_model=List[schemas.User])
async def read_users(
    db: AsyncSession = Depends(get_db),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    search: str | None = Query(None, max_length=120),
    current_user: User = Depends(PermissionChecker("manage_users")),
) -> Any:
    """
    Retrieve users.
    """
    query = (
        select(User)
        .where(
            User.company_id == current_user.company_id,
            User.is_superuser.is_(False),
        )
    )
    if search and search.strip():
        term = search.strip()
        query = query.where(or_(User.full_name.icontains(term, autoescape=True), User.email.icontains(term, autoescape=True),
            User.role.has(Role.name.icontains(term, autoescape=True))))
    query = query.order_by(User.full_name, User.id).offset(skip).limit(limit)
    result = await db.execute(query)
    # unique() is recommended with joinedload even for M2O to be safe/consistent
    return result.scalars().unique().all()

@router.get("/{user_id}", response_model=schemas.User)
async def read_user(
    *,
    db: AsyncSession = Depends(get_db),
    user_id: UUID,
    current_user: User = Depends(PermissionChecker("manage_users")),
) -> Any:
    """
    Get user by ID.
    """
    query = select(User).where(User.id == user_id, User.company_id == current_user.company_id)
    if current_user.id != user_id:
        query = query.where(User.is_superuser.is_(False))
    
    result = await db.execute(query)
    user = result.scalars().first() # Use scalar/first
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    return user

@router.post("/", response_model=schemas.User)
async def create_user(
    *,
    db: AsyncSession = Depends(get_db),
    user_in: schemas.UserCreate,
    current_user: User = Depends(PermissionChecker("manage_users")),
    _plan: User = Depends(PlanLimitChecker(resource="users", count_model=User)),
) -> Any:
    """
    Create new user.
    """
    # Check if user with email already exists
    result = await db.execute(select(User).where(User.email == user_in.email))
    existing_user = result.scalars().first()
    if existing_user:
        raise HTTPException(status_code=400, detail="The user with this email already exists in the system.")

    if user_in.role_id is not None:
        await _require_company_role(db, user_in.role_id, current_user.company_id, current_user)
    
    try:
        user_data = user_in.model_dump(exclude={"password"})
        user_data["hashed_password"] = get_password_hash(user_in.password)
        user_data["company_id"] = current_user.company_id # Force company association
        # Tenant administrators can never create platform superusers.
        user_data["is_superuser"] = False
        
        user = User(**user_data)
        user.created_by_id = current_user.id
        user.updated_by_id = current_user.id
        
        db.add(user)
        await db.commit()
        
        # Fetch with role for response
        query = select(User).where(User.id == user.id)
        result = await db.execute(query)
        user = result.scalars().first()
        
        # Log Activity
        await log_activity(
            db,
            action="CREATE",
            entity_type="User",
            entity_id=user.id,
            user_id=current_user.id,
            company_id=current_user.company_id,
            details={"email": user.email, "role": user.role_id}
        )

        # --- Welcome Notification ---
        from app.models.notification import Notification
        from app.models.notification_template import NotificationTemplate
        from app.schemas.notification import NotificationType
        
        # 1. Get Template
        template_result = await db.execute(select(NotificationTemplate).where(NotificationTemplate.code == 'WELCOME'))
        template = template_result.scalars().first()
        
        if template and template.is_active:
             # 3. Format Message
            title = template.title_template
            message = template.body_template.format(
                user_name=user.full_name or 'Usuario'
            )
            
            notification = Notification(
                user_id=user.id,
                type=template.type,
                title=title,
                message=message,
                link="/dashboard"
            )
            db.add(notification)
            await db.commit()
        # ----------------------------

        return user
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@router.put("/{user_id}", response_model=schemas.User)
async def update_user(
    *,
    db: AsyncSession = Depends(get_db),
    user_id: UUID,
    user_in: schemas.UserUpdate,
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Update a user.
    """
    # Allow user to update themselves, otherwise check for permission
    if current_user.id != user_id:
        permission_checker = PermissionChecker("manage_users")
        permission_checker(current_user)
    elif "role_id" in user_in.model_dump(exclude_unset=True):
        raise HTTPException(status_code=403, detail="No puedes cambiar tu propio rol")

    query = select(User).where(User.id == user_id)
    if current_user.id != user_id:
        query = query.where(User.company_id == current_user.company_id, User.is_superuser.is_(False))
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    try:
        update_data = user_in.model_dump(exclude_unset=True)
        if current_user.id != user.id:
            _require_manageable_user(user, current_user)
        if "role_id" in update_data and update_data["role_id"] is not None:
            await _require_company_role(db, update_data["role_id"], current_user.company_id, current_user)

        if "password" in update_data and update_data["password"]:
            hashed_password = get_password_hash(update_data["password"])
            del update_data["password"]
            update_data["hashed_password"] = hashed_password
            user.auth_token_version += 1
            
        editable_fields = {"email", "full_name", "is_active", "role_id", "hashed_password"}
        for field, value in update_data.items():
            if field not in editable_fields:
                continue
            setattr(user, field, value)
            
        user.updated_by_id = current_user.id
            
        db.add(user)
        await db.commit()
        
        # Fetch with role for response
        query = select(User).where(User.id == user.id)
        result = await db.execute(query)
        user = result.scalars().first()
        
        # Log Activity
        audit_details = {
            field: "[redacted]" if field == "hashed_password" else value
            for field, value in update_data.items()
        }
        await log_activity(
            db,
            action="UPDATE",
            entity_type="User",
            entity_id=user.id,
            user_id=current_user.id,
            company_id=current_user.company_id,
            details=audit_details
        )

        return user
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@router.delete("/{user_id}", response_model=schemas.User)
async def delete_user(
    *,
    db: AsyncSession = Depends(get_db),
    user_id: UUID,
    current_user: User = Depends(PermissionChecker("manage_users")),
) -> Any:
    """
    Delete a user.
    """
    # Prevent self-deletion
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Users cannot delete themselves")

    query = select(User).where(
        User.id == user_id,
        User.company_id == current_user.company_id,
        User.is_superuser.is_(False),
    )
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    _require_manageable_user(user, current_user)
    await db.delete(user)
    await db.commit()
    
    # Log Activity
    await log_activity(
        db,
        action="DELETE",
        entity_type="User",
        entity_id=user_id,
        user_id=current_user.id,
        company_id=current_user.company_id
    )
    
    return user

@router.post("/{user_id}/recovery-email", response_model=Any)
async def send_recovery_email(
    *,
    db: AsyncSession = Depends(get_db),
    user_id: UUID,
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Send password recovery email to a specific user (Admin only).
    """
    # Check permissions (Super Admin or Company Admin)
    permission_checker = PermissionChecker("manage_users")
    permission_checker(current_user)
    
    query = select(User).where(User.id == user_id)
    if not current_user.is_superuser:
        query = query.where(User.company_id == current_user.company_id)
    query = query.where(User.is_superuser.is_(False))
        
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    _require_manageable_user(user, current_user)

    # Generate Reset Token
    from app.services.email import EmailService
    from datetime import timedelta
    from app.core import auth
    from app.core.config import settings

    access_token_expires = timedelta(hours=1)
    reset_token = auth.create_access_token(
        data={"sub": user.email, "type": "reset"},
        expires_delta=access_token_expires
    )
    
    try:
        await EmailService.send_reset_password_email(user.email, reset_token)
    except Exception as e:
        # Log error but don't crash if SMTP is not configured
        import logging
        logger = logging.getLogger(__name__)
        logger.warning(f"Failed to send recovery email: {e}")
        if settings.ENVIRONMENT == "production":
             raise HTTPException(status_code=500, detail="Failed to send email")
    
    # Log Activity
    await log_activity(
        db,
        action="UPDATE",
        entity_type="User",
        entity_id=user.id,
        user_id=current_user.id,
        company_id=current_user.company_id,
        details={"action": "password_recovery_email"}
    )
    
    return {"message": "Recovery email sent successfully"}
