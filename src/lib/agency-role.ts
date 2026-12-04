type AgencyRole = {
  name: string;
  permissions: string[];
  reportAllCategories: boolean;
  reportCategoryIds: string[];
};

export type PersonalCategoryScope = { categoryAllCategories: boolean; categoryIds: string[] };

// The role remains the maximum permission; a personal choice can only narrow it.
export function effectiveCategoryIds(role: AgencyRole, personal?: PersonalCategoryScope): string[] | undefined {
  if (role.name === "Super Admin") return undefined;
  const roleIds = role.reportAllCategories ? undefined : role.reportCategoryIds;
  if (!personal || personal.categoryAllCategories !== false) return roleIds;
  const ids = personal.categoryIds || [];
  return roleIds === undefined ? ids : ids.filter(id => roleIds.includes(id));
}

export function activityOwnerScope(role: AgencyRole, userId: string, personal?: PersonalCategoryScope) {
  return role.name === "Super Admin" || (role.permissions.includes("*") && effectiveCategoryIds(role, personal) === undefined)
    ? undefined : userId;
}

export function agencyRolePermissions(role: AgencyRole, personal?: PersonalCategoryScope) {
  const superAdmin = role.name === "Super Admin";
  const allModules = superAdmin || role.permissions.includes("*");
  const allowedCategoryIds = effectiveCategoryIds(role, personal);
  const allCategories = allowedCategoryIds === undefined;
  const can = (permission: string) => allModules || role.permissions.includes(permission);
  return {
    canView: can("agents:view") || can("agents:edit"),
    canEdit: can("agents:edit"),
    canExport: can("agents:export"),
    canImport: allModules,
    canDelete: superAdmin,
    canChangeCategory: superAdmin,
    canMail: can("campaigns:manage"),
    canViewOffers: can("offers:create") || can("offers:manage"),
    canManageBulkSettings: allModules && allCategories,
    allowedCategoryIds,
  };
}

export function mayDispatchToCategory(role: AgencyRole, categoryId: string, personal?: PersonalCategoryScope) {
  const access = agencyRolePermissions(role, personal);
  return access.canView && access.canMail &&
    (access.allowedCategoryIds === undefined || access.allowedCategoryIds.includes(categoryId));
}
