-- An item the shop doesn't list can be added for the cashier to price.
ALTER TABLE "ShopOrderLine" ALTER COLUMN "offeringId" DROP NOT NULL;
