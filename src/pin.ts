import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Saved = { salt: string; hash: string; failures: number; lockedUntil: number };
const TRIES = 3;
const LOCK = 3_600_000;
const digest = (pin: string, salt: string) => scryptSync(pin, Buffer.from(salt, 'hex'), 32);

export const looksLikePin = (text: string) => /^\d{6,12}$/.test(text.trim());
export function weak(pin: string): string | null {
  if (!looksLikePin(pin)) return 'O PIN tem de ter entre 6 e 12 algarismos.';
  const steps = new Set([...pin].slice(1).map((digit, index) => Number(digit) - Number(pin[index])));
  return steps.size === 1 && [-1, 0, 1].includes([...steps][0]!) ? 'Demasiado fácil de adivinhar.' : null;
}

// Só o hash fica no disco. As falhas também, para reiniciar o bot não dar novas tentativas.
export class Pin {
  private file: string;
  private now: () => number;
  constructor(file: string, now = Date.now) { this.file = file; this.now = now; }

  private read(): Saved | null { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : null; }
  private write(saved: Saved) { writeFileSync(this.file, JSON.stringify(saved), { mode: 0o600 }); }

  set(pin: string) {
    const salt = randomBytes(16).toString('hex');
    this.write({ salt, hash: digest(pin, salt).toString('hex'), failures: 0, lockedUntil: 0 });
  }
  get state(): 'por definir' | 'bloqueado' | 'pronto' {
    const saved = this.read();
    return !saved ? 'por definir' : saved.lockedUntil > this.now() ? 'bloqueado' : 'pronto';
  }
  check(pin: string): boolean {
    const saved = this.read();
    if (!saved || this.state !== 'pronto') return false;
    const right = timingSafeEqual(digest(pin.trim(), saved.salt), Buffer.from(saved.hash, 'hex'));
    const failures = right ? 0 : saved.failures + 1;
    this.write({ ...saved, failures: failures >= TRIES ? 0 : failures, lockedUntil: failures >= TRIES ? this.now() + LOCK : 0 });
    return right;
  }
}
