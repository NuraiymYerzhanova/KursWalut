// routes/exchange.js
// All currency exchange endpoints:
//   GET    /api/exchange/rates              — Fetch live rates from NBP API (public)
//   GET    /api/exchange/transactions       — Get current user's transactions (protected)
//   POST   /api/exchange/transactions       — Create a new transaction (protected)
//   PUT    /api/exchange/transactions/:id   — Update a transaction's amount (protected)
//   DELETE /api/exchange/transactions/:id   — Delete a transaction (protected)
//   POST   /api/exchange/pay                — Mock PayU payment (protected)

const express = require("express");
const axios = require("axios");
const authenticateToken = require("../middleware/authMiddleware");

const router = express.Router();

function getDb(req) {
  return req.app.locals.db;
}

// ─── Tags for Swagger grouping ─────────────────────────────────────────────────

/**
 * @swagger
 * tags:
 *   - name: Exchange Rates
 *     description: Live exchange rates from NBP (National Bank of Poland)
 *   - name: Transactions
 *     description: CRUD operations on currency exchange transactions
 *   - name: Payment
 *     description: Mock PayU payment integration
 */

// ─── GET /api/exchange/rates ───────────────────────────────────────────────────
// Public endpoint — no auth required. Calls the real NBP API.

/**
 * @swagger
 * /api/exchange/rates:
 *   get:
 *     summary: Get current exchange rates from NBP
 *     tags: [Exchange Rates]
 *     responses:
 *       200:
 *         description: List of exchange rates
 *       500:
 *         description: Failed to fetch rates from NBP
 */
router.get("/rates", async (req, res) => {
  try {
    const NBP_URL = process.env.NBP_API_URL || "https://api.nbp.pl/api/exchangerates/tables/A/?format=json";

    // Call the NBP external API
    const response = await axios.get(NBP_URL, {
      headers: { Accept: "application/json" },
      timeout: 8000, // 8-second timeout to avoid hanging
    });

    // NBP returns an array of tables; Table A has the standard rates
    const table = response.data[0];

    return res.status(200).json({
      table: table.table,
      effectiveDate: table.effectiveDate,
      rates: table.rates, // Array of { currency, code, mid }
    });
  } catch (err) {
    console.error("NBP API error:", err.message);
    return res.status(500).json({ error: "Failed to fetch exchange rates from NBP API." });
  }
});

// ─── GET /api/exchange/transactions ───────────────────────────────────────────
// Returns only the transactions belonging to the logged-in user.

/**
 * @swagger
 * /api/exchange/transactions:
 *   get:
 *     summary: Get all transactions for the logged-in user
 *     tags: [Transactions]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of user's transactions
 *       401:
 *         description: No token provided
 *       403:
 *         description: Invalid token
 *       500:
 *         description: Database error
 */
router.get("/transactions", authenticateToken, (req, res) => {
  const db = getDb(req);

  // req.user.id is set by authMiddleware after decoding the JWT
  const sql = "SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC";
  db.all(sql, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: "Database error." });
    return res.status(200).json({ transactions: rows });
  });
});

// ─── POST /api/exchange/transactions ──────────────────────────────────────────
// Creates a new transaction and optionally calls the mock payment API.

/**
 * @swagger
 * /api/exchange/transactions:
 *   post:
 *     summary: Create a new currency exchange transaction
 *     tags: [Transactions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currency, amount, rate]
 *             properties:
 *               currency:
 *                 type: string
 *                 example: USD
 *               amount:
 *                 type: number
 *                 example: 100
 *               rate:
 *                 type: number
 *                 example: 3.95
 *     responses:
 *       201:
 *         description: Transaction created
 *       400:
 *         description: Missing or invalid fields
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.post("/transactions", authenticateToken, async (req, res) => {
  const db = getDb(req);
  const { currency, amount, rate } = req.body;

  // 400: All three fields are required
  if (!currency || amount === undefined || rate === undefined) {
    return res.status(400).json({ error: "currency, amount, and rate are required." });
  }

  // 400: Amount and rate must be positive numbers
  if (typeof amount !== "number" || amount <= 0) {
    return res.status(400).json({ error: "amount must be a positive number." });
  }
  if (typeof rate !== "number" || rate <= 0) {
    return res.status(400).json({ error: "rate must be a positive number." });
  }

  // Calculate the PLN equivalent
  const total_pln = parseFloat((amount * rate).toFixed(4));

  // ── Step 1: Call the mock PayU payment API ───────────────────────────────
  try {
    const paymentPayload = {
      orderId: `ORD-${Date.now()}`,
      amount: total_pln,
      currency: "PLN",
    };

    const paymentUrl = process.env.MOCK_PAYMENT_API_URL || "http://localhost:3000/api/mock-payment";
    const paymentResponse = await axios.post(paymentUrl, paymentPayload, { timeout: 5000 });

    if (paymentResponse.data.status !== "SUCCESS") {
      return res.status(500).json({ error: "Payment processing failed." });
    }
  } catch (paymentErr) {
    console.error("Mock payment error:", paymentErr.message);
    // In a real app you'd handle this more carefully; here we just log and continue
  }

  // ── Step 2: Save transaction to SQLite ───────────────────────────────────
  const sql = `
    INSERT INTO transactions (user_id, currency, amount, rate, total_pln)
    VALUES (?, ?, ?, ?, ?)
  `;
  db.run(sql, [req.user.id, currency.toUpperCase(), amount, rate, total_pln], function (err) {
    if (err) return res.status(500).json({ error: "Failed to save transaction." });

    return res.status(201).json({
      message: "Transaction created successfully.",
      transaction: {
        id: this.lastID,
        user_id: req.user.id,
        currency: currency.toUpperCase(),
        amount,
        rate,
        total_pln,
      },
    });
  });
});

// ─── PUT /api/exchange/transactions/:id ───────────────────────────────────────
// Updates the amount (and recalculates total_pln) for a specific transaction.

/**
 * @swagger
 * /api/exchange/transactions/{id}:
 *   put:
 *     summary: Update a transaction's amount
 *     tags: [Transactions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Transaction ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [amount]
 *             properties:
 *               amount:
 *                 type: number
 *                 example: 200
 *     responses:
 *       200:
 *         description: Transaction updated
 *       400:
 *         description: Invalid amount
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — transaction belongs to another user
 *       404:
 *         description: Transaction not found
 *       500:
 *         description: Server error
 */
