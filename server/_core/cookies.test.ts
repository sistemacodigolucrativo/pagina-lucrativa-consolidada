import { describe, expect, it, vi } from "vitest";
import { getSessionCookieOptions } from "./cookies";

function request(protocol: "http" | "https", forwardedProto?: string) {
  return {
    protocol,
    headers: forwardedProto ? { "x-forwarded-proto": forwardedProto } : {},
  } as any;
}

describe("getSessionCookieOptions", () => {
  it("uses a browser-compatible Lax cookie for the HTTP IP preview", () => {
    expect(getSessionCookieOptions(request("http"))).toMatchObject({
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: false,
    });
  });

  it("keeps SameSite=None with Secure for HTTPS and proxied HTTPS", () => {
    expect(getSessionCookieOptions(request("https"))).toMatchObject({
      sameSite: "none",
      secure: true,
    });
    expect(getSessionCookieOptions(request("http", "https"))).toMatchObject({
      sameSite: "none",
      secure: true,
    });
  });

  it("isolates production VDI sessions under /vdi", () => {
    vi.stubEnv("VITE_DEV_PREFIX", "/vdi");
    try {
      expect(getSessionCookieOptions(request("https"))).toMatchObject({ path: "/vdi", secure: true, sameSite: "none" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("isolates development sessions under the /dev path", () => {
    const previousPrefix = process.env.VITE_DEV_PREFIX;
    process.env.VITE_DEV_PREFIX = "/dev";
    expect(getSessionCookieOptions(request("https"))).toMatchObject({ path: "/dev" });
    if (previousPrefix === undefined) delete process.env.VITE_DEV_PREFIX;
    else process.env.VITE_DEV_PREFIX = previousPrefix;
  });
});
