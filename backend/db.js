// db.js — SQLite Database Abstraction Layer
//
// We use sql.js (pure JavaScript SQLite) because it requires no native
// compilation and works everywhere. This wrapper provides the same
// callback-based API as the popular `sqlite3` npm package, so the
// route files can use familiar db.run(), db.get(), and db.all() calls.

const initSqlJs = require("sql.js");
const fs = require("fs");
const path = require("path");

let dbInstance = null;   // The sql.js Database object
let dbPath = null;       // File path used for persistence

// ─── Persist to disk ──────────────────────────────────────────────────────────
// sql.js operates fully in memory. We save to disk after every write
// operation so data survives server restarts (just like real SQLite).
function saveToDisk() {
  if (!dbPath) return;
  try {
    const data = dbInstance.export(); // Returns Uint8Array
    fs.writeFileSync(dbPath, Buffer.from(data));
  } catch (err) {
    console.error("⚠️  Failed to save DB to disk:", err.message);
  }
}

// ─── Initialize DB ────────────────────────────────────────────────────────────
// Returns a Promise that resolves to a db-like object with .run/.get/.all/.close
async function createDb(filePath) {
  dbPath = path.resolve(filePath);

  const SQL = await initSqlJs();

  // Load existing DB file from disk, or create a fresh in-memory DB
  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  // ── Create tables if they don't exist ──────────────────────────────────────
  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS users (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT    NOT NULL UNIQUE,
      password TEXT    NOT NULL
    )
  `);

  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL,
      currency   TEXT    NOT NULL,
      amount     REAL    NOT NULL,
      rate       REAL    NOT NULL,
      total_pln  REAL    NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  saveToDisk();
  console.log("✅ Database tables ready.");

  // ── Return a compatibility wrapper object ──────────────────────────────────
  return {
    /**
     * db.run(sql, params, callback)
     * Executes INSERT / UPDATE / DELETE.
     * The callback receives (err) and `this` has { lastID, changes }.
     */
    run(sql, params = [], callback) {
      try {
        dbInstance.run(sql, params);

        // Get lastID: for INSERT, query the last inserted row id
        let lastID = null;
        try {
          const result = dbInstance.exec("SELECT last_insert_rowid() AS id");
          lastID = result[0]?.values[0]?.[0] ?? null;
        } catch (_) {}

        saveToDisk();

        if (typeof callback === "function") {
          // Mimic sqlite3's `this` context inside the callback
          callback.call({ lastID, changes: 1 }, null);
        }
      } catch (err) {
        if (typeof callback === "function") {
          callback(err);
        }
      }
    },

    /**
     * db.get(sql, params, callback)
     * Fetches a single row. Callback receives (err, row).
     */
    get(sql, params = [], callback) {
      try {
        const result = dbInstance.exec(sql, params);

        if (!result || result.length === 0 || result[0].values.length === 0) {
          return callback(null, undefined); // No row found
        }

        const columns = result[0].columns;
        const values  = result[0].values[0];

        // Convert arrays to a plain object { column: value, ... }
        const row = {};
        columns.forEach((col, i) => { row[col] = values[i]; });

        callback(null, row);
      } catch (err) {
        callback(err);
      }
    },

    /**
     * db.all(sql, params, callback)
     * Fetches all matching rows. Callback receives (err, rows[]).
     */
    all(sql, params = [], callback) {
      try {
        const result = dbInstance.exec(sql, params);

        if (!result || result.length === 0) {
          return callback(null, []); // No rows
        }

        const columns = result[0].columns;
        const rows = result[0].values.map((values) => {
          const row = {};
          columns.forEach((col, i) => { row[col] = values[i]; });
          return row;
        });

        callback(null, rows);
      } catch (err) {
        callback(err);
      }
    },

    /**
     * db.serialize(fn)
     * In real sqlite3, this ensures sequential execution.
     * sql.js is already synchronous, so we just call fn() immediately.
     */
    serialize(fn) {
      if (typeof fn === "function") fn();
    },

    /**
     * db.close(callback)
     * Saves final state to disk and cleans up.
     */
    close(callback) {
      saveToDisk();
      dbInstance.close();
      if (typeof callback === "function") callback(null);
    },
  };
}

module.exports = { createDb };
