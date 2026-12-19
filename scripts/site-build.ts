/**
 * Builds the download and user-guide site (GitHub Pages: alitaherimotlagh.github.io/supermarket) into
 * site/dist:
 *   - site/public as it is (home page, styles, screenshots);
 *   - the Vazirmatn font from node_modules and the app's icon from the desktop app;
 *   - site/dist/guide/index.html: docs/user-guide.fa.md rendered into site/guide.html, so the guide
 *     has one home (the Markdown file) and the site follows it;
 *   - site/dist/changes/index.html: CHANGELOG.md rendered into site/changes.html (each version's notes).
 *
 *   node scripts/site-build.ts [--release <release.json>] [--tutorial <dir>]   the site; with the current
 *     release's release.json (an asset of the GitHub release) placed beside the page, which shows its
 *     downloads, and the training video's chapters (tutorial-web.tar.gz of the release) in /tutorial/
 *   node scripts/site-build.ts --app dist/web/help   the same guide inside the store app (npm run build)
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'site');
const dist = join(site, 'dist');

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Images in the guide point at site/public/img from docs/; the guide page (/guide/) reaches them at ../img. */
const imageSrc = (src: string) => src.replace(/^(\.\.\/)+site\/public\//, '../');

function inline(text: string): string {
  return esc(text)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
      return `<img src="${imageSrc(src)}" alt="${alt}" loading="lazy">`;
    })
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

export interface Heading {
  level: number;
  id: string;
  text: string;
}

/** The Markdown the guide uses: headings, paragraphs, lists, tables, images, bold, code and links. */
export function markdown(source: string): { html: string; headings: Heading[] } {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const headings: Heading[] = [];
  const used = new Set<string>();
  let i = 0;
  const slug = (text: string) => {
    const base = text
      .replace(/[*`()«»:،.؟?!]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const text = h[2]!.trim();
      const id = slug(text);
      if (level > 1) headings.push({ level, id, text });
      out.push(`<h${level} id="${esc(id)}">${inline(text)}</h${level}>`);
      i++;
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith('|')) {
        const cells = lines[i]!.trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        `<div class="table"><table><thead><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      );
      continue;
    }
    const list = /^(\s*)([-*]|\d+\.)\s+/.exec(line);
    if (list) {
      const ordered = /\d/.test(list[2]!);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
        let item = lines[i]!.replace(/^\s*([-*]|\d+\.)\s+/, '');
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) {
          item += ` ${lines[i]!.trim()}`;
          i++;
        }
        items.push(`<li>${inline(item)}</li>`);
      }
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    const image = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line);
    if (image) {
      out.push(
        `<figure><img src="${imageSrc(image[2]!)}" alt="${esc(image[1]!)}" loading="lazy"><figcaption>${inline(image[1]!)}</figcaption></figure>`,
      );
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|\||\s*([-*]|\d+\.)\s|!\[)/.test(lines[i]!)) {
      para.push(lines[i]!.trim());
      i++;
    }
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return { html: out.join('\n'), headings };
}

function copyShared(out: string) {
  cpSync(join(site, 'public', 'style.css'), join(out, 'style.css'));
  cpSync(join(root, 'desktop', 'src-tauri', 'icons', '128x128.png'), join(out, 'icon.png'));
  const fonts = join(root, 'node_modules', '@fontsource-variable', 'vazirmatn', 'files');
  mkdirSync(join(out, 'fonts'), { recursive: true });
  for (const subset of ['arabic', 'latin'])
    cpSync(
      join(fonts, `vazirmatn-${subset}-wght-normal.woff2`),
      join(out, 'fonts', `vazirmatn-${subset}.woff2`),
    );
}

/**
 * The guide page. `site`: /guide/ on the download site. `app`: self-contained (its own styles, fonts
 * and pictures beside it) for /help/ inside the store app, so help works without the internet; its
 * header leads back to the app, and it has no inline script (the app's CSP allows none).
 */
function guidePage(variant: 'site' | 'app'): string {
  const { html, headings } = markdown(readFileSync(join(root, 'docs', 'user-guide.fa.md'), 'utf8'));
  const toc = headings
    .filter((h) => h.level === 2)
    .map((h) => `<li><a href="#${esc(h.id)}">${esc(h.text.replace(/\*\*/g, ''))}</a></li>`)
    .join('\n');
  let page = readFileSync(join(site, 'guide.html'), 'utf8')
    .replace('<!-- toc -->', toc)
    .replace('<!-- guide -->', html);
  if (variant === 'app') {
    page = page
      .replaceAll('"../', '"./')
      .replace(
        /<nav aria-label="بخش‌ها">[\s\S]*?<\/nav>/,
        '<nav aria-label="بخش‌ها"><a href="/">بازگشت به برنامه</a></nav>',
      )
      .replace(/<a class="brand" href="[^"]*">/, '<a class="brand" href="/">')
      .replace('href="./#download"', 'href="https://alitaherimotlagh.github.io/supermarket/#download"')
      .replace(/<script>[\s\S]*?<\/script>/, '');
  }
  return page;
}

/**
 * The «تغییرات» page (/changes/): CHANGELOG.md, the text each GitHub release carries as its notes
 * (scripts/release-github.ts), so the site and the releases always say the same.
 */
export function changesPage(): string {
  const log = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const versions = log
    .slice(log.indexOf('\n## ') + 1)
    .replace(/^## (\S+)/gm, (_, v: string) => `## نسخه ${v.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!)}`);
  return readFileSync(join(site, 'changes.html'), 'utf8').replace(
    '<!-- changes -->',
    markdown(versions).html,
  );
}

function build(release: string | null, tutorial: string | null) {
  rmSync(dist, { recursive: true, force: true });
  cpSync(join(site, 'public'), dist, { recursive: true });
  if (release) cpSync(release, join(dist, 'release.json'));
  if (tutorial) cpSync(tutorial, join(dist, 'tutorial'), { recursive: true });
  copyShared(dist);
  mkdirSync(join(dist, 'guide'), { recursive: true });
  writeFileSync(join(dist, 'guide', 'index.html'), guidePage('site'));
  mkdirSync(join(dist, 'changes'), { recursive: true });
  writeFileSync(join(dist, 'changes', 'index.html'), changesPage());
  console.log(`✓ site built in ${dist}`);
}

/** The guide inside the store app (`--app dist/web/help`, run after the web app's build). */
function buildAppHelp(out: string) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  copyShared(out);
  cpSync(join(site, 'public', 'img'), join(out, 'img'), { recursive: true });
  writeFileSync(join(out, 'index.html'), guidePage('app'));
  console.log(`✓ in-app help built in ${out}`);
}

if (import.meta.main) {
  const app = process.argv.indexOf('--app');
  const release = process.argv.indexOf('--release');
  const tutorial = process.argv.indexOf('--tutorial');
  if (app > 0) buildAppHelp(resolve(process.argv[app + 1]!));
  else
    build(
      release > 0 ? resolve(process.argv[release + 1]!) : null,
      tutorial > 0 ? resolve(process.argv[tutorial + 1]!) : null,
    );
}
