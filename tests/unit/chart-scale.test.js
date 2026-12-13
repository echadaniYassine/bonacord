import { describe, expect, it } from "vitest";
import { monthNames, niceScale } from "@/components/charts/scale";

describe("chart scale", () => {
  it("rounds the axis up to a nice step", () => {
    expect(niceScale(184_000)).toEqual({ max: 200_000, ticks: [0, 50_000, 100_000, 150_000, 200_000] });
    expect(niceScale(9)).toEqual({ max: 10, ticks: [0, 2.5, 5, 7.5, 10] });
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
  });

  it("names the months in the user's language", () => {
    expect(monthNames("en")[0]).toBe("Jan");
    expect(monthNames("fr")[1]).toBe("févr.");
  });
});