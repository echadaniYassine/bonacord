import { describe, expect, it } from "vitest";
import { fieldErrorsOf, readRequestForm, requestInput } from "@/server/requests/schema";

function form(fields) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, typeof value === "string" ? value : JSON.stringify(value));
  return data;
}

const valid = {
  intent: "submit",
  title: "  Laptops for the HR team ",
  category: "HARDWARE",
  neededBy: "2027-01-15",
  justification: "Two new assistants.",
  items: [{ description: "Laptop", quantity: "2", unitPrice: "21500" }, { description: "Bag", quantity: "2", unitPrice: "450,00" }],
};

describe("request form validation", () => {
  it("accepts a valid request and converts amounts to minor units", () => {
    const result = requestInput.safeParse(readRequestForm(form(valid)));
    expect(result.success).toBe(true);
    expect(result.data.title).toBe("Laptops for the HR team");
    expect(result.data.items).toEqual([
      { description: "Laptop", quantity: 2, unitPrice: 2150000 },
      { description: "Bag", quantity: 2, unitPrice: 45000 },
    ]);
  });

  it("reports each wrong field by its path", () => {
    const result = requestInput.safeParse(readRequestForm(form({
      ...valid,
      title: " ",
      category: "FOOD",
      neededBy: "15/01/2027",
      items: [{ description: "Dock", quantity: "0", unitPrice: "abc" }],
    })));
    expect(result.success).toBe(false);
    expect(fieldErrorsOf(result.error)).toEqual({
      title: "required",
      category: "category",
      neededBy: "date",
      "items.0.quantity": "quantity",
      "items.0.unitPrice": "amount",
    });
  });

  it("needs at least one item and refuses a broken items field", () => {
    expect(fieldErrorsOf(requestInput.safeParse(readRequestForm(form({ ...valid, items: [] }))).error)).toEqual({ items: "no_items" });
    const broken = form(valid);
    broken.set("items", "{not json");
    expect(requestInput.safeParse(readRequestForm(broken)).success).toBe(false);
  });

  it("refuses an unknown intent (the browser cannot invent actions)", () => {
    expect(requestInput.safeParse(readRequestForm(form({ ...valid, intent: "approve" }))).success).toBe(false);
  });

  it("allows an empty needed-by date", () => {
    expect(requestInput.safeParse(readRequestForm(form({ ...valid, neededBy: "" }))).data.neededBy).toBeNull();
  });
});