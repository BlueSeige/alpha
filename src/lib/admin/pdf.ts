/**
 * A dependency-free PDF writer: one or more Letter pages, a bold title and wrapped body text in Helvetica. Enough for the
 * admin console's billing and document actions, where a clean, real, downloadable file matters more than typography.
 */

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 54;
const TITLE_SIZE = 18;
const TITLE_LINE = 26;
const BODY_SIZE = 11;
const BODY_LINE = 16;
const LINES_PER_PAGE = 44;

/** PDF text is Latin-1 here: accents are folded to plain ASCII (newlines kept, so paragraphs survive) so the file never depends on an embedded font. */
export function toAscii(text: string): string {
  return text.normalize("NFKD").replace(/[^\x20-\x7e\n]/g, "");
}

export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length > width && line) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

const esc = (text: string): string => text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export function buildPdf(title: string, body: string): Uint8Array {
  const titleLines = wrapText(toAscii(title) || "Document", 42).slice(0, 3);
  const bodyLines = wrapText(toAscii(body), 92);
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, Math.ceil(bodyLines.length / LINES_PER_PAGE)); i += 1) {
    const chunk = i === 0 ? [...titleLines, "", ...bodyLines.slice(0, LINES_PER_PAGE)] : bodyLines.slice(i * LINES_PER_PAGE, (i + 1) * LINES_PER_PAGE);
    const parts: string[] = [];
    let y = PAGE_HEIGHT - 70;
    for (const line of chunk) {
      const heading = i === 0 && line !== "" && titleLines.includes(line);
      parts.push(`BT /${heading ? "F2" : "F1"} ${heading ? TITLE_SIZE : BODY_SIZE} Tf ${MARGIN} ${y} Td (${esc(line)}) Tj ET`);
      y -= heading ? TITLE_LINE : BODY_LINE;
    }
    pages.push(parts);
  }

  // Object layout: 1 catalog, 2 page tree, then per page a page object and its content stream, then the two fonts.
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objects.push(`<< /Type /Catalog /Pages 2 0 R >>`);
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  for (const parts of pages) {
    const contentIndex = objects.length + 2;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
        `/Resources << /Font << /F1 ${3 + pages.length * 2} 0 R /F2 ${4 + pages.length * 2} 0 R >> >> ` +
        `/Contents ${contentIndex} 0 R >>`,
    );
    const content = parts.join("\n");
    objects.push(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
  }
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>`);

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const startxref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}