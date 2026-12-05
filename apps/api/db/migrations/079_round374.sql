-- 3.74.0: recipes entered the way a kitchen writes them
-- each ingredient keeps the unit and the quantity it was written in (grams for an item stocked in kilograms, a carton…);
-- the quantity the engine uses (product_recipes.qty, in the item's base unit per unit sold) is computed from them
ALTER TABLE product_recipes ADD COLUMN IF NOT EXISTS unit text;
ALTER TABLE product_recipes ADD COLUMN IF NOT EXISTS entered_qty numeric(18,4);
-- the recipe card: how many portions the written quantities make, the method, the preparation time, the target food cost
CREATE TABLE IF NOT EXISTS recipe_meta (
  product_id      uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  company_id      uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  portions        numeric(12,3) NOT NULL DEFAULT 1 CHECK (portions > 0),
  instructions    text,
  prep_minutes    int CHECK (prep_minutes IS NULL OR (prep_minutes >= 0 AND prep_minutes <= 100000)),
  target_cost_pct numeric(5,2) CHECK (target_cost_pct IS NULL OR (target_cost_pct > 0 AND target_cost_pct < 100)),
  updated_by      text,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recipe_meta_company_idx ON recipe_meta(company_id);
-- grams of a kilogram item split across portions need more than four decimals (5 g ÷ 12 portions = 0.000417 kg)
ALTER TABLE product_recipes ALTER COLUMN qty TYPE numeric(18,6);
