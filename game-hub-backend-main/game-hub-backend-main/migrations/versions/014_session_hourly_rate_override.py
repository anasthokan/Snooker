"""Allow staff to override hourly rate at bill generation.

Revision ID: 014_hourly_rate_override
Revises: 013_table_bookings
Create Date: 2026-12-29

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "014_hourly_rate_override"
down_revision: Union[str, None] = "013_table_bookings"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "sessions",
        sa.Column("hourly_rate_override", sa.Numeric(10, 2), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("sessions", "hourly_rate_override")
