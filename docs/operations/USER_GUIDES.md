# VK Shop User Guides (Admin, Seller, Customer)

## 1. Super Admin Guide (`apps/admin`)
1. Sign in at the Admin Console URL with your Super Admin credentials (and MFA TOTP code if enabled).
2. Under **Cloudflare R2 Storage**, connect at least one Cloudflare R2 bucket and run **Test R2** to verify connectivity, upload, download, and delete.
3. Under **Sellers & Approvals**, click **Approve & Allocate R2** on pending shops — VK Shop automatically allocates the first healthy bucket with capacity.
4. Monitor 70% / 85% / 95% / 100% capacity alerts and use **Controlled Seller Storage Migration** to move a seller when their assigned bucket approaches 9.5 GiB.

## 2. Seller Guide (`apps/web/seller` & Android Seller Hub)
1. Register as a **Seller / Shop** with shop details.
2. Once Admin approves your shop, your Seller Hub displays your single assigned R2 bucket and quota.
3. Publish products in English & தமிழ், upload verified product images, adjust prices/stock (synced immediately over WebSockets to Web & Android), and fulfill suborders (`NEW -> CONFIRMED -> PACKED -> SHIPPED -> DELIVERED`).

## 3. Customer Guide (`apps/web` & Android App)
1. Browse in English or தமிழ் (`EN` / `தமிழ்` switcher) and Dark/Light mode.
2. Search, filter by category/price/stock, add variants to your persistent Cart or Wishlist, manage delivery addresses, apply coupons, and check out using UPI, Card, NetBanking, or Wallet.
3. Track multi-vendor seller suborders and shipments live in **My Orders**.
