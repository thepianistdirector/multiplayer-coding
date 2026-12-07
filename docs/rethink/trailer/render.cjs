// Render trailer.html frame by frame to MP4 (H.264 + AAC) in 16:9 and 9:16.
// Usage: node render.cjs <outDir>   (needs Playwright with Chromium, ffmpeg and python3)
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const FPS = 30;
const out = path.resolve(process.argv[2] || '.');
const page = 'file://' + path.join(__dirname, 'trailer.html') + '?render';

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const wav = path.join(out, 'trailer.wav');
  execFileSync('python3', [path.join(__dirname, 'audio.py'), wav], { stdio: 'inherit' });
  const browser = await chromium.launch();
  for (const [w, h, name] of [[1920, 1080, 'tanduna-trailer-16x9'], [1080, 1920, 'tanduna-trailer-9x16']]) {
    const p = await browser.newPage({ viewport: { width: w, height: h } });
    await p.goto(page);
    await p.evaluate(() => document.fonts.ready);
    const dur = await p.evaluate(() => window.TRAILER_DURATION);
    const frames = Math.round(dur * FPS);
    const ff = require('child_process').spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', wav,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', path.join(out, name + '.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let i = 0; i < frames; i++) {
      await p.evaluate(t => window.seek(t), i / FPS);
      const buf = await p.screenshot({ type: 'jpeg', quality: 95 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await new Promise(r => ff.on('close', r));
    console.log('rendered', name, frames, 'frames');
    await p.close();
  }
  await browser.close();
})();
