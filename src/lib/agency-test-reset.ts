import prisma from "@/lib/prisma";

export async function canResetAgencyTestData(user?: { role?: string | null; isActive?: boolean | null }) {
  if (!user || user.isActive === false || user.role !== "Super Admin") return false;
  if (process.env.VERCEL_ENV || !["development", "test"].includes(process.env.NODE_ENV)) return false;
  const setting = await prisma.systemSetting.findUnique({
    where: { category_key: { category: "system", key: "testMode" } },
    select: { value: true },
  });
  return setting?.value === "true";
}
