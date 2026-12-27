# DMeetly — Testing & Verification Guide

## 1. Automated Backend Integration Tests
Run the automated Node.js test suite (`server/__tests__/api.test.ts`):
```bash
npm test
```
Covered invariants:
- Account registration and first-user `ADMIN` bootstrap
- JWT access token issuance and rotating refresh token flow
- Refresh token reuse detection (replaying a rotated token revokes the token family)
- Concurrent atomic admission ceiling: 12 simultaneous joins into a 10-seat meeting admit exactly 10 and reject 2 with HTTP `409 Conflict`
- RBAC enforcement: non-host users cannot start recordings or end meetings (`403 Forbidden`)
- Closed meeting lock: joining an ended meeting returns `410 Gone`

## 2. Manual Multi-Browser E2E Integration Checklist
1. **Authentication**: Register User A (Host/Admin) in Browser 1 and User B in Browser 2 (or use an incognito window).
2. **Pre-Join & Device Testing**: Create an instant meeting in Browser 1, verify camera preview and real-time microphone meter.
3. **Invite Link & Waiting Room**: Copy the invite URL (`/?join=MRD-...`), open in Browser 2, verify waiting room lobby if enabled, and admit from Browser 1's People panel.
4. **Media & Screen Share**: Verify bi-directional WebRTC video/audio, active-speaker highlight ring, device switching, and screen share prominence (`Share Screen` -> `Stop Sharing`).
5. **Real-Time Persisted Chat**: Exchange messages in both browsers, refresh Browser 2, rejoin, and confirm previous chat history loads from server storage.
6. **Host Moderation**: Mute User B from Browser 1; verify microphone mutes. Remove User B; verify disconnection and block on rejoin.
7. **Recording & Private Playback**: Start recording as Host, verify visible `Recording` badge and system chat notice in both browsers, stop recording, and confirm playback + download via signed URL in the Recording Library.
8. **Admin Console**: Open the `Admin` section as User A, change User B's role/status, inspect `Audit Logs`, and update recording retention days.
