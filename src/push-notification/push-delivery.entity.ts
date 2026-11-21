import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PushNotificationEvent } from './push-notification-event.entity';
import { PushSubscription } from './push-subscription.entity';

export type PushDeliveryStatus =
  | 'pending'
  | 'sending'
  | 'sent'
  | 'expired'
  | 'failed';

@Entity('push_delivery')
@Index(
  'UQ_push_delivery_eventId_subscriptionId',
  ['eventId', 'subscriptionId'],
  {
    unique: true,
  },
)
export class PushDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PushNotificationEvent, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'eventId' })
  event: PushNotificationEvent;

  @Column()
  eventId: string;

  // SET NULL (not CASCADE) so expired/failed delivery rows remain after a
  // subscription is removed on 404/410 — needed for accurate event counters.
  @ManyToOne(() => PushSubscription, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'subscriptionId' })
  subscription: PushSubscription | null;

  @Column({ nullable: true })
  subscriptionId: string | null;

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status: PushDeliveryStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;
}
