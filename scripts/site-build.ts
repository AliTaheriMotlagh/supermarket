/**
 * Builds the download and user-guide site (supermarket.remixt.app) into site/dist:
 *   - site/public as it is (home page, styles, screenshots);
 *   - the Vazirmatn font from node_modules and the app's icon from the desktop app;
 *   - site/dist/guide/index.html: docs/user-guide.fa.md rendered into site/guide.html, so the guide
 *     has one home (the Markdown file) and the site follows it.
 *
 *   node scripts/site-build.ts        then: cd site && npx wrangler deploy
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

function build() {
  rmSync(dist, { recursive: true, force: true });
  cpSync(join(site, 'public'), dist, { recursive: true });

  cpSync(join(root, 'desktop', 'src-tauri', 'icons', '128x128.png'), join(dist, 'icon.png'));
  const fonts = join(root, 'node_modules', '@fontsource-variable', 'vazirmatn', 'files');
  mkdirSync(join(dist, 'fonts'), { recursive: true });
  for (const subset of ['arabic', 'latin'])
    cpSync(
      join(fonts, `vazirmatn-${subset}-wght-normal.woff2`),
      join(dist, 'fonts', `vazirmatn-${subset}.woff2`),
    );

  const { html, headings } = markdown(readFileSync(join(root, 'docs', 'user-guide.fa.md'), 'utf8'));
  const toc = headings
    .filter((h) => h.level === 2)
    .map((h) => `<li><a href="#${esc(h.id)}">${esc(h.text.replace(/\*\*/g, ''))}</a></li>`)
    .join('\n');
  const page = readFileSync(join(site, 'guide.html'), 'utf8')
    .replace('<!-- toc -->', toc)
    .replace('<!-- guide -->', html);
  mkdirSync(join(dist, 'guide'), { recursive: true });
  writeFileSync(join(dist, 'guide', 'index.html'), page);
  console.log(`✓ site built in ${dist}`);
}

if (import.meta.main) build();
