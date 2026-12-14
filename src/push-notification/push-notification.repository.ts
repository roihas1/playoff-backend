import { Injectable, Logger } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { PushNotificationEvent } from './push-notification-event.entity';
import { PushDelivery } from './push-delivery.entity';
import { PushSubscription } from './push-subscription.entity';

@Injectable()
export class PushNotificationRepository extends Repository<PushNotificationEvent> {
  private readonly logger = new Logger('PushNotificationRepository', {
    timestamp: true,
  });

  constructor(private readonly dataSource: DataSource) {
    super(PushNotificationEvent, dataSource.createEntityManager());
  }

  get subscriptionRepo(): Repository<PushSubscription> {
    return this.dataSource.getRepository(PushSubscription);
  }

  get deliveryRepo(): Repository<PushDelivery> {
    return this.dataSource.getRepository(PushDelivery);
  }

  /**
   * Atomically claim one due event (pending or lease-expired processing)
   * using FOR UPDATE SKIP LOCKED. No network I/O here.
   */
  async claimNextEvent(
    workerId: string,
    leaseMs: number,
  ): Promise<PushNotificationEvent | null> {
    return this.dataSource.transaction(async (manager) => {
      const rows: Array<{ id: string }> = await manager.query(
        `
        SELECT id
        FROM push_notification_event
        WHERE (
          (status = 'pending' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= NOW()))
          OR (
            status = 'processing'
            AND "leaseExpiresAt" IS NOT NULL
            AND "leaseExpiresAt" < NOW()
          )
        )
        ORDER BY "createdAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
        `,
      );

      if (!rows.length) {
        return null;
      }

      const id = rows[0].id;

      // Lease expiry uses Postgres NOW() so multi-instance clock skew cannot
      // expire a live lease early (or keep a dead one forever).
      await manager.query(
        `
        UPDATE push_notification_event
        SET
          status = 'processing',
          "claimedBy" = $2,
          "leaseExpiresAt" = NOW() + ($3 * INTERVAL '1 millisecond'),
          attempts = attempts + 1
        WHERE id = $1
        `,
        [id, workerId, leaseMs],
      );

      // Stuck mid-send rows from a previous owner become retryable.
      await manager.query(
        `
        UPDATE push_delivery
        SET status = 'pending'
        WHERE "eventId" = $1 AND status = 'sending'
        `,
        [id],
      );

      const event = await manager.findOne(PushNotificationEvent, {
        where: { id },
      });
      if (event) {
        this.logger.verbose(
          `Claimed push event id=${event.id} type=${event.type} attempts=${event.attempts} worker=${workerId}`,
        );
      }
      return event;
    });
  }

  async renewLease(
    eventId: string,
    workerId: string,
    leaseMs: number,
  ): Promise<boolean> {
    const result: Array<{ id: string }> = await this.dataSource.query(
      `
      UPDATE push_notification_event
      SET "leaseExpiresAt" = NOW() + ($3 * INTERVAL '1 millisecond')
      WHERE id = $1
        AND "claimedBy" = $2
        AND status = 'processing'
      RETURNING id
      `,
      [eventId, workerId, leaseMs],
    );
    return result.length > 0;
  }

  /**
   * Finalize only if this worker still owns the processing lease.
   * Returns false when ownership was lost (do not treat as success).
   */
  async finalizeEventForWorker(
    eventId: string,
    workerId: string,
    patch: Partial<PushNotificationEvent>,
  ): Promise<boolean> {
    const result = await this.createQueryBuilder()
      .update(PushNotificationEvent)
      .set(patch)
      .where('id = :eventId', { eventId })
      .andWhere('"claimedBy" = :workerId', { workerId })
      .andWhere('status = :status', { status: 'processing' })
      .execute();
    return (result.affected ?? 0) > 0;
  }

  /**
   * CAS-claim one delivery for sending so two workers cannot both web-push it.
   */
  async claimDeliveryForSend(
    deliveryId: string,
    maxAttempts: number,
  ): Promise<PushDelivery | null> {
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `
      UPDATE push_delivery
      SET status = 'sending'
      WHERE id = $1
        AND status IN ('pending', 'failed')
        AND attempts < $2
      RETURNING id
      `,
      [deliveryId, maxAttempts],
    );
    if (!rows.length) {
      return null;
    }
    return this.deliveryRepo.findOne({
      where: { id: deliveryId },
      relations: ['subscription'],
    });
  }

  async bulkInsertDeliveries(
    eventId: string,
    subscriptionIds: string[],
  ): Promise<number> {
    if (subscriptionIds.length === 0) {
      return 0;
    }

    const values = subscriptionIds.map((subscriptionId) => ({
      eventId,
      subscriptionId,
      status: 'pending' as const,
      attempts: 0,
      lastError: null,
    }));

    const result = await this.deliveryRepo
      .createQueryBuilder()
      .insert()
      .into(PushDelivery)
      .values(values)
      .orIgnore()
      .execute();

    return result.identifiers?.length ?? 0;
  }

  async hasSubscriptionForUser(
    userId: string,
    endpoint: string,
  ): Promise<boolean> {
    const count = await this.subscriptionRepo.count({
      where: { userId, endpoint },
    });
    return count > 0;
  }
}
