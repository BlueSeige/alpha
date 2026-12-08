import { useId, type ReactNode } from "react";
import { UploadedImage } from "@/components/earn/uploaded-image";
import { ART_LABEL, EARN_IMAGE_SIZE, pickArt, type ExpertArtKey, type ProjectArtKey } from "@/lib/earn/art";
import { cn } from "@/lib/utils";

/*
 * Original illustrations, drawn here as inline SVG: no photos, no remote images and nothing is uploaded. The people are not real.
 * Experts get a head-and-shoulders portrait, projects a wide cover scene (a skyline, a villa, a warehouse ...).
 */

const safeId = (raw: string) => raw.replace(/[^a-zA-Z0-9]/g, "");

/** A tiny seeded random generator, so every scene always looks the same. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// --- Portraits -----------------------------------------------------------------------------------------------------------------

type HairStyle = "short" | "long" | "bob" | "bun" | "curly" | "buzz" | "bald" | "cap";
type Neckline = "crew" | "v" | "suit" | "hoodie";
type Portrait = {
  bg: [string, string];
  skin: string;
  shade: string;
  hair: string;
  style: HairStyle;
  top: string;
  neckline: Neckline;
  accent: string;
  glasses?: boolean;
  beard?: boolean;
};

const PORTRAITS: Record<ExpertArtKey, Portrait> = {
  amber: { bg: ["#1e3a8a", "#0b1220"], skin: "#e0a77d", shade: "#c98a60", hair: "#3b2314", style: "short", top: "#2f9bff", neckline: "crew", accent: "#2f9bff", glasses: true },
  indigo: { bg: ["#3730a3", "#0b1020"], skin: "#8d5524", shade: "#74421a", hair: "#0f0f12", style: "curly", top: "#e5e7eb", neckline: "v", accent: "#60a5fa", beard: true },
  olive: { bg: ["#075985", "#0b1220"], skin: "#f1c7a2", shade: "#dca97f", hair: "#b45309", style: "long", top: "#1e293b", neckline: "suit", accent: "#2f9bff" },
  coral: { bg: ["#1d4ed8", "#0f172a"], skin: "#c68642", shade: "#a96d30", hair: "#111827", style: "bun", top: "#fb7185", neckline: "crew", accent: "#fb7185" },
  slate: { bg: ["#334155", "#0b1220"], skin: "#f6d5b8", shade: "#e2b894", hair: "#9ca3af", style: "short", top: "#475569", neckline: "suit", accent: "#38bdf8", glasses: true, beard: true },
  teal: { bg: ["#0f766e", "#0b1220"], skin: "#5c3a21", shade: "#482b15", hair: "#0a0a0a", style: "buzz", top: "#38bdf8", neckline: "hoodie", accent: "#e5e7eb" },
  violet: { bg: ["#5b21b6", "#0b1220"], skin: "#e0a77d", shade: "#c98a60", hair: "#1f1235", style: "bob", top: "#a78bfa", neckline: "v", accent: "#c4b5fd" },
  sand: { bg: ["#155e75", "#0b1220"], skin: "#f1c7a2", shade: "#dca97f", hair: "#d6b370", style: "cap", top: "#e5e7eb", neckline: "crew", accent: "#2f9bff" },
  crimson: { bg: ["#7f1d1d", "#0b1220"], skin: "#8d5524", shade: "#74421a", hair: "#111111", style: "bald", top: "#1e3a8a", neckline: "suit", accent: "#fbbf24", beard: true },
  mint: { bg: ["#0f766e", "#0f172a"], skin: "#c68642", shade: "#a96d30", hair: "#422006", style: "long", top: "#34d399", neckline: "v", accent: "#34d399", glasses: true },
};

const FRONT: Partial<Record<HairStyle, string>> = {
  short: "M32 43 C30 25 40 19 50 19 C61 19 70 25 68 43 C65 34 59 29 50 29 C41 29 35 34 32 43Z",
  long: "M32 45 C29 24 40 18 50 18 C61 18 71 24 68 45 C66 34 60 28 50 28 C40 28 34 34 32 45Z",
  bob: "M32 45 C29 24 40 18 50 18 C61 18 71 24 68 45 C66 34 60 28 50 28 C40 28 34 34 32 45Z",
  bun: "M32 43 C30 25 40 19 50 19 C61 19 70 25 68 43 C65 34 59 29 50 29 C41 29 35 34 32 43Z",
  buzz: "M34 39 C34 27 41 24 50 24 C59 24 66 27 66 39 C62 32 57 30 50 30 C43 30 38 32 34 39Z",
};

const BACK: Partial<Record<HairStyle, string>> = {
  long: "M29 46 C26 20 38 16 50 16 C62 16 74 20 71 46 L75 82 L25 82Z",
  bob: "M29 46 C26 22 38 17 50 17 C62 17 74 22 71 46 C73 56 72 62 66 64 L34 64 C28 62 27 56 29 46Z",
};

function Hair({ p, layer }: { p: Portrait; layer: "back" | "front" }) {
  if (layer === "back") return BACK[p.style] ? <path d={BACK[p.style]} fill={p.hair} /> : null;
  switch (p.style) {
    case "curly":
      return (
        <g fill={p.hair}>
          {[[36, 30, 9], [45, 23, 9], [56, 23, 9], [65, 30, 9], [32, 40, 7], [68, 40, 7], [50, 27, 10]].map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}
        </g>
      );
    case "cap":
      return (
        <g>
          <path d="M33 40 C31 38 33 34 36 34 L36 42Z M67 40 C69 38 67 34 64 34 L64 42Z" fill={p.hair} />
          <path d="M31 36 C31 21 40 16 50 16 C60 16 69 21 69 36Z" fill={p.accent} />
          <path d="M30 36 L74 36 C76 36 76 39.5 74 39.5 L30 39.5Z" fill={p.accent} />
          <path d="M30 36 L74 36 L74 37.4 L30 37.4Z" fill="#000" opacity=".18" />
        </g>
      );
    case "bald":
      return null;
    default:
      return (
        <g fill={p.hair}>
          {p.style === "bun" && <circle cx="50" cy="14.5" r="7" />}
          <path d={FRONT[p.style]} />
        </g>
      );
  }
}

function Clothes({ p }: { p: Portrait }) {
  const shoulders = "M6 100 C6 80 26 73 50 73 C74 73 94 80 94 100Z";
  return (
    <g>
      <path d={shoulders} fill={p.top} />
      <path d="M50 73 C74 73 94 80 94 100 L72 100 C72 86 63 76 50 73Z" fill="#000" opacity=".14" />
      {p.neckline === "hoodie" && <path d="M33 78 C36 66 64 66 67 78 C61 84 39 84 33 78Z" fill="#000" opacity=".22" />}
      {p.neckline === "v" && <path d="M41 72 L50 88 L59 72Z" fill={p.shade} />}
      {p.neckline === "crew" && <path d="M41 72 Q50 82 59 72Z" fill={p.shade} />}
      {p.neckline === "hoodie" && (
        <g>
          <path d="M42 72 Q50 81 58 72Z" fill={p.shade} />
          <path d="M45 79 L44 93 M55 79 L56 93" stroke={p.accent} strokeWidth="1.3" strokeLinecap="round" fill="none" />
        </g>
      )}
      {p.neckline === "suit" && (
        <g>
          <path d="M41 72 L50 92 L59 72Z" fill="#f3f4f6" />
          <path d="M43 72 L50 80 L57 72Z" fill={p.shade} />
          <path d="M37 74 L48 94 L41 100 L22 100Z M63 74 L52 94 L59 100 L78 100Z" fill="#000" opacity=".28" />
          <path d="M50 80 L52.4 84 L51.4 100 L48.6 100 L47.6 84Z" fill={p.accent} />
        </g>
      )}
    </g>
  );
}

/**
 * A circular portrait of an expert: the picture the administrator uploaded when there is one (`imageId`), otherwise the illustrated
 * head-and-shoulders portrait drawn here (not a photograph and not a real person), which is also what shows if the upload cannot load.
 */
