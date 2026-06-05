// server.js - Main entry point
// Sets up Express, initializes SQLite DB (via sql.js), configures Swagger, and mounts routes.

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const swaggerJsdoc = require("swagger-jsdoc");
const swaggerUi = require("swagger-ui-express");

const { createDb } = require("./db");
const authRoutes = require("./routes/auth");
const exchangeRoutes = require("./routes/exchange");

const app = express();
const PORT = process.env.PORT || 3000;

// ─── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Serve the frontend folder as static files
app.use(express.static(path.join(__dirname, "../frontend")));

// ─── Swagger / OpenAPI Documentation ──────────────────────────────────────────
const swaggerOptions = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Currency Exchange API",
      version: "1.0.0",
      description:
        "A REST API for currency exchange using NBP rates. University project - REST-oriented Web Services.",
    },
    servers: [{ url: `http://localhost:${PORT}` }],
    // Define the Bearer token security scheme used across protected routes
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },
    },
  },
  // Tell swagger-jsdoc where to find JSDoc annotations
  apis: ["./routes/*.js"],
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);
app.use("/api/exchange", exchangeRoutes);

// ─── Mock PayU Payment Endpoint ───────────────────────────────────────────────
// This simulates a real payment gateway response for demonstration purposes.
// In production you would replace this with actual PayU API calls.
app.post("/api/mock-payment", (req, res) => {
  const { amount, currency, orderId } = req.body;

  if (!amount || !currency || !orderId) {
    return res.status(400).json({ error: "amount, currency, and orderId are required." });
  }

  // Simulate a successful payment response
  return res.status(200).json({
    status: "SUCCESS",
    paymentId: `PAYU-${Date.now()}`,
    orderId,
    amount,
    currency,
    message: "Mock payment processed successfully.",
  });
});

// ─── 404 Catch-all for unknown API routes ─────────────────────────────────────
app.use("/api/*", (req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error("💥 Unhandled error:", err.stack);
  res.status(500).json({ error: "Internal server error." });
});

// ─── DB Init + Start Server ───────────────────────────────────────────────────
// createDb() is async (sql.js uses WebAssembly), so we await it before
// starting the HTTP server. The db object is shared via app.locals.

const DB_PATH = process.env.DB_PATH || "./database.sqlite";

async function startServer() {
  const db = await createDb(DB_PATH);
  app.locals.db = db; // Make db available in all route handlers via req.app.locals.db

  console.log("✅ Connected to SQLite database (sql.js).");

  if (require.main === module) {
    app.listen(PORT, () => {
      console.log(`🚀 Server running at http://localhost:${PORT}`);
      console.log(`📄 Swagger docs at http://localhost:${PORT}/api-docs`);
    });
  }
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

module.exports = { app, startServer };
