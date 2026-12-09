-- Videos may arrive without a client SHA-256; they are keyed by attachment id.
ALTER TABLE "CommercialOrderAttachment" ALTER COLUMN "contentDigest" DROP NOT NULL;
