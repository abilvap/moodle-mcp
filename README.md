# Personal Moodle MCP

Single-user, read-only MCP for Moodle Web Services. The example uses TUM. No university password, browser automation, Google credentials or Moodle plugin required. The Moodle administrator controls service access.

## Local setup

Use Node.js 22.13+ (tested on 26) and npm. From this repository run

```sh
npm ci
npm run build
npm run setup
```

On macOS or Linux the setup script prompts privately for your [TUM Web Services token](https://www.moodle.tum.de/user/managetoken.php), creates a local plaintext `.env` with owner-only permissions and checks the service. It never replaces an existing file. For another university copy `.env.example` to `.env` with permissions 600 and use the Moodle root URL, excluding `/my/`. Keep tokens out of chats, Git, screenshots and logs. File downloads use Moodle's token query parameter over HTTPS. Do not log request URLs.

Run `npm run check:access` after changing the token. This calls `core_webservice_get_site_info` and prints only capability flags. A listed function may still require additional permissions. If access fails, check the token's service, expiration and REST permissions with the university. A disabled mobile service does not tell you whether another REST service works.

| Tool | Purpose | Moodle function |
| --- | --- | --- |
| check_access | Check advertised access | core_webservice_get_site_info |
| find_courses | Search enrollment by course name, short name or initials | core_enrol_get_users_courses |
| get_materials | Search sections, activities and filenames, 30 activities per page | core_course_get_contents |
| read_file | Recheck file ID and fetch the selected material | core_course_get_contents and webservice/pluginfile.php |
| get_assignments | Read instructions and standard deadlines | mod_assign_get_assignments |
| get_events | Read the site's upcoming calendar view | core_calendar_get_calendar_upcoming_view |
| get_updates | Combine changes over 7 days and upcoming dates over 14 days by default | Combines the read methods above |
| prepare_calendar_events | Prepare Google Calendar drafts for selected assignment IDs | mod_assign_get_assignments |

## Connect to ChatGPT

For local stdio clients use an absolute Node executable and arguments as below. Replace both example paths. Use Node directly to keep npm banners out of the protocol.

```sh
node --env-file=/absolute/path/moodle-mcp/.env /absolute/path/moodle-mcp/dist/src/index.js
```

For ChatGPT, check that your workspace permits [custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Local stdio alone is insufficient. Choose one connection method.

1. **Private [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)** if available. Create a tunnel linked to your ChatGPT workspace, configure the tunnel key according to the guide and supply the command above as the tunnel client's `--mcp-command`. Keep the Mac and client running. Add the custom MCP server using Tunnel in ChatGPT Plugins. Only use this option if access to both the tunnel and app is exclusively yours. Everyone able to invoke this server uses the same Moodle account.
2. **Remote HTTPS** with your own OAuth provider. Set the four HTTP variables in `.env.example` in your private environment. Run `npm start -- --http`. Forward HTTPS requests to 127.0.0.1:8787 preserving the public Host, including both `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp`. Register the public `MCP_RESOURCE` ending in `/mcp` in ChatGPT. The provider must support [ChatGPT OAuth](https://developers.openai.com/plugins/build/auth), client registration or preconfigured credentials, and issue RS256 or ES256 access JWTs with the configured issuer, your exact subject, the resource URL as audience, expiry and scope `moodle.read`. The app validates tokens and serves resource metadata. It does not host an authorization server. Requests with browser Origin headers are rejected.

Test with “Run check_access, then find my NLP course”. Only share material with ChatGPT that you are allowed to process there.

## Study workflows

- “Что нового в Moodle за неделю? Отдельно покажи сроки на следующие 14 дней и перечисли недоступные курсы.” Changes use modification timestamps, not unread flags. Forums are not scanned. Calendar coverage depends on the Moodle upcoming view. Calendar entries can repeat assignment deadlines.
- “Найди NLP, открой лекцию о токенизации и объясни примеры со страниц 2–4.” Search uses metadata. Request page 1 first, then subsequent pages and offsets as needed. Supports text PDFs, TXT, Markdown, HTML and CSV up to 16 MiB. No OCR, external drives or automatic reading of attachments outside course contents.
- “Подготовь события для этих заданий. Проверь дубли по ссылке в Google Calendar и добавь только отсутствующие.” The separate Google Calendar app needs write access in the same conversation. Drafts default to 30 minutes ending at the reported deadline, with a Moodle link. UTC instants are labelled for Europe/Berlin. Repeated IDs in a request collapse, missing dates are skipped. Verify extensions and submission status separately. The MCP itself never creates events or checks Google for duplicates.

## Development

```sh
npm run typecheck
npm test
npm run build
npm audit
```

Tests use synthetic data, an in-memory MCP client, a generated PDF and a loopback HTTP server. No university credentials or calendar writes are involved.
