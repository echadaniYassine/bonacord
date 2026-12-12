import { describe, expect, it } from "vitest";
import { daysBetween, formatCount, formatDate, formatMoney, formatPercent, formatRelative } from "@/lib/format";

// fr-FR groups digits with a narrow no-break space (U+202F): normalize for readable assertions.
const plain = (text) => text.replace(/[  ]/g, " ");

describe("format", () => {
  it("formats minor units as money", () => {
    expect(formatMoney(4860000, "en")).toBe("48,600.00");
    expect(plain(formatMoney(4860000, "fr"))).toBe("48 600,00");
    expect(formatMoney(0, "en")).toBe("0.00");
    expect(formatMoney("90000", "en")).toBe("900.00"); // bigint columns arrive as strings from pg
  });

  it("formats dates in the organization's time zone", () => {
    expect(formatDate("2026-12-09T08:12:00Z", "en")).toBe("Dec 9, 2026");
    expect(plain(formatDate("2026-12-09T08:12:00Z", "fr"))).toBe("9 déc. 2026");
  });

  it("formats percentages the local way", () => {
    expect(formatPercent(44, "en")).toBe("44%");
    expect(plain(formatPercent(44, "fr"))).toBe("44 %");
  });

  it("counts whole days and never goes negative", () => {
    expect(daysBetween("2026-12-09T09:00:00Z", "2026-12-12T08:00:00Z")).toBe(2);
    expect(daysBetween("2026-12-12T09:00:00Z", "2026-12-09T08:00:00Z")).toBe(0);
  });

  it("writes relative times", () => {
    const now = "2026-12-12T12:00:00Z";
    expect(formatRelative("2026-12-12T10:00:00Z", now, "en")).toBe("2 hours ago");
    expect(formatRelative("2026-12-11T12:00:00Z", now, "en")).toBe("yesterday");
    expect(formatRelative("2026-12-12T11:59:40Z", now, "fr")).toBe("cette minute-ci");
  });
});
describe("formatCount", () => {
  it("formats whole numbers in each language", () => {
    expect(formatCount(6, "en")).toBe("6");
    expect(formatCount(1200, "en")).toBe("1,200");
    expect(plain(formatCount(1200, "fr"))).toBe("1 200");
  });
});