import getpass

from pydantic import BaseModel, EmailStr, ValidationError
from sqlalchemy.exc import IntegrityError

from app.core.security import hash_password, validate_password, validate_username
from app.database.session import SessionLocal
from app.models.role import Role
from app.models.user import User


class SuperAdminInput(BaseModel):
    username: str
    email: EmailStr
    full_name: str


def main() -> None:
    username = input("Username: ").strip()
    email = input("Email: ").strip()
    full_name = input("Full name: ").strip()
    password = getpass.getpass("Password: ")
    password_confirm = getpass.getpass("Confirm password: ")

    if password != password_confirm:
        print("Error: Password confirmation does not match")
        return

    try:
        validate_username(username)
        validate_password(password)
        value = SuperAdminInput(username=username, email=email, full_name=full_name)
    except (ValueError, ValidationError) as exc:
        message = exc.errors()[0]["msg"] if isinstance(exc, ValidationError) else str(exc)
        print(f"Error: {message}")
        return

    username = value.username.lower()
    email = str(value.email).lower()
    if not value.full_name.strip():
        print("Error: Full name is required")
        return

    with SessionLocal() as db:
        role = db.get(Role, 1)
        if role is None:
            print("Error: Roles are not seeded. Run 'python -m scripts.init_roles' first")
            return

        existing = db.query(User).filter(User.role_id == 1).first()
        if existing:
            print("Error: A SuperAdmin already exists")
            return

        try:
            user = User(
                username=username,
                email=email,
                full_name=value.full_name.strip(),
                password_hash=hash_password(password),
                role_id=1,
                organization_id=None,
                department_id=None,
                is_active=True,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        except IntegrityError:
            db.rollback()
            print("Error: A SuperAdmin already exists or the username/email is reserved")
            return

    print(f"SuperAdmin created: {username} ({email})")


if __name__ == "__main__":
    main()
