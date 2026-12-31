-- 273: someone who already knows the owner's id learns nothing from it either.
--
-- 272 leaves the owner out of every list. These five answer about ONE person by
-- id, and still did for the owner's. Now that id answers like one that is nobody's.

CREATE FUNCTION pg_temp.change(p_fn TEXT, p_find TEXT, p_with TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE def TEXT := pg_get_functiondef(('public.' || p_fn)::regproc);
BEGIN
  IF (length(def) - length(replace(def, p_find, ''))) <> length(p_find) THEN
    RAISE EXCEPTION '%: expected exactly one "%"', p_fn, p_find;
  END IF;
  EXECUTE replace(def, p_find, p_with);
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['admin_get_user_activity', 'admin_get_user_journey'] LOOP
    PERFORM pg_temp.change(f, E'RAISE EXCEPTION ''p_user_id is required'';\n  END IF;',
      E'RAISE EXCEPTION ''p_user_id is required'';\n  END IF;\n  IF v_me = app_private.hidden_admin() THEN RETURN; END IF;');
  END LOOP;
  PERFORM pg_temp.change('admin_user_stats', 'ARRAY[p_user_id]', 'ARRAY[nullif(p_user_id, app_private.hidden_admin())]');
  PERFORM pg_temp.change('admin_crm_leads', 'l.owner_id = p_owner)', 'l.owner_id = nullif(p_owner, app_private.hidden_admin()))');
  PERFORM pg_temp.change('admin_first_collab_report', 'assigned_to::TEXT = p_filter',
    'nullif(assigned_to, (SELECT app_private.hidden_admin()))::TEXT = p_filter');
END $$;
DROP FUNCTION pg_temp.change(TEXT, TEXT, TEXT);
