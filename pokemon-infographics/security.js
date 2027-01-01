/* ==========================================================================
   Security middleware - headers, rate limiting, CSRF fetch-site checks.

   Hand-rolled on purpose: the whole file is small enough to audit in one
   sitting and adds no dependencies to the supply chain.

   - securityHeaders: hardens every response (nosniff, framing, referrer,
     permissions, HSTS behind https, a CSP scoped to what the app loads).
   - rateLimit: in-memory per-IP sliding window. Enough for a single Node
     process; swap for a shared store if the app ever scales horizontally.
   - sameSiteGuard: blocks cross-site *state-changing* requests using the
     Sec-Fetch-Site header. Non-browser clients that send no header are
     allowed through (they are not subject to ambient-credential CSRF).
   ========================================================================== */

// Everything the app legitimately loads: its own origin, Google Fonts,
// PokeAPI sprites on GitHub raw, and websocket upgrades to itself.
const CSP = [
  "default-src 'self'",
  // 'unsafe-inline' is required by the legacy EJS pages' inline scripts and
  // React's inline styles; moving those to external files would let this
  // tighten to nonces later.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: https://raw.githubusercontent.com https://*.githubusercontent.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const isSecureRequest = (req) => {
  if (req.secure) return true;
  // Behind a proxy (Vercel, nginx) Express only knows https if trust proxy
  // is on; fall back to the header so HSTS is not missed there.
  const forwarded = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  return forwarded === "https";
};

const securityHeaders = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  );
  res.setHeader("Content-Security-Policy", CSP);

  if (isSecureRequest(req)) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }

  next();
};

/* --------------------------------------------------------- rate limiting */

// Fixed-window counter per key (IP). Simple, dependency-free, and good
// enough to stop brute force and upstream-proxy abuse on one process.
const createTracker = ({ windowMs = 60_000, max = 120 } = {}) => {
  const buckets = new Map(); // key -> { count, resetAt }

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  if (sweep.unref) sweep.unref();

  return {
    // Returns { allowed, retryAfterMs }.
    check(key) {
      const now = Date.now();
      let bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }

      bucket.count += 1;

      if (bucket.count > max) {
        return { allowed: false, retryAfterMs: bucket.resetAt - now };
      }
      return { allowed: true };
    },
    // For socket.io: consume nothing, just look.
    peek(key) {
      const bucket = buckets.get(key);
      return bucket && bucket.resetAt > Date.now() ? bucket.count : 0;
    },
  };
};

const rateLimit = (tracker, { message = "Too many requests, slow down." } = {}) =>
  (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const { allowed, retryAfterMs } = tracker.check(key);

    if (!allowed) {
      res.setHeader("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
      return res.status(429).json({ message });
    }

    return next();
  };

/* ------------------------------------------------------ CSRF (fetch site) */

// Applies to state-changing requests. Browsers label every fetch/navigation
// with Sec-Fetch-Site; a cross-site one here is a CSRF attempt. Requests
// without the header (curl, tests, old browsers) pass: they do not carry the
// victim's ambient credentials automatically.
const sameSiteGuard = (req, res, next) => {
  const site = req.headers["sec-fetch-site"];
  const isApi = req.baseUrl === "/api" || req.path.startsWith("/api");

  if (site && site !== "same-origin" && site !== "none") {
    if (isApi) return res.status(403).json({ message: "Cross-site request blocked." });
    return res
      .status(403)
      .render("error", { message: "Cross-site request blocked." });
  }

  return next();
};

module.exports = {
  securityHeaders,
  createTracker,
  rateLimit,
  sameSiteGuard,
  isSecureRequest,
};
