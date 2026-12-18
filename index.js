const express = require("express");
const cors = require("cors");
const compression = require("compression");
const route = require("./src/router/route");
const { createRateLimiter } = require("./src/helper/rateLimiter");
const cacheMiddleware = require("./src/helper/cacheMiddleware");
const mangaRoutes = require("./komiku/routes/manga");
const authRoutes = require("./src/router/authRoute");
const accountRoutes = require("./src/router/accountRoute");

const app = express();
const path = require("path");

app.set("trust proxy", 1);
app.set("query parser", "simple");
app.disable("x-powered-by");

const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors(
    allowedOrigins.length > 0
      ? { origin: allowedOrigins }
      : undefined
  )
);
app.use(compression());
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https: data:; connect-src 'self'; frame-src https:; media-src 'self' https: blob:"
  );
  next();
});
app.use(express.static(path.join(__dirname, "public"), { index: "index.html" }));
app.use(createRateLimiter());
app.use(
  "/api/v1/proxy-image",
  createRateLimiter({
    maxRequests: Number(process.env.PROXY_RATE_LIMIT_MAX || 90),
  })
);
app.use(
  "/api/auth",
  createRateLimiter({ maxRequests: Number(process.env.AUTH_RATE_LIMIT_MAX || 30) }),
  authRoutes
);
app.use("/api/account", accountRoutes);
app.use(
  "/api/manga",
  cacheMiddleware(300),
  mangaRoutes
);
app.use(route);

// Global error handler
app.use((err, req, res, next) => {
  console.error("[GlobalError]", err.stack || err.message);
  if (!res.headersSent) {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
      ? err.status
      : 500;
    res.status(status).json({
      status: false,
      message: status < 500 ? err.message : status === err.status ? err.message : "Internal server error",
      data: null,
    });
  }
});

// 404 fallback
app.all("*", (req, res) => {
  res.status(404).json({
    status: false,
    message: "Not Found",
    data: null,
  });
});

const port = process.env.SERVER_PORT || process.env.PORT || 8000;

if (require.main === module) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`YLnime API running on port ${port}`);
  });
}

module.exports = app;
