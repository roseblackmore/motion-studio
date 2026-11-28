import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exec, fork } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { createAI } from "./ai.mjs";
import { adaptUserCode } from "./code-adapter.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(ROOT, "app");
const MAX_CODE = 300_000;
const MAX_UPLOAD = 60 * 1024 * 1024;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const VENDOR = `
import * as React from "react";
import * as RDC from "react-dom/client";
import * as Remotion from "remotion";
import { Player } from "@remotion/player";

class EB extends React.Component {
  constructor(p) { super(p); this.state = { e: null }; }
  static getDerivedStateFromError(e) { return { e }; }
  componentDidUpdate(p) { if (p.k !== this.props.k && this.state.e) this.setState({ e: null }); }
  render() {
    return this.state.e
      ? React.createElement("pre", { style: { color: "#ff6369", padding: 16, whiteSpace: "pre-wrap", font: "12.5px monospace" } }, String(this.state.e.message || this.state.e))
      : this.props.children;
  }
}

function hexToRgba(hex, opacity) {
  const clean = (hex || "#000000").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0");
  const num = parseInt(full.slice(0, 6), 16);
  return "rgba(" + ((num >> 16) & 255) + "," + ((num >> 8) & 255) + "," + (num & 255) + "," + Math.min(1, Math.max(0, opacity)) + ")";
}

function PreviewWrapper(props) {
  const frame = Remotion.useCurrentFrame();
  const { fps } = Remotion.useVideoConfig();
  const currentSec = frame / Math.max(1, fps);
  const UserComp = props.userComp;
  const fonts = props.customFonts || [];
  const typo = props.typography || {};
  const subtitles = props.subtitles || [];
  const audio = props.audio || null;
  window.__MS_TYPO__ = typo;

  const fontFaceCss = fonts.map((f) => {
    const ext = f.file.split(".").pop().toLowerCase();
    const fmt = ext === "woff2" ? "woff2" : ext === "woff" ? "woff" : ext === "otf" ? "opentype" : "truetype";
    return '@font-face { font-family: "' + f.family + '"; src: url("/fonts/' + f.file + '") format("' + fmt + '"); font-display: block; }';
  }).join("\n");

  const rules = [];
  const textLeafSel = '.ms-user-layer :is(h1, h2, h3, h4, h5, h6, p, a, label, li, span, div:not(:has(*))):not(:is(h1, h2, h3, h4, h5, h6, p, a, label, li, span) *)';
  if (typo.fontFamily && typo.fontFamily !== "keep") {
    rules.push('.ms-user-layer, .ms-user-layer * { font-family: "' + typo.fontFamily + '", sans-serif !important; }');
  }
  if (typo.fontScale && typo.fontScale !== 100) {
    const mult = Math.max(0.25, Math.min(4, typo.fontScale / 100));
    rules.push(textLeafSel + ' { zoom: ' + mult + '; }');
  }
  if (typo.textColor) {
    rules.push('.ms-user-layer, .ms-user-layer * { color: ' + typo.textColor + ' !important; }');
  }
  if (typo.strokeWidth && typo.strokeWidth > 0) {
    rules.push('.ms-user-layer, .ms-user-layer * { -webkit-text-stroke: ' + typo.strokeWidth + 'px ' + (typo.strokeColor || "#000000") + '; paint-order: stroke fill; }');
  }
  if (typo.shadow) {
    rules.push('.ms-user-layer, .ms-user-layer * { text-shadow: 0 4px 18px rgba(0,0,0,0.85); }');
  }
  if (typo.offsetX || typo.offsetY) {
    rules.push(textLeafSel + ' { translate: ' + Number(typo.offsetX || 0) + 'px ' + Number(typo.offsetY || 0) + 'px; }');
  }

  const activeSubtitles = subtitles.filter((s) => s.text && s.text.trim().length > 0 && currentSec >= s.startSec && currentSec <= s.endSec);

  return React.createElement(
    Remotion.AbsoluteFill,
    { style: { overflow: "hidden", backgroundColor: "#000000" } },
    React.createElement("style", { dangerouslySetInnerHTML: { __html: fontFaceCss + "\n" + rules.join("\n") } }),
    React.createElement(Remotion.AbsoluteFill, { className: "ms-user-layer", style: { overflow: "hidden" } }, React.createElement(UserComp)),
    audio && audio.file
      ? React.createElement(Remotion.Audio, {
          src: "/audio/" + audio.file,
          volume: typeof audio.volume === "number" ? audio.volume : 1,
          startFrom: Math.max(0, Math.round((audio.startSec || 0) * fps)),
          loop: Boolean(audio.loop),
        })
      : null,
    React.createElement(
      Remotion.AbsoluteFill,
      { style: { pointerEvents: "none", overflow: "hidden" } },
      activeSubtitles.map((cue) => {
        const hasBg = (cue.bgOpacity || 0) > 0.01;
        const strokeW = Number(cue.strokeWidth || 0);
        return React.createElement(
          "div",
          {
            key: cue.id,
            dir: "auto",
            style: {
              position: "absolute",
              left: cue.x + "%",
              top: cue.y + "%",
              transform: "translate(-50%, -50%)",
              maxWidth: "90%",
              textAlign: cue.align || "center",
              unicodeBidi: "plaintext",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontFamily: cue.fontFamily && cue.fontFamily !== "keep" ? '"' + cue.fontFamily + '", sans-serif' : "Tahoma, sans-serif",
              fontSize: Math.max(10, Number(cue.fontSize || 48)) + "px",
              fontWeight: cue.bold ? 800 : 500,
              lineHeight: 1.35,
              color: cue.color || "#ffffff",
              backgroundColor: hasBg ? hexToRgba(cue.bgColor || "#000000", cue.bgOpacity) : "transparent",
              padding: hasBg ? "0.28em 0.65em" : "0.1em 0.25em",
              borderRadius: hasBg ? "0.35em" : 0,
              WebkitTextStroke: strokeW > 0 ? strokeW + "px " + (cue.strokeColor || "#000000") : undefined,
              paintOrder: "stroke fill",
              textShadow: cue.shadow ? "0 4px 16px rgba(0,0,0,0.9), 0 1px 3px rgba(0,0,0,0.95)" : undefined,
            },
          },
          cue.text
        );
      })
    )
  );
}

let root;
let playerRef = React.createRef();
window.MotionPreview = {
  deps: { react: { ...React }, remotion: { ...Remotion } },
  getCurrentFrame() {
    try { return playerRef.current ? playerRef.current.getCurrentFrame() : 0; } catch { return 0; }
  },
  mount(el, o) {
    root = root || RDC.createRoot(el);
    root.render(
      React.createElement(
        EB,
        { k: o.key },
        React.createElement(Player, {
          ref: playerRef,
          key: o.key,
          component: PreviewWrapper,
          inputProps: {
            userComp: o.component,
            customFonts: o.customFonts || [],
            typography: o.typography || {},
            subtitles: o.subtitles || [],
            audio: o.audio || null,
          },
          compositionWidth: o.width,
          compositionHeight: o.height,
          fps: o.fps,
          durationInFrames: o.frames,
          controls: true,
          loop: true,
          autoPlay: true,
          acknowledgeRemotionLicense: true,
          style: { width: "100%", height: "100%" },
        })
      )
    );
  },
};`;

