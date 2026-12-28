import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { GoogleGenAI, Type } from '@google/genai';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  OFFICIAL_SENDER_EMAIL,
  OFFICIAL_SENDER_NAME,
  SUPER_ADMIN_EMAILS,
  type EmailBroadcastAttachment,
  type EmailBroadcastLogItem,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === clean);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  // Utility endpoint to report whether optional SMTP credentials are configured
  app.get('/api/super-admin/smtp-status', requireAuth, (req: AuthRequest, res) => {
    const email = req.user?.email || '';
    if (!isSuperAdminEmail(email)) {
      return res.status(403).json({ error: 'Unauthorized: Super Admin privileges required.' });
    }
    return res.json({
      smtpConfigured: Boolean(process.env.SMTP_PASS && process.env.SMTP_PASS.trim().length > 0),
    });
  });

  // Super Admin Panel: Optional Server-Side Nodemailer SMTP Email Dispatch (No Database)
  app.post('/api/super-admin/email-broadcast', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actorEmail = req.user?.email || '';
      if (!isSuperAdminEmail(actorEmail)) {
        return res.status(403).json({ error: 'Unauthorized: Super Admin privileges required.' });
      }

      const subject = String(req.body?.subject || '').trim();
      const bodyText = String(req.body?.bodyText || '').trim();
      const targetAudienceLabel = String(req.body?.targetAudienceLabel || 'All Active Users').trim();
      const recipientEmails: string[] = Array.isArray(req.body?.recipientEmails)
        ? Array.from(
            new Set(
              req.body.recipientEmails
                .map((e: unknown) => String(e || '').trim().toLowerCase())
                .filter((e: string) => e.includes('@'))
            )
          )
        : [];
      const rawAttachments: EmailBroadcastAttachment[] = Array.isArray(req.body?.attachments)
        ? req.body.attachments
        : [];

      if (!subject || !bodyText || recipientEmails.length === 0) {
        return res.status(400).json({ error: 'Subject, bodyText, and recipientEmails are required.' });
      }

      const broadcastCode = `MAIL-${String(Date.now()).slice(-6)}`;
      const smtpPass = (process.env.SMTP_PASS || '').trim();
      const smtpUser = (process.env.SMTP_USER || OFFICIAL_SENDER_EMAIL).trim();
      const smtpFromName = (process.env.SMTP_FROM_NAME || OFFICIAL_SENDER_NAME).trim();

      let deliveryMode: 'SMTP_VERIFIED' | 'QUEUED_GMAIL_DISPATCH' = 'QUEUED_GMAIL_DISPATCH';

      if (smtpPass) {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
        });

        await transporter.sendMail({
          from: `"${smtpFromName}" <${smtpUser}>`,
          to: smtpUser,
          bcc: recipientEmails,
          subject,
          text: `${bodyText}\n\n---\n${smtpFromName}\nOfficial Email: ${smtpUser}`,
          attachments: rawAttachments
            .filter((att) => att && att.name && att.base64Data)
            .map((att) => ({
              filename: att.name,
              content: Buffer.from(att.base64Data || '', 'base64'),
              contentType: att.mimeType || 'application/octet-stream',
            })),
        });
        deliveryMode = 'SMTP_VERIFIED';
      }

      const record: EmailBroadcastLogItem = {
        id: Date.now(),
        broadcastCode,
        subject,
        bodyText,
        senderEmail: smtpUser,
        senderName: smtpFromName,
        targetAudienceLabel,
        recipientCount: recipientEmails.length,
        recipientEmails,
        attachments: rawAttachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          sizeBytes: Number(a.sizeBytes) || 0,
        })),
        deliveryMode,
        sentBy: actorEmail,
        sentAt: new Date().toISOString(),
      };

      return res.status(201).json(record);
    } catch (error: any) {
      console.error('Failed to process mass email broadcast:', error);
      return res.status(500).json({ error: error.message || 'Failed to send mass email broadcast' });
    }
  });

  // AI-Powered OCR Photo Scanner Endpoint
  app.post('/api/ocr-scan', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: 'imageBase64 is required' });
      }

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const imagePart = {
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: imageBase64,
        },
      };
      const promptPart = {
        text: 'Analyze this image of industrial machinery, nameplate, parts list, or equipment. Extract all visible components, spare parts, part numbers, serial codes, and specifications. Return a JSON array where each element has: name (string), partNumber (string), specification (string), category (either "Component" or "Spare Part"), and quantity (number, default 1).',
      };

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: { parts: [imagePart, promptPart] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, description: 'Name of component or spare part' },
                partNumber: { type: Type.STRING, description: 'Part number or code' },
                specification: { type: Type.STRING, description: 'Technical specification or details' },
                category: { type: Type.STRING, description: 'Must be either Component or Spare Part' },
                quantity: { type: Type.NUMBER, description: 'Estimated quantity' },
              },
            },
          },
        },
      });

      const items = JSON.parse(response.text || '[]');
      return res.json({ items });
    } catch (error: any) {
      console.error('OCR scan error:', error);
      return res.status(500).json({ error: error.message || 'Failed to process OCR scan' });
    }
  });

  // Ensure unmatched /api/* routes always return JSON instead of HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Factory Maintenance Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
