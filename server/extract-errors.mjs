export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_EXTRACTED_TEXT = 120000;
export class ExtractionError extends Error {
 constructor(message,status=400){super(message);this.status=status;}
}
