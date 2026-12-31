# Document extraction resource limits

Knowledge Studio uses one concurrent extraction slot per app process (no queue). Admission happens before multipart buffering. Uploads are limited to 12 MiB including multipart overhead, with a 60-second receive deadline; a busy server responds with HTTP 429 and Retry-After. 

The disposable Node parser subprocess receives only the selected file, filename and MIME type over IPC. It does not inherit application environment variables such as database credentials or model/API keys. It has a 15-second wall-time limit, a 128 MiB V8 old-space limit, and on Linux the parent samples RSS every 100 ms and kills the child above 256 MiB. Slots remain reserved until the child exits. Disconnects cancel parsing. PDF documents exceeding 200 pages are rejected before text extraction. DOCX entries are streamed through the same JSZip implementation used by Mammoth, with a 48 MiB aggregate actual expanded-byte cap and 2,048 entry limit. Text output remains capped at 120,000 characters.

RSS monitoring is a sampled safety guard, not a hard OS memory quota or a filesystem/network sandbox. The V8 heap cap does not cover external allocations; for stronger isolation in public production, use a separately memory-limited container/process service and appropriate OS resource controls. Limits are per app replica. The Linux RSS guard is not available on non-Linux hosts. No document contents or parser diagnostics are logged by the worker.

For oversized documents, split them or upload authorized plain text. Unreadable/encrypted files are rejected with an actionable error. No paid provider calls are made by document extraction.
