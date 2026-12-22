export const BUYER_FAQ_NEEDED = "Needed";
export const BUYER_FAQ_ACTIVITY_KIND = "Buyer FAQ";

export const BUYER_FAQ_SECTIONS: readonly { heading: string; questions: string[] }[] = [
  { heading: "A. The Opportunity", questions: ["Why is the owner selling?", "What is the asking price, and what does it include?", "Is real estate included or available separately?"] },
  { heading: "B. Financial Performance", questions: ["What are revenue and SDE for the last three years?", "How is SDE calculated, and what are the add-backs?", "Do the internal P&Ls reconcile to the filed tax returns?"] },
  { heading: "C. Financing", questions: ["Is the business SBA-eligible?", "Does cash flow support debt service at the asking price?"] },
  { heading: "D. Operations", questions: ["What are the hours of operation?", "How many hours per week does the owner work?"] },
  { heading: "E. Customers & Market", questions: ["Who are the customers?", "Who are the main competitors?"] },
  { heading: "F. Employees", questions: ["How many employees are there?", "Will key employees stay?"] },
  { heading: "G. Transition", questions: ["How long will the seller stay to train the buyer?"] },
];

export type BuyerFaqAnswers = Record<string, string>;

export type BuyerFaqFigures = {
  businessName: string;
  revenue: string;
  netIncome: string;
  grossSde: string;
};

export function buyerFaqQuestions(): string[] {
  return BUYER_FAQ_SECTIONS.flatMap((section) => section.questions);
}

export function knownFigure(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  return text || BUYER_FAQ_NEEDED;
}

export function generateBuyerFaqAnswers(figures: BuyerFaqFigures): BuyerFaqAnswers {
  const answers: BuyerFaqAnswers = {};
  for (const question of buyerFaqQuestions()) {
    if (/revenue and SDE/i.test(question)) {
      const revenue = knownFigure(figures.revenue);
      const sde = knownFigure(figures.grossSde);
      const income = knownFigure(figures.netIncome);
      answers[question] = revenue === BUYER_FAQ_NEEDED && sde === BUYER_FAQ_NEEDED && income === BUYER_FAQ_NEEDED
        ? BUYER_FAQ_NEEDED
        : `Revenue ${revenue}. Gross SDE ${sde}. Net income ${income}.`;
    } else {
      answers[question] = BUYER_FAQ_NEEDED;
    }
  }
  return answers;
}

export function parseBuyerFaqDetail(detail: string | null | undefined): BuyerFaqAnswers {
  if (!detail?.trim()) return {};
  try {
    const parsed = JSON.parse(detail) as { answers?: Record<string, unknown> };
    const answers: BuyerFaqAnswers = {};
    for (const question of buyerFaqQuestions()) {
      const value = parsed.answers?.[question];
      if (typeof value === "string") answers[question] = value.slice(0, 4000);
    }
    return answers;
  } catch {
    return {};
  }
}

export function buyerFaqMarkdown(input: BuyerFaqFigures & { answers?: BuyerFaqAnswers }): string {
  const answers = input.answers ?? generateBuyerFaqAnswers(input);
  const lines = ["# Buyer FAQ", "", input.businessName || BUYER_FAQ_NEEDED, ""];
  for (const section of BUYER_FAQ_SECTIONS) {
    lines.push(`## ${section.heading}`, "");
    for (const question of section.questions) {
      lines.push(`**${question}**`, answers[question]?.trim() || BUYER_FAQ_NEEDED, "");
    }
  }
  return lines.join("\n");
}

export function faqStatus(answers: BuyerFaqAnswers): "empty" | "started" | "complete" {
  const questions = buyerFaqQuestions();
  const filled = questions.filter((question) => {
    const value = answers[question]?.trim() ?? "";
    return value && value !== BUYER_FAQ_NEEDED;
  }).length;
  if (filled === 0 && Object.keys(answers).length === 0) return "empty";
  if (filled === 0) return "started";
  if (filled === questions.length) return "complete";
  return "started";
}

export function formatMoneyFigure(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "";
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
