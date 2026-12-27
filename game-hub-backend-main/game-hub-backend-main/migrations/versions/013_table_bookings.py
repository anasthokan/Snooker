"""QR table bookings for player self-start.

Revision ID: 013_table_bookings
Revises: 012_tournament_live
Create Date: 2026-12-27

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "013_table_bookings"
down_revision: Union[str, None] = "012_tournament_live"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "table_bookings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("tenant_id", sa.Integer(), nullable=False),
        sa.Column("token", sa.String(length=64), nullable=False),
        sa.Column("game_type_id", sa.Integer(), nullable=False),
        sa.Column("game_unit_id", sa.Integer(), nullable=False),
        sa.Column("session_id", sa.Integer(), nullable=True),
        sa.Column("player_name", sa.String(length=255), nullable=False),
        sa.Column("player_mobile", sa.String(length=50), nullable=False),
        sa.Column("slot_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("slot_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=50), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"]),
        sa.ForeignKeyConstraint(["game_type_id"], ["gametypes.id"]),
        sa.ForeignKeyConstraint(["game_unit_id"], ["gameunits.id"]),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token"),
    )
    op.create_index("ix_table_bookings_tenant_id", "table_bookings", ["tenant_id"])
    op.create_index("ix_table_bookings_token", "table_bookings", ["token"], unique=True)
    op.create_index("ix_table_bookings_game_type_id", "table_bookings", ["game_type_id"])
    op.create_index("ix_table_bookings_game_unit_id", "table_bookings", ["game_unit_id"])
    op.create_index("ix_table_bookings_session_id", "table_bookings", ["session_id"])
    op.create_index("ix_table_bookings_player_mobile", "table_bookings", ["player_mobile"])
    op.create_index("ix_table_bookings_slot_start", "table_bookings", ["slot_start"])
    op.create_index("ix_table_bookings_status", "table_bookings", ["status"])


def downgrade() -> None:
    op.drop_index("ix_table_bookings_status", table_name="table_bookings")
    op.drop_index("ix_table_bookings_slot_start", table_name="table_bookings")
    op.drop_index("ix_table_bookings_player_mobile", table_name="table_bookings")
    op.drop_index("ix_table_bookings_session_id", table_name="table_bookings")
    op.drop_index("ix_table_bookings_game_unit_id", table_name="table_bookings")
    op.drop_index("ix_table_bookings_game_type_id", table_name="table_bookings")
    op.drop_index("ix_table_bookings_token", table_name="table_bookings")
    op.drop_index("ix_table_bookings_tenant_id", table_name="table_bookings")
    op.drop_table("table_bookings")
