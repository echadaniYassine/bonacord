import { describe, expect, it } from "vitest";
import { describeChange } from "@/server/audit/diff";

describe("audit change description", () => {
  it("an update lists only the fields that changed, without timestamps", () => {
    const before = { id: 7, status: "SUBMITTED", version: 3, title: "Chairs", updated_at: "2026-12-01T10:00:00Z" };
    const after = { id: 7, status: "MANAGER_APPROVED", version: 4, title: "Chairs", updated_at: "2026-12-02T10:00:00Z" };
    expect(describeChange(before, after)).toEqual({
      op: "UPDATE",
      fields: [
        { name: "status", before: "SUBMITTED", after: "MANAGER_APPROVED" },
        { name: "version", before: 3, after: 4 },
      ],
    });
  });

  it("an insert shows the new values (empty ones left out)", () => {
    expect(describeChange(null, { id: 1, description: "Chair", quantity: 4, comment: null, created_at: "x" })).toEqual({
      op: "INSERT",
      fields: [
        { name: "description", before: undefined, after: "Chair" },
        { name: "quantity", before: undefined, after: 4 },
      ],
    });
  });

  it("a delete shows the old values", () => {
    expect(describeChange({ id: 1, description: "Desk" }, null)).toEqual({
      op: "DELETE",
      fields: [{ name: "description", before: "Desk", after: undefined }],
    });
  });

  it("compares nested JSON by value", () => {
    expect(describeChange({ id: 1, meta: { a: 1 } }, { id: 1, meta: { a: 1 } }).fields).toEqual([]);
  });
});