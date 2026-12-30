"""
QR table booking: slots, player self-start, stop, and bill.
"""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, time, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models.game_type import GameType
from app.models.game_unit import GameUnit
from app.models.order import PlayerOrder
from app.models.product import Product
from app.models.session import Session as SessionModel
from app.models.session import SessionPlayer
from app.models.table_booking import TableBooking
from app.models.tenant import Tenant
from app.services.billing_service_1 import PLAY_VAT_PERCENT, calculate_bill, split_bill_amount
from app.services.order_service import create_order, delete_order, merge_duplicate_orders
from app.services.product_service import list_products
from app.services.session_engine import (
    add_player_to_session,
    compute_duration_seconds,
    end_session,
    start_session_with_players,
)

OPEN_HOUR = 10
CLOSE_HOUR = 23
ACTIVE_SESSION = ("active", "paused")
ACTIVE_BOOKING = ("booked", "started")
START_EARLY_MINUTES = 10
# CityMall hours follow Saudi Arabia (UTC+3, no daylight saving).
try:
    CLUB_TZ = ZoneInfo("Asia/Riyadh")
except Exception:
    CLUB_TZ = timezone(timedelta(hours=3))


def _now() -> datetime:
    return datetime.now(CLUB_TZ)


def _as_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc).astimezone(CLUB_TZ)
    return dt.astimezone(CLUB_TZ)


def _hour_rate(unit: GameUnit, when: datetime | None = None) -> Decimal:
    when = when or _now()
    if when.weekday() >= 5:
        return Decimal(str(unit.weekend_price))
    return Decimal(str(unit.weekday_price))


def _table_label(game_type: GameType, unit: GameUnit) -> str:
    unit_name = (unit.unit_name or "").strip()
    type_name = (game_type.name or "").strip()
    if type_name.lower() in unit_name.lower():
        return unit_name
    return f"{type_name} {unit_name}".strip()


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (value or "").strip().lower()).strip("_")
    return slug


def club_slug(tenant: Tenant) -> str:
    return slugify(tenant.name) or f"club_{tenant.id}"


def _get_tenant(db: Session, tenant_id: int) -> Tenant:
    tenant = db.query(Tenant).filter(Tenant.id == tenant_id, Tenant.status == "active").first()
    if not tenant:
        raise ValueError("Club not found")
    return tenant


def resolve_tenant_key(db: Session, club_key: str) -> Tenant:
    key = (club_key or "").strip()
    if not key or key.lower() == "session":
        raise ValueError("Club not found")
    if key.isdigit():
        return _get_tenant(db, int(key))
    wanted = slugify(key)
    matches = [
        tenant
        for tenant in db.query(Tenant).filter(Tenant.status == "active").all()
        if club_slug(tenant) == wanted
    ]
    if len(matches) == 1:
        return matches[0]
    raise ValueError("Club not found")


def _club_units_and_types(db: Session, tenant_id: int) -> tuple[list[GameUnit], dict[int, GameType]]:
    game_types = {
        gt.id: gt
        for gt in db.query(GameType)
        .filter(GameType.tenant_id == tenant_id, GameType.status == "active")
        .all()
    }
    units = (
        db.query(GameUnit)
        .filter(GameUnit.tenant_id == tenant_id, GameUnit.status != "disabled")
        .order_by(GameUnit.id)
        .all()
    )
    return units, game_types


def table_slug(unit: GameUnit, game_type: GameType, units: list[GameUnit]) -> str:
    base = slugify(unit.unit_name) or f"table_{unit.id}"
    same_name = [other for other in units if (slugify(other.unit_name) or f"table_{other.id}") == base]
    if len(same_name) <= 1:
        return base
    typed = slugify(f"{game_type.name} {unit.unit_name}")
    return typed or f"table_{unit.id}"


