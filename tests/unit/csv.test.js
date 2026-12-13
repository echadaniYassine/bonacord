import { describe, expect, it } from "vitest";
import { csvCell, minorToNumber, toCsv } from "@/server/reports/csv";

describe("CSV export", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Chairs, 12")).toBe('"Chairs, 12"');
    expect(csvCell('The "big" screen')).toBe('"The ""big"" screen"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
  });

  it("neutralizes cells that a spreadsheet would run as formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+33 6")).toBe("'+33 6");
    expect(csvCell("-1+1")).toBe("'-1+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell(-15.5)).toBe("-15.5"); // a real number stays a number
  });

  it("starts with a BOM and ends lines with CRLF", () => {
    expect(toCsv(["Name", "Total"], [["IT", minorToNumber(4860050)]])).toBe("﻿Name,Total\r\nIT,48600.5\r\n");
  });
});