export function ExpertAvatar({ id, name, artKey, imageId, className = "size-14" }: { id: string; name: string; artKey?: string | null; imageId?: string | null; className?: string }) {
  if (!imageId) return <PortraitArt id={id} name={name} artKey={artKey} className={className} />;
  return (
    <span className={cn("block shrink-0 overflow-hidden rounded-full bg-secondary", className)}>
      <UploadedImage key={imageId} id={imageId} alt={`${name}, portrait`} {...EARN_IMAGE_SIZE.COPY} fallback={<PortraitArt id={id} name={name} artKey={artKey} className="size-full" />} />
    </span>
  );
}

function PortraitArt({ id, name, artKey, className }: { id: string; name: string; artKey?: string | null; className: string }) {
  const key = pickArt("COPY", id, artKey);
  const p = PORTRAITS[key];
  const uid = safeId(useId());
  return (
    <svg
      role="img"
      aria-label={`${name}, illustrated portrait`}
      viewBox="0 0 100 100"
      width={56}
      height={56}
      className={cn("shrink-0 rounded-full bg-secondary", className)}
    >
      <defs>
        <linearGradient id={`${uid}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.bg[0]} />
          <stop offset="1" stopColor={p.bg[1]} />
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${uid}bg)`} />
      <circle cx="76" cy="26" r="24" fill="#fff" opacity=".07" />
      <circle cx="22" cy="80" r="16" fill="#fff" opacity=".05" />
      <Hair p={p} layer="back" />
      <rect x="43" y="56" width="14" height="22" rx="5" fill={p.shade} />
      <Clothes p={p} />
      <circle cx="33" cy="46" r="3.6" fill={p.skin} />
      <circle cx="67" cy="46" r="3.6" fill={p.skin} />
      <ellipse cx="50" cy="44" rx="17" ry="20" fill={p.skin} />
      <ellipse cx="50" cy="55" rx="14" ry="9" fill={p.shade} opacity=".18" />
      <Hair p={p} layer="front" />
      {p.beard && <path d="M33 48 C33 63 41 68 50 68 C59 68 67 63 67 48 C64 57 58 59 50 59 C42 59 36 57 33 48Z" fill={p.hair} />}
      <circle cx="43" cy="45" r="1.8" fill="#1f2937" />
      <circle cx="57" cy="45" r="1.8" fill="#1f2937" />
      <path d="M39 40.6 L46.4 39.8 M53.6 39.8 L61 40.6" stroke={p.style === "bald" || p.style === "cap" ? "#2b1b10" : p.hair} strokeWidth="1.5" strokeLinecap="round" />
      <path d="M50 46 L48.6 51.6 L51.6 51.6" stroke={p.shade} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M45.4 54.4 Q50 58 54.6 54.4" stroke={p.beard ? "#f3d6c4" : "#7c2d12"} strokeWidth="1.4" fill="none" strokeLinecap="round" />
      {p.glasses && (
        <g fill="#fff" fillOpacity=".08" stroke="#0f172a" strokeWidth="1.3">
          <rect x="37.5" y="41" width="10.5" height="8" rx="3" />
          <rect x="52" y="41" width="10.5" height="8" rx="3" />
          <path d="M48 44.5 L52 44.5 M37.5 44 L33.5 43 M62.5 44 L66.5 43" fill="none" />
        </g>
      )}
    </svg>
  );
}

