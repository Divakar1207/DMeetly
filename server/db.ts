import fs from 'node:fs';
import path from 'node:path';
import type { MeridianDatabaseSchema } from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'meridian-db.json');
export const RECORDINGS_DIR = path.join(DATA_DIR, 'recordings');

const DEFAULT_DB: MeridianDatabaseSchema = {
  users: [],
  refreshTokens: [],
  meetings: [],
  meetingParticipants: [],
  meetingInvitations: [],
  messages: [],
  recordings: [],
  meetingEvents: [],
  settings: {
    recordingRetentionDays: Number(process.env.RECORDING_RETENTION_DAYS || 90),
  },
};

function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

function loadFromDisk(): MeridianDatabaseSchema {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
    return structuredClone(DEFAULT_DB);
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as Partial<MeridianDatabaseSchema>;
  return {
    users: parsed.users ?? [],
    refreshTokens: parsed.refreshTokens ?? [],
    meetings: parsed.meetings ?? [],
    meetingParticipants: parsed.meetingParticipants ?? [],
    meetingInvitations: parsed.meetingInvitations ?? [],
    messages: parsed.messages ?? [],
    recordings: parsed.recordings ?? [],
    meetingEvents: parsed.meetingEvents ?? [],
    settings: parsed.settings ?? { recordingRetentionDays: 90 },
  };
}

function saveToDisk(db: MeridianDatabaseSchema): void {
  ensureDirs();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

class TransactionalStore {
  private mutex: Promise<void> = Promise.resolve();
  private state: MeridianDatabaseSchema;

  constructor() {
    this.state = loadFromDisk();
  }

  public async read<T>(fn: (db: Readonly<MeridianDatabaseSchema>) => T | Promise<T>): Promise<T> {
    return fn(this.state);
  }

  /**
   * Executes a serialized atomic transaction against the store.
   * Ensures concurrent room admissions cannot bypass the 10-participant ceiling.
   */
  public async transaction<T>(fn: (db: MeridianDatabaseSchema) => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const nextLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prevLock = this.mutex;
    this.mutex = nextLock;
    await prevLock;

    const snapshot = structuredClone(this.state);
    try {
      const result = await fn(snapshot);
      this.state = snapshot;
      saveToDisk(this.state);
      return result;
    } catch (error) {
      throw error;
    } finally {
      release();
    }
  }

  public resetForTests(): void {
    this.state = structuredClone(DEFAULT_DB);
    saveToDisk(this.state);
  }
}

export const db = new TransactionalStore();
