import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFileSync } from "node:fs";

const files = [
  "C:\\Users\\DELL\\OneDrive\\Desktop\\Notes\\Tense Practise .pdf",
  "C:\\Users\\DELL\\OneDrive\\Desktop\\Desktop Files\\Muhib_CV.pdf",
  "C:\\Users\\DELL\\OneDrive\\Desktop\\Desktop Files\\Routine.pdf",
];

for (const f of files) {
  try {
    const buf = readFileSync(f);
    const b64 = buf.toString("base64");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
    const head = Buffer.from(buf.subarray(0, 16)).toString("hex");
    const tail = Buffer.from(buf.subarray(buf.length - 8)).toString("utf8").trim();
    console.log(`PASS  ${f}  (${buf.length} bytes) head=${head} tail=${tail} pages=${doc.numPages}`);
    await doc.destroy();
  } catch (e) {
    console.log(`FAIL  ${f}  -> ${e.message}`);
  }
}