// --- Project covers ------------------------------------------------------------------------------------------------------------

const W = 400;
const H = 240;

type Stop = [number, string];

function Gradient({ id, stops, vertical = true }: { id: string; stops: Stop[]; vertical?: boolean }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2={vertical ? 0 : 1} y2={vertical ? 1 : 0}>
      {stops.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />)}
    </linearGradient>
  );
}

/** A grid of windows; `lit` is the share that is switched on. */
function Windows({ x, y, w, h, cols, rows, seed, on, off, lit = 0.5, gap = 0.4 }: { x: number; y: number; w: number; h: number; cols: number; rows: number; seed: number; on: string; off: string; lit?: number; gap?: number }) {
  const next = rng(seed);
  const cw = w / cols;
  const ch = h / rows;
  const cells: ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push(<rect key={`${r}-${c}`} x={x + c * cw + (cw * gap) / 2} y={y + r * ch + (ch * gap) / 2} width={cw * (1 - gap)} height={ch * (1 - gap)} rx="0.8" fill={next() < lit ? on : off} />);
    }
  }
  return <g>{cells}</g>;
}

/** A row of towers of different widths and heights, standing on `base`. */
function Skyline({ seed, base, minH, maxH, minW, maxW, fill, from = 0, to = W }: { seed: number; base: number; minH: number; maxH: number; minW: number; maxW: number; fill: string; from?: number; to?: number }) {
  const next = rng(seed);
  const items: ReactNode[] = [];
  let x = from;
  while (x < to) {
    const w = minW + next() * (maxW - minW);
    const h = minH + next() * (maxH - minH);
    items.push(<rect key={x} x={x} y={base - h} width={w + 0.5} height={h} fill={fill} />);
    if (next() > 0.7) items.push(<rect key={`${x}a`} x={x + w / 2 - 1} y={base - h - 10} width="2" height="10" fill={fill} />);
    x += w;
  }
  return <g>{items}</g>;
}

