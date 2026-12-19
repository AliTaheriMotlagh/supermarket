/**
 * The tutorial's words live in script.fa.md, apart from the code that drives the browser, so the
 * text can be edited without touching the recording. Each line there is `key: caption`; an optional
 * `key.say: …` line gives the narrator different words for the same caption (for example, keys
 * spelled out). Narration clips are made with edge-tts when it is installed, and cached by text.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

export type Line = { caption: string; say: string; audio: string | null; audioMs: number };
export type ChapterText = { id: string; title: string; lines: string[] };

export function parseScript(file: string) {
  const lines = new Map<string, Line>();
  const chapters: ChapterText[] = [];
  let chapter: ChapterText | null = null;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    const heading = /^#\s+(\d{2})\s+(.+)$/.exec(line);
    if (heading) {
      chapter = { id: heading[1], title: heading[2].trim(), lines: [] };
      chapters.push(chapter);
      continue;
    }
    const entry = /^([a-z][\w-]*)(\.say)?:\s*(.+)$/.exec(line);
    if (!entry || !chapter) continue;
    const key = `${chapter.id}.${entry[1]}`;
    if (entry[2]) {
      const existing = lines.get(key);
      if (!existing) throw new Error(`${key}.say comes before ${key}`);
      existing.say = entry[3];
    } else {
      if (lines.has(key)) throw new Error(`script.fa.md repeats ${key}`);
      lines.set(key, { caption: entry[3], say: entry[3].replace(/\*\*/g, ''), audio: null, audioMs: 0 });
      chapter.lines.push(key);
    }
  }
  return { lines, chapters };
}

const has = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

export function durationMs(file: string) {
  const out = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    file,
  ]);
  return Math.round(Number(String(out).trim()) * 1000);
}

/**
 * Makes a narration clip for every line (TUTORIAL_VOICE picks the voice; TUTORIAL_TTS=none turns
 * narration off). Returns false when no narration could be made: the video then has captions only.
 */
export async function narrate(lines: Map<string, Line>, cacheDir: string): Promise<boolean> {
  if (process.env.TUTORIAL_TTS === 'none') return false;
  if (!has('edge-tts', ['--help'])) {
    console.warn('edge-tts is not installed (pipx install edge-tts): the video gets captions only');
    return false;
  }
  const voice = process.env.TUTORIAL_VOICE ?? 'fa-IR-FaridNeural';
  const rate = process.env.TUTORIAL_RATE ?? '+0%';
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  fs.mkdirSync(cacheDir, { recursive: true });
  const todo = [...lines.values()];
  let failed = 0;
  const work = async () => {
    for (let line = todo.shift(); line; line = todo.shift()) {
      const hash = createHash('sha1').update(`${voice}|${rate}|${line.say}`).digest('hex').slice(0, 16);
      const file = `${cacheDir}/${hash}.mp3`;
      for (let attempt = 0; attempt < 3 && !fs.existsSync(file); attempt++) {
        const args = [
          '--voice',
          voice,
          `--rate=${rate}`,
          '--text',
          line.say,
          '--write-media',
          `${file}.part`,
        ];
        if (proxy) args.push('--proxy', proxy);
        try {
          await new Promise<void>((resolve, reject) =>
            execFile('edge-tts', args, { timeout: 60_000 }, (e) => (e ? reject(e) : resolve())),
          );
          fs.renameSync(`${file}.part`, file);
        } catch {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
      if (fs.existsSync(file)) {
        line.audio = file;
        line.audioMs = durationMs(file);
      } else failed++;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  if (failed) {
    console.warn(`${failed} narration clips could not be made: the video gets captions only`);
    for (const line of lines.values()) Object.assign(line, { audio: null, audioMs: 0 });
    return false;
  }
  return true;
}
