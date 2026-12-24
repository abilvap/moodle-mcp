import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { server } from "./tools.js";
import type { Moodle } from "./moodle.js";

export function httpApp(
  m: Moodle,
  resource: string,
  issuer: string,
  subject: string,
  keys: JWTVerifyGetKey,
) {
  const url = new URL(resource);
  if (
    url.protocol !== "https:" ||
    resource !== url.origin + "/mcp" ||
    new URL(issuer).protocol !== "https:" ||
    !subject
  )
    throw new Error("Invalid OAuth configuration");
  const app = createMcpExpressApp({ allowedHosts: [url.hostname] });
  const metadata = "/.well-known/oauth-protected-resource/mcp";
  app.get([metadata, "/.well-known/oauth-protected-resource"], (_, res) => {
    res.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: ["moodle.read"],
    });
  });
  app.all("/mcp", async (req, res) => {
    if (req.headers.origin) {
      res.sendStatus(403);
      return;
    }
    try {
      const auth = req.headers.authorization ?? "";
      if (!auth.startsWith("Bearer ")) throw new Error();
      const { payload } = await jwtVerify(auth.slice(7), keys, {
        issuer,
        audience: resource,
        subject,
        requiredClaims: ["exp"],
        algorithms: ["RS256", "ES256"],
      });
      if (
        typeof payload.scope !== "string" ||
        !payload.scope.split(" ").includes("moodle.read")
      ) {
        res.sendStatus(403);
        return;
      }
    } catch {
      res
        .set(
          "WWW-Authenticate",
          'Bearer resource_metadata="' +
            url.origin +
            metadata +
            '", scope="moodle.read"',
        )
        .sendStatus(401);
      return;
    }
    if (req.method !== "POST") {
      res.set("Allow", "POST").sendStatus(405);
      return;
    }
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    const instance = server(m);
    res.on("close", () => {
      void instance.close();
    });
    try {
      await instance.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.sendStatus(500);
      else res.end();
    }
  });
  return app;
}
export function remoteKeys(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("HTTPS JWKS required");
  return createRemoteJWKSet(url);
}