function Stars({ seed, count, maxY }: { seed: number; count: number; maxY: number }) {
  const next = rng(seed);
  return (
    <g fill="#fff">
      {Array.from({ length: count }, (_, i) => <circle key={i} cx={next() * W} cy={next() * maxY} r={0.5 + next() * 0.9} opacity={0.35 + next() * 0.5} />)}
    </g>
  );
}

const Cloud = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g fill="#fff" opacity=".7" transform={`translate(${x} ${y}) scale(${s})`}>
    <ellipse cx="0" cy="0" rx="26" ry="7" />
    <ellipse cx="-10" cy="-6" rx="13" ry="8" />
    <ellipse cx="9" cy="-8" rx="12" ry="9" />
  </g>
);

type SceneProps = { uid: string };

function HarborDawn({ uid }: SceneProps) {
  return (
    <g>
      <defs>
        <Gradient id={`${uid}sky`} stops={[[0, "#16255c"], [0.55, "#4b73c4"], [1, "#f2b27a"]]} />
        <Gradient id={`${uid}sea`} stops={[[0, "#2d4a8f"], [1, "#0a1230"]]} />
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <circle cx="285" cy="148" r="30" fill="#ffe3b8" opacity=".95" />
      <path d="M0 152 L0 134 L60 124 L120 136 L200 128 L260 140 L330 126 L400 134 L400 152Z" fill="#2a4a8f" opacity=".65" />
      <rect y="150" width={W} height="90" fill={`url(#${uid}sea)`} />
      <g fill="#ffe3b8" opacity=".5">
        <rect x="262" y="158" width="46" height="2.5" /><rect x="268" y="166" width="34" height="2.5" /><rect x="274" y="175" width="22" height="2.5" /><rect x="279" y="185" width="12" height="2.5" />
      </g>
      <rect y="150" width={W} height="9" fill="#0a1230" />
      <path d="M8 112 L22 96 L170 96 L170 112Z" fill="#0a1230" />
      <rect x="14" y="112" width="156" height="38" fill="#101c42" />
      <rect x="14" y="100" width="156" height="3" fill="#fcd34d" opacity=".55" />
      {[0, 1, 2, 3].map((i) => <rect key={i} x={26 + i * 36} y="122" width="26" height="28" fill="#1d3263" />)}
      <g stroke="#0a1230" strokeWidth="3" fill="none">
        <path d="M296 150 L296 70 M312 150 L312 70 M262 66 L396 66 M296 100 L312 100 M296 128 L312 128" />
        <path d="M350 68 L350 112" strokeWidth="1.2" />
      </g>
      <rect x="262" y="62" width="134" height="5" fill="#0a1230" />
      <rect x="342" y="112" width="16" height="9" fill="#60a5fa" />
      {[["#3b82f6", 190], ["#1e40af", 208], ["#60a5fa", 226], ["#f2b27a", 244], ["#2f6ad0", 262]].map(([c, x]) => <rect key={x} x={x as number} y="138" width="16" height="12" fill={c as string} />)}
      {[["#f2b27a", 200], ["#3b82f6", 218], ["#1e40af", 236]].map(([c, x]) => <rect key={x} x={x as number} y="126" width="16" height="12" fill={c as string} />)}
    </g>
  );
}

