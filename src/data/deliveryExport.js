// Build the executive deck (.pptx) and the response blueprint (.docx) in the
// browser from the Deliverables window's view, so the team's edits are in the
// files. The libraries are loaded only when a download is asked for.

const hex = (c, fallback = '1F57D1') => String(c ?? fallback).replace('#', '').slice(0, 6) || fallback;
const W = 13.333;
const H = 7.5;

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Draw a slide's visual inside the box (x, y, w, h), natively where the data allows. */
function drawVisual(pptx, slide, s, box) {
  const { x, y, w, h } = box;
  const v = s.visualData;
  const d = v?.data;
  const accent = hex(s.accent, '2F6FED');
  const panel = { fill: { color: 'FFFFFF', transparency: 88 }, line: { color: 'FFFFFF', transparency: 60, width: 0.75 } };
  const label = { color: 'FFFFFF', fontFace: 'Calibri', fontSize: 11, valign: 'middle', align: 'center', fit: 'shrink' };

  if (d?.table) {
    const t = d.table;
    const rows = [
      t.headers.map((c) => ({ text: c, options: { bold: true, color: 'FFFFFF', fill: { color: accent } } })),
      ...t.rows.slice(0, 9).map((r) => r.map((c) => ({ text: c, options: { color: '1E293B', fill: { color: 'FFFFFF' } } }))),
    ];
    slide.addTable(rows, { x, y, w, fontSize: 10, fontFace: 'Calibri', border: { type: 'solid', color: 'CBD5E1', pt: 0.5 }, autoPage: false });
    return;
  }
  if (d?.categories?.length && d.series?.length) {
    slide.addChart(
      pptx.ChartType.bar,
      d.series.map((se) => ({ name: se.name || d.unit || 'Value', labels: d.categories, values: se.values })),
      {
        x, y, w, h,
        barDir: 'col',
        chartColors: [accent, 'FFFFFF', '94A3B8'],
        catAxisLabelColor: 'FFFFFF', valAxisLabelColor: 'FFFFFF',
        valAxisTitle: d.unit || undefined, showValAxisTitle: !!d.unit, valAxisTitleColor: 'FFFFFF',
        showValue: true, dataLabelColor: 'FFFFFF', dataLabelFontSize: 11, dataLabelFormatCode: '#,##0.##', valAxisLabelFormatCode: '#,##0.##',
        showLegend: d.series.length > 1, legendColor: 'FFFFFF',
        valGridLine: { color: 'FFFFFF', style: 'dash', size: 0.5 },
      }
    );
    return;
  }
  if (d?.steps?.length) {
    const n = Math.min(d.steps.length, 7);
    const gap = 0.1;
    const bw = (w - gap * (n - 1)) / n;
    d.steps.slice(0, n).forEach((st, i) => {
      const bx = x + i * (bw + gap);
      slide.addShape(pptx.ShapeType.chevron, { x: bx, y, w: bw, h: 0.7, fill: { color: accent } });
      slide.addText(st.when || String(i + 1), { x: bx, y, w: bw, h: 0.7, ...label, bold: true, fontSize: 10 });
      slide.addText([{ text: st.label, options: { bold: true, breakLine: true } }, { text: st.text }], {
        x: bx, y: y + 0.8, w: bw, h: Math.min(h - 0.8, 2.2), ...label, valign: 'top', fontSize: 10, ...panel,
      });
    });
    return;
  }
  if (d?.nodes?.length) {
    const root = d.nodes.find((n) => !n.parent) ?? d.nodes[0];
    const kids = d.nodes.filter((n) => n !== root);
    const rw = Math.min(3.2, w);
    slide.addText([{ text: root.label, options: { bold: true, breakLine: true } }, { text: root.detail }], {
      x: x + (w - rw) / 2, y, w: rw, h: 0.8, ...label, fill: { color: accent },
    });
    const per = Math.min(kids.length, 5);
    const rowsN = Math.ceil(kids.length / per) || 1;
    const kw = (w - 0.1 * (per - 1)) / per;
    const kh = Math.min(0.9, (h - 1.2) / rowsN - 0.1);
    kids.forEach((k, i) => {
      const r = Math.floor(i / per);
      const c = i % per;
      slide.addText([{ text: k.label, options: { bold: true, breakLine: true } }, { text: k.detail }], {
        x: x + c * (kw + 0.1), y: y + 1.2 + r * (kh + 0.1), w: kw, h: kh, ...label, fontSize: 9, ...panel,
      });
    });
    return;
  }
  if (d?.items?.length) {
    const n = Math.min(d.items.length, 6);
    const cols = n <= 4 ? 2 : 3;
    const rowsN = Math.ceil(n / cols);
    const gw = (w - 0.15 * (cols - 1)) / cols;
    const gh = Math.min(1.6, (h - 0.15 * (rowsN - 1)) / rowsN);
    d.items.slice(0, n).forEach((it, i) => {
      slide.addText(
        [
          { text: `${it.icon ? `${it.icon} ` : ''}${it.label}`, options: { bold: true, fontSize: 13, breakLine: true } },
          { text: it.text, options: { fontSize: 10 } },
        ],
        { x: x + (i % cols) * (gw + 0.15), y: y + Math.floor(i / cols) * (gh + 0.15), w: gw, h: gh, ...label, ...panel }
      );
    });
    return;
  }
  if (d?.quote) {
    slide.addText(
      [
        { text: `“${d.quote}”`, options: { italic: true, fontSize: 20, breakLine: true } },
        { text: d.attribution ? `— ${d.attribution}` : '', options: { fontSize: 11 } },
      ],
      { x, y, w, h, ...label, align: 'left' }
    );
    return;
  }
  if (d?.value) {
    slide.addText([{ text: d.value, options: { fontSize: 54, bold: true, breakLine: true } }, { text: d.label, options: { fontSize: 14 } }], {
      x, y, w, h, ...label,
    });
    return;
  }
  // No structured data: a labelled placeholder the designer can replace.
  if (s.visual) {
    slide.addText([{ text: v?.type || 'Visual', options: { bold: true, fontSize: 12, breakLine: true } }, { text: s.visual, options: { fontSize: 10 } }], {
      x, y, w, h, ...label, fill: { color: 'FFFFFF', transparency: 90 }, line: { color: 'FFFFFF', dashType: 'dash', width: 1 },
    });
  }
}

