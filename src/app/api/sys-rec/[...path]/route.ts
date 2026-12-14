import "server-only";
import { NextRequest, NextResponse } from "next/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

function getInternalUrl(): string | undefined {
  return process.env.UMAMI_INTERNAL_URL?.replace(/\/+$/, "");
}

function buildForwardHeaders(
  request: NextRequest,
  includeContentType: boolean
): HeadersInit {
  const headers: Record<string, string> = {
    "User-Agent": request.headers.get("User-Agent") ?? "",
    ...(request.headers.get("x-umami-cache") ? { "x-umami-cache": request.headers.get("x-umami-cache") as string } : {}),
    "X-Forwarded-For":
      request.headers.get("x-forwarded-for") ??
      request.headers.get("x-real-ip") ??
      "",
  };

  if (includeContentType) {
    headers["Content-Type"] =
      request.headers.get("Content-Type") ?? "application/json";
  }

  return headers;
}

async function readBodyWithLimit(
  request: NextRequest,
  maxBytes: number
): Promise<Uint8Array | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return null;
    }
  }

  if (!request.body) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const internalUrl = getInternalUrl();

  if (path.length === 1 && path[0] === "recorder.js") {
    if (!internalUrl) {
      return new NextResponse("", {
        status: 200,
        headers: { "Content-Type": "application/javascript" },
      });
    }

    try {
      const res = await fetch(`${internalUrl}/recorder.js`, {
        headers: buildForwardHeaders(request, false),
        next: { revalidate: 3600 },
      });
      const text = await res.text();
      return new NextResponse(text, {
        status: res.ok ? 200 : res.status,
        headers: {
          "Content-Type": "application/javascript",
          "Cache-Control": "public, max-age=3600",
        },
      });
    } catch {
      return new NextResponse("// analytics unavailable", {
        status: 200,
        headers: { "Content-Type": "application/javascript" },
      });
    }
  }

  if (
    path.length === 4 &&
    path[0] === "api" &&
    path[1] === "websites" &&
    UUID_RE.test(path[2]) &&
    path[3] === "recorder"
  ) {
    if (!internalUrl) {
      return NextResponse.json({ enabled: false });
    }

    try {
      const res = await fetch(
        `${internalUrl}/api/websites/${path[2]}/recorder`,
        {
          method: "GET",
          headers: buildForwardHeaders(request, false),
          cache: "no-store",
        }
      );
      return new NextResponse(res.body, {
        status: res.status,
        headers: {
          "Content-Type":
            res.headers.get("Content-Type") ?? "application/json",
        },
      });
    } catch {
      return NextResponse.json({ enabled: false });
    }
  }

  return new NextResponse(null, { status: 404 });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;

  if (!(path.length === 2 && path[0] === "api" && path[1] === "record")) {
    return new NextResponse(null, { status: 404 });
  }

  const bodyBytes = await readBodyWithLimit(request, MAX_BODY_BYTES);
  if (bodyBytes === null) {
    return new NextResponse("Payload Too Large", { status: 413 });
  }

  const internalUrl = getInternalUrl();
  if (!internalUrl) {
    return NextResponse.json({ ok: true });
  }

  try {
    const res = await fetch(`${internalUrl}/api/record`, {
      method: "POST",
      headers: buildForwardHeaders(request, true),
      body: Buffer.from(bodyBytes),
    });
    const contentType = res.headers.get("Content-Type");
    return new NextResponse(res.body, {
      status: res.status,
      headers: contentType ? { "Content-Type": contentType } : undefined,
    });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
