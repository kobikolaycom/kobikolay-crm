import prisma from "@/lib/prisma";

export function isLocalTestResetEnvironment() {
  return !process.env.VERCEL_ENV && ["development", "test"].includes(process.env.NODE_ENV);
}

export async function canResetAgencyTestData(user?: { role?: string | null; isActive?: boolean | null }) {
  if (!user || user.isActive === false || user.role !== "Super Admin") return false;
  if (!isLocalTestResetEnvironment()) return false;
  const setting = await prisma.systemSetting.findUnique({
    where: { category_key: { category: "system", key: "testMode" } },
    select: { value: true },
  });
  return setting?.value === "true";
}
