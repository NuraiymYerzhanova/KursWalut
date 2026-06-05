// app.js — Frontend logic for KursWalut Currency Exchange
// Uses the Fetch API to communicate with our backend REST API.

const API = "http://localhost:3000/api"; // Base URL for all API calls

// ═══════════════════════════════════════════════════════════
// STATE
// ═══════════════════════════════════════════════════════════
let token = localStorage.getItem("token") || null; // JWT persisted in localStorage
let allRates = []; // Cache of exchange rates for search filtering

// ═══════════════════════════════════════════════════════════
// INIT — Run on page load
// ═══════════════════════════════════════════════════════════
document.addEventListener("DOMContentLoaded", () => {
  if (token) {
    // User already has a saved token — restore their session
    const savedUser = JSON.parse(localStorage.getItem("user") || "{}");
    showApp(savedUser.username || "User");
  } else {
    showAuth();
  }
});

// ═══════════════════════════════════════════════════════════
// UI STATE HELPERS
// ═══════════════════════════════════════════════════════════

function showAuth() {
  document.getElementById("panel-auth").classList.remove("hidden");
  document.getElementById("panel-app").classList.add("hidden");
  document.getElementById("btn-logout").classList.add("hidden");
  document.getElementById("nav-username").classList.add("hidden");
}

function showApp(username) {
  document.getElementById("panel-auth").classList.add("hidden");
  document.getElementById("panel-app").classList.remove("hidden");
  document.getElementById("btn-logout").classList.remove("hidden");
  document.getElementById("nav-username").classList.remove("hidden");
  document.getElementById("nav-username").textContent = username;

  loadRates();
  loadTransactions();
}

// Switch between Login and Register tabs
function switchTab(tab) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
  document.getElementById("form-login").classList.add("hidden");
  document.getElementById("form-register").classList.add("hidden");

  if (tab === "login") {
    document.querySelectorAll(".tab")[0].classList.add("active");
    document.getElementById("form-login").classList.remove("hidden");
  } else {
    document.querySelectorAll(".tab")[1].classList.add("active");
    document.getElementById("form-register").classList.remove("hidden");
  }
}

// Display a message (success or error) in a message element
function showMsg(elementId, text, isError = false) {
  const el = document.getElementById(elementId);
  el.textContent = text;
  el.className = "msg " + (isError ? "error" : "success");
}

// ═══════════════════════════════════════════════════════════
// AUTH — Register
// ═══════════════════════════════════════════════════════════
async function register() {
  const username = document.getElementById("reg-username").value.trim();
  const password = document.getElementById("reg-password").value;

  if (!username || !password) {
    return showMsg("register-msg", "Please fill in all fields.", true);
  }

  try {
    const res = await fetch(`${API}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      // Show the error message from the backend (e.g. "Username already exists")
      return showMsg("register-msg", data.error || "Registration failed.", true);
    }

    showMsg("register-msg", "Account created! You can now log in.");
    // Auto-switch to login tab after successful registration
    setTimeout(() => switchTab("login"), 1000);
  } catch (err) {
    showMsg("register-msg", "Network error. Is the server running?", true);
  }
}

// ═══════════════════════════════════════════════════════════
// AUTH — Login
// ═══════════════════════════════════════════════════════════
async function login() {
  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;

  if (!username || !password) {
    return showMsg("login-msg", "Please fill in all fields.", true);
  }

  try {
    const res = await fetch(`${API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      return showMsg("login-msg", data.error || "Login failed.", true);
    }

    // Save JWT and user info for the session
    token = data.token;
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(data.user));

    showApp(data.user.username);
  } catch (err) {
    showMsg("login-msg", "Network error. Is the server running?", true);
  }
}

// ═══════════════════════════════════════════════════════════
// AUTH — Logout
// ═══════════════════════════════════════════════════════════
function logout() {
  token = null;
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  allRates = [];
  showAuth();
}

// ═══════════════════════════════════════════════════════════
// EXCHANGE RATES — Load from NBP via our backend
// ═══════════════════════════════════════════════════════════
async function loadRates() {
  const container = document.getElementById("rates-container");
  container.innerHTML = '<p class="loading-text">Fetching rates from NBP...</p>';

  try {
    const res = await fetch(`${API}/exchange/rates`);
    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `<p class="loading-text" style="color:var(--red)">Failed to load rates: ${data.error}</p>`;
      return;
    }

    allRates = data.rates;
    document.getElementById("rates-date").textContent =
      `Effective date: ${data.effectiveDate} · Table ${data.table}`;

    renderRates(allRates);
  } catch (err) {
    container.innerHTML = `<p class="loading-text" style="color:var(--red)">Network error loading rates.</p>`;
  }
}

// Render rate chips — clicking a chip auto-fills the transaction form
function renderRates(rates) {
  const container = document.getElementById("rates-container");

  if (rates.length === 0) {
    container.innerHTML = '<p class="loading-text">No currencies match your search.</p>';
    return;
  }

  container.innerHTML = rates
    .map(
      (r) => `
      <div class="rate-chip" onclick="selectRate('${r.code}', ${r.mid})" title="${r.currency}">
        <div class="code">${r.code}</div>
        <div class="name">${r.currency}</div>
        <div class="mid">${r.mid.toFixed(4)} PLN</div>
      </div>
    `
    )
    .join("");
}

// Filter rates by search input
function filterRates() {
  const query = document.getElementById("rates-search").value.toLowerCase();
  const filtered = allRates.filter(
    (r) =>
      r.code.toLowerCase().includes(query) ||
      r.currency.toLowerCase().includes(query)
  );
  renderRates(filtered);
}