function SkylineNight({ uid }: SceneProps) {
  return (
    <g>
      <defs><Gradient id={`${uid}sky`} stops={[[0, "#050816"], [1, "#1b2f73"]]} /></defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Stars seed={7} count={46} maxY={120} />
      <circle cx="322" cy="52" r="16" fill="#e0ecff" />
      <circle cx="329" cy="47" r="14" fill="#0c1740" />
      <Skyline seed={3} base={205} minH={50} maxH={125} minW={22} maxW={42} fill="#142459" />
      <Skyline seed={11} base={212} minH={40} maxH={110} minW={26} maxW={50} fill="#0a1232" />
      <Windows x={20} y={130} w={90} h={70} cols={9} rows={7} seed={21} on="#fcd34d" off="#0f1b44" lit={0.45} />
      <Windows x={150} y={110} w={80} h={90} cols={8} rows={9} seed={22} on="#60a5fa" off="#0f1b44" lit={0.4} />
      <Windows x={270} y={128} w={100} h={72} cols={10} rows={7} seed={23} on="#fcd34d" off="#0f1b44" lit={0.4} />
      <rect y="206" width={W} height="34" fill="#060a1c" />
      <rect y="218" width={W} height="2" fill="#2f9bff" opacity=".45" />
    </g>
  );
}

function ApartmentsDay({ uid }: SceneProps) {
  const blocks = [
    { x: 24, y: 78, w: 100, h: 122, fill: "#1f3c88", seed: 31 },
    { x: 140, y: 44, w: 112, h: 156, fill: "#2c4d9e", seed: 32 },
    { x: 268, y: 92, w: 108, h: 108, fill: "#1a3470", seed: 33 },
  ];
  return (
    <g>
      <defs><Gradient id={`${uid}sky`} stops={[[0, "#2a6df4"], [1, "#bcd9ff"]]} /></defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Cloud x={70} y={40} s={1.1} /><Cloud x={300} y={34} /><Cloud x={210} y={22} s={0.7} />
      {blocks.map((b) => (
        <g key={b.x}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={b.fill} />
          <rect x={b.x - 3} y={b.y - 4} width={b.w + 6} height="5" fill="#0d1f4d" />
          <Windows x={b.x + 8} y={b.y + 10} w={b.w - 16} h={b.h - 42} cols={Math.round((b.w - 16) / 18)} rows={Math.round((b.h - 42) / 18)} seed={b.seed} on="#d6e8ff" off="#10285f" lit={0.6} />
          <rect x={b.x + b.w / 2 - 8} y={b.y + b.h - 20} width="16" height="20" fill="#0d1f4d" />
        </g>
      ))}
      <rect y="200" width={W} height="40" fill="#0c1f45" />
      <rect y="214" width={W} height="2" fill="#fff" opacity=".18" />
      {[132, 258, 384].map((x) => (
        <g key={x}><rect x={x - 1.5} y="182" width="3" height="18" fill="#3b2a1a" /><circle cx={x} cy="176" r="13" fill="#0f766e" /><circle cx={x + 6} cy="172" r="9" fill="#14b8a6" opacity=".7" /></g>
      ))}
    </g>
  );
}

