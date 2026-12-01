import prisma from "@/lib/prisma";
import { escapeHtml, getBaseUrl } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

export const mailingTemplateTypes = ["offer_intro", "promotion_intro"];
const availableCategory = { in: mailingTemplateTypes };

export class TemplateValidationError extends Error {}

export function templateScope(categoryIds: string[] | undefined) {
  return categoryIds === undefined ? {} : { categoryId: { in: categoryIds } };
}

function validateCategory(category: string) {
  if (!mailingTemplateTypes.includes(category)) {
    throw new TemplateValidationError("Geçersiz şablon türü.");
  }
}

async function requireBusinessCategory(tx: Prisma.TransactionClient, categoryId: string) {
  if (typeof categoryId !== "string" || !categoryId.trim()) {
    throw new TemplateValidationError("İşletme kategorisi seçin.");
  }
  const category = await tx.businessCategory.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  if (!category) {
    throw new TemplateValidationError("Seçilen işletme kategorisi bulunamadı.");
  }
}

// E-posta şablonları servisi
function getModel() {
  const model = (prisma as any).emailTemplate;
  if (!model) {
    console.warn("[EmailTemplateService] emailTemplate modeli henüz mevcut değil. Migration uygulanmamış olabilir.");
    return null;
  }
  return model;
}

export class EmailTemplateService {
  /**
   * Tüm şablonları listele, opsiyonel olarak kategoriye (offer_intro vb.) ve businessCategoryId'ye göre filtrele
   */
  static async list(categoryIds: string[] | undefined) {
    try {
      const model = getModel();
      if (!model) return [];

      const templates = await model.findMany({
        where: { category: availableCategory, ...templateScope(categoryIds) },
        orderBy: { createdAt: "desc" },
      });

      return templates;
    } catch (error) {
      console.error("E-posta şablonları listelenirken hata oluştu:", error);
      return [];
    }
  }

  /**
   * ID'ye göre tek bir şablon getir
   */
  static async getById(id: string) {
    try {
      const model = getModel();
      if (!model) return null;

      const template = await model.findUnique({
        where: { id, category: availableCategory },
      });

      return template;
    } catch (error) {
      console.error("E-posta şablonu getirilirken hata oluştu:", error);
      return null;
    }
  }

  /**
   * Belirli bir kategori ve businessCategory için varsayılan şablonu getir
   */
  static async getDefault(category: string, categoryId?: string) {
    if (!mailingTemplateTypes.includes(category) || !categoryId) return null;
    try {
      const model = getModel();
      if (!model) return null;

      const template = await model.findFirst({
        where: {
          category,
          categoryId,
          isDefault: true,
        },
      });

      return template;
    } catch (error) {
      console.error("Varsayılan şablon getirilirken hata oluştu:", error);
      return null;
    }
  }

  /**
   * Yeni bir e-posta şablonu oluştur
   */
  static async create(data: {
    name: string;
    category: string;
    categoryId: string;
    subject?: string;
    content: string;
    isDefault?: boolean;
  }) {
    try {
      const model = getModel();
      if (!model) throw new Error("EmailTemplate modeli henüz mevcut değil.");

      validateCategory(data.category);
      const template = await prisma.$transaction(async tx => {
        await requireBusinessCategory(tx, data.categoryId);
        const txModel = tx.emailTemplate;
        if (!txModel) throw new Error("EmailTemplate modeli henüz mevcut değil.");

        // Varsayılan olarak işaretleniyorsa, aynı kategorideki diğerlerini güncelle
        if (data.isDefault) {
          await txModel.updateMany({
            where: { 
              category: data.category, 
              categoryId: data.categoryId,
              isDefault: true 
            },
            data: { isDefault: false },
          });
        }

        return txModel.create({
          data: {
            name: data.name,
            category: data.category,
            categoryId: data.categoryId,
            subject: data.subject,
            content: data.content,
            isDefault: data.isDefault ?? false,
          },
        });
      });

      return template;
    } catch (error) {
      console.error("E-posta şablonu oluşturulurken hata oluştu:", error);
      throw error;
    }
  }

