// routes/auth.js
// Handles user registration and login.
// POST /api/auth/register — create a new user
// POST /api/auth/login    — authenticate and return a JWT

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const router = express.Router();

// ─── Helper: get db from app.locals ───────────────────────────────────────────
// We retrieve `db` from req.app.locals so we don't create a circular dependency.
function getDb(req) {
  return req.app.locals.db;
}

/**
 * @swagger
 * tags:
 *   name: Auth
 *   description: User registration and login
 */

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password]
 *             properties:
 *               username:
 *                 type: string
 *                 example: jan_kowalski
 *               password:
 *                 type: string
 *                 example: mySecret123
 *     responses:
 *       201:
 *         description: User registered successfully
 *       400:
 *         description: Missing fields or username already taken
 *       500:
 *         description: Internal server error
 */
router.post("/register", async (req, res) => {
  const { username, password } = req.body;
  const db = getDb(req);

  // 400: Validate that both fields are present
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }

  // 400: Minimum password length check
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  try {
    // Hash the password with bcrypt (salt rounds = 10)
    const hashedPassword = await bcrypt.hash(password, 10);

    const sql = "INSERT INTO users (username, password) VALUES (?, ?)";
    db.run(sql, [username, hashedPassword], function (err) {
      if (err) {
        // SQLite UNIQUE constraint violation means the username is taken
        if (err.message.includes("UNIQUE constraint failed")) {
          return res.status(400).json({ error: "Username already exists." });
        }
        return res.status(500).json({ error: "Database error." });
      }

      return res.status(201).json({
        message: "User registered successfully.",
        userId: this.lastID,
      });
    });
  } catch (err) {
    return res.status(500).json({ error: "Server error during registration." });
  }
});

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login and receive a JWT token
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password]
 *             properties:
 *               username:
 *                 type: string
 *                 example: jan_kowalski
 *               password:
 *                 type: string
 *                 example: mySecret123
 *     responses:
 *       200:
 *         description: Login successful, returns JWT token
 *       400:
 *         description: Missing fields
 *       401:
 *         description: Invalid credentials
 *       500:
 *         description: Internal server error
 */
router.post("/login", (req, res) => {
  const { username, password } = req.body;
  const db = getDb(req);

  // 400: Both fields required
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const sql = "SELECT * FROM users WHERE username = ?";
  db.get(sql, [username], async (err, user) => {
    if (err) return res.status(500).json({ error: "Database error." });

    // 401: No user found with that username
    if (!user) {
      return res.status(401).json({ error: "Invalid username or password." });
    }

    // Compare the provided plain-text password against the stored hash
    const isMatch = await bcrypt.compare(password, user.password);

    // 401: Passwords don't match
    if (!isMatch) {
      return res.status(401).json({ error: "Invalid username or password." });
    }

    // Sign a JWT token valid for 24 hours
    // Payload includes id and username so routes know who the user is
    const token = jwt.sign(
      { id: user.id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );

    return res.status(200).json({
      message: "Login successful.",
      token,
      user: { id: user.id, username: user.username },
    });
  });
});

module.exports = router;
