import type { ElevationCimSection } from "../shared/elevation";
import { faqStatus, type BuyerFaqAnswers } from "./buyer-faq";
import { listingStatus, type ListingDraft } from "./listing";

export type PackagePieceStatus = "empty" | "started" | "complete";

export function cimStatus(sections: readonly ElevationCimSection[]): PackagePieceStatus {
  const bodies = sections.map((section) => section.bodyMarkdown.trim()).filter(Boolean);
  if (!bodies.length) return "empty";
  if (bodies.length === sections.length && sections.length > 0) return "complete";
  return "started";
}

export function packagePieceLabel(status: PackagePieceStatus): string {
  if (status === "complete") return "Complete";
  if (status === "started") return "Started";
  return "Not started";
}

export function dealPackageStatus(input: {
  listing: ListingDraft;
  cim: readonly ElevationCimSection[];
  faq: BuyerFaqAnswers;
}): { listing: PackagePieceStatus; cim: PackagePieceStatus; faq: PackagePieceStatus } {
  return {
    listing: listingStatus(input.listing),
    cim: cimStatus(input.cim),
    faq: faqStatus(input.faq),
  };
}
