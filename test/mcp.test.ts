import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { server } from "../src/tools.js";
import { Moodle } from "../src/moodle.js";
import { overview } from "../src/data.js";
import { readFile } from "../src/files.js";

const now = 1780000000;
const root = "https://example.test/moodle/";
const fileurl =
  root + "webservice/pluginfile.php/30/mod_resource/content/1/lecture.txt";
const secret = "DUMMY_PRIVATE_TOKEN";
function mock(deny = false) {
  return new Moodle(root, secret, async (url, init) => {
    assert.equal(init?.redirect, "error");
    if (String(url).includes("pluginfile.php")) {
      assert.equal(new URL(String(url)).searchParams.get("token"), secret);
      return new Response("NLP lecture " + "x".repeat(12000));
    }
    assert.equal(String(url), root + "webservice/rest/server.php");
    const form = init?.body as URLSearchParams;
    assert.equal(form.get("wstoken"), secret);
    switch (form.get("wsfunction")) {
      case "core_webservice_get_site_info":
        return Response.json({
          userid: 7,
          functions: [{ name: "core_course_get_contents" }],
          downloadfiles: 1,
        });
      case "core_enrol_get_users_courses":
        assert.equal(form.get("userid"), "7");
        return Response.json([
          { id: 12, fullname: "Natural Language Processing", shortname: "NLP" },
        ]);
      case "core_course_get_contents":
        return Response.json([
          {
            name: "Week 2",
            modules: [
              {
                id: 2,
                name: "Lecture",
                modname: "resource",
                description: "<b>Study</b><script>hidden</script>",
                contents: [
                  {
                    type: "file",
                    filename: "lecture.txt",
                    fileurl,
                    timemodified: now - 86400,
                  },
                ],
              },
            ],
          },
        ]);
      case "mod_assign_get_assignments":
        return Response.json({
          courses: [
            {
              id: 12,
              fullname: "NLP",
              assignments: [
                {
                  id: 31,
                  cmid: 55,
                  name: "Lab",
                  duedate: now + 86400,
                  timemodified: now,
                },
                {
                  id: 32,
                  cmid: 56,
                  name: "Essay",
                  duedate: 0,
                  timemodified: now - 86401,
                },
              ],
            },
          ],
        });
      case "core_calendar_get_calendar_upcoming_view":
        return Response.json(
          deny
            ? {
                exception: "error",
                errorcode: "accessexception",
                message: secret,
              }
            : {
                events: [
                  {
                    id: 8,
                    name: "Test",
                    timestart: now + 86401,
                    timeduration: 3600,
                  },
                ],
              },
        );
      default:
        throw Error("unexpected method");
    }
  });
}
test("UTC boundaries, absent deadlines and partial access", async () => {
  const data = await overview(mock(), 1, 1, now);
  assert.deepEqual(data.warnings, []);
  assert.equal(data.deadlines.length, 1);
  assert.equal(data.changedAssignments.length, 1);
  assert.equal(data.changedFiles.length, 1);
  assert.equal(data.upcomingEvents.length, 0);
  const partial = await overview(mock(true), 1, 1, now);
  assert.match(partial.warnings[0], /accessexception/);
  assert.equal(partial.deadlines.length, 1);
  assert(!JSON.stringify(partial).includes(secret));
});
test("real MCP discovery, search, paged file access and Google Calendar drafts", async (t) => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await server(mock()).connect(b);
  await client.connect(a);
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 8);
  assert(tools.every((tool) => tool.annotations?.readOnlyHint));
  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    assert(!result.isError, JSON.stringify(result));
    const text = (result.content as { text: string }[])[0].text;
    assert(!text.includes(secret) && !text.includes("pluginfile.php"));
    return JSON.parse(text);
  }
  assert.equal(
    (await call("check_access")).functions.core_course_get_contents,
    true,
  );
  const courseId = (await call("find_courses", { query: "nlp" }))[0].id;
  assert.equal(courseId, 12);
  const { items } = await call("get_materials", {
    courseId,
    query: "lecture.txt",
  });
  assert.equal(items[0].description, "Study");
  const fileId = items[0].files[0].fileId;
  const page = await call("read_file", { fileId, courseId });
  assert.match(page.text, /^NLP lecture/);
  assert.equal(
    (await call("read_file", { fileId, courseId, offset: page.nextOffset }))
      .nextOffset,
    null,
  );
  const draft = await call("prepare_calendar_events", {
    assignmentIds: [31, 31, 32],
  });
  assert.equal(draft.created, false);
  assert.equal(draft.drafts.length, 2);
  assert.equal(draft.drafts[0].description, root + "mod/assign/view.php?id=55");
  assert.equal(Date.parse(draft.drafts[0].start), (now + 86400 - 1800) * 1000);
  assert(draft.drafts[1].skipped);
});
test("reject foreign URLs and non-file paths before sending a token", async () => {
  let calls = 0;
  const m = new Moodle(root, secret, async () => {
    calls++;
    return new Response();
  });
  for (const url of [
    root + "login",
    fileurl.replace("example.test", "evil.test"),
    root + "webservice/pluginfile.php/../../../admin",
  ])
    await assert.rejects(m.download(url));
  assert.equal(calls, 0);
});
test("read actual PDF page text", async () => {
  const stream = "BT /F1 14 Tf 50 50 Td (NLP notes) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((obj, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  });
  pdf +=
    xref +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
    pdf.length +
    "\n%%EOF";
  const m = new Moodle(root, secret, async () => new Response(pdf));
  const result = await readFile(m, { filename: "notes.pdf", fileurl }, 1, 0);
  assert.match(result.text, /NLP notes/);
});
test("query-style file links, HTML extraction and size limit", async () => {
  const m = new Moodle(root, secret, async (url) => {
    assert.equal(new URL(String(url)).searchParams.get("file"), "/notes.html");
    return new Response("<script>hide</script><h1>Lecture 1</h1>");
  });
  const doc = await readFile(
    m,
    {
      filename: "notes.html",
      fileurl:
        root +
        "webservice/pluginfile.php?file=%2Fnotes.html&amp;forcedownload=1",
    },
    1,
    0,
  );
  assert.equal(doc.text, "Lecture 1");
  await assert.rejects(
    new Moodle(
      root,
      secret,
      async () => new Response(new Uint8Array(16 * 1024 * 1024 + 1)),
    ).download(fileurl),
    /16 MiB/,
  );
});
