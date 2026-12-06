import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { logoSvg } from "../src/config/logo";

const root = process.cwd();

function png(svg: string, size: number): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
}

async function main() {
  const iconsDir = path.join(root, "public", "icons");
  await mkdir(iconsDir, { recursive: true });

  const targets = [
    { file: "icon-192.png", size: 192, svg: logoSvg({ tile: "rounded", markScale: 0.72 }) },
    { file: "icon-512.png", size: 512, svg: logoSvg({ tile: "rounded", markScale: 0.72 }) },
    { file: "icon-maskable-512.png", size: 512, svg: logoSvg({ tile: "full", markScale: 0.56 }) },
    { file: "apple-touch-icon.png", size: 180, svg: logoSvg({ tile: "full", markScale: 0.72 }) },
  ];
  for (const target of targets) {
    await writeFile(path.join(iconsDir, target.file), png(target.svg, target.size));
  }
  await writeFile(
    path.join(root, "src", "app", "icon.svg"),
    logoSvg({ tile: "rounded", markScale: 0.8 }) + "\n",
  );
  console.log(`Wrote ${targets.length} PNG icons and src/app/icon.svg`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
