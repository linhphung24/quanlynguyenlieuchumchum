'use strict';
/**
 * In ra máy in Windows — không cần thư viện native: gọi PowerShell biên dịch 1 đoạn C# nhỏ (Add-Type).
 *   - raw    : gửi thẳng byte lệnh (TSPL) vào hàng đợi in, KHÔNG qua driver vẽ trang → không lề, không đầu/chân trang,
 *              khổ tem đặt bằng lệnh SIZE. Cách chắc nhất cho máy in tem (Xprinter / iPOS / TSC...).
 *   - driver : vẽ ảnh tem qua driver Windows (System.Drawing.Printing) với khổ giấy = khổ tem, lề 0, không hộp thoại.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const CS = String.raw`
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Printing;
using System.IO;
using System.Runtime.InteropServices;

public static class CCPrint {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string name, out IntPtr h, IntPtr def);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr h, byte[] buf, int count, out int written);

  public static string List() {
    var sb = new System.Text.StringBuilder();
    string def = new PrinterSettings().PrinterName;
    foreach (string p in PrinterSettings.InstalledPrinters) sb.Append(p).Append('\t').Append(p == def ? "1" : "0").Append('\n');
    return sb.ToString();
  }

  public static void Raw(string printer, string file, string docName) {
    byte[] data = File.ReadAllBytes(file);
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Khong mo duoc may in (loi " + Marshal.GetLastWin32Error() + ")");
    try {
      var di = new DOCINFO { pDocName = docName, pDataType = "RAW" };
      if (StartDocPrinter(h, 1, di) == 0) throw new Exception("StartDocPrinter loi " + Marshal.GetLastWin32Error());
      StartPagePrinter(h);
      int written;
      bool ok = WritePrinter(h, data, data.Length, out written);
      EndPagePrinter(h);
      EndDocPrinter(h);
      if (!ok || written != data.Length) throw new Exception("WritePrinter loi " + Marshal.GetLastWin32Error());
    } finally { ClosePrinter(h); }
  }

  public static void Driver(string printer, double wMm, double hMm, string[] files, int[] copies, string docName) {
    var pages = new List<string>();
    for (int i = 0; i < files.Length; i++) for (int c = 0; c < Math.Max(1, copies[i]); c++) pages.Add(files[i]);
    var pd = new PrintDocument();
    pd.DocumentName = docName;
    pd.PrinterSettings.PrinterName = printer;
    if (!pd.PrinterSettings.IsValid) throw new Exception("Khong tim thay may in: " + printer);
    pd.PrintController = new StandardPrintController();
    var size = new PaperSize("ChumChum " + wMm + "x" + hMm, (int)Math.Round(wMm / 25.4 * 100), (int)Math.Round(hMm / 25.4 * 100));
    pd.DefaultPageSettings.PaperSize = size;
    pd.DefaultPageSettings.Landscape = false;
    pd.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
    pd.OriginAtMargins = false;
    int idx = 0;
    var cache = new Dictionary<string, Image>();
    pd.PrintPage += (s, e) => {
      string f = pages[idx];
      Image img;
      if (!cache.TryGetValue(f, out img)) { img = Image.FromFile(f); cache[f] = img; }
      var g = e.Graphics;
      g.PageUnit = GraphicsUnit.Millimeter;
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.NearestNeighbor;
      g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.Half;
      float hx = e.PageSettings.HardMarginX * 0.254f, hy = e.PageSettings.HardMarginY * 0.254f;
      g.DrawImage(img, new RectangleF(-hx, -hy, (float)wMm, (float)hMm));
      idx++;
      e.HasMorePages = idx < pages.Count;
    };
    try { pd.Print(); } finally { foreach (var i in cache.Values) i.Dispose(); }
  }
}
`;

let scriptFile = null;
function ensureScript() {
  if (scriptFile && fs.existsSync(scriptFile)) return scriptFile;
  const dir = path.join(os.tmpdir(), 'chumchum-in-tem');
  fs.mkdirSync(dir, { recursive: true });
  scriptFile = path.join(dir, 'ccprint-v1.ps1');
  const ps = [
    'param([string]$JobFile)',
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    "Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'",
    CS,
    "'@",
    '$job = Get-Content -Raw -Encoding UTF8 $JobFile | ConvertFrom-Json',
    'try {',
    "  switch ($job.op) {",
    "    'list' { [Console]::Out.Write([CCPrint]::List()) }",
    "    'raw' { [CCPrint]::Raw($job.printer, $job.file, $job.doc); [Console]::Out.Write('OK') }",
    "    'driver' { [CCPrint]::Driver($job.printer, [double]$job.widthMm, [double]$job.heightMm, [string[]]$job.files, [int[]]$job.copies, $job.doc); [Console]::Out.Write('OK') }",
    '  }',
    '} catch { $ex = $_.Exception; while ($ex.InnerException) { $ex = $ex.InnerException }; [Console]::Error.Write($ex.Message); exit 2 }',
  ].join('\r\n');
  // BOM để PowerShell 5.1 đọc đúng UTF-8
  fs.writeFileSync(scriptFile, '﻿' + ps, 'utf8');
  return scriptFile;
}

function runJob(job, timeoutMs = 60_000) {
  const script = ensureScript();
  const jobFile = path.join(path.dirname(script), `job-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(jobFile, JSON.stringify(job), 'utf8');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-JobFile', jobFile],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        fs.rm(jobFile, { force: true }, () => undefined);
        if (err) {
          const msg = String(stderr || '').trim() || err.message;
          return reject(new Error(msg.replace(/^Exception calling .*?:\s*/i, '')));
        }
        resolve(String(stdout || ''));
      },
    );
  });
}

async function listPrinters() {
  const out = await runJob({ op: 'list' }, 30_000);
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [name, def] = l.split('\t');
      return { name, isDefault: def === '1' };
    });
}

function tmpFile(ext) {
  const dir = path.join(os.tmpdir(), 'chumchum-in-tem');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
}

async function printRaw(printer, bytes, doc = 'Tem ChumChum') {
  const file = tmpFile('bin');
  fs.writeFileSync(file, bytes);
  try {
    await runJob({ op: 'raw', printer, file, doc });
  } finally {
    fs.rm(file, { force: true }, () => undefined);
  }
}

async function printDriver(printer, widthMm, heightMm, bmps, doc = 'Tem ChumChum') {
  const files = bmps.map((b) => {
    const f = tmpFile('bmp');
    fs.writeFileSync(f, b.data);
    return f;
  });
  try {
    await runJob({ op: 'driver', printer, widthMm, heightMm, files, copies: bmps.map((b) => b.copies), doc }, 120_000);
  } finally {
    for (const f of files) fs.rm(f, { force: true }, () => undefined);
  }
}

module.exports = { listPrinters, printRaw, printDriver };
