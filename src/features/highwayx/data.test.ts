import { describe, expect, it } from "vitest";

import { isExpenseVisibleWithin15Days } from "@/features/highwayx/data";

describe("driver expense visibility", () => {
  it("shows expense slips through day 15 and hides them after 15 days", () => {
    const now = new Date("2026-11-29T12:00:00.000Z");

    expect(isExpenseVisibleWithin15Days("2026-11-14", now)).toBe(true);
    expect(isExpenseVisibleWithin15Days("2026-11-13", now)).toBe(false);
    expect(isExpenseVisibleWithin15Days("2026-11-30", now)).toBe(false);
  });
});