def resolve_unit_key(db: Session, tenant_id: int, table_key: str) -> tuple[GameUnit, GameType]:
    key = (table_key or "").strip()
    if not key:
        raise ValueError("Table not found")
    if key.isdigit():
        return _get_unit(db, tenant_id, int(key))
    wanted = slugify(key)
    units, game_types = _club_units_and_types(db, tenant_id)
    matches: list[tuple[GameUnit, GameType]] = []
    for unit in units:
        game_type = game_types.get(unit.game_type_id)
        if not game_type:
            continue
        aliases = {
            table_slug(unit, game_type, units),
            slugify(unit.unit_name),
            slugify(_table_label(game_type, unit)),
            slugify(f"{game_type.name} {unit.unit_name}"),
        }
        if wanted in aliases:
            matches.append((unit, game_type))
    unique_ids = {unit.id for unit, _ in matches}
    if len(unique_ids) == 1:
        return matches[0]
    raise ValueError("Table not found")


def _get_unit(db: Session, tenant_id: int, unit_id: int) -> tuple[GameUnit, GameType]:
    unit = (
        db.query(GameUnit)
        .filter(GameUnit.id == unit_id, GameUnit.tenant_id == tenant_id)
        .first()
    )
    if not unit or (unit.status or "").lower() == "disabled":
        raise ValueError("Table not found")
    game_type = (
        db.query(GameType)
        .filter(GameType.id == unit.game_type_id, GameType.tenant_id == tenant_id)
        .first()
    )
    if not game_type or game_type.status != "active":
        raise ValueError("Table not found")
    return unit, game_type


def _active_session(db: Session, tenant_id: int, unit_id: int) -> SessionModel | None:
    return (
        db.query(SessionModel)
        .filter(
            SessionModel.tenant_id == tenant_id,
            SessionModel.game_unit_id == unit_id,
            SessionModel.status.in_(ACTIVE_SESSION),
        )
        .first()
    )


def _bookings_for_day(db: Session, tenant_id: int, unit_id: int, day: datetime) -> list[TableBooking]:
    start = datetime.combine(day.date(), time.min, tzinfo=day.tzinfo)
    end = start + timedelta(days=1)
    return (
        db.query(TableBooking)
        .filter(
            TableBooking.tenant_id == tenant_id,
            TableBooking.game_unit_id == unit_id,
            TableBooking.status.in_(ACTIVE_BOOKING),
            TableBooking.slot_start >= start,
            TableBooking.slot_start < end,
        )
        .all()
    )


def _slot_taken(bookings: list[TableBooking], slot_start: datetime, slot_end: datetime) -> bool:
    for booking in bookings:
        b_start = _as_aware(booking.slot_start)
        b_end = _as_aware(booking.slot_end)
        if b_start < slot_end and b_end > slot_start:
            return True
    return False


def get_club_tables(db: Session, tenant_id: int) -> dict:
    tenant = _get_tenant(db, tenant_id)
    units, game_types = _club_units_and_types(db, tenant_id)
    tables = []
    now = _now()
    for unit in units:
        gt = game_types.get(unit.game_type_id)
        if not gt:
            continue
        session = _active_session(db, tenant_id, unit.id)
        status = "available"
        if (unit.status or "").lower() == "maintenance":
            status = "maintenance"
        elif session:
            status = "paused" if session.status == "paused" or session.paused_at else "occupied"
        tables.append(
            {
                "unit_id": unit.id,
                "game_type_id": gt.id,
                "game_type_name": gt.name,
                "unit_name": unit.unit_name,
                "label": _table_label(gt, unit),
                "table_slug": table_slug(unit, gt, units),
                "hourly_rate": float(_hour_rate(unit, now)),
                "status": status,
            }
        )
    return {
        "tenant_id": tenant.id,
        "tenant_name": tenant.name,
        "club_slug": club_slug(tenant),
        "tables": tables,
    }


