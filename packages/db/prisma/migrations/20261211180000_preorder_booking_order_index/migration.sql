-- Find the preorder booking behind a converted Order (dispatch guard).
CREATE INDEX "PreorderBooking_tenantId_orderId_idx" ON "PreorderBooking"("tenantId", "orderId");
