"""Staff publish and public read-only tournament scoreboard."""

import json
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.api.dependencies import RequireCashier, get_current_user
from app.core.database import get_db
from app.models.tournament_live import TournamentLive
from app.models.user import User
from app.schemas.common import SuccessResponse


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/tournament-live",
    tags=["Tournament Live"],
    dependencies=[RequireCashier, Depends(_no_store)],
)
public_router = APIRouter(
    prefix="/public/tournament",
    tags=["Tournament Live"],
    dependencies=[Depends(_no_store)],
)


class PublishBody(BaseModel):
    board: dict = Field(default_factory=dict)
    base_updated_at: str | None = None

    @field_validator("board")
    @classmethod
    def limit_size(cls, value: dict) -> dict:
        if len(json.dumps(value)) > 500_000:
            raise ValueError("Scoreboard is too large")
        return value


def _millis(value: datetime) -> int:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return int(value.timestamp() * 1000)


def _parse_millis(raw: str | None) -> int | None:
    if not raw:
        return None
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    return _millis(parsed)


def _conflicts(server_at: datetime | None, base_updated_at: str | None) -> bool:
    """Another PC saved after this PC last read the board."""
    if server_at is None or not base_updated_at:
        return False
    client_ms = _parse_millis(base_updated_at)
    if client_ms is None:
        return False
    return _millis(server_at) - client_ms > 1500


class PublishResult(BaseModel):
    token: str
    updated_at: str


class PublicBoard(BaseModel):
    token: str
    updated_at: str
    board: dict


@router.post("", response_model=SuccessResponse[PublishResult])
def publish_board(
    body: PublishBody,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = db.query(TournamentLive).filter(TournamentLive.tenant_id == current_user.tenant_id).first()
    if row is not None and _conflicts(row.updated_at, body.base_updated_at):
        raise HTTPException(
            status_code=409,
            detail="The other PC saved a newer score. This screen will load that board.",
        )
    if row is None:
        row = TournamentLive(
            token=secrets.token_urlsafe(9),
            tenant_id=current_user.tenant_id,
            board=body.board,
        )
        db.add(row)
    else:
        row.board = body.board
        flag_modified(row, "board")
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    return SuccessResponse(
        data=PublishResult(token=row.token, updated_at=_updated_at(row)),
        message="Scoreboard published",
    )


def _updated_at(row: TournamentLive) -> str:
    return row.updated_at.isoformat() if row.updated_at else ""


def _tenant_board(db: Session, tenant_id: int) -> TournamentLive | None:
    return db.query(TournamentLive).filter(TournamentLive.tenant_id == tenant_id).first()


def _public_board(row: TournamentLive) -> SuccessResponse[PublicBoard]:
    return SuccessResponse(
        data=PublicBoard(token=row.token, updated_at=_updated_at(row), board=row.board or {}),
        message="OK",
    )


@router.get("", response_model=SuccessResponse[PublicBoard])
def read_my_board(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The parlour's current tournament, so the same login sees it on every PC."""
    row = _tenant_board(db, current_user.tenant_id)
    if row is None or not isinstance(row.board, dict) or not row.board.get("id"):
        raise HTTPException(status_code=404, detail="Scoreboard not found")
    return _public_board(row)


@router.delete("", response_model=SuccessResponse[dict])
def clear_board(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    base_updated_at: str | None = None,
):
    row = _tenant_board(db, current_user.tenant_id)
    if row is not None and _conflicts(row.updated_at, base_updated_at):
        raise HTTPException(
            status_code=409,
            detail="The other PC saved a newer score. This screen will load that board.",
        )
    if row is not None:
        db.delete(row)
        db.commit()
    return SuccessResponse(data={}, message="Scoreboard cleared")


@public_router.get("", response_model=SuccessResponse[PublicBoard])
def read_current_board(db: Session = Depends(get_db)):
    """One parlour for now: the latest published board, with no token in the URL."""
    row = db.query(TournamentLive).order_by(TournamentLive.updated_at.desc()).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Scoreboard not found")
    return _public_board(row)


@public_router.get("/{token}", response_model=SuccessResponse[PublicBoard])
def read_board(token: str, db: Session = Depends(get_db)):
    row = db.query(TournamentLive).filter(TournamentLive.token == token).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Scoreboard not found")
    return _public_board(row)
