declare module "pdfjs-dist/legacy/build/pdf.mjs" {
  export const getDocument: (src: Record<string, unknown>) => { promise: Promise<unknown> };
  export const GlobalWorkerOptions: { workerSrc: string };
}
