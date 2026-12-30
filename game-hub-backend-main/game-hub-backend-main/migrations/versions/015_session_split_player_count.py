"""Store how many players share a session bill.

Revision ID: 015_split_player_count
Revises: 014_hourly_rate_override
Create Date: 2026-12-30

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "015_split_player_count"
down_revision: Union[str, None] = "014_hourly_rate_override"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "sessions",
        sa.Column("split_player_count", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("sessions", "split_player_count")
