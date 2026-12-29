import warnings
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import ForeignKeyConstraint, UniqueConstraint
from sqlalchemy.orm import configure_mappers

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


def test_all_tables_and_mappers_configure_cleanly():
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        configure_mappers()

    assert set(Base.metadata.tables.keys()) == {
        "roles",
        "organizations",
        "departments",
        "users",
        "memberships",
        "action_tokens",
        "auth_sessions",
        "company_registration_requests",
        "registration_documents",
    }


def test_postgres_identifier_lengths_within_63_bytes():
    for table in Base.metadata.tables.values():
        for constraint in table.constraints:
            if constraint.name:
                assert len(constraint.name.encode("utf-8")) <= 63, f"Constraint name too long: {constraint.name}"
        for index in table.indexes:
            if index.name:
                assert len(index.name.encode("utf-8")) <= 63, f"Index name too long: {index.name}"


def test_users_schema_and_constraints():
    users = Base.metadata.tables["users"]
    col_names = set(users.columns.keys())
    assert "organization_id" not in col_names
    assert "department_id" not in col_names
    assert "token_version" in col_names
    assert users.c.role_id.nullable is True
    assert users.c.token_version.nullable is False

    check_names = {c.name: str(c.sqltext) for c in users.constraints if hasattr(c, "sqltext")}
    assert "ck_users_platform_role_only" in check_names
    assert "role_id IS NULL OR role_id IN (1, 2)" in check_names["ck_users_platform_role_only"]

    index_names = {idx.name: idx for idx in users.indexes}
    assert "uq_users_single_superadmin" in index_names
    assert index_names["uq_users_single_superadmin"].unique is True
    assert "uq_users_lower_username" in index_names
    assert index_names["uq_users_lower_username"].unique is True
    assert "uq_users_lower_email" in index_names
    assert index_names["uq_users_lower_email"].unique is True


def test_memberships_schema_and_constraints():
    memberships = Base.metadata.tables["memberships"]
    expected_cols = {
        "id",
        "user_id",
        "organization_id",
        "role_id",
        "department_id",
        "is_active",
        "deleted_at",
        "created_by",
        "created_at",
        "updated_at",
    }
    assert expected_cols == set(memberships.columns.keys())
    assert memberships.c.department_id.nullable is True

    uq_cols = [
        tuple(c.columns.keys())
        for c in memberships.constraints
        if isinstance(c, UniqueConstraint)
    ]
    assert ("user_id", "organization_id") in uq_cols

    index_names = {idx.name: idx for idx in memberships.indexes}
    assert "uq_memberships_single_company_owner" in index_names
    assert index_names["uq_memberships_single_company_owner"].unique is True

    fks = [c for c in memberships.constraints if isinstance(c, ForeignKeyConstraint)]
    composite_fk = [fk for fk in fks if fk.column_keys == ["organization_id", "department_id"]]
    assert len(composite_fk) == 1
    assert composite_fk[0].referred_table.name == "departments"
    assert composite_fk[0].match == "SIMPLE"

    check_names = {c.name: str(c.sqltext) for c in memberships.constraints if hasattr(c, "sqltext")}
    assert "ck_memberships_company_role_only" in check_names
    assert "3, 4, 5, 6" in check_names["ck_memberships_company_role_only"]
    assert "ck_memberships_employee_requires_department" in check_names
    assert "role_id <> 6 OR department_id IS NOT NULL" in check_names["ck_memberships_employee_requires_department"]


def test_action_tokens_registration_requests_and_documents():
    action_tokens = Base.metadata.tables["action_tokens"]
    assert {
        "id",
        "purpose",
        "email",
        "token_hash",
        "full_name",
        "role_id",
        "organization_id",
        "department_id",
        "user_id",
        "registration_request_id",
        "invited_by",
        "expires_at",
        "used_at",
        "revoked_at",
        "created_at",
    } == set(action_tokens.columns.keys())

    token_uqs = [
        tuple(c.columns.keys())
        for c in action_tokens.constraints
        if isinstance(c, UniqueConstraint)
    ]
    assert ("token_hash",) in token_uqs

    reg_fk = [
        fk
        for fk in action_tokens.constraints
        if isinstance(fk, ForeignKeyConstraint) and fk.column_keys == ["registration_request_id"]
    ]
    assert len(reg_fk) == 1
    assert reg_fk[0].referred_table.name == "company_registration_requests"

    req_table = Base.metadata.tables["company_registration_requests"]
    assert {
        "id",
        "company_name",
        "owner_name",
        "email",
        "phone",
        "status",
        "rejection_reason",
        "reviewed_by",
        "reviewed_at",
        "organization_id",
        "created_at",
        "updated_at",
    } == set(req_table.columns.keys())
    assert req_table.c.organization_id.nullable is True

    doc_table = Base.metadata.tables["registration_documents"]
    assert {
        "id",
        "request_id",
        "original_name",
        "stored_path",
        "size_bytes",
        "created_at",
    } == set(doc_table.columns.keys())


def test_alembic_offline_upgrade_and_downgrade_sql(capsys):
    backend_dir = Path(__file__).resolve().parents[1]
    alembic_ini = backend_dir / "alembic.ini"

    cfg_up = Config(str(alembic_ini))
    cfg_up.set_main_option("script_location", str(backend_dir / "migrations"))
    command.upgrade(cfg_up, "head", sql=True)
    upgrade_sql = capsys.readouterr().out

    assert "CREATE TABLE company_registration_requests" in upgrade_sql
    assert "CREATE TABLE registration_documents" in upgrade_sql
    assert "CREATE TABLE memberships" in upgrade_sql
    assert "CREATE TABLE action_tokens" in upgrade_sql
    assert "CREATE TABLE auth_sessions" in upgrade_sql
    assert "INSERT INTO memberships" in upgrade_sql
    assert "ADD COLUMN token_version" in upgrade_sql
    assert "DROP COLUMN organization_id" in upgrade_sql
    assert "DROP COLUMN department_id" in upgrade_sql

    cfg_down = Config(str(alembic_ini))
    cfg_down.set_main_option("script_location", str(backend_dir / "migrations"))
    command.downgrade(cfg_down, "head:8d7b8d10848e", sql=True)
    downgrade_sql = capsys.readouterr().out

    assert "UPDATE users AS u" in downgrade_sql
    assert "DROP TABLE auth_sessions" in downgrade_sql
    assert "DROP TABLE action_tokens" in downgrade_sql
    assert "DROP TABLE memberships" in downgrade_sql
    assert "DROP TABLE registration_documents" in downgrade_sql
    assert "DROP TABLE company_registration_requests" in downgrade_sql
