import mammoth from "mammoth";
import { extractText } from "unpdf";

export class UnsupportedResumeError extends Error {
  constructor(mimeType: string) {
    super(`Cannot extract text from ${mimeType}`);
    this.name = "UnsupportedResumeError";
  }
}

/** Plain text of a PDF, DOCX or TXT resume, with whitespace tidied for the LLM. */
export async function extractResumeText(content: Buffer, mimeType: string): Promise<string> {
  let text: string;
  switch (mimeType) {
    case "application/pdf":
      text = (await extractText(new Uint8Array(content), { mergePages: true })).text;
      break;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      text = (await mammoth.extractRawText({ buffer: content })).value;
      break;
    case "text/plain":
      text = content.toString("utf8");
      break;
    default:
      throw new UnsupportedResumeError(mimeType);
  }
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
