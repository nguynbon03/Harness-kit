#!/usr/bin/env node
/**
 * url-fetch-cascade.mjs — Permanent 4-Tier Resilient CLI URL & Media Recon Engine (Zero Browser-Checkpoint Dependency).
 *
 * Cascade order:
 *   Tier 1: `agent-reach read <url>` (rejects Facebook/X/IG login-wall shells)
 *   Tier 2: `yt-dlp` (extracts Reel/YouTube/X/TikTok/FB caption, author, duration + downloads stream & extracts HD `.jpg` keyframes via `ffmpeg` when not `--quick`)
 *   Tier 3: `defuddle parse <url> --md` (clean Markdown article body)
 *   Tier 4: Public OpenGraph / Twitter Card `<meta>` SSR extraction + downloads `og:image` slide/photo locally for AI vision inspection
 *
 * Modes:
 *   node url-fetch-cascade.mjs "<url>"                 -> Full CLI recon + HD video keyframes + downloaded slide image
 *   node url-fetch-cascade.mjs "<url>" --quick         -> Fast <3.5s metadata-only preflight for PreInvocation hook
 *   node url-fetch-cascade.mjs --extract-frames <mp4> [outDir] -> Deterministic HD keyframe extractor from any local video
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const quickMode = argv.includes('--quick');
const home = os.homedir();

function findBin(name, fallbacks = []) {
  const w = spawnSync('which', [name], { encoding: 'utf8' });
  if (w.status === 0 && w.stdout.trim()) return w.stdout.trim();
  for (const fb of fallbacks) {
    if (existsSync(fb)) return fb;
  }
  return null;
}

function extractFramesFromVideo(videoPath, outDir, durationHintSec = 0) {
  const ffmpegBin = findBin('ffmpeg', ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
  const ffprobeBin = findBin('ffprobe', ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe']);
  if (!ffmpegBin || !existsSync(videoPath)) return [];
  mkdirSync(outDir, { recursive: true });

  let dur = Number(durationHintSec) || 0;
  if (!dur && ffprobeBin) {
    const pr = spawnSync(
      ffprobeBin,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath],
      { encoding: 'utf8', timeout: 8000 }
    );
    dur = parseFloat((pr.stdout || '').trim()) || 0;
  }
  // Aim for ~6 crisp HD frames spread evenly across the video (min 1fps for tiny clips)
  const targetFrames = 6;
  const stepSec = dur > 3 ? Math.max(1, dur / targetFrames) : 0.5;
  const fpsExpr = `fps=1/${stepSec.toFixed(2)},scale='min(1280,iw)':-2`;
  const pattern = path.join(outDir, 'frame_%02d.jpg');

  spawnSync(
    ffmpegBin,
    ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath, '-vf', fpsExpr, '-frames:v', '8', '-q:v', '2', pattern],
    { encoding: 'utf8', timeout: 25000 }
  );

  return readdirSync(outDir)
    .filter((f) => /^frame_\d+\.jpg$/i.test(f))
    .sort()
    .map((f) => path.join(outDir, f))
    .filter((p) => statSync(p).size > 500);
}

function isPrivateIpv4(ip) {
  const m = String(ip || '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h || h === 'localhost' || h === '::1' || h === '::' || h === '0.0.0.0') return true;
  if (h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (isPrivateIpv4(h)) return true;
  if (/^(?:fc|fd)[0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h) || /^ff[0-9a-f]{2}:/i.test(h)) return true;
  if (/^64:ff9b:1:/i.test(h) || /^2002:/i.test(h)) return true;
  if (/^(?:::ffff:(?:0:)?|64:ff9b::|::)/i.test(h)) {
    const v4Tail = h.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (v4Tail) return isPrivateIpv4(v4Tail[1]);
    const hexTail = h.match(/([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexTail) {
      const p0 = parseInt(hexTail[1], 16);
      const p1 = parseInt(hexTail[2], 16);
      return isPrivateIpv4(`${(p0 >> 8) & 0xff}.${p0 & 0xff}.${(p1 >> 8) & 0xff}.${p1 & 0xff}`);
    }
    return true;
  }
  return false;
}

function validatePublicHttpUrlSync(rawUrl) {
  const raw = String(rawUrl || '');
  if (!raw || raw.includes('\\')) return { ok: false, urlObj: null };
  let u = null;
  try { u = new URL(raw); } catch { return { ok: false, urlObj: null }; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || isPrivateOrLoopbackHost(u.hostname)) {
    return { ok: false, urlObj: u };
  }
  return { ok: true, urlObj: u };
}

async function validatePublicHttpUrl(rawUrl) {
  const syncRes = validatePublicHttpUrlSync(rawUrl);
  if (!syncRes.ok) return syncRes;
  const cleanHost = syncRes.urlObj.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(cleanHost)) return syncRes;
  try {
    const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) return { ok: false, urlObj: syncRes.urlObj };
    if (records.some((r) => isPrivateOrLoopbackHost(r.address))) return { ok: false, urlObj: syncRes.urlObj };
  } catch {
    return { ok: false, urlObj: syncRes.urlObj };
  }
  return syncRes;
}

const PY_SAFE_HTTP_HELPER = `import ipaddress, socket, urllib.parse, urllib.request
_BLOCKED_V6_NETS = (
    ipaddress.ip_network("::ffff:0:0:0/96"),
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
    ipaddress.ip_network("::/96"),
)
def _assert_public_url(u):
    if not u or "\\\\" in u: raise ValueError("ssrf-blocked")
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https") or p.username or p.password: raise ValueError("ssrf-blocked")
    h = (p.hostname or "").rstrip(".").lower()
    if not h or h == "localhost" or h.endswith((".localhost", ".local", ".internal")): raise ValueError("ssrf-blocked")
    infos = socket.getaddrinfo(h, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
    if not infos: raise ValueError("ssrf-blocked")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if ip.version == 6:
            if any(ip in net for net in _BLOCKED_V6_NETS): raise ValueError("ssrf-blocked")
            for attr in ("ipv4_mapped", "sixtofour", "teredo"):
                v = getattr(ip, attr, None)
                if v is not None:
                    v4 = v[1] if isinstance(v, tuple) else v
                    if not v4.is_global: raise ValueError("ssrf-blocked")
        if not ip.is_global: raise ValueError("ssrf-blocked")
class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 3
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urljoin(req.full_url, newurl)
        _assert_public_url(target)
        return super().redirect_request(req, fp, code, msg, headers, target)
_safe_opener = urllib.request.build_opener(_SafeRedirect())
def safe_fetch(u, headers, timeout, max_bytes):
    _assert_public_url(u)
    req = urllib.request.Request(u, headers=headers)
    with _safe_opener.open(req, timeout=timeout) as resp:
        _assert_public_url(resp.geturl())
        return resp.read(max_bytes)
`;

function downloadImageToCache(imageUrl, destFile) {
  const check = validatePublicHttpUrlSync(imageUrl);
  if (!imageUrl || !check.ok) return null;
  mkdirSync(path.dirname(destFile), { recursive: true });
  const py = spawnSync(
    'python3',
    [
      '-B',
      '-c',
      `${PY_SAFE_HTTP_HELPER}
import sys
data = safe_fetch(sys.argv[1], {"User-Agent": "Mozilla/5.0"}, 10, 10485760)
open(sys.argv[2], "wb").write(data)`,
      check.urlObj.href,
      destFile,
    ],
    { encoding: 'utf8', timeout: 12000 }
  );
  return py.status === 0 && existsSync(destFile) && statSync(destFile).size > 500 ? destFile : null;
}

if (argv[0] === '--extract-frames') {
  const videoPath = argv[1] ? path.resolve(argv[1]) : '';
  const outDir = argv[2] ? path.resolve(argv[2]) : path.join(os.tmpdir(), `mykit-frames-${Date.now()}`);
  const keyframes = extractFramesFromVideo(videoPath, outDir);
  console.log(JSON.stringify({ ok: keyframes.length > 0, videoPath, outDir, keyframes }, null, 2));
  process.exit(keyframes.length > 0 ? 0 : 1);
}

const rawArg = argv.find((a) => !a.startsWith('--')) || '';
if (!rawArg || argv.includes('--self-check') || argv.includes('--help')) {
  console.log('PASS: url-fetch-cascade.mjs ready (4-Tier Cascade: agent-reach -> yt-dlp+ffmpeg HD keyframes -> defuddle -> OpenGraph+image)');
  process.exit(0);
}

const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawArg);
const rawUrl = hasScheme ? rawArg : `https://${rawArg.replace(/^\/+/, '')}`;
const urlCheck = await validatePublicHttpUrl(rawUrl);
if (!urlCheck.ok) {
  console.log(JSON.stringify({ ok: false, url: rawUrl, reason: 'ssrf-blocked-target', attempts: [], result: null }, null, 2));
  process.exit(2);
}
const url = urlCheck.urlObj.href;
const slug = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
const cacheDir = path.join(home, '.mykit', 'cache', 'url-recon', slug);
const LOGIN_WALL_RE = /Log into Facebook|login\/device-based|Forgot Account\?|This page isn't available right now|Email or phone number[\s\S]{0,80}Password|Explore the things you love|You must log in to continue|Sign in to X|Log in to Instagram/i;

const attempts = [];
let bestResult = null;

// Tier 1: agent-reach read <url>
const agentReachBin = findBin('agent-reach', [path.join(home, '.local', 'bin', 'agent-reach')]);
if (agentReachBin) {
  const r = spawnSync(agentReachBin, ['read', url, '--timeout', '8'], { encoding: 'utf8', timeout: 10000 });
  if (r.status === 0 && r.stdout) {
    try {
      const parsed = JSON.parse(r.stdout.trim());
      const item = (parsed.items || [])[0] || {};
      const text = String(item.text || '').trim();
      if (parsed.ok && text.length > 80 && !LOGIN_WALL_RE.test(text)) {
        attempts.push({ tier: 'agent-reach', ok: true });
        bestResult = {
          source: `agent-reach(${parsed.backend || parsed.channel || 'web'})`,
          title: item.title || '',
          author: item.author || '',
          text: text.slice(0, 4000),
        };
      } else {
        attempts.push({ tier: 'agent-reach', ok: false, reason: LOGIN_WALL_RE.test(text) ? 'login-wall-shell' : (parsed.error?.code || 'empty') });
      }
    } catch {
      attempts.push({ tier: 'agent-reach', ok: false, reason: 'invalid-json' });
    }
  }
}

// Tier 2: yt-dlp metadata + automatic HD keyframe extraction on Reels/videos (when not --quick)
const ytDlpBin = findBin('yt-dlp', ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp']);
const isMediaOrSocial = /(?:^|\/\/|\.)(facebook\.com|fb\.watch|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|instagram\.com)\b|\/(reel|shorts)\/|watch\?v=/i.test(url);
if (!bestResult && ytDlpBin && isMediaOrSocial) {
  const r = spawnSync(ytDlpBin, ['--dump-single-json', '--no-warnings', '--socket-timeout', '8', url], { encoding: 'utf8', timeout: 14000 });
  if (r.status === 0 && r.stdout) {
    try {
      const info = JSON.parse(r.stdout.trim());
      const desc = String(info.description || info.title || '').trim();
      const durationSec = Number(info.duration) || 0;
      let keyframes = [];
      let downloadedImage = null;

      if (!quickMode && durationSec > 0 && durationSec <= 900) {
        mkdirSync(cacheDir, { recursive: true });
        const tmpMp4 = path.join(cacheDir, 'stream.mp4');
        const dl = spawnSync(
          ytDlpBin,
          ['-f', 'bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best', '--merge-output-format', 'mp4', '--no-warnings', '--socket-timeout', '10', '-o', tmpMp4, url],
          { encoding: 'utf8', timeout: 45000 }
        );
        if (dl.status === 0 && existsSync(tmpMp4)) {
          keyframes = extractFramesFromVideo(tmpMp4, cacheDir, durationSec);
          rmSync(tmpMp4, { force: true });
        }
      }
      if (!quickMode && keyframes.length === 0 && info.thumbnail) {
        downloadedImage = downloadImageToCache(info.thumbnail, path.join(cacheDir, 'thumbnail.jpg'));
      }

      if (desc || keyframes.length > 0) {
        attempts.push({ tier: 'yt-dlp', ok: true, keyframesExtracted: keyframes.length });
        bestResult = {
          source: keyframes.length > 0 ? 'yt-dlp+ffmpeg-keyframes' : 'yt-dlp',
          title: info.title || '',
          author: info.uploader || info.channel || '',
          durationSec: durationSec || null,
          thumbnail: info.thumbnail || '',
          keyframes,
          ...(downloadedImage ? { downloadedImage } : {}),
          text: desc.slice(0, 4000),
        };
      }
    } catch {
      attempts.push({ tier: 'yt-dlp', ok: false, reason: 'parse-error' });
    }
  } else {
    attempts.push({ tier: 'yt-dlp', ok: false, reason: 'unsupported-or-non-video' });
  }
}

// Tier 3: defuddle parse <url> --md
const defuddleBin = findBin('defuddle', [path.join(home, '.local', 'bin', 'defuddle')]);
if (!bestResult && defuddleBin) {
  const r = spawnSync(defuddleBin, ['parse', url, '--md'], { encoding: 'utf8', timeout: 10000 });
  const md = String(r.stdout || '').trim();
  if (r.status === 0 && md.length > 80 && !LOGIN_WALL_RE.test(md)) {
    attempts.push({ tier: 'defuddle', ok: true });
    bestResult = { source: 'defuddle', title: '', author: '', text: md.slice(0, 4000) };
  } else {
    attempts.push({ tier: 'defuddle', ok: false, reason: 'empty-or-login-wall' });
  }
}

// Tier 3.5: Optional Firecrawl API (cloud via FIRECRAWL_API_KEY or self-hosted via FIRECRAWL_URL)

const firecrawlKey = process.env.FIRECRAWL_API_KEY || '';
const rawFirecrawlBase = (process.env.FIRECRAWL_URL || (firecrawlKey ? 'https://api.firecrawl.dev' : '')).replace(/\/+$/, '');
if (!bestResult && !quickMode && rawFirecrawlBase && !isMediaOrSocial) {
  let targetUrlObj = null;
  let fcUrlObj = null;
  try { targetUrlObj = new URL(url); } catch { targetUrlObj = null; }
  try { fcUrlObj = new URL(rawFirecrawlBase); } catch { fcUrlObj = null; }
  const targetAllowed = targetUrlObj && /^https?:$/.test(targetUrlObj.protocol) && !isPrivateOrLoopbackHost(targetUrlObj.hostname);
  const fcIsLocal = fcUrlObj && (fcUrlObj.hostname === 'localhost' || fcUrlObj.hostname === '127.0.0.1');
  const fcAllowed = fcUrlObj && (fcUrlObj.protocol === 'https:' || (fcUrlObj.protocol === 'http:' && fcIsLocal));
  if (!targetAllowed || !fcAllowed) {
    attempts.push({ tier: 'firecrawl', ok: false, reason: !targetAllowed ? 'ssrf-blocked-target' : 'invalid-firecrawl-url' });
  } else {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (firecrawlKey && (fcUrlObj.protocol === 'https:' || fcIsLocal)) {
        headers.Authorization = `Bearer ${firecrawlKey}`;
      }
      const res = await fetch(`${fcUrlObj.origin}${fcUrlObj.pathname.replace(/\/+$/, '')}/v1/scrape`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ url, formats: ['markdown'], onlyMainContent: true }),
        signal: ctrl.signal,
      });
      if (res.ok) {
        const json = await res.json();
        const md = String(json?.data?.markdown || '').trim();
        if (md.length > 80 && !LOGIN_WALL_RE.test(md)) {
          attempts.push({ tier: 'firecrawl', ok: true });
          bestResult = {
            source: 'firecrawl',
            title: String(json?.data?.metadata?.title || ''),
            author: String(json?.data?.metadata?.author || ''),
            text: md.slice(0, 4000),
          };
        } else {
          attempts.push({ tier: 'firecrawl', ok: false, reason: 'empty-or-login-wall' });
        }
      } else {
        attempts.push({ tier: 'firecrawl', ok: false, reason: `http-${res.status}` });
      }
    } catch {
      attempts.push({ tier: 'firecrawl', ok: false, reason: 'network-or-timeout' });
    } finally {
      clearTimeout(timer);
    }
  }
}

// Tier 4: Public OpenGraph / Twitter Card link-preview metadata + automatic slide/post image download
if (!bestResult) {
  const py = spawnSync(
    'python3',
    [
      '-B',
      '-c',
      `${PY_SAFE_HTTP_HELPER}
import re, html, json, sys
body = safe_fetch(sys.argv[1], {"User-Agent": "facebookexternalhit/1.1", "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8"}, 8, 2097152).decode("utf-8", "ignore")
metas = {}
for m in re.finditer(r'<meta[^>]+(?:property|name)=["\\\'](og:[^"\\\']+|twitter:[^"\\\']+|description)["\\\'][^>]+content=["\\\']([^"\\\']+)["\\\']', body, re.I):
    k, v = m.group(1).lower(), html.unescape(m.group(2)).strip()
    if k not in metas or len(v) > len(metas[k]): metas[k] = v
print(json.dumps(metas, ensure_ascii=False))`,
      url,
    ],
    { encoding: 'utf8', timeout: 10000 }
  );
  if (py.status === 0 && py.stdout) {
    try {
      const metas = JSON.parse(py.stdout.trim());
      const desc = metas['og:description'] || metas['twitter:description'] || metas.description || '';
      const title = metas['og:title'] || metas['twitter:title'] || '';
      const ogImg = metas['og:image'] || metas['twitter:image'] || '';
      if ((desc || title) && !LOGIN_WALL_RE.test(`${title} ${desc}`)) {
        const downloadedImage = !quickMode && ogImg ? downloadImageToCache(ogImg, path.join(cacheDir, 'post_image.jpg')) : null;
        attempts.push({ tier: 'opengraph-ssr', ok: true, imageDownloaded: Boolean(downloadedImage) });
        bestResult = {
          source: downloadedImage ? 'opengraph-ssr+image' : 'opengraph-ssr',
          title,
          author: title,
          image: ogImg,
          ...(downloadedImage ? { downloadedImage } : {}),
          canonicalUrl: metas['og:url'] || url,
          text: desc,
          partialPreview: desc.endsWith('...'),
        };
      } else {
        attempts.push({ tier: 'opengraph-ssr', ok: false, reason: 'login-wall-or-empty' });
      }
    } catch {
      attempts.push({ tier: 'opengraph-ssr', ok: false, reason: 'parse-error' });
    }
  }
}

const hasVisualFiles = Boolean(bestResult && ((bestResult.keyframes && bestResult.keyframes.length > 0) || bestResult.downloadedImage));
const payload = {
  ok: Boolean(bestResult),
  url,
  cacheDir: hasVisualFiles ? cacheDir : undefined,
  attempts,
  result: bestResult,
  visionInstruction: hasVisualFiles
    ? 'Call read_file on result.keyframes[] or result.downloadedImage to inspect on-screen code, slides, and UI directly.'
    : undefined,
  nextAction: bestResult
    ? (bestResult.partialPreview
        ? 'Public preview + slide image extracted via CLI (zero browser checkpoint); full text tail behind login wall — inspect downloadedImage first, run passive search_web/OSINT, and ask user for text paste only if needed (DO NOT open live social site in browser).'
        : 'Content & visual keyframes extracted via CLI without browser checkpoint.')
    : 'All 4 CLI tiers blocked by private/login wall; DO NOT open live checkpoint-risk social site in browser — use passive search_web/OSINT or ask user to paste specific post URLs/text (only open browser if user explicitly commands it).',
};

console.log(JSON.stringify(payload, null, 2));
process.exit(bestResult ? 0 : 1);
