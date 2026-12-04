-- OPTIONAL. For the user to run by hand on the production DB. Claude never runs this.
-- Transfer-fee rows (linked_id set) that were trashed on their own while their transfer is
-- still live. The Trash hides fee rows, so these can't be restored from the app.
-- Restoring one changes that wallet's balance (the fee counts again). Only do it if you want that.

-- 1) Look first: how many, and which.
SELECT f.id, f.user_id, f.amount, f.occurred_at, f.deleted_at, f.linked_id
FROM transactions f
JOIN transactions t ON t.id = f.linked_id AND t.user_id = f.user_id
WHERE f.linked_id IS NOT NULL
  AND f.deleted_at IS NOT NULL
  AND t.deleted_at IS NULL
ORDER BY f.deleted_at DESC;

-- 2) Restore them (uncomment). Note the ids from step 1 first: they are your rollback list.
-- BEGIN;
-- UPDATE transactions f
-- SET deleted_at = NULL
-- FROM transactions t
-- WHERE t.id = f.linked_id
--   AND t.user_id = f.user_id
--   AND f.linked_id IS NOT NULL
--   AND f.deleted_at IS NOT NULL
--   AND t.deleted_at IS NULL;
-- -- check the row count matches step 1, then:
-- COMMIT;   -- or ROLLBACK;

-- Rollback after COMMIT (trash them again), using the ids saved from step 1:
-- UPDATE transactions SET deleted_at = now() WHERE id IN ('<id1>', '<id2>');
