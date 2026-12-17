// Turns a logo file the researcher picked into a data URL small enough for the
// config (browser only: it needs FileReader, createImageBitmap and a canvas, so
// it is not unit-tested; every decision it makes is in loginBranding.js, which is).
import {
  LOGO_FILE_TYPES,
  chooseLogoEncoding,
  logoFileBytes,
  minifySvg,
  svgProblem,
  svgToDataUrl,
} from './loginBranding.js';

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function drawAndEncode(bitmap, { width, height, mime, quality, flatten }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (flatten) {
    // JPEG has no transparency: without this a transparent logo turns black
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL(mime, quality);
}

const kb = (url) => `${(logoFileBytes(url.length) / 1024).toFixed(1)} KB`;

// -> { ok: true, url, note } or { ok: false, message }. maxLength is the data URL's
// character budget (logoBudget() in loginBranding.js).
export async function logoFromFile(file, maxLength) {
  if (!LOGO_FILE_TYPES.includes(file.type)) {
    return { ok: false, message: 'Choose a PNG, JPEG, WebP or SVG image.' };
  }
  if (maxLength < 200) {
    return {
      ok: false,
      message:
        'There is no room left for a logo: the rest of the config already uses most of what GitHub allows. Shorten it, or use a logo hosted at an https:// address.',
    };
  }

  try {
    if (file.type === 'image/svg+xml') {
      const source = await file.text();
      const problem = svgProblem(source);
      if (problem) return { ok: false, message: problem };
      const url = svgToDataUrl(minifySvg(source));
      if (url.length > maxLength) {
        return {
          ok: false,
          message: `That SVG is too detailed: ${url.length.toLocaleString('en-GB')} characters once packed, and ${maxLength.toLocaleString('en-GB')} fit. Simplify it, save it as a PNG (it will be shrunk to fit), or use a logo hosted at an https:// address.`,
        };
      }
      return { ok: true, url, note: `SVG, ${kb(url)}.` };
    }

    const bitmap = await createImageBitmap(file);
    const result = chooseLogoEncoding({
      naturalWidth: bitmap.width,
      naturalHeight: bitmap.height,
      maxLength,
      encode: (options) => drawAndEncode(bitmap, options),
      original: { url: await readAsDataUrl(file), mime: file.type },
    });
    bitmap.close?.();
    if (!result) {
      return {
        ok: false,
        message: `This image cannot be made small enough: ${maxLength.toLocaleString('en-GB')} characters fit, which is a very small picture. Try a simpler image, or use a logo hosted at an https:// address.`,
      };
    }
    const resized = result.unchanged ? 'kept as it is' : `shrunk to ${result.width} × ${result.height}`;
    return { ok: true, url: result.url, note: `${result.mime.replace('image/', '').toUpperCase()}, ${resized}, ${kb(result.url)}.` };
  } catch {
    return { ok: false, message: 'That file could not be read as an image.' };
  }
}
