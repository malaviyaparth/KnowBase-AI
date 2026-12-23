from enum import IntEnum, StrEnum


class RoleEnum(IntEnum):
    """Fixed role IDs matching the roles table primary keys."""

    SUPER_ADMIN = 1
    ADMIN = 2
    COMPANY_OWNER = 3
    MANAGER = 4
    HR = 5
    EMPLOYEE = 6


ROLE_NAMES: dict[RoleEnum, str] = {
    RoleEnum.SUPER_ADMIN: "SuperAdmin",
    RoleEnum.ADMIN: "Admin",
    RoleEnum.COMPANY_OWNER: "CompanyOwner",
    RoleEnum.MANAGER: "Manager",
    RoleEnum.HR: "HR",
    RoleEnum.EMPLOYEE: "Employee",
}

PLATFORM_ROLE_IDS: tuple[int, ...] = (RoleEnum.SUPER_ADMIN.value, RoleEnum.ADMIN.value)
COMPANY_ROLE_IDS: tuple[int, ...] = (
    RoleEnum.COMPANY_OWNER.value,
    RoleEnum.MANAGER.value,
    RoleEnum.HR.value,
    RoleEnum.EMPLOYEE.value,
)


class ActionTokenPurpose(StrEnum):
    """Supported one-time action token purposes."""

    ADMIN_INVITE = "admin_invite"
    OWNER_ACTIVATION = "owner_activation"
    MEMBER_INVITE = "member_invite"
    PASSWORD_RESET = "password_reset"


class RegistrationStatus(StrEnum):
    """Workflow statuses for company registration requests."""

    PENDING = "pending"
    APPROVED = "approved"
    ACTIVATED = "activated"
    REJECTED = "rejected"
