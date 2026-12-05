import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { spawnSync } from "node:child_process";
import type { AppConfig } from "./config";
import type { AttachmentRecord, Store } from "./store";

const TEXT_MIME = /^(text\/|application\/(json|xml|x-yaml|yaml|csv))/i;
const TEXT_EXT = new Set([".txt", ".md", ".markdown", ".csv", ".json", ".yaml", ".yml", ".log", ".tsv"]);
const DOC_EXT = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".odt", ".rtf"]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
const VIDEO_EXT = new Set([".mp4", ".webm", ".mov", ".m4v", ".ogv"]);
const ALLOWED_MIME =
  /^(image\/(png|jpe?g|webp|gif|avif)|video\/(mp4|webm|quicktime|x-m4v|ogg)|text\/|application\/(pdf|json|xml|zip|vnd\.openxmlformats-officedocument\.\w+|vnd\.oasis\.opendocument\.\w+|rtf))/i;

export interface AttachmentView {
  id: number;
  name: string;
  mime: string;
  size: number;
  phase: string;
  kind: "image" | "video" | "document" | "text";
  excerpt: string;
  createdAt: string;
  url: string;
}

export interface AttachmentContext {
  text: string;
  images: Array<{ name: string; mime: string; dataBase64: string }>;
  videos: Array<{ name: string; mime: string; size: number }>;
  used: number[];
}

function kindOf(record: AttachmentRecord): AttachmentView["kind"] {
  const extension = extname(record.name).toLowerCase();
  if (record.mime.startsWith("image/") || IMAGE_EXT.has(extension)) return "image";
  if (record.mime.startsWith("video/") || VIDEO_EXT.has(extension)) return "video";
  if (TEXT_MIME.test(record.mime) || TEXT_EXT.has(extension)) return "text";
  return "document";
}

function safeName(name: string): string {
  return basename(name).replace(/[^\p{L}\p{N}._ -]+/gu, "_").slice(0, 160) || "arquivo";
}

function extractText(path: string, mime: string, name: string): string {
  const extension = extname(name).toLowerCase();
  try {
    if (TEXT_MIME.test(mime) || TEXT_EXT.has(extension)) {
      const raw = readFileSync(path, "utf8");
      return raw.slice(0, 30_000);
    }
    if (extension === ".pdf") {
      const result = spawnSync("pdftotext", ["-layout", path, "-"], {
        encoding: "utf8",
        timeout: 8_000,
        maxBuffer: 2_000_000,
      });
      if (result.status === 0 && result.stdout) return result.stdout.slice(0, 30_000);
    }
  } catch {
    // extração é melhor esforço
  }
  return "";
}

export class AttachmentService {
  constructor(
    private readonly store: Store,
    private readonly config: AppConfig,
  ) {}

  list(phase?: string): AttachmentView[] {
    const records = this.store.listAttachments(phase);
    return records.map((record) => ({
      id: record.id,
      name: record.name,
      mime: record.mime,
      size: record.size,
      phase: record.phase,
      kind: kindOf(record),
      excerpt: record.text.slice(0, 400),
      createdAt: record.createdAt,
      url: `/api/attachments/${record.id}/content`,
    }));
  }

  async save(file: File, phase: string): Promise<AttachmentView> {
    const maxBytes = this.config.maxUploadMb * 1024 * 1024;
    if (file.size <= 0) throw new Error("Arquivo vazio.");
    if (file.size > maxBytes) {
      throw new Error(`Arquivo acima do limite de ${this.config.maxUploadMb} MB.`);
    }
    const extension = extname(file.name).toLowerCase();
    if (!ALLOWED_MIME.test(file.type || "") && !TEXT_EXT.has(extension) && !DOC_EXT.has(extension) && !IMAGE_EXT.has(extension) && !VIDEO_EXT.has(extension)) {
      throw new Error("Tipo de arquivo não suportado.");
    }
    const safe = safeName(file.name);
    const storedName = `${randomUUID()}${extension}`;
    const target = join(this.config.uploadsDir, storedName);
    await Bun.write(target, file);
    const mime = file.type || "application/octet-stream";
    const text = extractText(target, mime, safe);
    const record = this.store.addAttachment({
      name: safe,
      mime,
      size: file.size,
      phase: phase === "prototype" ? "prototype" : "brainstorm",
      path: target,
      text,
    });
    this.store.addEvent(
      "attachment",
      `Anexo recebido: ${safe}`,
      `${kindOf(record)} de ${(file.size / 1024).toFixed(0)} KB na fase ${record.phase}.`,
    );
    return this.list().find((item) => item.id === record.id)!;
  }

  remove(id: number): boolean {
    const record = this.store.getAttachment(id);
    if (!record) return false;
    try {
      if (existsSync(record.path)) unlinkSync(record.path);
    } catch {
      // arquivo pode já ter sido removido
    }
    this.store.deleteAttachment(id);
    this.store.addEvent("attachment", `Anexo removido: ${record.name}`, "Arquivo e metadados apagados.");
    return true;
  }

  content(id: number): { record: AttachmentRecord; file: Blob } | null {
    const record = this.store.getAttachment(id);
    if (!record || !existsSync(record.path)) return null;
    return { record, file: Bun.file(record.path) };
  }

  buildContext(ids: number[]): AttachmentContext {
    const context: AttachmentContext = { text: "", images: [], videos: [], used: [] };
    let imageBytes = 0;
    const textParts: string[] = [];
    for (const id of ids.slice(0, 12)) {
      const record = this.store.getAttachment(id);
      if (!record) continue;
      const kind = kindOf(record);
      context.used.push(id);
      if (kind === "image" && imageBytes < 8 * 1024 * 1024) {
        try {
          const base64 = readFileSync(record.path).toString("base64");
          imageBytes += base64.length;
          context.images.push({ name: record.name, mime: record.mime, dataBase64: base64 });
        } catch {
          // imagem ilegível é ignorada
        }
      } else if (kind === "video") {
        context.videos.push({ name: record.name, mime: record.mime, size: record.size });
      } else if (record.text) {
        textParts.push(`Arquivo ${record.name}:\n${record.text}`);
      } else {
        textParts.push(`Arquivo ${record.name} anexado (${record.mime}, ${record.size} bytes); conteúdo não extraído.`);
      }
    }
    context.text = textParts.join("\n\n").slice(0, 60_000);
    return context;
  }
}
