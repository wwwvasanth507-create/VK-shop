# VK Shop Security Architecture & Verification

## Implemented Controls
1. **Password Security**: Argon2id (`@node-rs/argon2`, memoryCost 19456, timeCost 2) + brute-force account lockout after 5 consecutive failed attempts.
2. **Session & Token Rotation**: Short-lived JWT access tokens (15m) + opaque SHA-256-hashed refresh tokens with token-family reuse detection (revokes entire token family on replay).
3. **Optional Admin MFA**: TOTP (`otplib`) with AES-256-GCM encrypted secret storage.
4. **RBAC & Strict Server-Side Authority**: `JwtAuthGuard` always loads authoritative roles & permissions from PostgreSQL; frontend roles and `x-shop-id` claims are never trusted without DB ownership verification (`SellerTenantGuard`).
5. **Cloudflare R2 Secret Protection**: Bucket `accessKeyId` and `secretAccessKey` are encrypted at rest with AES-256-GCM (`MASTER_ENCRYPTION_KEY`) and never exposed in API responses, frontend bundles, Android builds, or logs.
6. **Upload Validation**: Server-side MIME allowlist, size limit check, magic-byte signature verification (`verifyFileMagicBytes`), UUID-only object keys (`shops/{shop_uuid}/{category}/{object_uuid}.{ext}`), and `PRIVATE` enforcement for `documents/`.
7. **Payment Integrity**: Server-authoritative integer-paise pricing; Razorpay HMAC-SHA256 cryptographic signature & webhook verification; no card storage; no simulated production payments.
8. **HTTP Hardening**: `helmet`, strict `CORS_ORIGINS`, `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true`), global `@nestjs/throttler` rate limiting, and full `audit_logs` trail.
