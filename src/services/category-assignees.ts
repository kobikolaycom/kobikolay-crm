import prisma from "@/lib/prisma";
import { agencyRolePermissions } from "@/lib/agency-role";
import { AgencyAccessError } from "@/lib/agency-access";

const fields = {id:true,name:true,email:true,categoryAllCategories:true,categoryIds:true,
  role:{select:{name:true,permissions:true,reportAllCategories:true,reportCategoryIds:true}}} as const;

function eligible(user: {role: Parameters<typeof agencyRolePermissions>[0]; categoryAllCategories:boolean; categoryIds:string[]},categoryId:string) {
  const access=agencyRolePermissions(user.role,user);
  return access.canEdit && (access.allowedCategoryIds===undefined || access.allowedCategoryIds.includes(categoryId));
}

export async function categoryAssignees(categoryId:string) {
  const users=await prisma.user.findMany({where:{isActive:true},select:fields,orderBy:[{name:"asc"},{id:"asc"}]});
  return users.filter(user=>eligible(user,categoryId)).map(({id,name,email})=>({id,name,email}));
}

export async function requireCategoryAssignee(categoryId:string, userId:string) {
  const user=await prisma.user.findFirst({where:{id:userId,isActive:true},select:fields});
  if(!user||!eligible(user,categoryId))throw new AgencyAccessError(400,"Bu kategoriye erişebilen etkin bir personel seçin.");
}