const clamp = (v, min, max, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
};
const even = (n) => n - (n % 2);
const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};
const readJson = (req, limit = MAX_CODE + 10_000) =>
  new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > limit) {
        reject(new Error("حجم درخواست بیش از حد مجاز است."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("فرمت JSON نامعتبر است."));
      }
    });
    req.on("error", reject);
  });

async function compile(rawCode) {
  try {
    const adapted = adaptUserCode(rawCode);
    const r = await esbuild.transform(adapted.tsx, {
      loader: "tsx",
      format: "cjs",
      jsx: "transform",
      target: "es2020",
    });
    return { js: r.code, mode: adapted.mode, label: adapted.label };
  } catch (e) {
    const m = e.errors?.[0];
    return { error: m ? `Line ${m.location?.line ?? "?"}: ${m.text}` : String(e.message ?? e) };
  }
}

let vendorP;
const vendor = () =>
  (vendorP ??= esbuild
    .build({
      stdin: { contents: VENDOR, resolveDir: ROOT, loader: "js" },
      bundle: true,
      format: "iife",
      write: false,
      minify: true,
      platform: "browser",
      target: "es2020",
      define: { "process.env.NODE_ENV": '"production"' },
    })
    .then((r) => r.outputFiles[0].text)
    .catch((e) => {
      vendorP = undefined;
      throw e;
    }));

