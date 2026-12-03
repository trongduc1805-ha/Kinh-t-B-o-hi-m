import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const MAX_TEXT_LENGTH = 1500;
const MAX_CHUNK_LENGTH = 180;
const MAX_CHUNKS = 10;
const MAX_CACHE_ENTRIES = 80;

const ttsCache = new Map<string, string[]>();

function cacheChunks(key: string, chunks: string[]): void {
  if (ttsCache.has(key)) {
    ttsCache.delete(key);
  } else if (ttsCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsCache.delete(oldestKey);
    }
  }
  ttsCache.set(key, chunks);
}

function splitLongPiece(piece: string, maxLen: number): string[] {
  const result: string[] = [];
  const words = piece.split(/\s+/).filter(Boolean);
  let current = "";

  for (const word of words) {
    if (word.length > maxLen) {
      if (current) {
        result.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += maxLen) {
        result.push(word.slice(i, i + maxLen));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) result.push(current);
      current = word;
    }
  }

  if (current) result.push(current);
  return result;
}

function splitVietnameseChunks(text: string, maxLen = MAX_CHUNK_LENGTH): string[] {
  const sentences = text
    .split(/(?<=[.!?;:…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawPieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxLen) {
      rawPieces.push(sentence);
    } else {
      const clauses = sentence
        .split(/(?<=,)\s+/)
        .map((c) => c.trim())
        .filter(Boolean);
      for (const clause of clauses) {
        if (clause.length <= maxLen) {
          rawPieces.push(clause);
        } else {
          rawPieces.push(...splitLongPiece(clause, maxLen));
        }
      }
    }
  }

  const merged: string[] = [];
  let current = "";
  for (const piece of rawPieces) {
    const candidate = current ? `${current} ${piece}` : piece;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) merged.push(current);
      current = piece;
    }
  }
  if (current) merged.push(current);

  return merged.slice(0, MAX_CHUNKS);
}

async function fetchGoogleTranslateTTSChunk(chunkText: string): Promise<Buffer> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=vi&q=${encodeURIComponent(
    chunkText
  )}`;

  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Referer: "https://translate.google.com/",
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error(`Upstream TTS HTTP ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length === 0) {
    throw new Error("Upstream TTS returned empty audio");
  }
  return buffer;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "64kb" }));

  app.post("/api/tts", async (req: Request, res: Response) => {
    const rawText = req.body?.text;
    if (typeof rawText !== "string") {
      res.status(400).json({ error: "Thiếu nội dung văn bản cần đọc." });
      return;
    }

    const cleanText = rawText.replace(/\s+/g, " ").trim();
    if (!cleanText) {
      res.status(400).json({ error: "Nội dung văn bản trống." });
      return;
    }

    const clippedText =
      cleanText.length > MAX_TEXT_LENGTH
        ? cleanText.slice(0, MAX_TEXT_LENGTH)
        : cleanText;

    const cached = ttsCache.get(clippedText);
    if (cached) {
      ttsCache.delete(clippedText);
      ttsCache.set(clippedText, cached);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.json({ format: "audio/mpeg", chunks: cached });
      return;
    }

    try {
      const textChunks = splitVietnameseChunks(clippedText);
      const buffers = await Promise.all(
        textChunks.map((chunk) => fetchGoogleTranslateTTSChunk(chunk))
      );
      const base64Chunks = buffers.map((buf) => buf.toString("base64"));

      cacheChunks(clippedText, base64Chunks);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.json({ format: "audio/mpeg", chunks: base64Chunks });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Lỗi tạo giọng đọc tiếng Việt.";
      console.error("Free TTS API error:", message);
      res.status(502).json({
        error: "Không thể tải giọng đọc lúc này. Đang thử trình đọc thiết bị.",
      });
    }
  });

  const distPath = path.resolve(__dirname, "dist");
  const isProd = process.env.NODE_ENV === "production" && fs.existsSync(distPath);

  if (isProd) {
    app.use(express.static(distPath));
    app.get("/{*path}", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
