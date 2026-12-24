// Reads approved Made by Thinkr guides that Thinky hasn't read yet (Dec 30, 2026). No AI and no cost: the words come straight from the PDF.
const { rpc } = require("./plus-stripe"), { readPdf } = require("./guide-text");
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co", encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

async function readGuides({ service, f = fetch, ms = 8000, batch = 4, now = Date.now } = {}) {
  const start = now(); let read = 0, failed = 0, left = 0;
  for (;;) {
    const todo = await rpc("thinky_guides_todo", { p_limit: batch }, { service, f }); left = todo.left;
    if (!todo.items.length) break;
    for (const it of todo.items) {
      let pieces = [], error = null;
      try {
        if (!/\.pdf$/i.test(it.path)) throw new Error("Only PDFs can be read.");
        const r = await f(`${SUPABASE_URL}/storage/v1/object/study-bank/${encPath(it.path)}`, { headers: { apikey: service, Authorization: `Bearer ${service}` } });
        if (!r.ok) throw new Error("The file didn't download.");
        pieces = await readPdf(Buffer.from(await r.arrayBuffer()));
        if (!pieces.length) throw new Error("No words found in the file.");
      } catch (e) { error = String(e && e.message).slice(0, 200); console.log("read-guides:", it.id, error); }
      await rpc("thinky_guide_save", { p_item: it.id, p_path: it.path, p_pieces: pieces, p_error: error }, { service, f });
      if (error) failed++; else read++; left--;
      if (now() - start > ms) return { read, failed, left };
    }
  }
  return { read, failed, left };
}
module.exports = { readGuides };
