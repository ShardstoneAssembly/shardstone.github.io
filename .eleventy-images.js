// Makes small WebP copies of every local image when the site is built, so the
// originals uploaded through the CMS can stay as large as they like.
const sharp = require('sharp');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WIDTHS = [480, 800, 1200];
const FULL_WIDTH = 1800;       // opened in the lightbox
const BACKGROUND_WIDTH = 1920;
const SITE_URL = 'https://shardstone.net';
const DEFAULT_SIZES = '(max-width: 768px) 100vw, 430px';

const cache = new Map();

function once(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

function sourceFile(url) {
  const file = '.' + decodeURI(url.replace(/&amp;/g, '&'));
  if (!/\.(jpe?g|png|webp)$/i.test(file)) return null;
  if (!fs.existsSync(file)) {
    console.warn(`[images] Not found: ${file}`);
    return null;
  }
  return file;
}

function outputName(file, label, ext) {
  const hash = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
  const name = path.basename(file, path.extname(file)).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  return `/assets/img/${name}-${hash}-${label}.${ext}`;
}

function webp(file, width, quality, outDir) {
  return once(`${file}|${width}|${quality}`, async () => {
    const url = outputName(file, width, 'webp');
    const info = await sharp(file).rotate().resize({ width, withoutEnlargement: true })
      .webp({ quality }).toFile(outDir + url);
    return { url, width: info.width, height: info.height };
  });
}

function shareImage(file, outDir) {
  return once(`${file}|share`, async () => {
    const url = outputName(file, 'share', 'jpg');
    await sharp(file).rotate().resize(1200, 630, { fit: 'cover' })
      .flatten({ background: '#111111' }).jpeg({ quality: 84 }).toFile(outDir + url);
    return url;
  });
}

async function replaceAsync(text, pattern, fn) {
  const jobs = [];
  text.replace(pattern, (...args) => { jobs.push(fn(...args)); return ''; });
  const done = await Promise.all(jobs);
  return text.replace(pattern, () => done.shift());
}

async function responsiveImage(tag, url, outDir) {
  const file = sourceFile(url);
  if (!file) return tag;
  // Full-width banners also need a larger copy for big screens
  const widths = /\ssizes="[^"]*100vw"/.test(tag) ? [...WIDTHS, FULL_WIDTH] : WIDTHS;
  const sizes = await Promise.all(widths.map(w => webp(file, w, 78, outDir)));
  const unique = sizes.filter((s, i) => sizes.findIndex(o => o.width === s.width) === i);
  const largest = unique[unique.length - 1];
  const full = await webp(file, FULL_WIDTH, 84, outDir);
  let attrs = `src="${unique[Math.min(1, unique.length - 1)].url}"`
    + ` srcset="${unique.map(s => `${s.url} ${s.width}w`).join(', ')}"`
    + ` width="${largest.width}" height="${largest.height}" data-full="${full.url}"`;
  if (!/\ssizes=/.test(tag)) attrs += ` sizes="${DEFAULT_SIZES}"`;
  return tag.replace(/src="[^"]*"/, () => attrs);
}

module.exports = function (eleventyConfig) {
  eleventyConfig.addTransform('images', async function (content) {
    const page = this.page.outputPath;
    if (!page || !page.endsWith('.html') || page.includes('/admin/')) return content;
    const outDir = this.page.outputPath.slice(0, -this.page.url.length - 'index.html'.length) || '_site';
    fs.mkdirSync(outDir + '/assets/img', { recursive: true });

    content = await replaceAsync(content, /<img\b[^>]*?\ssrc="(\/assets\/images\/[^"]+)"[^>]*>/g,
      (tag, url) => responsiveImage(tag, url, outDir));

    content = await replaceAsync(content, /url\('(\/assets\/images\/[^']+)'\)/g, async (match, url) => {
      const file = sourceFile(url);
      return file ? `url('${(await webp(file, BACKGROUND_WIDTH, 76, outDir)).url}')` : match;
    });

    return replaceAsync(content, /(<meta property="og:image" content=")(\/assets\/images\/[^"]+)"/g,
      async (match, start, url) => {
        const file = sourceFile(url);
        return `${start}${SITE_URL}${file ? await shareImage(file, outDir) : encodeURI(url)}"`;
      });
  });
};
