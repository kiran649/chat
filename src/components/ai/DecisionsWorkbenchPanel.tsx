import React, { useState } from 'react';
import {
  Scale,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Upload,
  X,
} from 'lucide-react';

interface DecisionsWorkbenchPanelProps {
  gateToken: string;
}

type QuestionType = 'noul' | 'choice' | 'score';

interface DecisionQuestionDraft {
  id: string;
  key: string;
  type: QuestionType;
  instructions: string;
  trueDescription: string;
  falseDescription: string;
  choicePairsText: string; // "key: description" per line
  scoreLevelsText: string; // one level per line (lowest to highest)
}

interface DecisionAnswer {
  type: QuestionType;
  confidence?: number;
  noul?: number;
  choice?: string;
  score?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

const PRESETS: Array<{
  label: string;
  sampleInput: string;
  questions: DecisionQuestionDraft[];
}> = [
  {
    label: 'Customer Message Triage',
    sampleInput:
      'Audio cuts out on the left earcup of my order #8821 ($240, Gold tier). Please fix this today or I will cancel.',
    questions: [
      {
        id: 'q1',
        key: 'is_defect',
        type: 'noul',
        instructions: 'Does the message describe a hardware or product defect?',
        trueDescription: 'Hardware, physical, or functional defect reported.',
        falseDescription: 'Sizing, preference, billing, or general question.',
        choicePairsText: '',
        scoreLevelsText: '',
      },
      {
        id: 'q2',
        key: 'routing_team',
        type: 'choice',
        instructions: 'Which team should handle this customer request?',
        trueDescription: '',
        falseDescription: '',
        choicePairsText: [
          'replacement: Warranty or hardware replacement queue',
          'billing: Payments, charges, or refund inquiries',
          'technical: Troubleshooting and configuration support',
          'other: Anything outside these categories',
        ].join('\n'),
        scoreLevelsText: '',
      },
      {
        id: 'q3',
        key: 'urgency_score',
        type: 'score',
        instructions: 'How urgent is the customer churn or escalation risk?',
        trueDescription: '',
        falseDescription: '',
        choicePairsText: '',
        scoreLevelsText: [
          'Calm informational question',
          'Mild frustration, no deadline',
          'Requests quick fix or mentions alternatives',
          'Explicit cancellation threat if unresolved immediately',
        ].join('\n'),
      },
    ],
  },
  {
    label: 'Policy & Quality Gate',
    sampleInput:
      'Proposal Draft: Our Q3 rollout covers onboarding automation, retention benchmarks (90-day archive), and encrypted Gmail notifications with explicit user confirmation.',
    questions: [
      {
        id: 'p1',
        key: 'ready_for_review',
        type: 'noul',
        instructions:
          'Does the draft clearly specify retention and user-confirmation safeguards?',
        trueDescription: 'Both retention and explicit confirmation are stated.',
        falseDescription: 'Missing either retention scope or consent.',
        choicePairsText: '',
        scoreLevelsText: '',
      },
      {
        id: 'p2',
        key: 'clarity_rubric',
        type: 'score',
        instructions: 'Rate the clarity and actionability of the text.',
        trueDescription: '',
        falseDescription: '',
        choicePairsText: '',
        scoreLevelsText: [
          'Vague or incomplete',
          'Readable but lacks concrete targets',
          'Clear scope, targets, and controls',
        ].join('\n'),
      },
    ],
  },
];

function parseChoiceCriteria(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0) {
      const k = trimmed.slice(0, colonIdx).trim().replace(/[^A-Za-z0-9_-]/g, '_');
      const v = trimmed.slice(colonIdx + 1).trim();
      if (k) out[k] = v;
    } else {
      const k = trimmed.replace(/[^A-Za-z0-9_-]/g, '_');
      if (k) out[k] = '';
    }
  }
  return out;
}

function readAttachmentBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = typeof reader.result === 'string' ? reader.result : '';
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Failed to read attachment.'));
    reader.readAsDataURL(file);
  });
}

export const DecisionsWorkbenchPanel: React.FC<
  DecisionsWorkbenchPanelProps
