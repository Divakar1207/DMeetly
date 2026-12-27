# DMeetly — Functional & Technical Specification

- **Product**: DMeetly Enterprise Video Conferencing Platform
- **Document Type**: Functional & Engineering Specification
- **Capacity Ceiling**: Up to **10 active participants** per meeting (`2..10` configurable per room)
- **Supported Runtimes**:
  - **Self-Hosted Production Stack**: Next.js + NestJS + PostgreSQL 16 (Prisma) + Redis 7 + LiveKit SFU/Egress + Coturn TURN/TURNS + MinIO S3 + Nginx TLS
  - **Integrated Application Runtime**: Express + Vite/React + Socket.IO + mutex-serialized storage (`server/db.ts`) + WebRTC P2P Mesh / LiveKit SFU

---

## 1. Product Scope & Goals

DMeetly is an independent, self-hosted enterprise video conferencing platform built for focused team collaboration without external cloud meeting dependencies.

### Core Objectives
1. Provide secure account registration, authentication, password recovery, and rotating session management.
2. Enable hosts to launch instant meetings or schedule rooms with shareable invite links (`/?join=MRD-XXXX-XXXX`).
3. Strictly enforce a transactional **maximum of 10 active participants** per room (`maxParticipants` clamped `2..10`).
4. Deliver bidirectional audio, camera video, screen sharing, active-speaker detection, waiting rooms, and host moderation.
5. Persist room chat messages and system notices across page reloads and reconnections.
6. Record meetings into private storage with RBAC-protected, time-limited signed playback and HTTP Range streaming.
7. Give workspace administrators full visibility over user-created meetings, live logged-in sessions, attendance, role/status management, audit logs, and retention policies.

---

## 2. User Personas & Role-Based Access Control (RBAC)

### 2.1 Roles
| Role / Identity | Assignment Rule | Primary Responsibilities |
| --- | --- | --- |
| `ADMIN` | Seeded default admin (`ADMIN_EMAIL`, default `divakarbca2003@gmail.com`) or first registered user; assignable by an existing `ADMIN` | Full workspace monitoring, user role/status governance, force session revocation, force-ending any meeting, viewing all recordings & audit logs, setting recording retention days. |
| `HOST` | Default role assigned to newly registered accounts after initial bootstrap | Create instant/scheduled meetings, admit/reject waiting room users, mute/remove participants, start/stop/delete recordings, end hosted meetings. |
| `PARTICIPANT` | Assigned by an `ADMIN` when downgrading host privileges | Join meetings, participate in media/screen-share/chat, view/download recordings for attended meetings, update own profile and password. |
| `GUEST` | Unauthenticated user joining via code/link (when `allowGuests = true`) | Pass pre-join check, wait in lobby if enabled, participate in admitted room media and chat. No dashboard or recording library access. |

### 2.2 Permission Matrix
| Capability | Guest | Participant | Host (Owner) | Admin |
| --- | --- | --- | --- | --- |
| Sign in / register / reset password | Yes | Yes | Yes | Yes |
| Update own profile & password | No | Yes | Yes | Yes |
| Create instant or scheduled meeting | No | Yes | Yes | Yes |
| Join meeting (`allowGuests = true`) | Yes | Yes | Yes | Yes |
| Join meeting (`allowGuests = false`) | No (`401`) | Yes | Yes | Yes |
| Admit / reject waiting participants | No | No | Yes (own room) | Yes (any room) |
| Mute or remove participants | No | No | Yes (own room) | Yes (any room) |
| Start / stop / upload / delete recording | No | No | Yes (own room) | Yes (any room) |
| End active meeting | No | No | Yes (own room) | Yes (any room) |
| Read persisted room chat (while admitted) | Yes | Yes | Yes | Yes |
| Stream / download authorized recording | No | Yes (attended) | Yes (own room) | Yes (any room) |
| View Admin Monitoring, Users, Sessions, Audit Logs | No (`403`) | No (`403`) | No (`403`) | Yes |

---

## 3. Functional Requirements & Acceptance Criteria