function VillaDusk({ uid }: SceneProps) {
  return (
    <g>
      <defs><Gradient id={`${uid}sky`} stops={[[0, "#1b2154"], [0.55, "#5b3a8f"], [1, "#e58a6a"]]} /></defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Stars seed={5} count={18} maxY={70} />
      <circle cx="320" cy="132" r="22" fill="#ffd2a6" opacity=".7" />
      <path d="M0 170 C60 140 120 150 180 164 C250 140 330 142 400 160 L400 240 L0 240Z" fill="#161c46" />
      <rect y="186" width={W} height="54" fill="#0b1426" />
      <path d="M60 140 L150 96 L240 140Z" fill="#0b1230" />
      <path d="M200 148 L250 118 L310 148Z" fill="#0b1230" />
      <rect x="70" y="140" width="150" height="48" fill="#1c2748" />
      <rect x="200" y="148" width="100" height="40" fill="#233057" />
      <rect x="84" y="152" width="28" height="22" fill="#fcd34d" opacity=".9" />
      <rect x="122" y="152" width="28" height="22" fill="#fcd34d" opacity=".75" />
      <rect x="160" y="152" width="40" height="36" fill="#fcd34d" opacity=".55" />
      <rect x="218" y="158" width="24" height="18" fill="#fde68a" opacity=".85" />
      <rect x="256" y="158" width="30" height="30" fill="#2f9bff" opacity=".35" />
      <rect x="40" y="196" width="190" height="26" rx="4" fill="#2f9bff" opacity=".55" />
      <rect x="40" y="196" width="190" height="4" rx="2" fill="#bfe0ff" opacity=".5" />
      {[[330, 176], [372, 182], [22, 182]].map(([x, y]) => (
        <g key={x}><rect x={x - 1.5} y={y} width="3" height="30" fill="#05070f" /><path d={`M${x} ${y} C${x - 20} ${y - 6} ${x - 24} ${y + 4} ${x - 26} ${y + 8} M${x} ${y} C${x + 20} ${y - 6} ${x + 24} ${y + 4} ${x + 26} ${y + 8} M${x} ${y} C${x - 6} ${y - 18} ${x + 6} ${y - 18} ${x} ${y}`} stroke="#0f766e" strokeWidth="5" strokeLinecap="round" fill="none" /></g>
      ))}
    </g>
  );
}

function OfficesDay({ uid }: SceneProps) {
  const towers = [
    { x: 24, y: 70, w: 74, h: 130, top: "" },
    { x: 108, y: 24, w: 84, h: 176, top: "M108 24 L170 8 L192 24Z" },
    { x: 202, y: 88, w: 62, h: 112, top: "" },
    { x: 274, y: 46, w: 98, h: 154, top: "M274 46 L372 46 L372 30 L274 54Z" },
  ];
  return (
    <g>
      <defs>
        <Gradient id={`${uid}sky`} stops={[[0, "#1d4ed8"], [1, "#a5c8ff"]]} />
        <Gradient id={`${uid}glass`} stops={[[0, "#1e40af"], [1, "#60a5fa"]]} />
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Cloud x={58} y={36} /><Cloud x={330} y={24} s={0.8} />
      {towers.map((t) => (
        <g key={t.x}>
          <rect x={t.x} y={t.y} width={t.w} height={t.h} fill={`url(#${uid}glass)`} />
          {t.top && <path d={t.top} fill="#1e40af" />}
          <g stroke="#fff" strokeWidth="0.8" opacity=".22">
            {Array.from({ length: Math.floor(t.w / 12) }, (_, i) => <line key={`v${i}`} x1={t.x + (i + 1) * 12} y1={t.y} x2={t.x + (i + 1) * 12} y2={t.y + t.h} />)}
            {Array.from({ length: Math.floor(t.h / 14) }, (_, i) => <line key={`h${i}`} x1={t.x} y1={t.y + (i + 1) * 14} x2={t.x + t.w} y2={t.y + (i + 1) * 14} />)}
          </g>
          <path d={`M${t.x} ${t.y + t.h} L${t.x + t.w * 0.55} ${t.y} L${t.x + t.w * 0.85} ${t.y} L${t.x + t.w * 0.3} ${t.y + t.h}Z`} fill="#fff" opacity=".08" />
        </g>
      ))}
      <rect y="200" width={W} height="40" fill="#0d1d44" />
      <rect y="200" width={W} height="4" fill="#1e3a8a" />
      <g fill="#fff" opacity=".18"><rect x="40" y="214" width="60" height="3" /><rect x="150" y="222" width="90" height="3" /><rect x="290" y="214" width="70" height="3" /></g>
    </g>
  );
}

