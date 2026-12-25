import { describe, expect, it } from "vitest";
import {
  buildMissingItems,
  classifyDocument,
  containsPlainTaxId,
  detectEngagementType,
  extractBusinessIdentity,
  extractK1Owners,
  redactTaxIds,
} from "../src/elevation/deal-builder-extract";
import { looksLikeCreateEngagementRequest } from "../src/shared/deal-builder";

const K1 = `
Schedule K-1 (Form 1065)
Partnership: Harborlight Manufacturing LLC
Partner's name: Elena Voss
Partner's identifying number: 000-00-0000
Ownership percentage: 60%
Role: Partner
Mailing address: 100 Harbor Way, Portland, OR 97201
Email: elena.voss@harborlight.example
`;

const RETURN_1065 = `
Form 1065 U.S. Return of Partnership Income
Name of partnership: Harborlight Manufacturing LLC
Principal business: Light manufacturing
City: Portland, OR
Gross receipts 4200000
Ordinary business income 510000
`;

const PL = `
Harborlight Manufacturing LLC
Profit and Loss
Revenue 4200000
COGS 2100000
Net income 480000
`;

describe("deal builder extraction", () => {
  it("classifies tax returns, K-1s, P&L, and loan applications", () => {
    expect(classifyDocument("Harborlight_1065.pdf", RETURN_1065)).toBe("tax_return_1065");
    expect(classifyDocument("Elena_Voss_K-1.pdf", K1)).toBe("schedule_k1");
    expect(classifyDocument("Harborlight_PL.txt", PL)).toBe("profit_and_loss");
    expect(classifyDocument("SBA_loan_application.pdf", "Loan application and use of proceeds for the borrower")).toBe("loan_application");
    expect(classifyDocument("Buyer_profile.pdf", "Buyer profile and acquisition criteria")).toBe("buyer_profile");
    expect(classifyDocument("Harborlight_CIM.pdf", "Confidential information memorandum teaser")).toBe("cim_teaser");
  });

  it("identifies the primary business from synthetic Harborlight files", () => {
    const identity = extractBusinessIdentity([
      { name: "Harborlight_1065.txt", text: RETURN_1065, classification: "tax_return_1065" },
      { name: "Harborlight_PL.txt", text: PL, classification: "profit_and_loss" },
    ], "Build a sell-side engagement");
    expect(identity.businessName).toMatch(/Harborlight Manufacturing LLC/);
    expect(identity.engagementType).toBe("sell_side");
    expect(identity.revenue).toBe(4200000);
  });

  it("extracts K-1 owner contacts and omits SSNs", () => {
    const owners = extractK1Owners("Elena_Voss_K-1.txt", K1);
    expect(owners).toHaveLength(1);
    expect(owners[0]?.name).toBe("Elena Voss");
    expect(owners[0]?.ownershipPercent).toBe(60);
    expect(owners[0]?.role).toBe("Partner");
    expect(owners[0]?.email).toBe("elena.voss@harborlight.example");
    expect(JSON.stringify(owners)).not.toMatch(/\d{3}-\d{2}-\d{4}/);
    expect(redactTaxIds(K1)).toContain("***-**-****");
    expect(containsPlainTaxId(redactTaxIds(K1))).toBe(false);
  });

  it("detects sell-side, buy-side, and loan origination from the request or files", () => {
    expect(detectEngagementType("Please start a buy-side acquisition engagement", [])).toBe("buy_side");
    expect(detectEngagementType("Create a loan origination deal", [])).toBe("loan_origination");
    expect(detectEngagementType("New sell-side listing", [])).toBe("sell_side");
    expect(detectEngagementType("", [{ name: "loan.pdf", text: "SBA loan application", classification: "loan_application" }])).toBe("loan_origination");
    expect(looksLikeCreateEngagementRequest("Create a new engagement from these files")).toBe(true);
  });

  it("marks received documents and leaves the rest on the Missing Items list", () => {
    const items = buildMissingItems("sell_side", [
      {
        name: "Harborlight_PL.txt",
        path: "/tmp/Harborlight_PL.txt",
        classification: "profit_and_loss",
        classificationLabel: "P&L / Income Statement",
        folder: "Financials",
        needsOcr: false,
        textSample: "Revenue",
        sourceCited: true,
      },
    ]);
    expect(items.find((row) => row.id === "ss_pl")?.status).toBe("received");
    expect(items.find((row) => row.id === "ss_k1")?.status).toBe("requested");
    expect(items.some((row) => row.status === "requested")).toBe(true);
  });
});
