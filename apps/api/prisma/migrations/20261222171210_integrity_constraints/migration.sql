-- Database-level guards. The service layer enforces the same rules; these exist so that
-- a bug, a script or a manual SQL session cannot silently rewrite historic amounts.

-- ---------------------------------------------------------------- value checks
ALTER TABLE "Product"     ADD CONSTRAINT product_price_nonneg   CHECK ("unitPriceCents" >= 0);
ALTER TABLE "QuoteLine"   ADD CONSTRAINT quoteline_qty_pos      CHECK ("quantityHundredths" > 0);
ALTER TABLE "QuoteLine"   ADD CONSTRAINT quoteline_amounts      CHECK ("unitPriceCents" >= 0 AND "discountCents" >= 0 AND "lineTotalCents" >= 0);
ALTER TABLE "Quote"       ADD CONSTRAINT quote_amounts          CHECK ("quoteDiscountCents" >= 0 AND "subtotalCents" >= 0 AND "taxableCents" >= 0 AND "taxCents" >= 0 AND "totalCents" >= 0);
ALTER TABLE "Quote"       ADD CONSTRAINT quote_accepted_has_snapshot CHECK ("status" <> 'ACCEPTED' OR ("acceptedSnapshot" IS NOT NULL AND "acceptedAt" IS NOT NULL));
ALTER TABLE "Quote"       ADD CONSTRAINT quote_sent_has_timestamp    CHECK ("status" = 'DRAFT' OR "sentAt" IS NOT NULL);
ALTER TABLE "InvoiceLine" ADD CONSTRAINT invoiceline_qty_pos    CHECK ("quantityHundredths" > 0);
ALTER TABLE "InvoiceLine" ADD CONSTRAINT invoiceline_amounts    CHECK ("unitPriceCents" >= 0 AND "discountCents" >= 0 AND "lineTotalCents" >= 0);
ALTER TABLE "Invoice"     ADD CONSTRAINT invoice_amounts        CHECK ("subtotalCents" >= 0 AND "discountCents" >= 0 AND "taxableCents" >= 0 AND "taxCents" >= 0 AND "totalCents" = "taxableCents" + "taxCents");
ALTER TABLE "Payment"     ADD CONSTRAINT payment_amount_pos     CHECK ("amountCents" > 0);

-- ---------------------------------------------------------------- immutability triggers
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE: % rows cannot be %d', TG_TABLE_NAME, lower(TG_OP)
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

-- Issued invoice lines and committed payments are append-only.
CREATE TRIGGER invoiceline_immutable BEFORE UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- Invoices: only the payment status may change after issue.
CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE: invoices cannot be deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."number", NEW."quoteId", NEW."customerId", NEW."currency", NEW."taxRateBps", NEW."subtotalCents",
      NEW."discountCents", NEW."taxableCents", NEW."taxCents", NEW."totalCents", NEW."issuedAt")
     IS DISTINCT FROM
     (OLD."number", OLD."quoteId", OLD."customerId", OLD."currency", OLD."taxRateBps", OLD."subtotalCents",
      OLD."discountCents", OLD."taxableCents", OLD."taxCents", OLD."totalCents", OLD."issuedAt") THEN
    RAISE EXCEPTION 'IMMUTABLE: issued invoice amounts cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER invoice_immutable BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION invoice_guard();

-- Quote lines may only be written while the parent quote is DRAFT.
CREATE OR REPLACE FUNCTION quoteline_guard() RETURNS trigger AS $$
DECLARE
  s "QuoteStatus";
BEGIN
  SELECT "status" INTO s FROM "Quote" WHERE "id" = COALESCE(NEW."quoteId", OLD."quoteId");
  IF s IS NOT NULL AND s <> 'DRAFT' THEN
    RAISE EXCEPTION 'IMMUTABLE: lines of a % quote cannot be changed', s USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER quoteline_draft_only BEFORE INSERT OR UPDATE OR DELETE ON "QuoteLine"
  FOR EACH ROW EXECUTE FUNCTION quoteline_guard();

-- Accepted / rejected quotes are final: no field may change.
CREATE OR REPLACE FUNCTION quote_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD."status" <> 'DRAFT' THEN
    RAISE EXCEPTION 'IMMUTABLE: only draft quotes can be deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."status" IN ('ACCEPTED', 'REJECTED') THEN
    RAISE EXCEPTION 'IMMUTABLE: % quotes cannot be changed', OLD."status" USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER quote_final BEFORE UPDATE OR DELETE ON "Quote"
  FOR EACH ROW EXECUTE FUNCTION quote_guard();
