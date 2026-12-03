"""
Auth routes: register, login, refresh token.
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from app.db.session import get_db
from app.models.models import User, UserRole
from app.schemas.schemas import (
    OfficerCreate, UserCreate, UserLogin, TokenResponse, UserOut, UserRegistrationOut,
)
from app.core.security import (
    hash_password, verify_password,
    create_access_token, create_refresh_token, decode_token,
    get_current_user_payload, require_admin,
)

router = APIRouter(prefix="/auth", tags=["auth"])


async def _ensure_account_is_unique(
    db: AsyncSession,
    email: str,
    phone: str | None,
) -> None:
    conditions = [User.email == email]
    if phone:
        conditions.append(User.phone == phone)
    result = await db.execute(select(User).where(or_(*conditions)))
    if result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Email or phone already registered")


async def _email_is_registered(db: AsyncSession, email: str) -> bool:
    result = await db.execute(select(User.id).where(User.email == email).limit(1))
    return result.scalar_one_or_none() is not None


async def _phone_is_registered(db: AsyncSession, phone: str) -> bool:
    result = await db.execute(select(User.id).where(User.phone == phone).limit(1))
    return result.scalar_one_or_none() is not None


@router.post("/register", response_model=UserRegistrationOut, status_code=201)
async def register(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    if payload.role != UserRole.citizen.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Public registration is limited to citizen accounts",
        )

    if await _email_is_registered(db, payload.email):
        raise HTTPException(status_code=409, detail="Email already registered")

    phone_saved = payload.phone is None or not await _phone_is_registered(db, payload.phone)

    user = User(
        email=payload.email,
        phone=payload.phone if phone_saved else None,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
        role=payload.role,
        ward=payload.ward,
        preferred_language=payload.preferred_language,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        if await _email_is_registered(db, payload.email):
            raise HTTPException(status_code=409, detail="Email already registered") from exc
        if payload.phone is None or not await _phone_is_registered(db, payload.phone):
            raise HTTPException(
                status_code=409,
                detail="Could not create account. Please try again.",
            ) from exc

        phone_saved = False
        user = User(
            email=payload.email,
            phone=None,
            full_name=payload.full_name,
            hashed_password=hash_password(payload.password),
            role=UserRole.citizen,
            ward=payload.ward,
            preferred_language=payload.preferred_language,
        )
        db.add(user)
        try:
            await db.flush()
        except IntegrityError as retry_exc:
            await db.rollback()
            raise HTTPException(status_code=409, detail="Email already registered") from retry_exc

    return UserRegistrationOut(
        **UserOut.model_validate(user).model_dump(),
        phone_saved=phone_saved,
    )


@router.post("/officers", response_model=UserOut, status_code=201)
async def create_officer(
    payload: OfficerCreate,
    db: AsyncSession = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    await _ensure_account_is_unique(db, payload.email, payload.phone)

    officer = User(
        email=payload.email,
        phone=payload.phone,
        full_name=payload.full_name,
        hashed_password=hash_password(payload.password),
        role=UserRole.officer,
        ward=payload.ward,
        preferred_language=payload.preferred_language,
    )
    db.add(officer)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Email or phone already registered",
        ) from exc
    return officer


@router.post("/login", response_model=TokenResponse)
async def login(payload: UserLogin, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == payload.email))
    user = result.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account disabled")

    token_data = {"sub": str(user.id), "role": user.role.value, "email": user.email}
    return TokenResponse(
        access_token=create_access_token(token_data),
        refresh_token=create_refresh_token(token_data),
        user_id=user.id,
        role=user.role.value,
        full_name=user.full_name,
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh(request: Request, db: AsyncSession = Depends(get_db)):
    body = await request.json()
    refresh_token = body.get("refresh_token")
    if not refresh_token:
        raise HTTPException(status_code=400, detail="refresh_token required")

    payload = decode_token(refresh_token)
    if payload.get("type") != "refresh":
        raise HTTPException(status_code=400, detail="Not a refresh token")

    result = await db.execute(select(User).where(User.id == int(payload["sub"])))
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or disabled")

    token_data = {"sub": str(user.id), "role": user.role.value, "email": user.email}
    return TokenResponse(
        access_token=create_access_token(token_data),
        refresh_token=create_refresh_token(token_data),
        user_id=user.id,
        role=user.role.value,
        full_name=user.full_name,
    )


@router.get("/me", response_model=UserOut)
async def get_me(
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).where(User.id == int(payload["sub"])))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user


@router.get("/officers", response_model=list[UserOut])
async def list_officers(
    db: AsyncSession = Depends(get_db),
    admin: dict = Depends(require_admin),
):
    """Return active officers for admin assignment and management."""
    result = await db.execute(
        select(User)
        .where(User.role == UserRole.officer, User.is_active == True)
        .order_by(User.full_name)
    )
    return result.scalars().all()
