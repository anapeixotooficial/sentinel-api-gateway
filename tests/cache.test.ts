import { describe, expect, it } from "vitest";
import { TtlResponseCache } from "../src/middleware/cache.js";

describe("TtlResponseCache", () => {
  it("returns HIT before expiration and MISS after TTL expires", () => {
    let nowMs = 10_000;
    const cache = new TtlResponseCache({
      ttlMs: 5_000,
      maxEntries: 10,
      now: () => nowMs,
    });

    expect(cache.get("GET:/items")).toBeNull();
    cache.set("GET:/items", {
      statusCode: 200,
      contentType: "application/json",
      body: '{"ok":true}',
    });

    nowMs += 4_999;
    const hit = cache.get("GET:/items");
    expect(hit).not.toBeNull();
    expect(hit?.body).toBe('{"ok":true}');

    nowMs += 1;
    expect(cache.get("GET:/items")).toBeNull();
  });

  it("evicts least-recently-used entry when maxEntries is reached", () => {
    const cache = new TtlResponseCache({
      ttlMs: 10_000,
      maxEntries: 2,
      now: () => 1_000,
    });

    cache.set("k1", { statusCode: 200, contentType: "text/plain", body: "1" });
    cache.set("k2", { statusCode: 200, contentType: "text/plain", body: "2" });

    // Touch k1 so k2 becomes the least recently used
    expect(cache.get("k1")?.body).toBe("1");

    cache.set("k3", { statusCode: 200, contentType: "text/plain", body: "3" });
    expect(cache.size()).toBe(2);
    expect(cache.get("k1")?.body).toBe("1");
    expect(cache.get("k2")).toBeNull();
    expect(cache.get("k3")?.body).toBe("3");
  });
});
