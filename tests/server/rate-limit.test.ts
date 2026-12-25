import { describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { check, clientIp, enforce, hit } from "@/server/rate-limit";
import { testDb } from "../helpers";

/** 5 seconds into a minute, so the one-minute window runs from 10:00:00 to 10:01:00. */
const T0 = new Date("2026-12-25T10:00:05Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);
const limit = { max: 3, windowS: 60 };

describe("rate limits", () => {
  it("counts requests in a fixed window, then starts again in the next one", async () => {
    const db = await testDb();
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push(await hit(db, "test:a", limit, at(i)));
    expect(seen.map((v) => v.allowed)).toEqual([true, true, true, false]);
    expect(seen[3]).toMatchObject({ count: 4, retryAfterS: 52 });
    expect(await hit(db, "test:a", limit, at(60))).toMatchObject({ allowed: true, count: 1 });
  });

  it("keeps keys apart, and counts concurrent requests exactly", async () => {
    const db = await testDb();
    await hit(db, "test:b", limit, T0);
    expect((await hit(db, "test:c", limit, T0)).count).toBe(1);
    const counts = await Promise.all(Array.from({ length: 8 }, () => hit(db, "test:d", { max: 100, windowS: 60 }, T0)));
    expect(counts.map((v) => v.count).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("answers RATE_LIMITED with a retry time past the limit", async () => {
    const db = await testDb();
    await expect(enforce(db, "test:e", { max: 0, windowS: 60 }, "Slow down.")).rejects.toMatchObject({
      code: "RATE_LIMITED",
      details: { retry_after_s: expect.any(Number) },
    });
  });

  it("lets requests through when the limiter itself fails", async () => {
    const broken = {
      insert: () => {
        throw new Error("database unavailable");
      },
    } as unknown as Db;
    expect(await check(broken, "test:f", limit)).toBeNull();
    await expect(enforce(broken, "test:f", { max: 0, windowS: 60 }, "Slow down.")).resolves.toBeUndefined();
  });

  it("takes the caller's address from the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
