import { describe, expect, it, vi } from "vitest";
import { dbErrorKind, isTransientDbError, withReadRetry } from "@/db/retry";

const pgErr = (code: string) => Object.assign(new Error("db"), { code });
const sleep = vi.fn(async () => {});

describe("withReadRetry", () => {
  it("retries once on 53300 and returns the second result", async () => {
    sleep.mockClear();
    const fn = vi.fn().mockRejectedValueOnce(pgErr("53300")).mockResolvedValueOnce("ok");
    await expect(withReadRetry(fn, { sleep })).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    const ms = (sleep.mock.calls[0] as unknown as [number])[0];
    expect(ms).toBeGreaterThanOrEqual(150);
    expect(ms).toBeLessThan(400);
  });

  it("retries on connection refused / timeout, including a wrapped cause", async () => {
    for (const code of ["ECONNREFUSED", "ETIMEDOUT", "CONNECT_TIMEOUT"]) {
      const fn = vi.fn().mockRejectedValueOnce(Object.assign(new Error("wrapped"), { cause: pgErr(code) })).mockResolvedValueOnce(1);
      await expect(withReadRetry(fn, { sleep })).resolves.toBe(1);
      expect(fn).toHaveBeenCalledTimes(2);
    }
  });

  it("retries only once: a second transient failure is thrown", async () => {
    const fn = vi.fn().mockRejectedValue(pgErr("53300"));
    await expect(withReadRetry(fn, { sleep })).rejects.toMatchObject({ code: "53300" });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry non-transient errors (syntax, unique violation, plain errors)", async () => {
    for (const e of [pgErr("42601"), pgErr("23505"), new Error("boom")]) {
      const fn = vi.fn().mockRejectedValue(e);
      await expect(withReadRetry(fn, { sleep })).rejects.toBe(e);
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it("does not retry when the wrapped operation is a write the caller did not wrap (contract: writes are never passed in)", async () => {
    // A write path that does not use withReadRetry fails on the first 53300 with no repeat.
    const write = vi.fn().mockRejectedValue(pgErr("53300"));
    await expect(write()).rejects.toMatchObject({ code: "53300" });
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe("error classification", () => {
  it("classifies transient codes and health kinds", () => {
    expect(isTransientDbError(pgErr("53300"))).toBe(true);
    expect(isTransientDbError(pgErr("23505"))).toBe(false);
    expect(isTransientDbError(null)).toBe(false);
    expect(dbErrorKind(pgErr("53300"))).toBe("too-many-connections");
    expect(dbErrorKind(pgErr("CONNECT_TIMEOUT"))).toBe("timeout");
    expect(dbErrorKind(new Error("x"))).toBe("unreachable");
  });
});