def get_table_slots(db: Session, tenant_id: int, unit_id: int) -> dict:
    tenant = _get_tenant(db, tenant_id)
    unit, game_type = _get_unit(db, tenant_id, unit_id)
    now = _now()
    session = _active_session(db, tenant_id, unit.id)
    bookings = _bookings_for_day(db, tenant_id, unit.id, now)
    slots = []
    for hour in range(OPEN_HOUR, CLOSE_HOUR):
        slot_start = datetime.combine(now.date(), time(hour, 0), tzinfo=now.tzinfo)
        slot_end = slot_start + timedelta(hours=1)
        available = True
        reason = None
        if (unit.status or "").lower() == "maintenance":
            available = False
            reason = "maintenance"
        elif slot_end <= now:
            available = False
            reason = "past"
        elif _slot_taken(bookings, slot_start, slot_end):
            available = False
            reason = "booked"
        elif session and slot_start <= now < slot_end:
            available = False
            reason = "occupied"
        slots.append(
            {
                "slot_start": slot_start.isoformat(),
                "slot_end": slot_end.isoformat(),
                "label": slot_start.strftime("%H:%M"),
                "available": available,
                "reason": reason,
            }
        )
    can_start_now = (
        (unit.status or "").lower() != "maintenance"
        and session is None
        and not _slot_taken(bookings, now, now + timedelta(minutes=1))
    )
    units, _game_types = _club_units_and_types(db, tenant_id)
    return {
        "tenant_id": tenant.id,
        "tenant_name": tenant.name,
        "club_slug": club_slug(tenant),
        "unit_id": unit.id,
        "game_type_id": game_type.id,
        "game_type_name": game_type.name,
        "unit_name": unit.unit_name,
        "label": _table_label(game_type, unit),
        "table_slug": table_slug(unit, game_type, units),
        "hourly_rate": float(_hour_rate(unit, now)),
        "status": "maintenance"
        if (unit.status or "").lower() == "maintenance"
        else ("occupied" if session else "available"),
        "can_start_now": can_start_now,
        "slots": slots,
    }


