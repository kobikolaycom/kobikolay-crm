import { isSecret, encryptSecret, decryptSecret } from "@/lib/integrations/crypto.cjs";
import prisma from "@/lib/prisma";

export const REPORT_BUSINESS_CATEGORY_SETTING = { category: "reports", key: "businessCategoryId" } as const;

export interface SettingEntry {
  key: string;
  value: string;
}

export class SystemSettingService {
  /**
   * Bir kategorideki tüm ayarları getir.
   */
  static async getByCategory(category: string): Promise<Record<string, string>> {
    const settings = await prisma.systemSetting.findMany({
      where: { category },
    });
    const result: Record<string, string> = {};
    settings.forEach(s => { result[s.key] = s.value && isSecret(category, s.key) ? decryptSecret(s.value, category + "." + s.key) : s.value; });
    return result;
  }

  /**
   * Bir kategorideki ayarları toplu güncelle (upsert).
   */
  static async saveCategory(category: string, entries: SettingEntry[]) {
    const operations = entries.map(entry => {
      const value = entry.value && isSecret(category, entry.key) ? encryptSecret(entry.value, category + "." + entry.key) : entry.value;
      return prisma.systemSetting.upsert({
        where: { category_key: { category, key: entry.key } },
        update: { value },
        create: { category, key: entry.key, value },
      });
    });
    await prisma.$transaction(operations);
    return { success: true };
  }

  /**
   * Tek bir ayar getir.
   */
  static async get(category: string, key: string): Promise<string | null> {
    const setting = await prisma.systemSetting.findUnique({
      where: { category_key: { category, key } },
    });
    if (setting?.value && isSecret(category, key)) return decryptSecret(setting.value, category + "." + key);
    return setting?.value ?? null;
  }
}
