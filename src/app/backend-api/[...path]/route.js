import http from "node:http"
import https from "node:https"
import { URL } from "node:url"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const BACKEND_ORIGIN =
  process.env.BACKEND_ORIGIN ||
  "https://foodsaas-backend-aoyrcg-0e6a59-151-243-3-122.traefik.me"

const HOP_BY_HOP = new Set([
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
])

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

async function proxy(request, context) {
  const { path } = await context.params
  const pathStr = Array.isArray(path) ? path.join("/") : path || ""
  const search = new URL(request.url).search
  const target = `${BACKEND_ORIGIN.replace(/\/$/, "")}/api/${pathStr}${search}`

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

  try {
    const upstream = await proxyRequest(target, { method, headers, body })
    const outHeaders = new Headers()
    const contentType = upstream.headers["content-type"]
    if (contentType) outHeaders.set("content-type", contentType)

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    })
  } catch (error) {
    console.error("Backend proxy error:", error)
    return Response.json(
      { status: 502, error: "Unable to reach the API server." },
      { status: 502 }
    )
  }
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const PATCH = proxy
export const DELETE = proxy
export const OPTIONS = proxy