router.put("/transactions/:id", authenticateToken, (req, res) => {
  const db = getDb(req);
  const transactionId = parseInt(req.params.id);
  const { amount } = req.body;

  // 400: Validate new amount
  if (amount === undefined || typeof amount !== "number" || amount <= 0) {
    return res.status(400).json({ error: "A valid positive amount is required." });
  }

  // First fetch the transaction to verify ownership
  db.get("SELECT * FROM transactions WHERE id = ?", [transactionId], (err, transaction) => {
    if (err) return res.status(500).json({ error: "Database error." });

    // 404: Transaction doesn't exist
    if (!transaction) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    // 403: Transaction belongs to a different user
    if (transaction.user_id !== req.user.id) {
      return res.status(403).json({ error: "Forbidden. You can only edit your own transactions." });
    }

    // Recalculate total_pln with the new amount, keeping the original rate
    const new_total_pln = parseFloat((amount * transaction.rate).toFixed(4));

    const updateSql = "UPDATE transactions SET amount = ?, total_pln = ? WHERE id = ?";
    db.run(updateSql, [amount, new_total_pln, transactionId], function (updateErr) {
      if (updateErr) return res.status(500).json({ error: "Failed to update transaction." });

      return res.status(200).json({
        message: "Transaction updated.",
        transaction: { ...transaction, amount, total_pln: new_total_pln },
      });
    });
  });
});

// ─── DELETE /api/exchange/transactions/:id ────────────────────────────────────
// Deletes a specific transaction (only the owner can delete it).

/**
 * @swagger
 * /api/exchange/transactions/{id}:
 *   delete:
 *     summary: Delete a transaction
 *     tags: [Transactions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Transaction deleted
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Transaction not found
 *       500:
 *         description: Server error
 */
router.delete("/transactions/:id", authenticateToken, (req, res) => {
  const db = getDb(req);
  const transactionId = parseInt(req.params.id);

  // First fetch to verify existence and ownership
  db.get("SELECT * FROM transactions WHERE id = ?", [transactionId], (err, transaction) => {
    if (err) return res.status(500).json({ error: "Database error." });

    // 404: Not found
    if (!transaction) {
      return res.status(404).json({ error: "Transaction not found." });
    }

    // 403: Forbidden — can't delete another user's transaction
    if (transaction.user_id !== req.user.id) {
      return res.status(403).json({ error: "Forbidden. You can only delete your own transactions." });
    }

    db.run("DELETE FROM transactions WHERE id = ?", [transactionId], function (deleteErr) {
      if (deleteErr) return res.status(500).json({ error: "Failed to delete transaction." });

      return res.status(200).json({ message: "Transaction deleted successfully." });
    });
  });
});

// ─── POST /api/exchange/pay ────────────────────────────────────────────────────
// Calls the mock PayU payment API directly (for demonstration/testing).

/**
 * @swagger
 * /api/exchange/pay:
 *   post:
 *     summary: Process a payment via mock PayU
 *     tags: [Payment]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [amount, currency, orderId]
 *             properties:
 *               amount:
 *                 type: number
 *                 example: 395.00
 *               currency:
 *                 type: string
 *                 example: PLN
 *               orderId:
 *                 type: string
 *                 example: ORD-001
 *     responses:
 *       200:
 *         description: Payment processed successfully
 *       400:
 *         description: Missing fields
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Payment gateway error
 */
router.post("/pay", authenticateToken, async (req, res) => {
  const { amount, currency, orderId } = req.body;

  if (!amount || !currency || !orderId) {
    return res.status(400).json({ error: "amount, currency, and orderId are required." });
  }

  try {
    const paymentUrl = process.env.MOCK_PAYMENT_API_URL || "http://localhost:3000/api/mock-payment";
    const response = await axios.post(paymentUrl, { amount, currency, orderId }, { timeout: 5000 });

    return res.status(200).json({
      message: "Payment successful.",
      payment: response.data,
    });
  } catch (err) {
    console.error("Payment error:", err.message);
    return res.status(500).json({ error: "Payment gateway error." });
  }
});

module.exports = router;
