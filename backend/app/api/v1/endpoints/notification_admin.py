from typing import Any, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, or_, select
from uuid import UUID, uuid4

from app.core.database import get_db
from app.core import auth
from app.models.user import User
from app.models.notification import Notification
from app.models.notification_template import NotificationTemplate
from app.models.audit import AuditLog
from app.core.audit import log_activity
from app.schemas import notification_template as schemas
from app.schemas.notification import NotificationType

router = APIRouter()


def _eligible_manual_notification_user_filter():
    return (
        User.is_active.is_(True),
        or_(User.role_id.is_not(None), User.is_superuser.is_(True)),
    )


def _require_platform_admin(current_user: User) -> None:
    if not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not enough permissions")


@router.get("/recipients/count", response_model=dict)
async def count_manual_notification_recipients(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """Return the eligible platform-wide recipient count without exposing user data."""
    _require_platform_admin(current_user)
    count = await db.scalar(select(func.count(User.id)).where(*_eligible_manual_notification_user_filter()))
    return {"count": int(count or 0)}


@router.get("/history", response_model=list[dict])
async def read_manual_notification_history(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """Show recent individual and platform-wide manual notification sends."""
    _require_platform_admin(current_user)
    result = await db.execute(
        select(AuditLog)
        .where(AuditLog.entity_type == "ManualNotification")
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(50)
    )
    return [
        {"id": str(row.id), "created_at": row.created_at, **(row.details or {})}
        for row in result.scalars().all()
    ]

@router.get("/templates", response_model=List[schemas.NotificationTemplate])
async def read_templates(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    List all notification templates (Super Admin).
    """
    _require_platform_admin(current_user)
        
    result = await db.execute(select(NotificationTemplate))
    return result.scalars().all()

@router.post("/templates", response_model=schemas.NotificationTemplate)
async def create_template(
    *,
    db: AsyncSession = Depends(get_db),
    template_in: schemas.NotificationTemplateCreate,
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Create a new notification template (Super Admin).
    """
    if not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not enough permissions")
        
    # Check if code exists
    result = await db.execute(select(NotificationTemplate).where(NotificationTemplate.code == template_in.code))
    if result.scalars().first():
        raise HTTPException(status_code=400, detail="Template with this code already exists")
        
    template = NotificationTemplate(**template_in.model_dump())
    db.add(template)
    await db.commit()
    await db.refresh(template)
    return template

@router.put("/templates/{id}", response_model=schemas.NotificationTemplate)
async def update_template(
    *,
    db: AsyncSession = Depends(get_db),
    id: UUID,
    template_in: schemas.NotificationTemplateUpdate,
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Update a notification template.
    """
    if not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not enough permissions")
        
    result = await db.execute(select(NotificationTemplate).where(NotificationTemplate.id == id))
    template = result.scalars().first()
    
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
        
    update_data = template_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(template, field, value)
        
    db.add(template)
    await db.commit()
    await db.refresh(template)
    return template

@router.post("/send", response_model=dict)
async def send_manual_notification(
    *,
    db: AsyncSession = Depends(get_db),
    notification_in: schemas.ManualNotification,
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Send a manual notification to one or all users.
    """
    _require_platform_admin(current_user)
        
    target_users = []
    
    if notification_in.target_all:
        # Broadcast to all users in the system
        result = await db.execute(
            select(User).where(*_eligible_manual_notification_user_filter())
        )
        target_users = result.scalars().all()
    elif notification_in.user_id:
        result = await db.execute(
            select(User).where(
                User.id == notification_in.user_id,
                *_eligible_manual_notification_user_filter(),
            )
        )
        user = result.scalars().first()
        if user:
            target_users = [user]
    else:
        raise HTTPException(status_code=400, detail="Must specify user_id or target_all=True")
        
    if not notification_in.target_all and not target_users:
        raise HTTPException(status_code=404, detail="El usuario no está disponible para recibir notificaciones")

    count = 0
    for user in target_users:
        if not user.id: continue # Should not happen
        
        notif = Notification(
            user_id=user.id,
            type=notification_in.type,
            title=notification_in.title,
            message=notification_in.message,
            link=notification_in.link
        )
        db.add(notif)
        count += 1
        
    target_name = "Toda la plataforma"
    if not notification_in.target_all:
        target = target_users[0]
        target_name = target.full_name or target.email

    await log_activity(
        db,
        action="SEND",
        entity_type="ManualNotification",
        entity_id=str(uuid4()),
        user_id=str(current_user.id),
        company_id=None,
        details={
            "target_all": notification_in.target_all,
            "target_name": target_name,
            "target_count": count,
            "title": notification_in.title,
            "message": notification_in.message,
            "type": notification_in.type,
            "link": notification_in.link,
        },
    )
    await db.commit()

    recipients = "destinatario activo" if count == 1 else "destinatarios activos"
    return {"message": f"Aviso guardado para {count} {recipients}", "target_count": count}
