import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  fetchCreditPolicy,
  fetchDealLoanSuite,
  fetchLoanBoard,
  fetchLosMath,
  fetchReviewQueue,
  fetchUseOfFunds,
} from "../src/elevation/loan-suite";
import {
  parseCreditPolicy,
  parseDealLoanSuite,
  parseLoanBoard,
  parseLosMath,
  parseReviewQueue,
  parseUseOfFundsStudio,
} from "../src/shared/loan-suite";

type HandlerPayload = {
  dealId: string;
  loanBoard: unknown;
  useOfFunds: unknown;
  losMath: unknown;
  reviewQueue: unknown;
  creditPolicy: unknown;
  suite: unknown;
};

const fixturePath = path.resolve(__dirname, "fixtures/v01634-loan-suite-handlers.json");

const roots = [
  process.env.ELEVATE_OS_ROOT,
  "/tmp/elevate-os",
  path.resolve(__dirname, "../../Elevate-OS"),
  "/agent/repos/Elevate-OS",
].filter((value): value is string => Boolean(value));

function elevateRoot(): string | null {
  for (const root of roots) {
    if (existsSync(path.join(root, "lib/desktop/loans.ts")) && existsSync(path.join(root, "tests/unit/desktop-loans-export.test.ts"))) return root;
  }
  return null;
}

function loadHandlerPayload(): HandlerPayload {
  const recorded = JSON.parse(readFileSync(fixturePath, "utf8")) as HandlerPayload;
  const root = elevateRoot();
  if (!root) return recorded;
  const dir = mkdtempSync(path.join(os.tmpdir(), "loan-suite-"));
  const exported = path.join(dir, "handlers.json");
  execFileSync("npx", ["vitest", "run", "tests/unit/desktop-loans-export.test.ts"], {
    cwd: root,
    env: { ...process.env, ELEVATE_LOAN_SUITE_EXPORT: exported },
    stdio: "pipe",
  });
  return JSON.parse(readFileSync(exported, "utf8")) as HandlerPayload;
}

describe("v0.16.34 desktop loan suite against Elevate Web OS handlers", () => {
  it("parses and fetches the JSON produced by the website desktop loan handlers", async () => {
    const payload = loadHandlerPayload();

    expect(parseLoanBoard(payload.loanBoard)?.columns.some((column) => column.deals.some((row) => row.businessName === "Harborlight Manufacturing"))).toBe(true);
    expect(parseUseOfFundsStudio(payload.useOfFunds)?.uses.length).toBeGreaterThan(0);
    expect(parseLosMath(payload.losMath)?.guarantyPct).toBeGreaterThan(0);
    expect(parseReviewQueue(payload.reviewQueue)?.rows).toBeDefined();
    expect(parseCreditPolicy(payload.creditPolicy)?.rules.length).toBeGreaterThan(0);
    const suite = parseDealLoanSuite(payload.suite);
    expect(suite?.deal.businessName).toBe("Harborlight Manufacturing");
    expect(suite?.scenarios.saved.length).toBe(1);
    expect(suite?.scenarios.rateSensitivity.length).toBe(5);
    expect(suite?.los.exports.map((item) => item.label)).toEqual([
      "Term sheet",
      "Screening worksheet",
      "Checklist",
      "Credit memo",
      "Lender package",
    ]);
    expect(suite?.underwriting.stages).toEqual(["Interview", "Documents", "Eligibility", "Structure", "Collateral", "Closing"]);
    expect(suite?.financialMaster.rows.map((row) => row.key)).toEqual(["revenue", "netIncome", "ebitda", "grossSde", "debt"]);
    expect(suite?.reports.reports.length).toBeGreaterThan(0);
    expect(suite?.preflight.emailNote).toMatch(/Nothing is emailed/);

    const handlerFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/desktop/loan-board") return Response.json(payload.loanBoard);
      if (url.pathname === "/api/desktop/use-of-funds") return Response.json(payload.useOfFunds);
      if (url.pathname === "/api/desktop/los-math") return Response.json(payload.losMath);
      if (url.pathname === "/api/desktop/review-queue") return Response.json(payload.reviewQueue);
      if (url.pathname === "/api/desktop/credit-policy") return Response.json(payload.creditPolicy);
      if (url.pathname.endsWith("/loans")) return Response.json(payload.suite);
      return new Response("missing", { status: 404 });
    };
    const origin = "https://elevate-web-os.vercel.app";
    const board = await fetchLoanBoard({ token: "test-token", fetchImpl: handlerFetch, origin });
    expect(board.ok).toBe(true);
    const studio = await fetchUseOfFunds({ token: "test-token", description: "Harborlight HVAC service", amount: "250000", fetchImpl: handlerFetch, origin });
    expect(studio.ok).toBe(true);
    const math = await fetchLosMath({ token: "test-token", principal: "1850000", ratePct: "11.5", termMonths: "120", grossSde: 420000, fetchImpl: handlerFetch, origin });
    expect(math.ok).toBe(true);
    const queue = await fetchReviewQueue({ token: "test-token", fetchImpl: handlerFetch, origin });
    expect(queue.ok).toBe(true);
    const policy = await fetchCreditPolicy({ token: "test-token", fetchImpl: handlerFetch, origin });
    expect(policy.ok).toBe(true);
    const loaded = await fetchDealLoanSuite({ token: "test-token", dealId: payload.dealId, fetchImpl: handlerFetch, origin });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.data.deal.businessName).toBe("Harborlight Manufacturing");
  });
});