> = ({ gateToken }) => {
  const [inputText, setInputText] = useState(PRESETS[0].sampleInput);
  const [questions, setQuestions] = useState<DecisionQuestionDraft[]>(
    PRESETS[0].questions,
  );
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
  } | null>(null);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, DecisionAnswer> | null>(
    null,
  );

  const handleApplyPreset = (idx: number) => {
    const preset = PRESETS[idx];
    if (!preset) return;
    setInputText(preset.sampleInput);
    setQuestions(preset.questions.map((q) => ({ ...q })));
    setAnswers(null);
    setError(null);
  };

  const handleAddQuestion = () => {
    const n = questions.length + 1;
    setQuestions((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        key: `check_${n}`,
        type: 'noul',
        instructions: 'Does this input satisfy the target condition?',
        trueDescription: 'Condition is clearly met.',
        falseDescription: 'Condition is not met.',
        choicePairsText: 'option_a: First category\noption_b: Second category',
        scoreLevelsText: 'Low\nMedium\nHigh',
      },
    ]);
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (file.size > 15 * 1024 * 1024) {
      setError('Attachments for Decisions must be under 15 MB.');
      return;
    }
    const base64Data = await readAttachmentBase64(file);
    setAttachment({
      name: file.name,
      mimeType: file.type || 'application/pdf',
      base64Data,
    });
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (running) return;
    setRunning(true);
    setError(null);
    setAnswers(null);

    const payloadQuestions: Record<string, unknown> = {};
    for (const q of questions) {
      const cleanKey = q.key.trim().replace(/[^A-Za-z0-9_-]/g, '_');
      if (!cleanKey) continue;
      if (q.type === 'noul') {
        payloadQuestions[cleanKey] = {
          type: 'noul',
          instructions: q.instructions.trim(),
          criteria: {
            true_description: q.trueDescription.trim(),
            false_description: q.falseDescription.trim(),
          },
        };
      } else if (q.type === 'choice') {
        payloadQuestions[cleanKey] = {
          type: 'choice',
          instructions: q.instructions.trim(),
          criteria: parseChoiceCriteria(q.choicePairsText),
        };
      } else {
        payloadQuestions[cleanKey] = {
          type: 'score',
          instructions: q.instructions.trim(),
          criteria: q.scoreLevelsText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        };
      }
    }

    try {
      const res = await fetch('/api/ai/decide', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gateToken}`,
        },
        body: JSON.stringify({
          inputText,
          attachment: attachment
            ? {
                mimeType: attachment.mimeType,
                base64Data: attachment.base64Data,
              }
            : undefined,
          questions: payloadQuestions,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        answers?: Record<string, DecisionAnswer> | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Evaluation failed (${res.status}).`);
      }
      setAnswers(data.answers ?? {});
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to evaluate decisions.',
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
      <div className="border-b border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Scale className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Sort, Score &amp; Decide
            </h2>
            <p className="text-xs text-slate-400">
              Calibrated Yes/No gates, category routing, and rubric scoring via gemini-decision-1.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((preset, idx) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => handleApplyPreset(idx)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={(e) => void handleEvaluate(e)} className="p-5 space-y-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="decisions-input-text"
              className="text-xs font-medium text-slate-300"
            >
              Input Content to Evaluate
            </label>
            {!attachment ? (
              <label className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Attach PDF / Image</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => void handleAttachment(e)}
                  className="sr-only"
                />
              </label>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 px-2.5 py-1 rounded-md">
                <span className="truncate max-w-[180px]">{attachment.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>

          <textarea
            id="decisions-input-text"
            rows={3}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Paste a customer message, ticket, policy text, or notes..."
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Evaluation Questions ({questions.length})
            </span>
            <button
              type="button"
              onClick={handleAddQuestion}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Question</span>
            </button>
          </div>

          <div className="space-y-3">
            {questions.map((q) => (
              <div
                key={q.id}
                className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <input
                    type="text"
                    value={q.key}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? { ...item, key: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="question_key"
                    className="sm:col-span-4 font-mono text-xs rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-slate-100"
                  />

                  <select
                    value={q.type}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? {
                                ...item,
                                type: e.target.value as QuestionType,
                              }
                            : item,
                        ),
                      )
                    }
                    className="sm:col-span-6 rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-100"
                  >
                    <option value="noul">Yes / No Probability (noul)</option>
                    <option value="choice">Single Select Category (choice)</option>
                    <option value="score">Ordered Rubric Score (score)</option>
                  </select>

                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="button"
                      disabled={questions.length <= 1}
                      onClick={() =>
                        setQuestions((prev) =>
                          prev.filter((item) => item.id !== q.id),
                        )
                      }
                      className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-900 disabled:opacity-30 cursor-pointer"
                      aria-label="Remove question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={q.instructions}
                  onChange={(e) =>
                    setQuestions((prev) =>
                      prev.map((item) =>
                        item.id === q.id
                          ? { ...item, instructions: e.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder="Full question instructions for the evaluator"
                  className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-100"
                />

                {q.type === 'noul' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={q.trueDescription}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item) =>
                            item.id === q.id
                              ? { ...item, trueDescription: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="When YES (optional)"
                      className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-slate-300"
                    />
                    <input
                      type="text"
                      value={q.falseDescription}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item) =>
                            item.id === q.id
                              ? { ...item, falseDescription: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="When NO (optional)"
                      className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-slate-300"
                    />
                  </div>
                )}

                {q.type === 'choice' && (
                  <textarea
                    rows={3}
                    value={q.choicePairsText}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? { ...item, choicePairsText: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="option_key: Description (one per line)"
                    className="w-full font-mono rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200"
                  />
                )}

                {q.type === 'score' && (
                  <textarea
                    rows={3}
                    value={q.scoreLevelsText}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? { ...item, scoreLevelsText: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Rubric levels lowest to highest (one per line)"
                    className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200"
                  />
                )}
              </div>
            ))}
          </div>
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
          disabled={running || (!inputText.trim() && !attachment)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white cursor-pointer"
        >
          {running ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Scoring &amp; Evaluating...</span>
            </>
          ) : (
            <>
              <Scale className="w-4 h-4" />
              <span>Run Decisions Evaluation</span>
            </>
          )}
        </button>

        {answers && (
          <div className="space-y-3 pt-2">
            <div className="text-xs font-semibold text-emerald-300">
              Calibrated Results
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.entries(answers).map(([key, ans]) => (
                <div
                  key={key}
                  className="rounded-xl bg-slate-950/80 border border-slate-800 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-white">
                      {key}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      Confidence{' '}
                      {typeof ans.confidence === 'number'
                        ? `${(ans.confidence * 100).toFixed(1)}%`
                        : '—'}
                    </span>
                  </div>

                  {ans.type === 'noul' && typeof ans.noul === 'number' && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300">
                          {ans.noul >= 0.5 ? 'YES' : 'NO'}
                        </span>
                        <span className="font-mono tabular-nums text-emerald-400">
                          P(true) = {(ans.noul * 100).toFixed(1)}%
                        </span>
                      </div>
                      <progress
                        value={Math.round(ans.noul * 100)}
                        max={100}
                        className="w-full h-2 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500"
                      />
                    </div>
                  )}

                  {ans.type === 'choice' && ans.probabilities && (
                    <div className="space-y-2">
                      <div className="text-xs text-blue-300 font-medium">
                        Selected: <span className="font-mono">{ans.choice}</span>
                      </div>
                      <div className="space-y-1.5">
                        {Object.entries(ans.probabilities)
                          .sort(([, a], [, b]) => b - a)
                          .map(([opt, prob]) => (
                            <div key={opt} className="space-y-0.5 text-[11px]">
                              <div className="flex justify-between text-slate-300">
                                <span className="font-mono">{opt}</span>
                                <span className="font-mono tabular-nums">
                                  {(prob * 100).toFixed(1)}%
                                </span>
                              </div>
                              <progress
                                value={Math.round(prob * 100)}
                                max={100}
                                className="w-full h-1.5 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-blue-500 [&::-moz-progress-bar]:bg-blue-500"
                              />
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {ans.type === 'score' && typeof ans.score === 'number' && (
                    <div className="space-y-2">
                      <div className="text-xs text-amber-300 font-medium font-mono tabular-nums">
                        Expected Score: {ans.score.toFixed(2)}
                        {ans.legend
                          ? ` / ${Math.max(Object.keys(ans.legend).length - 1, 1)}`
                          : ''}
                      </div>
                      {ans.probabilities && ans.legend && (
                        <div className="space-y-1.5">
                          {Object.entries(ans.probabilities).map(
                            ([idx, prob]) => (
                              <div key={idx} className="space-y-0.5 text-[11px]">
                                <div className="flex justify-between gap-2 text-slate-300">
                                  <span className="truncate">
                                    {idx}. {ans.legend?.[idx] || idx}
                                  </span>
                                  <span className="font-mono tabular-nums shrink-0">
                                    {(prob * 100).toFixed(1)}%
                                  </span>
                                </div>
                                <progress
                                  value={Math.round(prob * 100)}
                                  max={100}
                                  className="w-full h-1.5 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                                />
                              </div>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  );
};
