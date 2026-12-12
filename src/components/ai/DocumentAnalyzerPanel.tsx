import React, { useState } from 'react';
import {
  FileText,
  Upload,
  Loader2,
  AlertCircle,
  Sparkles,
  X,
} from 'lucide-react';

interface DocumentAnalyzerPanelProps {
  gateToken: string;
}

const PRESET_PROMPTS = [
  {
    label: 'Executive Summary',
    prompt:
      'Provide a clear executive summary, main takeaways, and any important figures or dates in this file.',
  },
  {
    label: 'Action Items & Risks',
    prompt:
      'Extract all action items, responsibilities, open questions, and potential risks from this document.',
  },
  {
    label: 'Structured Data Table',
    prompt:
      'Extract the key structured facts, entities, numbers, or rows from this file into clean organized sections.',
  },
];

function resolveMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export const DocumentAnalyzerPanel: React.FC<DocumentAnalyzerPanelProps> = ({
  gateToken,
}) => {
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    sizeBytes: number;
    mimeType: string;
    base64Data: string;
  } | null>(null);
  const [prompt, setPrompt] = useState(PRESET_PROMPTS[0].prompt);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysisText, setAnalysisText] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setAnalysisText(null);

    if (file.size > 18 * 1024 * 1024) {
      setError('Please choose a file under 18 MB.');
      return;
    }

    try {
      const base64Data = await readFileAsBase64(file);
      setSelectedFile({
        name: file.name,
        sizeBytes: file.size,
        mimeType: resolveMimeType(file),
        base64Data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read file.');
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || analyzing) return;

    setAnalyzing(true);
    setError(null);
    setAnalysisText(null);

    try {
      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gateToken}`,
        },
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          base64Data: selectedFile.base64Data,
          prompt,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        text?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Analysis failed (${res.status}).`);
      }
      setAnalysisText(data.text || 'No analysis text returned.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to analyze uploaded file.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
      <div className="border-b border-slate-800 px-5 py-4 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
          <FileText className="w-4 h-4" />
        </div>
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Analyze Documents &amp; Files
          </h2>
          <p className="text-xs text-slate-400">
            Upload PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, TXT, or images to analyze with gemini-4-hydrogen.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleAnalyze(e)} className="p-5 space-y-5">
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            Upload File
          </label>
          {!selectedFile ? (
            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-700 bg-slate-950/60 hover:border-blue-500/60 px-6 py-8 text-center cursor-pointer transition-colors">
              <Upload className="w-6 h-6 text-slate-400" />
              <span className="text-sm font-medium text-slate-200">
                Click to select a document or file
              </span>
              <span className="text-xs text-slate-500">
                Supports .pdf, .docx, .xlsx, .pptx, .csv, .txt, .md, .json, .png, .jpg
              </span>
              <input
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-950 border border-slate-800 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-white truncate">
                  {selectedFile.name}
                </div>
                <div className="text-xs font-mono text-slate-400 tabular-nums">
                  {(selectedFile.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                  {selectedFile.mimeType}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setAnalysisText(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Remove file"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="doc-analyze-prompt"
              className="text-xs font-medium text-slate-300"
            >
              Analysis Instructions
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_PROMPTS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setPrompt(preset.prompt)}
                  className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            id="doc-analyze-prompt"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask a specific question about this document..."
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>

        {error && (
          <div
            className="flex items-start gap-2.5 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200"
            role="alert"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={!selectedFile || analyzing}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white cursor-pointer"
        >
          {analyzing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Analyzing File...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Analyze Document</span>
            </>
          )}
        </button>

        {analysisText && (
          <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-5 space-y-2">
            <div className="text-xs font-semibold text-blue-300">
              Analysis Results
            </div>
            <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
              {analysisText}
            </div>
          </div>
        )}
      </form>
    </div>
  );
};
