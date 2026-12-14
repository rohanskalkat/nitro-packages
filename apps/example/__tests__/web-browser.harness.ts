import { describe, expect, it } from "nitro-ui-harness";
import {
  maybeCompleteAuthSession,
  WebBrowserResultType,
} from "nitro-web-browser";

describe("web browser native integration", () => {
  it("resolves nitro-web-browser in the app runtime", () => {
    expect(WebBrowserResultType.CANCEL).toBe("cancel");
  });

  it("reaches the controlled test server", async () => {
    const response = await fetch("http://127.0.0.1:9876/ping");
    expect(response.status).toBe(200);
  });

  it("reports when no auth session can be completed", () => {
    expect(maybeCompleteAuthSession()).toEqual({
      type: "failed",
      message: "Not supported on this platform",
    });
  });
});