def create_booking(
    db: Session,
    tenant_id: int,
    unit_id: int,
    player_name: str,
    player_mobile: str,
    slot_start_raw: str | None,
    start_now: bool = False,
) -> dict:
    _get_tenant(db, tenant_id)
    unit, game_type = _get_unit(db, tenant_id, unit_id)
    name = (player_name or "").strip()
    mobile = "".join(ch for ch in (player_mobile or "") if ch.isdigit() or ch == "+")
    if len(name) < 2:
        raise ValueError("Enter your name")
    if len("".join(ch for ch in mobile if ch.isdigit())) < 8:
        raise ValueError("Enter a valid phone number")
    if (unit.status or "").lower() == "maintenance":
        raise ValueError("This table is under maintenance")

    now = _now()
    if start_now or not slot_start_raw:
        slot_start = now.replace(minute=0, second=0, microsecond=0)
        if slot_start < now.replace(hour=OPEN_HOUR, minute=0, second=0, microsecond=0):
            slot_start = now.replace(hour=OPEN_HOUR, minute=0, second=0, microsecond=0)
        slot_end = slot_start + timedelta(hours=1)
        start_now = True
    else:
        try:
            slot_start = _as_aware(datetime.fromisoformat(slot_start_raw.replace("Z", "+00:00")))
        except ValueError as exc:
            raise ValueError("Invalid time slot") from exc
        slot_start = slot_start.replace(minute=0, second=0, microsecond=0)
        slot_end = slot_start + timedelta(hours=1)
        if slot_start.hour < OPEN_HOUR or slot_start.hour >= CLOSE_HOUR:
            raise ValueError("That time is outside club hours")
        if slot_end <= now:
            raise ValueError("That time has already passed")

    session = _active_session(db, tenant_id, unit.id)
    if session and (start_now or slot_start <= now < slot_end):
        raise ValueError("This table is already in use")

    bookings = _bookings_for_day(db, tenant_id, unit.id, slot_start)
    if _slot_taken(bookings, slot_start, slot_end):
        raise ValueError("That time is already booked")

    booking = TableBooking(
        tenant_id=tenant_id,
        token=secrets.token_urlsafe(18),
        game_type_id=game_type.id,
        game_unit_id=unit.id,
        player_name=name,
        player_mobile=mobile,
        slot_start=slot_start,
        slot_end=slot_end,
        status="booked",
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    # Walk-in QR play: start the timer as soon as the player confirms.
    if start_now:
        return start_booking(db, booking.token)
    return get_booking_state(db, booking.token)


def _booking_by_token(db: Session, token: str) -> TableBooking:
    booking = db.query(TableBooking).filter(TableBooking.token == token).first()
    if not booking:
        raise ValueError("Booking not found")
    return booking


def _can_start(booking: TableBooking, session: SessionModel | None) -> bool:
    if booking.status != "booked":
        return False
    if session is not None:
        return False
    now = _now()
    slot_start = _as_aware(booking.slot_start)
    slot_end = _as_aware(booking.slot_end)
    if now >= slot_end:
        return False
    return now >= slot_start - timedelta(minutes=START_EARLY_MINUTES)


def get_booking_state(db: Session, token: str) -> dict:
    booking = _booking_by_token(db, token)
    tenant = db.query(Tenant).filter(Tenant.id == booking.tenant_id).first()
    unit, game_type = _get_unit(db, booking.tenant_id, booking.game_unit_id)
    session = None
    if booking.session_id:
        session = db.query(SessionModel).filter(SessionModel.id == booking.session_id).first()
    live_session = session if session and session.status in ACTIVE_SESSION else _active_session(
        db, booking.tenant_id, booking.game_unit_id
    )
    duration_seconds = 0
    game_charge = Decimal("0")
    rate = _hour_rate(unit, _as_aware(booking.slot_start))
    if session and getattr(session, "hourly_rate_override", None) is not None:
        rate = Decimal(str(session.hourly_rate_override))
    bill = None
    if session:
        duration_seconds = compute_duration_seconds(session)
        hours = Decimal(duration_seconds) / Decimal("3600")
        game_charge = (hours * rate).quantize(Decimal("0.01"))
        if session.status == "ended":
            bill = calculate_bill(db, session.id, booking.tenant_id, vat_percent=PLAY_VAT_PERCENT)
            game_charge = Decimal(str(bill["game_charge"]))
            duration_seconds = int(bill["duration_seconds"])
            rate = Decimal(str(bill["rate_used"]))

    started_at = session.start_time.isoformat() if session and session.start_time else None
    ended_at = session.end_time.isoformat() if session and session.end_time else None
    orders = _play_orders(db, session) if session else []
    canteen_charge = float(bill["canteen_charge"]) if bill else round(sum(item["line_total"] for item in orders), 2)
    if session and session.status != "ended":
        game_charge = (Decimal(duration_seconds) / Decimal("3600") * rate).quantize(Decimal("0.01"))
    return {
        "token": booking.token,
        "status": booking.status,
        "tenant_id": booking.tenant_id,
        "tenant_name": tenant.name if tenant else "Club",
        "unit_id": unit.id,
        "label": _table_label(game_type, unit),
        "game_type_name": game_type.name,
        "player_name": booking.player_name,
        "player_mobile": booking.player_mobile,
        "players": [
            {"id": p.id, "name": p.name}
            for p in ((session.players if session else None) or [])
        ],
        "slot_start": _as_aware(booking.slot_start).isoformat(),
        "slot_end": _as_aware(booking.slot_end).isoformat(),
        "slot_label": _as_aware(booking.slot_start).strftime("%H:%M"),
        "hourly_rate": float(rate),
        "can_start": _can_start(booking, live_session if booking.status == "booked" else None),
        "session_id": session.id if session else None,
        "session_status": session.status if session else None,
        "started_at": started_at,
        "ended_at": ended_at,
        "duration_seconds": duration_seconds,
        "paused_seconds": int(session.paused_seconds or 0) if session else 0,
        "paused_at": session.paused_at.isoformat() if session and session.paused_at else None,
        "game_charge": float(game_charge),
        "canteen_charge": canteen_charge,
        "orders": orders,
        "paused": bool(session and (session.status == "paused" or session.paused_at)),
        "vat_percent": float(PLAY_VAT_PERCENT),
        "vat_amount": float(bill["vat_amount"]) if bill else float(((game_charge + Decimal(str(canteen_charge))) * PLAY_VAT_PERCENT / Decimal("100")).quantize(Decimal("0.01"))),
        "subtotal": float(bill["subtotal"]) if bill else float(game_charge) + canteen_charge,
        "split_player_count": int(session.split_player_count) if session and session.split_player_count else None,
        **_split_fields(
            float(bill["total"]) if bill else float(
                (
                    game_charge
                    + Decimal(str(canteen_charge))
                    + ((game_charge + Decimal(str(canteen_charge))) * PLAY_VAT_PERCENT / Decimal("100"))
                ).quantize(Decimal("0.01"))
            ),
            session.split_player_count if session else None,
        ),
        "bill": None
        if not bill
        else {
            "start": started_at,
            "stop": ended_at,
            "duration_seconds": duration_seconds,
            "hourly_rate": float(bill["rate_used"]),
            "game_charge": float(bill["game_charge"]),
            "canteen_charge": float(bill["canteen_charge"]),
            "subtotal": float(bill["subtotal"]),
            "vat_percent": float(bill["vat_percent"]),
            "vat_amount": float(bill["vat_amount"]),
            "total": float(bill["total"]),
            "orders": orders,
            "split_player_count": int(session.split_player_count) if session and session.split_player_count else None,
            **_split_fields(float(bill["total"]), session.split_player_count if session else None),
        },
    }


def _split_fields(total: float, player_count: int | None) -> dict:
    split = split_bill_amount(total, player_count)
    if not split:
        return {
            "per_head_cost": None,
            "per_head_low": None,
            "per_head_high": None,
            "players_paying_low": None,
            "players_paying_high": None,
        }
    return split


def set_split_player_count(db: Session, token: str, player_count: int) -> dict:
    booking = _booking_by_token(db, token)
    if booking.status != "completed" or not booking.session_id:
        raise ValueError("Stop the table before splitting the bill")
    if player_count < 1 or player_count > 20:
        raise ValueError("Enter how many players played, from 1 to 20")
    session = db.query(SessionModel).filter(SessionModel.id == booking.session_id).first()
    if not session:
        raise ValueError("Session not found")
    session.split_player_count = player_count
    db.commit()
    return get_booking_state(db, token)


def set_session_split_player_count(db: Session, session_id: int, tenant_id: int, player_count: int) -> dict:
    if player_count < 1 or player_count > 20:
        raise ValueError("Enter how many players played, from 1 to 20")
    session = db.query(SessionModel).filter(SessionModel.id == session_id, SessionModel.tenant_id == tenant_id).first()
    if not session:
        raise ValueError("Session not found")
    session.split_player_count = player_count
    db.commit()
    return {
        "session_id": session.id,
        "split_player_count": player_count,
    }


def start_booking(db: Session, token: str) -> dict:
    booking = _booking_by_token(db, token)
    if booking.status == "started" and booking.session_id:
        return get_booking_state(db, token)
    if booking.status != "booked":
        raise ValueError("This booking cannot be started")
    session = _active_session(db, booking.tenant_id, booking.game_unit_id)
    if session is not None:
        raise ValueError("This table is already in use")
    started = start_session_with_players(
        db,
        booking.tenant_id,
        booking.game_type_id,
        booking.game_unit_id,
        [{"name": booking.player_name, "mobile": booking.player_mobile}],
    )
    booking.session_id = started.id
    booking.status = "started"
    db.commit()
    return get_booking_state(db, token)


def _play_orders(db: Session, session: SessionModel) -> list[dict]:
    merge_duplicate_orders(db, session.id)
    players = {p.id: p.name for p in (session.players or [])}
    products = {
        p.id: p.name
        for p in db.query(Product).filter(Product.tenant_id == session.tenant_id).all()
    }
    rows = []
    order_rows = db.query(PlayerOrder).filter(PlayerOrder.session_id == session.id).all()
    for order in order_rows:
        player_name = players.get(order.player_id) or "Player"
        product_name = products.get(order.product_id) or "Item"
        qty = int(order.quantity or 1)
        label = f"{product_name} {player_name}"
        if qty > 1:
            label = f"{label} × {qty}"
        rows.append(
            {
                "id": order.id,
                "player_id": order.player_id,
                "player_name": player_name,
                "product_id": order.product_id,
                "product_name": product_name,
                "quantity": qty,
                "price": float(order.price),
                "line_total": float((order.price * order.quantity).quantize(Decimal("0.01"))),
                "label": label,
            }
        )
    return rows


def _booking_session_for_canteen(db: Session, token: str) -> tuple[TableBooking, SessionModel, SessionPlayer]:
    booking = _booking_by_token(db, token)
    if booking.status != "started" or not booking.session_id:
        raise ValueError("Start playing before ordering from the canteen")
    session = db.query(SessionModel).filter(SessionModel.id == booking.session_id).first()
    if not session or session.status == "ended":
        raise ValueError("This table session has ended")
    player = (
        db.query(SessionPlayer)
        .filter(SessionPlayer.session_id == session.id)
        .order_by(SessionPlayer.id.asc())
        .first()
    )
    if not player:
        raise ValueError("Player not found")
    return booking, session, player


def list_play_products(db: Session, token: str) -> list[dict]:
    booking = _booking_by_token(db, token)
    items = list_products(db, booking.tenant_id, limit=200)
    return [
        {
            "id": p.id,
            "name": p.name,
            "price": float(p.price),
            "category": p.category or "Canteen",
            "status": p.status,
        }
        for p in items
        if (p.status or "").lower() == "active"
    ]


def _player_for_canteen_name(db: Session, session: SessionModel, tenant_id: int, guest_name: str | None) -> SessionPlayer:
    name = (guest_name or "").strip()
    if len(name) < 2:
        raise ValueError("Enter the name of the person ordering")
    existing = (
        db.query(SessionPlayer)
        .filter(SessionPlayer.session_id == session.id)
        .all()
    )
    for player in existing:
        if (player.name or "").strip().lower() == name.lower():
            return player
    return add_player_to_session(db, session.id, tenant_id, name=name)


def add_play_order(
    db: Session,
    token: str,
    product_id: int,
    quantity: int = 1,
    player_name: str | None = None,
) -> dict:
    booking, session, default_player = _booking_session_for_canteen(db, token)
    if quantity < 1:
        raise ValueError("Quantity must be at least 1")
    player = _player_for_canteen_name(
        db,
        session,
        booking.tenant_id,
        player_name or default_player.name,
    )
    create_order(
        db,
        session.id,
        player.id,
        product_id,
        quantity,
        tenant_id=booking.tenant_id,
    )
    return get_booking_state(db, token)


def delete_play_order(db: Session, token: str, order_id: int) -> dict:
    raise ValueError("Only the cashier can remove canteen items")


def stop_booking(db: Session, token: str) -> dict:
    booking = _booking_by_token(db, token)
    if booking.status == "completed" and booking.session_id:
        return get_booking_state(db, token)
    if booking.status != "started" or not booking.session_id:
        raise ValueError("Start the table before stopping")
    session = db.query(SessionModel).filter(SessionModel.id == booking.session_id).first()
    if not session:
        raise ValueError("Session not found")
    if session.status != "ended":
        end_session(db, session.id, booking.tenant_id)
        bill = calculate_bill(db, session.id, booking.tenant_id, vat_percent=PLAY_VAT_PERCENT)
        session.total_charge = bill["total"]
        db.commit()
    booking.status = "completed"
    db.commit()
    return get_booking_state(db, token)


def list_today_bookings(db: Session, tenant_id: int) -> list[dict]:
    now = _now()
    start = datetime.combine(now.date(), time.min, tzinfo=now.tzinfo)
    end = start + timedelta(days=1)
    rows = (
        db.query(TableBooking)
        .filter(
            TableBooking.tenant_id == tenant_id,
            TableBooking.slot_start >= start,
            TableBooking.slot_start < end,
        )
        .order_by(TableBooking.slot_start.asc())
        .all()
    )
    result = []
    for booking in rows:
        unit = db.query(GameUnit).filter(GameUnit.id == booking.game_unit_id).first()
        game_type = db.query(GameType).filter(GameType.id == booking.game_type_id).first()
        result.append(
            {
                "id": booking.id,
                "token": booking.token,
                "status": booking.status,
                "player_name": booking.player_name,
                "player_mobile": booking.player_mobile,
                "slot_start": _as_aware(booking.slot_start).isoformat(),
                "slot_label": _as_aware(booking.slot_start).strftime("%H:%M"),
                "unit_id": booking.game_unit_id,
                "label": _table_label(game_type, unit) if unit and game_type else f"Table {booking.game_unit_id}",
                "session_id": booking.session_id,
            }
        )
    return result
