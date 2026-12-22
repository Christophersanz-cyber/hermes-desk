import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BUYER_FAQ_ACTIVITY_KIND,
  buyerFaqMarkdown,
  generateBuyerFaqAnswers,
  parseBuyerFaqDetail,
  type BuyerFaqAnswers,
  type BuyerFaqFigures,
} from "./buyer-faq";
import { appendDealActivity, latestDealActivity } from "./data-deal-room";
import {
  LISTING_ACTIVITY_KIND,
  LISTING_ACTIVITY_TITLE,
  listingActivityDetail,
  normalizeListingDraft,
  parseListingActivityDetail,
  type ListingDraft,
} from "./listing";

type TableCache = Partial<Record<string, string>>;

export async function loadListingDraft(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<ListingDraft> {
  const detail = await latestDealActivity(client, cache, workspaceId, LISTING_ACTIVITY_KIND, dealId);
  return parseListingActivityDetail(detail);
}

export async function saveListingDraft(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  draft: ListingDraft,
): Promise<ListingDraft> {
  const next = normalizeListingDraft(draft);
  const detail = listingActivityDetail(next);
  if (!detail) throw new Error("Enter at least one listing field before saving.");
  await appendDealActivity(client, cache, {
    workspaceId,
    actorId,
    kind: LISTING_ACTIVITY_KIND,
    title: LISTING_ACTIVITY_TITLE,
    detail,
    entityType: "deal",
    entityId: dealId,
  });
  const saved = await loadListingDraft(client, cache, workspaceId, dealId);
  if (listingActivityDetail(saved) !== detail) {
    throw new Error("The listing draft was not saved.");
  }
  return saved;
}

export async function loadBuyerFaq(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
): Promise<BuyerFaqAnswers> {
  const detail = await latestDealActivity(client, cache, workspaceId, BUYER_FAQ_ACTIVITY_KIND, dealId);
  return parseBuyerFaqDetail(detail);
}

export async function saveBuyerFaq(
  client: SupabaseClient,
  cache: TableCache,
  workspaceId: string,
  dealId: string,
  actorId: string | null,
  answers: BuyerFaqAnswers,
): Promise<BuyerFaqAnswers> {
  const detail = JSON.stringify({ answers });
  await appendDealActivity(client, cache, {
    workspaceId,
    actorId,
    kind: BUYER_FAQ_ACTIVITY_KIND,
    title: "Buyer FAQ saved",
    detail,
    entityType: "deal",
    entityId: dealId,
  });
  const saved = await loadBuyerFaq(client, cache, workspaceId, dealId);
  if (JSON.stringify(saved) !== JSON.stringify(parseBuyerFaqDetail(detail))) {
    throw new Error("The Buyer FAQ was not saved.");
  }
  return saved;
}

export function generateFaqFromFigures(figures: BuyerFaqFigures): BuyerFaqAnswers {
  return generateBuyerFaqAnswers(figures);
}

export function exportFaqMarkdown(figures: BuyerFaqFigures, answers: BuyerFaqAnswers): string {
  return buyerFaqMarkdown({ ...figures, answers });
}
