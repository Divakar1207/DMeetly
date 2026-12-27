# DMeetly — System Architecture

## 1. Overview
DMeetly is an independent, self-hosted enterprise video conferencing platform engineered for up to 10 active participants per room without third-party cloud conferencing dependencies (no Microsoft Teams, Zoom, or LiveKit Cloud).

### Runtime Topology
1. **Browser Client (`src/` sandbox runtime / `frontend/` Next.js App Router)**
   - React + TypeScript + Tailwind CSS (`#155A96` enterprise light dashboard, dark `#0B111A` conference room).
   - Connects to backend REST (`/api/v1/*`) and Socket.IO (`/socket.io/`) over HTTPS/WSS.
   - Connects to self-hosted LiveKit SFU (`wss://<YOUR_DOMAIN_NAME>/rtc`) via `livekit-client` when LiveKit credentials are configured, or falls back cleanly to built-in WebRTC Mesh signaling in local preview mode.
2. **Nginx Reverse Proxy (`infra/nginx/`)**
   - Terminates TLS 1.2/1.3 for HTTPS (`443/tcp`) and WSS (`/socket.io/`, `/rtc`).
   - Proxies `/api/` and `/socket.io/` to NestJS (`backend:4000`), `/rtc` to LiveKit (`livekit:7880`), and `/` to Next.js (`frontend:3000`).
   - **Important Media Path Note**: Nginx does NOT proxy UDP RTP media traffic. WebRTC media flows directly between browsers and LiveKit/Coturn over UDP (`50000-60000/udp`, `3478/udp`) and TCP/TLS (`7881/tcp`, `5349/tcp`).
3. **NestJS API & Socket.IO Backend (`backend/` & live `server.ts`)**
   - Enforces authentication (Argon2id/scrypt + JWT access tokens + rotating refresh tokens with family revocation).
   - Enforces RBAC (`ADMIN`, `HOST`, `PARTICIPANT`) and transactional 10-participant room admission.
   - Mints short-lived LiveKit room tokens exclusively on the server using `livekit-server-sdk`.
   - Verifies LiveKit webhook signatures and processes events idempotently via `meeting_events.external_event_id`.
4. **PostgreSQL 16 + Prisma ORM (`prisma/schema.prisma`)**
   - Stores users, refresh tokens, meetings, participants, invitations, persisted chat messages, recording metadata (object keys only, never media blobs), and audit events.
5. **Redis 7 (`infra/redis/redis.conf`)**
   - Coordinates LiveKit SFU room state, Egress job queues, and distributed API throttling.
6. **Self-Hosted LiveKit SFU & LiveKit Egress (`infra/livekit/`)**
   - Routes audio, camera video, and screen-share tracks with adaptive bitrate and active-speaker detection.
   - Egress headless Chromium compositor records room composites to MP4 directly into private MinIO storage.
7. **MinIO Private S3 Storage (`infra/docker-compose.yml`)**
   - Bucket `meridian-recordings` is configured with `mc anonymous set none` (zero public access).
   - Playback and downloads require RBAC validation and 5-minute presigned/HMAC-signed URLs.
8. **Coturn TURN/TURNS (`infra/coturn/turnserver.conf`)**
   - Relays media for participants behind symmetric NATs or strict corporate firewalls.

## 2. Missing Infrastructure Inputs (Required Before Production Launch)
Before deploying `/infra/docker-compose.yml`, supply these environment values in `.env`:
- `<YOUR_DOMAIN_NAME>`: Public FQDN pointing to the Ubuntu 24.04 LTS host.
- `<YOUR_PUBLIC_IPV4>`: Static public IPv4 address for LiveKit and Coturn `--external-ip`.
- TLS Certificate: Let's Encrypt certificate at `/etc/letsencrypt/live/<YOUR_DOMAIN_NAME>/`.
- Secrets: `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RECORDING_SIGNING_SECRET`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `TURN_SECRET`.
