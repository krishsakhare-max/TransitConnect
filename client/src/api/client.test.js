import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, fetchCarpoolRequests, loginUser, setOnSessionExpired } from "./client.js";

describe("API Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setOnSessionExpired(null);
  });

  it("maps server error payloads into ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: { code: "unauthorized", message: "Incorrect email or password." },
        }),
      }),
    );

    await expect(loginUser({ email: "a@b.com", password: "wrong" })).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "unauthorized",
      message: "Incorrect email or password.",
    });
  });

  it("fires onSessionExpired on 401 from non-auth endpoints", async () => {
    const onExpired = vi.fn();
    setOnSessionExpired(onExpired);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: { code: "unauthorized", message: "Authentication required" },
        }),
      }),
    );

    await expect(fetchCarpoolRequests("bangalore")).rejects.toBeInstanceOf(ApiError);
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it("maps network failures into friendly ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(fetchCarpoolRequests("bangalore")).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
  });
});
