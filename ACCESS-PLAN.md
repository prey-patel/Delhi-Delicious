# Restaurant access rollout

1. Inventory access. Map pages, mutations, browser database reads, push recipients and the Android alert snapshot. Preserve owner recovery. Convert legacy Staff to Waiter only.
2. Install the database model. Use five role templates, a locked owner, optional extra roles with expiry, and custom templates. Combine active grants by union. No grants means no workspace. Separate dispatch from driving. Restrict direct browser access to business records and keep the authorization tables server-only.
3. Enforce each capability on server reads and writes. Derive navigation and landing pages from the same access snapshot. Prevent delivery updates outside the assigned driver's active run. Route order, kitchen, delivery and table alerts independently.
4. Give owners a bilingual access editor, temporary cover assignments, activity history and account suspension. Keep sensitive administration and destructive operations owner-only.
5. Test the migration in a rolled-back transaction. Exercise role boundaries, inactive users, assignment scope, expired grants and last-owner protection. Run TypeScript checks, regression tests and a Vercel preview before promoting the exact commit.
6. Verify production, including the first owner login, before provisioning employees. Review access after staff changes. A rollback must keep the database restrictions and disable newly delegated accounts before reverting the app. Never restore a broad Staff grant automatically.

Permissions are additive. A report reader can see historical totals. Orders includes customer details. Dispatch includes all active deliveries. Driver alone is limited to assigned deliveries. Remove extra roles as well as changing the primary role when transferring responsibilities. Previously displayed data cannot be recalled from an employee's device.