function WarehouseDay({ uid }: SceneProps) {
  return (
    <g>
      <defs><Gradient id={`${uid}sky`} stops={[[0, "#3b82f6"], [1, "#dbeafe"]]} /></defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Cloud x={90} y={34} s={1.2} /><Cloud x={330} y={52} s={0.8} />
      <path d="M20 112 L40 92 L292 92 L292 112Z" fill="#5a76b0" />
      <rect x="20" y="112" width="272" height="90" fill="#8aa4d6" />
      <rect x="20" y="112" width="272" height="8" fill="#2f4f96" />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={34 + i * 52} y="140" width="40" height="62" fill="#1e3a8a" />
          <g stroke="#0f2a66" strokeWidth="1.2">{[148, 156, 164, 172, 180, 188, 196].map((y) => <line key={y} x1={34 + i * 52} y1={y} x2={74 + i * 52} y2={y} />)}</g>
        </g>
      ))}
      <rect y="202" width={W} height="38" fill="#1b2a4a" />
      <g fill="#fff" opacity=".35">{[20, 70, 120, 170, 220, 270].map((x) => <rect key={x} x={x} y="226" width="30" height="3" />)}</g>
      {[["#2563eb", 300, 178], ["#f59e0b", 326, 178], ["#3b82f6", 352, 178], ["#1e40af", 313, 160], ["#60a5fa", 339, 160]].map(([c, x, y]) => <rect key={`${x}${y}`} x={x as number} y={y as number} width="24" height="24" fill={c as string} />)}
      <g transform="translate(296 204)">
        <rect x="0" y="-16" width="70" height="24" rx="2" fill="#e2e8f0" /><rect x="72" y="-10" width="24" height="18" rx="3" fill="#2f9bff" />
        <circle cx="14" cy="9" r="6" fill="#0a1230" /><circle cx="52" cy="9" r="6" fill="#0a1230" /><circle cx="84" cy="9" r="6" fill="#0a1230" />
      </g>
    </g>
  );
}

function WaterfrontSunset({ uid }: SceneProps) {
  return (
    <g>
      <defs>
        <Gradient id={`${uid}sky`} stops={[[0, "#1f2a6b"], [0.55, "#8a4fa0"], [1, "#f08a5d"]]} />
        <Gradient id={`${uid}sea`} stops={[[0, "#8a4a86"], [1, "#12163a"]]} />
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <circle cx="200" cy="138" r="34" fill="#ffc48e" opacity=".95" />
      <Skyline seed={41} base={150} minH={30} maxH={78} minW={16} maxW={30} fill="#231a52" from={0} to={150} />
      <Skyline seed={43} base={150} minH={30} maxH={90} minW={16} maxW={30} fill="#231a52" from={250} to={W} />
      <rect y="150" width={W} height="90" fill={`url(#${uid}sea)`} />
      <g fill="#ffc48e" opacity=".55">
        <rect x="170" y="156" width="60" height="2.5" /><rect x="178" y="164" width="44" height="2.5" /><rect x="184" y="173" width="32" height="2.5" /><rect x="190" y="183" width="20" height="2.5" /><rect x="194" y="194" width="12" height="2.5" />
      </g>
      <path d="M64 182 L84 150 L84 182Z M88 182 L88 156 L104 182Z" fill="#f3e8ff" opacity=".9" />
      <path d="M56 184 L110 184 L102 192 L64 192Z" fill="#12163a" />
      <path d="M300 190 L318 164 L318 190Z M322 190 L322 168 L336 190Z" fill="#f3e8ff" opacity=".8" />
      <path d="M292 192 L342 192 L336 199 L298 199Z" fill="#12163a" />
      <rect y="214" width={W} height="26" fill="#0b0f2b" />
      <rect y="214" width={W} height="3" fill="#c084fc" opacity=".5" />
      {[40, 120, 200, 280, 360].map((x) => <g key={x}><rect x={x - 1} y="198" width="2" height="16" fill="#05070f" /><circle cx={x} cy="197" r="3.5" fill="#fde68a" /></g>)}
    </g>
  );
}