### FR-01: Authentication, Session Lifecycle & Interactive Login Stage
- **Description**: Users authenticate via email and password, register new accounts, or reset forgotten passwords. Unauthenticated invite links also allow quick-join into meetings from the header bar.
- **Functional Rules**:
  - Passwords must be at least 8 characters (`min(8)`, `max(128)`) and are hashed with a salted cryptographic KDF (`scrypt`/Argon2id) before persistence.
  - Default admin account (`divakarbca2003@gmail.com` unless overridden by `ADMIN_EMAIL` / `ADMIN_PASSWORD`) is ensured `ACTIVE` with role `ADMIN` at server bootstrap (`ensureDefaultAdmin`).
  - Successful `register` or `login` issues a short-lived JWT `accessToken`, a rotating JWT `refreshToken` bound to a `familyId`, updates `lastLoginAt`, and records a `USER_LOGIN` or `USER_REGISTERED` audit event.
  - Refresh rotation (`POST /auth/refresh`) marks the old refresh token `revokedAt` and links `replacedById`. Replaying a revoked/rotated token revokes every active token sharing that `familyId`.
  - Suspended accounts (`status !== 'ACTIVE'`) are blocked from signing in or refreshing tokens (`403 Forbidden`).
  - Password reset (`POST /auth/password-reset/request` + `confirm`) stores only a SHA-256 hash of a 30-minute opaque token and revokes all active refresh tokens upon confirmation.
  - Authentication routes enforce rate limiting (`30 requests / minute`).
  - **Login Stage Preview (`AuthScreen`)**: Displays three animated studio participants (**Divakar** · Host, **Mohan** · Speaking, **Praveen** · Ready) reacting to field focus (eye-tracking toward form inputs, hands shielding eyes when password is hidden, peeking when password visibility is toggled, greeting wave in registration mode), respecting `prefers-reduced-motion`.
- **Acceptance Criteria**:
  - Registering a duplicate email returns `409 Conflict`.
  - Replaying an already rotated refresh token returns `401 Unauthorized` and invalidates the entire session family.

---

### FR-02: Workspace Dashboard & Profile Management
- **Description**: Authenticated users land in the DMeetly workspace shell (`Dashboard`, `Meetings`, `Recordings`, `Profile`, plus `Admin` for administrators).
- **Functional Rules**:
  - Navigation adapts responsively between desktop sidebar and mobile/tablet horizontal strip, with accessible `Sign Out` controls in both desktop sidebar and mobile header.
  - Users can update `fullName` and `jobTitle` via `PATCH /users/me`.
  - Users can change their password via `POST /users/me/password` after verifying their current password.

---

### FR-03: Meeting Creation, Scheduling & Invitations
- **Description**: Hosts create instant or scheduled meetings with configurable access rules.
- **Functional Rules**:
  - `POST /meetings` accepts `title`, optional `description`, `instant` flag, `scheduledStartAt`/`scheduledEndAt`, `maxParticipants` (clamped `2..10`, default `10`), `allowGuests` (default `true`), and `waitingRoomEnabled` (default `false`).
  - Every meeting receives a unique `meetingCode` (`MRD-XXXX-XXXX`) and internal media `roomName` (`mrd_<16hex>`).
  - Instant meetings start immediately in `ACTIVE` status with `startedAt` set; scheduled meetings start in `SCHEDULED` status until the first admitted participant joins.
  - Invite links follow `/?join=MRD-XXXX-XXXX`; pasting either a full invite URL or raw code resolves via `GET /meetings/:id`.

---

### FR-04: Pre-Join Device Check & Waiting Room Lobby
- **Description**: Before entering a conference room, participants verify audio/video hardware and clear waiting room admission if enabled.
- **Functional Rules**:
  - `PreJoinScreen` fetches meeting metadata, previews camera video, enumerates audio/video input devices, and renders a live microphone input meter.
  - Guest users must supply a `guestName` (2–120 chars) when unauthenticated and `allowGuests === true`.
  - If `waitingRoomEnabled === true` and the caller is neither the host nor an `ADMIN` (and not previously `ADMITTED`), admission status becomes `WAITING`.
  - Waiting sockets join `waiting:<meetingId>` and `participant:<participantId>`, notifying the host (`participant:waiting`). When admitted or rejected by the host, the waiting client receives `participant:admitted` or `participant:rejected` in real time.

---

