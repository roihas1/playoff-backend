import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { In } from 'typeorm';
import * as webpush from 'web-push';
import { PushNotificationRepository } from './push-notification.repository';
import {
  PushNotificationEvent,
  PushNotificationEventStatus,
} from './push-notification-event.entity';
import { PushSubscription } from './push-subscription.entity';
import { SubscribePushDto } from './dto/subscribe-push.dto';

const SEND_CONCURRENCY = 10;
const MAX_DELIVERY_ATTEMPTS = 5;
const MAX_EVENT_ATTEMPTS = 10;

@Injectable()
export class PushNotificationService implements OnModuleInit {
  private readonly logger = new Logger('PushNotificationService', {
    timestamp: true,
  });
  private vapidConfigured = false;

  constructor(
    private readonly pushRepo: PushNotificationRepository,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const publicKey = this.configService.get<string>('VAPID_PUBLIC_KEY');
    const privateKey = this.configService.get<string>('VAPID_PRIVATE_KEY');
    const subject = this.configService.get<string>('VAPID_SUBJECT');

    if (publicKey && privateKey && subject) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      this.vapidConfigured = true;
      this.logger.log('Web Push VAPID configured; push delivery enabled');
    } else {
      this.vapidConfigured = false;
      this.logger.log(
        'Web Push VAPID keys missing; enqueue still works, worker will skip send',
      );
    }
  }

  isPushEnabled(): boolean {
    return this.vapidConfigured;
  }

  getPublicKey(): string | null {
    return this.configService.get<string>('VAPID_PUBLIC_KEY') ?? null;
  }

  async upsertSubscription(
    userId: string,
    dto: SubscribePushDto,
  ): Promise<PushSubscription> {
    this.logger.log(`Upsert push subscription userId=${userId}`);

    const existing = await this.pushRepo.subscriptionRepo.findOne({
      where: { endpoint: dto.endpoint },
    });

    if (existing) {
      existing.userId = userId;
      existing.p256dh = dto.keys.p256dh;
      existing.auth = dto.keys.auth;
      existing.userAgent = dto.userAgent?.slice(0, 512) ?? existing.userAgent;
      const saved = await this.pushRepo.subscriptionRepo.save(existing);
      this.logger.verbose(
        `Updated push subscription id=${saved.id} userId=${userId}`,
      );
      return saved;
    }

    const created = this.pushRepo.subscriptionRepo.create({
      endpoint: dto.endpoint,
      p256dh: dto.keys.p256dh,
      auth: dto.keys.auth,
      userId,
      userAgent: dto.userAgent?.slice(0, 512) ?? null,
    });
    const saved = await this.pushRepo.subscriptionRepo.save(created);
    this.logger.verbose(
      `Created push subscription id=${saved.id} userId=${userId}`,
    );
    return saved;
  }

  async removeSubscription(userId: string, endpoint: string): Promise<void> {
    this.logger.log(`Remove push subscription userId=${userId}`);
    const result = await this.pushRepo.subscriptionRepo.delete({
      userId,
      endpoint,
    });
    this.logger.verbose(
      `Removed push subscription userId=${userId} affected=${result.affected ?? 0}`,
    );
  }

  async isEndpointRegistered(
    userId: string,
    endpoint: string,
  ): Promise<boolean> {
    return this.pushRepo.hasSubscriptionForUser(userId, endpoint);
  }

  /**
   * Inserts a deduplicated outbox event. Never throws to the caller.
   */
  async enqueueNightlyResultsComplete(gameDate: string): Promise<void> {
    const dedupeKey = `nightly-results-complete:${gameDate}`;
    const payload = {
      title: "Last night's update is ready",
      body: 'Results and standings have been updated.',
      url: '/',
      tag: `nightly-results-${gameDate}`,
    };

    try {
      this.logger.log(
        `Enqueue nightly push gameDate=${gameDate} dedupeKey=${dedupeKey}`,
      );

      const result = await this.pushRepo
        .createQueryBuilder()
        .insert()
        .into(PushNotificationEvent)
        .values({
          type: 'nightly-results-complete',
          dedupeKey,
          gameDate,
          payload,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: null,
          claimedBy: null,
          leaseExpiresAt: null,
          sent: 0,
          expired: 0,
          failed: 0,
          lastError: null,
          completedAt: null,
        })
        .orIgnore()
        .returning('id')
        .execute();

      const created = (result.raw ?? []).length > 0;
      this.logger.verbose(
        `Enqueue nightly push gameDate=${gameDate} ${created ? 'created' : 'already_existed'}`,
      );
    } catch (error) {
      this.logger.error(
        `Enqueue nightly push failed gameDate=${gameDate}: ${error instanceof Error ? error.message : error}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async claimNextEvent(
    workerId: string,
    leaseMs: number,
  ): Promise<PushNotificationEvent | null> {
    return this.pushRepo.claimNextEvent(workerId, leaseMs);
  }

  async renewLease(
    eventId: string,
    workerId: string,
    leaseMs: number,
  ): Promise<boolean> {
    return this.pushRepo.renewLease(eventId, workerId, leaseMs);
  }

  /**
   * Process a claimed event: create deliveries, send with bounded concurrency.
   * Network I/O happens outside DB transactions.
   * Stops without finalizing if `signal` aborts (lease lost to another worker).
   */
  async processEvent(
    event: PushNotificationEvent,
    workerId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    this.logger.log(
      `Process push event id=${event.id} type=${event.type} gameDate=${event.gameDate} attempt=${event.attempts} worker=${workerId}`,
    );

    if (!this.vapidConfigured) {
      this.logger.log(
        `Skip send for event id=${event.id}: VAPID not configured`,
      );
      await this.finalizeEvent(event.id, workerId, {
        status: 'pending',
        nextAttemptAt: new Date(Date.now() + 60_000),
        claimedBy: null,
        leaseExpiresAt: null,
        lastError: 'VAPID not configured',
      });
      return;
    }

    if (event.attempts > MAX_EVENT_ATTEMPTS) {
      await this.finalizeEvent(event.id, workerId, {
        status: 'failed',
        completedAt: new Date(),
        claimedBy: null,
        leaseExpiresAt: null,
        lastError: `Exceeded max event attempts (${MAX_EVENT_ATTEMPTS})`,
      });
      return;
    }

    try {
      const subscriptions = await this.pushRepo.subscriptionRepo
        .createQueryBuilder('sub')
        .innerJoin('sub.user', 'user')
        .where('user.isActive = true')
        .getMany();

      await this.pushRepo.bulkInsertDeliveries(
        event.id,
        subscriptions.map((s) => s.id),
      );

      if (signal?.aborted) {
        this.logger.warn(
          `Abort push event id=${event.id}: lease lost before send`,
        );
        return;
      }

      const unfinished = await this.pushRepo.deliveryRepo.find({
        where: {
          eventId: event.id,
          status: In(['pending', 'failed']),
        },
      });

      const toSend = unfinished.filter(
        (d) => d.attempts < MAX_DELIVERY_ATTEMPTS,
      );
      this.logger.verbose(
        `Push event id=${event.id} subscriptions=${subscriptions.length} deliveriesToSend=${toSend.length}`,
      );

      const counts = { sent: 0, expired: 0, failed: 0 };
      await this.mapPool(toSend, SEND_CONCURRENCY, async (delivery) => {
        if (signal?.aborted) {
          return;
        }
        await this.sendOneDelivery(delivery.id, event.payload, counts);
      });

      if (signal?.aborted) {
        this.logger.warn(
          `Abort push event id=${event.id}: lease lost after send pool`,
        );
        return;
      }

      // Refresh counters from DB for accurate final status (includes prior runs).
      const [sent, expired, failed, stillOpen] = await Promise.all([
        this.pushRepo.deliveryRepo.count({
          where: { eventId: event.id, status: 'sent' },
        }),
        this.pushRepo.deliveryRepo.count({
          where: { eventId: event.id, status: 'expired' },
        }),
        this.pushRepo.deliveryRepo.count({
          where: { eventId: event.id, status: 'failed' },
        }),
        this.pushRepo.deliveryRepo.count({
          where: {
            eventId: event.id,
            status: In(['pending', 'failed', 'sending']),
          },
        }),
      ]);

      // pending with attempts < max still need retry; failed at max stay failed.
      const retryable = await this.pushRepo.deliveryRepo
        .createQueryBuilder('d')
        .where('d.eventId = :eventId', { eventId: event.id })
        .andWhere(
          `(d.status IN ('pending', 'sending') OR (d.status = 'failed' AND d.attempts < :maxAttempts))`,
          { maxAttempts: MAX_DELIVERY_ATTEMPTS },
        )
        .getCount();

      let status: PushNotificationEventStatus;
      let nextAttemptAt: Date | null = null;
      let completedAt: Date | null = null;

      if (retryable > 0) {
        status = 'pending';
        nextAttemptAt = new Date(
          Date.now() + this.backoffMs(Math.max(1, event.attempts)),
        );
      } else if (failed > 0 || expired > 0) {
        status = 'completed_with_errors';
        completedAt = new Date();
      } else {
        status = 'completed';
        completedAt = new Date();
      }

      const finalized = await this.finalizeEvent(event.id, workerId, {
        status,
        sent,
        expired,
        failed,
        nextAttemptAt,
        completedAt,
        claimedBy: null,
        leaseExpiresAt: null,
        lastError: null,
      });

      if (!finalized) {
        this.logger.warn(
          `Skip finalize push event id=${event.id}: no longer claimed by worker=${workerId}`,
        );
        return;
      }

      this.logger.verbose(
        `Push event id=${event.id} done status=${status} sent=${sent} expired=${expired} failed=${failed} stillOpen=${stillOpen} thisRun=${JSON.stringify(counts)}`,
      );
    } catch (error) {
      if (signal?.aborted) {
        this.logger.warn(
          `Abort push event id=${event.id} after error: lease lost`,
        );
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Push event id=${event.id} process failed: ${message}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.finalizeEvent(event.id, workerId, {
        status: 'pending',
        nextAttemptAt: new Date(
          Date.now() + this.backoffMs(Math.max(1, event.attempts)),
        ),
        claimedBy: null,
        leaseExpiresAt: null,
        lastError: message.slice(0, 2000),
      });
    }
  }

  private async sendOneDelivery(
    deliveryId: string,
    payload: Record<string, unknown>,
    counts: { sent: number; expired: number; failed: number },
  ): Promise<void> {
    const claimed = await this.pushRepo.claimDeliveryForSend(
      deliveryId,
      MAX_DELIVERY_ATTEMPTS,
    );
    if (!claimed) {
      return;
    }

    const sub = claimed.subscription;
    if (!sub) {
      claimed.status = 'failed';
      claimed.attempts += 1;
      claimed.lastError = 'Missing subscription relation';
      await this.pushRepo.deliveryRepo.save(claimed);
      counts.failed += 1;
      return;
    }

    let delivery = claimed;
    while (delivery.attempts < MAX_DELIVERY_ATTEMPTS) {
      try {
        // High urgency: Chrome/Android may delay or batch "normal" pushes.
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(payload),
          {
            TTL: 60 * 60 * 24,
            urgency: 'high',
          },
        );

        delivery.status = 'sent';
        delivery.attempts += 1;
        delivery.lastError = null;
        await this.pushRepo.deliveryRepo.save(delivery);
        await this.pushRepo.subscriptionRepo.update(sub.id, {
          lastSuccessAt: new Date(),
        });
        counts.sent += 1;
        return;
      } catch (error) {
        const statusCode = this.extractStatusCode(error);
        const message = error instanceof Error ? error.message : String(error);

        delivery.attempts += 1;
        delivery.lastError = message.slice(0, 2000);

        if (statusCode === 404 || statusCode === 410) {
          delivery.status = 'expired';
          await this.pushRepo.deliveryRepo.save(delivery);
          await this.pushRepo.deliveryRepo.update(
            {
              subscriptionId: sub.id,
              status: In(['pending', 'failed', 'sending']),
            },
            {
              status: 'expired',
              lastError: `Subscription gone (${statusCode})`,
            },
          );
          await this.pushRepo.subscriptionRepo.delete({ id: sub.id });
          counts.expired += 1;
          this.logger.verbose(
            `Deleted expired push subscription id=${sub.id} status=${statusCode}`,
          );
          return;
        }

        const isRetryable =
          statusCode === 429 ||
          (statusCode !== undefined && statusCode >= 500) ||
          statusCode === undefined;

        if (!isRetryable || delivery.attempts >= MAX_DELIVERY_ATTEMPTS) {
          delivery.status = 'failed';
          await this.pushRepo.deliveryRepo.save(delivery);
          counts.failed += 1;
          return;
        }

        // Release back to pending for another attempt (same worker inline retry).
        delivery.status = 'pending';
        await this.pushRepo.deliveryRepo.save(delivery);
        await this.sleep(this.backoffMs(delivery.attempts));

        const reclaimed = await this.pushRepo.claimDeliveryForSend(
          delivery.id,
          MAX_DELIVERY_ATTEMPTS,
        );
        if (!reclaimed) {
          return;
        }
        delivery = reclaimed;
      }
    }

    delivery.status = 'failed';
    await this.pushRepo.deliveryRepo.save(delivery);
    counts.failed += 1;
  }

  private async finalizeEvent(
    eventId: string,
    workerId: string,
    patch: Partial<PushNotificationEvent>,
  ): Promise<boolean> {
    return this.pushRepo.finalizeEventForWorker(eventId, workerId, patch);
  }

  private extractStatusCode(error: unknown): number | undefined {
    if (
      error &&
      typeof error === 'object' &&
      'statusCode' in error &&
      typeof (error as { statusCode: unknown }).statusCode === 'number'
    ) {
      return (error as { statusCode: number }).statusCode;
    }
    return undefined;
  }

  private backoffMs(attempt: number): number {
    const base = 1000 * Math.pow(2, Math.min(attempt, 6));
    const jitter = Math.floor(Math.random() * 500);
    return Math.min(base + jitter, 60_000);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async mapPool<T>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<void>,
  ): Promise<void> {
    if (items.length === 0) {
      return;
    }
    let index = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, items.length) },
      async () => {
        while (index < items.length) {
          const current = items[index++];
          await fn(current);
        }
      },
    );
    await Promise.all(workers);
  }
}
