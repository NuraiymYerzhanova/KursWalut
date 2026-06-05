// __tests__/api.test.js
// Unit tests using Jest + Supertest.
// Tests cover: auth (register/login), protected routes, and full CRUD on transactions.

// Use a separate test DB so we never pollute the real database
process.env.DB_PATH      = "./test_database.sqlite";
process.env.JWT_SECRET   = "test_secret_key";
process.env.MOCK_PAYMENT_API_URL = "http://localhost:3000/api/mock-payment";

const request   = require("supertest");
const path      = require("path");
const fs        = require("fs");
const { app, startServer } = require("../server");
const { createDb } = require("../db");

// ─── Shared test state ────────────────────────────────────────────────────────
let authToken      = "";   // JWT received after login
let transactionId  = null; // ID of a transaction we create during tests

// ─── Setup: boot the server (initializes DB) before tests run ────────────────
beforeAll(async () => {
  await startServer();
});

// ─── Teardown: remove the test database file after all tests ─────────────────
afterAll((done) => {
  const db = app.locals.db;
  if (db) {
    db.close(() => {
      const testDbPath = path.resolve("./test_database.sqlite");
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      done();
    });
  } else {
    done();
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// AUTH — REGISTER
// ══════════════════════════════════════════════════════════════════════════════

describe("POST /api/auth/register", () => {
  it("should register a new user and return 201", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "testuser", password: "password123" });

    expect(res.statusCode).toBe(201);
    expect(res.body.message).toBe("User registered successfully.");
    expect(res.body.userId).toBeDefined();
  });

  it("should return 400 if username is already taken", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "testuser", password: "password123" });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/already exists/i);
  });

  it("should return 400 if password field is missing", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "onlyusername" });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it("should return 400 if password is shorter than 6 characters", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ username: "shortpwuser", password: "123" });

    expect(res.statusCode).toBe(400);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// AUTH — LOGIN
// ══════════════════════════════════════════════════════════════════════════════

describe("POST /api/auth/login", () => {
  it("should login successfully and return a JWT token", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "testuser", password: "password123" });

    expect(res.statusCode).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(typeof res.body.token).toBe("string");

    authToken = res.body.token; // Save for all subsequent protected-route tests
  });

  it("should return 401 for wrong password", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "testuser", password: "wrongpassword" });

    expect(res.statusCode).toBe(401);
  });

  it("should return 401 for non-existent username", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "nobody", password: "password123" });

    expect(res.statusCode).toBe(401);
  });

  it("should return 400 if fields are missing", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ username: "testuser" }); // No password

    expect(res.statusCode).toBe(400);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// JWT MIDDLEWARE
// ══════════════════════════════════════════════════════════════════════════════

describe("JWT Middleware protection", () => {
  it("should return 401 when no token is provided", async () => {
    const res = await request(app).get("/api/exchange/transactions");
    expect(res.statusCode).toBe(401);
  });

  it("should return 403 when an invalid token is provided", async () => {
    const res = await request(app)
      .get("/api/exchange/transactions")
      .set("Authorization", "Bearer this.is.a.fake.token");

    expect(res.statusCode).toBe(403);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// EXCHANGE RATES (public)
// ══════════════════════════════════════════════════════════════════════════════

describe("GET /api/exchange/rates", () => {
  it("should return exchange rates without a token (public route)", async () => {
    const res = await request(app).get("/api/exchange/rates");

    // NBP API may be unavailable in some network environments — accept 200 or 500
    expect([200, 500]).toContain(res.statusCode);

    if (res.statusCode === 200) {
      expect(res.body.rates).toBeDefined();
      expect(Array.isArray(res.body.rates)).toBe(true);
      expect(res.body.rates.length).toBeGreaterThan(0);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// TRANSACTIONS — CREATE (POST)
// ══════════════════════════════════════════════════════════════════════════════

describe("POST /api/exchange/transactions", () => {
  it("should create a transaction when authenticated", async () => {
    const res = await request(app)
      .post("/api/exchange/transactions")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ currency: "USD", amount: 100, rate: 3.95 });

    expect(res.statusCode).toBe(201);
    expect(res.body.transaction).toBeDefined();
    expect(res.body.transaction.currency).toBe("USD");
    expect(res.body.transaction.total_pln).toBeCloseTo(395.0, 1);

    transactionId = res.body.transaction.id; // Save for update/delete tests
  });

  it("should return 400 if required fields are missing", async () => {
    const res = await request(app)
      .post("/api/exchange/transactions")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ currency: "EUR" }); // Missing amount and rate

    expect(res.statusCode).toBe(400);
  });

  it("should return 400 if amount is a negative number", async () => {
    const res = await request(app)
      .post("/api/exchange/transactions")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ currency: "EUR", amount: -50, rate: 4.25 });

    expect(res.statusCode).toBe(400);
  });

  it("should return 401 without a token", async () => {
    const res = await request(app)
      .post("/api/exchange/transactions")
      .send({ currency: "USD", amount: 50, rate: 3.95 });

    expect(res.statusCode).toBe(401);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// TRANSACTIONS — READ (GET)
// ══════════════════════════════════════════════════════════════════════════════

describe("GET /api/exchange/transactions", () => {
  it("should return the logged-in user's transactions", async () => {
    const res = await request(app)
      .get("/api/exchange/transactions")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body.transactions)).toBe(true);
    expect(res.body.transactions.length).toBeGreaterThan(0);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// TRANSACTIONS — UPDATE (PUT)
// ══════════════════════════════════════════════════════════════════════════════

describe("PUT /api/exchange/transactions/:id", () => {
  it("should update the transaction amount and recalculate total_pln", async () => {
    const res = await request(app)
      .put(`/api/exchange/transactions/${transactionId}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ amount: 200 });

    expect(res.statusCode).toBe(200);
    expect(res.body.transaction.amount).toBe(200);
    expect(res.body.transaction.total_pln).toBeCloseTo(790.0, 1);
  });

  it("should return 404 for a non-existent transaction ID", async () => {
    const res = await request(app)
      .put("/api/exchange/transactions/99999")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ amount: 50 });

    expect(res.statusCode).toBe(404);
  });

  it("should return 400 for an invalid (negative) amount", async () => {
    const res = await request(app)
      .put(`/api/exchange/transactions/${transactionId}`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ amount: -10 });

    expect(res.statusCode).toBe(400);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// TRANSACTIONS — DELETE (DELETE)
// ══════════════════════════════════════════════════════════════════════════════

describe("DELETE /api/exchange/transactions/:id", () => {
  it("should delete the transaction and return 200", async () => {
    const res = await request(app)
      .delete(`/api/exchange/transactions/${transactionId}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toMatch(/deleted/i);
  });

  it("should return 404 when trying to delete an already-deleted transaction", async () => {
    const res = await request(app)
      .delete(`/api/exchange/transactions/${transactionId}`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.statusCode).toBe(404);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// 404 CATCH-ALL
// ══════════════════════════════════════════════════════════════════════════════

describe("Unknown API routes", () => {
  it("should return 404 for unrecognised /api routes", async () => {
    const res = await request(app).get("/api/doesnotexist");
    expect(res.statusCode).toBe(404);
  });
});
