import { createServer } from "node:http";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const { STITCH_TEST_CLIENT_ID: clientId, STITCH_TEST_CLIENT_SECRET: clientSecret,
  STITCH_SANDBOX_PASSWORD: password, STITCH_WEBHOOK_SECRET: webhookSecret } = process.env;
const publicUrl = URL.canParse(process.env.RENDER_EXTERNAL_URL ?? "")
  ? new URL(process.env.RENDER_EXTERNAL_URL) : null;
const origin = publicUrl?.protocol === "https:" ? publicUrl.origin : null;
const amount = 100;
const referencePattern = /^HGO-test-[0-9a-f-]{36}$/;
const provider = "https://express.stitch.money";

function same(left, right) {
  const hash = value => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(left), hash(right));
}

function reply(res, status, message, form = "") {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>HGO Stitch sandbox</title><h1>HGO Stitch sandbox</h1><p>${message}</p>${form}</html>`);
}

class StitchRequestError extends Error {}

async function api(path, body, token) {
  const operation = path.endsWith("/token") ? "Test credential check"
    : path.endsWith("/payment-links") ? "Create payment link" : "Check payment status";
  let response;
  try {
    response = await fetch(provider + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      headers: { ...(body && { "Content-Type": "application/json" }),
        ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new StitchRequestError(`${operation}: could not connect to Stitch.`);
  }
  if (!response.ok) {
    const kind = response.headers.get("content-type")?.split(";")[0] === "application/json" ? "JSON" : "non-JSON";
    const edgeId = response.headers.get("cf-ray") ?? "";
    const trace = /^[0-9a-f]{8,32}-[A-Z]{3}$/.test(edgeId) ? ` Edge reference: ${edgeId}.` : "";
    throw new StitchRequestError(`${operation}: Stitch returned HTTP ${response.status} (${kind}).${trace}`);
  }
  const result = await response.json().catch(() => null);
  if (result?.success !== true) throw new StitchRequestError(`${operation}: unexpected response from Stitch.`);
  return result.data;
}

async function getToken() {
  const data = await api("/api/v1/token", { clientId, clientSecret, scope: "client_paymentrequest" });
  if (!data?.accessToken) throw new StitchRequestError("Test credential check: Stitch did not return a token.");
  return data.accessToken;
}

async function webhook(req, res) {
  if (!webhookSecret?.startsWith("whsec_")) return reply(res, 503, "Webhook secret is missing.");
  const id = req.headers["svix-id"];
  const timestamp = req.headers["svix-timestamp"];
  const signatures = req.headers["svix-signature"];
  if (!id || !/^\d+$/.test(timestamp ?? "") || !signatures ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return reply(res, 400, "Invalid webhook headers.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) return reply(res, 413, "Webhook body too large.");
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const expected = createHmac("sha256", Buffer.from(webhookSecret.slice(6), "base64"))
    .update(`${id}.${timestamp}.`).update(body).digest("base64");
  if (!signatures.split(/\s+/).some(signature => same(signature, `v1,${expected}`))) {
    return reply(res, 400, "Invalid webhook signature.");
  }
  let event;
  try { event = JSON.parse(body.toString("utf8")); }
  catch { return reply(res, 400, "Invalid webhook payload."); }
  if (event?.status === "PAID" && event.type === "LINK" && event.amount === amount &&
      typeof event.linkId === "string" && typeof event.id === "string") {
    const { payment } = await api(`/api/v1/payment/${encodeURIComponent(event.id)}`, null, await getToken());
    if (payment?.id === event.id && payment.status === "PAID" && payment.type === "LINK" &&
        payment.amount === amount && referencePattern.test(payment.merchantReference ?? "")) {
      console.info("Verified HGO sandbox payment.paid webhook");
    }
  }
  res.writeHead(204).end();
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/health") return reply(res, 200, "Service is running.");
    if (!clientId?.startsWith("test-") || !clientSecret || !origin?.startsWith("https://") || !password) {
      return reply(res, 503, "Configure the Stitch Express test credentials and sandbox password.");
    }
    if (req.method === "POST" && url.pathname === "/api/stitch/webhook") return await webhook(req, res);
    if (!same(req.headers.authorization ?? "", `Basic ${Buffer.from(`hgo:${password}`).toString("base64")}`)) {
      res.setHeader("WWW-Authenticate", 'Basic realm="HGO Stitch sandbox"');
      return reply(res, 401, "Sign in to the sandbox.");
    }
    if (req.method === "GET" && url.pathname === "/") {
      return reply(res, 200, "Create a R1.00 Stitch Express test checkout.",
        '<form method="post" action="/checkout"><button>Create test payment</button></form>');
    }
    if (req.method === "POST" && url.pathname === "/checkout") {
      const referer = req.headers.referer;
      const requestOrigin = req.headers.origin ??
        (referer && URL.canParse(referer) ? new URL(referer).origin : null);
      if (requestOrigin !== origin) return reply(res, 403, "Invalid request origin.");
      const { payment } = await api("/api/v1/payment-links", {
        amount, payerName: "HGO Test Customer", merchantReference: `HGO-test-${randomUUID()}`,
      }, await getToken());
      if (!URL.canParse(payment?.link ?? "")) {
        throw new StitchRequestError("Create payment link: Stitch did not return a valid checkout URL.");
      }
      const checkout = new URL(payment.link);
      if (checkout.origin !== provider || checkout.username || checkout.password) {
        throw new StitchRequestError("Create payment link: checkout host did not match the Stitch Express API reference.");
      }
      checkout.searchParams.set("redirect_url", new URL("/api/stitch/callback", origin).href);
      return res.writeHead(303, { Location: checkout.href, "Cache-Control": "no-store" }).end();
    }
    if (req.method === "GET" && url.pathname === "/api/stitch/callback") {
      const id = url.searchParams.get("payment_id");
      const reference = url.searchParams.get("reference");
      if (!id || !referencePattern.test(reference ?? "")) {
        return reply(res, 200, "Checkout returned without a confirmed payment.");
      }
      const { payment } = await api(`/api/v1/payment/${encodeURIComponent(id)}`, null, await getToken());
      const paid = payment?.id === id && payment.merchantReference === reference &&
        payment.amount === amount && payment.type === "LINK" && payment.status === "PAID";
      return reply(res, 200, paid ? "Stitch confirmed your R1.00 test payment." : "Test payment hasn’t been confirmed.");
    }
    return reply(res, 404, "Page not found.");
  } catch (error) {
    if (error instanceof StitchRequestError) return reply(res, 502, error.message);
    return reply(res, 502, "Unable to verify the Stitch request. Try again.");
  }
}).listen(Number(process.env.PORT || 10000), "0.0.0.0");