function TowersNight({ uid }: SceneProps) {
  const towers = [
    { x: 18, y: 96, w: 52, seed: 51 },
    { x: 80, y: 52, w: 58, seed: 52 },
    { x: 148, y: 20, w: 64, seed: 53 },
    { x: 222, y: 70, w: 54, seed: 54 },
    { x: 286, y: 40, w: 60, seed: 55 },
    { x: 354, y: 110, w: 40, seed: 56 },
  ];
  return (
    <g>
      <defs>
        <Gradient id={`${uid}sky`} stops={[[0, "#04060f"], [1, "#233b86"]]} />
        <Gradient id={`${uid}glow`} stops={[[0, "#2f9bff"], [1, "#0b1230"]]} />
      </defs>
      <rect width={W} height={H} fill={`url(#${uid}sky)`} />
      <Stars seed={9} count={30} maxY={100} />
      {towers.map((t) => (
        <g key={t.x}>
          <rect x={t.x} y={t.y} width={t.w} height={206 - t.y} fill="#0b1436" />
          <rect x={t.x + 6} y={t.y - 8} width={t.w - 12} height="9" fill="#0b1436" />
          <rect x={t.x + t.w / 2 - 1} y={t.y - 22} width="2" height="14" fill="#0b1436" />
          <circle cx={t.x + t.w / 2} cy={t.y - 22} r="2" fill="#f87171" />
          <Windows x={t.x + 5} y={t.y + 6} w={t.w - 10} h={206 - t.y - 20} cols={Math.max(3, Math.round((t.w - 10) / 9))} rows={Math.round((206 - t.y - 20) / 10)} seed={t.seed} on="#fde68a" off="#13214f" lit={0.42} gap={0.45} />
        </g>
      ))}
      <ellipse cx="200" cy="208" rx="230" ry="16" fill={`url(#${uid}glow)`} opacity=".4" />
      <rect y="206" width={W} height="34" fill="#050816" />
      <path d="M0 224 L400 224" stroke="#2f9bff" strokeWidth="2" opacity=".5" />
      <g fill="#fde68a" opacity=".8">{[30, 90, 150, 230, 310, 370].map((x) => <rect key={x} x={x} y="214" width="10" height="2" />)}</g>
    </g>
  );
}

const SCENES: Record<ProjectArtKey, (props: SceneProps) => ReactNode> = {
  "harbor-dawn": HarborDawn,
  "skyline-night": SkylineNight,
  "apartments-day": ApartmentsDay,
  "villa-dusk": VillaDusk,
  "offices-day": OfficesDay,
  "warehouse-day": WarehouseDay,
  "waterfront-sunset": WaterfrontSunset,
  "towers-night": TowersNight,
};

/**
 * A wide cover for a real-estate project: the picture the administrator uploaded when there is one (`imageId`), otherwise the
 * illustration drawn here (not a photograph), which is also what shows if the upload cannot load. It fills its box (set the size with `className`).
 */
export function ProjectCover({ id, name, artKey, imageId, className }: { id: string; name: string; artKey?: string | null; imageId?: string | null; className?: string }) {
  if (!imageId) return <CoverArt id={id} name={name} artKey={artKey} className={className} />;
  return (
    <span className={cn("block h-full w-full overflow-hidden bg-secondary", className)}>
      <UploadedImage key={imageId} id={imageId} alt={`${name}, cover`} {...EARN_IMAGE_SIZE.REAL_ESTATE} fallback={<CoverArt id={id} name={name} artKey={artKey} />} />
    </span>
  );
}

function CoverArt({ id, name, artKey, className }: { id: string; name: string; artKey?: string | null; className?: string }) {
  const key = pickArt("REAL_ESTATE", id, artKey);
  const uid = safeId(useId());
  const Scene = SCENES[key];
  return (
    <svg
      role="img"
      aria-label={`${name}, illustration: ${ART_LABEL[key].toLowerCase()}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      width={W}
      height={H}
      className={cn("block h-full w-full bg-secondary", className)}
    >
      <Scene uid={uid} />
    </svg>
  );
}

/** The picture of one artwork by key, for the admin picker (no product yet). */
export function ArtPreview({ kind, artKey, className }: { kind: "COPY" | "REAL_ESTATE"; artKey: string; className?: string }) {
  return kind === "COPY" ? (
    <ExpertAvatar id={artKey} name={ART_LABEL[artKey as ExpertArtKey] ?? artKey} artKey={artKey} className={className} />
  ) : (
    <ProjectCover id={artKey} name={ART_LABEL[artKey as ProjectArtKey] ?? artKey} artKey={artKey} className={className} />
  );
}