function serveFile(req, res, file, name) {
  let stat;
  try {
    stat = fs.statSync(file);
    if (!stat.isFile()) throw 0;
  } catch {
    return send(res, 404, "Not found", "text/plain");
  }
  const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  let start = 0, end = stat.size - 1, code = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      return res.end();
    }
    code = 206;
  }
  const h = { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 };
  if (code === 206) h["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
  if (name) h["Content-Disposition"] = `attachment; filename="${name}"`;
  res.writeHead(code, h);
  fs.createReadStream(file, { start, end }).on("error", () => res.destroy()).pipe(res);
}

const sanitizeFilename = (name, allowedExts, fallbackExt) => {
  const base = path.basename(String(name || "file")).replace(/[^\w.\-؀-ۿ]+/g, "_");
  const ext = path.extname(base).toLowerCase();
  const safeExt = allowedExts.includes(ext) ? ext : fallbackExt;
  const stem = path.basename(base, path.extname(base)).slice(0, 48) || "asset";
  return `${stem}_${Date.now().toString(36)}${safeExt}`;
};

export async function start({ dataDir = path.join(ROOT, ".data"), port = 0 } = {}) {
  const OUT = path.join(dataDir, "out");
  const WORK = path.join(dataDir, "work");
  const PUBLIC_DIR = path.join(dataDir, "public");
  const FONTS_DIR = path.join(PUBLIC_DIR, "fonts");
  const AUDIO_DIR = path.join(PUBLIC_DIR, "audio");
  const BROWSER_DIR = path.join(dataDir, "browser");
  const FONTS_DB = path.join(dataDir, "fonts.json");

  await fsp.mkdir(OUT, { recursive: true });
  await fsp.mkdir(FONTS_DIR, { recursive: true });
  await fsp.mkdir(AUDIO_DIR, { recursive: true });

  for (const f of await fsp.readdir(OUT).catch(() => [])) {
    const p = path.join(OUT, f);
    if (Date.now() - (await fsp.stat(p).catch(() => ({ mtimeMs: Date.now() }))).mtimeMs > 3 * 86400_000) {
      fsp.rm(p, { force: true });
    }
  }

  let customFonts = [];
  try {
    customFonts = JSON.parse(await fsp.readFile(FONTS_DB, "utf8"));
  } catch {
    customFonts = [];
  }
  const saveFontsDb = async () => fsp.writeFile(FONTS_DB, JSON.stringify(customFonts, null, 2), "utf8");

  const ai = createAI(dataDir, compile);
  await ai.load();

  const jobs = new Map();
  const waiting = [];
  let current = null, worker = null, ready = false, closing = false;

  function spawn() {
    worker = fork(path.join(ROOT, "worker.mjs"), [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    try { os.setPriority(worker.pid, 10); } catch {}
    worker.on("message", (m) => {
      if (m.type === "ready") {
        ready = true;
        if (current?.job.status === "preparing") current.job.status = "queued";
        return;
      }
      const j = current?.job;
      if (!j) return;
      if (m.type === "status") j.status = m.status;
      else if (m.type === "progress") j.progress = m.progress;
      else if (m.type === "done") finish("done");
      else if (m.type === "error") { j.error = m.error; finish("error"); }
    });
    worker.on("exit", () => {
      ready = false;
      if (current) {
        if (current.job.status !== "cancelled") {
          current.job.error = "پردازشگر رندر متوقف شد. دوباره امتحان کنید.";
          current.job.status = "error";
        }
        finish();
      }
      if (!closing) setTimeout(spawn, 400);
    });
  }

  function finish(status) {
    if (!current) return;
    if (status) current.job.status = status;
    if (status === "done") current.job.progress = 1;
    current = null;
    next();
  }

  function next() {
    if (current || !worker) return;
    let item;
    while ((item = waiting.shift())) if (item.job.status === "queued") break; else item = null;
    if (!item) return;
    current = item;
    item.job.status = ready ? "bundling" : "preparing";
    worker.send({ type: "render", ...item.msg });
  }
  spawn();

  const cpus = os.cpus().length;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const p = decodeURIComponent(url.pathname);

      if (req.method === "POST" && p === "/api/compile") {
        const { code = "" } = await readJson(req);
        return send(res, 200, await compile(String(code)));
      }

      if (req.method === "GET" && p === "/api/fonts") {
        return send(res, 200, { fonts: customFonts });
      }

      if (req.method === "POST" && p === "/api/fonts/upload") {
        const b = await readJson(req, MAX_UPLOAD);
        const items = Array.isArray(b.files) ? b.files : [];
        for (const item of items) {
          if (!item?.dataBase64) continue;
          const safeFile = sanitizeFilename(item.name, [".ttf", ".otf", ".woff", ".woff2"], ".ttf");
          const buf = Buffer.from(String(item.dataBase64), "base64");
          if (buf.length > 25 * 1024 * 1024) continue;
          await fsp.writeFile(path.join(FONTS_DIR, safeFile), buf);
          const displayName = path.basename(String(item.name || safeFile), path.extname(String(item.name || safeFile))).slice(0, 40);
          const id = randomUUID().slice(0, 8);
          customFonts.push({ id, name: displayName, family: `CustomFont_${id}`, file: safeFile });
        }
        await saveFontsDb();
        return send(res, 200, { fonts: customFonts });
      }

      if (req.method === "POST" && p === "/api/fonts/delete") {
        const { id } = await readJson(req);
        const target = customFonts.find((f) => f.id === id);
        if (target) {
          await fsp.rm(path.join(FONTS_DIR, target.file), { force: true }).catch(() => {});
          customFonts = customFonts.filter((f) => f.id !== id);
          await saveFontsDb();
        }
        return send(res, 200, { fonts: customFonts });
      }

      if (req.method === "POST" && p === "/api/audio/upload") {
        const b = await readJson(req, MAX_UPLOAD);
        if (!b?.dataBase64) return send(res, 400, { error: "فایل صوتی ارسال نشده است." });
        const safeFile = sanitizeFilename(b.name, [".mp3", ".wav", ".ogg", ".m4a", ".aac", ".mp4", ".webm"], ".mp3");
        const buf = Buffer.from(String(b.dataBase64), "base64");
        await fsp.writeFile(path.join(AUDIO_DIR, safeFile), buf);
        return send(res, 200, { file: safeFile, name: String(b.name || safeFile) });
      }

      if (req.method === "POST" && p === "/api/render") {
        const b = await readJson(req, MAX_CODE + 100_000);
        const code = String(b.code ?? "");
        if (!code.trim() || code.length > MAX_CODE) return send(res, 400, { error: "کد خالی یا بیش از حد طولانی است." });
        const c = await compile(code);
        if (c.error) return send(res, 400, { error: c.error });

        const job = { id: randomUUID(), status: "queued", progress: 0, error: null };
        jobs.set(job.id, job);
        if (jobs.size > 40) jobs.delete(jobs.keys().next().value);

        const manifestHash = createHash("sha1")
          .update(JSON.stringify({ code, customFonts, typography: b.typography, subtitles: b.subtitles, audio: b.audio }))
          .digest("hex");

        const msg = {
          id: job.id,
          code,
          hash: manifestHash,
          entry: path.join(ROOT, "src", "index.ts"),
          userFile: path.join(WORK, "UserComp.tsx"),
          bundleDir: path.join(dataDir, "bundle"),
          publicDir: PUBLIC_DIR,
          browserDir: BROWSER_DIR,
          nm: path.join(ROOT, "node_modules"),
          out: path.join(OUT, `${job.id}.mp4`),
          width: even(clamp(b.width, 16, 3840, 1920)),
          height: even(clamp(b.height, 16, 3840, 1080)),
          fps: clamp(b.fps, 1, 120, 30),
          seconds: clamp(b.seconds, 1, 600, 5),
          customFonts,
          typography: b.typography ?? null,
          subtitles: Array.isArray(b.subtitles) ? b.subtitles : [],
          audio: b.audio ?? null,
          concurrency: b.mode === "fast" ? Math.max(1, cpus - 1) : Math.max(1, Math.floor(cpus / 2)),
        };
        waiting.push({ job, msg });
        next();
        return send(res, 200, { id: job.id });
      }

      if (req.method === "GET" && p.startsWith("/api/job/")) {
        const j = jobs.get(p.slice(9));
        return j ? send(res, 200, j) : send(res, 404, { error: "Unknown job." });
      }

      if (req.method === "POST" && p.startsWith("/api/cancel/")) {
        const j = jobs.get(p.slice(12));
        if (j && (j.status === "queued" || ["preparing", "bundling", "rendering"].includes(j.status))) {
          const running = current?.job === j;
          j.status = "cancelled";
          if (running) worker.kill();
        }
        return send(res, 200, { ok: true });
      }

      if (req.method === "POST" && p === "/api/ai") {
        const b = await readJson(req);
        const prompt = String(b.prompt ?? "").trim().slice(0, 4000);
        if (!prompt) return send(res, 400, { error: "Describe your idea first." });
        const size = {
          width: clamp(b.width, 16, 3840, 1920),
          height: clamp(b.height, 16, 3840, 1080),
          fps: clamp(b.fps, 1, 120, 30),
          seconds: clamp(b.seconds, 1, 600, 5),
        };
        const code = await ai.generate({ prompt, current: b.current ? String(b.current).slice(0, MAX_CODE) : "", size });
        return send(res, 200, { code });
      }

      if (p === "/api/settings") {
        if (req.method === "POST") await ai.update(await readJson(req));
        return send(res, 200, ai.info());
      }

      if (req.method === "GET" && p === "/vendor.js") return send(res, 200, await vendor(), MIME[".js"]);

      if (req.method === "GET" && p.startsWith("/fonts/")) {
        const file = path.resolve(FONTS_DIR, "." + p.slice(6));
        if (!file.startsWith(FONTS_DIR + path.sep)) return send(res, 403, "Forbidden", "text/plain");
        return serveFile(req, res, file);
      }

      if (req.method === "GET" && p.startsWith("/audio/")) {
        const file = path.resolve(AUDIO_DIR, "." + p.slice(6));
        if (!file.startsWith(AUDIO_DIR + path.sep)) return send(res, 403, "Forbidden", "text/plain");
        return serveFile(req, res, file);
      }

      if (req.method === "GET" && /^\/out\/[\w-]+\.mp4$/.test(p)) {
        return serveFile(req, res, path.join(OUT, path.basename(p)), url.searchParams.has("download") ? "motion-studio.mp4" : "");
      }

      if (req.method === "GET") {
        const file = path.resolve(APP, p === "/" ? "index.html" : "." + p);
        if (!file.startsWith(APP + path.sep)) return send(res, 403, "Forbidden", "text/plain");
        return serveFile(req, res, file);
      }

      send(res, 405, { error: "Method not allowed." });
    } catch (e) {
      send(res, 400, { error: String(e?.message ?? e) });
    }
  });

  const listen = (n) => new Promise((resolve, reject) => { server.once("error", reject); server.listen(n, "127.0.0.1", resolve); });
  try { await listen(port); } catch (e) { if (e.code !== "EADDRINUSE") throw e; await listen(0); }
  const close = () => { closing = true; worker?.kill(); server.close(); };
  process.on("exit", () => worker?.kill());
  return { port: server.address().port, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { port } = await start({ port: Number(process.env.PORT) || 3000 });
  const url = `http://localhost:${port}`;
  console.log(`Motion Studio running at ${url}`);
  if (!process.env.NO_OPEN) {
    exec(process.platform === "win32" ? `start "" ${url}` : process.platform === "darwin" ? `open ${url}` : `xdg-open ${url}`, () => {});
  }
}
