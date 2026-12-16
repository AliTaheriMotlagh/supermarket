-- Database-enforced invariants. The application already respects them; the database guarantees them
-- even against bugs and manual SQL. See docs/database.md.

-- Persian product/party search: trigram indexes make LIKE '%term%' fast on hundreds of thousands of rows.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE INDEX products_search_trgm ON products USING gin (search_key gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX parties_search_trgm ON parties USING gin (search_key gin_trgm_ops);
--> statement-breakpoint

-- Catalog version: every product change gets a new, increasing version so POS terminals can pull deltas.
CREATE SEQUENCE catalog_version_seq;
--> statement-breakpoint
CREATE FUNCTION products_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Cost bookkeeping alone (purchases update last_cost) is no news for POS terminals.
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - '{last_cost,updated_at,version}'::text[]
                        = to_jsonb(OLD) - '{last_cost,updated_at,version}'::text[] THEN
    RETURN NEW;
  END IF;
  NEW.version := nextval('catalog_version_seq');
  NEW.updated_at := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER products_version BEFORE INSERT OR UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION products_bump_version();
--> statement-breakpoint

-- Gapless document numbers: the counter row stays locked until the calling transaction ends.
CREATE FUNCTION next_doc_number(p_key text) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO doc_sequences AS s (key, last_value) VALUES (p_key, 1)
  ON CONFLICT (key) DO UPDATE SET last_value = s.last_value + 1
  RETURNING last_value
$$;
--> statement-breakpoint

-- Append-only tables.
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'جدول % فقط افزودنی است و قابل ویرایش یا حذف نیست', TG_TABLE_NAME USING ERRCODE = '55000';
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_moves_append_only BEFORE UPDATE OR DELETE ON stock_moves
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint

-- stock_levels is the running total of stock_moves, maintained here and nowhere else.
CREATE FUNCTION stock_moves_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_levels AS l (warehouse_id, product_id, qty, value, updated_at)
  SELECT warehouse_id, product_id, sum(qty), sum(value), now() FROM new_moves GROUP BY warehouse_id, product_id
  ON CONFLICT (warehouse_id, product_id)
  DO UPDATE SET qty = l.qty + EXCLUDED.qty, value = l.value + EXCLUDED.value, updated_at = now();
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_moves_apply AFTER INSERT ON stock_moves
  REFERENCING NEW TABLE AS new_moves FOR EACH STATEMENT EXECUTE FUNCTION stock_moves_apply();
--> statement-breakpoint

-- Vouchers: a posted voucher balances (checked at commit), never changes and never leaves its fiscal year.
CREATE FUNCTION assert_voucher_balanced(p_voucher bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_status text; d bigint; c bigint;
BEGIN
  SELECT status INTO v_status FROM vouchers WHERE id = p_voucher;
  IF v_status IS DISTINCT FROM 'posted' THEN RETURN; END IF;
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO d, c FROM voucher_lines WHERE voucher_id = p_voucher;
  IF d <> c THEN
    RAISE EXCEPTION 'سند % تراز نیست (بدهکار %، بستانکار %)', p_voucher, d, c USING ERRCODE = '23514';
  END IF;
  IF d = 0 THEN
    RAISE EXCEPTION 'سند % مبلغی ندارد', p_voucher USING ERRCODE = '23514';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION voucher_lines_check_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_voucher_balanced(CASE WHEN TG_OP = 'DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER voucher_lines_balanced AFTER INSERT OR UPDATE OR DELETE ON voucher_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION voucher_lines_check_balance();
--> statement-breakpoint
CREATE FUNCTION vouchers_check_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_voucher_balanced(NEW.id);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER vouchers_balanced AFTER INSERT OR UPDATE ON vouchers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION vouchers_check_balance();
--> statement-breakpoint
CREATE FUNCTION vouchers_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fy fiscal_years%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION 'سند قطعی % قابل حذف نیست؛ سند معکوس ثبت کنید', OLD.number USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'posted' AND (
       NEW.status <> 'posted' OR NEW.date <> OLD.date OR NEW.fiscal_year_id <> OLD.fiscal_year_id
       OR NEW.total <> OLD.total OR NEW.source <> OLD.source) THEN
    RAISE EXCEPTION 'سند قطعی % قابل ویرایش نیست', OLD.number USING ERRCODE = '55000';
  END IF;
  SELECT * INTO fy FROM fiscal_years WHERE id = NEW.fiscal_year_id;
  IF NEW.date < fy.start_date OR NEW.date > fy.end_date THEN
    RAISE EXCEPTION 'تاریخ سند خارج از سال مالی % است', fy.title USING ERRCODE = '23514';
  END IF;
  IF fy.status = 'closed' AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'سال مالی % بسته شده است', fy.title USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER vouchers_guard BEFORE INSERT OR UPDATE OR DELETE ON vouchers
  FOR EACH ROW EXECUTE FUNCTION vouchers_guard();
--> statement-breakpoint
CREATE FUNCTION voucher_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM vouchers
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END;
  IF v_status = 'posted' THEN
    RAISE EXCEPTION 'ردیف‌های سند قطعی قابل تغییر نیست' USING ERRCODE = '55000';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER voucher_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON voucher_lines
  FOR EACH ROW EXECUTE FUNCTION voucher_lines_guard();
