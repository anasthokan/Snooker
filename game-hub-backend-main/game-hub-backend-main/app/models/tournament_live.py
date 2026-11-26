"""Public live scoreboard. One board per tenant, viewed without login."""

from sqlalchemy import JSON, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class TournamentLive(Base, TimestampMixin):
    __tablename__ = "tournament_live"

    token: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("tenants.id"), unique=True, nullable=False)
    board: Mapped[dict] = mapped_column(JSON, nullable=False)

    def __repr__(self) -> str:
        return f"<TournamentLive token={self.token} tenant_id={self.tenant_id}>"
