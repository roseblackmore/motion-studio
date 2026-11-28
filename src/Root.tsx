import React from "react";
import { AbsoluteFill, Audio, Composition, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import UserComp from "user-comp";

export type CustomFontItem = {
  id: string;
  name: string;
  family: string;
  file: string;
};

export type GlobalTypography = {
  fontFamily: string;
  fontScale: number;
  offsetX: number;
  offsetY: number;
  textColor: string;
  strokeColor: string;
  strokeWidth: number;
  shadow: boolean;
};

export type SubtitleCue = {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  fontFamily: string;
  fontSize: number;
  color: string;
  bgColor: string;
  bgOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  shadow: boolean;
  bold: boolean;
  x: number;
  y: number;
  align: "center" | "right" | "left";
};

export type AudioConfig = {
  file: string;
  name?: string;
  volume: number;
  startSec: number;
  loop: boolean;
};

export type StudioProps = {
  width: number;
  height: number;
  fps: number;
  seconds: number;
  customFonts?: CustomFontItem[];
  typography?: GlobalTypography;
  subtitles?: SubtitleCue[];
  audio?: AudioConfig | null;
  isPreview?: boolean;
};

const DEFAULT_TYPOGRAPHY: GlobalTypography = {
  fontFamily: "keep",
  fontScale: 100,
  offsetX: 0,
  offsetY: 0,
  textColor: "",
  strokeColor: "#000000",
  strokeWidth: 0,
  shadow: false,
};

function hexToRgba(hex: string, opacity: number): string {
  const clean = (hex || "#000000").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0");
  const num = parseInt(full.slice(0, 6), 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, opacity))})`;
}

export const StudioStage: React.FC<StudioProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / Math.max(1, fps);

  const fonts = props.customFonts ?? [];
  const typo: GlobalTypography = { ...DEFAULT_TYPOGRAPHY, ...(props.typography ?? {}) };
  const subtitles = props.subtitles ?? [];
  const audio = props.audio ?? null;
  const isPreview = Boolean(props.isPreview);

  if (typeof window !== "undefined") {
    (window as unknown as { __MS_TYPO__?: GlobalTypography }).__MS_TYPO__ = typo;
  }

  const assetUrl = (relPath: string) => {
    const clean = relPath.replace(/^\/+/, "");
    return isPreview ? `/${clean}` : staticFile(clean);
  };

  const fontFaceCss = fonts
    .map((f) => {
      const ext = f.file.split(".").pop()?.toLowerCase() ?? "ttf";
      const fmt =
        ext === "woff2"
          ? "woff2"
          : ext === "woff"
            ? "woff"
            : ext === "otf"
              ? "opentype"
              : "truetype";
      return `@font-face { font-family: "${f.family}"; src: url("${assetUrl("fonts/" + f.file)}") format("${fmt}"); font-display: block; }`;
    })
    .join("
");

  const rules: string[] = [];
  const textLeafSel = `.ms-user-layer :is(h1, h2, h3, h4, h5, h6, p, a, label, li, span, div:not(:has(*))):not(:is(h1, h2, h3, h4, h5, h6, p, a, label, li, span) *)`;

  if (typo.fontFamily && typo.fontFamily !== "keep") {
    rules.push(`.ms-user-layer, .ms-user-layer * { font-family: "${typo.fontFamily}", sans-serif !important; }`);
  }
  if (typo.fontScale && typo.fontScale !== 100) {
    const mult = Math.max(0.25, Math.min(4, typo.fontScale / 100));
    rules.push(`${textLeafSel} { zoom: ${mult}; }`);
  }
  if (typo.textColor) {
    rules.push(`.ms-user-layer, .ms-user-layer * { color: ${typo.textColor} !important; }`);
  }
  if (typo.strokeWidth && typo.strokeWidth > 0) {
    rules.push(
      `.ms-user-layer, .ms-user-layer * { -webkit-text-stroke: ${typo.strokeWidth}px ${typo.strokeColor || "#000000"}; paint-order: stroke fill; }`
    );
  }
  if (typo.shadow) {
    rules.push(`.ms-user-layer, .ms-user-layer * { text-shadow: 0 4px 18px rgba(0,0,0,0.85); }`);
  }
  if (typo.offsetX || typo.offsetY) {
    rules.push(`${textLeafSel} { translate: ${Number(typo.offsetX || 0)}px ${Number(typo.offsetY || 0)}px; }`);
  }

  const activeSubtitles = subtitles.filter(
    (s) => s.text && s.text.trim().length > 0 && currentSec >= s.startSec && currentSec <= s.endSec
  );

  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: "#000000" }}>
      <style dangerouslySetInnerHTML={{ __html: fontFaceCss + "
" + rules.join("
") }} />

      <AbsoluteFill className="ms-user-layer" style={{ overflow: "hidden" }}>
        <UserComp />
      </AbsoluteFill>

      {audio && audio.file ? (
        <Audio
          src={assetUrl("audio/" + audio.file)}
          volume={typeof audio.volume === "number" ? audio.volume : 1}
          startFrom={Math.max(0, Math.round((audio.startSec ?? 0) * fps))}
          loop={Boolean(audio.loop)}
        />
      ) : null}

      <AbsoluteFill style={{ pointerEvents: "none", overflow: "hidden" }}>
        {activeSubtitles.map((cue) => {
          const hasBg = (cue.bgOpacity ?? 0) > 0.01;
          const strokeW = Number(cue.strokeWidth ?? 0);
          return (
            <div
              key={cue.id}
              dir="auto"
              style={{
                position: "absolute",
                left: `${cue.x}%`,
                top: `${cue.y}%`,
                transform: "translate(-50%, -50%)",
                maxWidth: "90%",
                textAlign: cue.align || "center",
                unicodeBidi: "plaintext",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontFamily: cue.fontFamily && cue.fontFamily !== "keep" ? `"${cue.fontFamily}", sans-serif` : "Tahoma, sans-serif",
                fontSize: `${Math.max(10, Number(cue.fontSize || 48))}px`,
                fontWeight: cue.bold ? 800 : 500,
                lineHeight: 1.35,
                color: cue.color || "#ffffff",
                backgroundColor: hasBg ? hexToRgba(cue.bgColor || "#000000", cue.bgOpacity) : "transparent",
                padding: hasBg ? "0.28em 0.65em" : "0.1em 0.25em",
                borderRadius: hasBg ? "0.35em" : 0,
                WebkitTextStroke: strokeW > 0 ? `${strokeW}px ${cue.strokeColor || "#000000"}` : undefined,
                paintOrder: "stroke fill",
                textShadow: cue.shadow ? "0 4px 16px rgba(0, 0, 0, 0.9), 0 1px 3px rgba(0, 0, 0, 0.95)" : undefined,
              }}
            >
              {cue.text}
            </div>
          );
        })}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const Root = () => (
  <Composition
    id="Main"
    component={StudioStage}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={150}
    defaultProps={{
      width: 1920,
      height: 1080,
      fps: 30,
      seconds: 5,
      customFonts: [],
      typography: DEFAULT_TYPOGRAPHY,
      subtitles: [],
      audio: null,
      isPreview: false,
    } satisfies StudioProps}
    calculateMetadata={({ props }) => {
      const p = props as unknown as StudioProps;
      return {
        width: p.width,
        height: p.height,
        fps: p.fps,
        durationInFrames: Math.max(1, Math.round(p.seconds * p.fps)),
      };
    }}
  />
);
