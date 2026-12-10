import http from "node:http"
import https from "node:https"
import { URL } from "node:url"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const FALLBACK_ORIGINS = [
  "https://foodsaas-backend-aoyrcg-07c13e-151-243-3-122.sslip.io",
  "https://foodsaasbackend-z8fd2mne.b4a.run",
  "https://foodsaas-backend-aoyrcg-0e6a59-151-243-3-122.traefik.me",
]

const HOP_BY_HOP = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "origin",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
])

function stripSlash(value) {
  return String(value || "").replace(/\/$/, "")
}

function originFromPublicApiUrl(value) {
  if (!value || value.startsWith("/")) return ""
  if (/localhost|127\.0\.0\.1/i.test(value)) return ""
  try {
    const url = new URL(value)
    return `${url.protocol}//${url.host}`
  } catch {
    return ""
  }
}

function backendOrigins() {
  const origins = [
    process.env.BACKEND_ORIGIN,
    originFromPublicApiUrl(process.env.NEXT_PUBLIC_API_URL),
    ...FALLBACK_ORIGINS,
  ]
    .map(stripSlash)
    .filter(Boolean)

  return [...new Set(origins)]
}

function isDeadUpstream(upstream) {
  if (!upstream || upstream.status >= 500) return true
  const body = upstream.body?.toString("utf8") || ""
  if (
    upstream.status === 404 &&
    (body.trim() === "not found" ||
      body.includes("DEPLOYMENT_NOT_FOUND") ||
      body.includes("x-cache") ||
      !body.trim().startsWith("{"))
  ) {
    return true
  }
  return false
}

function proxyRequest(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const lib = parsed.protocol === "http:" ? http : https
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === "http:" ? 80 : 443),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks = []
        res.on("data", (chunk) => chunks.push(chunk))
        res.on("end", () =>
          resolve({
            status: res.statusCode || 502,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        )
      }
    )
    req.on("error", reject)
    if (body && body.length) req.write(body)
    req.end()
  })
}

function toResponse(upstream) {
  const outHeaders = new Headers()
  const contentType = upstream.headers["content-type"]
  if (contentType) outHeaders.set("content-type", contentType)

  return new Response(upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  })
}

async function proxy(request, context) {
  const { path } = await context.params
  const pathStr = Array.isArray(path) ? path.join("/") : path || ""
  const search = new URL(request.url).search

  const headers = {}
  for (const [key, value] of request.headers.entries()) {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers[key] = value
    }
  }

  const method = request.method.toUpperCase()
  const hasBody = !["GET", "HEAD"].includes(method)
  const body = hasBody ? Buffer.from(await request.arrayBuffer()) : undefined
  if (body?.length) {
    headers["content-length"] = String(body.length)
  }

  let lastError = null
  for (const origin of backendOrigins()) {
    const target = `${origin}/api/${pathStr}${search}`
    try {
      const upstream = await proxyRequest(target, { method, headers, body })
      if (isDeadUpstream(upstream)) {
        lastError = new Error(`${origin} returned ${upstream.status}`)
        continue
      }
      return toResponse(upstream)
    } catch (error) {
      lastError = error
    }
  }

  console.error("Backend proxy error:", lastError)
  return Response.json(
    {
      status: 502,
      error:
        "Unable to reach the API server. The Dokploy/Traefik host returned 502 — the Node container is not running.",
    },
    { status: 502 }
  )
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const PATCH = proxy
export const DELETE = proxy
export const OPTIONS = proxy
