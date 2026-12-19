import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { marked } from "marked";

const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const ROOT = process.cwd();
const MANUAL_MD = resolve(ROOT, "docs/manual/manual.md");
const RENDER_HTML = resolve(ROOT, "docs/manual/_render.html");
const OUTPUT_PDF = resolve(ROOT, "docs/manual/Manual-de-Uso.pdf");

async function buildManualPdf(): Promise<void> {
  if (!existsSync(EDGE_PATH)) {
    throw new Error(`Microsoft Edge nao encontrado em: ${EDGE_PATH}`);
  }

  mkdirSync(dirname(OUTPUT_PDF), { recursive: true });

  const markdown = readFileSync(MANUAL_MD, "utf8");
  const bodyHtml = await marked.parse(markdown);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Manual de Uso — Sentinel-API Gateway</title>
  <style>
    @page { size: A4; margin: 22mm 18mm 22mm 18mm; }
    body {
      font-family: "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      font-size: 10.5pt;
      line-height: 1.55;
    }
    h1 {
      color: #0f172a;
      font-size: 22pt;
      border-bottom: 3px solid #0284c7;
      padding-bottom: 8px;
      margin-bottom: 14px;
    }
    h2 {
      color: #0369a1;
      font-size: 14.5pt;
      margin-top: 22px;
      margin-bottom: 8px;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 4px;
      page-break-after: avoid;
    }
    h3 {
      color: #1e293b;
      font-size: 11.5pt;
      margin-top: 14px;
      margin-bottom: 6px;
      page-break-after: avoid;
    }
    p { margin: 0 0 10px 0; text-align: justify; }
    ul, ol { margin: 0 0 12px 20px; }
    li { margin-bottom: 5px; }
    code {
      font-family: Consolas, "Courier New", monospace;
      background: #f1f5f9;
      padding: 1px 4px;
      border-radius: 3px;
      font-size: 9.2pt;
    }
    pre {
      background: #0f172a;
      color: #e2e8f0;
      padding: 12px 14px;
      border-radius: 6px;
      overflow-x: auto;
      font-size: 8.8pt;
      line-height: 1.45;
      page-break-inside: avoid;
    }
    pre code {
      background: transparent;
      color: inherit;
      padding: 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0 16px 0;
      font-size: 9.2pt;
      page-break-inside: avoid;
    }
    th {
      background: #0f172a;
      color: #f8fafc;
      text-align: left;
      padding: 7px 9px;
      border: 1px solid #334155;
    }
    td {
      padding: 6px 9px;
      border: 1px solid #cbd5e1;
      vertical-align: top;
    }
    tr:nth-child(even) td { background: #f8fafc; }
    hr { border: none; border-top: 1px solid #cbd5e1; margin: 16px 0; }
  </style>
</head>
<body>
  ${bodyHtml}
</body>
</html>`;

  writeFileSync(RENDER_HTML, html, "utf8");

  const fileUrl = `file:///${RENDER_HTML.replace(/\\/g, "/")}`;
  execFileSync(
    EDGE_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-pdf-header-footer",
      `--print-to-pdf=${OUTPUT_PDF}`,
      fileUrl,
    ],
    { stdio: "pipe" },
  );

  if (existsSync(RENDER_HTML)) {
    unlinkSync(RENDER_HTML);
  }

  const pdfBytes = readFileSync(OUTPUT_PDF);
  const header = pdfBytes.subarray(0, 5).toString("ascii");
  if (header !== "%PDF-") {
    throw new Error(`PDF invalido gerado em ${OUTPUT_PDF}`);
  }

  const pdfText = pdfBytes.toString("latin1");
  const pageMatches = pdfText.match(/\/Type\s*\/Page\b/g) ?? [];
  console.log(
    `[docs:manual] Gerado ${OUTPUT_PDF} (${pdfBytes.length} bytes, ~${pageMatches.length} paginas)`,
  );

  if (pageMatches.length < 4) {
    throw new Error(
      `Manual PDF possui apenas ${pageMatches.length} paginas; minimo exigido e 4.`,
    );
  }
}

buildManualPdf().catch((err) => {
  console.error("Erro ao gerar Manual PDF:", err);
  process.exit(1);
});
