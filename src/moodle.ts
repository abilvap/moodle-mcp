export type Params = Record<string, string | number>;
export class Problem extends Error {}
export function message(e: unknown) {
  return e instanceof Problem
    ? e.message
    : "Moodle request or document processing failed. Check network, format and permissions.";
}
export interface Site {
  userid: number;
  functions: { name: string }[];
  downloadfiles?: number;
}
export class Moodle {
  private base: URL;
  constructor(
    url: string,
    private token: string,
    private request: typeof fetch = fetch,
  ) {
    this.base = new URL(url.endsWith("/") ? url : url + "/");
    if (
      !token ||
      this.base.protocol !== "https:" ||
      this.base.username ||
      this.base.password ||
      this.base.search ||
      this.base.hash
    )
      throw new Problem(
        "Set MOODLE_URL to the HTTPS site root and MOODLE_TOKEN to a private token.",
      );
  }
  async call<T>(name: string, params: Params = {}): Promise<T> {
    const form = new URLSearchParams({
      wstoken: this.token,
      wsfunction: name,
      moodlewsrestformat: "json",
    });
    for (const [key, value] of Object.entries(params))
      form.set(key, String(value));
    const response = await this.request(
      new URL("webservice/rest/server.php", this.base),
      {
        method: "POST",
        body: form,
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw new Problem(name + " HTTP " + response.status);
    const result = await response.json();
    if (result?.exception || result?.errorcode) {
      const code = String(result.errorcode);
      throw new Problem(
        name +
          " failed (" +
          (/^[a-z_]{1,60}$/i.test(code) && !code.includes(this.token)
            ? code
            : "access or API error") +
          ")",
      );
    }
    return result as T;
  }
  assignmentUrl(cmid: number) {
    return new URL("mod/assign/view.php?id=" + Number(cmid), this.base).href;
  }
  site() {
    return this.call<Site>("core_webservice_get_site_info");
  }
  async download(raw: string) {
    const url = new URL(raw.replaceAll("&amp;", "&"));
    const endpoint = this.base.pathname + "webservice/pluginfile.php";
    const validPath =
      url.pathname.startsWith(endpoint + "/") ||
      (url.pathname === endpoint &&
        url.searchParams.get("file")?.startsWith("/"));
    if (
      url.origin !== this.base.origin ||
      url.username ||
      url.password ||
      !validPath ||
      /%2f|%5c/i.test(url.pathname)
    )
      throw new Problem("Unsupported Moodle file location.");
    url.searchParams.set("token", this.token);
    const res = await this.request(url, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (
      !res.ok ||
      !res.body ||
      /application\/json/i.test(res.headers.get("content-type") || "")
    )
      throw new Problem("File unavailable. Check Moodle download permissions.");
    const parts: Uint8Array[] = [];
    let size = 0;
    const reader = res.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16 * 1024 * 1024) {
        await reader.cancel();
        throw new Problem("File exceeds 16 MiB.");
      }
      parts.push(value);
    }
    return new Uint8Array(Buffer.concat(parts));
  }
}
