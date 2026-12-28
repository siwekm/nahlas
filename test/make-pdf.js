// Builds small sample books so the tests exercise real PDF files.
import fs from 'node:fs';
import { PDFDocument, PDFName, PDFNumber, PDFString } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const FONT = ['C:/Windows/Fonts/georgia.ttf', '/System/Library/Fonts/Supplemental/Georgia.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf'].find((f) => fs.existsSync(f));

export const CS = {
  running: 'Dům u řeky',
  chapters: [
    ['Kapitola 1', 'Příjezd', ['Vlak zastavil přesně v 6:30 a na nástupiště vystoupila jediná cestující. Jmenovala se Klára Dvořáková a v ruce držela starý kožený kufr, který kdysi patřil jejímu dědečkovi.', '„Čekáte na někoho?“ zeptal se výpravčí a zvedl čepici. Zavrtěla hlavou. Věděla, že dům u řeky stojí prázdný už od roku 1984 a že ji tam nikdo nevítá.', 'Cesta vedla kolem mlýna, přes dřevěný most a dál podél žluťoučkého pole řepky. Vítr voněl deštěm a z dálky se ozýval zvon kostela sv. Václava.']],
    ['Kapitola 2', 'Klíč', ['Klíč ležel tam, kde ho babička vždycky nechávala, pod třetím květináčem zleva. Dveře zaskřípaly a na podlahu dopadl proužek světla.', 'Na stole našla dopis datovaný 21. srpna 1968. Písmo bylo drobné, ale čitelné, a hned první věta jí vzala dech.']],
    ['Kapitola 3', 'Dopis', ['Milá Kláro, začínal dopis, až budeš tohle číst, řeka už možná změní svůj směr. Neboj se jí.', 'Četla pomalu, řádek po řádku, dokud venku nezačalo svítat. Potom dopis složila a otevřela všechna okna.']],
  ],
};
export const EN = {
  running: 'The Lighthouse Ledger',
  chapters: [
    ['The First Entry', null, ['The keeper wrote in the ledger every evening at 6:30, whether or not a ship had passed. Mr. Harlow believed that an empty line was a kind of lie, so he recorded the weather, the gulls and the colour of the sea.', 'On the night the lamp failed, he wrote only three words. Nobody found them until the following spring.']],
    ['A Boat Without a Name', null, ['It drifted in with the fog, painted green and carrying no one. There was bread on the table and the bread was still warm.', '"We should leave it be," said his daughter. He did not answer, but he took his coat from the hook.']],
  ],
};

export async function makePdf(book, { outline = false, repeat = 4 } = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fs.readFileSync(FONT), { subset: false });
  doc.setTitle(book.running);
  const W = 420, H = 595, L = 50, R = W - 50, size = 11, lead = 16;
  let page, y, n = 0;
  const marks = [];
  const newPage = () => {
    page = doc.addPage([W, H]); n++; y = H - 80;
    page.drawText(book.running, { x: L, y: H - 40, size: 9, font });
    page.drawText(String(n), { x: W / 2, y: 30, size: 9, font });
  };
  for (const [head, sub, paras] of book.chapters) {
    newPage();
    marks.push([head, doc.getPageCount() - 1, y + 20]);
    page.drawText(head, { x: L, y, size: 20, font }); y -= 30;
    if (sub) { page.drawText(sub, { x: L, y, size: 15, font }); y -= 34; }
    for (let k = 0; k < repeat; k++) for (const p of paras) {
      let line = '', x = L + 18;
      const flush = () => { if (y < 60) newPage(); page.drawText(line, { x, y, size, font }); y -= lead; x = L; };
      for (const w of p.split(' ')) {
        if (font.widthOfTextAtSize(line + ' ' + w, size) > R - x) {
          // Hyphenate long words the way typeset books do.
          if (w.length > 9 && /^\p{L}+$/u.test(w) && font.widthOfTextAtSize(line + ' ' + w.slice(0, 5) + '-', size) <= R - x) { line += ' ' + w.slice(0, 5) + '-'; flush(); line = w.slice(5); } else { flush(); line = w; }
        } else line = line ? line + ' ' + w : w;
      }
      flush();
    }
  }
  if (outline) {
    const c = doc.context, root = c.nextRef(), refs = marks.map(() => c.nextRef());
    marks.forEach(([t, p, top], i) => c.assign(refs[i], c.obj({
      Title: PDFString.of(t), Parent: root, ...(i && { Prev: refs[i - 1] }), ...(refs[i + 1] && { Next: refs[i + 1] }),
      Dest: [doc.getPage(p).ref, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(top), PDFNumber.of(0)] })));
    c.assign(root, c.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1), Count: refs.length }));
    doc.catalog.set(PDFName.of('Outlines'), root);
  }
  return doc.save();
}

if (process.argv[2]) {
  fs.mkdirSync(process.argv[2], { recursive: true });
  fs.writeFileSync(process.argv[2] + '/dum-u-reky.pdf', await makePdf(CS));
  fs.writeFileSync(process.argv[2] + '/lighthouse.pdf', await makePdf(EN, { outline: true }));
}
