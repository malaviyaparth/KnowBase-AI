from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models.action_token import ActionToken


def _org_filter(organization_id: UUID | None):
    if organization_id is None:
        return ActionToken.organization_id.is_(None)
    return ActionToken.organization_id == organization_id


class ActionTokenRepository:
    """Database queries for single-use ActionToken records."""

    def get_by_id(
        self,
        db: Session,
        token_id: UUID,
        *,
        for_update: bool = False,
    ) -> ActionToken | None:
        stmt = select(ActionToken).where(ActionToken.id == token_id)
        if for_update:
            stmt = stmt.with_for_update()
        return db.scalar(stmt)

    def get_by_token_hash(
        self,
        db: Session,
        token_hash: str,
        *,
        for_update: bool = False,
    ) -> ActionToken | None:
        stmt = select(ActionToken).where(ActionToken.token_hash == token_hash)
        if for_update:
            stmt = stmt.with_for_update()
        return db.scalar(stmt)

    def get_latest_for_target(
        self,
        db: Session,
        *,
        email: str,
        purpose: str,
        organization_id: UUID | None = None,
    ) -> ActionToken | None:
        stmt = (
            select(ActionToken)
            .where(
                func.lower(ActionToken.email) == email.lower(),
                ActionToken.purpose == purpose,
                _org_filter(organization_id),
            )
            .order_by(ActionToken.created_at.desc())
            .limit(1)
        )
        return db.scalar(stmt)

    def revoke_active_for_target(
        self,
        db: Session,
        *,
        email: str,
        purpose: str,
        organization_id: UUID | None = None,
        revoked_at: datetime,
    ) -> int:
        stmt = (
            update(ActionToken)
            .where(
                func.lower(ActionToken.email) == email.lower(),
                ActionToken.purpose == purpose,
                _org_filter(organization_id),
                ActionToken.used_at.is_(None),
                ActionToken.revoked_at.is_(None),
            )
            .values(revoked_at=revoked_at)
        )
        result = db.execute(stmt)
        return int(result.rowcount or 0)

    def create(self, db: Session, **values) -> ActionToken:
        token = ActionToken(**values)
        db.add(token)
        db.flush()
        return token

    def mark_used_atomic(
        self,
        db: Session,
        token_id: UUID,
        *,
        used_at: datetime,
        now: datetime,
    ) -> int:
        stmt = (
            update(ActionToken)
            .where(
                ActionToken.id == token_id,
                ActionToken.used_at.is_(None),
                ActionToken.revoked_at.is_(None),
                ActionToken.expires_at > now,
            )
            .values(used_at=used_at)
            .execution_options(synchronize_session=False)
        )
        result = db.execute(stmt)
        return int(result.rowcount or 0)
