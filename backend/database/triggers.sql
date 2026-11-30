-- =============================================================================
-- OPTIONAL extra safety net. Apply AFTER schema.sql (npm run db:migrate does it for you).
--
-- The API already refuses to publish an incomplete challenge, so the Game Centre
-- works without this file. These triggers repeat the same rule inside the database
-- so that nothing (not even a manual SQL edit) can publish a challenge that does
-- not have exactly 5 questions, each with 2+ options and exactly 1 correct answer.
--
-- If your database user is not allowed to create functions or triggers, skip this
-- file; the API enforces the same rules. Nothing here inserts data.
-- =============================================================================

CREATE FUNCTION gc_challenges_publish_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    n   integer;
    bad integer;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'published' THEN
            RAISE EXCEPTION 'A challenge must be saved with its 5 questions before it can be published';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW.status = 'published' AND OLD.status <> 'published' THEN
        SELECT count(*) INTO n FROM gc_questions WHERE challenge_id = NEW.id;
        IF n <> NEW.question_count THEN
            RAISE EXCEPTION 'A challenge needs exactly 5 questions to be published';
        END IF;
        SELECT count(*) INTO bad FROM gc_questions q
        WHERE q.challenge_id = NEW.id
          AND ( (SELECT count(*) FROM gc_options o WHERE o.question_id = q.id) < 2
             OR (SELECT count(*) FROM gc_options o WHERE o.question_id = q.id AND o.is_correct) <> 1 );
        IF bad > 0 THEN
            RAISE EXCEPTION 'Every question needs at least 2 options and exactly 1 correct answer';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER gc_challenges_publish_ins BEFORE INSERT ON gc_challenges
    FOR EACH ROW EXECUTE FUNCTION gc_challenges_publish_guard();

CREATE TRIGGER gc_challenges_publish_upd BEFORE UPDATE ON gc_challenges
    FOR EACH ROW EXECUTE FUNCTION gc_challenges_publish_guard();
