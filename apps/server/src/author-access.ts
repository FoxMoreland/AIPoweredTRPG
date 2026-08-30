import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

const SESSION_DURATION_MS = 30 * 60 * 1000;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

const PasswordFileSchema = z.object({
  version: z.literal(1),
  algorithm: z.literal('scrypt'),
  salt: z.string().regex(/^[a-f0-9]+$/u),
  hash: z.string().regex(/^[a-f0-9]{64}$/u),
  parameters: z.object({ N: z.number().int(), r: z.number().int(), p: z.number().int() }),
  createdAt: z.string().datetime(),
});

export class AuthorAccessError extends Error {
  constructor(
    public readonly code:
      | 'not_configured'
      | 'already_configured'
      | 'password_mismatch'
      | 'password_too_short'
      | 'invalid_password'
      | 'rate_limited'
      | 'access_file_corrupt',
    message: string,
  ) {
    super(message);
    this.name = 'AuthorAccessError';
  }
}

export interface AuthorAccessStatus {
  configured: boolean;
  unlocked: boolean;
  available: boolean;
  expiresAt: string | null;
}

export class AuthorAccessService {
  readonly #sessions = new Map<string, number>();
  readonly #failedAttempts: number[] = [];

  constructor(private readonly filename: string) {}

  async getStatus(token?: string): Promise<AuthorAccessStatus> {
    const file = await this.#readPasswordFile();
    const expires = token ? this.#validSessionExpiry(token) : null;
    return {
      configured: file.kind !== 'missing',
      available: file.kind !== 'corrupt',
      unlocked: expires !== null,
      expiresAt: expires ? new Date(expires).toISOString() : null,
    };
  }

  async setup(
    password: string,
    confirmation: string,
  ): Promise<{ token: string; expiresAt: string }> {
    const existing = await this.#readPasswordFile();
    if (existing.kind !== 'missing') {
      throw new AuthorAccessError(
        existing.kind === 'corrupt' ? 'access_file_corrupt' : 'already_configured',
        existing.kind === 'corrupt' ? '作者密码文件已损坏。' : '作者密码已经设置。',
      );
    }
    validatePassword(password, confirmation);
    const salt = randomBytes(16);
    const hash = await derive(password, salt);
    const record = PasswordFileSchema.parse({
      version: 1,
      algorithm: 'scrypt',
      salt: salt.toString('hex'),
      hash: hash.toString('hex'),
      parameters: { N: SCRYPT_OPTIONS.N, r: SCRYPT_OPTIONS.r, p: SCRYPT_OPTIONS.p },
      createdAt: new Date().toISOString(),
    });
    await mkdir(path.dirname(this.filename), { recursive: true });
    const temporaryFile = `${this.filename}.${randomBytes(8).toString('hex')}.tmp`;
    await writeFile(temporaryFile, `${JSON.stringify(record, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporaryFile, this.filename);
    return this.#createSession();
  }

  async unlock(password: string): Promise<{ token: string; expiresAt: string }> {
    this.#prune();
    if (this.#failedAttempts.length >= MAX_FAILURES)
      throw new AuthorAccessError('rate_limited', '错误尝试过多，请十分钟后再试。');
    const file = await this.#readPasswordFile();
    if (file.kind === 'missing')
      throw new AuthorAccessError('not_configured', '尚未设置作者密码。');
    if (file.kind === 'corrupt')
      throw new AuthorAccessError('access_file_corrupt', '作者密码文件已损坏。');

    const salt = Buffer.from(file.value.salt, 'hex');
    const expected = Buffer.from(file.value.hash, 'hex');
    const actual = await derive(password, salt);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      this.#failedAttempts.push(Date.now());
      throw new AuthorAccessError('invalid_password', '作者密码不正确。');
    }
    this.#failedAttempts.splice(0);
    return this.#createSession();
  }

  isUnlocked(token?: string): boolean {
    return token ? this.#validSessionExpiry(token) !== null : false;
  }

  lock(token?: string): void {
    if (token) this.#sessions.delete(token);
  }

  async #readPasswordFile(): Promise<
    | { kind: 'missing' }
    | { kind: 'corrupt' }
    | { kind: 'ready'; value: z.infer<typeof PasswordFileSchema> }
  > {
    try {
      const source = await readFile(this.filename, 'utf8');
      const parsed = PasswordFileSchema.safeParse(JSON.parse(source) as unknown);
      return parsed.success ? { kind: 'ready', value: parsed.data } : { kind: 'corrupt' };
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') return { kind: 'missing' };
      return { kind: 'corrupt' };
    }
  }

  #createSession(): { token: string; expiresAt: string } {
    const token = randomBytes(32).toString('base64url');
    const expires = Date.now() + SESSION_DURATION_MS;
    this.#sessions.set(token, expires);
    return { token, expiresAt: new Date(expires).toISOString() };
  }

  #validSessionExpiry(token: string): number | null {
    const expires = this.#sessions.get(token);
    if (!expires || expires <= Date.now()) {
      this.#sessions.delete(token);
      return null;
    }
    return expires;
  }

  #prune(): void {
    const threshold = Date.now() - FAILURE_WINDOW_MS;
    while (this.#failedAttempts[0] !== undefined && this.#failedAttempts[0] < threshold)
      this.#failedAttempts.shift();
    for (const [token, expires] of this.#sessions) {
      if (expires <= Date.now()) this.#sessions.delete(token);
    }
  }
}

function validatePassword(password: string, confirmation: string): void {
  if (password !== confirmation)
    throw new AuthorAccessError('password_mismatch', '两次输入的密码不一致。');
  if (password.length < 12)
    throw new AuthorAccessError('password_too_short', '作者密码至少需要12个字符。');
}

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, SCRYPT_OPTIONS, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
