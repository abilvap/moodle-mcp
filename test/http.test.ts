import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { generateKeyPair, SignJWT } from "jose";
import { httpApp } from "../src/http.js";
import { Moodle } from "../src/moodle.js";
test("HTTP discovery, bearer challenge, subject and scope isolation, MCP initialize", async (t) => {
  const resource = "https://localhost/mcp",
    issuer = "https://auth.example/";
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const app = httpApp(
    new Moodle("https://moodle.example", "test"),
    resource,
    issuer,
    "owner",
    async () => publicKey,
  );
  const listener = app.listen(0, "127.0.0.1");
  t.after(() => {
    listener.close();
  });
  await once(listener, "listening");
  const address = listener.address();
  assert(address && typeof address !== "string");
  const base = "http://localhost:" + address.port;
  const metadata = await fetch(
    base + "/.well-known/oauth-protected-resource/mcp",
  );
  assert.equal((await metadata.json()).resource, resource);
  const jwt = (sub: string, scope: string) =>
    new SignJWT({ scope })
      .setProtectedHeader({ alg: "ES256" })
      .setAudience(resource)
      .setSubject(sub)
      .setIssuer(issuer)
      .setExpirationTime("1m")
      .sign(privateKey);
  const post = (token = "") =>
    fetch(base + "/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        },
      }),
    });
  const challenge = await post();
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get("www-authenticate")!, /resource_metadata/);
  assert.equal((await post(await jwt("other", "moodle.read"))).status, 401);
  assert.equal((await post(await jwt("owner", "other"))).status, 403);
  const ok = await post(await jwt("owner", "moodle.read"));
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /personal-moodle/);
});
