import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { config } from './config.ts';

const run = promisify(execFile);
export const MAX_SECONDS = 180;
const model = () => process.env.WHISPER_MODEL || 'data/modelo/ggml-large-v3-turbo-q5_0.bin';
let last: Promise<unknown> = Promise.resolve();

// O que o Whisper inventa quando só há silêncio ou ruído.
export function cleanTranscript(raw: string): string {
  const text = raw.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(legendas? (por|pela|da)|legendado por|subtitles by|obrigad[oa] por assistir|amara\.org)/i.test(text) || !/[\p{L}\d]/u.test(text) ? '' : text;
}

// Transcreve neste computador: o áudio não sai daqui e é apagado a seguir. Um de cada vez, porque ocupa a memória toda do modelo.
export function transcribe(audio: Buffer, names: string[] = []): Promise<string> {
  const next = last.then(async () => {
    if (!existsSync(model())) throw new Error('Falta o modelo do Whisper');
    const dir = await mkdtemp(join(tmpdir(), 'bot-audio-'));
    try {
      const [input, wav] = [join(dir, 'in.ogg'), join(dir, 'out.wav')];
      await writeFile(input, audio);
      await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', input, '-t', String(MAX_SECONDS), '-ar', '16000', '-ac', '1', wav], { timeout: 30_000 });
      // Em silêncio o Whisper inventa frases: sem som audível nem se tenta.
      const { stderr } = await run('ffmpeg', ['-nostdin', '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 30_000 });
      const peak = /max_volume: (-?[\d.]+) dB/.exec(stderr)?.[1];
      if (peak !== undefined && Number(peak) < -45) return '';
      const vocabulary = ['job', 'merge', 'PRD', ...Object.values(config.apps).map(app => app.name), ...names].join(', ');
      const { stdout } = await run('whisper-cli', ['-m', model(), '-l', process.env.WHISPER_LANGUAGE || 'pt', '-nt', '-np', '--prompt', `${vocabulary}.`, '-f', wav], { timeout: 180_000, maxBuffer: 1_000_000 });
      return cleanTranscript(stdout);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
  last = next.catch(() => {});
  return next;
}
