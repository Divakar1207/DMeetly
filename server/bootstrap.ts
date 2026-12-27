import { v4 as uuidv4 } from 'uuid';
import { db } from './db.ts';
import { hashPassword } from './security.ts';

export async function ensureDefaultAdmin(): Promise<void> {
  const adminEmail = (process.env.ADMIN_EMAIL || 'divakarbca2003@gmail.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Divakar@2003';

  await db.transaction((state) => {
    const existing = state.users.find((u) => u.email.toLowerCase() === adminEmail);
    const now = new Date().toISOString();

    if (!existing) {
      state.users.push({
        id: uuidv4(),
        email: adminEmail,
        passwordHash: hashPassword(adminPassword),
        fullName: 'Divakar',
        jobTitle: 'Workspace Administrator',
        avatarUrl: null,
        role: 'ADMIN',
        status: 'ACTIVE',
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      });
    } else if (existing.role !== 'ADMIN' || existing.status !== 'ACTIVE') {
      existing.role = 'ADMIN';
      existing.status = 'ACTIVE';
      existing.updatedAt = now;
    }
  });
}