/**
 * The executive deck as a .pptx, slide for slide as shown on the page, with
 * speaker notes.
 */
export async function downloadDeckPptx({ fileName, dealName, view }) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = view.deckTitle || dealName;
  pptx.company = 'GEP';

  const firstHex = view.slides[0]?.hex ?? ['#0F1F45', '#1F57D1'];
  const cover = pptx.addSlide();
  cover.background = { color: hex(firstHex[0], '0F1F45') };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: H - 0.35, w: W, h: 0.35, fill: { color: hex(firstHex[1]) } });
  cover.addText('GEP', { x: 0.6, y: 0.4, w: 2, h: 0.4, color: 'FFFFFF', bold: true, fontSize: 14, charSpacing: 4 });
  cover.addText(view.deckTitle || dealName, { x: 0.6, y: 2.2, w: W - 1.2, h: 1.8, color: 'FFFFFF', bold: true, fontSize: 36, fontFace: 'Calibri', fit: 'shrink' });
  cover.addText(view.deckSubtitle || dealName, { x: 0.6, y: 4.1, w: W - 1.2, h: 0.6, color: 'DBEAFE', fontSize: 18, fontFace: 'Calibri' });
  if (view.tagline) cover.addText(view.tagline, { x: 0.6, y: 4.8, w: W - 1.2, h: 0.6, color: 'FFFFFF', italic: true, fontSize: 14, fontFace: 'Calibri' });

  view.slides.forEach((s, i) => {
    const slide = pptx.addSlide();
    const [c1, c2] = (s.hex ?? firstHex).map((c) => hex(c));
    slide.background = { color: c1 };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: H, fill: { color: c2 } });
    slide.addText('GEP', { x: 0.5, y: 0.25, w: 1.5, h: 0.3, color: 'FFFFFF', bold: true, fontSize: 10, charSpacing: 4, transparency: 30 });
    if (s.section) slide.addText(s.section.toUpperCase(), { x: 2, y: 0.25, w: W - 2.5, h: 0.3, color: 'FFFFFF', fontSize: 9, align: 'right', transparency: 30 });

    const layout = String(s.layout ?? '').toLowerCase();
    const hasVisual = !!(s.visualData?.data || s.visual);
    const bigNumber = /big number/.test(layout) && s.callout?.value;
    const fullVisual = /full|visual only|chart only/.test(layout) && hasVisual;
    const textW = hasVisual && !fullVisual ? 6.1 : W - 1.1;

    slide.addText(s.title, { x: 0.5, y: 0.65, w: W - 1, h: 1.1, color: 'FFFFFF', bold: true, fontSize: 26, fontFace: 'Calibri', valign: 'top', fit: 'shrink' });
    if (s.subtitle) slide.addText(s.subtitle, { x: 0.5, y: 1.8, w: textW, h: 0.9, color: 'DBEAFE', fontSize: 14, fontFace: 'Calibri', valign: 'top', fit: 'shrink' });

    let bodyY = 2.8;
    if (s.callout?.value) {
      slide.addText([{ text: s.callout.value, options: { fontSize: bigNumber ? 48 : 30, bold: true, breakLine: true } }, { text: s.callout.label, options: { fontSize: 11 } }], {
        x: 0.5, y: bodyY, w: Math.min(textW, 4.5), h: bigNumber ? 1.6 : 1.1, color: 'FFFFFF', fontFace: 'Calibri', valign: 'middle',
        fill: { color: hex(s.accent), transparency: 20 },
      });
      bodyY += bigNumber ? 1.8 : 1.3;
    }
    if (s.bullets?.length && !fullVisual) {
      slide.addText(
        s.bullets.slice(0, 6).map((b) => ({ text: b, options: { bullet: true, breakLine: true } })),
        { x: 0.5, y: bodyY, w: textW, h: H - bodyY - 0.8, color: 'FFFFFF', fontSize: 13, fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 6, fit: 'shrink' }
      );
    }
    if (hasVisual) {
      const box = fullVisual ? { x: 0.5, y: bodyY, w: W - 1, h: H - bodyY - 0.8 } : { x: 6.9, y: 1.9, w: W - 7.4, h: H - 2.7 };
      drawVisual(pptx, slide, s, box);
    }

    const foot = s.sources?.length ? `Sources: ${s.sources.join('; ')}` : '';
    if (foot) slide.addText(foot, { x: 0.5, y: H - 0.55, w: W - 2, h: 0.35, color: 'FFFFFF', fontSize: 8, transparency: 30, fit: 'shrink' });
    slide.addText(`${i + 1}`, { x: W - 1, y: H - 0.55, w: 0.5, h: 0.35, color: 'FFFFFF', fontSize: 9, align: 'right', transparency: 30 });
    if (s.notes) slide.addNotes(s.notes);
  });

  const blob = await pptx.write({ outputType: 'blob' });
  saveBlob(blob, fileName);
}

