import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuditAction } from '../common/enums';

interface LogInput {
  entityType: string;
  entityId: string;
  action: AuditAction;
  beforeState?: Record<string, any>;
  afterState?: Record<string, any>;
  reason?: string;
  performedBy?: string;
  ipAddress?: string;
  transactionId?: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
  ) {}

  /** Write an audit log entry using the module's own repository */
  async log(input: LogInput): Promise<AuditLog> {
    const entry = this.auditRepo.create({
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      beforeState: input.beforeState ?? null,
      afterState: input.afterState ?? null,
      reason: input.reason,
      performedBy: input.performedBy ?? 'system',
      ipAddress: input.ipAddress,
      transactionId: input.transactionId,
    } as Partial<AuditLog>);

    const saved = await this.auditRepo.save(entry);
    this.logger.debug(
      `[AUDIT] ${input.action} on ${input.entityType}:${input.entityId}`,
    );
    return saved;
  }

  /** Write an audit log entry within an existing transaction (EntityManager) */
  async logWithEm(em: EntityManager, input: LogInput): Promise<AuditLog> {
    const repo = em.getRepository(AuditLog);
    const entry = repo.create({
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      beforeState: input.beforeState ?? null,
      afterState: input.afterState ?? null,
      reason: input.reason,
      performedBy: input.performedBy ?? 'system',
      ipAddress: input.ipAddress,
      transactionId: input.transactionId,
    } as Partial<AuditLog>);
    return repo.save(entry);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  async findByEntity(
    entityType: string,
    entityId: string,
  ): Promise<AuditLog[]> {
    return this.auditRepo.find({
      where: { entityType, entityId },
      order: { createdAt: 'ASC' },
    });
  }

  async findAll(filters: {
    action?: AuditAction;
    entityType?: string;
    performedBy?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) {
    const qb = this.auditRepo.createQueryBuilder('al');

    if (filters.action)
      qb.andWhere('al.action = :action', { action: filters.action });
    if (filters.entityType)
      qb.andWhere('al.entityType = :et', { et: filters.entityType });
    if (filters.performedBy)
      qb.andWhere('al.performedBy = :pb', { pb: filters.performedBy });
    if (filters.from)
      qb.andWhere('al.createdAt >= :from', { from: new Date(filters.from) });
    if (filters.to)
      qb.andWhere('al.createdAt <= :to', { to: new Date(filters.to) });

    qb.orderBy('al.createdAt', 'DESC')
      .take(filters.limit ?? 50)
      .skip(filters.offset ?? 0);

    const [items, total] = await qb.getManyAndCount();
    return { items, total };
  }
}
