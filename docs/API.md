# DMeetly — REST & WebSocket API Reference

Base URL: `/api/v1`

## Authentication & Users
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/system/capabilities` | Public | Report active media transport (`livekit-sfu` or `webrtc-p2p-mesh`), seat limit (`10`), and storage mode. |
| `POST` | `/auth/register` | Public | Register account (`ADMIN` for first user, `HOST` thereafter). Returns `accessToken` + `refreshToken`. |
| `POST` | `/auth/login` | Public | Authenticate with email/password, update `lastLoginAt`, issue token pair. |
| `POST` | `/auth/refresh` | Public | Rotate refresh token. Replaying a revoked token revokes the entire `familyId`. |
| `POST` | `/auth/logout` | Public | Revoke current refresh token and record `USER_LOGOUT`. |
| `POST` | `/auth/password-reset/request` | Public | Generate time-limited SHA-256 hashed reset token. |
| `POST` | `/auth/password-reset/confirm` | Public | Verify reset token, update password hash, revoke all active refresh tokens. |
| `GET` | `/users/me` | Bearer JWT | Fetch current user profile. |
| `PATCH` | `/users/me` | Bearer JWT | Update `fullName` or `jobTitle`. |
| `POST` | `/users/me/password` | Bearer JWT | Change password after verifying current password. |

## Meetings & Participants
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/meetings` | Bearer JWT | Create instant or scheduled meeting (`maxParticipants` clamped `2..10`). |
| `GET` | `/meetings` | Bearer JWT | List meetings hosted or attended by caller (all meetings for `ADMIN`). |
| `GET` | `/meetings/:id` | Optional | Look up meeting metadata by UUID or `MRD-XXXX-XXXX` code. |
| `POST` | `/meetings/:id/join` | Optional / Guest | Atomic admission check (`<= maxParticipants <= 10`). Returns `participantSessionToken` and LiveKit/WebRTC media config. |
| `POST` | `/meetings/:id/leave` | Session / JWT | Mark participant as `LEFT`. |
| `POST` | `/meetings/:id/end` | Host / Admin | Close meeting, disconnect participants, finalize active recordings. |
| `GET` | `/meetings/:id/participants` | Member / Host / Admin | List meeting attendance and waiting room entries. |
| `POST` | `/meetings/:id/admit/:participantId` | Host / Admin | Admit waiting participant into room (enforces room capacity). |
| `POST` | `/meetings/:id/reject/:participantId` | Host / Admin | Decline waiting participant. |
| `POST` | `/meetings/:id/participants/:participantId/mute` | Host / Admin | Mute participant audio track. |
| `POST` | `/meetings/:id/participants/:participantId/remove` | Host / Admin | Disconnect and block participant from room. |

## Chat, Recordings, Webhooks & Admin
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/meetings/:id/messages` | Admitted Member / Admin | Load persisted meeting chat and system notices. |
| `POST` | `/meetings/:id/recordings/start` | Host / Admin | Start LiveKit Egress MP4 composite or local MediaRecorder session. |
| `POST` | `/meetings/:id/recordings/stop` | Host / Admin | Stop active recording and transition to `PROCESSING`. |
| `POST` | `/meetings/:id/recordings/:recordingId/upload` | Host / Admin | Upload finalized MediaRecorder WebM/MP4 payload (up to 250 MB) in runtime mode. |
| `GET` | `/meetings/:id/recordings` | Member / Host / Admin | List recordings for a specific meeting. |
| `GET` | `/recordings` | Bearer JWT | List all recordings authorized for the current user. |
| `GET` | `/recordings/:id/sign` | Bearer JWT | Issue 5-minute signed URL for authorized playback/download. |
| `GET` | `/recordings/:id/download` | Signed Token / JWT | Stream recording with HTTP Range support (`Cache-Control: private, no-store`). |
| `DELETE` | `/recordings/:id` | Host / Admin | Remove recording object and mark `DELETED`. |
| `POST` | `/webhooks/livekit` | LiveKit Signature | Signature-verified, idempotent LiveKit room/egress event processor. |
| `GET` | `/admin/overview` | Admin | System totals (users, logged-in users count, active/total meetings, recordings, storage bytes). |
| `GET` | `/admin/meetings` | Admin | Monitor all user-created meetings with host identity, seat counts, and recording counts. |
| `GET` | `/admin/users` | Admin | List all user accounts with active session counts, IP/User-Agent metadata, and meeting activity. |
| `PATCH` | `/admin/users/:id` | Admin | Update user role or account status. |
| `POST` | `/admin/users/:id/revoke-sessions` | Admin | Revoke all active refresh sessions for a user account. |
| `GET` | `/admin/audit-logs` | Admin | Query recent `meeting_events` with actor and meeting details. |
| `PATCH` | `/admin/settings/retention` | Admin | Update default recording retention window (`1..3650` days). |

## Socket.IO Events (`/socket.io`)
- Client -> Server: `chat:send`, `media:state`, `speaker:active`, `room:sync-admitted`, `rtc:offer`, `rtc:answer`, `rtc:ice-candidate`
- Server -> Client: `chat:message`, `presence:snapshot`, `presence:joined`, `presence:updated`, `presence:left`, `speaker:updated`, `participant:waiting`, `participant:admitted`, `participant:rejected`, `participants:changed`, `host:mute-participant`, `participant:removed`, `recording:status`, `meeting:ended`, `room:error`
