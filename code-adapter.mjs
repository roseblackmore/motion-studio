// Universal Code Adapter: converts Remotion TSX/JSX, Vanilla JS Canvas animations,
// and HTML/CSS/JS snippets into deterministic, bug-free Remotion components.

const REMOTION_APIS = [
  "AbsoluteFill",
  "Audio",
  "Composition",
  "Easing",
  "Freeze",
  "Img",
  "Loop",
  "OffthreadVideo",
  "Sequence",
  "Series",
  "Video",
  "interpolate",
  "interpolateColors",
  "measureSpring",
  "random",
  "spring",
  "staticFile",
  "useCurrentFrame",
  "useVideoConfig",
];

const REACT_HOOKS = [
  "useCallback",
  "useContext",
  "useEffect",
  "useId",
  "useLayoutEffect",
  "useMemo",
  "useReducer",
  "useRef",
  "useState",
];

export function stripMarkdownFences(raw) {
  const s = String(raw ?? "").trim();
  const m = s.match(/^```[\w+-]*\s*\r?\n([\s\S]*?)\r?\n```\s*$/);
  if (m) return m[1].trim();
  return s;
}

export function detectCodeMode(raw) {
  const code = stripMarkdownFences(raw);
  if (!code) return "remotion";

  const hasRemotionImport = /from\s+["']remotion["']/.test(code);
  const hasReactImport = /from\s+["']react["']/.test(code);
  const hasExportDefault = /\bexport\s+default\b/.test(code);
  const hasRemotionHook = /\b(useCurrentFrame|useVideoConfig|AbsoluteFill)\b/.test(code);

  if (hasRemotionImport || hasRemotionHook) return "remotion";

  const trimmed = code.trim();
  const startsWithHtml = /^(<!DOCTYPE|<html\b|<head\b|<body\b|<style\b|<div\b|<svg\b|<section\b|<main\b|<canvas\b)/i.test(trimmed);
  const hasScriptTag = /<script\b[^>]*>[\s\S]*?<\/script>/i.test(trimmed);
  if ((startsWithHtml || hasScriptTag) && !hasReactImport && !hasExportDefault) {
    return "html";
  }

  const hasJsxReturn =
    /return\s*\(\s*<[A-Za-z]/.test(code) ||
    /=>\s*\(\s*<[A-Za-z]/.test(code) ||
    /=>\s*<[A-Za-z]/.test(code);
  if (hasReactImport || hasJsxReturn || hasExportDefault) {
    return "remotion";
  }

  return "vanilla-js";
}

function normalizeRemotionTSX(raw) {
  let code = stripMarkdownFences(raw);

  const existingRemotion = new Set();
  const remotionImportRe = /import\s*\{([^}]*)\}\s*from\s*["']remotion["']\s*;?/g;
  let match;
  while ((match = remotionImportRe.exec(code)) !== null) {
    match[1].split(",").forEach((part) => {
      const clean = part.trim().split(/\s+as\s+/)[0].trim();
      if (clean) existingRemotion.add(clean);
    });
  }

  const neededRemotion = REMOTION_APIS.filter((api) => {
    if (existingRemotion.has(api)) return false;
    return new RegExp(`\\b${api}\\b`).test(code);
  });

  const hasDefaultReact = /import\s+React\b/.test(code) || /import\s+\*\s+as\s+React\b/.test(code);
  const existingReact = new Set();
  const reactImportRe = /import\s*(?:React\s*,\s*)?\{([^}]*)\}\s*from\s*["']react["']\s*;?/g;
  while ((match = reactImportRe.exec(code)) !== null) {
    match[1].split(",").forEach((part) => {
      const clean = part.trim().split(/\s+as\s+/)[0].trim();
      if (clean) existingReact.add(clean);
    });
  }
  const neededReact = REACT_HOOKS.filter((h) => {
    if (existingReact.has(h)) return false;
    return new RegExp(`\\b${h}\\b`).test(code);
  });

  const prefix = [];
  if (!hasDefaultReact && neededReact.length > 0) {
    prefix.push(`import React, { ${neededReact.join(", ")} } from "react";`);
  } else if (!hasDefaultReact) {
    prefix.push(`import React from "react";`);
  } else if (neededReact.length > 0) {
    prefix.push(`import { ${neededReact.join(", ")} } from "react";`);
  }

  if (neededRemotion.length > 0) {
    prefix.push(`import { ${neededRemotion.join(", ")} } from "remotion";`);
  }

  if (prefix.length > 0) {
    code = prefix.join("\n") + "\n" + code;
  }

  if (!/\bexport\s+default\b/.test(code)) {
    const namedExportFn = code.match(/\bexport\s+(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*)\b/);
    const namedExportConst = code.match(/\bexport\s+const\s+([A-Z][A-Za-z0-9_]*)\s*=/);
    if (namedExportFn) {
      code += `\nexport default ${namedExportFn[1]};\n`;
    } else if (namedExportConst) {
      code += `\nexport default ${namedExportConst[1]};\n`;
    } else {
      const candidates = [];
      const fnRe = /(?:^|\n)\s*function\s+([A-Z][A-Za-z0-9_]*)\s*\(/g;
      while ((match = fnRe.exec(code)) !== null) candidates.push(match[1]);
      const constRe = /(?:^|\n)\s*(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*=\s*(?:\([^)]*\)|[A-Za-z0-9_]+)\s*=>/g;
      while ((match = constRe.exec(code)) !== null) candidates.push(match[1]);
      if (candidates.length > 0) {
        code += `\nexport default ${candidates[candidates.length - 1]};\n`;
      }
    }
  }

  return code;
}

function buildVanillaJsWrapper(raw) {
  const userJs = stripMarkdownFences(raw);
  const serialized = JSON.stringify(userJs);
  return `import React, { useLayoutEffect, useRef } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

const USER_JS = ${serialized};

function applyCanvasTypoHook(ctx: CanvasRenderingContext2D) {
  const origFillText = ctx.fillText.bind(ctx);
  const origStrokeText = ctx.strokeText.bind(ctx);
  const rewriteFont = (fontStr: string) => {
    const typo = (window as any).__MS_TYPO__;
    if (!typo) return fontStr;
    let out = fontStr || "24px sans-serif";
    const scale = Number(typo.fontScale || 100) / 100;
    if (scale !== 1 && scale > 0.1) {
      out = out.replace(/(\\d+(?:\\.\\d+)?)px/i, (_, px) => \`\${Math.round(Number(px) * scale)}px\`);
    }
    if (typo.fontFamily && typo.fontFamily !== "keep") {
      out = out.replace(/(\\d+(?:\\.\\d+)?px\\s+)(.+)$/i, \`$1"\${typo.fontFamily}", sans-serif\`);
    }
    return out;
  };
  ctx.fillText = (text: string, x: number, y: number, maxWidth?: number) => {
    const typo = (window as any).__MS_TYPO__;
    const savedFont = ctx.font;
    const savedFill = ctx.fillStyle;
    if (typo) {
      ctx.font = rewriteFont(savedFont);
      if (typo.textColor) ctx.fillStyle = typo.textColor;
      x += Number(typo.offsetX || 0);
      y += Number(typo.offsetY || 0);
    }
    if (maxWidth !== undefined) origFillText(text, x, y, maxWidth);
    else origFillText(text, x, y);
    ctx.font = savedFont;
    ctx.fillStyle = savedFill;
  };
  ctx.strokeText = (text: string, x: number, y: number, maxWidth?: number) => {
    const typo = (window as any).__MS_TYPO__;
    const savedFont = ctx.font;
    if (typo) {
      ctx.font = rewriteFont(savedFont);
      x += Number(typo.offsetX || 0);
      y += Number(typo.offsetY || 0);
    }
    if (maxWidth !== undefined) origStrokeText(text, x, y, maxWidth);
    else origStrokeText(text, x, y);
    ctx.font = savedFont;
  };
}

export default function VanillaJsScene() {
  const frame = useCurrentFrame();
  const { width, height, fps, durationInFrames } = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<{
    initialized: boolean;
    lastFrame: number;
    rafQueue: Array<(ts: number) => void>;
    drawFn: ((...args: any[]) => any) | null;
    drawTakesObject: boolean;
    baseTime: number;
    claimedMainCanvas: boolean;
    hookedCtx: boolean;
  }>({
    initialized: false,
    lastFrame: -1,
    rafQueue: [],
    drawFn: null,
    drawTakesObject: false,
    baseTime: 1700000000000,
    claimedMainCanvas: false,
    hookedCtx: false,
  });

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const st = simRef.current;
    if (!st.hookedCtx) {
      applyCanvasTypoHook(ctx);
      st.hookedCtx = true;
    }

    const stepMs = 1000 / Math.max(1, fps);
    let simFrame = 0;

    const origPerfNow = performance.now.bind(performance);
    const origDateNow = Date.now.bind(Date);
    const origRaf = window.requestAnimationFrame.bind(window);
    const origCaf = window.cancelAnimationFrame.bind(window);
    const origGetById = document.getElementById.bind(document);
    const origQuerySel = document.querySelector.bind(document);
    const origCreateEl = document.createElement.bind(document);
    const origBodyAppend = document.body.appendChild.bind(document.body);
    const origSetTimeout = window.setTimeout.bind(window);
    const origSetInterval = window.setInterval.bind(window);
    const origClearTimeout = window.clearTimeout.bind(window);
    const origClearInterval = window.clearInterval.bind(window);
    const origInnerW = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const origInnerH = Object.getOwnPropertyDescriptor(window, "innerHeight");

    const applyShims = () => {
      (performance as any).now = () => simFrame * stepMs;
      Date.now = () => st.baseTime + simFrame * stepMs;
      Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
      Object.defineProperty(window, "innerHeight", { configurable: true, get: () => height });
      window.requestAnimationFrame = (cb: FrameRequestCallback) => {
        st.rafQueue.push(cb);
        return st.rafQueue.length;
      };
      window.cancelAnimationFrame = () => {};
      document.getElementById = (id: string) => {
        const found = origGetById(id);
        if (found) return found;
        if (/canvas/i.test(id)) { st.claimedMainCanvas = true; return canvas; }
        return null;
      };
      document.querySelector = (sel: string) => {
        if (sel === "canvas" || sel.startsWith("canvas")) { st.claimedMainCanvas = true; return canvas; }
        return origQuerySel(sel);
      };
      document.createElement = ((tag: string, options?: any) => {
        if (String(tag).toLowerCase() === "canvas" && !st.claimedMainCanvas) {
          st.claimedMainCanvas = true;
          return canvas;
        }
        return origCreateEl(tag, options);
      }) as typeof document.createElement;
      document.body.appendChild = (<T extends Node>(node: T): T => {
        if ((node as unknown) === canvas) return node;
        return origBodyAppend(node);
      }) as typeof document.body.appendChild;
      (window as any).setTimeout = (cb: any, delay = 0, ...args: any[]) => {
        if (typeof cb !== "function") return 0;
        const targetFrame = simFrame + Math.max(1, Math.round(Number(delay || 0) / stepMs));
        const wrapped = () => {
          if (simFrame >= targetFrame) cb(...args);
          else st.rafQueue.push(wrapped);
        };
        st.rafQueue.push(wrapped);
        return st.rafQueue.length;
      };
      (window as any).setInterval = (cb: any, delay = stepMs, ...args: any[]) => {
        if (typeof cb !== "function") return 0;
        const intervalFrames = Math.max(1, Math.round(Number(delay || stepMs) / stepMs));
        let nextFrame = simFrame + intervalFrames;
        const wrapped = () => {
          if (simFrame >= nextFrame) {
            cb(...args);
            nextFrame += intervalFrames;
          }
          st.rafQueue.push(wrapped);
        };
        st.rafQueue.push(wrapped);
        return st.rafQueue.length;
      };
      window.clearTimeout = () => {};
      window.clearInterval = () => {};
    };

    const restoreShims = () => {
      (performance as any).now = origPerfNow;
      Date.now = origDateNow;
      if (origInnerW) Object.defineProperty(window, "innerWidth", origInnerW);
      if (origInnerH) Object.defineProperty(window, "innerHeight", origInnerH);
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCaf;
      document.getElementById = origGetById;
      document.querySelector = origQuerySel;
      document.createElement = origCreateEl;
      document.body.appendChild = origBodyAppend;
      window.setTimeout = origSetTimeout;
      window.setInterval = origSetInterval;
      window.clearTimeout = origClearTimeout;
      window.clearInterval = origClearInterval;
    };

    const boot = () => {
      st.rafQueue = [];
      st.drawFn = null;
      st.drawTakesObject = false;
      st.claimedMainCanvas = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const runner = new Function(
        "canvas",
        "ctx",
        "width",
        "height",
        "fps",
        "durationInFrames",
        \`
        "use strict";
        \${USER_JS}
        ;return {
          draw: typeof draw === "function" ? draw : null,
          render: typeof render === "function" ? render : null,
          animate: typeof animate === "function" ? animate : null,
          update: typeof update === "function" ? update : null
        };
        \`
      );
      const hooks = runner(canvas, ctx, width, height, fps, durationInFrames) || {};
      const fn = hooks.draw || hooks.render || hooks.animate || hooks.update || null;
      if (fn) {
        st.drawFn = fn;
        const src = Function.prototype.toString.call(fn);
        st.drawTakesObject = /^\\s*(?:async\\s+)?(?:function\\s*\\w*\\s*)?\\(\\s*\\{/.test(src);
      }
      st.initialized = true;
      st.lastFrame = 0;
    };

    const runSingleFrame = (f: number) => {
      simFrame = f;
      const t = f / Math.max(1, fps);
      const progress = durationInFrames > 1 ? f / (durationInFrames - 1) : 0;

      if (st.drawFn) {
        ctx.save();
        if (st.drawTakesObject) {
          st.drawFn({ ctx, canvas, frame: f, fps, width, height, t, time: t, progress, durationInFrames });
        } else {
          st.drawFn(ctx, f, fps, width, height, progress, t);
        }
        ctx.restore();
      } else if (st.rafQueue.length > 0) {
        const batch = st.rafQueue.splice(0, st.rafQueue.length);
        for (const cb of batch) {
          cb(f * stepMs);
        }
      }
    };

    applyShims();
    try {
      if (!st.initialized || frame < st.lastFrame) {
        simFrame = 0;
        boot();
        if (st.drawFn) {
          runSingleFrame(0);
        }
        for (let f = 1; f <= frame; f++) {
          runSingleFrame(f);
        }
      } else if (frame === 0 && st.lastFrame === 0 && st.drawFn) {
        runSingleFrame(0);
      } else {
        for (let f = st.lastFrame + 1; f <= frame; f++) {
          runSingleFrame(f);
        }
      }
      st.lastFrame = frame;
    } finally {
      restoreShims();
    }
  }, [frame, width, height, fps, durationInFrames]);

  return (
    <AbsoluteFill style={{ backgroundColor: "#000000", overflow: "hidden" }}>
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        style={{ width: "100%", height: "100%", display: "block" }}
      />
    </AbsoluteFill>
  );
}
`;
}

function buildHtmlWrapper(raw) {
  const htmlRaw = stripMarkdownFences(raw);
  const styles = [];
  const scripts = [];
  let markup = htmlRaw
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");

  markup = markup.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, css) => {
    styles.push(css);
    return "";
  });
  markup = markup.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (_, js) => {
    scripts.push(js);
    return "";
  });

  const cssStr = JSON.stringify(styles.join("\n"));
  const htmlStr = JSON.stringify(markup.trim());
  const jsStr = JSON.stringify(scripts.join("\n;\n"));

  return `import React, { useLayoutEffect, useRef } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

const CSS_TEXT = ${cssStr};
const HTML_TEXT = ${htmlStr};
const JS_TEXT = ${jsStr};

export default function HtmlMotionScene() {
  const frame = useCurrentFrame();
  const { width, height, fps, durationInFrames } = useVideoConfig();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{ booted: boolean; lastFrame: number; rafQueue: Array<(ts: number) => void> }>({
    booted: false,
    lastFrame: -1,
    rafQueue: [],
  });

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const st = stateRef.current;
    const stepMs = 1000 / Math.max(1, fps);
    const nowMs = frame * stepMs;

    if (JS_TEXT.trim()) {
      const origPerfNow = performance.now.bind(performance);
      const origRaf = window.requestAnimationFrame.bind(window);
      const origCaf = window.cancelAnimationFrame.bind(window);
      let simFrame = frame;

      (performance as any).now = () => simFrame * stepMs;
      window.requestAnimationFrame = (cb: FrameRequestCallback) => {
        st.rafQueue.push(cb);
        return st.rafQueue.length;
      };
      window.cancelAnimationFrame = () => {};

      try {
        if (!st.booted || frame < st.lastFrame) {
          host.innerHTML = HTML_TEXT;
          st.rafQueue = [];
          simFrame = 0;
          const fn = new Function("root", "width", "height", "fps", "durationInFrames", JS_TEXT);
          fn(host, width, height, fps, durationInFrames);
          for (let f = 1; f <= frame; f++) {
            simFrame = f;
            const batch = st.rafQueue.splice(0, st.rafQueue.length);
            for (const cb of batch) cb(f * stepMs);
          }
          st.booted = true;
        } else {
          for (let f = st.lastFrame + 1; f <= frame; f++) {
            simFrame = f;
            const batch = st.rafQueue.splice(0, st.rafQueue.length);
            for (const cb of batch) cb(f * stepMs);
          }
        }
        st.lastFrame = frame;
      } finally {
        (performance as any).now = origPerfNow;
        window.requestAnimationFrame = origRaf;
        window.cancelAnimationFrame = origCaf;
      }
    }

    try {
      const anims = host.getAnimations ? host.getAnimations({ subtree: true }) : [];
      for (const anim of anims) {
        anim.pause();
        anim.currentTime = nowMs;
      }
    } catch {}
  }, [frame, width, height, fps, durationInFrames]);

  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000000" }}>
      <style dangerouslySetInnerHTML={{ __html: CSS_TEXT }} />
      <div
        ref={hostRef}
        style={{ width: "100%", height: "100%", position: "relative", overflow: "hidden" }}
        dangerouslySetInnerHTML={{ __html: HTML_TEXT }}
      />
    </AbsoluteFill>
  );
}
`;
}

export function adaptUserCode(raw) {
  const mode = detectCodeMode(raw);
  if (mode === "vanilla-js") {
    return { tsx: buildVanillaJsWrapper(raw), mode: "vanilla-js", label: "Vanilla JS Canvas" };
  }
  if (mode === "html") {
    return { tsx: buildHtmlWrapper(raw), mode: "html", label: "HTML / CSS / JS" };
  }
  return { tsx: normalizeRemotionTSX(raw), mode: "remotion", label: "Remotion TSX" };
}
