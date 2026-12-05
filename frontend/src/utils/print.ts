/**
 * Prints the element with id="printable-invoice" using an offscreen hidden iframe
 * instead of window.open(), avoiding extra blank popup tabs/windows alongside the print dialog.
 */
export function printInvoiceElement(invoiceNumber: string): void {
  const el = document.getElementById('printable-invoice');
  if (!el) {
    window.print();
    return;
  }

  const styleSheets = Array.from(document.styleSheets)
    .map((ss) => {
      try {
        return Array.from(ss.cssRules)
          .map((rule) => rule.cssText)
          .join('\n');
      } catch {
        return '';
      }
    })
    .join('\n');

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>Invoice ${invoiceNumber}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 10mm 12mm;
      background: #ffffff;
      color: #111827;
      font-family: system-ui, -apple-system, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    @page { size: A4 portrait; margin: 10mm 12mm; }
    ${styleSheets}
  </style>
</head>
<body>${el.outerHTML}</body>
</html>`);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 500);
  };

  setTimeout(() => {
    try {
      win.focus();
      win.addEventListener('afterprint', cleanup, { once: true });
      win.print();
    } finally {
      setTimeout(cleanup, 2000);
    }
  }, 150);
}

