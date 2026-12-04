import prisma from "@/lib/prisma";
import type { BusinessCategory, BusinessFormType } from "@prisma/client";
import { isBusinessFormType } from "@/lib/business-forms";
import { assignCategorySender } from "./SmtpService";

export const businessCategoryOrder = [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }] satisfies import("@prisma/client").Prisma.BusinessCategoryOrderByWithRelationInput[];

export class BusinessCategoryService {
  static async list(allowedIds?: string[]) {
    try {
      const categories = await prisma.businessCategory.findMany({
        where: allowedIds === undefined ? {} : { id: { in: allowedIds } },
        orderBy: businessCategoryOrder,
        include: {
          _count: {
            select: { agencies: true },
          },
        },
      });
      return categories;
    } catch (error) {
      console.error("Kategoriler listelenirken hata oluştu:", error);
      throw error;
    }
  }

  static async getById(id: string) {
    try {
      return await prisma.businessCategory.findUnique({
        where: { id },
      });
    } catch (error) {
      console.error("Kategori getirilirken hata oluştu:", error);
      throw error;
    }
  }

  static async getBySlug(slug: string) {
    try {
      return await prisma.businessCategory.findUnique({
        where: { slug },
      });
    } catch (error) {
      console.error("Kategori getirilirken hata oluştu:", error);
      throw error;
    }
  }

  static async create(data: {
    name: string;
    slug: string;
    formType: BusinessFormType;
    description?: string;
    icon?: string;
    color?: string;
    sortOrder?: number;
    notificationEmail?: string|null;
    mailBrand?: string|null;
  }, sender?: { accountId: string|null; actor: string }) {
    if (!isBusinessFormType(data.formType)) throw new Error("Form tipi seçin.");
    try {
      if(!sender || sender.accountId===null)return await prisma.businessCategory.create({data});
      return await prisma.$transaction(async tx=>{
        const category=await tx.businessCategory.create({data});
        await assignCategorySender(tx,category.id,sender.accountId,sender.actor);
        return {...category,smtpAccountId:sender.accountId};
      });
    } catch (error) {
      console.error("Kategori oluşturulurken hata oluştu:", error);
      throw error;
    }
  }

  static async update(id: string, data: Partial<Pick<BusinessCategory, "name" | "slug" | "description" | "icon" | "color" | "sortOrder" | "notificationEmail" | "mailBrand">>, sender?: {accountId:string|null;actor:string}) {
    if ("formType" in data) throw new Error("Kaydedilmiş kategorinin form tipi değiştirilemez.");
    try {
      if(sender)return await prisma.$transaction(async tx=>{
        await assignCategorySender(tx,id,sender.accountId,sender.actor);
        return tx.businessCategory.update({where:{id},data});
      });
      return await prisma.businessCategory.update({
        where: { id },
        data,
      });
    } catch (error) {
      console.error("Kategori güncellenirken hata oluştu:", error);
      throw error;
    }
  }

  static async delete(id: string) {
    try {
      const category = await prisma.businessCategory.findUnique({
        where: { id },
        include: { _count: { select: { agencies: true } } },
      });

      if (!category) {
        throw new Error("Kategori bulunamadı");
      }

      if (category._count.agencies > 0) {
        throw new Error("Bu kategoriye ait işletmeler var, silinemez. Önce işletmeleri başka bir kategoriye taşıyın.");
      }

      return await prisma.businessCategory.delete({
        where: { id },
      });
    } catch (error) {
      console.error("Kategori silinirken hata oluştu:", error);
      throw error;
    }
  }
}
