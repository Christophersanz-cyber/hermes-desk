export const WORKBOOK_PAGES = [
  { id: "cover", label: "Cover" },
  { id: "summary", label: "Consolidated Summary" },
  { id: "sde", label: "SDE Bridge" },
  { id: "balance", label: "Balance Sheet" },
  { id: "cashflow", label: "Cash Flow" },
  { id: "addbacks", label: "Add-backs" },
  { id: "assumptions", label: "Assumptions" },
  { id: "loan", label: "Loan Request" },
  { id: "debt", label: "Debt Schedule" },
  { id: "real-estate", label: "Real Estate" },
  { id: "monthly", label: "Month-by-Month" },
] as const;

export type WorkbookPageId = (typeof WORKBOOK_PAGES)[number]["id"];

export function isWorkbookPage(value: string): value is WorkbookPageId {
  return WORKBOOK_PAGES.some((page) => page.id === value);
}

export function workbookPageLabel(page: string): string {
  return WORKBOOK_PAGES.find((item) => item.id === page)?.label ?? page;
}

export const MONTH_KEYS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
