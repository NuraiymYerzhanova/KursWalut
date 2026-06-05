// middleware/authMiddleware.js
// Verifies the JWT Bearer token on every protected route.
// If valid, attaches the decoded user payload to req.user.

const jwt = require("jsonwebtoken");

function authenticateToken(req, res, next) {
  // The Authorization header must be: "Bearer <token>"
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1]; // Extract token after "Bearer "

  if (!token) {
    // 401: No token provided at all — user is not authenticated
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  try {
    // Verify the token using our secret key
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // Attach decoded payload { id, username } to the request
    next(); // Pass control to the actual route handler
  } catch (err) {
    // 403: Token exists but is invalid or expired — user is forbidden
    return res.status(403).json({ error: "Invalid or expired token." });
  }
}

module.exports = authenticateToken;
