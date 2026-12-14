import { MigrationInterface, QueryRunner } from 'typeorm';

export class PushNotifications1744600000000 implements MigrationInterface {
  name = 'PushNotifications1744600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "push_subscription" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "endpoint" text NOT NULL,
        "p256dh" text NOT NULL,
        "auth" text NOT NULL,
        "userId" uuid NOT NULL,
        "userAgent" character varying(512),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lastSuccessAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_push_subscription_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_push_subscription_userId" FOREIGN KEY ("userId")
          REFERENCES "user"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_push_subscription_endpoint" ON "push_subscription" ("endpoint")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "push_notification_event" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" character varying(64) NOT NULL,
        "dedupeKey" character varying(128) NOT NULL,
        "gameDate" character varying(32) NOT NULL,
        "payload" jsonb NOT NULL,
        "status" character varying(32) NOT NULL DEFAULT 'pending',
        "attempts" integer NOT NULL DEFAULT 0,
        "nextAttemptAt" TIMESTAMP WITH TIME ZONE,
        "claimedBy" character varying(128),
        "leaseExpiresAt" TIMESTAMP WITH TIME ZONE,
        "sent" integer NOT NULL DEFAULT 0,
        "expired" integer NOT NULL DEFAULT 0,
        "failed" integer NOT NULL DEFAULT 0,
        "lastError" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "completedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_push_notification_event_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_push_notification_event_dedupeKey" ON "push_notification_event" ("dedupeKey")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_push_notification_event_status_nextAttemptAt" ON "push_notification_event" ("status", "nextAttemptAt")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "push_delivery" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "eventId" uuid NOT NULL,
        "subscriptionId" uuid,
        "status" character varying(32) NOT NULL DEFAULT 'pending',
        "attempts" integer NOT NULL DEFAULT 0,
        "lastError" text,
        CONSTRAINT "PK_push_delivery_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_push_delivery_eventId" FOREIGN KEY ("eventId")
          REFERENCES "push_notification_event"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_push_delivery_subscriptionId" FOREIGN KEY ("subscriptionId")
          REFERENCES "push_subscription"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_push_delivery_eventId_subscriptionId" ON "push_delivery" ("eventId", "subscriptionId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_push_delivery_eventId_subscriptionId"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "push_delivery"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_push_notification_event_status_nextAttemptAt"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_push_notification_event_dedupeKey"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "push_notification_event"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_push_subscription_endpoint"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "push_subscription"`);
  }
}
