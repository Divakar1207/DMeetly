# DMeetly — Database Design

## 1. Schema Summary (`prisma/schema.prisma`)
All tables use UUID v4 primary keys (`@db.Uuid`), foreign key constraints, composite indexes, and UTC timestamps (`TIMESTAMPTZ(6)`).

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `users` | Accounts, roles (`ADMIN`, `HOST`, `PARTICIPANT`), status, password reset tokens | `UNIQUE(email)`, `INDEX(role, status)` |
| `refresh_tokens` | SHA-256 hashed rotating refresh tokens with `family_id` | `UNIQUE(token_hash)`, `INDEX(user_id, family_id)` |
| `meetings` | Room definitions, unique `meeting_code` (`MRD-XXXX-XXXX`), `room_name`, `max_participants` (`2..10`) | `UNIQUE(meeting_code)`, `UNIQUE(room_name)`, `CHECK(max_participants BETWEEN 2 AND 10)` |
| `meeting_participants` | Admissions, waiting room status (`WAITING`, `ADMITTED`, `REJECTED`, `LEFT`, `REMOVED`), host mute state | `UNIQUE(meeting_id, identity_key)`, `INDEX(meeting_id, admission_status)` |
| `meeting_invitations` | Tracked meeting invite tokens and expiration | `UNIQUE(invite_token_hash)`, `INDEX(meeting_id)` |
| `messages` | Persisted room text and system messages | `INDEX(meeting_id, created_at)` |
| `recordings` | MinIO object keys, bucket, Egress ID, size, duration, retention date (no media blobs) | `UNIQUE(egress_id)`, `UNIQUE(object_key)`, `INDEX(retention_until)` |
| `meeting_events` | Audit trail and idempotent LiveKit webhook log | `UNIQUE(external_event_id)`, `INDEX(meeting_id, created_at)` |

## 2. Atomic 10-Participant Admission
To prevent race conditions when 11+ users join simultaneously:
- **PostgreSQL / Prisma (`backend/src/meetings/meetings.module.ts`)**: Wraps admission in `prisma.$transaction(..., { isolationLevel: 'Serializable' })` and executes `SELECT id FROM meetings WHERE id = $1 FOR UPDATE` before counting `ADMITTED` participants.
- **Sandbox Runtime (`server/db.ts`)**: Uses a mutex-serialized transaction queue (`db.transaction(...)`) verified by `server/__tests__/api.test.ts` (12 concurrent join requests admit exactly 10 and reject 2 with HTTP 409).
