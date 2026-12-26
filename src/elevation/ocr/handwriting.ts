/**
 * Handwriting is weaker than print for Tesseract. Flag it instead of
 * inventing figures. Halo's subscription brain may re-read the page image
 * when a local OCR pass is uncertain.
 */

const HAND_HINT = /\b(hand[- ]?writ|hand[- ]?written|cursive|pencil|notes?)\b/i;

export type HandwritingGuess = {
  handwritten: boolean;
  uncertain: boolean;
  reason: string;
};

export function guessHandwriting(input: {
  fileName?: string;
  text: string;
  confidence: number | null;
  ocr: boolean;
}): HandwritingGuess {
  const text = input.text || "";
  const letters = (text.match(/[A-Za-z]/g) ?? []).length;
  const digits = (text.match(/\d/g) ?? []).length;
  const words = text.split(/\s+/).filter(Boolean);
  const shortWords = words.filter((word) => word.length <= 2).length;
  const messy = words.length >= 8 && shortWords / words.length > 0.45;
  const named = HAND_HINT.test(input.fileName || "") || HAND_HINT.test(text.slice(0, 400));
  const low = input.ocr && (input.confidence == null || input.confidence < 0.62);
  const sparse = input.ocr && letters + digits < 40;
  const handwritten = Boolean(named || (input.ocr && messy && low));
  const uncertain = Boolean(handwritten || low || sparse);
  let reason = "";
  if (handwritten) reason = "This page looks handwritten. Figures stay on hold until they are confirmed.";
  else if (low) reason = "OCR confidence is low. Figures stay on hold until they are confirmed.";
  else if (sparse) reason = "OCR found too little text. Figures stay on hold until they are confirmed.";
  return { handwritten, uncertain, reason };
}
