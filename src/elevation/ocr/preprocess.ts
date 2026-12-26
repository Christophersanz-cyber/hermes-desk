/**
 * Clean a page picture before Tesseract. Poor copier scans often have a gray
 * background and speckles; stretching contrast keeps the printed figures.
 */
export async function preprocessForOcr(png: Uint8Array): Promise<Buffer> {
  try {
    const { loadImage, createCanvas } = await import("@napi-rs/canvas");
    if (png.length < 24 || png[0] !== 0x89 || png[1] !== 0x50) return Buffer.from(png);
    const image = await loadImage(Buffer.from(png));
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = frame.data;
    let min = 255;
    let max = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = Math.round(pixels[i]! * 0.299 + pixels[i + 1]! * 0.587 + pixels[i + 2]! * 0.114);
      pixels[i] = gray;
      pixels[i + 1] = gray;
      pixels[i + 2] = gray;
      if (gray < min) min = gray;
      if (gray > max) max = gray;
    }
    const span = Math.max(1, max - min);
    for (let i = 0; i < pixels.length; i += 4) {
      const stretched = Math.round(((pixels[i]! - min) / span) * 255);
      pixels[i] = stretched;
      pixels[i + 1] = stretched;
      pixels[i + 2] = stretched;
    }
    context.putImageData(frame, 0, 0);
    return canvas.toBuffer("image/png");
  } catch {
    return Buffer.from(png);
  }
}
