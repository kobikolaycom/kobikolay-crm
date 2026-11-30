import prisma from "@/lib/prisma";
import { AgencyCreateSchema, AgencyUpdateSchema } from "@/lib/validations";
import { AgencyWithRelations } from "@/types";
import { listCategoryAgencies, exportCategoryAgencies, categoryDistricts, categoryFilterOptions } from "./agency-list";

/**
 * The Bridge: Agency Service
 * Centralizes all Agency-related database operations.
 * UI components and API routes MUST NOT call Prisma directly.
 */
export class AgencyService {

  static list = listCategoryAgencies;
  static listForExport = exportCategoryAgencies;
  static getListFilterOptions = categoryFilterOptions;
  static getDistrictsByProvince = categoryDistricts;

  /**
   * Retrieves a single agency by ID.
   */
  static async getById(id: string): Promise<AgencyWithRelations | null> {
    try {
      return await prisma.agency.findUnique({
        where: { id },
        include: {
          category: true,
          contacts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          taxInfo: true,
          offers: { orderBy: { createdAt: "desc" } },
          mailLogs: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { delivery: { select: { accountName: true, fromEmail: true } } } },
          activities: { 
            include: {
              creator: { select: { id: true, name: true, role: { select: { name: true } } } },
              assignedTo: { select: { id: true, name: true, role: { select: { name: true } } } }
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }]
          },
        },
      });
    } catch (error) {
      console.warn("Database connection failed, returning null.");
      return null;
    }
  }

  /**
   * Creates a new agency. Validates data using Zod schema.
   */
  static async create(data: unknown): Promise<any> {
    const validData = AgencyCreateSchema.parse(data);
    
    return await prisma.agency.create({
      data: validData,
      include: { category: true },
    });
  }

  /**
   * Updates an existing agency.
   */
  static async update(id: string, data: unknown): Promise<any> {
    const validData = AgencyUpdateSchema.parse({ ...data as any, id });
    const { id: _, ...updateData } = validData;

    return await prisma.agency.update({
      where: { id },
      data: updateData,
      include: { category: true },
    });
  }

  /**
   * Soft-deletes an agency by marking it as DELETED.
   * Data is preserved for audit/recovery purposes.
   */
  static async delete(id: string): Promise<void> {
    await prisma.agency.update({
      where: { id },
      data: {
        status: "DELETED",
        isUnsubscribed: true,
      },
    });
  }

  /**
   * Permanently deletes an agency. Use with extreme caution.
   * Only for admin cleanup operations.
   */
  static async hardDelete(id: string): Promise<void> {
    await prisma.agency.delete({
      where: { id },
    });
  }

  /**
   * Acente temsilcisini otomatik ata (sadece henüz atanmamışsa).
   * İlk etkileşimi gerçekleştiren kişi temsilci olur.
   */
  static async assignRepresentativeIfEmpty(agencyId: string, userId: string): Promise<void> {
    try {
      await prisma.agency.updateMany({
        where: {
          id: agencyId,
          representativeId: null,
        },
        data: {
          representativeId: userId,
        },
      });
    } catch (error) {
      console.warn(`[AgencyService] Failed to auto-assign representative for agency ${agencyId}:`, error);
    }
  }

  /**
   * Son etkileşim tarihini güncelle (her türlü işlem: not, çağrı, mail, görev).
   */
  static async updateLastInteraction(agencyId: string): Promise<void> {
    try {
      // Update interaction timestamp
      await prisma.agency.update({
        where: { id: agencyId },
        data: { lastInteractionAt: new Date() },
      });
      // Only activate if currently PASSIVE or LEAD (don't touch BLOCKED/REJECTED)
      await prisma.agency.updateMany({
        where: {
          id: agencyId,
          status: { in: ["PASSIVE", "LEAD"] },
        },
        data: { status: "ACTIVE" },
      });
    } catch (error) {
      console.warn(`[AgencyService] Failed to update lastInteractionAt for agency ${agencyId}:`, error);
    }
  }

  /**
   * Son arama tarihini güncelle (sadece CALL_LOG aktivitelerinde).
   */
  static async updateLastCall(agencyId: string): Promise<void> {
    try {
      const now = new Date();
      // Update call and interaction timestamps
      await prisma.agency.update({
        where: { id: agencyId },
        data: {
          lastCallAt: now,
          lastInteractionAt: now,
        },
      });
      // Only activate if currently PASSIVE or LEAD (don't touch BLOCKED/REJECTED)
      await prisma.agency.updateMany({
        where: {
          id: agencyId,
          status: { in: ["PASSIVE", "LEAD"] },
        },
        data: { status: "ACTIVE" },
      });
    } catch (error) {
      console.warn(`[AgencyService] Failed to update lastCallAt for agency ${agencyId}:`, error);
    }
  }
}
