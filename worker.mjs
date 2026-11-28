// Runs in its own process so rendering never freezes the app window.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition, ensureBrowser } from "@remotion/renderer";
import { adaptUserCode } from "./code-adapter.mjs";

const send = (m) => process.send?.(m);
let serveUrl = "";
let lastHash = "";

function findLocalBrowser(browserDir) {
  if (process.env.BROWSER_EXECUTABLE && fs.existsSync(process.env.BROWSER_EXECUTABLE)) {
    return process.env.BROWSER_EXECUTABLE;
  }

  if (browserDir && fs.existsSync(browserDir)) {
    const stack = [browserDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) stack.push(full);
        else if (/^(chrome|chrome-headless-shell|chromium)(\.exe)?$/i.test(ent.name)) return full;
      }
    }
  }

  const localAppData = process.env.LOCALAPPDATA || "";
  const programFiles = process.env.PROGRAMFILES || "C:\\Program Files";
  const programFilesX86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";

  const candidates = process.platform === "win32"
    ? [
        path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
        path.join(programFiles, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      ]
    : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/google-chrome-stable",
          "/usr/bin/microsoft-edge",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/snap/bin/chromium",
        ];

  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

const initialBrowser = findLocalBrowser();
if (initialBrowser) {
  send({ type: "ready" });
} else {
  ensureBrowser().then(() => send({ type: "ready" }), () => send({ type: "ready" }));
}

process.on("message", async (m) => {
  if (m.type !== "render") return;
  try {
    let browserExecutable = findLocalBrowser(m.browserDir);
    if (!browserExecutable) {
      send({ type: "status", status: "preparing" });
      try {
        if (m.browserDir) await fsp.mkdir(m.browserDir, { recursive: true });
        await ensureBrowser(m.browserDir ? { dir: m.browserDir } : undefined);
        browserExecutable = findLocalBrowser(m.browserDir);
      } catch (e) {
        throw new Error("مرورگر Chrome یا Edge روی سیستم پیدا نشد و دانلود آفلاین ممکن نیست: " + (e?.message ?? e));
      }
    }

    if (m.hash !== lastHash || !serveUrl) {
      send({ type: "status", status: "bundling" });
      lastHash = "";
      const adapted = adaptUserCode(m.code);
      await fsp.mkdir(path.dirname(m.userFile), { recursive: true });
      await fsp.writeFile(m.userFile, adapted.tsx, "utf8");
      if (m.publicDir) await fsp.mkdir(m.publicDir, { recursive: true });

      serveUrl = await bundle({
        entryPoint: m.entry,
        outDir: m.bundleDir,
        publicDir: m.publicDir || null,
        webpackOverride: (c) => ({
          ...c,
          resolve: {
            ...c.resolve,
            alias: { ...c.resolve?.alias, "user-comp": m.userFile },
            modules: [...(c.resolve?.modules ?? ["node_modules"]), m.nm],
          },
        }),
      });
      lastHash = m.hash;
    }

    const inputProps = {
      width: m.width,
      height: m.height,
      fps: m.fps,
      seconds: m.seconds,
      customFonts: m.customFonts ?? [],
      typography: m.typography ?? undefined,
      subtitles: m.subtitles ?? [],
      audio: m.audio ?? null,
      isPreview: false,
    };

    const composition = await selectComposition({
      serveUrl,
      id: "Main",
      inputProps,
      ...(browserExecutable ? { browserExecutable } : {}),
    });

    send({ type: "status", status: "rendering" });
    let t = 0;
    await renderMedia({
      composition,
      serveUrl,
      inputProps,
      codec: "h264",
      audioCodec: "aac",
      audioBitrate: "192k",
      pixelFormat: "yuv420p",
      imageFormat: "jpeg",
      jpegQuality: 92,
      x264Preset: "veryfast",
      outputLocation: m.out,
      overwrite: true,
      concurrency: m.concurrency,
      ...(browserExecutable ? { browserExecutable } : {}),
      onProgress: ({ progress }) => {
        const n = Date.now();
        if (n - t > 200) {
          t = n;
          send({ type: "progress", progress });
        }
      },
    });
    send({ type: "done" });
  } catch (e) {
    send({ type: "error", error: String(e?.message ?? e).slice(0, 4000) });
  }
});
