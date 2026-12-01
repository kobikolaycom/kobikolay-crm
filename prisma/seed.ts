import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // Bootstrap a single administrator only when this database has no users.
  await prisma.$transaction(async (tx) => {
    if (await tx.user.findFirst({ select: { id: true } })) return;
    const email = process.env.CRM_INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.CRM_INITIAL_ADMIN_PASSWORD;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("İlk yönetici için CRM_INITIAL_ADMIN_EMAIL tanımlanmalıdır.");
    }
    if (!password || password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
      throw new Error("CRM_INITIAL_ADMIN_PASSWORD en az 12 karakter olmalı ve 72 baytı geçmemelidir.");
    }
    const role = await tx.role.upsert({
      where: { name: "Super Admin" },
      update: {},
      create: {
        name: "Super Admin",
        description: "Tüm yetkilere sahip kurucu rolü.",
        permissions: ["*"],
      },
    });
    await tx.user.create({
      data: {
        name: "Yönetici",
        email,
        password: await bcrypt.hash(password, 12),
        roleId: role.id,
      },
    });
  }, { isolationLevel: "Serializable" });

  // 3. Create basic roles for demonstration
  const salesManagerRole = await prisma.role.upsert({
    where: { name: "Satış Şefi" },
    update: {},
    create: {
      name: "Satış Şefi",
      description: "Ekip yönetimi ve teklif yetkisi.",
      permissions: ["agents:view", "agents:edit", "offers:manage", "campaigns:manage"],
    },
  });

  const salesRepRole = await prisma.role.upsert({
    where: { name: "Satış Temsilcisi" },
    update: {},
    create: {
      name: "Satış Temsilcisi",
      description: "Sadece acente görme ve teklif hazırlama yetkisi.",
      permissions: ["agents:view", "offers:create"],
    },
  });

  console.log(`✅ Basic roles seeded: ${salesManagerRole.name}, ${salesRepRole.name}`);

  // 4. Seed Default Categories
  const defaultCategories = [
    { name: "Acenteler", description: "Seyahat Acenteleri.", formType: "TRAVEL_AGENCY" },
    { name: "Oteller", description: "B2B ve B2C konaklama rezervasyon hizmetleri.", formType: "SHORT" },
    { name: "Yazılım Firmaları", description: "Teknoloji ve yazılım.", formType: "SHORT" }
  ] as const;

  for (const s of defaultCategories) {
    await prisma.businessCategory.upsert({
      where: { name: s.name },
      update: {},
      create: {
        name: s.name,
        description: s.description,
        formType: s.formType,
      slug: s.name.toLowerCase().replace(/[^a-z0-9]/g, "-"),
      }
    });
  }

  console.log("✅ Default categories seeded.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