/**
 * The response blueprint as a .docx: cover letter, the section-by-section
 * blueprint with writer guidance, the response plan, open items and the deck
 * outline with speaker notes.
 */
export async function downloadBlueprintDocx({ fileName, dealName, view }) {
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, PageBreak,
  } = await import('docx');

  const p = (t, opts = {}) => new Paragraph({ spacing: { after: 120 }, ...opts, children: [new TextRun({ text: String(t ?? ''), ...(opts.run ?? {}) })] });
  const h = (t, level) => new Paragraph({ heading: level, spacing: { before: 240, after: 120 }, children: [new TextRun(String(t ?? ''))] });
  const label = (l, t) => new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `${l}: `, bold: true }), new TextRun(String(t ?? ''))] });
  const bullets = (items) => items.map((t) => new Paragraph({ bullet: { level: 0 }, children: [new TextRun(String(t))] }));
  const table = (headers, rows) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: headers.map((c) => new TableCell({ shading: { type: ShadingType.CLEAR, fill: 'E2E8F0', color: 'auto' }, children: [new Paragraph({ children: [new TextRun({ text: String(c), bold: true })] })] })),
        }),
        ...rows.map((r) => new TableRow({ children: r.map((c) => new TableCell({ children: [new Paragraph(String(c ?? ''))] })) })),
      ],
    });
  const paras = (t) => String(t ?? '').split(/\n{1,}/).filter((x) => x.trim()).map((x) => p(x));

  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`${dealName}: Response Blueprint`)] }),
  ];
  if (view.deckTitle) children.push(p(view.deckTitle, { run: { italics: true } }));
  if (view.responsePlan?.submissionDue) children.push(label('Submission due', view.responsePlan.submissionDue));

  if (view.coverLetter) {
    children.push(h('Cover letter (draft)', HeadingLevel.HEADING_1), ...paras(view.coverLetter));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }), h('Response blueprint', HeadingLevel.HEADING_1));
  for (const e of view.blueprint) {
    children.push(h(`${e.number}. ${e.title}`, HeadingLevel.HEADING_2));
    if (e.owner) children.push(label('SME owner', e.owner));
    children.push(...paras(e.body));
    if (e.table) children.push(table(e.table.headers, e.table.rows), p(''));
    if (e.visual) children.push(label('Visual suggestion', e.visual));
    if (e.guidance) children.push(label('Writer guidance', e.guidance));
    if (e.requirements?.length) children.push(label('RFP requirements', e.requirements.join('; ')));
    if (e.evidence?.length) children.push(new Paragraph({ children: [new TextRun({ text: 'Evidence to collect:', bold: true })] }), ...bullets(e.evidence));
  }

  const plan = view.responsePlan;
  if (plan?.workstreams?.length || plan?.reviews?.length) {
    children.push(h('Response plan', HeadingLevel.HEADING_1));
    if (plan.workstreams.length) children.push(table(['Workstream', 'Owner', 'Slides', 'Due'], plan.workstreams.map((w) => [w.name, w.owner, w.slides, w.due])), p(''));
    if (plan.reviews.length) children.push(table(['Review', 'Timing', 'Focus'], plan.reviews.map((r) => [r.name, r.timing, r.focus])), p(''));
  }
  if (view.openItems?.length) children.push(h('Open items before submission', HeadingLevel.HEADING_1), ...bullets(view.openItems));

  children.push(new Paragraph({ children: [new PageBreak()] }), h('Executive deck outline', HeadingLevel.HEADING_1));
  view.slides.forEach((s, i) => {
    children.push(h(`Slide ${i + 1}: ${s.title}`, HeadingLevel.HEADING_3));
    if (s.subtitle) children.push(p(s.subtitle));
    if (s.bullets?.length) children.push(...bullets(s.bullets));
    if (s.notes) children.push(label('Speaker notes', s.notes));
  });

  const doc = new Document({
    creator: 'GEP Deal Cockpit',
    title: `${dealName} Response Blueprint`,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children }],
  });
  saveBlob(await Packer.toBlob(doc), fileName);
}
