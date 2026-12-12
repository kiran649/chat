import { jsPDF } from 'jspdf';
import type { Timestamp } from 'firebase/firestore';
import type { ChatDocument, ChatMessage } from '../types/chat';

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Pending...';
  const date = ts.toDate();
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortTime(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Sending';
  const date = ts.toDate();
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function exportConversationTxt(
  chat: ChatDocument,
  messages: ChatMessage[],
): void {
  const lines: string[] = [
    'MINI CHAT.AI.STUDIO — CONVERSATION DOCUMENT',
    '============================================================',
    `Conversation ID : ${chat.conversationId}`,
    `Title           : ${chat.title || 'Direct Gmail Chat'}`,
    `Visitor         : ${chat.visitorName}`,
    `Gmail Account   : ${chat.visitorEmail}`,
    `Status          : ${chat.status.toUpperCase()}`,
    `Created         : ${formatTimestamp(chat.createdAt)}`,
    `Last Updated    : ${formatTimestamp(chat.updatedAt)}`,
    `Total Messages  : ${messages.length}`,
    '============================================================',
    '',
  ];

  if (messages.length === 0) {
    lines.push('No messages recorded in this conversation.');
  } else {
    for (const msg of messages) {
      const roleLabel = msg.sender === 'host' ? 'OWNER / HOST' : 'VISITOR';
      lines.push(
        `[${formatTimestamp(msg.createdAt)}] ${msg.senderName} (${roleLabel}):`,
      );
      lines.push(msg.text);
      lines.push('');
    }
  }

  lines.push('============================================================');
  lines.push('Exported from MINI CHAT.AI.STUDIO');

  const blob = new Blob([lines.join('\n')], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${chat.conversationId}-transcript.txt`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportConversationPdf(
  chat: ChatDocument,
  messages: ChatMessage[],
): void {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 48) {
      pdf.addPage();
      y = 52;
    }
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(15, 23, 42);
  pdf.text('MINI CHAT.AI.STUDIO', margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Conversation Archive Document', pageWidth - margin, y, {
    align: 'right',
  });

  y += 14;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 20;

  pdf.setFontSize(10);
  const metaRows: [string, string][] = [
    ['Conversation ID', chat.conversationId],
    ['Topic', chat.title || 'Direct Gmail Chat'],
    ['Visitor', chat.visitorName],
    ['Gmail Account', chat.visitorEmail],
    ['Status', chat.status === 'open' ? 'Open' : 'Resolved'],
    ['Created', formatTimestamp(chat.createdAt)],
    ['Last Activity', formatTimestamp(chat.updatedAt)],
    ['Messages', String(messages.length)],
  ];

  for (const [label, value] of metaRows) {
    ensureSpace(16);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(71, 85, 105);
    pdf.text(`${label}:`, margin, y);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(15, 23, 42);
    const wrapped = pdf.splitTextToSize(value, maxWidth - 110);
    pdf.text(wrapped, margin + 110, y);
    y += wrapped.length * 14 + 2;
  }

  y += 10;
  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 22;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Transcript', margin, y);
  y += 18;

  if (messages.length === 0) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(10);
    pdf.setTextColor(100, 116, 139);
    pdf.text('No messages recorded in this document.', margin, y);
  } else {
    for (const msg of messages) {
      const roleTag = msg.sender === 'host' ? 'Host' : 'Visitor';
      const header = `${msg.senderName} (${roleTag}) · ${formatTimestamp(msg.createdAt)}`;
      const bodyLines = pdf.splitTextToSize(msg.text, maxWidth - 16);
      const blockHeight = 18 + bodyLines.length * 14 + 14;
      ensureSpace(blockHeight);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(
        msg.sender === 'host' ? 59 : 71,
        msg.sender === 'host' ? 130 : 85,
        msg.sender === 'host' ? 246 : 105,
      );
      pdf.text(header, margin, y);
      y += 14;

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 23, 42);
      pdf.text(bodyLines, margin + 8, y);
      y += bodyLines.length * 14 + 14;
    }
  }

  pdf.save(`${chat.conversationId}-document.pdf`);
}
