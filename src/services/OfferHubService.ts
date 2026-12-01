import prisma from "@/lib/prisma";
import { CommunicationType, OfferStatus, type Prisma } from "@prisma/client";

export interface HubFilter {
  isMassOperation?: boolean;
  type?: CommunicationType;
  categoryIds: string[] | undefined;
  allowedTypes: CommunicationType[];
  search?: string;
}

export class OfferHubService {
  /**
   * Fetches communications for the hub with high performance.
   */
  static async getHubEntries(filter: HubFilter) {
    try {
      const where: Prisma.OfferWhereInput = { type: { in: filter.allowedTypes } };
      
      if (filter.isMassOperation !== undefined) {
        where.isMassOperation = filter.isMassOperation;
      }
      
      if (filter.type) {
        where.type = { in: filter.allowedTypes.filter(type => type === filter.type) };
      }

      if (filter.search) {
        where.OR = [
          { subject: { contains: filter.search, mode: 'insensitive' } },
          { agency: { companyName: { contains: filter.search, mode: 'insensitive' } } }
        ];
      }

      if (filter.categoryIds !== undefined) {
        // Historical audience lists have no category foreign key. Expose only
        // single-firm rows whose sole recipient has a verifiable membership.
        where.AND = {
          isMassOperation: false,
          agency: { categoryId: { in: filter.categoryIds } },
        };
      }

      const readBatch = (cursor?: string) => prisma.offer.findMany({
        where, include: { agency: { select: { id: true, companyName: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      let batch = await readBatch();
      if (filter.categoryIds === undefined) return batch;
      const entries: typeof batch = [];
      while (batch.length) {
        for (const row of batch) {
          if (row.agencyIds.every(id => id === row.agencyId)) entries.push(row);
          if (entries.length === 100) return entries;
        }
        if (batch.length < 100) break;
        batch = await readBatch(batch[batch.length - 1].id);
      }
      return entries;
    } catch {
      console.warn("Database connection failed in OfferHubService.getHubEntries");
      return [];
    }
  }

  /**
   * Hybrid Query: Fetches all communications relevant to a specific agency.
   * Includes both VIP offers and Mass operations where the agency was a target.
   */
  static async getAgencyCommunications(agencyId: string) {
    try {
      return await prisma.offer.findMany({
        where: {
          OR: [
            { agencyId: agencyId }, // VIP Offer
            { agencyIds: { has: agencyId } } // Mass Operation
          ]
        },
        orderBy: { createdAt: "desc" }
      });
    } catch {
      console.warn("Database connection failed in OfferHubService.getAgencyCommunications");
      return [];
    }
  }

  /**
   * Records a mass operation as a single "Smart Pointer" entry.
   */
  static async logMassOperation(data: {
    subject: string;
    content: string;
    agencyIds: string[];
    type: CommunicationType;
    metadata?: Prisma.InputJsonValue;
  }) {
    return prisma.offer.create({
      data: {
        isMassOperation: true,
        agencyIds: data.agencyIds,
        type: data.type,
        subject: data.subject,
        content: data.content,
        metadata: data.metadata || {},
        status: OfferStatus.SENT,
      }
    });
  }
}
