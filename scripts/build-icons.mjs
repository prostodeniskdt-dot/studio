// Run from the repository root with Node and ImageMagick installed.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const svg = await readFile('public/mark.svg');
const render = (size) => sharp(svg).resize(size).removeAlpha().png();
for (const size of [72, 96, 128, 144, 152, 192, 384, 512]) {
  await render(size).toFile(`public/icons/icon-${size}x${size}.png`);
}
await render(180).toFile('public/icons/apple-touch-icon.png');

// Keep all lettering inside Android's safe circle (radius 40% of the icon).
await sharp({
  create: { width: 512, height: 512, channels: 3, background: '#09090b' },
})
  .composite([{ input: await render(344).toBuffer() }])
  .removeAlpha()
  .png()
  .toFile('public/icons/maskable.png');

execFileSync('convert', [
  'public/icons/icon-512x512.png',
  '-define', 'icon:auto-resize=64,48,32,16',
  'src/app/favicon.ico',
]);

// Older clients may still request the original 150 × 50 banners.
for (const [variant, background] of [['light', '#09090b'], ['dark', '#f4f4f5']]) {
  await render(50)
    .extend({ top: 0, bottom: 0, left: 50, right: 50, background })
    .toFile(`public/images/logo/logo-${variant}.png`);
}
