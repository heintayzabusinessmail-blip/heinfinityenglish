import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExamResultDoc } from '../types/exam';
import { timestampToMs } from '../services/examService';

/**
 * Exports a clean, calm 1-page A4 Exam Result Report PDF using jsPDF + autoTable.
 */
export function downloadExamResultPdf(result: ExamResultDoc): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(127, 29, 29); // Heinfinity burgundy
  doc.text('Heinfinity English', 16, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(87, 83, 78);
  doc.text('Official Exam Result Summary', 16, 24);

  const returnedMs = timestampToMs(result.returnedAt) || timestampToMs(result.updatedAt) || Date.now();
  const dateStr = new Date(returnedMs).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  doc.text(`Date: ${dateStr}`, pageWidth - 16, 18, { align: 'right' });
  doc.text(`Level: ${result.levelId}`, pageWidth - 16, 24, { align: 'right' });

  doc.setDrawColor(214, 211, 209);
  doc.line(16, 28, pageWidth - 16, 28);

  // Student & Score Overview
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(28, 25, 23);
  doc.text(result.examTitle, 16, 37);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Student: ${result.studentName}`, 16, 44);
  doc.text(`Attempt: #${result.attemptNo}`, 16, 50);

  const outcomeLabel = result.passed ? 'PASSED' : 'NOT YET PASSED';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(result.passed ? 4 : 153, result.passed ? 120 : 27, result.passed ? 87 : 27);
  doc.text(
    `${result.totalScore} / ${result.maxScore} (${result.scorePct}%) — ${outcomeLabel}`,
    pageWidth - 16,
    44,
    { align: 'right' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(87, 83, 78);
  doc.text(
    `Pass mark: ${result.passMarkPct}% · Parts 1-7: ${result.autoScore}/${result.autoMaxScore} · Essay: ${result.essayScore}/${result.essayMaxScore}`,
    pageWidth - 16,
    50,
    { align: 'right' }
  );

  // Part breakdown table
  autoTable(doc, {
    startY: 57,
    margin: { left: 16, right: 16 },
    head: [['Part', 'Section', 'Score', 'Percentage']],
    body: (result.partScores || []).map((p) => [
      `Part ${p.partNumber} (${p.partCode})`,
      p.title,
      `${p.earned} / ${p.max}`,
      `${p.pct}%`,
    ]),
    styles: { fontSize: 9, cellPadding: 2.5 },
    headStyles: { fillColor: [127, 29, 29], textColor: 255 },
  });

  const afterTableY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 135;
  let y = afterTableY + 8;

  // Weak points
  if (result.weakPoints && result.weakPoints.length > 0 && y < 245) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(28, 25, 23);
    doc.text('Areas to practise next', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(68, 64, 60);
    result.weakPoints.slice(0, 3).forEach((wp) => {
      doc.text(
        `- ${wp.label}${wp.unitTag ? ` (${wp.unitTag})` : ''}: missed ${wp.missedCount} of ${wp.totalCount}`,
        18,
        y
      );
      y += 5;
    });
    y += 3;
  }

  // Essay rubric & teacher feedback
  if (y < 255) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(28, 25, 23);
    doc.text('Essay Feedback', 16, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(68, 64, 60);
    const r = result.essayRubric;
    doc.text(
      `Task & Content: ${r.taskAndContent ?? '-'} / 3   |   Organisation: ${r.organisation ?? '-'} / 2   |   Grammar: ${r.grammarAndAccuracy ?? '-'} / 3   |   Vocabulary: ${r.vocabularyAndTone ?? '-'} / 2`,
      16,
      y
    );
    y += 6;
    const fbLines = doc.splitTextToSize(
      result.essayFeedback || 'No written essay comment added.',
      pageWidth - 32
    );
    doc.text(fbLines.slice(0, 10), 16, y);
  }

  // Quiet footer
  doc.setFontSize(8.5);
  doc.setTextColor(120, 113, 108);
  doc.text(`Marked by ${result.markedByName || 'Teacher'} · Heinfinity English — Say it out loud.`, 16, 286);

  const safeName = result.examTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
  doc.save(`Heinfinity_Exam_Result_${safeName}.pdf`);
}
