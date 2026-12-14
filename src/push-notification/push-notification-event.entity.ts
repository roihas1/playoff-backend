import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type PushNotificationEventStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

export type PushNotificationEventType = 'nightly-results-complete';

@Entity('push_notification_event')
@Index('UQ_push_notification_event_dedupeKey', ['dedupeKey'], { unique: true })
@Index('IDX_push_notification_event_status_nextAttemptAt', [
  'status',
  'nextAttemptAt',
])
export class PushNotificationEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64 })
  type: PushNotificationEventType;

  @Column({ type: 'varchar', length: 128 })
  dedupeKey: string;

  @Column({ type: 'varchar', length: 32 })
  gameDate: string;

  @Column({ type: 'jsonb' })
  payload: Record<string, unknown>;

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status: PushNotificationEventStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  claimedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  leaseExpiresAt: Date | null;

  @Column({ type: 'int', default: 0 })
  sent: number;

  @Column({ type: 'int', default: 0 })
  expired: number;

  @Column({ type: 'int', default: 0 })
  failed: number;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
