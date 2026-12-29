import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

type Config = {
  company: string; owner: string; people: string[];
  apps: Record<string, { name: string; about: string }>;
  projectsDir: string; repos: Record<string, string[]>;
  productionBackups: { app: string; dir: string } | null;
  blockedTerminals: string[];
};
// Pessoas, apps e pastas ficam em config.json, que não vai para o repositório.
export const config: Config = JSON.parse(readFileSync(process.env.BOT_CONFIG || 'config.json', 'utf8'));
config.projectsDir = config.projectsDir.replace(/^~/, homedir());
export const APPS = Object.keys(config.apps);
