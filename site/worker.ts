/**
 * The download site's Worker (supermarket.remixt.app). The pages are static assets (site/dist); the
 * installers and the release manifests live in the R2 bucket `supermarket-downloads`, written by
 * scripts/release-publish.ts:
 *
 *   release.json            the current release for the download page: version, date, files
 *   updates/latest.json     the desktop app's update manifest (Tauri updater, signed files)
 *   files/v<version>/<name> installers and update bundles, never changed once written
 *   files/webview2/<name>   Microsoft's WebView2 offline installer, for Windows PCs without it
 *
 * Routes: /download/<windows|mac-arm|mac-intel> redirects to the current installer; /files/… serves a
 * file with range requests, so an interrupted download resumes.
 */

interface R2Range {
  offset?: number;
  length?: number;
  suffix?: number;
}
interface R2Object {
  size: number;
  httpEtag: string;
  range?: R2Range;
  writeHttpMetadata(headers: Headers): void;
}
interface R2ObjectBody extends R2Object {
  body: ReadableStream;
}
interface R2Bucket {
  get(key: string, options?: { range?: Headers; onlyIf?: Headers }): Promise<R2ObjectBody | R2Object | null>;
  head(key: string): Promise<R2Object | null>;
}
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DOWNLOADS: R2Bucket;
}

export interface Release {
  version: string;
  date: string;
  files: Record<string, { name: string; size: number; sha256: string }>;
}

const MANIFESTS: Record<string, string> = {
  '/release.json': 'release.json',
  '/updates/latest.json': 'updates/latest.json',
};

const notFound = () =>
  new Response('یافت نشد', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });

async function manifest(env: Env, key: string, request: Request): Promise<Response> {
  const object = await env.DOWNLOADS.get(key);
  if (!object || !('body' in object)) return notFound();
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=60',
    // The GitHub Pages copy of the site reads the release from here.
    'access-control-allow-origin': '*',
    'x-content-type-options': 'nosniff',
    etag: object.httpEtag,
  });
  if (request.method === 'HEAD') return new Response(null, { headers });
  return new Response(object.body, { headers });
}

async function download(env: Env, platform: string, origin: string): Promise<Response> {
  const object = await env.DOWNLOADS.get('release.json');
  if (!object || !('body' in object)) return notFound();
  const release = (await new Response(object.body).json()) as Release;
  const file = release.files[platform];
  if (!file) return notFound();
  return new Response(null, {
    status: 302,
    headers: {
      location: `${origin}/files/v${release.version}/${encodeURIComponent(file.name)}`,
      'cache-control': 'no-store',
    },
  });
}

async function file(env: Env, request: Request, key: string): Promise<Response> {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const headers = new Headers({
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
    'content-disposition': `attachment; filename="${name}"`,
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    const head = await env.DOWNLOADS.head(key);
    if (!head) return notFound();
    head.writeHttpMetadata(headers);
    headers.set('etag', head.httpEtag);
    headers.set('content-length', String(head.size));
    return new Response(null, { headers });
  }
  const object = await env.DOWNLOADS.get(key, { range: request.headers, onlyIf: request.headers });
  if (!object) return notFound();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  if (!('body' in object)) return new Response(null, { status: 304, headers });
  const range = object.range;
  if (range && request.headers.has('range')) {
    const offset = range.suffix !== undefined ? object.size - range.suffix : (range.offset ?? 0);
    const length = range.suffix ?? range.length ?? object.size - offset;
    headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, { headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
    const key = MANIFESTS[path];
    if (key) return manifest(env, key, request);
    const platform = /^\/download\/([a-z-]+)\/?$/.exec(path)?.[1];
    if (platform) return download(env, platform, url.origin);
    if (/^\/files\/[\w.-]+\/[^/]+$/.test(path)) return file(env, request, decodeURIComponent(path.slice(1)));
    return env.ASSETS.fetch(request);
  },
};