// Auto-fill transaction form when a rate chip is clicked
function selectRate(code, rate) {
  document.getElementById("tx-currency").value = code;
  document.getElementById("tx-rate").value = rate;
  calcPreview();
  // Scroll smoothly to the transaction form
  document.getElementById("tx-currency").scrollIntoView({ behavior: "smooth", block: "center" });
  document.getElementById("tx-amount").focus();
}

// Live preview: calculate total PLN as user types
function calcPreview() {
  const amount = parseFloat(document.getElementById("tx-amount").value);
  const rate = parseFloat(document.getElementById("tx-rate").value);
  const totalEl = document.getElementById("tx-total");

  if (amount > 0 && rate > 0) {
    totalEl.textContent = (amount * rate).toFixed(4);
  } else {
    totalEl.textContent = "—";
  }
}

// ═══════════════════════════════════════════════════════════
// TRANSACTIONS — Create (POST)
// ═══════════════════════════════════════════════════════════
async function createTransaction() {
  const currency = document.getElementById("tx-currency").value.trim().toUpperCase();
  const amount = parseFloat(document.getElementById("tx-amount").value);
  const rate = parseFloat(document.getElementById("tx-rate").value);

  if (!currency || !amount || !rate) {
    return showMsg("tx-msg", "All fields (currency, amount, rate) are required.", true);
  }

  try {
    const res = await fetch(`${API}/exchange/transactions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`, // Include JWT in every protected request
      },
      body: JSON.stringify({ currency, amount, rate }),
    });

    const data = await res.json();

    if (!res.ok) {
      return showMsg("tx-msg", data.error || "Transaction failed.", true);
    }

    showMsg("tx-msg", `✓ Exchanged ${amount} ${currency} → ${data.transaction.total_pln} PLN`);

    // Clear form fields
    document.getElementById("tx-amount").value = "";
    document.getElementById("tx-total").textContent = "—";

    // Refresh the transaction list
    loadTransactions();
  } catch (err) {
    showMsg("tx-msg", "Network error.", true);
  }
}

// ═══════════════════════════════════════════════════════════
// TRANSACTIONS — Read (GET)
// ═══════════════════════════════════════════════════════════
async function loadTransactions() {
  const container = document.getElementById("transactions-container");
  container.innerHTML = '<p class="loading-text">Loading...</p>';

  try {
    const res = await fetch(`${API}/exchange/transactions`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    const data = await res.json();

    if (!res.ok) {
      container.innerHTML = `<p class="loading-text" style="color:var(--red)">${data.error}</p>`;
      return;
    }

    const txs = data.transactions;

    if (txs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="icon">↗</div>
          No transactions yet. Make your first exchange above!
        </div>`;
      return;
    }

    container.innerHTML = `
      <table class="tx-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Currency</th>
            <th>Amount</th>
            <th>Rate</th>
            <th>Total (PLN)</th>
            <th>Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${txs
            .map(
              (tx) => `
            <tr>
              <td style="color:var(--muted)">${tx.id}</td>
              <td><span class="currency-tag">${tx.currency}</span></td>
              <td>${tx.amount}</td>
              <td>${tx.rate}</td>
              <td class="pln-value">${tx.total_pln}</td>
              <td style="color:var(--muted);font-size:0.75rem">${formatDate(tx.created_at)}</td>
              <td>
                <div class="tx-actions">
                  <button class="btn-icon" onclick="openEditModal(${tx.id}, ${tx.amount})" title="Edit">✎</button>
                  <button class="btn-icon danger" onclick="deleteTransaction(${tx.id})" title="Delete">✕</button>
                </div>
              </td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>`;
  } catch (err) {
    container.innerHTML = `<p class="loading-text" style="color:var(--red)">Network error loading transactions.</p>`;
  }
}

// ═══════════════════════════════════════════════════════════
// TRANSACTIONS — Update (PUT) via modal
// ═══════════════════════════════════════════════════════════
function openEditModal(id, currentAmount) {
  document.getElementById("edit-tx-id").value = id;
  document.getElementById("edit-tx-amount").value = currentAmount;
  document.getElementById("edit-msg").textContent = "";
  document.getElementById("modal-overlay").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
}

async function updateTransaction() {
  const id = document.getElementById("edit-tx-id").value;
  const amount = parseFloat(document.getElementById("edit-tx-amount").value);

  if (!amount || amount <= 0) {
    return showMsg("edit-msg", "Please enter a valid amount.", true);
  }

  try {
    const res = await fetch(`${API}/exchange/transactions/${id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ amount }),
    });

    const data = await res.json();

    if (!res.ok) {
      return showMsg("edit-msg", data.error || "Update failed.", true);
    }

    showMsg("edit-msg", "Transaction updated!");
    setTimeout(() => {
      closeModal();
      loadTransactions();
    }, 700);
  } catch (err) {
    showMsg("edit-msg", "Network error.", true);
  }
}

// ═══════════════════════════════════════════════════════════
// TRANSACTIONS — Delete (DELETE)
// ═══════════════════════════════════════════════════════════
async function deleteTransaction(id) {
  if (!confirm(`Delete transaction #${id}? This cannot be undone.`)) return;

  try {
    const res = await fetch(`${API}/exchange/transactions/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });

    const data = await res.json();

    if (!res.ok) {
      alert(data.error || "Delete failed.");
      return;
    }

    loadTransactions(); // Refresh the list
  } catch (err) {
    alert("Network error.");
  }
}

// ═══════════════════════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════════════════════
function formatDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
