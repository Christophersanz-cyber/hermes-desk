export const WSL_MEMORY_FLOOR_GB = 24;
export const WSL_FIX_MEMORY = "16GB";
export const WSL_FIX_SWAP = "16GB";

export type WslMemoryReport = {
  memoryGb: number | null;
  swapGb: number | null;
  totalGb: number | null;
  low: boolean;
  detail: string;
};

function gigabytes(raw: string): number | null {
  const match = /^(\d+(?:\.\d+)?)\s*(GB|MB)?$/i.exec(raw.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return (match[2] || "GB").toUpperCase() === "MB" ? amount / 1024 : amount;
}

function readKey(text: string, key: "memory" | "swap"): number | null {
  const match = new RegExp(`^\\s*${key}\\s*=\\s*(\\S+)\\s*$`, "im").exec(text);
  if (!match) return null;
  return gigabytes(match[1]);
}

export function readWslMemory(text: string | null): WslMemoryReport {
  if (text === null) {
    return {
      memoryGb: null,
      swapGb: null,
      totalGb: null,
      low: true,
      detail: "WSL has no .wslconfig yet. The MiniMax pack needs about 24 GB of memory plus swap, and the default is smaller than that.",
    };
  }
  const memoryGb = readKey(text, "memory");
  const swapGb = readKey(text, "swap");
  if (memoryGb === null || swapGb === null) {
    return {
      memoryGb,
      swapGb,
      totalGb: null,
      low: true,
      detail: "WSL memory or swap is not set in .wslconfig. The MiniMax pack needs about 24 GB of memory plus swap.",
    };
  }
  const totalGb = memoryGb + swapGb;
  const low = totalGb < WSL_MEMORY_FLOOR_GB;
  return {
    memoryGb,
    swapGb,
    totalGb,
    low,
    detail: low
      ? `WSL memory plus swap is ${trimGb(totalGb)} GB. The MiniMax pack needs about 24 GB and can fail with an out-of-memory error.`
      : `WSL memory plus swap is ${trimGb(totalGb)} GB.`,
  };
}

function trimGb(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function wslConfigWithMemory(text: string, memory = WSL_FIX_MEMORY, swap = WSL_FIX_SWAP): string {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let section = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^\s*\[wsl2\]\s*$/i.test(lines[index])) {
      section = index;
      break;
    }
  }
  if (section < 0) {
    const body = text.trim() ? `${text.replace(/\s*$/, "")}\n\n` : "";
    return `${body}[wsl2]\nmemory=${memory}\nswap=${swap}\n`;
  }
  let end = lines.length;
  for (let index = section + 1; index < lines.length; index += 1) {
    if (/^\s*\[.+\]\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  let sawMemory = false;
  let sawSwap = false;
  const next = lines.map((line, index) => {
    if (index <= section || index >= end) return line;
    if (/^\s*memory\s*=/i.test(line)) {
      sawMemory = true;
      return `memory=${memory}`;
    }
    if (/^\s*swap\s*=/i.test(line)) {
      sawSwap = true;
      return `swap=${swap}`;
    }
    return line;
  });
  const insert = end;
  const added: string[] = [];
  if (!sawMemory) added.push(`memory=${memory}`);
  if (!sawSwap) added.push(`swap=${swap}`);
  next.splice(insert, 0, ...added);
  return `${next.join("\n").replace(/\s*$/, "")}\n`;
}
