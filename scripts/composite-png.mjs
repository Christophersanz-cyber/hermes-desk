import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateSync, inflateSync } from "node:zlib";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

function decodePng(buf) {
  if (buf.toString("hex", 0, 8) !== "89504e470d0a1a0a") throw new Error("Not a PNG");
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const parts = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") parts.push(data);
    else if (type === "IEND") break;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG ${bitDepth}/${colorType}`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const rgba = Buffer.alloc(width * height * 4);
  let cursor = 0;
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const row = Buffer.from(raw.subarray(cursor, cursor + stride));
    cursor += stride;
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? row[i - channels] : 0;
      const up = previous[i];
      const upLeft = i >= channels ? previous[i - channels] : 0;
      if (filter === 1) row[i] = (row[i] + left) & 255;
      else if (filter === 2) row[i] = (row[i] + up) & 255;
      else if (filter === 3) row[i] = (row[i] + ((left + up) >> 1)) & 255;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const pa = Math.abs(estimate - left);
        const pb = Math.abs(estimate - up);
        const pc = Math.abs(estimate - upLeft);
        const predictor = (pa <= pb && pa <= pc) ? left : pb <= pc ? up : upLeft;
        row[i] = (row[i] + predictor) & 255;
      }
    }
    previous = row;
    for (let x = 0; x < width; x += 1) {
      const source = x * channels;
      const dest = (y * width + x) * 4;
      rgba[dest] = row[source];
      rgba[dest + 1] = row[source + 1];
      rgba[dest + 2] = row[source + 2];
      rgba[dest + 3] = channels === 4 ? row[source + 3] : 255;
    }
  }
  return { width, height, rgba };
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function blit(base, layer, x, y, width, height) {
  if (width <= 0 || height <= 0) return;
  for (let row = 0; row < height; row += 1) {
    const targetY = y + row;
    if (targetY < 0 || targetY >= base.height) continue;
    const sourceY = Math.min(layer.height - 1, Math.floor((row * layer.height) / height));
    for (let col = 0; col < width; col += 1) {
      const targetX = x + col;
      if (targetX < 0 || targetX >= base.width) continue;
      const sourceX = Math.min(layer.width - 1, Math.floor((col * layer.width) / width));
      const source = (sourceY * layer.width + sourceX) * 4;
      const dest = (targetY * base.width + targetX) * 4;
      const alpha = layer.rgba[source + 3] / 255;
      if (alpha <= 0) continue;
      for (let channel = 0; channel < 3; channel += 1) {
        base.rgba[dest + channel] = Math.round(layer.rgba[source + channel] * alpha + base.rgba[dest + channel] * (1 - alpha));
      }
      base.rgba[dest + 3] = 255;
    }
  }
}

export function compositeToolShot(dir) {
  const meta = JSON.parse(readFileSync(path.join(dir, "tool-meta.json"), "utf8"));
  const base = decodePng(readFileSync(path.join(dir, "tool-bot.png")));
  const layer = decodePng(readFileSync(path.join(dir, "tool-layer.png")));
  const scale = Number(meta.scale) || 1;
  blit(
    base,
    layer,
    Math.round(meta.x * scale),
    Math.round(meta.y * scale),
    Math.round(meta.width * scale),
    Math.round(meta.height * scale),
  );
  writeFileSync(path.join(dir, "tool-bot.png"), encodePng(base.width, base.height, base.rgba));
}
