from enum import IntEnum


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
