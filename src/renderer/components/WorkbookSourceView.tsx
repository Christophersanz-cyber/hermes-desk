import { useEffect, useRef, useState } from "react";
import { highlightRect, sourceCrop, type PageTextBox } from "../../elevation/web-workbook/source-crop";

export function WorkbookSourcePdfView({
  bytes,
  pageNumber,
  highlight,
  onOpenFull,
}: {
  bytes: Uint8Array;
  pageNumber: number;
  highlight: string;
  onOpenFull: () => void;
}) {
  const [page, setPage] = useState(pageNumber);
  const [pageCount, setPageCount] = useState(pageNumber);
  const [error, setError] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    let cancelled = false;
    let destroy: (() => void) | null = null;
    setError(null);

    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = pdfjs.getDocument({ data: bytes.slice() });
      const doc = await task.promise;
      if (cancelled) {
        void doc.destroy();
        return;
      }
      destroy = () => {
        void doc.destroy();
      };
      setPageCount(doc.numPages);
      const shownPage = Math.min(Math.max(page, 1), doc.numPages);
      const shown = await doc.getPage(shownPage);
      const base = shown.getViewport({ scale: 1 });
      const content = await shown.getTextContent();
      const boxes: PageTextBox[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const fontSize = Math.hypot(Number(item.transform[0]), Number(item.transform[1])) || item.height || 12;
        boxes.push({
          text: item.str,
          x: Number(item.transform[4]),
          y: base.height - Number(item.transform[5]) - fontSize,
          width: item.width || item.str.length * fontSize * 0.5,
          height: Math.max(item.height, fontSize * 1.25),
          fontSize,
        });
      }
      const viewWidth = Math.max(host.clientWidth || 560, 320);
      const crop = sourceCrop(base.width, base.height);
      const fit = Math.max(viewWidth / crop.width, 0.85);
      const scale = fit * 2;
      const viewport = shown.getViewport({ scale });
      const rendered = document.createElement("canvas");
      rendered.width = Math.ceil(viewport.width);
      rendered.height = Math.ceil(viewport.height);
      const paint = rendered.getContext("2d");
      if (!paint) throw new Error("The stored PDF could not be drawn.");
      paint.fillStyle = "#ffffff";
      paint.fillRect(0, 0, rendered.width, rendered.height);
      await shown.render({ canvas: rendered, canvasContext: paint, viewport, background: "#ffffff" }).promise;
      if (cancelled) return;
      const outWidth = Math.max(1, Math.round(crop.width * scale));
      const outHeight = Math.max(1, Math.round(crop.height * scale));
      canvas.width = outWidth;
      canvas.height = outHeight;
      canvas.style.width = `${Math.max(1, Math.round(crop.width * fit))}px`;
      canvas.style.height = `${Math.max(1, Math.round(crop.height * fit))}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("The stored PDF could not be drawn.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outWidth, outHeight);
      ctx.drawImage(rendered, crop.x * scale, crop.y * scale, crop.width * scale, crop.height * scale, 0, 0, outWidth, outHeight);
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = "#47b0ff";
      for (const box of boxes) {
        const hit = highlightRect(box, highlight);
        if (!hit) continue;
        ctx.fillRect((hit.x - crop.x) * scale - 3, (box.y - crop.y) * scale - 2, hit.width * scale + 6, box.height * scale + 4);
      }
      host.setAttribute("data-source-ready", "true");
    })().catch(() => {
      if (!cancelled) setError("The stored PDF could not be drawn in this viewer. Open the full document.");
    });

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [bytes, highlight, page]);

  return (
    <div className="elevation-web-workbook-source-view">
      <div className="elevation-toolbar">
        <button type="button" className="text-btn" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous page</button>
        <button type="button" className="text-btn" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next page</button>
        <button type="button" className="text-btn" onClick={onOpenFull}>Open full document</button>
        <span className="meta">PDF page {page} of {pageCount}</span>
      </div>
      <div ref={hostRef} className="elevation-web-workbook-source-canvas">
        <canvas ref={canvasRef} role="img" aria-label={`Stored PDF page ${page}`} />
        {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}

export function WorkbookSourceScanView({ bytes, mimeType, onOpenFull }: { bytes: Uint8Array; mimeType: string; onOpenFull: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    let cancelled = false;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeType || "image/png" });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      const viewWidth = host.clientWidth || 560;
      const scale = viewWidth / Math.max(image.width, 1);
      canvas.width = Math.max(1, Math.round(image.width * scale * 2));
      canvas.height = Math.max(1, Math.round(image.height * scale * 2));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setError("The stored scan could not be drawn in this viewer. Open the full document.");
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      host.setAttribute("data-source-ready", "true");
    };
    image.onerror = () => {
      if (!cancelled) setError("The stored scan could not be drawn in this viewer. Open the full document.");
    };
    image.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [bytes, mimeType]);

  return (
    <div className="elevation-web-workbook-source-view">
      <div className="elevation-toolbar">
        <button type="button" className="text-btn" onClick={onOpenFull}>Open full document</button>
      </div>
      <div ref={hostRef} className="elevation-web-workbook-source-canvas">
        <canvas ref={canvasRef} role="img" aria-label="Stored scanned page" />
        {error ? <p className="elevation-error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
