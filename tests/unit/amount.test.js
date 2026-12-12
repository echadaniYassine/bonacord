import { describe, expect, it } from "vitest";
import { minorToInput, parseAmount, parseQuantity } from "@/lib/amount";

describe("parseAmount", () => {
  it.each([
    ["21500", 2150000],
    ["21500.5", 2150050],
    ["21500,50", 2150050],
    ["21 500,00", 2150000],
    ["0", 0],
    ["0.05", 5],
  ])("%s -> %i", (text, minor) => expect(parseAmount(text)).toBe(minor));

  it.each(["", "abc", "-5", "1,500.00", "12.345", "1e5", "99999999999"])("refuses %j", (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe("parseQuantity", () => {
  it("accepts whole numbers from 1 to 100,000", () => {
    expect(parseQuantity("2")).toBe(2);
    expect(parseQuantity(" 100000 ")).toBe(100000);
  });
  it.each(["0", "-1", "1.5", "100001", "", "two"])("refuses %j", (text) => {
    expect(parseQuantity(text)).toBeNull();
  });
});

it("shows saved amounts with two decimals", () => {
  expect(minorToInput(2150000)).toBe("21500.00");
  expect(minorToInput("45000")).toBe("450.00");
});