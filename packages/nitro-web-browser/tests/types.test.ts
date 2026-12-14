import { expect, test } from "bun:test";
import { webBrowserEventHarness } from "./nitro-test-runtime";
import {
  type RedirectEvent,
  type ServiceActionResult,
  WebBrowserPresentationStyle,
  WebBrowserResultType,
  type WebBrowserRedirectResult,
  type WebBrowserResult,
} from "../src/index";

test("initializes native state on package import", () => {
  // The package's own preload triggers exactly one initialize; other packages'
  // tests may legitimately initialize the shared compat harness again.
  expect(webBrowserEventHarness.initializeCalls).toBeGreaterThanOrEqual(1);
});

test("supports upstream-compatible event and result shapes at compile time", () => {
  const redirect: RedirectEvent = { url: "nitroexample://auth?code=example" };
  const service: ServiceActionResult = { servicePackage: "com.android.chrome" };

  expect(redirect.url).toContain("code=example");
  expect(service.servicePackage).toBe("com.android.chrome");
});

test("exports upstream-compatible runtime enums", () => {
  const resultType: string = WebBrowserResultType.CANCEL;
  const presentationStyle: string =
    WebBrowserPresentationStyle.OVER_FULL_SCREEN;

  expect(resultType).toBe("cancel");
  expect(presentationStyle).toBe("overFullScreen");
});

test("supports upstream-compatible result types at compile time", () => {
  const result: WebBrowserResult = { type: WebBrowserResultType.CANCEL };
  const redirect: WebBrowserRedirectResult = {
    type: "success",
    url: "nitroexample://auth?code=example",
  };

  expect(result.type).toBe(WebBrowserResultType.CANCEL);
  expect(redirect.url).toContain("code=example");
});