  /**
   * Mevcut bir e-posta şablonunu güncelle
   */
  static async update(
    id: string,
    data: {
      name?: string;
      category?: string;
      categoryId: string;
      subject?: string;
      content?: string;
      isDefault?: boolean;
    },
    categoryIds: string[] | undefined,
  ) {
    try {
      const model = getModel();
      if (!model) throw new Error("EmailTemplate modeli henüz mevcut değil.");

      if (data.category !== undefined) validateCategory(data.category);
      return await prisma.$transaction(async tx => {
        await requireBusinessCategory(tx, data.categoryId);
        const existing = await tx.emailTemplate.findUnique({ where: { id, category: availableCategory, ...templateScope(categoryIds) } });
        if (!existing) throw new TemplateValidationError("Şablon bulunamadı.");

        const isDefault = data.isDefault ?? existing.isDefault;
        const category = data.category ?? existing.category;
        if (isDefault) {
          await tx.emailTemplate.updateMany({
            where: {
              category,
              categoryId: data.categoryId,
              isDefault: true,
              id: { not: id },
            },
            data: { isDefault: false },
          });
        }
        return tx.emailTemplate.update({
          where: { id, category: availableCategory, categoryId: existing.categoryId, updatedAt: existing.updatedAt },
          data,
        });
      });
    } catch (error) {
      console.error("E-posta şablonu güncellenirken hata oluştu:", error);
      throw error;
    }
  }

  /**
   * Bir e-posta şablonunu sil
   */
  static async delete(id: string, categoryIds: string[] | undefined) {
    return prisma.$transaction(async tx => {
      const template = await tx.emailTemplate.findUnique({ where: { id, category: availableCategory, ...templateScope(categoryIds) } });
      if (!template) throw new TemplateValidationError("Şablon bulunamadı veya erişim izniniz yok.");
      const deleted = await tx.emailTemplate.delete({ where: { id, categoryId: template.categoryId, updatedAt: template.updatedAt } });
      if (template.isDefault && template.categoryId) {
        const where = { category: template.category, categoryId: template.categoryId };
        const next = await tx.emailTemplate.findFirst({ where, orderBy: { createdAt: "desc" }, select: { id: true } });
        if (next) await tx.emailTemplate.updateMany({ where: { id: next.id, ...where }, data: { isDefault: true } });
      }
      return deleted;
    });
  }

  static async setDefault(id: string, categoryIds: string[] | undefined) {
    return prisma.$transaction(async tx => {
      const template = await tx.emailTemplate.findUnique({ where: { id, category: availableCategory, ...templateScope(categoryIds) } });
      if (!template) throw new TemplateValidationError("Şablon bulunamadı veya erişim izniniz yok.");
      if (!template.categoryId) throw new TemplateValidationError("Önce şablona bir işletme kategorisi atayın.");
      const where = { category: template.category, categoryId: template.categoryId };
      await tx.emailTemplate.updateMany({ where: { ...where, id: { not: id }, isDefault: true }, data: { isDefault: false } });
      return tx.emailTemplate.update({ where: { id, ...where, updatedAt: template.updatedAt }, data: { isDefault: true } });
    });
  }

  static async duplicate(id: string, categoryIds: string[] | undefined) {
    return prisma.$transaction(async tx => {
      const original = await tx.emailTemplate.findUnique({ where: { id, category: availableCategory, ...templateScope(categoryIds) } });
      if (!original) throw new TemplateValidationError("Şablon bulunamadı veya erişim izniniz yok.");
      if (!original.categoryId) throw new TemplateValidationError("Önce şablona bir işletme kategorisi atayın.");
      return tx.emailTemplate.create({ data: {
        name: original.name + " (Kopya)", category: original.category, categoryId: original.categoryId,
        subject: original.subject, content: original.content, isDefault: false,
      } });
    });
  }

  /**
   * Şablon içeriğindeki yer tutucuları (placeholder) gerçek değerlerle değiştir
   */
  static parseTemplate(
    content: string,
    agency: {
      companyName: string;
      authorizedPerson?: string | null;
      documentNo?: string;
      unsubscribeToken?: string | null;
    }
  ): string {
    const baseUrl = getBaseUrl();

    const unsubscribeUrl = agency.unsubscribeToken
      ? `${baseUrl}/unsubscribe?token=${agency.unsubscribeToken}`
      : "";

    const currentDate = new Date().toLocaleDateString("tr-TR");

    let parsed = content;

    parsed = parsed.replace(/\{\{companyName\}\}/g, escapeHtml(agency.companyName));
    parsed = parsed.replace(
      /\{\{authorizedPerson\}\}/g,
      escapeHtml(agency.authorizedPerson || "Yetkili")
    );
    parsed = parsed.replace(
      /\{\{documentNo\}\}/g,
      escapeHtml(agency.documentNo || "")
    );
    parsed = parsed.replace(/\{\{currentDate\}\}/g, currentDate);
    parsed = parsed.replace(/\{\{unsubscribeUrl\}\}/g, unsubscribeUrl);
    parsed = parsed.replace(/\{\{baseUrl\}\}/g, baseUrl);

    return parsed;
  }

  /**
   * Varsayılan şablonları oluştur (eğer yoklarsa)
   */
  static async seedDefaults() { return; }
}
