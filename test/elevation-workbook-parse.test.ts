import { describe, expect, it } from "vitest";
import { elevationLocalFilePath } from "../src/elevation/paths";
import { cleanLocalFolder } from "../src/shared/elevation";
import { normalizeImportLabel, parseCsvFinancial, suggestImportMappings } from "../src/elevation/workbook-parse";

describe("elevation workbook import", () => {
  it("parses CSV rows and suggests mappings", () => {
    const csv = "Line,FY2022,FY2023\nRevenue,100,200\nCOGS,40,80\n";
    const preview = parseCsvFinancial(csv, "sample.csv");
    expect(preview.periodLabels).toEqual(["FY2022", "FY2023"]);
    expect(preview.rows[0]?.label).toBe("Revenue");
    const mappings = suggestImportMappings(preview);
    expect(normalizeImportLabel("Total Revenue")).toBe("revenue");
    expect(mappings[0]?.lineKey).toBe("revenue");
  });

  it("blocks J:\\ paths on import and export helpers", () => {
    expect(() => elevationLocalFilePath("J:\\Personal\\file.xlsx")).toThrow(/J:\\/);
    expect(() => cleanLocalFolder("J:\\Elevation", true)).toThrow(/J:\\/);
  });
});