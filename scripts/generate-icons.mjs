#!/usr/bin/env node
/**
 * Generates crisp multi-resolution PNGs, tray icon, Vite public assets,
 * and a multi-size Windows ICO from assets/icon.svg.
 *
 * Uses ImageMagick (magick / convert with librsvg) when available,
 * with a clean Python Pillow fallback if needed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const assetsDir = path.join(rootDir, "assets");
const publicDir = path.join(rootDir, "public");
const svgPath = path.join(assetsDir, "icon.svg");

if (!fs.existsSync(svgPath)) {
  console.error(`Missing source SVG: ${svgPath}`);
  process.exit(1);
}

fs.mkdirSync(publicDir, { recursive: true });

function hasCommand(cmd) {
  const res = spawnSync(cmd, ["-version"], { stdio: "ignore" });
  return res.status === 0;
}

function findMagick() {
  if (hasCommand("magick")) return "magick";
  if (hasCommand("convert")) return "convert";
  return null;
}

function renderWithMagick(magickCmd) {
  const targets = [
    { size: 512, out: path.join(assetsDir, "icon.png") },
    { size: 256, out: path.join(assetsDir, "icon-256.png") },
    { size: 64, out: path.join(assetsDir, "icon-64.png") },
    { size: 32, out: path.join(assetsDir, "tray-icon.png") },
  ];

  // Render crisp high-DPI master at 1024x1024 first, then Lanczos downsample
  const masterPng = path.join(assetsDir, ".icon-master-1024.png");
  try {
    execFileSync(
      magickCmd,
      [
        "-background",
        "none",
        "-density",
        "384",
        svgPath,
        "-resize",
        "1024x1024",
        "-depth",
        "8",
        "-define",
        "png:color-type=6",
        masterPng,
      ],
      { stdio: "inherit" }
    );

    for (const t of targets) {
      execFileSync(
        magickCmd,
        [
          masterPng,
          "-filter",
          "Lanczos",
          "-resize",
          `${t.size}x${t.size}`,
          "-unsharp",
          "0x0.5+0.4+0.02",
          "-depth",
          "8",
          "-define",
          "png:color-type=6",
          t.out,
        ],
        { stdio: "inherit" }
      );
      console.log(`Generated ${path.relative(rootDir, t.out)} (${t.size}x${t.size})`);
    }

    // Build genuine multi-size Windows .ico (16, 24, 32, 48, 64, 128, 256)
    const icoOut = path.join(assetsDir, "icon.ico");
    const icoSizes = [16, 24, 32, 48, 64, 128, 256];
    const tmpFrames = [];
    try {
      for (const s of icoSizes) {
        const frame = path.join(assetsDir, `.ico-frame-${s}.png`);
        execFileSync(
          magickCmd,
          [
            masterPng,
            "-filter",
            "Lanczos",
            "-resize",
            `${s}x${s}`,
            "-depth",
            "8",
            "-define",
            "png:color-type=6",
            frame,
          ],
          { stdio: "inherit" }
        );
        tmpFrames.push(frame);
      }
      execFileSync(magickCmd, [...tmpFrames, icoOut], { stdio: "inherit" });
      console.log(`Generated ${path.relative(rootDir, icoOut)} (${icoSizes.join(", ")}px)`);
    } finally {
      for (const frame of tmpFrames) {
        if (fs.existsSync(frame)) fs.unlinkSync(frame);
      }
    }
  } finally {
    if (fs.existsSync(masterPng)) fs.unlinkSync(masterPng);
  }
}

function renderWithRsvgAndPillow() {
  const py = process.platform === "win32" ? "python" : "python3";
  const rsvg = spawnSync("rsvg-convert", ["--version"], { stdio: "ignore" }).status === 0;
  if (!rsvg) {
    throw new Error("Neither ImageMagick (magick/convert) nor rsvg-convert found to rasterize icon.svg.");
  }
  const masterPng = path.join(assetsDir, ".icon-master-1024.png");
  try {
    execFileSync("rsvg-convert", ["-w", "1024", "-h", "1024", svgPath, "-o", masterPng], {
      stdio: "inherit",
    });
    const pyScript = `
from PIL import Image
import os
master = Image.open(${JSON.stringify(masterPng)}).convert("RGBA")
assets = ${JSON.stringify(assetsDir)}
for name, size in [("icon.png", 512), ("icon-256.png", 256), ("icon-64.png", 64), ("tray-icon.png", 32)]:
    master.resize((size, size), Image.Resampling.LANCZOS).save(os.path.join(assets, name), "PNG")
master.save(os.path.join(assets, "icon.ico"), format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
`;
    execFileSync(py, ["-c", pyScript], { stdio: "inherit" });
  } finally {
    if (fs.existsSync(masterPng)) fs.unlinkSync(masterPng);
  }
}

const magick = findMagick();
if (magick) {
  renderWithMagick(magick);
} else {
  renderWithRsvgAndPillow();
}

// Mirror crisp SVG & 512px PNG into public/ for Vite renderer
fs.copyFileSync(svgPath, path.join(publicDir, "icon.svg"));
fs.copyFileSync(path.join(assetsDir, "icon.png"), path.join(publicDir, "icon.png"));
console.log("Synced public/icon.svg and public/icon.png");
