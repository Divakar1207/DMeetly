-- Meridian Meet Initial PostgreSQL Migration
-- Enforces UUID primary keys, relational integrity, indexes, and 10-participant capacity constraints.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'HOST', 'PARTICIPANT');
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'PENDING');
CREATE TYPE "MeetingStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'ENDED', 'CANCELLED');
CREATE TYPE "ParticipantRole" AS ENUM ('HOST', 'PARTICIPANT', 'GUEST');
CREATE TYPE "AdmissionStatus" AS ENUM ('WAITING', 'ADMITTED', 'REJECTED', 'LEFT', 'REMOVED');
CREATE TYPE "MessageType" AS ENUM ('TEXT', 'SYSTEM');
CREATE TYPE "RecordingStatus" AS ENUM ('STARTING', 'RECORDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DELETED');

CREATE TABLE "users" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "email" VARCHAR(255) NOT NULL,
  "password_hash" VARCHAR(255) NOT NULL,
  "full_name" VARCHAR(120) NOT NULL,
  "job_title" VARCHAR(120),
  "avatar_url" VARCHAR(512),
  "role" "UserRole" NOT NULL DEFAULT 'HOST',
  "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
  "reset_token_hash" VARCHAR(128),
  "reset_token_expires_at" TIMESTAMPTZ(6),
  "last_login_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE INDEX "users_role_status_idx" ON "users"("role", "status");

CREATE TABLE "refresh_tokens" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "family_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "revoked_at" TIMESTAMPTZ(6),
  "replaced_by_id" UUID,
  "user_agent" VARCHAR(255),
  "ip_address" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");
CREATE INDEX "refresh_tokens_user_id_family_id_idx" ON "refresh_tokens"("user_id", "family_id");
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

CREATE TABLE "meetings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_code" VARCHAR(32) NOT NULL,
  "room_name" VARCHAR(128) NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "description" TEXT,
  "host_id" UUID NOT NULL,
  "status" "MeetingStatus" NOT NULL DEFAULT 'SCHEDULED',
  "max_participants" INTEGER NOT NULL DEFAULT 10 CHECK ("max_participants" BETWEEN 2 AND 10),
  "allow_guests" BOOLEAN NOT NULL DEFAULT true,
  "waiting_room_enabled" BOOLEAN NOT NULL DEFAULT false,
  "is_recording_active" BOOLEAN NOT NULL DEFAULT false,
  "scheduled_start_at" TIMESTAMPTZ(6),
  "scheduled_end_at" TIMESTAMPTZ(6),
  "started_at" TIMESTAMPTZ(6),
  "ended_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "meetings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "meetings_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "meetings_meeting_code_key" ON "meetings"("meeting_code");
CREATE UNIQUE INDEX "meetings_room_name_key" ON "meetings"("room_name");
CREATE INDEX "meetings_host_id_status_idx" ON "meetings"("host_id", "status");
CREATE INDEX "meetings_scheduled_start_at_idx" ON "meetings"("scheduled_start_at");

CREATE TABLE "meeting_participants" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" UUID NOT NULL,
  "user_id" UUID,
  "guest_name" VARCHAR(120),
  "identity_key" VARCHAR(128) NOT NULL,
  "role" "ParticipantRole" NOT NULL DEFAULT 'PARTICIPANT',
  "admission_status" "AdmissionStatus" NOT NULL DEFAULT 'WAITING',
  "is_muted_by_host" BOOLEAN NOT NULL DEFAULT false,
  "joined_at" TIMESTAMPTZ(6),
  "left_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "meeting_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "meeting_participants_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "meeting_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "meeting_participants_meeting_id_identity_key_key" ON "meeting_participants"("meeting_id", "identity_key");
CREATE INDEX "meeting_participants_meeting_id_admission_status_idx" ON "meeting_participants"("meeting_id", "admission_status");
CREATE INDEX "meeting_participants_user_id_idx" ON "meeting_participants"("user_id");

CREATE TABLE "meeting_invitations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" UUID NOT NULL,
  "invitee_email" VARCHAR(255),
  "invite_token_hash" VARCHAR(128) NOT NULL,
  "invited_by_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "meeting_invitations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "meeting_invitations_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "meeting_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "meeting_invitations_invite_token_hash_key" ON "meeting_invitations"("invite_token_hash");
CREATE INDEX "meeting_invitations_meeting_id_idx" ON "meeting_invitations"("meeting_id");
CREATE INDEX "meeting_invitations_expires_at_idx" ON "meeting_invitations"("expires_at");

CREATE TABLE "messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" UUID NOT NULL,
  "sender_participant_id" UUID,
  "sender_user_id" UUID,
  "sender_name" VARCHAR(120) NOT NULL,
  "content" TEXT NOT NULL,
  "message_type" "MessageType" NOT NULL DEFAULT 'TEXT',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "messages_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "messages_sender_participant_id_fkey" FOREIGN KEY ("sender_participant_id") REFERENCES "meeting_participants"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "messages_meeting_id_created_at_idx" ON "messages"("meeting_id", "created_at");

CREATE TABLE "recordings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" UUID NOT NULL,
  "started_by_id" UUID NOT NULL,
  "egress_id" VARCHAR(128),
  "status" "RecordingStatus" NOT NULL DEFAULT 'STARTING',
  "object_key" VARCHAR(512) NOT NULL,
  "bucket_name" VARCHAR(128) NOT NULL,
  "mime_type" VARCHAR(64) NOT NULL DEFAULT 'video/mp4',
  "file_size_bytes" BIGINT,
  "duration_seconds" INTEGER,
  "retention_until" TIMESTAMPTZ(6),
  "failure_reason" TEXT,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ended_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recordings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recordings_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "recordings_started_by_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "recordings_egress_id_key" ON "recordings"("egress_id");
CREATE UNIQUE INDEX "recordings_object_key_key" ON "recordings"("object_key");
CREATE INDEX "recordings_meeting_id_status_idx" ON "recordings"("meeting_id", "status");
CREATE INDEX "recordings_retention_until_idx" ON "recordings"("retention_until");

CREATE TABLE "meeting_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" UUID,
  "actor_user_id" UUID,
  "event_type" VARCHAR(100) NOT NULL,
  "external_event_id" VARCHAR(128),
  "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "ip_address" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "meeting_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "meeting_events_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "meeting_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "meeting_events_external_event_id_key" ON "meeting_events"("external_event_id");
CREATE INDEX "meeting_events_meeting_id_created_at_idx" ON "meeting_events"("meeting_id", "created_at");
CREATE INDEX "meeting_events_event_type_created_at_idx" ON "meeting_events"("event_type", "created_at");
