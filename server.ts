import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import {
  extractApiError,
  getDecisionsAi,
  getDefaultAi,
  getLiveAi,
  openLiveVoiceBridge,
  parseChatModel,
} from './server/gemini.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Session signing secret held in memory (with optional env override)
const SESSION_SIGNING_KEY =
  process.env.GATE_SESSION_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

type GateRole = 'customer' | 'admin';

// Fallback in-memory claimed passcode hashes when env vars are unset
const claimedPasscodes: Record<
  GateRole,
  { salt: string; hashHex: string } | null
> = {
  customer: null,
  admin: null,
};

interface RateRecord {
  failures: number;
  lockedUntil: number;
}
const verifyAttempts = new Map<string, RateRecord>();

function getConfiguredEnvCode(role: GateRole): string {
  if (role === 'admin') {
    return process.env.ADMIN_ACCESS_CODE?.trim() ?? '';
  }
  return process.env.APP_ACCESS_CODE?.trim() ?? '';
}

function isGateConfigured(role: GateRole): boolean {
  return getConfiguredEnvCode(role).length > 0 || claimedPasscodes[role] !== null;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function verifyCodeAgainstConfig(role: GateRole, candidate: string): boolean {
  const envCode = getConfiguredEnvCode(role);
  if (envCode.length > 0) {
    const expectedHash = sha256Buffer(envCode);
    const candidateHash = sha256Buffer(candidate);
    return crypto.timingSafeEqual(expectedHash, candidateHash);
  }
  const claimed = claimedPasscodes[role];
  if (claimed) {
    const derived = crypto.scryptSync(candidate, claimed.salt, 64);
    const stored = Buffer.from(claimed.hashHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  }
  return false;
}

function issueGateToken(role: GateRole): string {
  const payload = Buffer.from(
    JSON.stringify({
      role,
      iat: Date.now(),
      exp: Date.now() + TOKEN_TTL_MS,
      nonce: crypto.randomBytes(16).toString('hex'),
    }),
    'utf8',
  ).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifyGateToken(token: string): { valid: boolean; role?: GateRole } {
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payload, signature] = parts;
  if (!payload || !signature) return { valid: false };

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return { valid: false };
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return { valid: false };

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { exp?: number; role?: GateRole };
    if (typeof decoded.exp === 'number' && decoded.exp > Date.now()) {
      return {
        valid: true,
        role: decoded.role === 'admin' ? 'admin' : 'customer',
      };
    }
    return { valid: false };
  } catch {
    return { valid: false };
  }
}

function getClientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function requireGateAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
  const verified = token ? verifyGateToken(token) : { valid: false };
  if (!verified.valid) {
    res.status(401).json({ error: 'Valid session access code token required.' });
    return;
  }
  next();
}

