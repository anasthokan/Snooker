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
    add_play_order,
    create_booking,
    get_booking_state,
    get_club_tables,
    get_table_slots,
    list_play_products,
    list_today_bookings,
    resolve_tenant_key,
    resolve_unit_key,
    set_session_split_player_count,
    set_split_player_count,
    start_booking,
    stop_booking,
)

router = APIRouter(tags=["Table Play"])


class BookTableRequest(BaseModel):
    player_name: str = Field(min_length=2, max_length=255)
    player_mobile: str = Field(min_length=8, max_length=50)
    slot_start: str | None = None
    start_now: bool = False


class PlayOrderRequest(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1, le=20)
    player_name: str | None = Field(default=None, max_length=255)


class PlaySplitRequest(BaseModel):
    player_count: int = Field(ge=1, le=20)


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


@router.post("/public/play/session/{token}/split", response_model=SuccessResponse[dict])
def public_split_booking(token: str, body: PlaySplitRequest, db: Session = Depends(get_db)):
    try:
        data = set_split_player_count(db, token, body.player_count)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Per head cost ready")


@router.get("/public/play/session/{token}/canteen", response_model=SuccessResponse[list[dict]])
def public_play_canteen(token: str, db: Session = Depends(get_db)):
    try:
        data = list_play_products(db, token)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    return SuccessResponse(data=data, message="OK")


@router.post("/public/play/session/{token}/canteen", response_model=SuccessResponse[dict], status_code=201)
def public_play_add_order(token: str, body: PlayOrderRequest, db: Session = Depends(get_db)):
    try:
        data = add_play_order(db, token, body.product_id, body.quantity, body.player_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Order added")


@router.delete("/public/play/session/{token}/canteen/{order_id}", response_model=SuccessResponse[dict])
def public_play_delete_order(token: str, order_id: int, db: Session = Depends(get_db)):
    raise HTTPException(status_code=403, detail="Only the cashier can remove canteen items")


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
            start_now=True if body.start_now or not body.slot_start else body.start_now,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    started = bool(data.get("status") == "started")
    return SuccessResponse(data=data, message="Timer started" if started else "Table booked")


@router.get("/play/bookings", response_model=SuccessResponse[list[dict]], dependencies=[RequireCashier])
def staff_today_bookings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return SuccessResponse(data=list_today_bookings(db, current_user.tenant_id), message="OK")


@router.post("/play/sessions/{session_id}/split", response_model=SuccessResponse[dict], dependencies=[RequireCashier])
def staff_split_session(
    session_id: int,
    body: PlaySplitRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        data = set_session_split_player_count(db, session_id, current_user.tenant_id, body.player_count)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return SuccessResponse(data=data, message="Per head cost saved")
