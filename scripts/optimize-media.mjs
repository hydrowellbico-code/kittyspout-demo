/**
 * Keeps the GitHub Pages site under its size limits (site < 1 GB, files < 100 MB): re-encodes the captured videos
 * (H.264, 720p max, CRF 30) and recompresses the heaviest PNG / JPEG files, keeping every file name (pages
 * reference them as-is). Files in out/ may be hard links to the captured media: a new file always replaces the
 * link, the source is never written to.
 *
 * Usage: FFMPEG=<path to ffmpeg> node scripts/optimize-media.mjs [videos|images|all]
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const OUT = path.resolve("out");
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const mode = process.argv[2] ?? "all";
// optional cache of re-encoded files (rebuilds skip the slow ffmpeg pass)
const CACHE = process.env.MEDIA_CACHE ? path.resolve(process.env.MEDIA_CACHE) : null;
const MB = 1048576;
const CRF = process.env.VIDEO_CRF ?? "30";
const SHORT = process.env.VIDEO_SHORT_SIDE ?? "720";
const MIN_MB = Number(process.env.VIDEO_MIN_MB ?? 4);

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const files = walk(OUT);
let saved = 0;

function replaceIfSmaller(dest, tmp) {
  const before = fs.statSync(dest).size;
  const after = fs.existsSync(tmp) ? fs.statSync(tmp).size : 0;
  if (after > 0 && after < before * 0.9) {
    fs.rmSync(dest); // removes the hard link only
    fs.renameSync(tmp, dest);
    saved += before - after;
    return true;
  }
  if (fs.existsSync(tmp)) fs.rmSync(tmp);
  return false;
}

if (mode === "videos" || mode === "all") {
  const videos = files.filter((f) => /\.mp4$/i.test(f) && fs.statSync(f).size > MIN_MB * MB).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  for (const f of videos) {
    const tmp = f.replace(/\.mp4$/i, ".tmp-reencode.mp4");
    const cached = CACHE && path.join(CACHE, path.relative(OUT, f));
    if (cached && fs.existsSync(cached)) {
      fs.copyFileSync(cached, tmp);
      replaceIfSmaller(f, tmp);
      console.log(`from cache ${path.relative(OUT, f)}`);
      continue;
    }
    const r = spawnSync(
      FFMPEG,
      [
        "-y", "-loglevel", "error", "-i", f,
        "-vf", `scale='if(gt(iw,ih),-2,min(${SHORT},iw))':'if(gt(iw,ih),min(${SHORT},ih),-2)'`,
        "-c:v", "libx264", "-crf", CRF, "-preset", "fast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", tmp,
      ],
      { stdio: "inherit" },
    );
    const before = fs.statSync(f).size;
    const ok = r.status === 0 && replaceIfSmaller(f, tmp);
    if (ok && cached) {
      fs.mkdirSync(path.dirname(cached), { recursive: true });
      fs.copyFileSync(f, cached);
    }
    console.log(`${ok ? "re-encoded" : "kept"} ${(before / MB).toFixed(1)} MB -> ${(fs.statSync(f).size / MB).toFixed(1)} MB  ${path.relative(OUT, f)}`);
  }
}

if (mode === "images" || mode === "all") {
  const { default: sharp } = await import("sharp");
  sharp.concurrency(1);
  const images = files.filter((f) => /\.(png|jpe?g)$/i.test(f) && fs.existsSync(f) && fs.statSync(f).size > 400 * 1024);
  for (const f of images) {
    const tmp = f + ".tmp-opt";
    try {
      const img = sharp(f, { limitInputPixels: false });
      if (/\.png$/i.test(f)) await img.png({ palette: true, quality: 85, effort: 6, compressionLevel: 9 }).toFile(tmp);
      else await img.jpeg({ quality: 80, mozjpeg: true }).toFile(tmp);
      replaceIfSmaller(f, tmp);
    } catch (e) {
      if (fs.existsSync(tmp)) fs.rmSync(tmp);
      console.warn(`skipped ${path.relative(OUT, f)}: ${e.message}`);
    }
  }
}

let total = 0;
let biggest = 0;
for (const f of walk(OUT)) {
  const s = fs.statSync(f).size;
  total += s;
  biggest = Math.max(biggest, s);
}
console.log(`saved ${(saved / MB).toFixed(1)} MB; out/ = ${(total / MB).toFixed(1)} MB; largest file ${(biggest / MB).toFixed(1)} MB`);
