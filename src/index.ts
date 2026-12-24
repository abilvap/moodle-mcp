import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Moodle, Problem, message } from "./moodle.js";
import { server, access } from "./tools.js";
import { httpApp, remoteKeys } from "./http.js";

function env(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Problem("Missing " + key);
  return value;
}
try {
  const m = new Moodle(env("MOODLE_URL"), env("MOODLE_TOKEN"));
  if (process.argv.includes("--check")) {
    console.log(await access(m));
  } else if (process.argv.includes("--http")) {
    httpApp(
      m,
      env("MCP_RESOURCE"),
      env("OAUTH_ISSUER"),
      env("OAUTH_SUBJECT"),
      remoteKeys(env("OAUTH_JWKS_URL")),
    ).listen(8787, "127.0.0.1");
  } else await server(m).connect(new StdioServerTransport());
} catch (e) {
  console.error(message(e));
  process.exitCode = 1;
}
