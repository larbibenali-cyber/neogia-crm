// Génère le modèle standard de Compte-Rendu d'Activité (CRA) mensuel remis
// aux consultants : un fichier Excel, pré-rempli avec leurs informations et
// le mois concerné, qu'ils complètent eux-mêmes puis font signer par le
// client avant de le redéposer dans le CRM (cf. server/routes/consultantPortal.js).
const ExcelJS = require('exceljs');

const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MOIS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

// `mois` : objet Date (n'importe quel jour du mois concerné) ou chaîne 'YYYY-MM-DD'/'YYYY-MM'.
async function buildCraWorkbook({ consultant, mois }) {
  const d = mois instanceof Date ? mois : new Date(`${String(mois).slice(0, 7)}-01T00:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0-indexé
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const libelleMois = `${MOIS[month]} ${year}`;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Neogia CRM';
  wb.created = new Date();
  const ws = wb.addWorksheet('CRA', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1 } });
  ws.columns = [
    { width: 14 }, { width: 14 }, { width: 20 }, { width: 38 },
  ];

  const titleRow = ws.addRow(['Compte-Rendu d\'Activité']);
  ws.mergeCells(`A${titleRow.number}:D${titleRow.number}`);
  titleRow.font = { bold: true, size: 16, color: { argb: 'FF4527EA' } };
  titleRow.alignment = { horizontal: 'center' };
  ws.addRow([]);

  const infoRows = [
    ['Consultant', `${consultant.prenom} ${consultant.nom}`],
    ['Mission', consultant.mission || ''],
    ['Client', consultant.entreprise_nom || ''],
    ['Mois', libelleMois],
  ];
  for (const [label, value] of infoRows) {
    const r = ws.addRow([label, value]);
    r.getCell(1).font = { bold: true };
    ws.mergeCells(`B${r.number}:D${r.number}`);
  }
  ws.addRow([]);

  const headerRow = ws.addRow(['Date', 'Jour', 'Type de journée', 'Commentaire']);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4527EA' } };
    cell.alignment = { horizontal: 'center' };
    cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });

  const typeOptions = '"Travaillé,1/2 journée,Congé,RTT,Absence,Jour férié,Week-end"';
  let firstDataRow = null;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(Date.UTC(year, month, day));
    const dow = date.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    const row = ws.addRow([
      date.toLocaleDateString('fr-FR', { timeZone: 'UTC' }),
      JOURS[dow],
      isWeekend ? 'Week-end' : '',
      '',
    ]);
    if (!firstDataRow) firstDataRow = row.number;
    row.eachCell((cell, colNumber) => {
      cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      if (isWeekend) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F0FD' } };
      if (colNumber === 3) {
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: [typeOptions] };
      }
    });
  }
  const lastDataRow = ws.lastRow.number;

  ws.addRow([]);
  const totalRow = ws.addRow(['', '', 'Nb jours travaillés', {
    formula: `COUNTIF(C${firstDataRow}:C${lastDataRow},"Travaillé")+COUNTIF(C${firstDataRow}:C${lastDataRow},"1/2 journée")*0.5`,
  }]);
  totalRow.getCell(3).font = { bold: true };
  totalRow.getCell(4).font = { bold: true };
  totalRow.getCell(4).alignment = { horizontal: 'center' };

  ws.addRow([]);
  ws.addRow([]);
  const sigRow = ws.addRow(['Signature consultant', '', 'Signature client (cachet + date)', '']);
  sigRow.getCell(1).font = { italic: true };
  sigRow.getCell(3).font = { italic: true };
  ws.addRow([]);
  ws.addRow([]);
  ws.mergeCells(`A${sigRow.number + 2}:B${sigRow.number + 2}`);
  ws.mergeCells(`C${sigRow.number + 2}:D${sigRow.number + 2}`);
  ws.getCell(`A${sigRow.number + 2}`).border = { top: { style: 'thin' } };
  ws.getCell(`C${sigRow.number + 2}`).border = { top: { style: 'thin' } };

  return wb;
}

module.exports = { buildCraWorkbook };
