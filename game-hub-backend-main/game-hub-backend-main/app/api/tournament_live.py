"""Staff publish and public read-only tournament scoreboard."""

import json
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.api.dependencies import RequireCashier, get_current_user
from app.core.database import get_db
from app.models.tournament_live import TournamentLive
from app.models.user import User
from app.schemas.common import SuccessResponse

router = APIRouter(prefix="/tournament-live", tags=["Tournament Live"], dependencies=[RequireCashier])
public_router = APIRouter(prefix="/public/tournament", tags=["Tournament Live"])


class PublishBody(BaseModel):
    board: dict = Field(default_factory=dict)

    @field_validator("board")
    @classmethod
    def limit_size(cls, value: dict) -> dict:
        if len(json.dumps(value)) > 500_000:
            raise ValueError("Scoreboard is too large")
        return value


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
):
    row = _tenant_board(db, current_user.tenant_id)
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
