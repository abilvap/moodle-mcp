import { parseFragment, type DefaultTreeAdapterMap } from "parse5";
import { Moodle, Problem } from "./moodle.js";

export function plain(html = "") {
  const stack: DefaultTreeAdapterMap["node"][] = [parseFragment(html)];
  const words: string[] = [];
  while (stack.length) {
    const n = stack.pop()!;
    if ("tagName" in n && ["style", "script", "noscript"].includes(n.tagName))
      continue;
    if ("value" in n) words.push(n.value);
    if ("childNodes" in n) stack.push(...[...n.childNodes].reverse());
  }
  return words.join(" ").replace(/\s+/g, " ").trim();
}

export async function readFile(
  m: Moodle,
  file: { filename: string; fileurl: string },
  page: number,
  offset: number,
) {
  const ext = file.filename.split(".").pop()?.toLowerCase();
  if (!ext || !["pdf", "html", "htm", "txt", "md", "csv"].includes(ext))
    throw new Problem("Supported formats: PDF with text, HTML, TXT, MD, CSV.");
  const bytes = await m.download(file.fileurl);
  let text = "",
    pages = 1;
  if (ext === "pdf") {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({
      data: bytes,
      verbosity: 0,
      useSystemFonts: false,
    });
    try {
      const doc = await task.promise;
      pages = doc.numPages;
      if (page > pages) throw new Problem("Page out of range.");
      const content = await (await doc.getPage(page)).getTextContent();
      text = content.items
        .map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : ""))
        .join(" ");
    } finally {
      await task.destroy();
    }
  } else {
    if (page !== 1) throw new Problem("Use offset for non-PDF files.");
    text = new TextDecoder().decode(bytes);
    if (ext.startsWith("htm")) text = plain(text);
    else if (/^\s*<(?:!doctype html|html)/i.test(text))
      throw new Problem("Unexpected HTML response.");
  }
  return {
    filename: file.filename,
    page,
    pages,
    text: text.slice(offset, offset + 12000),
    nextOffset: text.length > offset + 12000 ? offset + 12000 : null,
    hasText: !!text.trim(),
  };
}
