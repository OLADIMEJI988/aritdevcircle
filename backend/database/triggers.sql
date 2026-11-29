-- =============================================================================
-- OPTIONAL extra safety net. Import AFTER schema.sql.
--
-- The API already refuses to publish an incomplete challenge, so the Game Centre
-- works without this file. These triggers repeat the same rule inside the database
-- so that nothing (not even a manual SQL edit) can publish a challenge that does
-- not have exactly 5 questions, each with 2+ options and exactly 1 correct answer.
--
-- Some shared hosts do not let database users create triggers; if the import fails
-- with a privilege error you can safely skip this file.
-- phpMyAdmin understands the DELIMITER lines below. Nothing here inserts data.
-- =============================================================================

DELIMITER $$

CREATE TRIGGER gc_challenges_publish_ins BEFORE INSERT ON gc_challenges
FOR EACH ROW
BEGIN
    IF NEW.status = 'published' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A challenge must be saved with its 5 questions before it can be published';
    END IF;
END$$

CREATE TRIGGER gc_challenges_publish_upd BEFORE UPDATE ON gc_challenges
FOR EACH ROW
BEGIN
    DECLARE n INT DEFAULT 0;
    DECLARE bad INT DEFAULT 0;
    SET NEW.updated_at = UTC_TIMESTAMP(3);
    IF NEW.status = 'published' AND OLD.status <> 'published' THEN
        SELECT COUNT(*) INTO n FROM gc_questions WHERE challenge_id = NEW.id;
        IF n <> NEW.question_count THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A challenge needs exactly 5 questions to be published';
        END IF;
        SELECT COUNT(*) INTO bad FROM gc_questions q
        WHERE q.challenge_id = NEW.id
          AND ( (SELECT COUNT(*) FROM gc_options o WHERE o.question_id = q.id) < 2
             OR (SELECT COUNT(*) FROM gc_options o WHERE o.question_id = q.id AND o.is_correct = 1) <> 1 );
        IF bad > 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Every question needs at least 2 options and exactly 1 correct answer';
        END IF;
    END IF;
END$$

DELIMITER ;
