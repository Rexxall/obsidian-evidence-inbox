import { describe, expect, it } from "vitest";
import {
  hasUrlCredentials,
  isAllowedMediaUrl,
  isAllowedXhsPageUrl,
  platformBlockMessage,
  safeAiEndpoint,
  sanitizeDiagnostic,
  stripUrlSecrets, withoutUrlCredentials } from "../src/core/security";
import { isPublicNetworkAddress } from "../src/network/safe-get";

describe("network and diagnostic safety", () => {
  it("uses exact page-host allowlisting", () => {
    expect(isAllowedXhsPageUrl("https://www.xiaohongshu.com/explore/67abc1230000000012345678")).toBe(true);
    expect(isAllowedXhsPageUrl("https://xhslink.cn/o/code")).toBe(true);
    expect(isAllowedXhsPageUrl("http://xhslink.cn/o/code")).toBe(false);
    expect(isAllowedXhsPageUrl("https://www.xiaohongshu.com/user/profile/abc12345")).toBe(false);
    expect(isAllowedXhsPageUrl(`https://www.xiaohongshu.com/explore/${"a".repeat(200)}`)).toBe(false);
    expect(isAllowedXhsPageUrl("https://xiaohongshu.com.evil.test/explore/abc12345")).toBe(false);
    expect(isAllowedXhsPageUrl("file:///etc/passwd")).toBe(false);
  });

  it("rejects private, loopback, link-local, and documentation network targets", () => {
    expect(isPublicNetworkAddress("8.8.8.8")).toBe(true);
    expect(isPublicNetworkAddress("10.0.0.1")).toBe(false);
    expect(isPublicNetworkAddress("127.0.0.1")).toBe(false);
    expect(isPublicNetworkAddress("169.254.169.254")).toBe(false);
    expect(isPublicNetworkAddress("::1")).toBe(false);
    expect(isPublicNetworkAddress("0:0:0:0:0:0:0:1")).toBe(false);
    expect(isPublicNetworkAddress("0:0:0:0:0:ffff:127.0.0.1")).toBe(false);
    expect(isPublicNetworkAddress("::127.0.0.1")).toBe(false);
    expect(isPublicNetworkAddress("fd00::1")).toBe(false);
    expect(isPublicNetworkAddress("2001:db8::1")).toBe(false);
  });

  it("allows only HTTPS Xiaohongshu media hosts", () => {
    expect(isAllowedMediaUrl("https://sns-webpic-qc.xhscdn.com/a.jpg")).toBe(true);
    expect(isAllowedMediaUrl("http://sns-webpic-qc.xhscdn.com/a.jpg")).toBe(false);
    expect(isAllowedMediaUrl("https://xhscdn.com.evil.test/a.jpg")).toBe(false);
    expect(isAllowedMediaUrl("https://127.0.0.1/a.jpg")).toBe(false);
  });

  it("redacts credentials and URL parameters from diagnostics", () => {
    const providerKey = ["sk", "123456789abcdef"].join("-");
    const message = sanitizeDiagnostic(
      `api_key=very-secret ${providerKey} Bearer tokenvalue123 https://example.com/x?token=oops`
    );
    expect(message).not.toContain("very-secret");
    expect(message).not.toContain("123456789abcdef");
    expect(message).not.toContain("tokenvalue123");
    expect(message).not.toContain("token=oops");
    expect(sanitizeDiagnostic("Authorization: Bearer tokenvalue123")).toBe("[redacted]");
    const jsonMessage = sanitizeDiagnostic('{"Authorization":"Bearer abc$def123"}');
    expect(jsonMessage).not.toContain("abc$def123");
    expect(jsonMessage).toContain("[redacted]");
  });

  it("strips share query parameters before durable display", () => {
    expect(stripUrlSecrets("https://xhslink.cn/a/code?xsec_token=secret#fragment"))
      .toBe("https://xhslink.cn/a/code");
  });

  it("requires HTTPS AI endpoints except loopback development", () => {
    expect(safeAiEndpoint("https://api.openai.com/v1")?.href).toBe("https://api.openai.com/v1");
    expect(safeAiEndpoint("http://localhost:11434/v1")?.hostname).toBe("localhost");
    expect(safeAiEndpoint("http://10.0.0.4/v1")).toBeNull();
    expect(safeAiEndpoint("file:///tmp/model")).toBeNull();
  });
});

describe("platform block redirects", () => {
  it("names Xiaohongshu's login page as the platform refusing, with its numeric code only", () => {
    const message = platformBlockMessage(
      "https://www.rednote.com/website-login/error?redirectPath=https%3A%2F%2Fwww.rednote.com%2Fdiscovery%2Fitem%2Fabc%3Fxsec_token%3Dsecret&error_code=300011&error_msg=x&uuid=u"
    );
    expect(message).toContain("登录或验证页");
    expect(message).toContain("300011");
    expect(message).not.toContain("secret");
    expect(platformBlockMessage("https://www.xiaohongshu.com/website-login/captcha")).toContain("登录或验证页");
    expect(platformBlockMessage("https://www.xiaohongshu.com/login?error_code=12ab")).not.toContain("12ab");
  });

  it("leaves other redirects to the normal rule", () => {
    expect(platformBlockMessage("https://evil.example/website-login/error?error_code=1")).toBeNull();
    expect(platformBlockMessage("https://www.xiaohongshu.com/user/profile/abc")).toBeNull();
    expect(platformBlockMessage("https://xhslink.com/website-login")).toBeNull();
  });
});

describe("AI address with credentials", () => {
  it.each([
    ["https://user:pw@api.example/v1", true],
    ["https://token@api.example/v1", true],
    ["https://api.example/v1?key=abc", true],
    ["https://api.example/v1?api-version=2026-01&key=abc", true],
    ["https://api.example/v1?api-version=2026-01", false],
    ["https://api.example/v1?", false],
    ["https://api.example/a@b/v1", false],
    ["http://localhost:11434", false],
    ["", false]
  ])("%s: %s", (address, carries) => {
    expect(hasUrlCredentials(address)).toBe(carries);
  });
});

describe("AI address without credentials", () => {
  it.each([
    ["https://api.example/v1", "https://api.example/v1"],
    ["https://api.example/v1/", "https://api.example/v1/"],
    ["http://localhost:11434", "http://localhost:11434"],
    ["http://[::1]:1234/v1", "http://[::1]:1234/v1"],
    ["https://api.example/a@b/v1", "https://api.example/a@b/v1"],
    ["https://user:pw@api.example:8443/v1", "https://api.example:8443/v1"],
    ["https://token@api.example/v1", "https://api.example/v1"],
    ["https://user:pw@api.example/a@b", "https://api.example/a@b"],
    ["https://api.example/v1?key=abc#t", "https://api.example/v1"],
    ["https://user:p/w@api.example/v1", "https://api.example/v1"],
    ["https://user:secret", "https://user"],
    ["", ""]
  ])("%s is saved as %s", (typed, saved) => {
    expect(withoutUrlCredentials(typed)).toBe(saved);
  });
});