const ALLOWED_BINARY_DOC_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const ALLOWED_TEXT_DOC_MIMES = new Set([
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/api/gate', express.json({ limit: '32kb' }));
  app.use('/api/ai/chat', express.json({ limit: '2mb' }));
  app.use('/api/ai/analyze-doc', express.json({ limit: '25mb' }));
  app.use('/api/ai/decide', express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/gate/status', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    const verified = token ? verifyGateToken(token) : { valid: false };
    const customerConfigured = isGateConfigured('customer');
    const adminConfigured = isGateConfigured('admin');
    res.json({
      configured: customerConfigured || adminConfigured,
      customerConfigured,
      adminConfigured,
      authenticated: verified.valid,
      role: verified.role ?? null,
    });
  });

  app.post('/api/gate/setup', (req: Request, res: Response) => {
    // Only allow initial first-run customer setup when no gate code is configured yet.
    // Admin access code must be provisioned via ADMIN_ACCESS_CODE environment secret.
    if (isGateConfigured('customer')) {
      res.status(409).json({
        error: 'Secret access code is already configured.',
      });
      return;
    }

    const rawCode =
      typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (rawCode.length < 4 || rawCode.length > 64) {
      res.status(400).json({
        error: 'Secret entry code must be between 4 and 64 characters.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(rawCode, salt, 64).toString('hex');
    claimedPasscodes.customer = { salt, hashHex };

    const token = issueGateToken('customer');
    res.status(201).json({ ok: true, role: 'customer', token });
  });

  app.post('/api/gate/verify', (req: Request, res: Response) => {
    const customerReady = isGateConfigured('customer');
    const adminReady = isGateConfigured('admin');
    if (!customerReady && !adminReady) {
      res.status(409).json({
        error: 'Secret access code has not been configured yet.',
      });
      return;
    }

    const clientKey = getClientKey(req);
    const now = Date.now();
    const record = verifyAttempts.get(clientKey);
    if (record && record.lockedUntil > now) {
      const waitSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      res.status(429).json({
        error: `Too many invalid attempts. Please wait ${waitSeconds}s before retrying.`,
      });
      return;
    }

    const rawCode =
      typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!rawCode || rawCode.length > 64) {
      res.status(400).json({ error: 'Please enter the secret code.' });
      return;
    }

    let matchedRole: GateRole | null = null;
    if (adminReady && verifyCodeAgainstConfig('admin', rawCode)) {
      matchedRole = 'admin';
    } else if (customerReady && verifyCodeAgainstConfig('customer', rawCode)) {
      matchedRole = 'customer';
    }

    if (!matchedRole) {
      const failures = (record?.failures ?? 0) + 1;
      let lockedUntil = 0;
      if (failures >= 5) {
        const exp = Math.min(failures - 5, 4);
        lockedUntil = now + 15000 * Math.pow(2, exp);
      }
      verifyAttempts.set(clientKey, { failures, lockedUntil });
      res.status(401).json({ error: 'Invalid secret code.' });
      return;
    }

    verifyAttempts.delete(clientKey);
    const token = issueGateToken(matchedRole);
    res.json({ ok: true, role: matchedRole, token });
  });

  // Gemini AI Chat (multi-turn streaming with gemini-4-hydrogen or gemini-3.5-flash-lite)
  app.post('/api/ai/chat', requireGateAuth, async (req: Request, res: Response) => {
    const model = parseChatModel(req.body?.model);
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string'
        ? req.body.systemInstruction.trim().slice(0, 4000)
        : '';
    const message =
      typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!message) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }

    const rawHistory: unknown[] = Array.isArray(req.body?.history)
      ? (req.body.history as unknown[])
      : [];
    const formattedHistory = rawHistory
      .filter(
        (item: unknown): item is { role: 'user' | 'model'; text: string } =>
          Boolean(
            item &&
              typeof item === 'object' &&
              ((item as { role?: unknown }).role === 'user' ||
                (item as { role?: unknown }).role === 'model') &&
              typeof (item as { text?: unknown }).text === 'string' &&
              (item as { text: string }).text.trim().length > 0,
          ),
      )
      .slice(-30)
      .map((item: { role: 'user' | 'model'; text: string }) => ({
        role: item.role,
        parts: [{ text: item.text }],
      }));

    try {
      const ai = getDefaultAi();
      const chat = ai.chats.create({
        model,
        history: formattedHistory,
        config: systemInstruction ? { systemInstruction } : undefined,
      });

      const stream = await chat.sendMessageStream({ message });
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      for await (const chunk of stream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const { status, message: errMsg } = extractApiError(err);
      if (!res.headersSent) {
        res.status(status).json({ error: errMsg });
      } else {
        res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
        res.end();
      }
    }
  });

  // Analyze Docs & Files with gemini-4-hydrogen
  app.post(
    '/api/ai/analyze-doc',
    requireGateAuth,
    async (req: Request, res: Response) => {
      const fileName =
        typeof req.body?.fileName === 'string'
          ? req.body.fileName.trim().slice(0, 180)
          : 'uploaded-file';
      const mimeType =
        typeof req.body?.mimeType === 'string'
          ? req.body.mimeType.trim().toLowerCase()
          : '';
      const base64Data =
        typeof req.body?.base64Data === 'string'
          ? req.body.base64Data.trim()
          : '';
      const prompt =
        typeof req.body?.prompt === 'string' && req.body.prompt.trim()
          ? req.body.prompt.trim()
          : 'Summarize the key points, findings, structured data, and action items in this file.';

      if (!base64Data || !mimeType) {
        res.status(400).json({ error: 'Please upload a valid document or file.' });
        return;
      }

      if (
        !ALLOWED_BINARY_DOC_MIMES.has(mimeType) &&
        !ALLOWED_TEXT_DOC_MIMES.has(mimeType)
      ) {
        res.status(400).json({
          error:
            'Unsupported file format. Upload PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, Markdown, JSON, TXT, or an image.',
        });
        return;
      }

      try {
        const ai = getDefaultAi();
        const filePart = ALLOWED_TEXT_DOC_MIMES.has(mimeType)
          ? {
              text: `File name: ${fileName} (${mimeType})\n\n${Buffer.from(
                base64Data,
                'base64',
              )
                .toString('utf8')
                .slice(0, 200000)}`,
            }
          : {
              inlineData: {
                mimeType,
                data: base64Data,
              },
            };

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts: [filePart, { text: prompt }] },
          config: {
            systemInstruction:
              'You are a thorough document and file analyst. Base every answer strictly on the uploaded file content and present sections clearly.',
          },
        });

        res.json({ ok: true, text: response.text ?? '' });
      } catch (err) {
        const { status, message } = extractApiError(err);
        res.status(status).json({ error: message });
      }
    },
  );

  // Decisions API (gemini-decision-1 via v1beta decisionsAi)
  app.post('/api/ai/decide', requireGateAuth, async (req: Request, res: Response) => {
    const inputText =
      typeof req.body?.inputText === 'string' ? req.body.inputText.trim() : '';
    const attachment = req.body?.attachment as
      | { mimeType?: string; base64Data?: string }
      | undefined;

    if (!inputText && !attachment?.base64Data) {
      res.status(400).json({
        error: 'Provide text input or attach a PDF/image to evaluate.',
      });
      return;
    }

    const rawQuestions = req.body?.questions;
    if (
      !rawQuestions ||
      typeof rawQuestions !== 'object' ||
      Array.isArray(rawQuestions)
    ) {
      res.status(400).json({ error: 'Provide at least one evaluation question.' });
      return;
    }

    const entries = Object.entries(
      rawQuestions as Record<string, Record<string, unknown>>,
    );
    if (entries.length === 0 || entries.length > 50) {
      res.status(400).json({
        error: 'Provide between 1 and 50 decision questions per evaluation.',
      });
      return;
    }

    const validatedQuestions: Record<string, unknown> = {};
    for (const [key, q] of entries) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) {
        res.status(400).json({
          error: `Question key "${key}" must use only letters, numbers, underscores, or hyphens.`,
        });
        return;
      }
      if (!q || typeof q !== 'object') {
        res.status(400).json({ error: `Invalid config for question "${key}".` });
        return;
      }
      const instructions =
        typeof q.instructions === 'string' ? q.instructions.trim() : '';
      if (!instructions) {
        res.status(400).json({
          error: `Instructions are required for question "${key}".`,
        });
        return;
      }

      if (q.type === 'noul') {
        const criteria =
          q.criteria && typeof q.criteria === 'object'
            ? (q.criteria as {
                true_description?: unknown;
                false_description?: unknown;
              })
            : undefined;
        validatedQuestions[key] = {
          type: 'noul',
          instructions,
          ...(criteria
            ? {
                criteria: {
                  ...(typeof criteria.true_description === 'string' &&
                  criteria.true_description.trim()
                    ? { true_description: criteria.true_description.trim() }
                    : {}),
                  ...(typeof criteria.false_description === 'string' &&
                  criteria.false_description.trim()
                    ? { false_description: criteria.false_description.trim() }
                    : {}),
                },
              }
            : {}),
        };
      } else if (q.type === 'choice') {
        const criteriaObj = q.criteria as Record<string, unknown> | undefined;
        if (!criteriaObj || typeof criteriaObj !== 'object' || Array.isArray(criteriaObj)) {
          res.status(400).json({
            error: `Choice question "${key}" requires at least 2 option criteria.`,
          });
          return;
        }
        const cleanedCriteria: Record<string, string> = {};
        for (const [optKey, optDesc] of Object.entries(criteriaObj)) {
          if (optKey.trim()) {
            cleanedCriteria[optKey.trim()] =
              typeof optDesc === 'string' ? optDesc.trim() : '';
          }
        }
        if (Object.keys(cleanedCriteria).length < 2) {
          res.status(400).json({
            error: `Choice question "${key}" requires at least 2 options.`,
          });
          return;
        }
        validatedQuestions[key] = {
          type: 'choice',
          instructions,
          criteria: cleanedCriteria,
        };
      } else if (q.type === 'score') {
        const arr = Array.isArray(q.criteria)
          ? q.criteria
              .map((c) => (typeof c === 'string' ? c.trim() : ''))
              .filter(Boolean)
          : [];
        if (arr.length < 2) {
          res.status(400).json({
            error: `Score question "${key}" requires at least 2 rubric levels.`,
          });
          return;
        }
        validatedQuestions[key] = {
          type: 'score',
          instructions,
          criteria: arr,
        };
      } else {
        res.status(400).json({
          error: `Unsupported decision question type for "${key}".`,
        });
        return;
      }
    }

    const inputBlocks: Array<Record<string, unknown>> = [];
    if (inputText) {
      inputBlocks.push({ type: 'text', text: inputText });
    }
    if (attachment?.base64Data && attachment?.mimeType) {
      const mime = attachment.mimeType.trim().toLowerCase();
      if (mime === 'application/pdf') {
        inputBlocks.push({
          type: 'document',
          data: attachment.base64Data,
          mime_type: 'application/pdf',
        });
      } else if (mime.startsWith('image/')) {
        inputBlocks.push({
          type: 'image',
          data: attachment.base64Data,
          mime_type: mime,
          resolution: 'medium',
        });
      }
    }

    try {
      const decisionsAi = getDecisionsAi();
      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: inputBlocks as Parameters<
          typeof decisionsAi.decisions.create
        >[0]['input'],
        questions: validatedQuestions as Parameters<
          typeof decisionsAi.decisions.create
        >[0]['questions'],
      });
      res.json({
        ok: true,
        answers: result.answers ?? null,
        promptFeedback: result.prompt_feedback ?? null,
      });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Live API Preset Voices list (v1beta liveAi)
  app.get('/api/ai/voices', requireGateAuth, async (_req: Request, res: Response) => {
    try {
      const liveAi = getLiveAi();
      const { voices = [] } = await liveAi.voices.list({
        type: ['prebuilt'],
        page_size: 40,
      });
      res.json({
        ok: true,
        voices: voices.map((v) => ({
          id: v.id,
          displayName: v.display_name || v.id,
          gender: v.gender || '',
          languageCode: v.language_code || '',
          description: v.description || '',
        })),
      });
    } catch (err) {
      const { status, message } = extractApiError(err);
      res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const host = request.headers.host || 'localhost:3000';
    const url = new URL(request.url || '/', `http://${host}`);
    if (url.pathname !== '/api/live') {
      return;
    }

    const token = url.searchParams.get('token')?.trim() ?? '';
    const verified = token ? verifyGateToken(token) : { valid: false };
    if (!verified.valid) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (clientWs) => {
      const voiceName = url.searchParams.get('voice')?.trim() || 'Zephyr';
      const systemInstruction =
        url.searchParams.get('system')?.trim().slice(0, 2000) || '';

      void openLiveVoiceBridge({
        clientWs,
        voiceName,
        systemInstruction,
      }).catch((err) => {
        const { message } = extractApiError(err);
        if (clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ error: message }));
          clientWs.close();
        }
      });
    });
  });

  server.listen(PORT, HOST, () => {
    console.log(`MINI CHAT.AI.STUDIO server running on http://${HOST}:${PORT}`);
  });
}

void startServer();
