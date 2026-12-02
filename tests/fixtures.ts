// Tiny searchable PDF with only fictional ICP content, for upload tests.
export function pdf(lines: string[]) {
  const source =
    "BT /F1 12 Tf 48 740 Td 16 TL " +
    lines
      .map((s) => "(" + s.replace(/[()\\]/g, "\\$&") + ") Tj T*")
      .join("\n") +
    " ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " +
      Buffer.byteLength(source) +
      " >>\nstream\n" +
      source +
      "\nendstream",
  ];
  let file = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i, obj] of objs.entries()) {
    offsets.push(Buffer.byteLength(file));
    file += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  }
  const index = Buffer.byteLength(file);
  file +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
    index +
    "\n%%EOF";
  return Buffer.from(file);
}
