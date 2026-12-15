// Shared local test server for the example app's device harnesses
// (*.harness.ts(x)). Consumers: web-browser (/*browser, auth routes) and
// @rohanskalkat/nitro-webview (/browser, /ping). Keep routes and page titles stable —
// renaming a route silently breaks another package's on-device tests.

const hits = {
  browser: 0,
  auth: 0,
};

const authRequests: string[] = [];

let lastBrowserHeaders: Record<string, string> = {};

Bun.serve({
  port: 9876,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/ping") {
      return new Response("ok");
    }
    if (url.pathname === "/reset") {
      hits.browser = 0;
      hits.auth = 0;
      authRequests.length = 0;
      return Response.json(hits);
    }
    if (url.pathname === "/hits") {
      return Response.json({ ...hits, authRequests, lastBrowserHeaders });
    }
    if (url.pathname === "/browser") {
      hits.browser += 1;
      lastBrowserHeaders = Object.fromEntries(request.headers.entries());
      return new Response(
        "<html><head><title>browser harness target</title></head><body>browser harness target</body></html>",
        {
          headers: { "content-type": "text/html" },
        },
      );
    }
    if (url.pathname === "/auth") {
      hits.auth += 1;
      authRequests.push(url.search);
      const redirect = url.searchParams.get("redirect");
      if (redirect === null) {
        return new Response("missing redirect parameter", { status: 400 });
      }
      return new Response(null, {
        status: 302,
        headers: { location: redirect },
      });
    }
    return new Response("not found", { status: 404 });
  },
});

console.log("web browser harness server listening on 9876");
