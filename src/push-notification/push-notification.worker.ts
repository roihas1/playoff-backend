import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { PushNotificationService } from './push-notification.service';

const INTERVAL_MS = 20_000;
const JITTER_MS = 5_000;
const LEASE_MS = 60_000;
const LEASE_RENEW_MS = 20_000;

@Injectable()
export class PushNotificationWorker {
  private readonly logger = new Logger('PushNotificationWorker', {
    timestamp: true,
  });
  private readonly workerId = `push-worker-${randomUUID()}`;
  private running = false;

  constructor(private readonly pushService: PushNotificationService) {}

  @Interval(INTERVAL_MS)
  async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    if (!this.pushService.isPushEnabled()) {
      return;
    }

    this.running = true;
    try {
      const jitter = Math.floor(Math.random() * JITTER_MS);
      await this.sleep(jitter);

      const event = await this.pushService.claimNextEvent(
        this.workerId,
        LEASE_MS,
      );
      if (!event) {
        return;
      }

      this.logger.log(
        `Worker claimed event id=${event.id} type=${event.type} worker=${this.workerId}`,
      );

      const abort = new AbortController();
      const renewTimer = setInterval(() => {
        void this.pushService
          .renewLease(event.id, this.workerId, LEASE_MS)
          .then((ok) => {
            if (!ok && !abort.signal.aborted) {
              this.logger.warn(
                `Lost push lease eventId=${event.id} worker=${this.workerId}; aborting send`,
              );
              abort.abort();
            }
          })
          .catch((err) => {
            this.logger.error(
              `Lease renew failed eventId=${event.id}: ${err instanceof Error ? err.message : err}`,
            );
            if (!abort.signal.aborted) {
              abort.abort();
            }
          });
      }, LEASE_RENEW_MS);

      try {
        await this.pushService.processEvent(event, this.workerId, abort.signal);
      } finally {
        clearInterval(renewTimer);
      }
    } catch (error) {
      this.logger.error(
        `Push worker tick failed: ${error instanceof Error ? error.message : error}`,
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.running = false;
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