### FR-05: Atomic 10-Participant Admission & Capacity Enforcement
- **Description**: Room seat limits are strictly enforced on the server under concurrent join traffic.
- **Functional Rules**:
  - `POST /meetings/:id/join` executes inside a serialized transaction (`Serializable` isolation + `FOR UPDATE` row lock in PostgreSQL; mutex-serialized `db.transaction` in runtime store).
  - Counts participants where `meetingId === meeting.id` and `admissionStatus === 'ADMITTED'` (excluding the rejoining participant's own record).
  - If `activeAdmittedCount >= meeting.maxParticipants` (at most `10`), admission is rejected with `409 Conflict`.
  - Joining an `ENDED` or `CANCELLED` meeting returns `410 Gone`.
  - Rejoining after being `REMOVED` or `REJECTED` returns `403 Forbidden`.
  - Hosts admitting waiting participants via `POST /meetings/:id/admit/:participantId` are subject to the exact same `activeCount >= meeting.maxParticipants` check.
- **Acceptance Criteria**:
  - Under 12 concurrent join requests for a 10-seat room, **exactly 10** are admitted and **2** receive HTTP `409 Conflict`.

---

### FR-06: Live Media Transport & In-Room Controls
- **Description**: Real-time multi-participant audio, video, screen sharing, and presence sync inside `MeetingRoom`.
- **Functional Rules**:
  - `GET /system/capabilities` and `POST /meetings/:id/join` report active transport mode:
    - `livekit-sfu`: Server mints short-lived LiveKit JWT via `livekit-server-sdk` when `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` are configured.
    - `webrtc-p2p-mesh`: Built-in Socket.IO signaling (`rtc:offer`, `rtc:answer`, `rtc:ice-candidate`) with STUN/TURN ICE config (`TURN_URL`).
  - Participants can toggle microphone, camera, HD screen sharing, raise hand, switch devices, and view active-speaker highlights (`speaker:active` -> `speaker:updated`).
  - Host moderation state `isMutedByHost` and remote mute events (`host:mute-participant`) automatically mute the target's local microphone track.

---

### FR-07: Real-Time Persisted Meeting Chat & System Notices
- **Description**: In-room text chat synchronized in real time and stored persistently per meeting.
- **Functional Rules**:
  - Clients emit `chat:send` (`1..2000` trimmed characters) over an authenticated Socket.IO connection (`participantToken` JWT verified in handshake).
  - Server verifies the meeting is open and the sender has `admissionStatus === 'ADMITTED'`, persists the `TEXT` message in `messages`, and broadcasts `chat:message` to `room:<meetingId>`.
  - System events (`RECORDING_STARTED`, `RECORDING_STOPPED`) persist `SYSTEM` messages (`senderName: 'System Notice'`).
  - `GET /meetings/:id/messages` returns full chronological history to authorized/admitted members on reload or rejoin.

---

### FR-08: Host Moderation & Meeting Lifecycle Control
- **Description**: Hosts and admins control room membership and meeting termination.
- **Functional Rules**:
  - **Admit / Reject**: `POST /meetings/:id/admit/:participantId` and `POST /meetings/:id/reject/:participantId` update status and emit real-time socket notifications + `participants:changed`.
  - **Remote Mute**: `POST /meetings/:id/participants/:participantId/mute` sets `isMutedByHost = true`, mutes LiveKit track if active, emits `host:mute-participant`, and writes `PARTICIPANT_MUTED_BY_HOST`.
  - **Remove & Block**: `POST /meetings/:id/participants/:participantId/remove` sets `admissionStatus = 'REMOVED'` (cannot target the room's host), revokes LiveKit access, emits `participant:removed`, disconnects sockets, and blocks future rejoin (`403`).
  - **End Meeting**: `POST /meetings/:id/end` transitions meeting to `ENDED`, marks remaining `ADMITTED`/`WAITING` participants `LEFT`, completes active recordings, logs `MEETING_ENDED`, and broadcasts `meeting:ended`.

---

### FR-09: Private Recordings, Retention & Signed Streaming
- **Description**: Secure server-authorized meeting recordings with private playback and download.
- **Functional Rules**:
  - Only the meeting host or `ADMIN` can start (`POST /meetings/:id/recordings/start`), stop (`POST /meetings/:id/recordings/stop`), upload (`POST /meetings/:id/recordings/:recordingId/upload`, up to `250MB`), or delete (`DELETE /recordings/:id`) a recording.
  - Starting a recording requires `meeting.status === 'ACTIVE'` and prevents duplicate concurrent recordings (`409 Conflict`).
  - Recordings are stamped with `retentionUntil = now + recordingRetentionDays` (default `90` days).
  - Recording files are never stored inside database blobs; metadata tracks `objectKey`, `bucketName`, `mimeType`, `fileSizeBytes`, `durationSeconds`, and `egressId`.
  - Playback/download requires calling `GET /recordings/:id/sign` (RBAC-checked: `ADMIN`, meeting host, or participant), which returns a 5-minute HMAC-signed URL (`/api/v1/recordings/:id/download?token=...`).
  - `GET /recordings/:id/download` supports HTTP `Range` (`206 Partial Content` / `Accept-Ranges: bytes`) and sets `Cache-Control: private, no-store`.

---

### FR-10: Workspace Admin Monitoring & Governance
- **Description**: Dedicated monitoring dashboard (`AdminDashboardView`) restricted to `ADMIN` users (`403` for non-admins).
- **Functional Rules**:
  - **KPI Summary (`GET /admin/overview`)**: Total Users, Logged In Now (distinct users with unrevoked, unexpired refresh tokens), Active Meetings, All Meetings, Recordings, and Total Recording Storage Bytes.
  - **Meetings Monitor (`GET /admin/meetings`)**: Lists every user-created meeting with host name/email, meeting code, status, active vs total participant count, recording count, inspectable attendance modal (`GET /meetings/:id/participants`), and one-click `End` action for active rooms.
  - **Users & Live Sessions Monitor (`GET /admin/users`)**: Lists all accounts sorted by active login state (`isLoggedIn`), showing `activeSessionCount`, `lastLoginAt`, recent session IP/User-Agent details, hosted/attended meeting counts, role selector (`ADMIN` / `HOST` / `PARTICIPANT`), status selector (`ACTIVE` / `SUSPENDED` / `PENDING`), and `Sign Out All Sessions` (`POST /admin/users/:id/revoke-sessions`).
  - **Audit Logs (`GET /admin/audit-logs`)**: Displays the latest 150 `meeting_events` with resolved actor and meeting titles.
  - **Retention Policy (`PATCH /admin/settings/retention`)**: Updates `recordingRetentionDays` (`1..3650` integer).

---

## 4. State Machines

### 4.1 Meeting Status Lifecycle
```text
SCHEDULED ──(first ADMITTED join / admit)──▶ ACTIVE ──(host/admin /end)──▶ ENDED
    │                                                                        ▲
    └──────────────────────(host/admin /end or cancel)───────────────────────┘
```
- Joining a meeting in `ENDED` or `CANCELLED` always returns `410 Gone`.

### 4.2 Participant Admission Lifecycle
```text
Join Request ─┬─(waitingRoom=false OR isHost)──▶ ADMITTED ──(/leave or /end)──▶ LEFT
              │                                      │
              │                                (/remove by host)
              │                                      ▼
              └─(waitingRoom=true & !isHost)──▶ WAITING ──(/reject)──▶ REJECTED
                                                  │
                                            (/admit & seats < max)
                                                  ▼
                                               ADMITTED
```
- `REMOVED` and `REJECTED` are terminal blocks for that meeting (`403 Forbidden` on rejoin).

### 4.3 Recording Lifecycle
```text
START ──▶ RECORDING ──(stop)──▶ PROCESSING ──(webhook egress_ended / upload)──▶ COMPLETED ──(delete)──▶ DELETED
                                     │
                                (egress error)
                                     ▼
                                   FAILED
```

---

## 5. Non-Functional Requirements & Security Controls

| Category | Requirement / Implementation |
| --- | --- |
| **Password Security** | Salted `scrypt` (`server/security.ts`) / Argon2id (`backend/`); minimum length 8 characters; never returned in API payloads (`sanitizeUser`). |
| **Token Security** | Access JWT (`HS256`), Refresh JWT (`HS256`) stored as SHA-256 hash with `familyId` reuse detection; Participant Session JWT for Socket.IO handshake. |
| **Rate Limiting** | Auth routes: `30 req/min`; General API (`/api/v1`): `240 req/min` (`429 Too Many Requests`). |
| **Webhook Integrity** | `POST /webhooks/livekit` verifies LiveKit authorization signature and enforces idempotency via unique `externalEventId`. |
| **Private Storage** | Zero public bucket access; downloads gated by membership/host/admin RBAC + 5-minute signed token + `Cache-Control: private, no-store`. |
| **Responsive UI** | Supports mobile (`360px+`), tablet, and desktop viewports with zero unwanted horizontal overflow and `prefers-reduced-motion` support. |

---

## 6. HTTP Error Code Contract

| HTTP Status | Meaning | Typical Trigger |
| --- | --- | --- |
| `400 Bad Request` | Validation or state precondition error | Invalid Zod payload, missing guest display name, wrong current password, recording inactive room. |
| `401 Unauthorized` | Missing or invalid credentials/token | Invalid login, expired/replayed refresh token, guest join when `allowGuests = false`, expired signed download URL. |
| `403 Forbidden` | Authenticated but lacks permission | Non-host/non-admin moderation or recording control, accessing another room's recording, suspended account, `REMOVED`/`REJECTED` rejoin. |
| `404 Not Found` | Resource missing | Unknown meeting ID/code, user, participant, or recording file. |
| `409 Conflict` | Resource state conflict | Duplicate email registration, **10-participant room capacity reached**, recording already active. |
| `410 Gone` | Permanently closed resource | Attempting to join an `ENDED` or `CANCELLED` meeting. |
| `429 Too Many Requests` | Rate limit exceeded | Exceeding auth (`30/min`) or API (`240/min`) request budgets. |
