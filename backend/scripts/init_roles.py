from alembic import command
from alembic.config import Config

from app.core.constants import ROLE_NAMES, RoleEnum
from app.database.session import SessionLocal
from app.models.role import Role


DESCRIPTIONS = {
    RoleEnum.SUPER_ADMIN: "Platform super administrator",
    RoleEnum.ADMIN: "Platform administrator",
    RoleEnum.COMPANY_OWNER: "Organization owner",
    RoleEnum.MANAGER: "Organization manager",
    RoleEnum.HR: "Human resources role",
    RoleEnum.EMPLOYEE: "Standard employee",
}


def main() -> None:
    config = Config("alembic.ini")
    command.upgrade(config, "head")

    created = 0
    unchanged = 0
    with SessionLocal() as db:
        for role_id in RoleEnum:
            existing = db.get(Role, role_id.value)
            if existing:
                unchanged += 1
                continue
            db.add(Role(id=role_id.value, name=ROLE_NAMES[role_id], description=DESCRIPTIONS[role_id]))
            created += 1
        db.commit()

    print(f"Roles summary: created={created}, unchanged={unchanged}, total={len(RoleEnum)}")


if __name__ == "__main__":
    main()
