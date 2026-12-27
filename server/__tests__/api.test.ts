import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { db } from '../db.ts';
import { createApiRouter } from '../routes/api.ts';

async function startTestServer() {
  db.resetForTests();
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/api/v1', createApiRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}/api/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('Auth rotation, atomic 10-participant capacity, RBAC, and closed meeting enforcement', async () => {
  const srv = await startTestServer();
  try {
    // 1. Register host (first user becomes ADMIN)
    const regHost = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'host@meridian.local',
        password: 'StrongPassword123!',
        fullName: 'Elena Vance',
      }),
    });
    assert.equal(regHost.status, 201);
    const hostData = (await regHost.json()) as {
      user: { id: string; role: string };
      accessToken: string;
      refreshToken: string;
    };
    assert.equal(hostData.user.role, 'ADMIN');

    // 2. Refresh token rotation + reuse detection
    const refreshRes = await fetch(`${srv.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: hostData.refreshToken }),
    });
    assert.equal(refreshRes.status, 200);
    const rotated = (await refreshRes.json()) as { accessToken: string; refreshToken: string };
    assert.notEqual(rotated.refreshToken, hostData.refreshToken);

    // Replaying the old refresh token must fail
    const replayRes = await fetch(`${srv.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: hostData.refreshToken }),
    });
    assert.equal(replayRes.status, 401);

    // 3. Re-login cleanly
    const loginRes = await fetch(`${srv.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'host@meridian.local', password: 'StrongPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = (await loginRes.json()) as { accessToken: string };

    // 4. Create meeting with max 10 participants
    const createRes = await fetch(`${srv.baseUrl}/meetings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginData.accessToken}`,
      },
      body: JSON.stringify({
        title: 'Quarterly Architecture Review',
        instant: true,
        allowGuests: true,
        maxParticipants: 10,
      }),
    });
    assert.equal(createRes.status, 201);
    const { meeting } = (await createRes.json()) as { meeting: { id: string; meetingCode: string } };

    // 5. Concurrent join stress test: 12 simultaneous join attempts must admit exactly 10 and reject 2
    const joinPromises = Array.from({ length: 12 }, (_, idx) =>
      fetch(`${srv.baseUrl}/meetings/${meeting.meetingCode}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestName: `Guest ${idx + 1}`,
          clientSessionId: `client-${idx + 1}`,
        }),
      }),
    );
    const joinResponses = await Promise.all(joinPromises);
    const okCount = joinResponses.filter((r) => r.status === 200).length;
    const fullCount = joinResponses.filter((r) => r.status === 409).length;
    assert.equal(okCount, 10);
    assert.equal(fullCount, 2);

    // 6. Unauthorized user cannot end meeting or start recording
    const regOther = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'member@meridian.local',
        password: 'StrongPassword123!',
        fullName: 'Marcus Cole',
      }),
    });
    const otherData = (await regOther.json()) as { accessToken: string };

    const unauthRecord = await fetch(`${srv.baseUrl}/meetings/${meeting.id}/recordings/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${otherData.accessToken}` },
    });
    assert.equal(unauthRecord.status, 403);

    const unauthEnd = await fetch(`${srv.baseUrl}/meetings/${meeting.id}/end`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${otherData.accessToken}` },
    });
    assert.equal(unauthEnd.status, 403);

    // 7. Host ends meeting -> subsequent joins return 410 Gone
    const endRes = await fetch(`${srv.baseUrl}/meetings/${meeting.id}/end`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${loginData.accessToken}` },
    });
    assert.equal(endRes.status, 200);

    const joinAfterEnd = await fetch(`${srv.baseUrl}/meetings/${meeting.meetingCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guestName: 'Latecomer', clientSessionId: 'late-1' }),
    });
    assert.equal(joinAfterEnd.status, 410);
  } finally {
    await srv.close();
    db.resetForTests();
  }
});
