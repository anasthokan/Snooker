"""
Public QR play flow and staff booking list.
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.dependencies import RequireCashier, get_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.common import SuccessResponse
from app.services.table_booking_service import (
    create_booking,
    get_booking_state,
    get_club_tables,
    get_table_slots,
    list_today_bookings,
    resolve_tenant_key,
    resolve_unit_key,
    start_booking,
    stop_booking,
)

router = APIRouter(tags=["Table Play"])


class BookTableRequest(BaseModel):
    player_name: str = Field(min_length=2, max_length=255)
    player_mobile: str = Field(min_length=8, max_length=50)
    slot_start: str | None = None
    start_now: bool = False


@router.get("/public/play/session/{token}", response_model=SuccessResponse[dict])
def public_booking_state(token: str, db: Session = Depends(get_db)):
    try:
        data = get_booking_state(db, token)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    return SuccessResponse(data=data, message="OK")


@router.post("/public/play/session/{token}/start", response_model=SuccessResponse[dict])
def public_start_booking(token: str, db: Session = Depends(get_db)):
    try:
        data = start_booking(db, token)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Timer started")


@router.post("/public/play/session/{token}/stop", response_model=SuccessResponse[dict])
def public_stop_booking(token: str, db: Session = Depends(get_db)):
    try:
        data = stop_booking(db, token)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Bill ready")


@router.get("/public/play/{club_key}", response_model=SuccessResponse[dict])
def public_club_tables(club_key: str, db: Session = Depends(get_db)):
    try:
        tenant = resolve_tenant_key(db, club_key)
        data = get_club_tables(db, tenant.id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    return SuccessResponse(data=data, message="OK")


@router.get("/public/play/{club_key}/tables/{table_key}", response_model=SuccessResponse[dict])
def public_table_slots(club_key: str, table_key: str, db: Session = Depends(get_db)):
    try:
        tenant = resolve_tenant_key(db, club_key)
        unit, _game_type = resolve_unit_key(db, tenant.id, table_key)
        data = get_table_slots(db, tenant.id, unit.id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    return SuccessResponse(data=data, message="OK")


@router.post("/public/play/{club_key}/tables/{table_key}/book", response_model=SuccessResponse[dict], status_code=201)
def public_book_table(
    club_key: str,
    table_key: str,
    body: BookTableRequest,
    db: Session = Depends(get_db),
):
    try:
        tenant = resolve_tenant_key(db, club_key)
        unit, _game_type = resolve_unit_key(db, tenant.id, table_key)
        data = create_booking(
            db,
            tenant.id,
            unit.id,
            body.player_name,
            body.player_mobile,
            body.slot_start,
            start_now=body.start_now,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Table booked")


@router.get("/play/bookings", response_model=SuccessResponse[list[dict]], dependencies=[RequireCashier])
def staff_today_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return SuccessResponse(data=list_today_bookings(db, current_user.tenant_id), message="OK")
