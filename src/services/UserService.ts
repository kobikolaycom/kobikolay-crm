import prisma from "@/lib/prisma";

export class UserService {
  /**
   * Get all active users in the system.
   */
  static async getActiveUsers() {
    return prisma.user.findMany({
      where: {
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
      },
      orderBy: {
        name: "asc",
      },
    });
  }

  /**
   * Get all users (including inactive ones) for administrative management.
   */
  static async getAllUsers() {
    return prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        roleId: true,
        categoryAllCategories: true,
        categoryIds: true,
        role: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  }

  /**
   * Get all active managers.
   * Dynamic check: Any user with '*' or 'offers:manage' or similar manager permissions.
   */
  static async getActiveManagers() {
    return prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          permissions: {
            hasSome: ["*", "offers:manage", "campaigns:manage"],
          }
        }
      },
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        roleId: true,
        role: true,
      },
    });
  }

  /**
   * Create a new personnel user.
   */
  static async createPersonnel(data: {
    name: string;
    email: string;
    passwordHash: string;
    roleId: string;
  }) {
    return prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        password: data.passwordHash,
        roleId: data.roleId,
        isActive: true,
      },
    });
  }

  /**
   * Update user role.
   */
  static async updateRole(userId: string, roleId: string) {
    return prisma.user.update({
      where: { id: userId },
      data: { roleId },
    });
  }

  /**
   * Delete a user permanently. Prevents deletion if the user has related records.
   */
  static async deleteUser(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        _count: {
          select: {
            assignedActivities: true,
            createdActivities: true,
            assignedConversations: true,
            createdConversations: true,
            sentMailLogs: true,
          }
        }
      }
    });

    if (!user) throw new Error("Kullanıcı bulunamadı.");

    const hasRelations = 
      user._count.assignedActivities > 0 ||
      user._count.createdActivities > 0 ||
      user._count.assignedConversations > 0 ||
      user._count.createdConversations > 0 ||
      user._count.sentMailLogs > 0;

    if (hasRelations) {
      throw new Error("Bu kullanıcının sistemde işlem geçmişi (aktivite, not, sohbet vb.) bulunduğu için silinemez. Lütfen silmek yerine pasife çekmeyi tercih edin.");
    }

    return prisma.user.delete({
      where: { id: userId },
    });
  }
}
