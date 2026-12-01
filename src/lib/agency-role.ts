type AgencyRole = {
  name: string;
  permissions: string[];
  reportAllCategories: boolean;
  reportCategoryIds: string[];
};

export function agencyRolePermissions(role: AgencyRole) {
  const superAdmin = role.name === "Super Admin";
  const allModules = superAdmin || role.permissions.includes("*");
  const allCategories = superAdmin || role.reportAllCategories;
  const can = (permission: string) => allModules || role.permissions.includes(permission);
  return {
    canView: can("agents:view") || can("agents:edit"),
    canEdit: can("agents:edit"),
    canExport: can("agents:export"),
    canImport: allModules,
    canDelete: superAdmin,
    canMail: can("campaigns:manage"),
    canViewOffers: can("offers:create") || can("offers:manage"),
    canManageBulkSettings: allModules && allCategories,
    allowedCategoryIds: allCategories ? undefined : role.reportCategoryIds,
  };
}

export function mayDispatchToCategory(role: AgencyRole, categoryId: string) {
  const access = agencyRolePermissions(role);
  return access.canView && access.canMail &&
    (access.allowedCategoryIds === undefined || access.allowedCategoryIds.includes(categoryId));
}
