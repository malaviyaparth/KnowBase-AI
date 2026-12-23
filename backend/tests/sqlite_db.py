import uuid
from pathlib import Path

from sqlalchemy import (
    CheckConstraint,
    ColumnDefault,
    DefaultClause,
    ForeignKeyConstraint,
    Index,
    MetaData,
    Table,
    create_engine,
    event,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.constants import ROLE_NAMES, RoleEnum
from app.database.base import Base
from app.models import (  # noqa: F401
    ActionToken,
    CompanyRegistrationRequest,
    Department,
    Membership,
    Organization,
    RegistrationDocument,
    Role,
    User,
)


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(_element, _compiler, **_kw) -> str:
    return "CHAR(36)"


def _build_sqlite_metadata() -> MetaData:
    """Clone Base.metadata with SQLite-compatible defaults for offline unit tests."""
    sqlite_meta = MetaData(naming_convention=Base.metadata.naming_convention)
    for table in Base.metadata.tables.values():
        cols = []
        for col in table.columns:
            cloned_col = col._copy()
            if cloned_col.primary_key and isinstance(cloned_col.type, PG_UUID):
                cloned_col.default = ColumnDefault(uuid.uuid4)
                cloned_col.server_default = None
            elif cloned_col.server_default is not None:
                default_sql = str(getattr(cloned_col.server_default, "arg", ""))
                if "gen_random_uuid" in default_sql:
                    cloned_col.default = ColumnDefault(uuid.uuid4)
                    cloned_col.server_default = None
                elif "now" in default_sql:
                    cloned_col.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))
                elif default_sql == "true":
                    cloned_col.server_default = DefaultClause(text("1"))
                elif default_sql == "false":
                    cloned_col.server_default = DefaultClause(text("0"))
            cols.append(cloned_col)

        constraints = []
        for constraint in table.constraints:
            if isinstance(constraint, ForeignKeyConstraint):
                constraints.append(
                    ForeignKeyConstraint(
                        list(constraint.column_keys),
                        [el.target_fullname for el in constraint.elements],
                        name=constraint.name,
                        ondelete=constraint.ondelete,
                    )
                )
            elif isinstance(constraint, CheckConstraint):
                constraints.append(
                    CheckConstraint(str(constraint.sqltext), name=constraint.name)
                )
            elif constraint.__class__.__name__ == "UniqueConstraint":
                constraints.append(
                    constraint.__class__(*[c.name for c in constraint.columns], name=constraint.name)
                )

        cloned_table = Table(table.name, sqlite_meta, *cols, *constraints)
        for idx in list(table.indexes):
            idx_exprs = []
            for expr in idx.expressions:
                if hasattr(expr, "name") and expr.name in cloned_table.c:
                    idx_exprs.append(cloned_table.c[expr.name])
                else:
                    # Handle functional index such as lower(username) / lower(email)
                    idx_exprs.append(text(str(expr)))
            pg_where = idx.dialect_options.get("postgresql", {}).get("where")
            kwargs = {"unique": idx.unique}
            if pg_where is not None:
                kwargs["sqlite_where"] = text(str(pg_where))
            Index(idx.name, *idx_exprs, **kwargs)

    return sqlite_meta


def create_sqlite_session_factory(db_path: Path | None = None):
    """Create an isolated local SQLite engine and seeded sessionmaker."""
    if db_path is None:
        engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
    else:
        engine = create_engine(
            f"sqlite:///{db_path}",
            connect_args={"check_same_thread": False, "timeout": 30},
        )

    sqlite_meta = _build_sqlite_metadata()
    sqlite_meta.create_all(engine)

    factory = sessionmaker(bind=engine, autocommit=False, autoflush=False, expire_on_commit=False)

    @event.listens_for(factory, "before_flush")
    def _assign_sqlite_uuids(session, _flush_context, _instances):
        for obj in session.new:
            table = getattr(obj, "__table__", None)
            if table is not None and "id" in table.c and isinstance(table.c.id.type, PG_UUID):
                if getattr(obj, "id", None) is None:
                    setattr(obj, "id", uuid.uuid4())

    with factory() as db:
        for role_enum in RoleEnum:
            db.add(Role(id=role_enum.value, name=ROLE_NAMES[role_enum], description=ROLE_NAMES[role_enum]))
        db.commit()

    return engine, factory
