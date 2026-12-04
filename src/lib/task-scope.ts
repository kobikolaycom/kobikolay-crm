import { Prisma } from "@prisma/client";

// A category member's normal call history remains shared. Assigned tasks and
// reminders, including completed ones, are visible only to their owner.
export function visibleActivities(ownerId?: string): Prisma.ActivityWhereInput {
  return ownerId === undefined ? {} : { OR: [{ type: "CALL_LOG" }, { assignedToId: ownerId }] };
}

export function ownedTasks(ownerId?: string): Prisma.ActivityWhereInput {
  return ownerId === undefined ? {} : { assignedToId: ownerId };
}

// All report/activity queries use the fixed alias v. Values are parameterized.
export function visibleActivitySql(ownerId?: string) {
  return ownerId === undefined ? Prisma.empty : Prisma.sql`AND (v.type='CALL_LOG' OR v.assigned_to_id=${ownerId})`;
}

export function ownedTaskSql(ownerId?: string) {
  return ownerId === undefined ? Prisma.empty : Prisma.sql`AND v.assigned_to_id=${ownerId}`;
}
