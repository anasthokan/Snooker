"""
TableBooking: QR self-booking for a game unit / hourly slot.
"""
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TenantMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.game_unit import GameUnit
    from app.models.session import Session


class TableBooking(Base, TimestampMixin, TenantMixin):
    __tablename__ = "table_bookings"

    token: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    game_type_id: Mapped[int] = mapped_column(ForeignKey("gametypes.id"), nullable=False, index=True)
    game_unit_id: Mapped[int] = mapped_column(ForeignKey("gameunits.id"), nullable=False, index=True)
    session_id: Mapped[int | None] = mapped_column(ForeignKey("sessions.id"), nullable=True, index=True)
    player_name: Mapped[str] = mapped_column(String(255), nullable=False)
    player_mobile: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    slot_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    slot_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="booked", index=True)
    # booked, started, completed, cancelled

    game_unit: Mapped["GameUnit"] = relationship("GameUnit")
    session: Mapped["Session | None"] = relationship("Session")

    def __repr__(self) -> str:
        return f"<TableBooking id={self.id} unit={self.game_unit_id} status={self.status}>"
